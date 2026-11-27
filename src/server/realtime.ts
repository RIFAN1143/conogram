import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { eq, and, ne, inArray, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  blockedUsers,
  callLogs,
  callParticipants,
  contactAliases,
  conversationMembers,
  messageReceipts,
  messages,
  users,
} from '../db/schema.ts';
import {
  authenticateToken,
  getSessionDigest,
  isUnlockTokenRevoked,
  SESSION_COOKIE_NAME,
  verifyChatUnlockToken,
} from './auth.ts';

interface AuthedSocket extends WebSocket {
  userId?: number;
  authToken?: string;
  unlockToken?: string | null;
  unlockVer?: number;
  unlockSid?: string;
  unlockJti?: string;
  unlockExp?: number;
  isAlive?: boolean;
}

const userSockets = new Map<number, Set<AuthedSocket>>();
const userChatLockVersions = new Map<number, number>();

export function syncUserChatLockVersion(userId: number, version: number): void {
  userChatLockVersions.set(userId, version);
}

export function revokeSocketsUnlock(userId: number, sessionToken?: string): void {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  const targetSid = sessionToken ? getSessionDigest(sessionToken) : null;
  for (const sock of sockets) {
    if (!targetSid || (sock.authToken && getSessionDigest(sock.authToken) === targetSid)) {
      sock.unlockToken = null;
      sock.unlockVer = undefined;
      sock.unlockSid = undefined;
      sock.unlockJti = undefined;
      sock.unlockExp = undefined;
    }
  }
}

function isSocketUnlockedForLockedChat(sock: AuthedSocket): boolean {
  if (
    !sock.userId ||
    !sock.unlockToken ||
    !sock.unlockJti ||
    !sock.unlockSid ||
    !sock.unlockExp ||
    typeof sock.unlockVer !== 'number'
  ) {
    return false;
  }
  if (Date.now() > sock.unlockExp) {
    sock.unlockToken = null;
    return false;
  }
  const latestVer = userChatLockVersions.get(sock.userId);
  if (typeof latestVer === 'number' && sock.unlockVer !== latestVer) {
    sock.unlockToken = null;
    return false;
  }
  if (isUnlockTokenRevoked(sock.unlockJti, sock.unlockSid)) {
    sock.unlockToken = null;
    return false;
  }
  return true;
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = decodeURIComponent(part.slice(0, idx).trim());
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

export function emitToUser(userId: number, event: string, data: unknown): void {
  const sockets = userSockets.get(userId);
  if (!sockets || sockets.size === 0) return;
  const payload = JSON.stringify({ event, data });
  for (const sock of sockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(payload);
    }
  }
}

export function emitToUserRespectingLock(
  userId: number,
  isLockedForUser: boolean,
  event: string,
  data: unknown
): void {
  const sockets = userSockets.get(userId);
  if (!sockets || sockets.size === 0) return;
  const payload = JSON.stringify({ event, data });
  for (const sock of sockets) {
    if (sock.readyState !== WebSocket.OPEN) continue;
    if (isLockedForUser && !isSocketUnlockedForLockedChat(sock)) continue;
    sock.send(payload);
  }
}

export function emitToAllOnlineExcept(
  excludedIds: Set<number>,
  event: string,
  data: unknown
): void {
  const payload = JSON.stringify({ event, data });
  for (const [uid, sockets] of userSockets.entries()) {
    if (excludedIds.has(uid)) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  }
}

export async function emitToConversation(
  conversationId: number,
  event: string,
  data: unknown,
  excludeUserId?: number
): Promise<void> {
  try {
    const members = await db
      .select({
        userId: conversationMembers.userId,
        isLocked: conversationMembers.isLocked,
      })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, conversationId));

    for (const m of members) {
      if (excludeUserId !== undefined && m.userId === excludeUserId) continue;
      emitToUserRespectingLock(m.userId, Boolean(m.isLocked), event, data);
    }
  } catch (err) {
    console.error('emitToConversation failed:', err);
  }
}

