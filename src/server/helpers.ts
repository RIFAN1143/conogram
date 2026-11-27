import { and, desc, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  blockedUsers,
  channelFollowers,
  channels,
  contactAliases,
  conversationMembers,
  conversations,
  groupMembers,
  groups,
  mediaFiles,
  messageReactions,
  messageReceipts,
  messages,
  pollOptions,
  polls,
  pollVotes,
  users,
} from '../db/schema.ts';

export interface PublicUserDto {
  id: number;
  uid: string;
  fullName: string;
  registeredName: string;
  customName: string | null;
  avatarUrl: string | null;
  about: string;
  isVerified: boolean;
  nameLocked?: boolean;
  callDisabled?: boolean;
  isOnline: boolean;
  lastSeen: string | null;
}

export const mediaMetadataColumns = {
  id: mediaFiles.id,
  uuid: mediaFiles.uuid,
  uploaderId: mediaFiles.uploaderId,
  conversationId: mediaFiles.conversationId,
  scope: mediaFiles.scope,
  storageFilename: mediaFiles.storageFilename,
  originalName: mediaFiles.originalName,
  mimeType: mediaFiles.mimeType,
  sizeBytes: mediaFiles.sizeBytes,
  durationMs: mediaFiles.durationMs,
  waveform: mediaFiles.waveform,
  isHd: mediaFiles.isHd,
  width: mediaFiles.width,
  height: mediaFiles.height,
  thumbStorageFilename: mediaFiles.thumbStorageFilename,
  thumbMimeType: mediaFiles.thumbMimeType,
  thumbSizeBytes: mediaFiles.thumbSizeBytes,
  createdAt: mediaFiles.createdAt,
};

export function buildMediaThumbUrl(
  uuid: string,
  mimeType: string | null | undefined,
  isViewOnce = false
): string | null {
  if (isViewOnce || !mimeType) return null;
  const clean = mimeType.toLowerCase();
  if (clean.startsWith('image/') || clean.startsWith('video/')) {
    return `/api/media/${uuid}?variant=thumb`;
  }
  return null;
}

export interface MessageMediaDto {
  id: number;
  uuid: string;
  url: string;
  thumbUrl?: string | null;
  width?: number | null;
  height?: number | null;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number | null;
  waveform: number[] | null;
  isHd: boolean;
}

export interface MessageReactionDto {
  userId: number;
  userName: string;
  avatarUrl: string | null;
  isVerified?: boolean;
  emoji: string;
  updatedAt: string;
}

export interface StoryReplyDto {
  storyId: number;
  authorId: number;
  authorName: string;
  type: 'text' | 'image' | 'video';
  textContent: string | null;
  backgroundColor: string | null;
  caption: string | null;
  mediaUrl: string | null;
  thumbUrl?: string | null;
  isReaction?: boolean;
}

export interface PollVoterDto {
  userId: number;
  userName: string;
  avatarUrl: string | null;
  isVerified?: boolean;
  votedAt: string;
}

export interface PollOptionDto {
  id: number;
  text: string;
  voteCount: number;
  votedByMe: boolean;
  voters: PollVoterDto[];
}

export interface PollDto {
  id: number;
  question: string;
  allowMultiple: boolean;
  endsAt: string | null;
  isEnded: boolean;
  totalVotes: number;
  options: PollOptionDto[];
}

export interface MessageDto {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  senderAvatarUrl: string | null;
  senderIsVerified?: boolean;
  type: string;
  content: string | null;
  media: MessageMediaDto | null;
  poll: PollDto | null;
  replyTo: {
    id: number;
    senderId: number;
    senderName: string;
    type: string;
    content: string | null;
    isViewOnce: boolean;
  } | null;
  storyReply: StoryReplyDto | null;
  reactions: MessageReactionDto[];
  isForwarded: boolean;
  isViewOnce: boolean;
  viewOnceOpenedByMe: boolean;
  viewOnceOpenedByAny: boolean;
  deletedForEveryone: boolean;
  deliveryStatus: 'sent' | 'delivered' | 'read';
  voiceHeard: boolean;
  voiceHeardByMe: boolean;
  editedAt: string | null;
  createdAt: string;
}

