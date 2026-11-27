import { performance } from 'node:perf_hooks';
import { Router } from 'express';
import { and, desc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  blockedUsers,
  channelFollowers,
  channels,
  conversationMembers,
  conversations,
  mediaFiles,
  messageReactions,
  messageReceipts,
  messages,
  pollOptions,
  polls,
  pollVotes,
  users,
} from '../../db/schema.ts';
import {
  hashPassword,
  requireAuth,
  revokeUnlockToken,
  signChatUnlockToken,
  signMediaToken,
  verifyChatUnlockToken,
  verifyPassword,
  type AuthRequest,
} from '../auth.ts';
import {
  areUsersBlocked,
  formatMessagesForUser,
  getAliasMap,
  getConversationSummary,
  getMemberLockStatus,
  getMessageReactionsForViewer,
  getPollForViewer,
} from '../helpers.ts';
import {
  emitToConversation,
  emitToUser,
  emitToUserRespectingLock,
  getOnlineUserIds,
  isUserOnline,
  revokeSocketsUnlock,
} from '../realtime.ts';

const router = Router();

const VALID_MSG_TYPES = new Set(['text', 'image', 'video', 'voice', 'document']);

router.get('/conversations', requireAuth, async (req: AuthRequest, res) => {
  const tStart = performance.now();
  try {
    const me = req.authUser!;
    const [memberships, allChannels] = await Promise.all([
      db
        .select({
          conversationId: conversationMembers.conversationId,
          isLocked: conversationMembers.isLocked,
        })
        .from(conversationMembers)
        .where(eq(conversationMembers.userId, me.id)),
      db.select({ conversationId: channels.conversationId }).from(channels),
    ]);

    const visibleMemberships = memberships.filter(
      (m) => !m.isLocked || Boolean(req.chatsUnlocked)
    );

    const convIdSet = new Set<number>([
      ...visibleMemberships.map((m) => m.conversationId),
      ...allChannels.map((c) => c.conversationId),
    ]);

    if (convIdSet.size === 0) {
      res.setHeader('Server-Timing', `total;dur=${(performance.now() - tStart).toFixed(1)}`);
      return res.json({ conversations: [] });
    }

    const summaries = await Promise.all(
      Array.from(convIdSet).map((convId) =>
        getConversationSummary(convId, me.id, me.isAdmin)
      )
    );

    const valid = summaries
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .sort(
        (a, b) =>
          new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      );

    res.setHeader('Server-Timing', `total;dur=${(performance.now() - tStart).toFixed(1)}`);
    res.json({ conversations: valid });
  } catch (error) {
    console.error('List conversations error:', error);
    res.status(500).json({ error: 'Unable to fetch conversations.' });
  }
});

router.post('/conversations/private', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const targetUserId = Number(req.body.targetUserId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0 || targetUserId === me.id) {
      return res.status(400).json({ error: 'Valid target user ID is required.' });
    }

    const [target] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const directKey =
      me.id < targetUserId ? `${me.id}:${targetUserId}` : `${targetUserId}:${me.id}`;

    let [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.directKey, directKey))
      .limit(1);

    if (!conv) {
      conv = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(conversations)
          .values({
            type: 'private',
            directKey,
          })
          .onConflictDoUpdate({
            target: conversations.directKey,
            set: { directKey },
          })
          .returning();

        await tx
          .insert(conversationMembers)
          .values([
            { conversationId: created.id, userId: me.id, role: 'member' },
            { conversationId: created.id, userId: targetUserId, role: 'member' },
          ])
          .onConflictDoNothing();

        return created;
      });
    }

    const lockStatus = await getMemberLockStatus(conv.id, me.id);
    if (lockStatus.exists && lockStatus.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({
        error: 'This chat is locked. Type your chat lock password in search to unlock it.',
        code: 'CHAT_LOCKED',
      });
    }

    const summary = await getConversationSummary(conv.id, me.id);
    res.json({ conversation: summary });
  } catch (error) {
    console.error('Create private conversation error:', error);
    res.status(500).json({ error: 'Unable to start conversation.' });
  }
});

router.get('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const tStart = performance.now();
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [conv] = await db
      .select({ id: conversations.id, type: conversations.type })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);

    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    if (conv.type !== 'channel') {
      const [membership] = await db
        .select()
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, conversationId),
            eq(conversationMembers.userId, me.id)
          )
        )
        .limit(1);

      if (!membership) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      if (membership.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This chat is locked. Unlock it to view messages.',
          code: 'CHAT_LOCKED',
        });
      }
    }

    const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 40));
    const beforeId = req.query.beforeId ? Number(req.query.beforeId) : null;

    const conditions = [eq(messages.conversationId, conversationId)];
    if (beforeId && Number.isInteger(beforeId)) {
      conditions.push(lt(messages.id, beforeId));
    }

    const rawRows = await db
      .select()
      .from(messages)
      .where(and(...conditions))
      .orderBy(desc(messages.id))
      .limit(limit + 1);

    const hasMore = rawRows.length > limit;
    const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
    const ordered = pageRows.reverse();
    const formatted = await formatMessagesForUser(ordered, me.id);

    res.setHeader('Server-Timing', `total;dur=${(performance.now() - tStart).toFixed(1)}`);
    res.json({ messages: formatted, hasMore });
  } catch (error) {
    console.error('Fetch messages error:', error);
    res.status(500).json({ error: 'Unable to fetch messages.' });
  }
});

