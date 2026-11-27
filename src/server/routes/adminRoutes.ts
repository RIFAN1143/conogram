import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  channelFollowers,
  channels,
  conversationMembers,
  conversations,
  groupMembers,
  groups,
  messageReceipts,
  messages,
  users,
} from '../../db/schema.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../auth.ts';
import { formatMessagesForUser, getConversationSummary } from '../helpers.ts';
import {
  emitToConversation,
  emitToUser,
  emitToUserRespectingLock,
  getOnlineUserIds,
  isUserOnline,
} from '../realtime.ts';
import { broadcastUserProfileUpdate } from './userRoutes.ts';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/overview', async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const [allUsers, allGroups, allChannels] = await Promise.all([
      db
        .select({
          id: users.id,
          uid: users.uid,
          fullName: users.fullName,
          email: users.email,
          avatarUrl: users.avatarUrl,
          about: users.about,
          isAdmin: users.isAdmin,
          isVerified: users.isVerified,
          isOnline: users.isOnline,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.id)),
      db
        .select({
          id: groups.id,
          conversationId: groups.conversationId,
          name: groups.name,
          description: groups.description,
          avatarUrl: groups.avatarUrl,
          isVerified: groups.isVerified,
          createdAt: groups.createdAt,
        })
        .from(groups)
        .orderBy(desc(groups.id)),
      db
        .select({
          id: channels.id,
          conversationId: channels.conversationId,
          name: channels.name,
          description: channels.description,
          avatarUrl: channels.avatarUrl,
          isVerified: channels.isVerified,
          createdAt: channels.createdAt,
        })
        .from(channels)
        .orderBy(desc(channels.id)),
    ]);

    const [groupCounts, channelCounts] = await Promise.all([
      db
        .select({
          groupId: groupMembers.groupId,
          count: sql<number>`count(*)::int`,
        })
        .from(groupMembers)
        .groupBy(groupMembers.groupId),
      db
        .select({
          channelId: channelFollowers.channelId,
          count: sql<number>`count(*)::int`,
        })
        .from(channelFollowers)
        .groupBy(channelFollowers.channelId),
    ]);

    const gCountMap = new Map(groupCounts.map((r) => [r.groupId, Number(r.count)]));
    const cCountMap = new Map(channelCounts.map((r) => [r.channelId, Number(r.count)]));

    res.json({
      users: allUsers
        .filter((u) => u.id !== me.id)
        .map((u) => ({
          ...u,
          createdAt: u.createdAt.toISOString(),
        })),
      groups: allGroups.map((g) => ({
        ...g,
        memberCount: gCountMap.get(g.id) || 0,
        createdAt: g.createdAt.toISOString(),
      })),
      channels: allChannels.map((c) => ({
        ...c,
        followerCount: cCountMap.get(c.id) || 0,
        createdAt: c.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Unable to load admin overview.' });
  }
});

router.post('/users/:id/verify', async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    if (typeof req.body.isVerified !== 'boolean') {
      return res.status(400).json({ error: 'isVerified boolean is required.' });
    }

    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (target.isAdmin && !req.body.isVerified) {
      return res.status(400).json({ error: 'Cannot remove verification from official account.' });
    }

    const [updated] = await db
      .update(users)
      .set({ isVerified: req.body.isVerified, updatedAt: new Date() })
      .where(eq(users.id, targetId))
      .returning();

    await broadcastUserProfileUpdate(updated);

    res.json({
      ok: true,
      userId: updated.id,
      isVerified: Boolean(updated.isVerified),
    });
  } catch (error) {
    console.error('Toggle user verification error:', error);
    res.status(500).json({ error: 'Unable to update user verification.' });
  }
});

router.post('/groups/:conversationId/verify', async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }
    if (typeof req.body.isVerified !== 'boolean') {
      return res.status(400).json({ error: 'isVerified boolean is required.' });
    }

    const [group] = await db
      .select()
      .from(groups)
      .where(eq(groups.conversationId, conversationId))
      .limit(1);
    if (!group) {
      return res.status(404).json({ error: 'Group not found.' });
    }

    const [updated] = await db
      .update(groups)
      .set({ isVerified: req.body.isVerified, updatedAt: new Date() })
      .where(eq(groups.id, group.id))
      .returning();

    const gMembers = await db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, group.id));

    await emitToConversation(conversationId, 'group:updated', {
      conversationId,
      group: {
        id: updated.id,
        conversationId: updated.conversationId,
        name: updated.name,
        description: updated.description,
        avatarUrl: updated.avatarUrl,
        isVerified: Boolean(updated.isVerified),
        createdBy: updated.createdBy,
        memberCount: gMembers.length,
        createdAt: updated.createdAt.toISOString(),
      },
    });

    const summary = await getConversationSummary(conversationId, me.id, true);
    res.json({
      ok: true,
      conversationId,
      isVerified: Boolean(updated.isVerified),
      conversation: summary,
    });
  } catch (error) {
    console.error('Toggle group verification error:', error);
    res.status(500).json({ error: 'Unable to update group verification.' });
  }
});