export async function getAliasMap(
  ownerId: number,
  targetIds?: number[]
): Promise<Map<number, string>> {
  if (targetIds && targetIds.length === 0) return new Map();

  const rows = targetIds
    ? await db
        .select({
          targetUserId: contactAliases.targetUserId,
          customName: contactAliases.customName,
        })
        .from(contactAliases)
        .where(
          and(
            eq(contactAliases.ownerId, ownerId),
            inArray(contactAliases.targetUserId, targetIds)
          )
        )
    : await db
        .select({
          targetUserId: contactAliases.targetUserId,
          customName: contactAliases.customName,
        })
        .from(contactAliases)
        .where(eq(contactAliases.ownerId, ownerId));

  return new Map(rows.map((r) => [r.targetUserId, r.customName]));
}

export async function areUsersBlocked(userA: number, userB: number): Promise<boolean> {
  if (userA === userB) return false;
  const [block] = await db
    .select({ id: blockedUsers.id })
    .from(blockedUsers)
    .where(
      or(
        and(eq(blockedUsers.blockerId, userA), eq(blockedUsers.blockedId, userB)),
        and(eq(blockedUsers.blockerId, userB), eq(blockedUsers.blockedId, userA))
      )
    )
    .limit(1);
  return Boolean(block);
}

export async function getBlockedPeerIds(userId: number): Promise<Set<number>> {
  const rows = await db
    .select({
      blockerId: blockedUsers.blockerId,
      blockedId: blockedUsers.blockedId,
    })
    .from(blockedUsers)
    .where(
      or(eq(blockedUsers.blockerId, userId), eq(blockedUsers.blockedId, userId))
    );

  const set = new Set<number>();
  for (const r of rows) {
    if (r.blockerId === userId) set.add(r.blockedId);
    if (r.blockedId === userId) set.add(r.blockerId);
  }
  return set;
}

export function getVisibleAvatarUrl(
  target:
    | { id: number; avatarUrl: string | null; privacyProfilePhoto?: string | null }
    | undefined,
  viewerId: number,
  blockedPeerIds: Set<number>
): string | null {
  if (!target) return null;
  if (target.id === viewerId) return target.avatarUrl || null;
  if (blockedPeerIds.has(target.id)) return null;
  if (target.privacyProfilePhoto === 'nobody') return null;
  return target.avatarUrl || null;
}

export function applyUserPrivacy(
  target: typeof users.$inferSelect,
  viewerBlockedTarget: boolean,
  targetBlockedViewer: boolean,
  customName?: string | null,
  viewerIsAdmin = false
): PublicUserDto {
  const blocked = !target.isAdmin && !viewerIsAdmin && (viewerBlockedTarget || targetBlockedViewer);
  const trimmedCustom = target.isAdmin ? null : customName?.trim() || null;
  return {
    id: target.id,
    uid: target.uid,
    fullName: trimmedCustom || target.fullName,
    registeredName: target.fullName,
    customName: trimmedCustom,
    avatarUrl:
      blocked || (!target.isAdmin && target.privacyProfilePhoto === 'nobody')
        ? null
        : target.avatarUrl,
    about:
      blocked || (!target.isAdmin && target.privacyAbout === 'nobody')
        ? ''
        : target.about,
    isVerified: Boolean(target.isVerified),
    nameLocked: Boolean(target.isAdmin),
    callDisabled: Boolean(target.isAdmin && !viewerIsAdmin),
    isOnline:
      blocked || target.privacyLastSeen === 'nobody' ? false : target.isOnline,
    lastSeen:
      blocked || target.privacyLastSeen === 'nobody'
        ? null
        : target.lastSeen.toISOString(),
  };
}

