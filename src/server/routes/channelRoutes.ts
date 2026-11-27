import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  channelFollowers,
  channels,
  conversations,
  mediaFiles,
  messages,
} from '../../db/schema.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../auth.ts';
import { buildMediaThumbUrl, getConversationSummary } from '../helpers.ts';
import { emitToUser, getOnlineUserIds } from '../realtime.ts';
import { readUploadAsBase64, uploadMiddleware } from '../storage.ts';

const router = Router();

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const rows = await db
      .select({ conversationId: channels.conversationId })
      .from(channels)
      .orderBy(desc(channels.createdAt));

    const summaries = await Promise.all(
      rows.map((r) => getConversationSummary(r.conversationId, me.id, me.isAdmin))
    );

    const valid = summaries
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .sort(
        (a, b) =>
          new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      );

    res.json({ channels: valid });
  } catch (error) {
    console.error('List channels error:', error);
    res.status(500).json({ error: 'Unable to fetch channels.' });
  }
});

router.post(
  '/',
  requireAuth,
  requireAdmin,
  uploadMiddleware.single('avatar'),
  async (req: AuthRequest, res) => {
    try {
      const me = req.authUser!;
      const name = String(req.body.name || '').trim();
      const description = String(req.body.description || '').trim().slice(0, 500);
      const isVerified =
        req.body.isVerified === undefined
          ? true
          : req.body.isVerified === true ||
            req.body.isVerified === 'true' ||
            req.body.isVerified === '1';

      if (name.length < 1 || name.length > 80) {
        return res
          .status(400)
          .json({ error: 'Channel name must be between 1 and 80 characters.' });
      }

      let avatarUrl: string | null = null;
      if (req.file && req.file.mimetype.startsWith('image/')) {
        const uuid = crypto.randomUUID();
        await db.insert(mediaFiles).values({
          uuid,
          uploaderId: me.id,
          scope: 'channel_avatar',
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
          .values({ type: 'channel' })
          .returning();

        const [channel] = await tx
          .insert(channels)
          .values({
            conversationId: conv.id,
            name,
            description,
            avatarUrl,
            isVerified,
            createdBy: me.id,
          })
          .returning();

        return { conv, channel };
      });

      const mySummary = await getConversationSummary(result.conv.id, me.id, true);

      for (const uid of getOnlineUserIds()) {
        if (uid === me.id) continue;
        const summary = await getConversationSummary(result.conv.id, uid, false);
        if (summary) {
          emitToUser(uid, 'channel:created', { conversation: summary });
        }
      }

      res.status(201).json({ conversation: mySummary });
    } catch (error) {
      console.error('Create channel error:', error);
      res.status(500).json({ error: 'Unable to create channel.' });
    }
  }
);

router.get('/:conversationId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const summary = await getConversationSummary(conversationId, me.id, me.isAdmin);
    if (!summary || summary.type !== 'channel' || !summary.channel) {
      return res.status(404).json({ error: 'Channel not found.' });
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

    res.json({
      channel: {
        ...summary.channel,
        conversationId,
      },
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
    });
  } catch (error) {
    console.error('Get channel details error:', error);
    res.status(500).json({ error: 'Unable to fetch channel details.' });
  }
});

