import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq, ilike, inArray, ne, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  blockedUsers,
  contactAliases,
  conversationMembers,
  conversations,
  groups,
  mediaFiles,
  messages,
  users,
} from '../../db/schema.ts';
import { requireAuth, sanitizeUserProfile, type AuthRequest } from '../auth.ts';
import { applyUserPrivacy, buildMediaThumbUrl, getAliasMap, getBlockedPeerIds } from '../helpers.ts';
import { emitToUser } from '../realtime.ts';
import { readUploadAsBase64, uploadMiddleware } from '../storage.ts';
import { isValidHexColor, VALID_CHAT_WALLPAPER_IDS } from '../../lib/wallpapers.ts';

const router = Router();

const PRIVACY_LEVELS = new Set(['everyone', 'contacts', 'nobody']);

export async function broadcastUserProfileUpdate(
  updated: typeof users.$inferSelect
): Promise<void> {
  try {
    emitToUser(updated.id, 'user:profile_updated', {
      userId: updated.id,
      avatarUrl: updated.avatarUrl,
      fullName: updated.fullName,
      about: updated.about,
      isVerified: Boolean(updated.isVerified),
      isSelf: true,
    });

    const myConvs = await db
      .select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(eq(conversationMembers.userId, updated.id));

    const peerSet = new Set<number>();
    if (myConvs.length > 0) {
      const convIds = myConvs.map((c) => c.conversationId);
      const peerRows = await db
        .select({ userId: conversationMembers.userId })
        .from(conversationMembers)
        .where(
          and(
            inArray(conversationMembers.conversationId, convIds),
            ne(conversationMembers.userId, updated.id)
          )
        );
      for (const p of peerRows) peerSet.add(p.userId);
    }

    const uniquePeerIds = Array.from(peerSet);
    if (uniquePeerIds.length === 0) return;

    const [blockedSet, aliasRows] = await Promise.all([
      getBlockedPeerIds(updated.id),
      updated.isAdmin
        ? Promise.resolve([])
        : db
            .select({
              ownerId: contactAliases.ownerId,
              customName: contactAliases.customName,
            })
            .from(contactAliases)
            .where(
              and(
                eq(contactAliases.targetUserId, updated.id),
                inArray(contactAliases.ownerId, uniquePeerIds)
              )
            ),
    ]);

    const aliasByOwner = new Map(aliasRows.map((a) => [a.ownerId, a.customName]));

    for (const peerId of uniquePeerIds) {
      const blocked = !updated.isAdmin && blockedSet.has(peerId);
      const customName = updated.isAdmin ? null : aliasByOwner.get(peerId)?.trim() || null;
      emitToUser(peerId, 'user:profile_updated', {
        userId: updated.id,
        avatarUrl:
          blocked || (!updated.isAdmin && updated.privacyProfilePhoto === 'nobody')
            ? null
            : updated.avatarUrl,
        fullName: customName || updated.fullName,
        registeredName: updated.fullName,
        about:
          blocked || (!updated.isAdmin && updated.privacyAbout === 'nobody')
            ? ''
            : updated.about,
        isVerified: Boolean(updated.isVerified),
      });
    }
  } catch (err) {
    console.error('broadcastUserProfileUpdate failed:', err);
  }
}