export async function formatMessagesForUser(
  rawMessages: (typeof messages.$inferSelect)[],
  viewerId: number
): Promise<MessageDto[]> {
  const visibleMessages = rawMessages.filter((m) => {
    const hiddenFor = Array.isArray(m.deletedForUsers) ? m.deletedForUsers : [];
    return !hiddenFor.includes(viewerId);
  });

  if (visibleMessages.length === 0) return [];

  const senderIds = Array.from(new Set(visibleMessages.map((m) => m.senderId)));
  const mediaIds = Array.from(
    new Set(visibleMessages.map((m) => m.mediaId).filter((id): id is number => id !== null))
  );
  const replyIds = Array.from(
    new Set(visibleMessages.map((m) => m.replyToId).filter((id): id is number => id !== null))
  );
  const messageIds = visibleMessages.map((m) => m.id);

  const senderRows =
    senderIds.length > 0
      ? await db.select().from(users).where(inArray(users.id, senderIds))
      : [];
  const senderMap = new Map(senderRows.map((u) => [u.id, u]));

  const mediaRows =
    mediaIds.length > 0
      ? await db
          .select(mediaMetadataColumns)
          .from(mediaFiles)
          .where(inArray(mediaFiles.id, mediaIds))
      : [];
  const mediaMap = new Map(mediaRows.map((m) => [m.id, m]));

  const replyRows =
    replyIds.length > 0
      ? await db.select().from(messages).where(inArray(messages.id, replyIds))
      : [];
  const replySenderIds = Array.from(new Set(replyRows.map((r) => r.senderId)));
  const extraSenders =
    replySenderIds.length > 0
      ? await db.select().from(users).where(inArray(users.id, replySenderIds))
      : [];
  for (const s of extraSenders) {
    senderMap.set(s.id, s);
  }
  const replyMap = new Map(replyRows.map((r) => [r.id, r]));

  const reactionRows = await db
    .select()
    .from(messageReactions)
    .where(inArray(messageReactions.messageId, messageIds));

  const pollMessageIds = visibleMessages
    .filter((m) => m.type === 'poll' && !m.deletedForEveryone)
    .map((m) => m.id);
  const pollRows =
    pollMessageIds.length > 0
      ? await db.select().from(polls).where(inArray(polls.messageId, pollMessageIds))
      : [];
  const pollIds = pollRows.map((p) => p.id);
  const [pollOptionRows, pollVoteRows] =
    pollIds.length > 0
      ? await Promise.all([
          db.select().from(pollOptions).where(inArray(pollOptions.pollId, pollIds)),
          db.select().from(pollVotes).where(inArray(pollVotes.pollId, pollIds)),
        ])
      : [[], []];

  const missingUserIds = new Set<number>();
  for (const r of reactionRows) {
    if (!senderMap.has(r.userId)) missingUserIds.add(r.userId);
  }
  for (const v of pollVoteRows) {
    if (!senderMap.has(v.userId)) missingUserIds.add(v.userId);
  }
  for (const m of visibleMessages) {
    if (m.storyReply?.authorId && !senderMap.has(m.storyReply.authorId)) {
      missingUserIds.add(m.storyReply.authorId);
    }
  }
  if (missingUserIds.size > 0) {
    const extraUsers = await db
      .select()
      .from(users)
      .where(inArray(users.id, Array.from(missingUserIds)));
    for (const u of extraUsers) {
      senderMap.set(u.id, u);
    }
  }

  const allInvolvedUserIds = Array.from(senderMap.keys());
  const [aliasMap, blockedPeerIds] = await Promise.all([
    getAliasMap(viewerId, allInvolvedUserIds),
    getBlockedPeerIds(viewerId),
  ]);

  const pollByMessageId = new Map(pollRows.map((p) => [p.messageId, p]));
  const optionsByPollId = new Map<number, (typeof pollOptions.$inferSelect)[]>();
  for (const opt of pollOptionRows) {
    const arr = optionsByPollId.get(opt.pollId) || [];
    arr.push(opt);
    optionsByPollId.set(opt.pollId, arr);
  }
  const votesByOptionId = new Map<number, (typeof pollVotes.$inferSelect)[]>();
  for (const v of pollVoteRows) {
    const arr = votesByOptionId.get(v.optionId) || [];
    arr.push(v);
    votesByOptionId.set(v.optionId, arr);
  }

  const receiptRows = await db
    .select()
    .from(messageReceipts)
    .where(inArray(messageReceipts.messageId, messageIds));

  const receiptsByMsg = new Map<number, (typeof messageReceipts.$inferSelect)[]>();
  for (const r of receiptRows) {
    const arr = receiptsByMsg.get(r.messageId) || [];
    arr.push(r);
    receiptsByMsg.set(r.messageId, arr);
  }

  const reactionsByMsg = new Map<number, (typeof messageReactions.$inferSelect)[]>();
  for (const r of reactionRows) {
    const arr = reactionsByMsg.get(r.messageId) || [];
    arr.push(r);
    reactionsByMsg.set(r.messageId, arr);
  }

  return visibleMessages.map((m) => {
    const sender = senderMap.get(m.senderId);
    const media = m.mediaId ? mediaMap.get(m.mediaId) : undefined;
    const reply = m.replyToId ? replyMap.get(m.replyToId) : undefined;
    const replySender = reply ? senderMap.get(reply.senderId) : undefined;
    const msgReceipts = receiptsByMsg.get(m.id) || [];

    const myReceipt = msgReceipts.find((r) => r.userId === viewerId);
    const otherReceipts = msgReceipts.filter((r) => r.userId !== m.senderId);

    let deliveryStatus: 'sent' | 'delivered' | 'read' = 'sent';
    if (otherReceipts.length > 0) {
      const allRead = otherReceipts.every((r) => r.readAt !== null);
      const anyDelivered = otherReceipts.some((r) => r.deliveredAt !== null || r.readAt !== null);
      if (allRead) deliveryStatus = 'read';
      else if (anyDelivered) deliveryStatus = 'delivered';
    }

    const viewOnceOpenedByMe = Boolean(myReceipt?.viewOnceOpenedAt);
    const viewOnceOpenedByAny = otherReceipts.some((r) => r.viewOnceOpenedAt !== null);
    const voiceHeardByMe = Boolean(myReceipt?.voiceHeardAt);
    const voiceHeard = otherReceipts.some((r) => r.voiceHeardAt !== null);

    // For View Once messages, NEVER expose the direct /api/media/:uuid URL!
    const hideContent = m.deletedForEveryone;
    const mediaDto: MessageMediaDto | null =
      !hideContent && media
        ? {
            id: media.id,
            uuid: media.uuid,
            url: m.isViewOnce ? '' : `/api/media/${media.uuid}`,
            thumbUrl: buildMediaThumbUrl(media.uuid, media.mimeType, m.isViewOnce),
            width: media.width ?? null,
            height: media.height ?? null,
            originalName: media.originalName,
            mimeType: media.mimeType,
            sizeBytes: media.sizeBytes,
            durationMs: media.durationMs,
            waveform: media.waveform,
            isHd: Boolean(media.isHd),
          }
        : null;

    const senderDisplayName =
      (sender?.isAdmin ? null : aliasMap.get(m.senderId)) ||
      sender?.fullName ||
      'Unknown User';
    const replySenderDisplayName = reply
      ? (replySender?.isAdmin ? null : aliasMap.get(reply.senderId)) ||
        replySender?.fullName ||
        'Unknown User'
      : 'Unknown User';

    const msgReactionRows = m.deletedForEveryone
      ? []
      : (reactionsByMsg.get(m.id) || []).map((r) => {
          const u = senderMap.get(r.userId);
          return {
            userId: r.userId,
            userName:
              (u?.isAdmin ? null : aliasMap.get(r.userId)) ||
              u?.fullName ||
              'Unknown User',
            avatarUrl: getVisibleAvatarUrl(u, viewerId, blockedPeerIds),
            isVerified: Boolean(u?.isVerified),
            emoji: r.emoji,
            updatedAt: r.updatedAt.toISOString(),
          };
        });

    const formattedStoryReply =
      !m.deletedForEveryone && m.storyReply
        ? {
            ...m.storyReply,
            thumbUrl:
              m.storyReply.mediaUrl &&
              (m.storyReply.type === 'image' || m.storyReply.type === 'video')
                ? `${m.storyReply.mediaUrl}?variant=thumb`
                : null,
            authorName:
              (senderMap.get(m.storyReply.authorId)?.isAdmin
                ? null
                : aliasMap.get(m.storyReply.authorId)) ||
              senderMap.get(m.storyReply.authorId)?.fullName ||
              m.storyReply.authorName,
          }
        : null;

    const pollRow =
      !m.deletedForEveryone && m.type === 'poll' ? pollByMessageId.get(m.id) : undefined;
    let pollDto: PollDto | null = null;
    if (pollRow) {
      const opts = [...(optionsByPollId.get(pollRow.id) || [])].sort(
        (a, b) => a.optionIndex - b.optionIndex || a.id - b.id
      );
      const nowMs = Date.now();
      const endsAtMs = pollRow.endsAt ? pollRow.endsAt.getTime() : null;
      let totalVotes = 0;
      const formattedOptions: PollOptionDto[] = opts.map((opt) => {
        const optVotes = votesByOptionId.get(opt.id) || [];
        totalVotes += optVotes.length;
        const voters: PollVoterDto[] = optVotes.map((v) => {
          const u = senderMap.get(v.userId);
          return {
            userId: v.userId,
            userName:
              (u?.isAdmin ? null : aliasMap.get(v.userId)) ||
              u?.fullName ||
              'Unknown User',
            avatarUrl: getVisibleAvatarUrl(u, viewerId, blockedPeerIds),
            isVerified: Boolean(u?.isVerified),
            votedAt: v.createdAt.toISOString(),
          };
        });
        return {
          id: opt.id,
          text: opt.text,
          voteCount: optVotes.length,
          votedByMe: optVotes.some((v) => v.userId === viewerId),
          voters,
        };
      });
      pollDto = {
        id: pollRow.id,
        question: pollRow.question,
        allowMultiple: pollRow.allowMultiple,
        endsAt: pollRow.endsAt ? pollRow.endsAt.toISOString() : null,
        isEnded: endsAtMs !== null && nowMs >= endsAtMs,
        totalVotes,
        options: formattedOptions,
      };
    }

    return {
      id: m.id,
      conversationId: m.conversationId,
      senderId: m.senderId,
      senderName: senderDisplayName,
      senderAvatarUrl: getVisibleAvatarUrl(sender, viewerId, blockedPeerIds),
      senderIsVerified: Boolean(sender?.isVerified),
      type: m.deletedForEveryone ? 'text' : m.type,
      content: m.deletedForEveryone ? null : m.content,
      media: mediaDto,
      poll: pollDto,
      replyTo: reply
        ? {
            id: reply.id,
            senderId: reply.senderId,
            senderName: replySenderDisplayName,
            type: reply.deletedForEveryone ? 'text' : reply.type,
            content: reply.deletedForEveryone ? 'This message was deleted' : reply.content,
            isViewOnce: reply.isViewOnce,
          }
        : null,
      storyReply: formattedStoryReply,
      reactions: msgReactionRows,
      isForwarded: m.isForwarded,
      isViewOnce: m.isViewOnce,
      viewOnceOpenedByMe,
      viewOnceOpenedByAny,
      deletedForEveryone: m.deletedForEveryone,
      deliveryStatus,
      voiceHeard,
      voiceHeardByMe,
      editedAt: m.editedAt ? m.editedAt.toISOString() : null,
      createdAt: m.createdAt.toISOString(),
    };
  });
}

