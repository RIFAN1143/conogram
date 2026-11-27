import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    phoneNumber: text('phone_number'),
    phoneVerified: boolean('phone_verified').notNull().default(false),
    email: text('email').unique(),
    fullName: text('full_name').notNull(),
    passwordHash: text('password_hash'),
    chatLockPasswordHash: text('chat_lock_password_hash'),
    chatLockVersion: integer('chat_lock_version').notNull().default(1),
    emailVerified: boolean('email_verified').notNull().default(false),
    isAdmin: boolean('is_admin').notNull().default(false),
    isVerified: boolean('is_verified').notNull().default(false),
    avatarUrl: text('avatar_url'),
    about: text('about').notNull().default('Hey there! I am using Conogram.'),
    isOnline: boolean('is_online').notNull().default(false),
    lastSeen: timestamp('last_seen').defaultNow().notNull(),
    privacyLastSeen: text('privacy_last_seen').notNull().default('everyone'),
    privacyProfilePhoto: text('privacy_profile_photo').notNull().default('everyone'),
    privacyAbout: text('privacy_about').notNull().default('everyone'),
    privacyReadReceipts: boolean('privacy_read_receipts').notNull().default(true),
    notificationsEnabled: boolean('notifications_enabled').notNull().default(true),
    soundEnabled: boolean('sound_enabled').notNull().default(true),
    showMessagePreview: boolean('show_message_preview').notNull().default(true),
    chatWallpaper: text('chat_wallpaper').notNull().default('doodle-dots'),
    chatWallpaperUrl: text('chat_wallpaper_url'),
    chatWallpaperOpacity: integer('chat_wallpaper_opacity').notNull().default(45),
    chatBubbleColor: text('chat_bubble_color').notNull().default('#005C4B'),
    chatThemeMode: text('chat_theme_mode').notNull().default('Conogram Default'),
    savedChatModes: jsonb('saved_chat_modes')
      .$type<
        {
          id: string;
          name: string;
          wallpaper: string;
          wallpaperUrl: string | null;
          opacity: number;
          bubbleColor: string;
        }[]
      >()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_phone_number_idx').on(table.phoneNumber)]
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    rememberMe: boolean('remember_me').notNull().default(true),
    expiresAt: timestamp('expires_at').notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('user_sessions_token_hash_idx').on(table.tokenHash)]
);

