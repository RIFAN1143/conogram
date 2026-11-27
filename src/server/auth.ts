import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export const SESSION_COOKIE_NAME = 'conogram_session';
export const CHAT_UNLOCK_HEADER = 'x-chat-unlock-token';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days for remembered sessions
const CHAT_UNLOCK_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours per-session unlock
const MEDIA_TOKEN_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours read-only media token

export type UserRecord = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  authUser?: UserRecord;
  authToken?: string;
  chatsUnlocked?: boolean;
  chatUnlockJti?: string;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derivedKey.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedKey.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedKey, expectedBuf);
}

export function hashOtpCode(subject: string, code: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${subject.trim()}:${code}`)
    .digest('hex');
}

export function hashVerificationToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signSessionToken(userId: number, uid: string, ttlMs = TOKEN_TTL_MS): string {
  const payload = {
    sub: userId,
    uid,
    exp: Date.now() + ttlMs,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string): { sub: number; uid: string; exp: number } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    if (!encoded || !signature) return null;

    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(encoded)
      .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub: number;
      uid: string;
      exp: number;
    };
    if (!decoded || typeof decoded.sub !== 'number' || typeof decoded.exp !== 'number') {
      return null;
    }
    if (Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export interface ChatUnlockPayload {
  sub: number;
  ver: number;
  sid: string;
  jti: string;
  purpose: 'chat_unlock';
  exp: number;
}

const revokedUnlockJtis = new Map<string, number>();
const revokedSessionDigests = new Map<string, number>();

function pruneRevocations(): void {
  const now = Date.now();
  for (const [k, exp] of revokedUnlockJtis.entries()) {
    if (exp <= now) revokedUnlockJtis.delete(k);
  }
  for (const [k, exp] of revokedSessionDigests.entries()) {
    if (exp <= now) revokedSessionDigests.delete(k);
  }
}

export function getSessionDigest(sessionToken: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`sid:${sessionToken}`)
    .digest('hex')
    .slice(0, 32);
}

export function revokeUnlockToken(jti?: string, exp?: number): void {
  if (!jti) return;
  pruneRevocations();
  revokedUnlockJtis.set(jti, exp && exp > Date.now() ? exp : Date.now() + CHAT_UNLOCK_TTL_MS);
}

export function revokeUnlockSession(sessionToken?: string): void {
  if (!sessionToken) return;
  pruneRevocations();
  revokedSessionDigests.set(getSessionDigest(sessionToken), Date.now() + TOKEN_TTL_MS);
}

export function isUnlockTokenRevoked(jti: string, sid: string): boolean {
  const now = Date.now();
  const jtiExp = revokedUnlockJtis.get(jti);
  if (jtiExp && jtiExp > now) return true;
  const sidExp = revokedSessionDigests.get(sid);
  if (sidExp && sidExp > now) return true;
  return false;
}

export function signChatUnlockToken(
  userId: number,
  chatLockVersion: number,
  sessionToken: string,
  ttlMs = CHAT_UNLOCK_TTL_MS
): string {
  const payload: ChatUnlockPayload = {
    sub: userId,
    ver: chatLockVersion,
    sid: getSessionDigest(sessionToken),
    jti: crypto.randomBytes(12).toString('hex'),
    purpose: 'chat_unlock',
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`unlock:${encoded}`)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyChatUnlockToken(
  unlockToken: string | undefined | null,
  user: UserRecord,
  sessionToken: string | undefined | null
): ChatUnlockPayload | null {
  try {
    if (!unlockToken || !sessionToken || !user.chatLockPasswordHash) return null;
    const parts = unlockToken.split('.');
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    if (!encoded || !signature) return null;

    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`unlock:${encoded}`)
      .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as ChatUnlockPayload;
    if (
      !decoded ||
      decoded.purpose !== 'chat_unlock' ||
      decoded.sub !== user.id ||
      decoded.ver !== (user.chatLockVersion ?? 1) ||
      typeof decoded.jti !== 'string' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }

    if (Date.now() > decoded.exp) return null;

    const expectedSid = getSessionDigest(sessionToken);
    const sidBuf = Buffer.from(decoded.sid);
    const expSidBuf = Buffer.from(expectedSid);
    if (sidBuf.length !== expSidBuf.length || !crypto.timingSafeEqual(sidBuf, expSidBuf)) {
      return null;
    }

    if (isUnlockTokenRevoked(decoded.jti, decoded.sid)) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}

export interface MediaTokenPayload {
  sub: number;
  sid: string;
  ver: number;
  unlocked: boolean;
  unlockJti?: string;
  purpose: 'media_read';
  exp: number;
}

export function signMediaToken(
  userId: number,
  chatLockVersion: number,
  sessionToken: string,
  options?: { unlocked?: boolean; unlockJti?: string; ttlMs?: number }
): string {
  const payload: MediaTokenPayload = {
    sub: userId,
    sid: getSessionDigest(sessionToken),
    ver: chatLockVersion,
    unlocked: Boolean(options?.unlocked),
    ...(options?.unlocked && options?.unlockJti ? { unlockJti: options.unlockJti } : {}),
    purpose: 'media_read',
    exp: Date.now() + (options?.ttlMs ?? MEDIA_TOKEN_TTL_MS),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`media:${encoded}`)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyMediaToken(mediaToken: string | undefined | null): MediaTokenPayload | null {
  try {
    if (!mediaToken) return null;
    const parts = mediaToken.split('.');
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    if (!encoded || !signature) return null;

    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`media:${encoded}`)
      .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as MediaTokenPayload;
    if (
      !decoded ||
      decoded.purpose !== 'media_read' ||
      typeof decoded.sub !== 'number' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.ver !== 'number' ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }

    if (Date.now() > decoded.exp) return null;

    // Session revocation check (e.g. logout)
    const sidExp = revokedSessionDigests.get(decoded.sid);
    if (sidExp && sidExp > Date.now()) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}

export async function createUserSession(
  userId: number,
  rememberMe = true
): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashVerificationToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);

  await db.insert(userSessions).values({
    tokenHash,
    userId,
    rememberMe,
    expiresAt,
    lastSeenAt: now,
    createdAt: now,
  });

  return token;
}

export async function touchUserSession(
  token: string
): Promise<{ rememberMe: boolean } | null> {
  try {
    const tokenHash = hashVerificationToken(token);
    const now = new Date();
    const [updated] = await db
      .update(userSessions)
      .set({
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + TOKEN_TTL_MS),
      })
      .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, now)))
      .returning({ rememberMe: userSessions.rememberMe });
    return updated || null;
  } catch (err) {
    console.error('Failed to touch user session:', err);
    return null;
  }
}

export async function revokeUserSession(token: string | undefined | null): Promise<void> {
  if (!token) return;
  try {
    const tokenHash = hashVerificationToken(token);
    await db.delete(userSessions).where(eq(userSessions.tokenHash, tokenHash));
  } catch (err) {
    console.error('Failed to revoke user session:', err);
  }
}

function isHttpsRequest(req?: Request): boolean {
  if (!req) return false;
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function setSessionCookie(res: Response, token: string, rememberMe: boolean): void {
  const isHttps = isHttpsRequest(res.req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    ...(rememberMe ? { maxAge: TOKEN_TTL_MS } : {}),
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  const isHttps = isHttpsRequest(res.req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    path: '/',
  });
}

export function sanitizeUserProfile(user: UserRecord, includePrivate = false) {
  const base = {
    id: user.id,
    uid: user.uid,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    about: user.about,
    isVerified: Boolean(user.isVerified),
    isOnline: user.isOnline,
    lastSeen: user.lastSeen,
  };
  if (!includePrivate) {
    return base;
  }
  return {
    ...base,
    email: user.email || '',
    emailVerified: user.emailVerified,
    isAdmin: Boolean(user.isAdmin),
    hasPassword: Boolean(user.passwordHash),
    hasChatLockPassword: Boolean(user.chatLockPasswordHash),
    privacyLastSeen: user.privacyLastSeen,
    privacyProfilePhoto: user.privacyProfilePhoto,
    privacyAbout: user.privacyAbout,
    privacyReadReceipts: user.privacyReadReceipts,
    notificationsEnabled: user.notificationsEnabled,
    soundEnabled: user.soundEnabled,
    showMessagePreview: user.showMessagePreview,
    chatWallpaper: user.chatWallpaper,
    chatWallpaperUrl: user.chatWallpaperUrl,
    chatWallpaperOpacity: user.chatWallpaperOpacity,
    chatBubbleColor: user.chatBubbleColor,
    chatThemeMode: user.chatThemeMode,
    savedChatModes: user.savedChatModes || [],
    createdAt: user.createdAt,
  };
}

export async function authenticateToken(token: string): Promise<UserRecord | null> {
  if (!token) return null;
  try {
    const tokenHash = hashVerificationToken(token);
    const [sessionRow] = await db
      .select({ user: users })
      .from(userSessions)
      .innerJoin(users, eq(userSessions.userId, users.id))
      .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, new Date())))
      .limit(1);
    if (sessionRow?.user) {
      return sessionRow.user;
    }
  } catch (err) {
    console.error('Database lookup error during session verification:', err);
  }

  const session = verifySessionToken(token);
  if (!session) return null;
  try {
    const [user] = await db.select().from(users).where(eq(users.id, session.sub)).limit(1);
    return user || null;
  } catch (err) {
    console.error('Database lookup error during token verification:', err);
    return null;
  }
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  let token: string | undefined;
  let viaCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (req.cookies && typeof req.cookies[SESSION_COOKIE_NAME] === 'string') {
    token = req.cookies[SESSION_COOKIE_NAME];
    viaCookie = true;
  }

  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  // CSRF defense for cookie-authenticated state-changing requests
  if (viaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    let originMatches = false;
    if (origin && host) {
      try {
        originMatches = new URL(origin).host === host;
      } catch {
        originMatches = false;
      }
    }
    if (!requestedWith && !originMatches) {
      return res.status(403).json({ error: 'Cross-site request blocked.' });
    }
  }

  const user = await authenticateToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }

  req.authUser = user;
  req.authToken = token;

  const rawUnlockHeader = req.headers[CHAT_UNLOCK_HEADER];
  const unlockToken =
    typeof rawUnlockHeader === 'string'
      ? rawUnlockHeader.trim()
      : Array.isArray(rawUnlockHeader)
      ? rawUnlockHeader[0]?.trim()
      : undefined;
  const verifiedUnlock = verifyChatUnlockToken(unlockToken, user, token);
  req.chatsUnlocked = Boolean(verifiedUnlock);
  req.chatUnlockJti = verifiedUnlock?.jti;

  next();
}

export async function requireMediaAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  const hasBearer = Boolean(authHeader && authHeader.startsWith('Bearer '));
  const hasCookie = Boolean(req.cookies && typeof req.cookies[SESSION_COOKIE_NAME] === 'string');
  const rawMt = typeof req.query.mt === 'string' ? req.query.mt.trim() : '';

  if (hasBearer || hasCookie) {
    return requireAuth(req, res, () => {
      if (
        !req.chatsUnlocked &&
        (req.method === 'GET' || req.method === 'HEAD') &&
        rawMt &&
        req.authUser &&
        req.authToken
      ) {
        const payload = verifyMediaToken(rawMt);
        const expectedSid = getSessionDigest(req.authToken);
        if (
          payload &&
          payload.sub === req.authUser.id &&
          payload.sid === expectedSid &&
          payload.unlocked &&
          payload.ver === (req.authUser.chatLockVersion ?? 1) &&
          payload.unlockJti &&
          !isUnlockTokenRevoked(payload.unlockJti, payload.sid)
        ) {
          req.chatsUnlocked = true;
          req.chatUnlockJti = payload.unlockJti;
        }
      }
      next();
    });
  }

  // Query-string signed read-only media token is strictly limited to GET/HEAD reads
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const payload = verifyMediaToken(rawMt);
  if (!payload) {
    return res.status(401).json({ error: 'Invalid or expired media token.' });
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, payload.sub))
    .limit(1);

  if (!user) {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }

  req.authUser = user;
  let unlocked = false;
  if (
    payload.unlocked &&
    payload.ver === (user.chatLockVersion ?? 1) &&
    payload.unlockJti &&
    !isUnlockTokenRevoked(payload.unlockJti, payload.sid)
  ) {
    unlocked = true;
    req.chatUnlockJti = payload.unlockJti;
  }
  req.chatsUnlocked = unlocked;
  next();
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.authUser?.isAdmin) {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  next();
}