export async function getPollForViewer(
  pollId: number,
  viewerId: number
): Promise<PollDto | null> {
  const [pollRow] = await db
    .select()
    .from(polls)
    .where(eq(polls.id, pollId))
    .limit(1);
  if (!pollRow) return null;

  const [optRows, voteRows] = await Promise.all([
    db.select().from(pollOptions).where(eq(pollOptions.pollId, pollId)),
    db.select().from(pollVotes).where(eq(pollVotes.pollId, pollId)),
  ]);

  const voterIds = Array.from(new Set(voteRows.map((v) => v.userId)));
  const [voterUsers, aliasMap, blockedPeerIds] =
    voterIds.length > 0
      ? await Promise.all([
          db.select().from(users).where(inArray(users.id, voterIds)),
          getAliasMap(viewerId, voterIds),
          getBlockedPeerIds(viewerId),
        ])
      : [[], new Map<number, string>(), new Set<number>()];
  const userMap = new Map(voterUsers.map((u) => [u.id, u]));

  const votesByOption = new Map<number, (typeof pollVotes.$inferSelect)[]>();
  for (const v of voteRows) {
    const arr = votesByOption.get(v.optionId) || [];
    arr.push(v);
    votesByOption.set(v.optionId, arr);
  }

  const sortedOpts = [...optRows].sort(
    (a, b) => a.optionIndex - b.optionIndex || a.id - b.id
  );
  const nowMs = Date.now();
  const endsAtMs = pollRow.endsAt ? pollRow.endsAt.getTime() : null;
  let totalVotes = 0;

  const formattedOptions: PollOptionDto[] = sortedOpts.map((opt) => {
    const optVotes = votesByOption.get(opt.id) || [];
    totalVotes += optVotes.length;
    const voters: PollVoterDto[] = optVotes.map((v) => {
      const u = userMap.get(v.userId);
      return {
        userId: v.userId,
        userName:
          (u?.isAdmin ? null : aliasMap.get(v.userId)) ||
          u?.fullName ||
          'Unknown User',
        avatarUrl: getVisibleAvatarUrl(u, viewerId, blockedPeerIds),
        isVerified: Boolean(u?.isVerified),
        votedAt: v.createdAt.toISOString(),
      };
    });
    return {
      id: opt.id,
      text: opt.text,
      voteCount: optVotes.length,
      votedByMe: optVotes.some((v) => v.userId === viewerId),
      voters,
    };
  });

  return {
    id: pollRow.id,
    question: pollRow.question,
    allowMultiple: pollRow.allowMultiple,
    endsAt: pollRow.endsAt ? pollRow.endsAt.toISOString() : null,
    isEnded: endsAtMs !== null && nowMs >= endsAtMs,
    totalVotes,
    options: formattedOptions,
  };
}