router.post('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);

    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    const members =
      conv.type === 'channel'
        ? []
        : await db
            .select()
            .from(conversationMembers)
            .where(eq(conversationMembers.conversationId, conversationId));

    if (conv.type === 'channel') {
      if (!me.isAdmin) {
        return res.status(403).json({ error: 'Only Conogram can post in channels.' });
      }
    } else {
      const myMembership = members.find((m) => m.userId === me.id);
      if (!myMembership) {
        return res.status(403).json({ error: 'You are not a member of this conversation.' });
      }
      if (myMembership.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This chat is locked. Unlock it before sending messages.',
          code: 'CHAT_LOCKED',
        });
      }

      if (conv.type === 'private') {
        const peer = members.find((m) => m.userId !== me.id);
        if (peer) {
          const [block] = await db
            .select({ id: blockedUsers.id })
            .from(blockedUsers)
            .where(
              or(
                and(eq(blockedUsers.blockerId, me.id), eq(blockedUsers.blockedId, peer.userId)),
                and(eq(blockedUsers.blockerId, peer.userId), eq(blockedUsers.blockedId, me.id))
              )
            )
            .limit(1);
          if (block) {
            return res.status(403).json({
              error: 'Cannot send message because this contact is blocked.',
            });
          }
        }
      }
    }

    const type = String(req.body.type || 'text');
    if (!VALID_MSG_TYPES.has(type)) {
      return res.status(400).json({ error: 'Invalid message type.' });
    }

    const content =
      typeof req.body.content === 'string' ? req.body.content.trim() : null;
    const mediaId = req.body.mediaId ? Number(req.body.mediaId) : null;
    const replyToId = req.body.replyToId ? Number(req.body.replyToId) : null;
    const isViewOnce = Boolean(req.body.isViewOnce);

    if (type === 'text' && (!content || content.length === 0)) {
      return res.status(400).json({ error: 'Message text cannot be empty.' });
    }

    if (type !== 'text' && (!mediaId || !Number.isInteger(mediaId))) {
      return res.status(400).json({ error: 'Media attachment is required.' });
    }

    if (isViewOnce && (conv.type === 'channel' || (type !== 'image' && type !== 'video'))) {
      return res.status(400).json({
        error:
          conv.type === 'channel'
            ? 'View Once is not supported in channels.'
            : 'View Once is only supported for images and videos.',
      });
    }

    if (mediaId) {
      const [media] = await db
        .select({
          id: mediaFiles.id,
          uploaderId: mediaFiles.uploaderId,
          conversationId: mediaFiles.conversationId,
        })
        .from(mediaFiles)
        .where(eq(mediaFiles.id, mediaId))
        .limit(1);

      if (!media || media.uploaderId !== me.id) {
        return res.status(403).json({ error: 'Invalid media attachment.' });
      }
      if (!media.conversationId) {
        await db
          .update(mediaFiles)
          .set({ conversationId })
          .where(eq(mediaFiles.id, media.id));
      } else if (media.conversationId !== conversationId) {
        return res.status(403).json({ error: 'Media belongs to another conversation.' });
      }
    }

    if (replyToId) {
      const [replyTarget] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.id, replyToId), eq(messages.conversationId, conversationId)))
        .limit(1);
      if (!replyTarget) {
        return res.status(400).json({ error: 'Reply target message not found.' });
      }
    }

    const now = new Date();
    const [inserted] = await db
      .insert(messages)
      .values({
        conversationId,
        senderId: me.id,
        type,
        content: content || null,
        mediaId,
        replyToId,
        isViewOnce,
      })
      .returning();

    const otherMembers = members.filter((m) => m.userId !== me.id);
    if (otherMembers.length > 0) {
      await db.insert(messageReceipts).values(
        otherMembers.map((m) => ({
          messageId: inserted.id,
          userId: m.userId,
          deliveredAt: isUserOnline(m.userId) ? now : null,
        }))
      );
    }

    await db
      .update(conversations)
      .set({ lastMessageId: inserted.id, lastMessageAt: now })
      .where(eq(conversations.id, conversationId));

    const [senderFormatted] = await formatMessagesForUser([inserted], me.id);

    if (conv.type === 'channel') {
      const [channelRow] = await db
        .select({ id: channels.id })
        .from(channels)
        .where(eq(channels.conversationId, conversationId))
        .limit(1);
      const followerRows = channelRow
        ? await db
            .select({ userId: channelFollowers.userId })
            .from(channelFollowers)
            .where(eq(channelFollowers.channelId, channelRow.id))
        : [];
      const followerIdSet = new Set(followerRows.map((f) => f.userId));
      const onlineIds = getOnlineUserIds();

      for (const uid of onlineIds) {
        if (uid === me.id) continue;
        const [memberFormatted] = await formatMessagesForUser([inserted], uid);
        const summary = await getConversationSummary(conversationId, uid);
        if (followerIdSet.has(uid)) {
          emitToUser(uid, 'message:new', {
            message: memberFormatted,
            conversation: summary,
          });
        } else {
          emitToUser(uid, 'channel:post_preview', {
            message: memberFormatted,
            conversation: summary,
          });
        }
      }
    } else {
      for (const member of members) {
        if (member.userId === me.id) continue;
        const [memberFormatted] = await formatMessagesForUser([inserted], member.userId);
        const summary = await getConversationSummary(conversationId, member.userId);
        emitToUserRespectingLock(member.userId, Boolean(member.isLocked), 'message:new', {
          message: memberFormatted,
          conversation: summary,
        });
      }
    }

    const mySummary = await getConversationSummary(conversationId, me.id, me.isAdmin);
    res.status(201).json({ message: senderFormatted, conversation: mySummary });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Unable to send message.' });
  }
});

