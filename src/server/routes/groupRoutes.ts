import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  blockedUsers,
  conversationMembers,
  conversations,
  groupMembers,
  groups,
  mediaFiles,
  messages,
  users,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../auth.ts';
import {
  buildMediaThumbUrl,
  formatMessagesForUser,
  getAliasMap,
  getConversationSummary,
  getMemberLockStatus,
} from '../helpers.ts';
import { emitToConversation, emitToUser } from '../realtime.ts';
import { readUploadAsBase64, uploadMiddleware } from '../storage.ts';

const router = Router();

async function getGroupDetailPayload(conversationId: number, viewerId?: number) {
  const [group] = await db
    .select()
    .from(groups)
    .where(eq(groups.conversationId, conversationId))
    .limit(1);

  if (!group) return null;

  const memberRows = await db
    .select({
      userId: groupMembers.userId,
      role: groupMembers.role,
      joinedAt: groupMembers.joinedAt,
      fullName: users.fullName,
      avatarUrl: users.avatarUrl,
      privacyProfilePhoto: users.privacyProfilePhoto,
      privacyAbout: users.privacyAbout,
      privacyLastSeen: users.privacyLastSeen,
      about: users.about,
      isOnline: users.isOnline,
      isVerified: users.isVerified,
      isAdmin: users.isAdmin,
    })
    .from(groupMembers)
    .innerJoin(users, eq(groupMembers.userId, users.id))
    .where(eq(groupMembers.groupId, group.id));

  const memberIds = memberRows.map((m) => m.userId);
  const [aliasMap, blockRows] = await Promise.all([
    viewerId ? getAliasMap(viewerId, memberIds) : Promise.resolve(new Map<number, string>()),
    viewerId && memberIds.length > 0
      ? db
          .select()
          .from(blockedUsers)
          .where(
            or(
              and(eq(blockedUsers.blockerId, viewerId), inArray(blockedUsers.blockedId, memberIds)),
              and(inArray(blockedUsers.blockerId, memberIds), eq(blockedUsers.blockedId, viewerId))
            )
          )
      : Promise.resolve([]),
  ]);
  const blockedPeerIds = new Set<number>();
  if (viewerId) {
    for (const b of blockRows) {
      blockedPeerIds.add(b.blockerId === viewerId ? b.blockedId : b.blockerId);
    }
  }

  const sharedMediaRows = await db
    .select({
      messageId: messages.id,
      type: messages.type,
      createdAt: messages.createdAt,
      uuid: mediaFiles.uuid,
      originalName: mediaFiles.originalName,
      mimeType: mediaFiles.mimeType,
    })
    .from(messages)
    .innerJoin(mediaFiles, eq(messages.mediaId, mediaFiles.id))
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.isViewOnce, false),
        eq(messages.deletedForEveryone, false)
      )
    );

  return {
    group: {
      id: group.id,
      conversationId: group.conversationId,
      name: group.name,
      description: group.description,
      avatarUrl: group.avatarUrl,
      isVerified: Boolean(group.isVerified),
      createdBy: group.createdBy,
      createdAt: group.createdAt.toISOString(),
    },
    members: memberRows.map((m) => {
      const isSelf = viewerId !== undefined && m.userId === viewerId;
      const isBlocked = !isSelf && !m.isAdmin && blockedPeerIds.has(m.userId);
      const hideAvatar = !isSelf && !m.isAdmin && (isBlocked || m.privacyProfilePhoto === 'nobody');
      const hideAbout = !isSelf && !m.isAdmin && (isBlocked || m.privacyAbout === 'nobody');
      const hideOnline = !isSelf && (isBlocked || m.privacyLastSeen === 'nobody');
      return {
        id: m.userId,
        fullName: (m.isAdmin ? null : aliasMap.get(m.userId)) || m.fullName,
        registeredName: m.fullName,
        customName: m.isAdmin ? null : aliasMap.get(m.userId) || null,
        avatarUrl: hideAvatar ? null : m.avatarUrl,
        about: hideAbout ? '' : m.about,
        isVerified: Boolean(m.isVerified),
        nameLocked: Boolean(m.isAdmin),
        isOnline: hideOnline ? false : m.isOnline,
        role: m.role as 'admin' | 'member',
        joinedAt: m.joinedAt.toISOString(),
      };
    }),
    sharedMedia: sharedMediaRows
      .filter((m) => m.type === 'image' || m.type === 'video' || m.type === 'document')
      .map((m) => ({
        messageId: m.messageId,
        type: m.type,
        url: `/api/media/${m.uuid}`,
        thumbUrl: buildMediaThumbUrl(m.uuid, m.mimeType, false),
        originalName: m.originalName,
        mimeType: m.mimeType,
        createdAt: m.createdAt.toISOString(),
      })),
  };
}

