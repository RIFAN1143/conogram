// In-memory auth, media & chat unlock token stores (never stored in localStorage/sessionStorage)
let memoryToken: string | null = null;
let memoryChatUnlockToken: string | null = null;
let memoryMediaToken: string | null = null;
const mediaTokenListeners = new Set<() => void>();

export function setAuthToken(token: string | null): void {
  memoryToken = token;
  if (!token) {
    setMediaToken(null);
  }
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setChatUnlockToken(token: string | null): void {
  memoryChatUnlockToken = token;
}

export function getChatUnlockToken(): string | null {
  return memoryChatUnlockToken;
}

export function setMediaToken(token: string | null): void {
  if (memoryMediaToken === token) return;
  memoryMediaToken = token;
  for (const listener of mediaTokenListeners) {
    listener();
  }
}

export function getMediaToken(): string | null {
  return memoryMediaToken;
}

export function subscribeMediaToken(listener: () => void): () => void {
  mediaTokenListeners.add(listener);
  return () => {
    mediaTokenListeners.delete(listener);
  };
}

export function buildDirectMediaUrl(
  path: string,
  options?: { variant?: 'thumb'; download?: boolean }
): string {
  if (!path) return '';
  if (!path.startsWith('/api/media/')) {
    return path;
  }

  const qIdx = path.indexOf('?');
  const pathname = qIdx >= 0 ? path.slice(0, qIdx) : path;
  const params = new URLSearchParams(qIdx >= 0 ? path.slice(qIdx + 1) : '');

  if (options?.variant === 'thumb') {
    params.set('variant', 'thumb');
  }
  if (options?.download) {
    params.set('download', '1');
  }
  if (memoryMediaToken) {
    params.set('mt', memoryMediaToken);
  }

  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, code?: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
  overrideToken?: string
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');

  const token = overrideToken ?? memoryToken;
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (memoryChatUnlockToken && !headers.has('X-Chat-Unlock-Token')) {
    headers.set('X-Chat-Unlock-Token', memoryChatUnlockToken);
  }

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    let retryAfterSeconds: number | undefined;
    try {
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        retryAfterSeconds?: number;
      };
      if (data.error) message = data.error;
      if (data.code) code = data.code;
      if (typeof data.retryAfterSeconds === 'number') {
        retryAfterSeconds = data.retryAfterSeconds;
      }
    } catch {
      // ignore json parse error
    }
    throw new ApiError(message, res.status, code, retryAfterSeconds);
  }

  return (await res.json()) as T;
}

const mediaBlobCache = new Map<string, string>();
const mediaInFlight = new Map<string, Promise<string>>();

export async function fetchAuthenticatedMediaUrl(path: string): Promise<string> {
  if (!path) return '';
  if (!path.startsWith('/api/media/')) {
    return path;
  }

  const cached = mediaBlobCache.get(path);
  if (cached) return cached;

  const existing = mediaInFlight.get(path);
  if (existing) return existing;

  const promise = (async () => {
    const headers = new Headers();
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (memoryToken) {
      headers.set('Authorization', `Bearer ${memoryToken}`);
    }
    if (memoryChatUnlockToken) {
      headers.set('X-Chat-Unlock-Token', memoryChatUnlockToken);
    }
    const res = await fetch(path, {
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error('Failed to load media');
    }
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    mediaBlobCache.set(path, objUrl);
    return objUrl;
  })().finally(() => {
    mediaInFlight.delete(path);
  });

  mediaInFlight.set(path, promise);
  return promise;
}

export function clearMediaBlobCache(): void {
  for (const url of mediaBlobCache.values()) {
    URL.revokeObjectURL(url);
  }
  mediaBlobCache.clear();
}