router.get('/search', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const q = String(req.query.q || '').trim();

    let rows: (typeof users.$inferSelect)[] = [];

    if (q) {
      const matchedByName = await db
        .select()
        .from(users)
        .where(and(ne(users.id, me.id), ilike(users.fullName, `%${q}%`)))
        .limit(30);

      const matchedAliases = await db
        .select({ targetUserId: contactAliases.targetUserId })
        .from(contactAliases)
        .where(
          and(
            eq(contactAliases.ownerId, me.id),
            ilike(contactAliases.customName, `%${q}%`)
          )
        )
        .limit(30);

      const extraIds = matchedAliases
        .map((a) => a.targetUserId)
        .filter((id) => id !== me.id && !matchedByName.some((u) => u.id === id));

      const matchedByAlias =
        extraIds.length > 0
          ? await db.select().from(users).where(inArray(users.id, extraIds))
          : [];

      rows = [...matchedByName, ...matchedByAlias].slice(0, 30);
    } else {
      rows = await db
        .select()
        .from(users)
        .where(ne(users.id, me.id))
        .limit(30);
    }

    if (rows.length === 0) {
      return res.json({ users: [] });
    }

    const userIds = rows.map((r) => r.id);
    const [blockRows, aliasMap] = await Promise.all([
      db
        .select()
        .from(blockedUsers)
        .where(
          or(
            and(eq(blockedUsers.blockerId, me.id), inArray(blockedUsers.blockedId, userIds)),
            and(inArray(blockedUsers.blockerId, userIds), eq(blockedUsers.blockedId, me.id))
          )
        ),
      getAliasMap(me.id, userIds),
    ]);

    const results = rows.map((u) => {
      const iBlocked = blockRows.some((b) => b.blockerId === me.id && b.blockedId === u.id);
      const blockedMe = blockRows.some((b) => b.blockerId === u.id && b.blockedId === me.id);
      return {
        ...applyUserPrivacy(u, iBlocked, blockedMe, aliasMap.get(u.id), me.isAdmin),
        isBlockedByMe: iBlocked,
        hasBlockedMe: blockedMe,
      };
    });

    res.json({ users: results });
  } catch (error) {
    console.error('User search error:', error);
    res.status(500).json({ error: 'Unable to search users.' });
  }
});