router.post('/', requireAuth, uploadMiddleware.single('avatar'), async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim().slice(0, 500);
    let memberIds: number[] = [];

    if (Array.isArray(req.body.memberIds)) {
      memberIds = req.body.memberIds.map(Number);
    } else if (typeof req.body.memberIds === 'string') {
      try {
        const parsed = JSON.parse(req.body.memberIds) as unknown;
        if (Array.isArray(parsed)) memberIds = parsed.map(Number);
      } catch {
        memberIds = req.body.memberIds.split(',').map((s: string) => Number(s.trim()));
      }
    }

    memberIds = Array.from(
      new Set(memberIds.filter((id) => Number.isInteger(id) && id > 0 && id !== me.id))
    );

    if (name.length < 1 || name.length > 80) {
      return res.status(400).json({ error: 'Group name must be between 1 and 80 characters.' });
    }

    if (memberIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one member to create a group.' });
    }

    // Verify all invited users exist
    const validUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, memberIds));
    const validMemberIds = validUsers.map((u) => u.id);

    if (validMemberIds.length === 0) {
      return res.status(400).json({ error: 'No valid users selected.' });
    }

    let avatarUrl: string | null = null;
    if (req.file && req.file.mimetype.startsWith('image/')) {
      const uuid = crypto.randomUUID();
      await db.insert(mediaFiles).values({
        uuid,
        uploaderId: me.id,
        scope: 'group_avatar',
        storageFilename: req.file.filename,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
        dataBase64: readUploadAsBase64(req.file.filename),
      });
      avatarUrl = `/api/media/${uuid}`;
    }

    const result = await db.transaction(async (tx) => {
      const [conv] = await tx
        .insert(conversations)
        .values({ type: 'group' })
        .returning();

      const [group] = await tx
        .insert(groups)
        .values({
          conversationId: conv.id,
          name,
          description,
          avatarUrl,
          createdBy: me.id,
        })
        .returning();

      const allParticipants = [
        { userId: me.id, role: 'admin' },
        ...validMemberIds.map((uid) => ({ userId: uid, role: 'member' })),
      ];

      await tx.insert(conversationMembers).values(
        allParticipants.map((p) => ({
          conversationId: conv.id,
          userId: p.userId,
          role: p.role,
        }))
      );

      await tx.insert(groupMembers).values(
        allParticipants.map((p) => ({
          groupId: group.id,
          userId: p.userId,
          role: p.role,
          addedBy: me.id,
        }))
      );

      const [sysMsg] = await tx
        .insert(messages)
        .values({
          conversationId: conv.id,
          senderId: me.id,
          type: 'system',
          content: `${me.fullName} created group "${name}"`,
        })
        .returning();

      await tx
        .update(conversations)
        .set({ lastMessageId: sysMsg.id, lastMessageAt: sysMsg.createdAt })
        .where(eq(conversations.id, conv.id));

      return { conv, group, sysMsg, allParticipants };
    });

    for (const p of result.allParticipants) {
      const summary = await getConversationSummary(result.conv.id, p.userId);
      const [formattedMsg] = await formatMessagesForUser([result.sysMsg], p.userId);
      if (p.userId !== me.id) {
        emitToUser(p.userId, 'conversation:new', {
          conversation: summary,
          message: formattedMsg,
        });
      }
    }

    const mySummary = await getConversationSummary(result.conv.id, me.id);
    res.status(201).json({ conversation: mySummary });
  } catch (error) {
    console.error('Create group error:', error);
    res.status(500).json({ error: 'Unable to create group.' });
  }
});

