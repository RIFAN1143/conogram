import { performance } from 'node:perf_hooks';
import { Router } from 'express';
import { and, asc, desc, eq, gt, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  conversationMembers,
  conversations,
  mediaFiles,
  messageReceipts,
  messages,
  stories,
  storyReactions,
  storyViews,
  users,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../auth.ts';
import {
  applyUserPrivacy,
  areUsersBlocked,
  buildMediaThumbUrl,
  formatMessagesForUser,
  getAliasMap,
  getBlockedPeerIds,
  getConversationSummary,
  mediaMetadataColumns,
} from '../helpers.ts';
import {
  emitToAllOnlineExcept,
  emitToUser,
  emitToUserRespectingLock,
  isUserOnline,
} from '../realtime.ts';

const router = Router();

const VALID_STORY_TYPES = new Set(['text', 'image', 'video']);
const VALID_BG_COLORS = new Set([
  '#005C4B',
  '#1F2C34',
  '#1D4ED8',
  '#7C3AED',
  '#BE185D',
  '#B45309',
  '#0F766E',
  '#374151',
]);

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const tStart = performance.now();
  try {
    const me = req.authUser!;
    const now = new Date();
    const blockedPeers = await getBlockedPeerIds(me.id);

    const activeStories = await db
      .select()
      .from(stories)
      .where(gt(stories.expiresAt, now))
      .orderBy(asc(stories.createdAt));

    if (activeStories.length === 0) {
      res.setHeader('Server-Timing', `total;dur=${(performance.now() - tStart).toFixed(1)}`);
      return res.json({ myStories: [], contactUpdates: [] });
    }

    const adminRows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.isAdmin, true));
    const adminIdSet = new Set(adminRows.map((a) => a.id));

    const visibleStories = activeStories.filter(
      (s) => s.userId === me.id || adminIdSet.has(s.userId) || !blockedPeers.has(s.userId)
    );

    if (visibleStories.length === 0) {
      res.setHeader('Server-Timing', `total;dur=${(performance.now() - tStart).toFixed(1)}`);
      return res.json({ myStories: [], contactUpdates: [] });
    }

    const mediaIds = Array.from(
      new Set(visibleStories.map((s) => s.mediaId).filter((id): id is number => id !== null))
    );
    const mediaRows =
      mediaIds.length > 0
        ? await db
            .select(mediaMetadataColumns)
            .from(mediaFiles)
            .where(inArray(mediaFiles.id, mediaIds))
        : [];
    const mediaMap = new Map(mediaRows.map((m) => [m.id, m]));

    const myStoryRows = visibleStories.filter((s) => s.userId === me.id);
    const otherStoryRows = visibleStories.filter((s) => s.userId !== me.id);

    const myStoryIds = myStoryRows.map((s) => s.id);
    const otherStoryIds = otherStoryRows.map((s) => s.id);

    // Fetch all views on my stories
    const myStoryViewRows =
      myStoryIds.length > 0
        ? await db
            .select({
              storyId: storyViews.storyId,
              viewerId: storyViews.viewerId,
              viewedAt: storyViews.viewedAt,
            })
            .from(storyViews)
            .where(inArray(storyViews.storyId, myStoryIds))
            .orderBy(desc(storyViews.viewedAt))
        : [];

    // Fetch which other stories I have viewed
    const myViewedRows =
      otherStoryIds.length > 0
        ? await db
            .select({ storyId: storyViews.storyId })
            .from(storyViews)
            .where(
              and(
                eq(storyViews.viewerId, me.id),
                inArray(storyViews.storyId, otherStoryIds)
              )
            )
        : [];
    const viewedByMeSet = new Set(myViewedRows.map((v) => v.storyId));

    const [myStoryReactionRows, myReactedRows] = await Promise.all([
      myStoryIds.length > 0
        ? db
            .select({
              storyId: storyReactions.storyId,
              userId: storyReactions.userId,
              emoji: storyReactions.emoji,
              updatedAt: storyReactions.updatedAt,
            })
            .from(storyReactions)
            .where(inArray(storyReactions.storyId, myStoryIds))
        : Promise.resolve([]),
      otherStoryIds.length > 0
        ? db
            .select({
              storyId: storyReactions.storyId,
              emoji: storyReactions.emoji,
            })
            .from(storyReactions)
            .where(
              and(
                eq(storyReactions.userId, me.id),
                inArray(storyReactions.storyId, otherStoryIds)
              )
            )
        : Promise.resolve([]),
    ]);

    const myReactionByStory = new Map(myReactedRows.map((r) => [r.storyId, r.emoji]));
    const reactionByStoryAndUser = new Map<string, string>();
    const reactionCountByMyStory = new Map<number, number>();
    for (const r of myStoryReactionRows) {
      if (blockedPeers.has(r.userId)) continue;
      reactionByStoryAndUser.set(`${r.storyId}:${r.userId}`, r.emoji);
      reactionCountByMyStory.set(r.storyId, (reactionCountByMyStory.get(r.storyId) || 0) + 1);
    }

    const authorIds = Array.from(new Set(otherStoryRows.map((s) => s.userId)));
    const viewerIds = Array.from(
      new Set([
        ...myStoryViewRows.map((v) => v.viewerId),
        ...myStoryReactionRows.map((r) => r.userId),
      ])
    );
    const allUserIds = Array.from(new Set([...authorIds, ...viewerIds]));

    const [userRows, aliasMap] = await Promise.all([
      allUserIds.length > 0
        ? db.select().from(users).where(inArray(users.id, allUserIds))
        : Promise.resolve([]),
      getAliasMap(me.id, allUserIds),
    ]);
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    // Build myStories
    const viewsByStory = new Map<
      number,
      {
        viewerId: number;
        displayName: string;
        registeredName: string;
        avatarUrl: string | null;
        viewedAt: string;
        reactionEmoji: string | null;
      }[]
    >();

    for (const v of myStoryViewRows) {
      if (blockedPeers.has(v.viewerId)) continue;
      const viewer = userMap.get(v.viewerId);
      if (!viewer) continue;
      const custom = aliasMap.get(v.viewerId) || null;
      const publicViewer = applyUserPrivacy(viewer, false, false, custom);
      const list = viewsByStory.get(v.storyId) || [];
      list.push({
        viewerId: viewer.id,
        displayName: publicViewer.fullName,
        registeredName: publicViewer.registeredName,
        avatarUrl: publicViewer.avatarUrl,
        viewedAt: v.viewedAt.toISOString(),
        reactionEmoji: reactionByStoryAndUser.get(`${v.storyId}:${viewer.id}`) || null,
      });
      viewsByStory.set(v.storyId, list);
    }

    const myStories = myStoryRows.map((s) => {
      const media = s.mediaId ? mediaMap.get(s.mediaId) : undefined;
      const viewers = viewsByStory.get(s.id) || [];
      return {
        id: s.id,
        userId: s.userId,
        type: s.type as 'text' | 'image' | 'video',
        textContent: s.textContent,
        backgroundColor: s.backgroundColor,
        fontStyle: s.fontStyle || 'sans',
        caption: s.caption,
        mediaUrl: media ? `/api/media/${media.uuid}` : null,
        thumbUrl: media ? buildMediaThumbUrl(media.uuid, media.mimeType, false) : null,
        width: media?.width ?? null,
        height: media?.height ?? null,
        mimeType: media?.mimeType || null,
        viewedByMe: true,
        myReaction: null,
        reactionCount: reactionCountByMyStory.get(s.id) || 0,
        viewCount: viewers.length,
        viewers,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      };
    });

    // Group other users' stories
    const grouped = new Map<number, typeof otherStoryRows>();
    for (const s of otherStoryRows) {
      const arr = grouped.get(s.userId) || [];
      arr.push(s);
      grouped.set(s.userId, arr);
    }

    const contactUpdates = Array.from(grouped.entries())
      .map(([uid, items]) => {
        const author = userMap.get(uid);
        if (!author) return null;
        const custom = aliasMap.get(uid) || null;
        const publicAuthor = applyUserPrivacy(author, false, false, custom);
        const formattedItems = items.map((s) => {
          const media = s.mediaId ? mediaMap.get(s.mediaId) : undefined;
          return {
            id: s.id,
            userId: s.userId,
            type: s.type as 'text' | 'image' | 'video',
            textContent: s.textContent,
            backgroundColor: s.backgroundColor,
            fontStyle: s.fontStyle || 'sans',
            caption: s.caption,
            mediaUrl: media ? `/api/media/${media.uuid}` : null,
            thumbUrl: media ? buildMediaThumbUrl(media.uuid, media.mimeType, false) : null,
            width: media?.width ?? null,
            height: media?.height ?? null,
            mimeType: media?.mimeType || null,
            viewedByMe: viewedByMeSet.has(s.id),
            myReaction: myReactionByStory.get(s.id) || null,
            createdAt: s.createdAt.toISOString(),
            expiresAt: s.expiresAt.toISOString(),
          };
        });

        const hasUnviewed = formattedItems.some((i) => !i.viewedByMe);
        const latestAt = formattedItems[formattedItems.length - 1].createdAt;

        return {
          user: publicAuthor,
          hasUnviewed,
          latestAt,
          stories: formattedItems,
        };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null)
      .sort((a, b) => {
        if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
        return new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime();
      });

    res.setHeader('Server-Timing', `total;dur=${(performance.now() - tStart).toFixed(1)}`);
    res.json({ myStories, contactUpdates });
  } catch (error) {
    console.error('Fetch stories error:', error);
    res.status(500).json({ error: 'Unable to fetch stories.' });
  }
});