router.post('/conversations/:id/polls', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    const members =
      conv.type === 'channel'
        ? []
        : await db
            .select()
            .from(conversationMembers)
            .where(eq(conversationMembers.conversationId, conversationId));

    if (conv.type === 'channel') {
      if (!me.isAdmin) {
        return res.status(403).json({ error: 'Only Conogram can create polls in channels.' });
      }
    } else {
      const myMembership = members.find((m) => m.userId === me.id);
      if (!myMembership) {
        return res.status(403).json({ error: 'You are not a member of this conversation.' });
      }
      if (myMembership.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This chat is locked. Unlock it before creating a poll.',
          code: 'CHAT_LOCKED',
        });
      }

      if (conv.type === 'private') {
        const peer = members.find((m) => m.userId !== me.id);
        if (peer && (await areUsersBlocked(me.id, peer.userId))) {
          return res.status(403).json({
            error: 'Cannot send poll because this contact is blocked.',
          });
        }
      }
    }

    const question =
      typeof req.body.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 300) {
      return res
        .status(400)
        .json({ error: 'Poll question must be 1 to 300 characters.' });
    }

    const rawOptions: unknown[] = Array.isArray(req.body.options) ? req.body.options : [];
    const cleanedOptions = rawOptions
      .map((o) => (typeof o === 'string' ? o.trim() : ''))
      .filter((o) => o.length > 0 && o.length <= 120);

    if (cleanedOptions.length < 2 || cleanedOptions.length > 12) {
      return res
        .status(400)
        .json({ error: 'Please provide between 2 and 12 poll options.' });
    }

    const allowMultiple = Boolean(req.body.allowMultiple);
    const replyToId = req.body.replyToId ? Number(req.body.replyToId) : null;

    let endsAt: Date | null = null;
    if (req.body.endsAt !== null && req.body.endsAt !== undefined && req.body.endsAt !== '') {
      const parsed = new Date(String(req.body.endsAt));
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Invalid poll end time.' });
      }
      if (parsed.getTime() <= Date.now() + 5000) {
        return res.status(400).json({ error: 'Poll end time must be in the future.' });
      }
      endsAt = parsed;
    } else if (
      typeof req.body.durationMinutes === 'number' &&
      Number.isFinite(req.body.durationMinutes) &&
      req.body.durationMinutes > 0
    ) {
      endsAt = new Date(Date.now() + Math.round(req.body.durationMinutes * 60 * 1000));
    }

    if (replyToId) {
      const [replyTarget] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.id, replyToId), eq(messages.conversationId, conversationId)))
        .limit(1);
      if (!replyTarget) {
        return res.status(400).json({ error: 'Reply target message not found.' });
      }
    }

    const now = new Date();
    const inserted = await db.transaction(async (tx) => {
      const [msgRow] = await tx
        .insert(messages)
        .values({
          conversationId,
          senderId: me.id,
          type: 'poll',
          content: question,
          replyToId,
        })
        .returning();

      const [pollRow] = await tx
        .insert(polls)
        .values({
          messageId: msgRow.id,
          conversationId,
          creatorId: me.id,
          question,
          allowMultiple,
          endsAt,
        })
        .returning();

      await tx.insert(pollOptions).values(
        cleanedOptions.map((text, idx) => ({
          pollId: pollRow.id,
          optionIndex: idx,
          text,
        }))
      );

      const otherMembers = members.filter((m) => m.userId !== me.id);
      if (otherMembers.length > 0) {
        await tx.insert(messageReceipts).values(
          otherMembers.map((m) => ({
            messageId: msgRow.id,
            userId: m.userId,
            deliveredAt: isUserOnline(m.userId) ? now : null,
          }))
        );
      }

      await tx
        .update(conversations)
        .set({ lastMessageId: msgRow.id, lastMessageAt: now })
        .where(eq(conversations.id, conversationId));

      return msgRow;
    });

    const [senderFormatted] = await formatMessagesForUser([inserted], me.id);

    if (conv.type === 'channel') {
      const [channelRow] = await db
        .select({ id: channels.id })
        .from(channels)
        .where(eq(channels.conversationId, conversationId))
        .limit(1);
      const followerRows = channelRow
        ? await db
            .select({ userId: channelFollowers.userId })
            .from(channelFollowers)
            .where(eq(channelFollowers.channelId, channelRow.id))
        : [];
      const followerIdSet = new Set(followerRows.map((f) => f.userId));
      const onlineIds = getOnlineUserIds();

      for (const uid of onlineIds) {
        if (uid === me.id) continue;
        const [memberFormatted] = await formatMessagesForUser([inserted], uid);
        const summary = await getConversationSummary(conversationId, uid);
        if (followerIdSet.has(uid)) {
          emitToUser(uid, 'message:new', {
            message: memberFormatted,
            conversation: summary,
          });
        } else {
          emitToUser(uid, 'channel:post_preview', {
            message: memberFormatted,
            conversation: summary,
          });
        }
      }
    } else {
      for (const member of members) {
        if (member.userId === me.id) continue;
        const [memberFormatted] = await formatMessagesForUser([inserted], member.userId);
        const summary = await getConversationSummary(conversationId, member.userId);
        emitToUserRespectingLock(member.userId, Boolean(member.isLocked), 'message:new', {
          message: memberFormatted,
          conversation: summary,
        });
      }
    }

    const mySummary = await getConversationSummary(conversationId, me.id, me.isAdmin);
    res.status(201).json({ message: senderFormatted, conversation: mySummary });
  } catch (error) {
    console.error('Create poll error:', error);
    res.status(500).json({ error: 'Unable to create poll.' });
  }
});

router.post('/conversations/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    if (conv.type === 'channel') {
      const [channelRow] = await db
        .select({ id: channels.id })
        .from(channels)
        .where(eq(channels.conversationId, conversationId))
        .limit(1);
      if (channelRow) {
        await db
          .update(channelFollowers)
          .set({ lastReadAt: new Date() })
          .where(
            and(
              eq(channelFollowers.channelId, channelRow.id),
              eq(channelFollowers.userId, me.id)
            )
          );
      }
      return res.json({ ok: true });
    }

    const [membership] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);
    if (!membership) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (membership.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({
        error: 'This chat is locked.',
        code: 'CHAT_LOCKED',
      });
    }

    const now = new Date();
    await db
      .update(conversationMembers)
      .set({ lastReadAt: now })
      .where(eq(conversationMembers.id, membership.id));

    const unreadReceipts = await db
      .select({
        receiptId: messageReceipts.id,
        messageId: messageReceipts.messageId,
        senderId: messages.senderId,
      })
      .from(messageReceipts)
      .innerJoin(messages, eq(messageReceipts.messageId, messages.id))
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messageReceipts.userId, me.id),
          ne(messages.senderId, me.id),
          sql`${messageReceipts.readAt} IS NULL`
        )
      );

    if (unreadReceipts.length > 0) {
      const receiptIds = unreadReceipts.map((r) => r.receiptId);
      const sendReadReceipts = conv.type === 'group' || me.privacyReadReceipts;

      await db
        .update(messageReceipts)
        .set({
          deliveredAt: sql`COALESCE(${messageReceipts.deliveredAt}, NOW())`,
          readAt: now,
        })
        .where(inArray(messageReceipts.id, receiptIds));

      if (sendReadReceipts) {
        const senderMap = new Map<number, number[]>();
        for (const r of unreadReceipts) {
          const arr = senderMap.get(r.senderId) || [];
          arr.push(r.messageId);
          senderMap.set(r.senderId, arr);
        }
        const senderIds = Array.from(senderMap.keys());
        const senderMemberships =
          senderIds.length > 0
            ? await db
                .select({
                  userId: conversationMembers.userId,
                  isLocked: conversationMembers.isLocked,
                })
                .from(conversationMembers)
                .where(
                  and(
                    eq(conversationMembers.conversationId, conversationId),
                    inArray(conversationMembers.userId, senderIds)
                  )
                )
            : [];
        const senderLockMap = new Map(
          senderMemberships.map((m) => [m.userId, Boolean(m.isLocked)])
        );

        for (const [senderId, msgIds] of senderMap.entries()) {
          emitToUserRespectingLock(
            senderId,
            senderLockMap.get(senderId) ?? false,
            'message:receipt',
            {
              conversationId,
              messageIds: msgIds,
              userId: me.id,
              readAt: now.toISOString(),
            }
          );
        }
      }
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('Mark conversation read error:', error);
    res.status(500).json({ error: 'Unable to mark messages as read.' });
  }
});