export const phoneOtps = pgTable('phone_otps', {
  id: serial('id').primaryKey(),
  phoneNumber: text('phone_number').notNull(),
  purpose: text('purpose').notNull(), // 'register' | 'reset_password'
  codeHash: text('code_hash').notNull(),
  provider: text('provider').notNull().default('sms'),
  pendingName: text('pending_name'),
  attempts: integer('attempts').notNull().default(0),
  verifiedAt: timestamp('verified_at'),
  verificationTokenHash: text('verification_token_hash'),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailOtps = pgTable('email_otps', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  purpose: text('purpose').notNull(),
  codeHash: text('code_hash').notNull(),
  pendingName: text('pending_name'),
  pendingPasswordHash: text('pending_password_hash'),
  pendingAvatarUrl: text('pending_avatar_url'),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  type: text('type').notNull().default('private'), // 'private' | 'group'
  directKey: text('direct_key').unique(), // sorted 'minId:maxId' for private chats
  lastMessageId: integer('last_message_id'),
  lastMessageAt: timestamp('last_message_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const conversationMembers = pgTable(
  'conversation_members',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'), // 'admin' | 'member'
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    lastReadAt: timestamp('last_read_at').defaultNow().notNull(),
    isMuted: boolean('is_muted').notNull().default(false),
    isArchived: boolean('is_archived').notNull().default(false),
    isLocked: boolean('is_locked').notNull().default(false),
    lockedAt: timestamp('locked_at'),
  },
  (table) => [
    uniqueIndex('conv_member_unique_idx').on(table.conversationId, table.userId),
    index('conv_member_user_idx').on(table.userId),
  ]
);

export const groups = pgTable('groups', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => conversations.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  avatarUrl: text('avatar_url'),
  isVerified: boolean('is_verified').notNull().default(false),
  createdBy: integer('created_by')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const channels = pgTable('channels', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => conversations.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  avatarUrl: text('avatar_url'),
  isVerified: boolean('is_verified').notNull().default(true),
  createdBy: integer('created_by')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const channelFollowers = pgTable(
  'channel_followers',
  {
    id: serial('id').primaryKey(),
    channelId: integer('channel_id')
      .references(() => channels.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    followedAt: timestamp('followed_at').defaultNow().notNull(),
    lastReadAt: timestamp('last_read_at').defaultNow().notNull(),
    isMuted: boolean('is_muted').notNull().default(false),
  },
  (table) => [
    uniqueIndex('channel_follower_unique_idx').on(table.channelId, table.userId),
    index('channel_follower_user_idx').on(table.userId),
  ]
);

export const groupMembers = pgTable(
  'group_members',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => groups.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'), // 'admin' | 'member'
    addedBy: integer('added_by').references(() => users.id, { onDelete: 'set null' }),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('group_member_unique_idx').on(table.groupId, table.userId),
  ]
);

export const mediaFiles = pgTable(
  'media_files',
  {
    id: serial('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    uploaderId: integer('uploader_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    conversationId: integer('conversation_id').references(() => conversations.id, {
      onDelete: 'cascade',
    }),
    scope: text('scope').notNull().default('message'), // 'message' | 'avatar' | 'group_avatar'
    storageFilename: text('storage_filename').notNull(),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    durationMs: integer('duration_ms'),
    waveform: jsonb('waveform').$type<number[]>(),
    isHd: boolean('is_hd').notNull().default(false),
    width: integer('width'),
    height: integer('height'),
    thumbStorageFilename: text('thumb_storage_filename'),
    thumbMimeType: text('thumb_mime_type'),
    thumbSizeBytes: integer('thumb_size_bytes'),
    thumbDataBase64: text('thumb_data_base64'),
    dataBase64: text('data_base64'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('media_files_conv_idx').on(table.conversationId),
    index('media_files_uploader_idx').on(table.uploaderId),
  ]
);

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    senderId: integer('sender_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull().default('text'), // 'text' | 'image' | 'video' | 'voice' | 'document' | 'system'
    content: text('content'),
    mediaId: integer('media_id').references(() => mediaFiles.id, {
      onDelete: 'set null',
    }),
    replyToId: integer('reply_to_id'),
    storyReply: jsonb('story_reply').$type<{
      storyId: number;
      authorId: number;
      authorName: string;
      type: 'text' | 'image' | 'video';
      textContent: string | null;
      backgroundColor: string | null;
      caption: string | null;
      mediaUrl: string | null;
      isReaction?: boolean;
    } | null>(),
    forwardedFromId: integer('forwarded_from_id'),
    isForwarded: boolean('is_forwarded').notNull().default(false),
    isViewOnce: boolean('is_view_once').notNull().default(false),
    deletedForEveryone: boolean('deleted_for_everyone').notNull().default(false),
    deletedForUsers: jsonb('deleted_for_users').$type<number[]>().notNull().default([]),
    editedAt: timestamp('edited_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('messages_conv_id_idx').on(table.conversationId, table.id),
    index('messages_media_idx').on(table.mediaId),
    index('messages_sender_idx').on(table.senderId),
  ]
);

export const messageReceipts = pgTable(
  'message_receipts',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    deliveredAt: timestamp('delivered_at'),
    readAt: timestamp('read_at'),
    voiceHeardAt: timestamp('voice_heard_at'),
    viewOnceOpenedAt: timestamp('view_once_opened_at'),
  },
  (table) => [
    uniqueIndex('msg_receipt_unique_idx').on(table.messageId, table.userId),
  ]
);

export const messageReactions = pgTable(
  'message_reactions',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('msg_reaction_unique_idx').on(table.messageId, table.userId),
  ]
);

export const polls = pgTable(
  'polls',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    creatorId: integer('creator_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    question: text('question').notNull(),
    allowMultiple: boolean('allow_multiple').notNull().default(false),
    endsAt: timestamp('ends_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('polls_conv_idx').on(table.conversationId)]
);

export const pollOptions = pgTable(
  'poll_options',
  {
    id: serial('id').primaryKey(),
    pollId: integer('poll_id')
      .references(() => polls.id, { onDelete: 'cascade' })
      .notNull(),
    optionIndex: integer('option_index').notNull(),
    text: text('text').notNull(),
  },
  (table) => [index('poll_options_poll_idx').on(table.pollId)]
);

export const pollVotes = pgTable(
  'poll_votes',
  {
    id: serial('id').primaryKey(),
    pollId: integer('poll_id')
      .references(() => polls.id, { onDelete: 'cascade' })
      .notNull(),
    optionId: integer('option_id')
      .references(() => pollOptions.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('poll_vote_unique_idx').on(table.pollId, table.optionId, table.userId),
  ]
);

export const blockedUsers = pgTable(
  'blocked_users',
  {
    id: serial('id').primaryKey(),
    blockerId: integer('blocker_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    blockedId: integer('blocked_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('blocked_user_unique_idx').on(table.blockerId, table.blockedId),
  ]
);

export const contactAliases = pgTable(
  'contact_aliases',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    targetUserId: integer('target_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    customName: text('custom_name').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('contact_alias_owner_target_idx').on(table.ownerId, table.targetUserId),
  ]
);

export const stories = pgTable(
  'stories',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull().default('text'), // 'text' | 'image' | 'video'
    textContent: text('text_content'),
    backgroundColor: text('background_color'),
    fontStyle: text('font_style').default('sans'),
    caption: text('caption'),
    mediaId: integer('media_id').references(() => mediaFiles.id, {
      onDelete: 'cascade',
    }),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('stories_expires_created_idx').on(table.expiresAt, table.createdAt),
    index('stories_media_idx').on(table.mediaId),
    index('stories_user_idx').on(table.userId),
  ]
);

export const storyViews = pgTable(
  'story_views',
  {
    id: serial('id').primaryKey(),
    storyId: integer('story_id')
      .references(() => stories.id, { onDelete: 'cascade' })
      .notNull(),
    viewerId: integer('viewer_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    viewedAt: timestamp('viewed_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('story_view_unique_idx').on(table.storyId, table.viewerId),
  ]
);

export const storyReactions = pgTable(
  'story_reactions',
  {
    id: serial('id').primaryKey(),
    storyId: integer('story_id')
      .references(() => stories.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('story_reaction_unique_idx').on(table.storyId, table.userId),
  ]
);

export const callLogs = pgTable(
  'call_logs',
  {
    id: serial('id').primaryKey(),
    callerId: integer('caller_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    calleeId: integer('callee_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    conversationId: integer('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    isGroup: boolean('is_group').notNull().default(false),
    callType: text('call_type').notNull().default('voice'), // 'voice' | 'video'
    status: text('status').notNull().default('ringing'), // 'ringing' | 'answered' | 'missed' | 'declined' | 'ended'
    seenByCallee: boolean('seen_by_callee').notNull().default(false),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    endedAt: timestamp('ended_at'),
    durationSec: integer('duration_sec').notNull().default(0),
  },
  (table) => [
    index('call_logs_caller_started_idx').on(table.callerId, table.startedAt),
    index('call_logs_callee_started_idx').on(table.calleeId, table.startedAt),
    index('call_logs_conv_idx').on(table.conversationId),
  ]
);

export const callParticipants = pgTable(
  'call_participants',
  {
    id: serial('id').primaryKey(),
    callId: integer('call_id')
      .references(() => callLogs.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('callee'), // 'caller' | 'callee'
    status: text('status').notNull().default('ringing'), // 'ringing' | 'joined' | 'declined' | 'missed' | 'left'
    seenByUser: boolean('seen_by_user').notNull().default(false),
    joinedAt: timestamp('joined_at'),
    leftAt: timestamp('left_at'),
  },
  (table) => [
    uniqueIndex('call_participant_unique_idx').on(table.callId, table.userId),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(userSessions),
  conversationMembers: many(conversationMembers),
  groupMembers: many(groupMembers),
  sentMessages: many(messages),
  receipts: many(messageReceipts),
}));

export const userSessionsRelations = relations(userSessions, ({ one }) => ({
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id],
  }),
}));

export const conversationsRelations = relations(conversations, ({ many, one }) => ({
  members: many(conversationMembers),
  messages: many(messages),
  group: one(groups, {
    fields: [conversations.id],
    references: [groups.conversationId],
  }),
  channel: one(channels, {
    fields: [conversations.id],
    references: [channels.conversationId],
  }),
}));

export const conversationMembersRelations = relations(conversationMembers, ({ one }) => ({
  conversation: one(conversations, {
    fields: [conversationMembers.conversationId],
    references: [conversations.id],
  }),
  user: one(users, {
    fields: [conversationMembers.userId],
    references: [users.id],
  }),
}));

export const groupsRelations = relations(groups, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [groups.conversationId],
    references: [conversations.id],
  }),
  members: many(groupMembers),
}));

export const channelsRelations = relations(channels, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [channels.conversationId],
    references: [conversations.id],
  }),
  followers: many(channelFollowers),
}));