router.get('/me/blocked', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const blocks = await db
      .select({
        blockedId: blockedUsers.blockedId,
        createdAt: blockedUsers.createdAt,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
        about: users.about,
      })
      .from(blockedUsers)
      .innerJoin(users, eq(blockedUsers.blockedId, users.id))
      .where(eq(blockedUsers.blockerId, me.id));

    const aliasMap = await getAliasMap(
      me.id,
      blocks.map((b) => b.blockedId)
    );

    res.json({
      blockedUsers: blocks.map((b) => ({
        id: b.blockedId,
        fullName: aliasMap.get(b.blockedId) || b.fullName,
        avatarUrl: b.avatarUrl,
        about: b.about,
        blockedAt: b.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Fetch blocked users error:', error);
    res.status(500).json({ error: 'Unable to fetch blocked users.' });
  }
});

router.patch('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };

    if (typeof req.body.fullName === 'string') {
      const name = req.body.fullName.trim();
      if (name.length < 2 || name.length > 80) {
        return res.status(400).json({ error: 'Full name must be 2 to 80 characters.' });
      }
      updates.fullName = name;
    }

    if (typeof req.body.about === 'string') {
      updates.about = req.body.about.trim().slice(0, 160);
    }

    if (typeof req.body.privacyLastSeen === 'string' && PRIVACY_LEVELS.has(req.body.privacyLastSeen)) {
      updates.privacyLastSeen = req.body.privacyLastSeen;
    }
    if (
      typeof req.body.privacyProfilePhoto === 'string' &&
      PRIVACY_LEVELS.has(req.body.privacyProfilePhoto)
    ) {
      updates.privacyProfilePhoto = req.body.privacyProfilePhoto;
    }
    if (typeof req.body.privacyAbout === 'string' && PRIVACY_LEVELS.has(req.body.privacyAbout)) {
      updates.privacyAbout = req.body.privacyAbout;
    }
    if (typeof req.body.privacyReadReceipts === 'boolean') {
      updates.privacyReadReceipts = req.body.privacyReadReceipts;
    }
    if (typeof req.body.notificationsEnabled === 'boolean') {
      updates.notificationsEnabled = req.body.notificationsEnabled;
    }
    if (typeof req.body.soundEnabled === 'boolean') {
      updates.soundEnabled = req.body.soundEnabled;
    }
    if (typeof req.body.showMessagePreview === 'boolean') {
      updates.showMessagePreview = req.body.showMessagePreview;
    }
    if (typeof req.body.chatWallpaper === 'string') {
      if (!VALID_CHAT_WALLPAPER_IDS.has(req.body.chatWallpaper)) {
        return res.status(400).json({ error: 'Invalid chat background selected.' });
      }
      updates.chatWallpaper = req.body.chatWallpaper;
      if (req.body.chatWallpaper !== 'custom' && req.body.chatWallpaperUrl === undefined) {
        updates.chatWallpaperUrl = null;
      }
    }
    if (req.body.chatWallpaperUrl !== undefined) {
      if (req.body.chatWallpaperUrl === null || req.body.chatWallpaperUrl === '') {
        updates.chatWallpaperUrl = null;
      } else if (
        typeof req.body.chatWallpaperUrl === 'string' &&
        req.body.chatWallpaperUrl.startsWith('/api/media/')
      ) {
        updates.chatWallpaperUrl = req.body.chatWallpaperUrl;
      } else {
        return res.status(400).json({ error: 'Invalid custom wallpaper URL.' });
      }
    }
    if (req.body.chatWallpaperOpacity !== undefined) {
      const opacity = Math.round(Number(req.body.chatWallpaperOpacity));
      if (!Number.isFinite(opacity) || opacity < 10 || opacity > 100) {
        return res.status(400).json({ error: 'Wallpaper opacity must be between 10% and 100%.' });
      }
      updates.chatWallpaperOpacity = opacity;
    }
    if (typeof req.body.chatBubbleColor === 'string') {
      const color = req.body.chatBubbleColor.trim();
      if (!isValidHexColor(color)) {
        return res.status(400).json({ error: 'Invalid chat text box color.' });
      }
      updates.chatBubbleColor = color;
    }
    if (typeof req.body.chatThemeMode === 'string') {
      const modeName = req.body.chatThemeMode.trim().slice(0, 50);
      if (!modeName) {
        return res.status(400).json({ error: 'Mode name cannot be empty.' });
      }
      updates.chatThemeMode = modeName;
    }

    if (req.body.saveAsMode === true) {
      const nextWallpaper = String(updates.chatWallpaper ?? me.chatWallpaper);
      const nextUrl =
        updates.chatWallpaperUrl !== undefined
          ? updates.chatWallpaperUrl
          : me.chatWallpaperUrl;
      const nextOpacity = Number(
        updates.chatWallpaperOpacity ?? me.chatWallpaperOpacity ?? 45
      );
      const nextBubbleColor = String(
        updates.chatBubbleColor ?? me.chatBubbleColor ?? '#005C4B'
      );
      const nextName = String(
        updates.chatThemeMode ?? me.chatThemeMode ?? 'Custom Mode'
      ).slice(0, 50);

      const currentModes = Array.isArray(me.savedChatModes) ? me.savedChatModes : [];
      const existingIdx = currentModes.findIndex(
        (m) => m.name.toLowerCase() === nextName.toLowerCase()
      );
      const modeEntry = {
        id:
          existingIdx >= 0
            ? currentModes[existingIdx].id
            : crypto.randomUUID().slice(0, 10),
        name: nextName,
        wallpaper: nextWallpaper,
        wallpaperUrl: nextUrl || null,
        opacity: nextOpacity,
        bubbleColor: nextBubbleColor,
      };
      const nextModes =
        existingIdx >= 0
          ? currentModes.map((m, idx) => (idx === existingIdx ? modeEntry : m))
          : [modeEntry, ...currentModes].slice(0, 12);
      updates.savedChatModes = nextModes;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, me.id))
      .returning();

    if (
      updates.fullName !== undefined ||
      updates.about !== undefined ||
      updates.privacyProfilePhoto !== undefined ||
      updates.privacyAbout !== undefined
    ) {
      await broadcastUserProfileUpdate(updated);
    }

    res.json({ user: sanitizeUserProfile(updated, true) });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Unable to update profile.' });
  }
});

router.post(
  '/me/wallpaper',
  requireAuth,
  uploadMiddleware.single('wallpaper'),
  async (req: AuthRequest, res) => {
    try {
      const me = req.authUser!;
      const file = req.file;
      if (!file || !file.mimetype.startsWith('image/')) {
        return res.status(400).json({ error: 'Please upload a valid image file.' });
      }

      const uuid = crypto.randomUUID();
      await db.insert(mediaFiles).values({
        uuid,
        uploaderId: me.id,
        scope: 'wallpaper',
        storageFilename: file.filename,
        originalName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        dataBase64: readUploadAsBase64(file.filename),
      });

      const wallpaperUrl = `/api/media/${uuid}`;
      res.json({ wallpaperUrl });
    } catch (error) {
      console.error('Upload wallpaper error:', error);
      res.status(500).json({ error: 'Unable to upload wallpaper image.' });
    }
  }
);