router.patch('/conversations/:id/preferences', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [conv] = await db
      .select({ id: conversations.id, type: conversations.type })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);

    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    if (conv.type === 'channel') {
      const [channelRow] = await db
        .select({ id: channels.id })
        .from(channels)
        .where(eq(channels.conversationId, conversationId))
        .limit(1);
      if (!channelRow) {
        return res.status(404).json({ error: 'Channel not found.' });
      }
      if (typeof req.body.isMuted === 'boolean') {
        const [updatedFollow] = await db
          .update(channelFollowers)
          .set({ isMuted: req.body.isMuted })
          .where(
            and(
              eq(channelFollowers.channelId, channelRow.id),
              eq(channelFollowers.userId, me.id)
            )
          )
          .returning();
        if (!updatedFollow) {
          return res.status(400).json({ error: 'Follow this channel first to manage mute settings.' });
        }
        return res.json({ ok: true, isMuted: updatedFollow.isMuted, isArchived: false });
      }
      return res.json({ ok: true, isMuted: false, isArchived: false });
    }

    const lockStatus = await getMemberLockStatus(conversationId, me.id);
    if (!lockStatus.exists) {
      return res.status(404).json({ error: 'Conversation membership not found.' });
    }
    if (lockStatus.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({ error: 'This chat is locked.', code: 'CHAT_LOCKED' });
    }

    const updates: Partial<typeof conversationMembers.$inferInsert> = {};
    if (typeof req.body.isMuted === 'boolean') updates.isMuted = req.body.isMuted;
    if (typeof req.body.isArchived === 'boolean') updates.isArchived = req.body.isArchived;

    const [updated] = await db
      .update(conversationMembers)
      .set(updates)
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'Conversation membership not found.' });
    }

    res.json({ ok: true, isMuted: updated.isMuted, isArchived: updated.isArchived });
  } catch (error) {
    console.error('Update conversation preferences error:', error);
    res.status(500).json({ error: 'Unable to update conversation preferences.' });
  }
});

router.delete('/messages/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const messageId = Number(req.params.id);
    const scope = req.query.scope === 'everyone' ? 'everyone' : 'me';
    if (!Number.isInteger(messageId) || messageId <= 0) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }

    const [msg] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, messageId))
      .limit(1);

    if (!msg) {
      return res.status(404).json({ error: 'Message not found.' });
    }

    const [conv] = await db
      .select({ id: conversations.id, type: conversations.type })
      .from(conversations)
      .where(eq(conversations.id, msg.conversationId))
      .limit(1);

    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    if (conv.type === 'channel') {
      if (scope === 'everyone') {
        if (!me.isAdmin) {
          return res.status(403).json({ error: 'Only Conogram can delete channel posts for everyone.' });
        }

        await db
          .update(messages)
          .set({ deletedForEveryone: true, content: null, mediaId: null })
          .where(eq(messages.id, msg.id));

        await db.delete(messageReactions).where(eq(messageReactions.messageId, msg.id));

        for (const uid of getOnlineUserIds()) {
          emitToUser(uid, 'message:deleted', {
            conversationId: msg.conversationId,
            messageId: msg.id,
            scope: 'everyone',
          });
        }

        return res.json({ ok: true, scope: 'everyone' });
      }
    } else {
      const [membership] = await db
        .select()
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, msg.conversationId),
            eq(conversationMembers.userId, me.id)
          )
        )
        .limit(1);

      if (!membership) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      if (membership.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({ error: 'This chat is locked.', code: 'CHAT_LOCKED' });
      }

      if (scope === 'everyone') {
        if (msg.senderId !== me.id && membership.role !== 'admin') {
          return res.status(403).json({ error: 'Only the sender or a group admin can delete for everyone.' });
        }

        await db
          .update(messages)
          .set({ deletedForEveryone: true, content: null, mediaId: null })
          .where(eq(messages.id, msg.id));

        await db.delete(messageReactions).where(eq(messageReactions.messageId, msg.id));

        await emitToConversation(msg.conversationId, 'message:deleted', {
          conversationId: msg.conversationId,
          messageId: msg.id,
          scope: 'everyone',
        });

        return res.json({ ok: true, scope: 'everyone' });
      }
    }

    const currentHidden = Array.isArray(msg.deletedForUsers) ? msg.deletedForUsers : [];
    if (!currentHidden.includes(me.id)) {
      await db
        .update(messages)
        .set({ deletedForUsers: [...currentHidden, me.id] })
        .where(eq(messages.id, msg.id));
    }

    res.json({ ok: true, scope: 'me' });
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({ error: 'Unable to delete message.' });
  }
});

router.post('/conversations/:id/clear', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [conv] = await db
      .select({ id: conversations.id, type: conversations.type })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);

    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    let isLocked = false;
    if (conv.type !== 'channel') {
      const [membership] = await db
        .select()
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, conversationId),
            eq(conversationMembers.userId, me.id)
          )
        )
        .limit(1);

      if (!membership) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      if (membership.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This chat is locked. Unlock it before clearing.',
          code: 'CHAT_LOCKED',
        });
      }
      isLocked = Boolean(membership.isLocked);
    }

    const userIdJson = JSON.stringify([me.id]);
    await db.execute(
      sql`UPDATE messages
          SET deleted_for_users = COALESCE(deleted_for_users, '[]'::jsonb) || ${userIdJson}::jsonb
          WHERE conversation_id = ${conversationId}
            AND NOT (COALESCE(deleted_for_users, '[]'::jsonb) @> ${userIdJson}::jsonb)`
    );

    const updatedConv = await getConversationSummary(conversationId, me.id, me.isAdmin);
    emitToUserRespectingLock(
      me.id,
      isLocked,
      'conversation:cleared',
      { conversationId }
    );

    res.json({ ok: true, conversation: updatedConv });
  } catch (error) {
    console.error('Clear chat error:', error);
    res.status(500).json({ error: 'Unable to clear chat.' });
  }
});