export const channelFollowersRelations = relations(channelFollowers, ({ one }) => ({
  channel: one(channels, {
    fields: [channelFollowers.channelId],
    references: [channels.id],
  }),
  user: one(users, {
    fields: [channelFollowers.userId],
    references: [users.id],
  }),
}));

export const groupMembersRelations = relations(groupMembers, ({ one }) => ({
  group: one(groups, {
    fields: [groupMembers.groupId],
    references: [groups.id],
  }),
  user: one(users, {
    fields: [groupMembers.userId],
    references: [users.id],
  }),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  sender: one(users, {
    fields: [messages.senderId],
    references: [users.id],
  }),
  media: one(mediaFiles, {
    fields: [messages.mediaId],
    references: [mediaFiles.id],
  }),
  receipts: many(messageReceipts),
  reactions: many(messageReactions),
}));

export const messageReceiptsRelations = relations(messageReceipts, ({ one }) => ({
  message: one(messages, {
    fields: [messageReceipts.messageId],
    references: [messages.id],
  }),
  user: one(users, {
    fields: [messageReceipts.userId],
    references: [users.id],
  }),
}));

export const messageReactionsRelations = relations(messageReactions, ({ one }) => ({
  message: one(messages, {
    fields: [messageReactions.messageId],
    references: [messages.id],
  }),
  user: one(users, {
    fields: [messageReactions.userId],
    references: [users.id],
  }),
}));

export const storyReactionsRelations = relations(storyReactions, ({ one }) => ({
  story: one(stories, {
    fields: [storyReactions.storyId],
    references: [stories.id],
  }),
  user: one(users, {
    fields: [storyReactions.userId],
    references: [users.id],
  }),
}));

export const pollsRelations = relations(polls, ({ one, many }) => ({
  message: one(messages, {
    fields: [polls.messageId],
    references: [messages.id],
  }),
  options: many(pollOptions),
  votes: many(pollVotes),
}));

export const pollOptionsRelations = relations(pollOptions, ({ one, many }) => ({
  poll: one(polls, {
    fields: [pollOptions.pollId],
    references: [polls.id],
  }),
  votes: many(pollVotes),
}));

export const pollVotesRelations = relations(pollVotes, ({ one }) => ({
  poll: one(polls, {
    fields: [pollVotes.pollId],
    references: [polls.id],
  }),
  option: one(pollOptions, {
    fields: [pollVotes.optionId],
    references: [pollOptions.id],
  }),
  user: one(users, {
    fields: [pollVotes.userId],
    references: [users.id],
  }),
}));
