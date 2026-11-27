import type { ChatWallpaperId, SavedChatMode } from './lib/wallpapers';

export type ActiveNavSection = 'chats' | 'groups' | 'story' | 'channels' | 'calls';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  isAdmin?: boolean;
  isVerified?: boolean;
  avatarUrl: string | null;
  about: string;
  isOnline: boolean;
  lastSeen: string;
  hasPassword: boolean;
  hasChatLockPassword: boolean;
  privacyLastSeen: 'everyone' | 'contacts' | 'nobody';
  privacyProfilePhoto: 'everyone' | 'contacts' | 'nobody';
  privacyAbout: 'everyone' | 'contacts' | 'nobody';
  privacyReadReceipts: boolean;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  showMessagePreview: boolean;
  chatWallpaper: ChatWallpaperId;
  chatWallpaperUrl: string | null;
  chatWallpaperOpacity: number;
  chatBubbleColor: string;
  chatThemeMode: string;
  savedChatModes: SavedChatMode[];
  createdAt: string;
}

export interface PublicUser {
  id: number;
  uid: string;
  fullName: string;
  registeredName?: string;
  customName?: string | null;
  avatarUrl: string | null;
  about: string;
  isOnline: boolean;
  lastSeen: string | null;
  isVerified?: boolean;
  nameLocked?: boolean;
  callDisabled?: boolean;
  isBlockedByMe?: boolean;
  hasBlockedMe?: boolean;
}

export interface MessageMedia {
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
  isHd?: boolean;
}

export interface MessageReactionItem {
  userId: number;
  userName: string;
  avatarUrl: string | null;
  isVerified?: boolean;
  emoji: string;
  updatedAt: string;
}

export interface StoryReplyPreview {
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

export interface PollVoterItem {
  userId: number;
  userName: string;
  avatarUrl: string | null;
  isVerified?: boolean;
  votedAt: string;
}

export interface PollOptionItem {
  id: number;
  text: string;
  voteCount: number;
  votedByMe: boolean;
  voters: PollVoterItem[];
}

export interface PollData {
  id: number;
  question: string;
  allowMultiple: boolean;
  endsAt: string | null;
  isEnded: boolean;
  totalVotes: number;
  options: PollOptionItem[];
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  senderAvatarUrl: string | null;
  senderIsVerified?: boolean;
  type: 'text' | 'image' | 'video' | 'voice' | 'document' | 'poll' | 'system';
  content: string | null;
  media: MessageMedia | null;
  poll?: PollData | null;
  replyTo: {
    id: number;
    senderId: number;
    senderName: string;
    type: string;
    content: string | null;
    isViewOnce: boolean;
  } | null;
  storyReply?: StoryReplyPreview | null;
  reactions?: MessageReactionItem[];
  isForwarded: boolean;
  isViewOnce: boolean;
  viewOnceOpenedByMe: boolean;
  viewOnceOpenedByAny: boolean;
  deletedForEveryone: boolean;
  deliveryStatus: 'sent' | 'delivered' | 'read';
  voiceHeard?: boolean;
  voiceHeardByMe?: boolean;
  editedAt?: string | null;
  createdAt: string;
}

export interface MessageRecipientInfo {
  userId: number;
  fullName: string;
  avatarUrl: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  voiceHeardAt: string | null;
}

export interface ChannelSummary {
  id: number;
  conversationId?: number;
  name: string;
  description: string;
  avatarUrl: string | null;
  isVerified: boolean;
  followerCount: number;
  isFollowed: boolean;
  createdBy: number;
  createdAt?: string;
}

export interface ConversationSummary {
  id: number;
  type: 'private' | 'group' | 'channel';
  title: string;
  avatarUrl: string | null;
  peerUser: PublicUser | null;
  isBlockedByMe: boolean;
  hasBlockedMe: boolean;
  group: {
    id: number;
    name: string;
    description: string;
    avatarUrl: string | null;
    isVerified?: boolean;
    createdBy: number;
    memberCount: number;
  } | null;
  channel?: ChannelSummary | null;
  myRole: 'admin' | 'member';
  isMuted: boolean;
  isArchived: boolean;
  isLocked: boolean;
  unreadCount: number;
  lastMessage: ChatMessage | null;
  lastMessageAt: string;
}

export interface GroupMemberInfo {
  id: number;
  fullName: string;
  registeredName?: string;
  customName?: string | null;
  avatarUrl: string | null;
  about: string;
  isVerified?: boolean;
  nameLocked?: boolean;
  isOnline: boolean;
  role: 'admin' | 'member';
  joinedAt: string;
}

export interface SharedMediaItem {
  messageId: number;
  type: string;
  url: string;
  thumbUrl?: string | null;
  originalName: string;
  mimeType: string;
  createdAt: string;
}

export interface GroupDetailPayload {
  group: {
    id: number;
    conversationId: number;
    name: string;
    description: string;
    avatarUrl: string | null;
    isVerified?: boolean;
    createdBy: number;
    createdAt: string;
  };
  members: GroupMemberInfo[];
  sharedMedia: SharedMediaItem[];
}

export interface StoryViewerInfo {
  viewerId: number;
  displayName: string;
  registeredName: string;
  avatarUrl: string | null;
  viewedAt: string;
  reactionEmoji?: string | null;
}

export interface StoryItem {
  id: number;
  userId: number;
  type: 'text' | 'image' | 'video';
  textContent: string | null;
  backgroundColor: string | null;
  fontStyle: string;
  caption: string | null;
  mediaUrl: string | null;
  thumbUrl?: string | null;
  width?: number | null;
  height?: number | null;
  mimeType: string | null;
  viewedByMe: boolean;
  myReaction?: string | null;
  reactionCount?: number;
  viewCount?: number;
  viewers?: StoryViewerInfo[];
  createdAt: string;
  expiresAt: string;
}

export interface StoryGroup {
  user: PublicUser;
  hasUnviewed: boolean;
  latestAt: string;
  stories: StoryItem[];
}

export interface CallParticipantInfo {
  userId: number;
  fullName: string;
  avatarUrl: string | null;
  role: 'caller' | 'callee';
  status: 'ringing' | 'joined' | 'declined' | 'missed' | 'left';
  isOnline?: boolean;
}

export interface CallLogItem {
  id: number;
  direction: 'incoming' | 'outgoing';
  callType: 'voice' | 'video';
  status: 'ringing' | 'answered' | 'missed' | 'declined' | 'ended';
  seenByCallee?: boolean;
  isGroup?: boolean;
  conversationId?: number | null;
  groupName?: string | null;
  groupAvatarUrl?: string | null;
  participants?: CallParticipantInfo[];
  durationSec: number;
  startedAt: string;
  endedAt: string | null;
  peer: PublicUser;
}