router.post('/messages/:id/forward', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const sourceMessageId = Number(req.params.id);
    const targetConversationIds = Array.isArray(req.body.targetConversationIds)
      ? req.body.targetConversationIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];

    if (!Number.isInteger(sourceMessageId) || targetConversationIds.length === 0) {
      return res.status(400).json({ error: 'Valid source message and target conversations are required.' });
    }

    const [source] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, sourceMessageId))
      .limit(1);

    if (!source || source.deletedForEveryone || source.isViewOnce) {
      return res.status(400).json({ error: 'This message cannot be forwarded.' });
    }

    const [sourceConv] = await db
      .select({ type: conversations.type })
      .from(conversations)
      .where(eq(conversations.id, source.conversationId))
      .limit(1);

    if (!sourceConv) {
      return res.status(404).json({ error: 'Source conversation not found.' });
    }

    if (sourceConv.type !== 'channel') {
      const [sourceMembership] = await db
        .select({
          id: conversationMembers.id,
          isLocked: conversationMembers.isLocked,
        })
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, source.conversationId),
            eq(conversationMembers.userId, me.id)
          )
        )
        .limit(1);

      if (!sourceMembership) {
        return res.status(403).json({ error: 'Access denied to source message.' });
      }
      if (sourceMembership.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({ error: 'This chat is locked.', code: 'CHAT_LOCKED' });
      }
    }

    const createdMessages = [];
    const now = new Date();

    for (const targetConvId of targetConversationIds.slice(0, 10)) {
      const [conv] = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, targetConvId))
        .limit(1);
      if (!conv) continue;
      if (conv.type === 'channel' && !me.isAdmin) continue;

      const members =
        conv.type === 'channel'
          ? []
          : await db
              .select()
              .from(conversationMembers)
              .where(eq(conversationMembers.conversationId, targetConvId));

      if (conv.type !== 'channel') {
        const myTargetMembership = members.find((m) => m.userId === me.id);
        if (!myTargetMembership) continue;
        if (myTargetMembership.isLocked && !req.chatsUnlocked) continue;
      }

      if (conv.type === 'private') {
        const peer = members.find((m) => m.userId !== me.id);
        if (peer) {
          const [block] = await db
            .select({ id: blockedUsers.id })
            .from(blockedUsers)
            .where(
              or(
                and(eq(blockedUsers.blockerId, me.id), eq(blockedUsers.blockedId, peer.userId)),
                and(eq(blockedUsers.blockerId, peer.userId), eq(blockedUsers.blockedId, me.id))
              )
            )
            .limit(1);
          if (block) continue;
        }
      }

      let sourcePollRow: typeof polls.$inferSelect | undefined;
      let sourcePollOptions: (typeof pollOptions.$inferSelect)[] = [];
      if (source.type === 'poll') {
        const [pRow] = await db
          .select()
          .from(polls)
          .where(eq(polls.messageId, source.id))
          .limit(1);
        if (!pRow) continue;
        sourcePollRow = pRow;
        sourcePollOptions = await db
          .select()
          .from(pollOptions)
          .where(eq(pollOptions.pollId, pRow.id));
      }

      const [forwarded] = await db
        .insert(messages)
        .values({
          conversationId: targetConvId,
          senderId: me.id,
          type: source.type,
          content: source.content,
          mediaId: source.mediaId,
          forwardedFromId: source.id,
          isForwarded: true,
        })
        .returning();

      if (sourcePollRow && sourcePollOptions.length > 0) {
        const [clonedPoll] = await db
          .insert(polls)
          .values({
            messageId: forwarded.id,
            conversationId: targetConvId,
            creatorId: me.id,
            question: sourcePollRow.question,
            allowMultiple: sourcePollRow.allowMultiple,
            endsAt:
              sourcePollRow.endsAt && sourcePollRow.endsAt.getTime() > Date.now()
                ? sourcePollRow.endsAt
                : null,
          })
          .returning();

        const sortedOpts = [...sourcePollOptions].sort(
          (a, b) => a.optionIndex - b.optionIndex || a.id - b.id
        );
        await db.insert(pollOptions).values(
          sortedOpts.map((opt, idx) => ({
            pollId: clonedPoll.id,
            optionIndex: idx,
            text: opt.text,
          }))
        );
      }

      const otherMembers = members.filter((m) => m.userId !== me.id);
      if (otherMembers.length > 0) {
        await db.insert(messageReceipts).values(
          otherMembers.map((m) => ({
            messageId: forwarded.id,
            userId: m.userId,
            deliveredAt: isUserOnline(m.userId) ? now : null,
          }))
        );
      }

      await db
        .update(conversations)
        .set({ lastMessageId: forwarded.id, lastMessageAt: now })
        .where(eq(conversations.id, targetConvId));

      for (const m of members) {
        const [formatted] = await formatMessagesForUser([forwarded], m.userId);
        const summary = await getConversationSummary(targetConvId, m.userId);
        emitToUserRespectingLock(m.userId, Boolean(m.isLocked), 'message:new', {
          message: formatted,
          conversation: summary,
        });
        if (m.userId === me.id) {
          createdMessages.push(formatted);
        }
      }
    }

    res.json({ ok: true, forwardedCount: createdMessages.length });
  } catch (error) {
    console.error('Forward message error:', error);
    res.status(500).json({ error: 'Unable to forward message.' });
  }
});