router.get('/:conversationId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const lockStatus = await getMemberLockStatus(conversationId, me.id);
    if (!lockStatus.exists) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (lockStatus.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({
        error: 'This group chat is locked. Unlock it to view group details.',
        code: 'CHAT_LOCKED',
      });
    }

    const detail = await getGroupDetailPayload(conversationId, me.id);
    if (!detail) {
      return res.status(404).json({ error: 'Group not found.' });
    }

    res.json(detail);
  } catch (error) {
    console.error('Get group details error:', error);
    res.status(500).json({ error: 'Unable to fetch group details.' });
  }
});

router.patch(
  '/:conversationId',
  requireAuth,
  uploadMiddleware.single('avatar'),
  async (req: AuthRequest, res) => {
    try {
      const me = req.authUser!;
      const conversationId = Number(req.params.conversationId);
      if (!Number.isInteger(conversationId) || conversationId <= 0) {
        return res.status(400).json({ error: 'Invalid conversation ID.' });
      }

      const [group] = await db
        .select()
        .from(groups)
        .where(eq(groups.conversationId, conversationId))
        .limit(1);
      if (!group) {
        return res.status(404).json({ error: 'Group not found.' });
      }

      const lockStatus = await getMemberLockStatus(conversationId, me.id);
      if (lockStatus.exists && lockStatus.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This group chat is locked. Unlock it before editing.',
          code: 'CHAT_LOCKED',
        });
      }

      const [myMember] = await db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, me.id)))
        .limit(1);

      if (!myMember || myMember.role !== 'admin') {
        return res.status(403).json({ error: 'Only group admins can edit group details.' });
      }

      const updates: Partial<typeof groups.$inferInsert> = { updatedAt: new Date() };
      if (typeof req.body.name === 'string') {
        const cleanName = req.body.name.trim();
        if (cleanName.length < 1 || cleanName.length > 80) {
          return res.status(400).json({ error: 'Group name must be 1 to 80 characters.' });
        }
        updates.name = cleanName;
      }
      if (typeof req.body.description === 'string') {
        updates.description = req.body.description.trim().slice(0, 500);
      }
      if (req.file && req.file.mimetype.startsWith('image/')) {
        const uuid = crypto.randomUUID();
        await db.insert(mediaFiles).values({
          uuid,
          uploaderId: me.id,
          conversationId,
          scope: 'group_avatar',
          storageFilename: req.file.filename,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          dataBase64: readUploadAsBase64(req.file.filename),
        });
        updates.avatarUrl = `/api/media/${uuid}`;
      }

      await db.update(groups).set(updates).where(eq(groups.id, group.id));

      const detail = await getGroupDetailPayload(conversationId, me.id);
      await emitToConversation(conversationId, 'group:updated', {
        conversationId,
        ...detail,
      });

      res.json(detail);
    } catch (error) {
      console.error('Update group error:', error);
      res.status(500).json({ error: 'Unable to update group.' });
    }
  }
);