router.post('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const type = String(req.body.type || 'text');
    if (!VALID_STORY_TYPES.has(type)) {
      return res.status(400).json({ error: 'Invalid story type.' });
    }

    let textContent: string | null = null;
    let backgroundColor: string | null = null;
    let fontStyle = 'sans';
    let caption: string | null = null;
    let mediaId: number | null = null;

    if (type === 'text') {
      const cleanText =
        typeof req.body.textContent === 'string' ? req.body.textContent.trim() : '';
      if (!cleanText || cleanText.length > 700) {
        return res.status(400).json({
          error: 'Status text must be between 1 and 700 characters.',
        });
      }
      textContent = cleanText;
      const requestedBg = String(req.body.backgroundColor || '#005C4B');
      backgroundColor = VALID_BG_COLORS.has(requestedBg) ? requestedBg : '#005C4B';
      fontStyle = ['sans', 'serif', 'mono'].includes(String(req.body.fontStyle))
        ? String(req.body.fontStyle)
        : 'sans';
    } else {
      const rawMediaId = Number(req.body.mediaId);
      if (!Number.isInteger(rawMediaId) || rawMediaId <= 0) {
        return res.status(400).json({ error: 'A valid photo or video upload is required.' });
      }
      const [media] = await db
        .select(mediaMetadataColumns)
        .from(mediaFiles)
        .where(eq(mediaFiles.id, rawMediaId))
        .limit(1);

      if (!media || media.uploaderId !== me.id || media.scope !== 'story') {
        return res.status(403).json({ error: 'Invalid story media upload.' });
      }
      if (type === 'image' && !media.mimeType.startsWith('image/')) {
        return res.status(400).json({ error: 'Uploaded file must be an image.' });
      }
      if (type === 'video' && !media.mimeType.startsWith('video/')) {
        return res.status(400).json({ error: 'Uploaded file must be a video.' });
      }
      mediaId = media.id;
      caption =
        typeof req.body.caption === 'string' && req.body.caption.trim()
          ? req.body.caption.trim().slice(0, 300)
          : null;
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const [created] = await db
      .insert(stories)
      .values({
        userId: me.id,
        type,
        textContent,
        backgroundColor,
        fontStyle,
        caption,
        mediaId,
        expiresAt,
      })
      .returning();

    const blockedPeers = me.isAdmin ? new Set<number>() : await getBlockedPeerIds(me.id);
    emitToAllOnlineExcept(blockedPeers, 'story:new', {
      storyId: created.id,
      userId: me.id,
    });

    res.status(201).json({ id: created.id });
  } catch (error) {
    console.error('Create story error:', error);
    res.status(500).json({ error: 'Unable to post story.' });
  }
});