router.patch('/messages/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const messageId = Number(req.params.id);
    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';

    if (!Number.isInteger(messageId) || messageId <= 0) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }
    if (!content || content.length > 4000) {
      return res.status(400).json({ error: 'Message text must be 1 to 4000 characters.' });
    }

    const [msg] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, messageId))
      .limit(1);

    if (!msg || msg.deletedForEveryone) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    if (msg.senderId !== me.id) {
      return res.status(403).json({ error: 'You can only edit your own messages.' });
    }
    if (msg.type !== 'text') {
      return res.status(400).json({ error: 'Only text messages can be edited.' });
    }

    const [conv] = await db
      .select({ type: conversations.type })
      .from(conversations)
      .where(eq(conversations.id, msg.conversationId))
      .limit(1);

    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    if (conv.type === 'channel') {
      if (!me.isAdmin) {
        return res.status(403).json({ error: 'Only Conogram can edit channel posts.' });
      }
    } else {
      const lockStatus = await getMemberLockStatus(msg.conversationId, me.id);
      if (!lockStatus.exists) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      if (lockStatus.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({ error: 'This chat is locked.', code: 'CHAT_LOCKED' });
      }

      const seenRows = await db
        .select({ id: messageReceipts.id })
        .from(messageReceipts)
        .where(
          and(
            eq(messageReceipts.messageId, msg.id),
            ne(messageReceipts.userId, me.id),
            sql`${messageReceipts.readAt} IS NOT NULL`
          )
        )
        .limit(1);

      if (seenRows.length > 0) {
        return res.status(400).json({ error: 'Cannot edit a message after it has been seen.' });
      }
    }

    const now = new Date();
    const [updated] = await db
      .update(messages)
      .set({ content, editedAt: now })
      .where(eq(messages.id, msg.id))
      .returning();

    if (conv.type === 'channel') {
      for (const uid of getOnlineUserIds()) {
        emitToUser(uid, 'message:edited', {
          conversationId: msg.conversationId,
          messageId: updated.id,
          content: updated.content,
          editedAt: now.toISOString(),
        });
      }
    } else {
      await emitToConversation(msg.conversationId, 'message:edited', {
        conversationId: msg.conversationId,
        messageId: updated.id,
        content: updated.content,
        editedAt: now.toISOString(),
      });
    }

    const [formatted] = await formatMessagesForUser([updated], me.id);
    res.json({ ok: true, message: formatted });
  } catch (error) {
    console.error('Edit message error:', error);
    res.status(500).json({ error: 'Unable to edit message.' });
  }
});

router.post('/messages/:id/heard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const messageId = Number(req.params.id);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }

    const [msg] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, messageId))
      .limit(1);

    if (!msg || msg.deletedForEveryone || msg.type !== 'voice') {
      return res.status(404).json({ error: 'Voice message not found.' });
    }

    const [membership] = await db
      .select({
        id: conversationMembers.id,
        isLocked: conversationMembers.isLocked,
      })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, msg.conversationId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);

    if (!membership) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (membership.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({ error: 'This chat is locked.', code: 'CHAT_LOCKED' });
    }

    if (msg.senderId === me.id) {
      return res.json({ ok: true });
    }

    const now = new Date();
    const [existingReceipt] = await db
      .select()
      .from(messageReceipts)
      .where(and(eq(messageReceipts.messageId, msg.id), eq(messageReceipts.userId, me.id)))
      .limit(1);

    if (existingReceipt) {
      if (!existingReceipt.voiceHeardAt) {
        await db
          .update(messageReceipts)
          .set({
            deliveredAt: existingReceipt.deliveredAt || now,
            readAt: existingReceipt.readAt || now,
            voiceHeardAt: now,
          })
          .where(eq(messageReceipts.id, existingReceipt.id));
      }
    } else {
      await db.insert(messageReceipts).values({
        messageId: msg.id,
        userId: me.id,
        deliveredAt: now,
        readAt: now,
        voiceHeardAt: now,
      });
    }

    const senderLockStatus = await getMemberLockStatus(msg.conversationId, msg.senderId);
    emitToUserRespectingLock(
      msg.senderId,
      senderLockStatus.exists && senderLockStatus.isLocked,
      'message:voice_heard',
      {
        conversationId: msg.conversationId,
        messageId: msg.id,
        userId: me.id,
        voiceHeardAt: now.toISOString(),
      }
    );

    res.json({ ok: true });
  } catch (error) {
    console.error('Mark voice heard error:', error);
    res.status(500).json({ error: 'Unable to update voice playback status.' });
  }
});

router.get('/messages/:id/info', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const messageId = Number(req.params.id);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }

    const [msg] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, messageId))
      .limit(1);

    if (!msg || msg.deletedForEveryone) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    if (msg.senderId !== me.id) {
      return res.status(403).json({ error: 'Message info is only available for messages you sent.' });
    }

    const lockStatus = await getMemberLockStatus(msg.conversationId, me.id);
    if (!lockStatus.exists) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (lockStatus.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({ error: 'This chat is locked.', code: 'CHAT_LOCKED' });
    }

    const members = await db
      .select({
        userId: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      })
      .from(conversationMembers)
      .innerJoin(users, eq(conversationMembers.userId, users.id))
      .where(
        and(
          eq(conversationMembers.conversationId, msg.conversationId),
          ne(conversationMembers.userId, me.id)
        )
      );

    const receiptRows = await db
      .select()
      .from(messageReceipts)
      .where(eq(messageReceipts.messageId, msg.id));

    const receiptMap = new Map(receiptRows.map((r) => [r.userId, r]));
    const aliasMap = await getAliasMap(
      me.id,
      members.map((m) => m.userId)
    );

    const recipients = members.map((m) => {
      const r = receiptMap.get(m.userId);
      return {
        userId: m.userId,
        fullName: aliasMap.get(m.userId) || m.fullName,
        avatarUrl: m.avatarUrl,
        deliveredAt: r?.deliveredAt ? r.deliveredAt.toISOString() : null,
        readAt: r?.readAt ? r.readAt.toISOString() : null,
        voiceHeardAt: r?.voiceHeardAt ? r.voiceHeardAt.toISOString() : null,
      };
    });

    res.json({
      messageId: msg.id,
      type: msg.type,
      createdAt: msg.createdAt.toISOString(),
      editedAt: msg.editedAt ? msg.editedAt.toISOString() : null,
      recipients,
    });
  } catch (error) {
    console.error('Fetch message info error:', error);
    res.status(500).json({ error: 'Unable to load message info.' });
  }
});