router.post('/:conversationId/members', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.conversationId);
    const userIds: number[] = Array.isArray(req.body.userIds)
      ? req.body.userIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];

    if (!Number.isInteger(conversationId) || userIds.length === 0) {
      return res.status(400).json({ error: 'Valid conversation and user IDs required.' });
    }

    const [group] = await db
      .select()
      .from(groups)
      .where(eq(groups.conversationId, conversationId))
      .limit(1);
    if (!group) return res.status(404).json({ error: 'Group not found.' });

    const lockStatus = await getMemberLockStatus(conversationId, me.id);
    if (lockStatus.exists && lockStatus.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({
        error: 'This group chat is locked. Unlock it before adding members.',
        code: 'CHAT_LOCKED',
      });
    }

    const [myMember] = await db
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, me.id)))
      .limit(1);

    if (!myMember || myMember.role !== 'admin') {
      return res.status(403).json({ error: 'Only group admins can add members.' });
    }

    const validUsers = await db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(inArray(users.id, userIds));

    for (const u of validUsers) {
      await db
        .insert(conversationMembers)
        .values({ conversationId, userId: u.id, role: 'member' })
        .onConflictDoNothing();

      await db
        .insert(groupMembers)
        .values({ groupId: group.id, userId: u.id, role: 'member', addedBy: me.id })
        .onConflictDoNothing();

      const summary = await getConversationSummary(conversationId, u.id);
      emitToUser(u.id, 'conversation:new', { conversation: summary });
    }

    if (validUsers.length > 0) {
      const names = validUsers.map((u) => u.fullName).join(', ');
      const [sysMsg] = await db
        .insert(messages)
        .values({
          conversationId,
          senderId: me.id,
          type: 'system',
          content: `${me.fullName} added ${names}`,
        })
        .returning();

      await db
        .update(conversations)
        .set({ lastMessageId: sysMsg.id, lastMessageAt: sysMsg.createdAt })
        .where(eq(conversations.id, conversationId));

      const [formatted] = await formatMessagesForUser([sysMsg], me.id);
      await emitToConversation(conversationId, 'message:new', {
        message: formatted,
      });
    }

    const detail = await getGroupDetailPayload(conversationId, me.id);
    await emitToConversation(conversationId, 'group:updated', {
      conversationId,
      ...detail,
    });

    res.json(detail);
  } catch (error) {
    console.error('Add group members error:', error);
    res.status(500).json({ error: 'Unable to add members.' });
  }
});

router.patch(
  '/:conversationId/members/:userId/role',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const me = req.authUser!;
      const conversationId = Number(req.params.conversationId);
      const targetUserId = Number(req.params.userId);
      const role = req.body.role === 'admin' ? 'admin' : 'member';

      const [group] = await db
        .select()
        .from(groups)
        .where(eq(groups.conversationId, conversationId))
        .limit(1);
      if (!group) return res.status(404).json({ error: 'Group not found.' });

      const lockStatus = await getMemberLockStatus(conversationId, me.id);
      if (lockStatus.exists && lockStatus.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This group chat is locked. Unlock it first.',
          code: 'CHAT_LOCKED',
        });
      }

      const [myMember] = await db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, me.id)))
        .limit(1);

      if (!myMember || myMember.role !== 'admin') {
        return res.status(403).json({ error: 'Only group admins can update member roles.' });
      }

      await db
        .update(groupMembers)
        .set({ role })
        .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, targetUserId)));

      await db
        .update(conversationMembers)
        .set({ role })
        .where(
          and(
            eq(conversationMembers.conversationId, conversationId),
            eq(conversationMembers.userId, targetUserId)
          )
        );

      const detail = await getGroupDetailPayload(conversationId, me.id);
      await emitToConversation(conversationId, 'group:updated', {
        conversationId,
        ...detail,
      });

      res.json(detail);
    } catch (error) {
      console.error('Update member role error:', error);
      res.status(500).json({ error: 'Unable to update member role.' });
    }
  }
);