export async function getMessageReactionsForViewer(
  messageId: number,
  viewerId: number
): Promise<MessageReactionDto[]> {
  const rows = await db
    .select()
    .from(messageReactions)
    .where(eq(messageReactions.messageId, messageId));

  if (rows.length === 0) return [];

  const userIds = Array.from(new Set(rows.map((r) => r.userId)));
  const [userRows, aliasMap, blockedPeerIds] = await Promise.all([
    db.select().from(users).where(inArray(users.id, userIds)),
    getAliasMap(viewerId, userIds),
    getBlockedPeerIds(viewerId),
  ]);
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  return rows.map((r) => {
    const u = userMap.get(r.userId);
    return {
      userId: r.userId,
      userName:
        (u?.isAdmin ? null : aliasMap.get(r.userId)) ||
        u?.fullName ||
        'Unknown User',
      avatarUrl: getVisibleAvatarUrl(u, viewerId, blockedPeerIds),
      isVerified: Boolean(u?.isVerified),
      emoji: r.emoji,
      updatedAt: r.updatedAt.toISOString(),
    };
  });
}

export async function getConversationSummary(
  conversationId: number,
  viewerId: number,
  viewerIsAdmin = false
) {
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);

  if (!conv) return null;

  const recentMsgRows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.id))
    .limit(30);

  const visibleLastRow = recentMsgRows.find((r) => {
    const hidden = Array.isArray(r.deletedForUsers) ? r.deletedForUsers : [];
    return !hidden.includes(viewerId);
  });

  let lastMessage: MessageDto | null = null;
  if (visibleLastRow) {
    const formatted = await formatMessagesForUser([visibleLastRow], viewerId);
    lastMessage = formatted[0] || null;
  }

  if (conv.type === 'channel') {
    const [channelRow] = await db
      .select()
      .from(channels)
      .where(eq(channels.conversationId, conversationId))
      .limit(1);
    if (!channelRow) return null;

    const [countRows, myFollowRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(channelFollowers)
        .where(eq(channelFollowers.channelId, channelRow.id)),
      db
        .select()
        .from(channelFollowers)
        .where(
          and(
            eq(channelFollowers.channelId, channelRow.id),
            eq(channelFollowers.userId, viewerId)
          )
        )
        .limit(1),
    ]);

    const followerCount = Number(countRows[0]?.count || 0);
    const myFollow = myFollowRows[0] || null;

    let unreadCount = 0;
    if (myFollow) {
      const unreadMsgRows = await db
        .select({
          id: messages.id,
          deletedForUsers: messages.deletedForUsers,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            ne(messages.senderId, viewerId),
            eq(messages.deletedForEveryone, false),
            gt(messages.createdAt, myFollow.lastReadAt)
          )
        );
      unreadCount = unreadMsgRows.filter((r) => {
        const hidden = Array.isArray(r.deletedForUsers) ? r.deletedForUsers : [];
        return !hidden.includes(viewerId);
      }).length;
    }

    return {
      id: conv.id,
      type: 'channel' as const,
      title: channelRow.name,
      avatarUrl: channelRow.avatarUrl,
      peerUser: null,
      isBlockedByMe: false,
      hasBlockedMe: false,
      group: null,
      channel: {
        id: channelRow.id,
        name: channelRow.name,
        description: channelRow.description,
        avatarUrl: channelRow.avatarUrl,
        isVerified: Boolean(channelRow.isVerified),
        followerCount,
        isFollowed: Boolean(myFollow),
        createdBy: channelRow.createdBy,
      },
      myRole: viewerIsAdmin ? 'admin' : 'member',
      isMuted: myFollow ? myFollow.isMuted : false,
      isArchived: false,
      isLocked: false,
      unreadCount,
      lastMessage,
      lastMessageAt: conv.lastMessageAt.toISOString(),
    };
  }

  const members = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conversationId));

  const myMembership = members.find((m) => m.userId === viewerId);
  if (!myMembership) return null;

  const allMyReceipts = await db
    .select({
      readAt: messageReceipts.readAt,
      deletedForUsers: messages.deletedForUsers,
      deletedForEveryone: messages.deletedForEveryone,
    })
    .from(messageReceipts)
    .innerJoin(messages, eq(messageReceipts.messageId, messages.id))
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messageReceipts.userId, viewerId),
        ne(messages.senderId, viewerId)
      )
    );

  const unreadCount = allMyReceipts.filter((r) => {
    if (r.readAt !== null) return false;
    const hidden = Array.isArray(r.deletedForUsers) ? r.deletedForUsers : [];
    return !hidden.includes(viewerId);
  }).length;

  if (conv.type === 'private') {
    const peerMember = members.find((m) => m.userId !== viewerId);
    const peerId = peerMember?.userId ?? viewerId;
    const [peerUser] = await db.select().from(users).where(eq(users.id, peerId)).limit(1);
    if (!peerUser) return null;

    const blocks = await db
      .select()
      .from(blockedUsers)
      .where(inArray(blockedUsers.blockerId, [viewerId, peerUser.id]));

    const isBlockedByMe = blocks.some(
      (b) => b.blockerId === viewerId && b.blockedId === peerUser.id
    );
    const hasBlockedMe = blocks.some(
      (b) => b.blockerId === peerUser.id && b.blockedId === viewerId
    );

    const aliasMap = await getAliasMap(viewerId, [peerUser.id]);
    const customName = aliasMap.get(peerUser.id) || null;
    const peerDto = applyUserPrivacy(
      peerUser,
      isBlockedByMe,
      hasBlockedMe,
      customName,
      viewerIsAdmin
    );

    return {
      id: conv.id,
      type: 'private' as const,
      title: peerDto.fullName,
      avatarUrl: peerDto.avatarUrl,
      peerUser: peerDto,
      isBlockedByMe,
      hasBlockedMe,
      group: null,
      channel: null,
      myRole: myMembership.role,
      isMuted: myMembership.isMuted,
      isArchived: myMembership.isArchived,
      isLocked: Boolean(myMembership.isLocked),
      unreadCount,
      lastMessage,
      lastMessageAt: conv.lastMessageAt.toISOString(),
    };
  }

  // Group conversation
  const [groupRow] = await db
    .select()
    .from(groups)
    .where(eq(groups.conversationId, conversationId))
    .limit(1);

  if (!groupRow) return null;

  const gMembers = await db
    .select()
    .from(groupMembers)
    .where(eq(groupMembers.groupId, groupRow.id));

  const myGroupMember = gMembers.find((m) => m.userId === viewerId);

  return {
    id: conv.id,
    type: 'group' as const,
    title: groupRow.name,
    avatarUrl: groupRow.avatarUrl,
    peerUser: null,
    isBlockedByMe: false,
    hasBlockedMe: false,
    group: {
      id: groupRow.id,
      name: groupRow.name,
      description: groupRow.description,
      avatarUrl: groupRow.avatarUrl,
      isVerified: Boolean(groupRow.isVerified),
      createdBy: groupRow.createdBy,
      memberCount: gMembers.length,
    },
    channel: null,
    myRole: myGroupMember?.role || myMembership.role,
    isMuted: myMembership.isMuted,
    isArchived: myMembership.isArchived,
    isLocked: Boolean(myMembership.isLocked),
    unreadCount,
    lastMessage,
    lastMessageAt: conv.lastMessageAt.toISOString(),
  };
}

export async function getMemberLockStatus(
  conversationId: number,
  userId: number
): Promise<{ exists: boolean; isLocked: boolean; role: string }> {
  const [membership] = await db
    .select({
      isLocked: conversationMembers.isLocked,
      role: conversationMembers.role,
    })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, userId)
      )
    )
    .limit(1);

  if (!membership) {
    return { exists: false, isLocked: false, role: 'member' };
  }
  return {
    exists: true,
    isLocked: Boolean(membership.isLocked),
    role: membership.role,
  };
}