// LOCKED CHATS ENDPOINTS
router.post('/chats/:id/lock', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [membership] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);

    if (!membership) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    const password = String(req.body.password || '');
    const confirmPassword =
      typeof req.body.confirmPassword === 'string' ? req.body.confirmPassword : undefined;

    if (!me.chatLockPasswordHash) {
      // First time setting up user's shared chat lock password
      if (password.length < 4 || password.length > 128) {
        return res
          .status(400)
          .json({ error: 'Chat lock password must be at least 4 characters long.' });
      }
      if (confirmPassword !== undefined && password !== confirmPassword) {
        return res.status(400).json({ error: 'Passwords do not match.' });
      }
      const newHash = await hashPassword(password);
      await db
        .update(users)
        .set({
          chatLockPasswordHash: newHash,
          chatLockVersion: me.chatLockVersion || 1,
          updatedAt: new Date(),
        })
        .where(eq(users.id, me.id));
    } else {
      // Subsequent locked chats confirm using the user's existing chat lock password
      if (!password) {
        return res.status(400).json({ error: 'Enter your chat lock password to lock this chat.' });
      }
      const valid = await verifyPassword(password, me.chatLockPasswordHash);
      if (!valid) {
        return res.status(401).json({ error: 'Incorrect chat lock password.' });
      }
    }

    await db
      .update(conversationMembers)
      .set({ isLocked: true, lockedAt: new Date() })
      .where(eq(conversationMembers.id, membership.id));

    res.json({
      ok: true,
      conversationId,
      isLocked: true,
      hasChatLockPassword: true,
    });
  } catch (error) {
    console.error('Lock chat error:', error);
    res.status(500).json({ error: 'Unable to lock chat.' });
  }
});

router.post('/chats/unlock', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const password = String(req.body.password || '');

    if (!me.chatLockPasswordHash || !password) {
      return res.status(401).json({ error: 'Incorrect chat lock password.' });
    }

    const valid = await verifyPassword(password, me.chatLockPasswordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Incorrect chat lock password.' });
    }

    const unlockToken = signChatUnlockToken(
      me.id,
      me.chatLockVersion ?? 1,
      req.authToken || ''
    );

    const lockedMemberships = await db
      .select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.userId, me.id),
          eq(conversationMembers.isLocked, true)
        )
      );

    const summaries = await Promise.all(
      lockedMemberships.map((m) => getConversationSummary(m.conversationId, me.id))
    );

    const lockedConversations = summaries
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .sort(
        (a, b) =>
          new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      );

    const verifiedUnlock = verifyChatUnlockToken(unlockToken, me, req.authToken || '');
    const mediaToken = signMediaToken(
      me.id,
      me.chatLockVersion ?? 1,
      req.authToken || '',
      { unlocked: true, unlockJti: verifiedUnlock?.jti }
    );

    res.json({
      ok: true,
      unlocked: true,
      unlockToken,
      mediaToken,
      conversations: lockedConversations,
    });
  } catch (error) {
    console.error('Unlock chats error:', error);
    res.status(500).json({ error: 'Unable to unlock chats.' });
  }
});

router.post('/chats/lock-session', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    revokeUnlockToken(req.chatUnlockJti);
    revokeSocketsUnlock(me.id, req.authToken);
    const mediaToken = signMediaToken(
      me.id,
      me.chatLockVersion ?? 1,
      req.authToken || ''
    );
    res.json({ ok: true, mediaToken });
  } catch (error) {
    console.error('Re-lock session error:', error);
    res.status(500).json({ error: 'Unable to re-lock chats.' });
  }
});

router.delete('/chats/:id/lock', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [membership] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);

    if (!membership) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    if (membership.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({
        error: 'Unlock this chat first before removing its lock.',
        code: 'CHAT_LOCKED',
      });
    }

    await db
      .update(conversationMembers)
      .set({ isLocked: false, lockedAt: null })
      .where(eq(conversationMembers.id, membership.id));

    const summary = await getConversationSummary(conversationId, me.id);
    res.json({
      ok: true,
      conversationId,
      isLocked: false,
      conversation: summary,
    });
  } catch (error) {
    console.error('Remove chat lock error:', error);
    res.status(500).json({ error: 'Unable to remove chat lock.' });
  }
});

// MESSAGE REACTIONS ENDPOINT (works for both private and group chats)
router.post('/messages/:id/react', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const messageId = Number(req.params.id);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }

    const removeRequested = req.body.remove === true;
    const rawEmoji = typeof req.body.emoji === 'string' ? req.body.emoji.trim() : '';
    if (!removeRequested && (!rawEmoji || rawEmoji.length > 16)) {
      return res.status(400).json({ error: 'Valid emoji reaction is required.' });
    }

    const [msg] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, messageId))
      .limit(1);

    if (!msg || msg.deletedForEveryone || msg.type === 'system') {
      return res.status(404).json({ error: 'Message not found.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, msg.conversationId))
      .limit(1);

    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    const members =
      conv.type === 'channel'
        ? []
        : await db
            .select({
              userId: conversationMembers.userId,
              isLocked: conversationMembers.isLocked,
            })
            .from(conversationMembers)
            .where(eq(conversationMembers.conversationId, msg.conversationId));

    if (conv.type !== 'channel') {
      const myMembership = members.find((m) => m.userId === me.id);
      if (!myMembership) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      if (myMembership.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This chat is locked. Unlock it to react to messages.',
          code: 'CHAT_LOCKED',
        });
      }

      if (conv.type === 'private') {
        const peer = members.find((m) => m.userId !== me.id);
        if (peer && (await areUsersBlocked(me.id, peer.userId))) {
          return res.status(403).json({
            error: 'Cannot react because this contact is blocked.',
          });
        }
      }
    }

    const [existing] = await db
      .select()
      .from(messageReactions)
      .where(and(eq(messageReactions.messageId, msg.id), eq(messageReactions.userId, me.id)))
      .limit(1);

    const now = new Date();
    let action: 'added' | 'updated' | 'removed' = 'added';

    if (removeRequested || (existing && existing.emoji === rawEmoji)) {
      if (existing) {
        await db.delete(messageReactions).where(eq(messageReactions.id, existing.id));
      }
      action = 'removed';
    } else if (existing) {
      await db
        .update(messageReactions)
        .set({ emoji: rawEmoji, updatedAt: now })
        .where(eq(messageReactions.id, existing.id));
      action = 'updated';
    } else {
      await db.insert(messageReactions).values({
        messageId: msg.id,
        userId: me.id,
        emoji: rawEmoji,
        createdAt: now,
        updatedAt: now,
      });
      action = 'added';
    }

    let myReactions: Awaited<ReturnType<typeof getMessageReactionsForViewer>> = [];
    if (conv.type === 'channel') {
      myReactions = await getMessageReactionsForViewer(msg.id, me.id);
      for (const uid of getOnlineUserIds()) {
        const viewerReactions =
          uid === me.id ? myReactions : await getMessageReactionsForViewer(msg.id, uid);
        emitToUser(uid, 'message:reactions', {
          conversationId: msg.conversationId,
          messageId: msg.id,
          reactions: viewerReactions,
        });
      }
    } else {
      for (const member of members) {
        const memberReactions = await getMessageReactionsForViewer(msg.id, member.userId);
        if (member.userId === me.id) {
          myReactions = memberReactions;
        }
        emitToUserRespectingLock(member.userId, Boolean(member.isLocked), 'message:reactions', {
          conversationId: msg.conversationId,
          messageId: msg.id,
          reactions: memberReactions,
        });
      }
    }

    res.json({
      ok: true,
      action,
      messageId: msg.id,
      conversationId: msg.conversationId,
      reactions: myReactions,
    });
  } catch (error) {
    console.error('React to message error:', error);
    res.status(500).json({ error: 'Unable to update reaction.' });
  }
});