router.post('/:id/view', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const storyId = Number(req.params.id);
    if (!Number.isInteger(storyId) || storyId <= 0) {
      return res.status(400).json({ error: 'Invalid story ID.' });
    }

    const [story] = await db
      .select()
      .from(stories)
      .where(and(eq(stories.id, storyId), gt(stories.expiresAt, new Date())))
      .limit(1);

    if (!story) {
      return res.status(404).json({ error: 'Story not found or expired.' });
    }

    if (story.userId !== me.id) {
      const blocked = await areUsersBlocked(me.id, story.userId);
      if (blocked) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      await db
        .insert(storyViews)
        .values({ storyId, viewerId: me.id })
        .onConflictDoNothing();

      const views = await db
        .select({ id: storyViews.id })
        .from(storyViews)
        .where(eq(storyViews.storyId, storyId));

      emitToUser(story.userId, 'story:viewed', {
        storyId,
        viewerId: me.id,
        viewCount: views.length,
      });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('View story error:', error);
    res.status(500).json({ error: 'Unable to record story view.' });
  }
});

router.get('/:id/viewers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const storyId = Number(req.params.id);
    if (!Number.isInteger(storyId) || storyId <= 0) {
      return res.status(400).json({ error: 'Invalid story ID.' });
    }

    const [story] = await db
      .select()
      .from(stories)
      .where(eq(stories.id, storyId))
      .limit(1);

    if (!story) {
      return res.status(404).json({ error: 'Story not found.' });
    }
    if (story.userId !== me.id) {
      return res.status(403).json({ error: 'Only the story owner can inspect viewers.' });
    }

    const rows = await db
      .select({
        viewerId: storyViews.viewerId,
        viewedAt: storyViews.viewedAt,
      })
      .from(storyViews)
      .where(eq(storyViews.storyId, storyId))
      .orderBy(desc(storyViews.viewedAt));

    if (rows.length === 0) {
      return res.json({ storyId, viewCount: 0, viewers: [] });
    }

    const viewerIds = rows.map((r) => r.viewerId);
    const [viewerUsers, aliasMap, blockedPeers, reactionRows] = await Promise.all([
      db.select().from(users).where(inArray(users.id, viewerIds)),
      getAliasMap(me.id, viewerIds),
      getBlockedPeerIds(me.id),
      db
        .select({
          userId: storyReactions.userId,
          emoji: storyReactions.emoji,
        })
        .from(storyReactions)
        .where(eq(storyReactions.storyId, storyId)),
    ]);
    const userMap = new Map(viewerUsers.map((u) => [u.id, u]));
    const reactionMap = new Map(reactionRows.map((r) => [r.userId, r.emoji]));

    const viewers = rows
      .filter((r) => !blockedPeers.has(r.viewerId))
      .map((r) => {
        const u = userMap.get(r.viewerId);
        if (!u) return null;
        const pub = applyUserPrivacy(u, false, false, aliasMap.get(u.id));
        return {
          viewerId: u.id,
          displayName: pub.fullName,
          registeredName: pub.registeredName,
          avatarUrl: pub.avatarUrl,
          viewedAt: r.viewedAt.toISOString(),
          reactionEmoji: reactionMap.get(u.id) || null,
        };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);

    res.json({ storyId, viewCount: viewers.length, viewers });
  } catch (error) {
    console.error('Fetch story viewers error:', error);
    res.status(500).json({ error: 'Unable to load viewers.' });
  }
});

