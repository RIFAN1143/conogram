export interface MessageDraft {
  text: string;
  replyToId?: number | null;
  updatedAt: number;
}

const DRAFT_STORAGE_PREFIX = 'conogram_drafts_v1:';
const MAX_DRAFTS_PER_USER = 100;

function getStorageKey(userId: number): string {
  return `${DRAFT_STORAGE_PREFIX}${userId}`;
}

export function loadStoredDrafts(userId: number): Record<number, MessageDraft> {
  if (typeof window === 'undefined' || !userId) return {};
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};

    const result: Record<number, MessageDraft> = {};
    for (const [key, val] of Object.entries(parsed)) {
      const convId = Number(key);
      if (!Number.isInteger(convId) || convId <= 0) continue;
      if (!val || typeof val !== 'object') continue;
      const obj = val as Record<string, unknown>;
      const text = typeof obj.text === 'string' ? obj.text : '';
      if (!text) continue;
      const replyToId =
        typeof obj.replyToId === 'number' && Number.isInteger(obj.replyToId)
          ? obj.replyToId
          : null;
      const updatedAt =
        typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
          ? obj.updatedAt
          : Date.now();
      result[convId] = { text, replyToId, updatedAt };
    }
    return result;
  } catch {
    return {};
  }
}

export function saveStoredDrafts(
  userId: number,
  drafts: Record<number, MessageDraft>,
  lockedConversationIds?: Set<number>
): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    const entries = Object.entries(drafts)
      .filter(([key, draft]) => {
        const convId = Number(key);
        if (!Number.isInteger(convId) || convId <= 0) return false;
        if (lockedConversationIds?.has(convId)) return false;
        return Boolean(draft && draft.text);
      })
      .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
      .slice(0, MAX_DRAFTS_PER_USER);

    const key = getStorageKey(userId);
    if (entries.length === 0) {
      window.localStorage.removeItem(key);
      return;
    }

    const serialized: Record<string, MessageDraft> = {};
    for (const [convId, draft] of entries) {
      serialized[convId] = draft;
    }
    window.localStorage.setItem(key, JSON.stringify(serialized));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