router.delete(
  '/:conversationId/members/:userId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const me = req.authUser!;
      const conversationId = Number(req.params.conversationId);
      const targetUserId = Number(req.params.userId);

      const [group] = await db
        .select()
        .from(groups)
        .where(eq(groups.conversationId, conversationId))
        .limit(1);
      if (!group) return res.status(404).json({ error: 'Group not found.' });

      const lockStatus = await getMemberLockStatus(conversationId, me.id);
      if (lockStatus.exists && lockStatus.isLocked && !req.chatsUnlocked) {
        return res.status(423).json({
          error: 'This group chat is locked. Unlock it first.',
          code: 'CHAT_LOCKED',
        });
      }

      const [myMember] = await db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, me.id)))
        .limit(1);

      if (!myMember) return res.status(403).json({ error: 'Not a group member.' });

      const isLeaving = targetUserId === me.id;
      if (!isLeaving && myMember.role !== 'admin') {
        return res.status(403).json({ error: 'Only admins can remove other members.' });
      }

      const [targetUser] = await db
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);

      await db
        .delete(groupMembers)
        .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, targetUserId)));

      await db
        .delete(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, conversationId),
            eq(conversationMembers.userId, targetUserId)
          )
        );

      // Ensure at least one admin remains if members remain
      const remaining = await db
        .select()
        .from(groupMembers)
        .where(eq(groupMembers.groupId, group.id));

      if (remaining.length > 0 && !remaining.some((m) => m.role === 'admin')) {
        const nextAdmin = remaining[0];
        await db
          .update(groupMembers)
          .set({ role: 'admin' })
          .where(eq(groupMembers.id, nextAdmin.id));
        await db
          .update(conversationMembers)
          .set({ role: 'admin' })
          .where(
            and(
              eq(conversationMembers.conversationId, conversationId),
              eq(conversationMembers.userId, nextAdmin.userId)
            )
          );
      }

      emitToUser(targetUserId, 'conversation:removed', { conversationId });

      if (remaining.length > 0) {
        const actionText = isLeaving
          ? `${me.fullName} left the group`
          : `${me.fullName} removed ${targetUser?.fullName || 'a member'}`;
        const [sysMsg] = await db
          .insert(messages)
          .values({
            conversationId,
            senderId: me.id,
            type: 'system',
            content: actionText,
          })
          .returning();

        await db
          .update(conversations)
          .set({ lastMessageId: sysMsg.id, lastMessageAt: sysMsg.createdAt })
          .where(eq(conversations.id, conversationId));

        const [formatted] = await formatMessagesForUser([sysMsg], me.id);
        await emitToConversation(conversationId, 'message:new', { message: formatted });

        const detail = await getGroupDetailPayload(conversationId, me.id);
        await emitToConversation(conversationId, 'group:updated', {
          conversationId,
          ...detail,
        });
        return res.json(detail);
      }

      res.json({ ok: true, empty: true });
    } catch (error) {
      console.error('Remove/leave group error:', error);
      res.status(500).json({ error: 'Unable to update group membership.' });
    }
  }
);

router.delete('/:conversationId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.conversationId);

    const [group] = await db
      .select()
      .from(groups)
      .where(eq(groups.conversationId, conversationId))
      .limit(1);
    if (!group) return res.status(404).json({ error: 'Group not found.' });

    const lockStatus = await getMemberLockStatus(conversationId, me.id);
    if (lockStatus.exists && lockStatus.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({
        error: 'This group chat is locked. Unlock it first.',
        code: 'CHAT_LOCKED',
      });
    }

    const [myMember] = await db
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, me.id)))
      .limit(1);

    if (!myMember || (myMember.role !== 'admin' && group.createdBy !== me.id)) {
      return res.status(403).json({ error: 'Only group administrators can delete this group.' });
    }

    const members = await db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, conversationId));

    await db.delete(conversations).where(eq(conversations.id, conversationId));

    for (const m of members) {
      emitToUser(m.userId, 'conversation:removed', { conversationId });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('Delete group error:', error);
    res.status(500).json({ error: 'Unable to delete group.' });
  }
});

export default router;