router.delete('/me/wallpaper-modes/:modeId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const modeId = String(req.params.modeId || '').trim();
    const currentModes = Array.isArray(me.savedChatModes) ? me.savedChatModes : [];
    const nextModes = currentModes.filter((m) => m.id !== modeId);

    const [updated] = await db
      .update(users)
      .set({ savedChatModes: nextModes, updatedAt: new Date() })
      .where(eq(users.id, me.id))
      .returning();

    res.json({ user: sanitizeUserProfile(updated, true) });
  } catch (error) {
    console.error('Delete chat mode error:', error);
    res.status(500).json({ error: 'Unable to delete saved mode.' });
  }
});

router.post(
  '/me/avatar',
  requireAuth,
  uploadMiddleware.single('avatar'),
  async (req: AuthRequest, res) => {
    try {
      const me = req.authUser!;
      const file = req.file;
      if (!file || !file.mimetype.startsWith('image/')) {
        return res.status(400).json({ error: 'Please upload a valid image file.' });
      }

      const uuid = crypto.randomUUID();
      await db.insert(mediaFiles).values({
        uuid,
        uploaderId: me.id,
        scope: 'avatar',
        storageFilename: file.filename,
        originalName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        dataBase64: readUploadAsBase64(file.filename),
      });

      const avatarUrl = `/api/media/${uuid}`;
      const [updated] = await db
        .update(users)
        .set({ avatarUrl, updatedAt: new Date() })
        .where(eq(users.id, me.id))
        .returning();

      await broadcastUserProfileUpdate(updated);

      res.json({ user: sanitizeUserProfile(updated, true) });
    } catch (error) {
      console.error('Upload avatar error:', error);
      res.status(500).json({ error: 'Unable to update profile picture.' });
    }
  }
);

router.put('/:id/alias', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0 || targetId === me.id) {
      return res.status(400).json({ error: 'Invalid friend user ID.' });
    }

    const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (target.isAdmin) {
      return res.status(403).json({ error: "This account's name cannot be changed." });
    }

    const rawName = typeof req.body.customName === 'string' ? req.body.customName.trim() : '';
    if (rawName.length > 80) {
      return res.status(400).json({ error: 'Custom friend name must be 80 characters or fewer.' });
    }

    if (!rawName) {
      await db
        .delete(contactAliases)
        .where(
          and(
            eq(contactAliases.ownerId, me.id),
            eq(contactAliases.targetUserId, targetId)
          )
        );
    } else {
      await db
        .insert(contactAliases)
        .values({
          ownerId: me.id,
          targetUserId: targetId,
          customName: rawName,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [contactAliases.ownerId, contactAliases.targetUserId],
          set: {
            customName: rawName,
            updatedAt: new Date(),
          },
        });
    }

    emitToUser(me.id, 'alias:updated', {
      targetUserId: targetId,
      customName: rawName || null,
      displayName: rawName || target.fullName,
    });

    res.json({
      ok: true,
      targetUserId: targetId,
      customName: rawName || null,
      displayName: rawName || target.fullName,
      registeredName: target.fullName,
    });
  } catch (error) {
    console.error('Update contact alias error:', error);
    res.status(500).json({ error: 'Unable to save custom friend name.' });
  }
});