// POLL VOTING ENDPOINT
router.post('/polls/:pollId/vote', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const pollId = Number(req.params.pollId);
    const optionId = Number(req.body.optionId);
    if (!Number.isInteger(pollId) || pollId <= 0 || !Number.isInteger(optionId) || optionId <= 0) {
      return res.status(400).json({ error: 'Valid poll ID and option ID are required.' });
    }

    const [pollRow] = await db
      .select()
      .from(polls)
      .where(eq(polls.id, pollId))
      .limit(1);

    if (!pollRow) {
      return res.status(404).json({ error: 'Poll not found.' });
    }

    const [msg] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, pollRow.messageId))
      .limit(1);

    if (!msg || msg.deletedForEveryone) {
      return res.status(404).json({ error: 'Poll message no longer exists.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, pollRow.conversationId))
      .limit(1);

    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    const members =
      conv.type === 'channel'
        ? []
        : await db
            .select({
              userId: conversationMembers.userId,
              isLocked: conversationMembers.isLocked,
            })
            .from(conversationMembers)
            .where(eq(conversationMembers.conversationId, pollRow.conversationId));

    if (conv.type !== 'channel') {
      const myMembership = members.find((m) => m.userId === me.id);
      if (!myMembership) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      if (myMembership.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This chat is locked. Unlock it to vote.',
          code: 'CHAT_LOCKED',
        });
      }

      if (conv.type === 'private') {
        const peer = members.find((m) => m.userId !== me.id);
        if (peer && (await areUsersBlocked(me.id, peer.userId))) {
          return res.status(403).json({
            error: 'Cannot vote because this contact is blocked.',
          });
        }
      }
    }

    if (pollRow.endsAt && new Date() >= pollRow.endsAt) {
      return res.status(400).json({
        error: 'This poll has ended. Voting is closed.',
        code: 'POLL_ENDED',
      });
    }

    const [opt] = await db
      .select()
      .from(pollOptions)
      .where(and(eq(pollOptions.id, optionId), eq(pollOptions.pollId, pollId)))
      .limit(1);

    if (!opt) {
      return res.status(404).json({ error: 'Poll option not found.' });
    }

    await db.transaction(async (tx) => {
      const existingVotes = await tx
        .select()
        .from(pollVotes)
        .where(and(eq(pollVotes.pollId, pollId), eq(pollVotes.userId, me.id)));

      const alreadyOnThisOption = existingVotes.find((v) => v.optionId === optionId);

      if (pollRow.allowMultiple) {
        if (alreadyOnThisOption) {
          await tx.delete(pollVotes).where(eq(pollVotes.id, alreadyOnThisOption.id));
        } else {
          await tx
            .insert(pollVotes)
            .values({ pollId, optionId, userId: me.id })
            .onConflictDoNothing();
        }
      } else {
        if (alreadyOnThisOption) {
          await tx
            .delete(pollVotes)
            .where(and(eq(pollVotes.pollId, pollId), eq(pollVotes.userId, me.id)));
        } else {
          if (existingVotes.length > 0) {
            await tx
              .delete(pollVotes)
              .where(and(eq(pollVotes.pollId, pollId), eq(pollVotes.userId, me.id)));
          }
          await tx
            .insert(pollVotes)
            .values({ pollId, optionId, userId: me.id })
            .onConflictDoNothing();
        }
      }
    });

    let myPoll: Awaited<ReturnType<typeof getPollForViewer>> = null;
    if (conv.type === 'channel') {
      myPoll = await getPollForViewer(pollId, me.id);
      for (const uid of getOnlineUserIds()) {
        const viewerPoll = uid === me.id ? myPoll : await getPollForViewer(pollId, uid);
        if (viewerPoll) {
          emitToUser(uid, 'message:poll_updated', {
            conversationId: pollRow.conversationId,
            messageId: pollRow.messageId,
            poll: viewerPoll,
          });
        }
      }
    } else {
      for (const member of members) {
        const memberPoll = await getPollForViewer(pollId, member.userId);
        if (member.userId === me.id) {
          myPoll = memberPoll;
        }
        if (memberPoll) {
          emitToUserRespectingLock(member.userId, Boolean(member.isLocked), 'message:poll_updated', {
            conversationId: pollRow.conversationId,
            messageId: pollRow.messageId,
            poll: memberPoll,
          });
        }
      }
    }

    res.json({
      ok: true,
      messageId: pollRow.messageId,
      conversationId: pollRow.conversationId,
      poll: myPoll,
    });
  } catch (error) {
    console.error('Poll vote error:', error);
    res.status(500).json({ error: 'Unable to record vote.' });
  }
});

export default router;