router.delete('/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const storyId = Number(req.params.id);
    if (!Number.isInteger(storyId) || storyId <= 0) {
      return res.status(400).json({ error: 'Invalid story ID.' });
    }

    const [story] = await db
      .select()
      .from(stories)
      .where(eq(stories.id, storyId))
      .limit(1);

    if (!story) {
      return res.status(404).json({ error: 'Story not found.' });
    }
    if (story.userId !== me.id) {
      return res.status(403).json({ error: 'You can only delete your own stories.' });
    }

    await db.delete(stories).where(eq(stories.id, storyId));

    const blockedPeers = me.isAdmin ? new Set<number>() : await getBlockedPeerIds(me.id);
    emitToAllOnlineExcept(blockedPeers, 'story:deleted', {
      storyId,
      userId: me.id,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Delete story error:', error);
    res.status(500).json({ error: 'Unable to delete story.' });
  }
});

async function sendStoryChatInteraction({
  meId,
  chatsUnlocked,
  storyId,
  content,
  isReaction,
}: {
  meId: number;
  chatsUnlocked: boolean;
  storyId: number;
  content: string;
  isReaction: boolean;
}) {
  const [story] = await db
    .select()
    .from(stories)
    .where(and(eq(stories.id, storyId), gt(stories.expiresAt, new Date())))
    .limit(1);

  if (!story) {
    return { ok: false as const, errorStatus: 404, error: 'Status not found or expired.' };
  }

  if (story.userId === meId) {
    return { ok: false as const, errorStatus: 400, error: 'You cannot reply or react to your own status.' };
  }

  if (await areUsersBlocked(meId, story.userId)) {
    return { ok: false as const, errorStatus: 403, error: 'Cannot message this contact because one of you blocked the other.' };
  }

  const directKey =
    meId < story.userId ? `${meId}:${story.userId}` : `${story.userId}:${meId}`;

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
          { conversationId: created.id, userId: meId, role: 'member' },
          { conversationId: created.id, userId: story.userId, role: 'member' },
        ])
        .onConflictDoNothing();

      return created;
    });
  }

  const members = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conv.id));

  const myMembership = members.find((m) => m.userId === meId);
  const peerMembership = members.find((m) => m.userId === story.userId);

  if (myMembership?.isLocked && !chatsUnlocked) {
    return {
      ok: false as const,
      errorStatus: 423,
      error: 'Your chat with this contact is locked. Unlock it in search to reply or react via chat.',
      code: 'CHAT_LOCKED',
    };
  }

  const [authorUser] = await db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .where(eq(users.id, story.userId))
    .limit(1);

  const media = story.mediaId
    ? (
        await db
          .select(mediaMetadataColumns)
          .from(mediaFiles)
          .where(eq(mediaFiles.id, story.mediaId))
          .limit(1)
      )[0]
    : undefined;

  const storyReplyPayload = {
    storyId: story.id,
    authorId: story.userId,
    authorName: authorUser?.fullName || 'Contact',
    type: story.type as 'text' | 'image' | 'video',
    textContent: story.textContent,
    backgroundColor: story.backgroundColor,
    caption: story.caption,
    mediaUrl: media ? `/api/media/${media.uuid}` : null,
    isReaction,
  };

  const now = new Date();
  const [inserted] = await db
    .insert(messages)
    .values({
      conversationId: conv.id,
      senderId: meId,
      type: 'text',
      content,
      storyReply: storyReplyPayload,
    })
    .returning();

  await db.insert(messageReceipts).values({
    messageId: inserted.id,
    userId: story.userId,
    deliveredAt: isUserOnline(story.userId) ? now : null,
  });

  await db
    .update(conversations)
    .set({ lastMessageId: inserted.id, lastMessageAt: now })
    .where(eq(conversations.id, conv.id));

  const [[senderFormatted], [peerFormatted], mySummary, peerSummary] = await Promise.all([
    formatMessagesForUser([inserted], meId),
    formatMessagesForUser([inserted], story.userId),
    getConversationSummary(conv.id, meId),
    getConversationSummary(conv.id, story.userId),
  ]);

  emitToUserRespectingLock(
    story.userId,
    Boolean(peerMembership?.isLocked),
    'message:new',
    {
      message: peerFormatted,
      conversation: peerSummary,
    }
  );

  return {
    ok: true as const,
    story,
    message: senderFormatted,
    conversation: mySummary,
  };
}