async function broadcastPresence(userId: number, isOnline: boolean, lastSeen: Date): Promise<void> {
  try {
    const [user] = await db
      .select({
        privacyLastSeen: users.privacyLastSeen,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user || user.privacyLastSeen === 'nobody') return;

    const myConvs = await db
      .select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(eq(conversationMembers.userId, userId));

    if (myConvs.length === 0) return;

    const convIds = myConvs.map((c) => c.conversationId);
    const peers = await db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(
        and(
          inArray(conversationMembers.conversationId, convIds),
          ne(conversationMembers.userId, userId)
        )
      );

    const notified = new Set<number>();
    for (const peer of peers) {
      if (notified.has(peer.userId)) continue;
      notified.add(peer.userId);
      emitToUser(peer.userId, 'presence:update', {
        userId,
        isOnline,
        lastSeen: lastSeen.toISOString(),
      });
    }
  } catch (err) {
    console.error('broadcastPresence failed:', err);
  }
}

export function isUserOnline(userId: number): boolean {
  const sockets = userSockets.get(userId);
  return Boolean(sockets && sockets.size > 0);
}

export function getOnlineUserIds(): number[] {
  const ids: number[] = [];
  for (const [uid, sockets] of userSockets.entries()) {
    if (sockets.size > 0) ids.push(uid);
  }
  return ids;
}

const CALL_SIGNAL_EVENTS = new Set([
  'call:offer',
  'call:answer',
  'call:ice',
  'call:hangup',
  'call:reject',
]);

export function setupWebSocketServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', async (req: IncomingMessage, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/ws') {
        return;
      }

      const tokenFromQuery = reqUrl.searchParams.get('token');
      const cookies = parseCookies(req.headers.cookie);
      const token = tokenFromQuery || cookies[SESSION_COOKIE_NAME];

      if (!token) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const user = await authenticateToken(token);
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        const authedWs = ws as AuthedSocket;
        authedWs.userId = user.id;
        authedWs.authToken = token;
        authedWs.unlockToken = null;
        authedWs.isAlive = true;
        userChatLockVersions.set(user.id, user.chatLockVersion ?? 1);
        wss.emit('connection', authedWs, req);
      });
    } catch (err) {
      console.error('WebSocket upgrade failed:', err);
      socket.destroy();
    }
  });

  wss.on('connection', async (ws: AuthedSocket) => {
    const userId = ws.userId;
    if (!userId) {
      ws.close();
      return;
    }

    let set = userSockets.get(userId);
    const wasOffline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      userSockets.set(userId, set);
    }
    set.add(ws);

    const now = new Date();
    if (wasOffline) {
      try {
        await db
          .update(users)
          .set({ isOnline: true, lastSeen: now })
          .where(eq(users.id, userId));
        await broadcastPresence(userId, true, now);
      } catch (err) {
        console.error('Online update error:', err);
      }
    }

    // Mark pending undelivered messages for this user as delivered
    try {
      const pendingReceipts = await db
        .select({
          id: messageReceipts.id,
          messageId: messageReceipts.messageId,
          senderId: messages.senderId,
          conversationId: messages.conversationId,
        })
        .from(messageReceipts)
        .innerJoin(messages, eq(messageReceipts.messageId, messages.id))
        .where(
          and(
            eq(messageReceipts.userId, userId),
            isNull(messageReceipts.deliveredAt)
          )
        );

      if (pendingReceipts.length > 0) {
        const receiptIds = pendingReceipts.map((r) => r.id);
        await db
          .update(messageReceipts)
          .set({ deliveredAt: now })
          .where(inArray(messageReceipts.id, receiptIds));

        const senderConvPairs = await db
          .select({
            conversationId: conversationMembers.conversationId,
            userId: conversationMembers.userId,
            isLocked: conversationMembers.isLocked,
          })
          .from(conversationMembers)
          .where(
            inArray(
              conversationMembers.conversationId,
              Array.from(new Set(pendingReceipts.map((r) => r.conversationId)))
            )
          );
        const senderLockMap = new Map(
          senderConvPairs.map((m) => [`${m.conversationId}:${m.userId}`, Boolean(m.isLocked)])
        );

        for (const r of pendingReceipts) {
          const isSenderLocked =
            senderLockMap.get(`${r.conversationId}:${r.senderId}`) ?? false;
          emitToUserRespectingLock(r.senderId, isSenderLocked, 'message:receipt', {
            conversationId: r.conversationId,
            messageId: r.messageId,
            userId,
            deliveredAt: now.toISOString(),
          });
        }
      }
    } catch (err) {
      console.error('Pending delivery receipts update failed:', err);
    }

    ws.send(JSON.stringify({ event: 'ws:ready', data: { userId } }));

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as {
          event?: string;
          data?: Record<string, unknown>;
        };
        if (!parsed.event) return;

        if (parsed.event === 'chats:unlock_sync') {
          const unlockToken =
            typeof parsed.data?.unlockToken === 'string'
              ? parsed.data.unlockToken.trim()
              : '';
          if (!unlockToken || !ws.authToken) return;
          const [freshUser] = await db
            .select()
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);
          if (!freshUser) return;
          userChatLockVersions.set(userId, freshUser.chatLockVersion ?? 1);
          const verified = verifyChatUnlockToken(unlockToken, freshUser, ws.authToken);
          if (verified) {
            ws.unlockToken = unlockToken;
            ws.unlockVer = verified.ver;
            ws.unlockSid = verified.sid;
            ws.unlockJti = verified.jti;
            ws.unlockExp = verified.exp;
          }
          return;
        }

        if (parsed.event === 'chats:lock_sync') {
          ws.unlockToken = null;
          ws.unlockVer = undefined;
          ws.unlockSid = undefined;
          ws.unlockJti = undefined;
          ws.unlockExp = undefined;
          return;
        }

        if (parsed.event === 'typing:start' || parsed.event === 'typing:stop') {
          const conversationId = Number(parsed.data?.conversationId);
          if (!Number.isInteger(conversationId) || conversationId <= 0) return;

          const [membership] = await db
            .select({
              id: conversationMembers.id,
              isLocked: conversationMembers.isLocked,
            })
            .from(conversationMembers)
            .where(
              and(
                eq(conversationMembers.conversationId, conversationId),
                eq(conversationMembers.userId, userId)
              )
            )
            .limit(1);

          if (!membership) return;
          if (membership.isLocked && !isSocketUnlockedForLockedChat(ws)) return;

          const members = await db
            .select({
              userId: conversationMembers.userId,
              isLocked: conversationMembers.isLocked,
            })
            .from(conversationMembers)
            .where(
              and(
                eq(conversationMembers.conversationId, conversationId),
                ne(conversationMembers.userId, userId)
              )
            );

          const [sender] = await db
            .select({ fullName: users.fullName })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);

          const recipientIds = members.map((m) => m.userId);
          const recipientAliases =
            recipientIds.length > 0
              ? await db
                  .select({
                    ownerId: contactAliases.ownerId,
                    customName: contactAliases.customName,
                  })
                  .from(contactAliases)
                  .where(
                    and(
                      inArray(contactAliases.ownerId, recipientIds),
                      eq(contactAliases.targetUserId, userId)
                    )
                  )
              : [];
          const aliasForSenderByRecipient = new Map(
            recipientAliases.map((a) => [a.ownerId, a.customName])
          );

          for (const m of members) {
            const [blocked] = await db
              .select({ id: blockedUsers.id })
              .from(blockedUsers)
              .where(
                and(
                  eq(blockedUsers.blockerId, m.userId),
                  eq(blockedUsers.blockedId, userId)
                )
              )
              .limit(1);
            if (!blocked) {
              emitToUserRespectingLock(m.userId, Boolean(m.isLocked), parsed.event, {
                conversationId,
                userId,
                fullName:
                  aliasForSenderByRecipient.get(m.userId) || sender?.fullName || 'Someone',
              });
            }
          }
          return;
        }

        if (CALL_SIGNAL_EVENTS.has(parsed.event)) {
          const callId = Number(parsed.data?.callId);
          const targetUserId = Number(parsed.data?.targetUserId);
          if (
            !Number.isInteger(callId) ||
            callId <= 0 ||
            !Number.isInteger(targetUserId) ||
            targetUserId <= 0
          ) {
            return;
          }

          const [call] = await db
            .select()
            .from(callLogs)
            .where(eq(callLogs.id, callId))
            .limit(1);
          if (!call) return;

          let validParticipants =
            (call.callerId === userId && call.calleeId === targetUserId) ||
            (call.calleeId === userId && call.callerId === targetUserId);

          if (!validParticipants && call.isGroup && userId !== targetUserId) {
            const matched = await db
              .select({ userId: callParticipants.userId })
              .from(callParticipants)
              .where(
                and(
                  eq(callParticipants.callId, callId),
                  inArray(callParticipants.userId, [userId, targetUserId])
                )
              );
            validParticipants = matched.length === 2;
          }

          if (!validParticipants) return;

          emitToUser(targetUserId, parsed.event, {
            ...parsed.data,
            fromUserId: userId,
          });
        }
      } catch {
        // Ignore malformed payloads
      }
    });

    ws.on('close', async () => {
      const currentSet = userSockets.get(userId);
      if (currentSet) {
        currentSet.delete(ws);
        if (currentSet.size === 0) {
          userSockets.delete(userId);
          const offlineTime = new Date();
          try {
            await db
              .update(users)
              .set({ isOnline: false, lastSeen: offlineTime })
              .where(eq(users.id, userId));
            await broadcastPresence(userId, false, offlineTime);
          } catch (err) {
            console.error('Offline update error:', err);
          }
        }
      }
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as AuthedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  return wss;
}