router.patch(
  '/:conversationId',
  requireAuth,
  requireAdmin,
  uploadMiddleware.single('avatar'),
  async (req: AuthRequest, res) => {
    try {
      const me = req.authUser!;
      const conversationId = Number(req.params.conversationId);
      if (!Number.isInteger(conversationId) || conversationId <= 0) {
        return res.status(400).json({ error: 'Invalid conversation ID.' });
      }

      const [existing] = await db
        .select()
        .from(channels)
        .where(eq(channels.conversationId, conversationId))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: 'Channel not found.' });
      }

      const updates: Partial<typeof channels.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (typeof req.body.name === 'string') {
        const cleanName = req.body.name.trim();
        if (cleanName.length < 1 || cleanName.length > 80) {
          return res
            .status(400)
            .json({ error: 'Channel name must be between 1 and 80 characters.' });
        }
        updates.name = cleanName;
      }

      if (typeof req.body.description === 'string') {
        updates.description = req.body.description.trim().slice(0, 500);
      }

      if (req.body.isVerified !== undefined) {
        updates.isVerified =
          req.body.isVerified === true ||
          req.body.isVerified === 'true' ||
          req.body.isVerified === '1';
      }

      if (req.file && req.file.mimetype.startsWith('image/')) {
        const uuid = crypto.randomUUID();
        await db.insert(mediaFiles).values({
          uuid,
          uploaderId: me.id,
          conversationId,
          scope: 'channel_avatar',
          storageFilename: req.file.filename,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          dataBase64: readUploadAsBase64(req.file.filename),
        });
        updates.avatarUrl = `/api/media/${uuid}`;
      }

      await db.update(channels).set(updates).where(eq(channels.id, existing.id));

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

      res.json({ conversation: mySummary, channel: mySummary?.channel || null });
    } catch (error) {
      console.error('Update channel error:', error);
      res.status(500).json({ error: 'Unable to update channel.' });
    }
  }
);

router.delete(
  '/:conversationId',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const conversationId = Number(req.params.conversationId);
      if (!Number.isInteger(conversationId) || conversationId <= 0) {
        return res.status(400).json({ error: 'Invalid conversation ID.' });
      }

      const [existing] = await db
        .select()
        .from(channels)
        .where(eq(channels.conversationId, conversationId))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: 'Channel not found.' });
      }

      await db.delete(conversations).where(eq(conversations.id, conversationId));

      for (const uid of getOnlineUserIds()) {
        emitToUser(uid, 'channel:deleted', { conversationId });
      }

      res.json({ ok: true, conversationId });
    } catch (error) {
      console.error('Delete channel error:', error);
      res.status(500).json({ error: 'Unable to delete channel.' });
    }
  }
);

router.post('/:conversationId/follow', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }

    const [channelRow] = await db
      .select()
      .from(channels)
      .where(eq(channels.conversationId, conversationId))
      .limit(1);

    if (!channelRow) {
      return res.status(404).json({ error: 'Channel not found.' });
    }

    const now = new Date();
    await db
      .insert(channelFollowers)
      .values({
        channelId: channelRow.id,
        userId: me.id,
        followedAt: now,
        lastReadAt: now,
      })
      .onConflictDoNothing();

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(channelFollowers)
      .where(eq(channelFollowers.channelId, channelRow.id));
    const followerCount = Number(countRow?.count || 0);

    for (const uid of getOnlineUserIds()) {
      emitToUser(uid, 'channel:follower_count', {
        conversationId,
        channelId: channelRow.id,
        followerCount,
      });
    }

    const mySummary = await getConversationSummary(conversationId, me.id, me.isAdmin);
    res.json({
      ok: true,
      isFollowed: true,
      followerCount,
      conversation: mySummary,
    });
  } catch (error) {
    console.error('Follow channel error:', error);
    res.status(500).json({ error: 'Unable to follow channel.' });
  }
});

router.delete('/:conversationId/follow', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const conversationId = Number(req.params.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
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
      .delete(channelFollowers)
      .where(
        and(
          eq(channelFollowers.channelId, channelRow.id),
          eq(channelFollowers.userId, me.id)
        )
      );

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(channelFollowers)
      .where(eq(channelFollowers.channelId, channelRow.id));
    const followerCount = Number(countRow?.count || 0);

    for (const uid of getOnlineUserIds()) {
      emitToUser(uid, 'channel:follower_count', {
        conversationId,
        channelId: channelRow.id,
        followerCount,
      });
    }

    const mySummary = await getConversationSummary(conversationId, me.id, me.isAdmin);
    res.json({
      ok: true,
      isFollowed: false,
      followerCount,
      conversation: mySummary,
    });
  } catch (error) {
    console.error('Unfollow channel error:', error);
    res.status(500).json({ error: 'Unable to unfollow channel.' });
  }
});

export default router;