router.post('/channels/:conversationId/verify', async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }
    if (typeof req.body.isVerified !== 'boolean') {
      return res.status(400).json({ error: 'isVerified boolean is required.' });
    }

    const [channelRow] = await db
      .select()
      .from(channels)
      .where(eq(channels.conversationId, conversationId))
      .limit(1);
    if (!channelRow) {
      return res.status(404).json({ error: 'Channel not found.' });
    }

    await db
      .update(channels)
      .set({ isVerified: req.body.isVerified, updatedAt: new Date() })
      .where(eq(channels.id, channelRow.id));

    const mySummary = await getConversationSummary(conversationId, me.id, true);
    for (const uid of getOnlineUserIds()) {
      const summary =
        uid === me.id ? mySummary : await getConversationSummary(conversationId, uid, false);
      if (summary?.channel) {
        emitToUser(uid, 'channel:updated', {
          conversationId,
          channel: summary.channel,
          conversation: summary,
        });
      }
    }

    res.json({
      ok: true,
      conversationId,
      isVerified: Boolean(req.body.isVerified),
      conversation: mySummary,
    });
  } catch (error) {
    console.error('Toggle channel verification error:', error);
    res.status(500).json({ error: 'Unable to update channel verification.' });
  }
});

router.post('/users/:id/moderate', async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0 || targetId === me.id) {
      return res.status(400).json({ error: 'Valid target user ID is required.' });
    }

    const action = String(req.body.action || '');
    if (action !== 'remove_avatar' && action !== 'change_name') {
      return res.status(400).json({ error: 'Invalid moderation action.' });
    }

    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);

    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    let noticeText = '';
    let updatedUser: typeof users.$inferSelect;

    if (action === 'remove_avatar') {
      const [u] = await db
        .update(users)
        .set({ avatarUrl: null, updatedAt: new Date() })
        .where(eq(users.id, targetId))
        .returning();
      updatedUser = u;
      noticeText =
        'Admin removed your profile picture. Do you want to know why? Type "yes" if you want to ask.';
    } else {
      const cleanName = typeof req.body.newName === 'string' ? req.body.newName.trim() : '';
      if (cleanName.length < 2 || cleanName.length > 80) {
        return res.status(400).json({ error: 'New name must be between 2 and 80 characters.' });
      }
      const [u] = await db
        .update(users)
        .set({ fullName: cleanName, updatedAt: new Date() })
        .where(eq(users.id, targetId))
        .returning();
      updatedUser = u;
      noticeText = `Admin changed your name to "${cleanName}". Do you want to know why? Type "yes" if you want to ask.`;
    }

    await broadcastUserProfileUpdate(updatedUser);

    // Ensure 1-on-1 private chat exists between Conogram (me.id) and target user
    const directKey =
      me.id < targetId ? `${me.id}:${targetId}` : `${targetId}:${me.id}`;

    let [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.directKey, directKey))
      .limit(1);

    let wasNewConv = false;
    if (!conv) {
      wasNewConv = true;
      conv = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(conversations)
          .values({ type: 'private', directKey })
          .onConflictDoUpdate({
            target: conversations.directKey,
            set: { directKey },
          })
          .returning();

        await tx
          .insert(conversationMembers)
          .values([
            { conversationId: created.id, userId: me.id, role: 'member' },
            { conversationId: created.id, userId: targetId, role: 'member' },
          ])
          .onConflictDoNothing();

        return created;
      });
    }

    const now = new Date();
    const [insertedMsg] = await db
      .insert(messages)
      .values({
        conversationId: conv.id,
        senderId: me.id,
        type: 'text',
        content: noticeText,
      })
      .returning();

    await db.insert(messageReceipts).values({
      messageId: insertedMsg.id,
      userId: targetId,
      deliveredAt: isUserOnline(targetId) ? now : null,
    });

    await db
      .update(conversations)
      .set({ lastMessageId: insertedMsg.id, lastMessageAt: now })
      .where(eq(conversations.id, conv.id));

    const [targetMembership] = await db
      .select({ isLocked: conversationMembers.isLocked })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, conv.id),
          eq(conversationMembers.userId, targetId)
        )
      )
      .limit(1);

    const [[adminFormatted], [targetFormatted], adminSummary, targetSummary] =
      await Promise.all([
        formatMessagesForUser([insertedMsg], me.id),
        formatMessagesForUser([insertedMsg], targetId),
        getConversationSummary(conv.id, me.id, true),
        getConversationSummary(conv.id, targetId, Boolean(target.isAdmin)),
      ]);

    emitToUserRespectingLock(
      targetId,
      Boolean(targetMembership?.isLocked),
      wasNewConv ? 'conversation:new' : 'message:new',
      {
        message: targetFormatted,
        conversation: targetSummary,
      }
    );

    emitToUser(me.id, wasNewConv ? 'conversation:new' : 'message:new', {
      message: adminFormatted,
      conversation: adminSummary,
    });

    res.json({
      ok: true,
      userId: updatedUser.id,
      fullName: updatedUser.fullName,
      avatarUrl: updatedUser.avatarUrl,
      conversation: adminSummary,
      message: adminFormatted,
    });
  } catch (error) {
    console.error('Admin user moderation error:', error);
    res.status(500).json({ error: 'Unable to apply moderation action.' });
  }
});

export default router;