router.get('/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const [blocks, aliasMap] = await Promise.all([
      db
        .select()
        .from(blockedUsers)
        .where(
          or(
            and(eq(blockedUsers.blockerId, me.id), eq(blockedUsers.blockedId, targetId)),
            and(eq(blockedUsers.blockerId, targetId), eq(blockedUsers.blockedId, me.id))
          )
        ),
      getAliasMap(me.id, [targetId]),
    ]);

    const isBlockedByMe = blocks.some((b) => b.blockerId === me.id && b.blockedId === targetId);
    const hasBlockedMe = blocks.some((b) => b.blockerId === targetId && b.blockedId === me.id);

    // Find common groups (exclude locked groups unless unlocked in session)
    const myGroupConvs = await db
      .select({
        conversationId: conversationMembers.conversationId,
        isLocked: conversationMembers.isLocked,
      })
      .from(conversationMembers)
      .innerJoin(conversations, eq(conversationMembers.conversationId, conversations.id))
      .where(and(eq(conversationMembers.userId, me.id), eq(conversations.type, 'group')));

    const accessibleGroupConvs = myGroupConvs.filter(
      (c) => !c.isLocked || Boolean(req.chatsUnlocked)
    );

    let commonGroups: {
      id: number;
      conversationId: number;
      name: string;
      avatarUrl: string | null;
      isVerified: boolean;
    }[] = [];
    if (accessibleGroupConvs.length > 0 && targetId !== me.id) {
      const convIds = accessibleGroupConvs.map((c) => c.conversationId);
      const shared = await db
        .select({
          id: groups.id,
          conversationId: groups.conversationId,
          name: groups.name,
          avatarUrl: groups.avatarUrl,
          isVerified: groups.isVerified,
        })
        .from(conversationMembers)
        .innerJoin(groups, eq(conversationMembers.conversationId, groups.conversationId))
        .where(
          and(
            eq(conversationMembers.userId, targetId),
            inArray(conversationMembers.conversationId, convIds)
          )
        );
      commonGroups = shared;
    }

    // Shared media in private conversation (omit if locked & not unlocked)
    const directKey =
      me.id < targetId ? `${me.id}:${targetId}` : `${targetId}:${me.id}`;
    const [privateConv] = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.directKey, directKey))
      .limit(1);

    let sharedMedia: {
      messageId: number;
      type: string;
      url: string;
      thumbUrl: string | null;
      originalName: string;
      mimeType: string;
      createdAt: string;
    }[] = [];

    if (privateConv) {
      const [myPrivMem] = await db
        .select({ isLocked: conversationMembers.isLocked })
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, privateConv.id),
            eq(conversationMembers.userId, me.id)
          )
        )
        .limit(1);

      const isPrivateLocked = Boolean(myPrivMem?.isLocked) && !req.chatsUnlocked;

      if (!isPrivateLocked) {
        const mediaMsgs = await db
          .select({
            messageId: messages.id,
            type: messages.type,
            isViewOnce: messages.isViewOnce,
            deletedForEveryone: messages.deletedForEveryone,
            createdAt: messages.createdAt,
            uuid: mediaFiles.uuid,
            originalName: mediaFiles.originalName,
            mimeType: mediaFiles.mimeType,
          })
          .from(messages)
          .innerJoin(mediaFiles, eq(messages.mediaId, mediaFiles.id))
          .where(
            and(
              eq(messages.conversationId, privateConv.id),
              eq(messages.isViewOnce, false),
              eq(messages.deletedForEveryone, false)
            )
          );

        sharedMedia = mediaMsgs
          .filter((m) => m.type === 'image' || m.type === 'video' || m.type === 'document')
          .map((m) => ({
            messageId: m.messageId,
            type: m.type,
            url: `/api/media/${m.uuid}`,
            thumbUrl: buildMediaThumbUrl(m.uuid, m.mimeType, false),
            originalName: m.originalName,
            mimeType: m.mimeType,
            createdAt: m.createdAt.toISOString(),
          }));
      }
    }

    res.json({
      user: {
        ...applyUserPrivacy(target, isBlockedByMe, hasBlockedMe, aliasMap.get(targetId), me.isAdmin),
        isBlockedByMe,
        hasBlockedMe,
      },
      commonGroups,
      sharedMedia,
    });
  } catch (error) {
    console.error('Get user profile error:', error);
    res.status(500).json({ error: 'Unable to fetch user profile.' });
  }
});

router.post('/:id/block', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0 || targetId === me.id) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    await db
      .insert(blockedUsers)
      .values({ blockerId: me.id, blockedId: targetId })
      .onConflictDoNothing();

    emitToUser(targetId, 'block:update', { userId: me.id, blocked: true });
    res.json({ ok: true, isBlockedByMe: true });
  } catch (error) {
    console.error('Block user error:', error);
    res.status(500).json({ error: 'Unable to block user.' });
  }
});

router.delete('/:id/block', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    await db
      .delete(blockedUsers)
      .where(and(eq(blockedUsers.blockerId, me.id), eq(blockedUsers.blockedId, targetId)));

    emitToUser(targetId, 'block:update', { userId: me.id, blocked: false });
    res.json({ ok: true, isBlockedByMe: false });
  } catch (error) {
    console.error('Unblock user error:', error);
    res.status(500).json({ error: 'Unable to unblock user.' });
  }
});

export default router;