// Reply to a status directly into 1-on-1 chat
router.post('/:id/reply', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const storyId = Number(req.params.id);
    if (!Number.isInteger(storyId) || storyId <= 0) {
      return res.status(400).json({ error: 'Invalid story ID.' });
    }

    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
    if (!content || content.length > 1000) {
      return res.status(400).json({ error: 'Reply message must be between 1 and 1000 characters.' });
    }

    const result = await sendStoryChatInteraction({
      meId: me.id,
      chatsUnlocked: Boolean(req.chatsUnlocked),
      storyId,
      content,
      isReaction: false,
    });

    if (!result.ok) {
      return res.status(result.errorStatus).json({
        error: result.error,
        ...(result.code ? { code: result.code } : {}),
      });
    }

    res.status(201).json({
      ok: true,
      message: result.message,
      conversation: result.conversation,
    });
  } catch (error) {
    console.error('Reply to story error:', error);
    res.status(500).json({ error: 'Unable to send status reply.' });
  }
});

// React to a status with an emoji (records reaction on status & sends reaction into chat)
router.post('/:id/react', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const storyId = Number(req.params.id);
    if (!Number.isInteger(storyId) || storyId <= 0) {
      return res.status(400).json({ error: 'Invalid story ID.' });
    }

    const emoji = typeof req.body.emoji === 'string' ? req.body.emoji.trim() : '';
    if (!emoji || emoji.length > 16) {
      return res.status(400).json({ error: 'Valid emoji reaction is required.' });
    }

    const result = await sendStoryChatInteraction({
      meId: me.id,
      chatsUnlocked: Boolean(req.chatsUnlocked),
      storyId,
      content: emoji,
      isReaction: true,
    });

    if (!result.ok) {
      return res.status(result.errorStatus).json({
        error: result.error,
        ...(result.code ? { code: result.code } : {}),
      });
    }

    const now = new Date();
    await db
      .insert(storyViews)
      .values({ storyId, viewerId: me.id })
      .onConflictDoNothing();

    await db
      .insert(storyReactions)
      .values({ storyId, userId: me.id, emoji, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [storyReactions.storyId, storyReactions.userId],
        set: { emoji, updatedAt: now },
      });

    emitToUser(result.story.userId, 'story:reacted', {
      storyId,
      userId: me.id,
      emoji,
    });

    res.status(201).json({
      ok: true,
      storyId,
      myReaction: emoji,
      message: result.message,
      conversation: result.conversation,
    });
  } catch (error) {
    console.error('React to story error:', error);
    res.status(500).json({ error: 'Unable to react to status.' });
  }
});

export default router;
