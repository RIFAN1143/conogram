import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  Check,
  CheckCheck,
  CircleDot,
  FileText,
  Image as ImageIcon,
  Lock,
  LogOut,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Radio,
  Search,
  Unlock,
  UserCircle,
  UserPlus,
  Users,
  Video,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { MessageDraft } from '../lib/drafts';
import type {
  ActiveNavSection,
  AuthUser,
  CallLogItem,
  ChatMessage,
  ConversationSummary,
  PublicUser,
  StoryGroup,
  StoryItem,
} from '../types';
import { CallsSection } from './CallsSection';
import { ConogramLogo, UserAvatar, VerifiedBadge } from './ConogramLogo';
import { StoriesSection } from './StoriesSection';

function formatSidebarTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

interface SidebarProps {
  activeNav: ActiveNavSection;
  currentUser: AuthUser;
  conversations: ConversationSummary[];
  activeConversationId: number | null;
  typingMap: Record<number, { userId: number; fullName: string }[]>;
  draftsMap?: Record<number, MessageDraft>;
  myStories: StoryItem[];
  contactUpdates: StoryGroup[];
  loadingStories: boolean;
  calls: CallLogItem[];
  loadingCalls: boolean;
  onSelectConversation: (convId: number) => void;
  onStartPrivateChat: (userId: number) => void;
  onOpenNewFriend: () => void;
  onOpenNewGroup: () => void;
  onOpenNewChannel: () => void;
  onFollowChannel: (conversationId: number) => void;
  onUnfollowChannel: (conversationId: number) => void;
  onOpenMyAccount: () => void;
  onOpenCamera: () => void;
  onOpenStoryComposer: (mode: 'media' | 'text') => void;
  onRefreshStories: () => void;
  onStoryViewedLocal: (storyId: number) => void;
  onStoryDeletedLocal: (storyId: number) => void;
  onStoryReactedLocal?: (storyId: number, emoji: string) => void;
  onStatusMessageSent?: (msg: ChatMessage, conv: ConversationSummary) => void;
  onOpenChatFromStory?: (conversationId: number) => void;
  onStartCall: (peer: PublicUser, callType: 'voice' | 'video') => void;
  onStartGroupCall: (conversation: ConversationSummary, callType: 'voice' | 'video') => void;
  isChatsUnlocked: boolean;
  onUnlockWithPassword: (password: string) => Promise<boolean>;
  onRelockChats: () => void;
  onRemoveChatLock: (conversation: ConversationSummary) => void;
  onLogout: () => void;
}

export function Sidebar({
  activeNav,
  currentUser,
  conversations,
  activeConversationId,
  typingMap,
  draftsMap = {},
  myStories,
  contactUpdates,
  loadingStories,
  calls,
  loadingCalls,
  onSelectConversation,
  onStartPrivateChat,
  onOpenNewFriend,
  onOpenNewGroup,
  onOpenNewChannel,
  onFollowChannel,
  onUnfollowChannel,
  onOpenMyAccount,
  onOpenCamera,
  onOpenStoryComposer,
  onRefreshStories,
  onStoryViewedLocal,
  onStoryDeletedLocal,
  onStoryReactedLocal,
  onStatusMessageSent,
  onOpenChatFromStory,
  onStartCall,
  onStartGroupCall,
  isChatsUnlocked,
  onUnlockWithPassword,
  onRelockChats,
  onRemoveChatLock,
  onLogout,
}: SidebarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'unread'>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [discoveredUsers, setDiscoveredUsers] = useState<PublicUser[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastTriedUnlockRef = useRef<string>('');

  useEffect(() => {
    setFilterTab('all');
    setSearchQuery('');
    setSearchOpen(false);
  }, [activeNav]);

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (activeNav !== 'chats') {
      setDiscoveredUsers([]);
      return;
    }
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setDiscoveredUsers([]);
      return;
    }
    let cancelled = false;
    setSearchingUsers(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ users: PublicUser[] }>(
        `/api/users/search?q=${encodeURIComponent(trimmed)}`
      )
        .then((res) => {
          if (!cancelled) setDiscoveredUsers(res.users);
        })
        .catch(() => {
          if (!cancelled) setDiscoveredUsers([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingUsers(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, activeNav]);

  // Attempt unlock when user types their chat lock password into the search bar
  useEffect(() => {
    if (
      !currentUser.hasChatLockPassword ||
      isChatsUnlocked ||
      (activeNav !== 'chats' && activeNav !== 'groups')
    ) {
      lastTriedUnlockRef.current = '';
      return;
    }
    if (searchQuery.length < 4 || searchQuery === lastTriedUnlockRef.current) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      lastTriedUnlockRef.current = searchQuery;
      const unlocked = await onUnlockWithPassword(searchQuery);
      if (!cancelled && unlocked) {
        setSearchQuery('');
        setDiscoveredUsers([]);
        setSearchOpen(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    searchQuery,
    activeNav,
    currentUser.hasChatLockPassword,
    isChatsUnlocked,
    onUnlockWithPassword,
  ]);

  const unlockedConversations = isChatsUnlocked
    ? conversations.filter((conv) => {
        if (!conv.isLocked) return false;
        if (filterTab === 'unread' && conv.unreadCount === 0) return false;
        if (!searchQuery.trim()) return true;
        const q = searchQuery.trim().toLowerCase();
        return (
          conv.title.toLowerCase().includes(q) ||
          (conv.lastMessage?.content || '').toLowerCase().includes(q)
        );
      })
    : [];

  // Strict separation: Chats shows ONLY private chats; Groups shows ONLY groups; Channels shows ONLY channels
  const sectionConversations = conversations.filter((conv) => {
    if (conv.isLocked) return false;
    if (activeNav === 'chats') return conv.type === 'private';
    if (activeNav === 'groups') return conv.type === 'group';
    if (activeNav === 'channels') return conv.type === 'channel';
    return false;
  });

  const filteredConversations = sectionConversations.filter((conv) => {
    if (filterTab === 'unread') {
      if (conv.type === 'channel') {
        if (!conv.channel?.isFollowed || conv.unreadCount === 0) return false;
      } else if (conv.unreadCount === 0) {
        return false;
      }
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (
      conv.title.toLowerCase().includes(q) ||
      (conv.lastMessage?.content || '').toLowerCase().includes(q) ||
      (conv.channel?.description || '').toLowerCase().includes(q)
    );
  });

  const unreadTabCount =
    sectionConversations.filter((conv) =>
      conv.type === 'channel'
        ? Boolean(conv.channel?.isFollowed) && conv.unreadCount > 0
        : conv.unreadCount > 0
    ).length +
    (isChatsUnlocked
      ? conversations.filter((conv) => conv.isLocked && conv.unreadCount > 0).length
      : 0);
  const unreadTabBadge = unreadTabCount > 99 ? '99+' : String(unreadTabCount);

  const existingPeerIds = new Set(
    conversations
      .filter((c) => c.type === 'private' && c.peerUser)
      .map((c) => c.peerUser!.id)
  );
  const extraUsers = discoveredUsers.filter((u) => !existingPeerIds.has(u.id));

  const headerTitle =
    activeNav === 'chats'
      ? 'Conogram'
      : activeNav === 'groups'
      ? 'Groups'
      : activeNav === 'story'
      ? 'Story'
      : activeNav === 'channels'
      ? 'Channels'
      : 'Calls';

  return (
    <aside className="h-full w-full flex flex-col bg-[#111B21] border-r border-[#2A3942] select-none relative">
      {/* Top Header (Image 1 layout in Conogram dark theme — NO user profile picture) */}
      <header className="h-[60px] px-4 bg-[#202C33] flex items-center justify-between gap-2 shrink-0 border-b border-[#2A3942]/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="md:hidden shrink-0">
            <ConogramLogo size={26} />
          </span>
          <h1 className="font-display font-bold text-xl tracking-tight text-[#E9EDEF] truncate">
            {headerTitle}
          </h1>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          <button
            type="button"
            onClick={onOpenCamera}
            title="Camera & media"
            aria-label="Open camera or choose media"
            className="w-10 h-10 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] transition-colors cursor-pointer"
          >
            <Camera size={20} />
          </button>

          <button
            type="button"
            onClick={() => {
              if (searchOpen && !searchQuery) {
                setSearchOpen(false);
              } else {
                setSearchOpen(true);
              }
            }}
            title="Search"
            aria-label="Search"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              searchOpen
                ? 'bg-[#2A3942] text-[#00A884]'
                : 'text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF]'
            }`}
          >
            <Search size={20} />
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="Menu"
            aria-label="Menu"
            className="w-10 h-10 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] transition-colors cursor-pointer"
          >
            <MoreVertical size={20} />
          </button>

          {/* 3-Dot Menu (Strictly: New group, New friend, My account, Log out) */}
          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 top-11 w-52 bg-[#233138] border border-[#2A3942] rounded-xl shadow-2xl py-1.5 z-40">
                {currentUser.isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenNewChannel();
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-3 cursor-pointer"
                  >
                    <Radio size={16} className="text-[#00A884]" />
                    New channel
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenNewGroup();
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-3 cursor-pointer"
                >
                  <Users size={16} className="text-[#8696A0]" />
                  New group
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenNewFriend();
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-3 cursor-pointer"
                >
                  <UserPlus size={16} className="text-[#8696A0]" />
                  New friend
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenMyAccount();
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-3 cursor-pointer"
                >
                  <UserCircle size={16} className="text-[#8696A0]" />
                  My account
                </button>
                <div className="my-1 border-t border-[#2A3942]" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-red-400 hover:bg-[#111B21]/60 flex items-center gap-3 cursor-pointer"
                >
                  <LogOut size={16} />
                  Log out
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Expandable Search Input */}
      {searchOpen && (
        <div className="px-3 py-2 bg-[#111B21] border-b border-[#2A3942]/60 shrink-0">
          <div className="relative flex items-center">
            <Search size={16} className="absolute left-3.5 text-[#8696A0] pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={async (e) => {
                if (
                  e.key === 'Enter' &&
                  currentUser.hasChatLockPassword &&
                  !isChatsUnlocked &&
                  (activeNav === 'chats' || activeNav === 'groups') &&
                  searchQuery.length >= 4
                ) {
                  e.preventDefault();
                  const unlocked = await onUnlockWithPassword(searchQuery);
                  if (unlocked) {
                    setSearchQuery('');
                    setDiscoveredUsers([]);
                    setSearchOpen(false);
                  }
                }
              }}
              placeholder={
                activeNav === 'groups'
                  ? 'Search groups...'
                  : activeNav === 'story'
                  ? 'Search status updates...'
                  : activeNav === 'channels'
                  ? 'Search channels...'
                  : activeNav === 'calls'
                  ? 'Search call history...'
                  : 'Search chats or find friends...'
              }
              className="w-full pl-10 pr-8 py-2 bg-[#202C33] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:ring-1 focus:ring-[#00A884]"
            />
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchOpen(false);
              }}
              aria-label="Close search"
              className="absolute right-2.5 text-[#8696A0] hover:text-[#E9EDEF] p-0.5 cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* CHATS, GROUPS OR CHANNELS VIEW */}
      {(activeNav === 'chats' || activeNav === 'groups' || activeNav === 'channels') && (
        <>
          {/* Filter Pills (Image 1 style) */}
          <div className="px-3.5 py-2.5 flex items-center gap-2 border-b border-[#202C33] shrink-0">
            <button
              type="button"
              onClick={() => setFilterTab('all')}
              className={`px-3.5 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterTab === 'all'
                  ? 'bg-[#00A884]/20 text-[#00A884]'
                  : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('unread')}
              className={`px-3.5 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                filterTab === 'unread'
                  ? 'bg-[#00A884]/20 text-[#00A884]'
                  : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
            >
              <span>Unread</span>
              <span
                className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-bold tabular-nums inline-flex items-center justify-center leading-none ${
                  unreadTabCount > 0
                    ? 'bg-[#00A884] text-[#111B21]'
                    : 'bg-[#111B21]/70 text-[#8696A0]'
                }`}
              >
                {unreadTabBadge}
              </span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto pb-24">
            {/* Unlocked Chats Section (shown when unlocked via search bar) */}
            {isChatsUnlocked && unlockedConversations.length > 0 && (
              <div className="bg-[#182229]/70 border-b border-[#2A3942]">
                <div className="px-3.5 py-2 flex items-center justify-between gap-2 bg-[#202C33]/80 border-b border-[#2A3942]/70">
                  <div className="flex items-center gap-2 min-w-0">
                    <Unlock size={14} className="text-[#00A884] shrink-0" />
                    <span className="text-xs font-semibold text-[#00A884] truncate">
                      Unlocked chats
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[#00A884]/15 text-[#00A884] text-[10px] font-semibold">
                      Unlocked
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onRelockChats}
                    className="px-2.5 py-1 rounded-lg bg-[#111B21] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-medium text-[#E9EDEF] flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Lock size={11} className="text-[#00A884]" />
                    Lock &amp; hide
                  </button>
                </div>

                {unlockedConversations.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  const typingList = typingMap[conv.id] || [];
                  const isOnline =
                    conv.type === 'private' && conv.peerUser ? conv.peerUser.isOnline : false;
                  const lastMsg = conv.lastMessage;

                  return (
                    <div
                      key={conv.id}
                      className={`flex items-center border-b border-[#202C33]/80 transition-colors ${
                        isActive ? 'bg-[#2A3942]' : 'hover:bg-[#202C33]/70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectConversation(conv.id)}
                        className="flex-1 min-w-0 pl-3.5 pr-2 py-3 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <UserAvatar
                          src={conv.avatarUrl}
                          name={conv.title}
                          size={44}
                          isGroup={conv.type === 'group'}
                          isOnline={isOnline}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[14px] font-medium text-[#E9EDEF] truncate">
                                {conv.title}
                              </span>
                              {((conv.type === 'private' && conv.peerUser?.isVerified) ||
                                (conv.type === 'group' && conv.group?.isVerified) ||
                                (conv.type === 'channel' && conv.channel?.isVerified)) && (
                                <VerifiedBadge size={14} />
                              )}
                              <span className="px-1.5 py-0.5 rounded bg-[#00A884]/15 text-[#00A884] text-[9px] font-semibold shrink-0">
                                Unlocked
                              </span>
                            </div>
                            <span
                              className={`text-[11px] tabular-nums shrink-0 ${
                                conv.unreadCount > 0
                                  ? 'text-[#00A884] font-semibold'
                                  : 'text-[#8696A0]'
                              }`}
                            >
                              {formatSidebarTime(conv.lastMessageAt)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <div className="text-[12.5px] text-[#8696A0] truncate">
                              {typingList.length > 0 ? (
                                <span className="text-[#00A884] font-medium">
                                  {conv.type === 'group'
                                    ? `${typingList[0].fullName} is typing...`
                                    : 'typing...'}
                                </span>
                              ) : draftsMap[conv.id]?.text?.trim() ? (
                                <span className="inline-flex items-center gap-1 min-w-0 truncate">
                                  <span className="text-[#00A884] font-medium shrink-0">Draft:</span>
                                  <span className="truncate text-[#AEBAC1]">
                                    {draftsMap[conv.id].text.trim()}
                                  </span>
                                </span>
                              ) : lastMsg ? (
                                lastMsg.deletedForEveryone ? (
                                  <span className="italic">This message was deleted</span>
                                ) : lastMsg.type === 'poll' ? (
                                  <span className="inline-flex items-center gap-1 truncate">
                                    <BarChart3 size={12} className="text-[#00A884] shrink-0" />
                                    <span className="truncate">
                                      Poll: {lastMsg.poll?.question || lastMsg.content}
                                    </span>
                                  </span>
                                ) : (
                                  lastMsg.content || lastMsg.type
                                )
                              ) : (
                                'Tap to open unlocked chat'
                              )}
                            </div>
                            {conv.unreadCount > 0 && (
                              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#00A884] text-[#111B21] text-[10px] font-bold tabular-nums flex items-center justify-center shrink-0">
                                {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="pr-2.5 flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={onRelockChats}
                          title="Lock & hide chat again"
                          aria-label="Lock and hide chat again"
                          className="p-1.5 rounded-lg text-[#00A884] hover:bg-[#111B21] cursor-pointer"
                        >
                          <Lock size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveChatLock(conv)}
                          title="Remove chat lock"
                          aria-label="Remove chat lock"
                          className="p-1.5 rounded-lg text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#111B21] cursor-pointer"
                        >
                          <Unlock size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {filteredConversations.length === 0 &&
              unlockedConversations.length === 0 &&
              !searchQuery.trim() && (
              <div className="px-6 py-12 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#202C33] text-[#00A884] flex items-center justify-center mx-auto mb-3">
                  {activeNav === 'groups' ? (
                    <Users size={22} />
                  ) : activeNav === 'channels' ? (
                    <Radio size={22} />
                  ) : (
                    <MessageSquarePlus size={22} />
                  )}
                </div>
                <p className="text-sm font-medium text-[#E9EDEF]">
                  {filterTab === 'unread'
                    ? activeNav === 'channels'
                      ? 'No unread channel updates'
                      : 'No unread messages'
                    : activeNav === 'groups'
                    ? 'No groups yet'
                    : activeNav === 'channels'
                    ? 'No channels yet'
                    : 'No private chats yet'}
                </p>
                <p className="text-xs text-[#8696A0] mt-1 mb-4">
                  {activeNav === 'groups'
                    ? 'Create a group to chat with multiple Conogram friends at once.'
                    : activeNav === 'channels'
                    ? currentUser.isAdmin
                      ? 'Create an official Conogram channel to broadcast updates and polls.'
                      : 'Official Conogram channels will appear here once published.'
                    : 'Tap New friend to find someone on Conogram and start chatting.'}
                </p>
                {filterTab === 'all' &&
                  (activeNav !== 'channels' || currentUser.isAdmin) && (
                  <button
                    type="button"
                    onClick={
                      activeNav === 'groups'
                        ? onOpenNewGroup
                        : activeNav === 'channels'
                        ? onOpenNewChannel
                        : onOpenNewFriend
                    }
                    className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {activeNav === 'groups'
                      ? 'Create group'
                      : activeNav === 'channels'
                      ? 'Create channel'
                      : 'Find friends'}
                  </button>
                )}
              </div>
            )}

            {filteredConversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              const typingList = typingMap[conv.id] || [];
              const isOnline =
                conv.type === 'private' && conv.peerUser ? conv.peerUser.isOnline : false;
              const lastMsg = conv.lastMessage;
              const isVerified =
                (conv.type === 'private' && Boolean(conv.peerUser?.isVerified)) ||
                (conv.type === 'group' && Boolean(conv.group?.isVerified)) ||
                (conv.type === 'channel' && Boolean(conv.channel?.isVerified));

              const rowPreview = (
                <div className="flex items-center gap-1 min-w-0 text-[13px] text-[#8696A0] truncate">
                  {typingList.length > 0 ? (
                    <span className="text-[#00A884] font-medium truncate">
                      {conv.type === 'group'
                        ? `${typingList[0].fullName} is typing...`
                        : 'typing...'}
                    </span>
                  ) : draftsMap[conv.id]?.text?.trim() ? (
                    <span className="inline-flex items-center gap-1 min-w-0 truncate">
                      <span className="text-[#00A884] font-medium shrink-0">Draft:</span>
                      <span className="truncate text-[#AEBAC1]">
                        {draftsMap[conv.id].text.trim()}
                      </span>
                    </span>
                  ) : lastMsg ? (
                    <>
                      {lastMsg.senderId === currentUser.id &&
                        lastMsg.type !== 'system' &&
                        !lastMsg.deletedForEveryone && (
                          <span className="shrink-0">
                            {lastMsg.deliveryStatus === 'read' ? (
                              <CheckCheck size={15} className="text-[#53BDEB]" />
                            ) : lastMsg.deliveryStatus === 'delivered' ? (
                              <CheckCheck size={15} className="text-[#00A884]" />
                            ) : (
                              <Check size={15} className="text-[#8696A0]" />
                            )}
                          </span>
                        )}
                      {lastMsg.deletedForEveryone ? (
                        <span className="italic truncate">This message was deleted</span>
                      ) : lastMsg.isViewOnce ? (
                        <span className="inline-flex items-center gap-1 truncate">
                          <CircleDot size={13} className="text-[#00A884] shrink-0" />
                          <span>
                            {lastMsg.type === 'video' ? 'Video' : 'Photo'} (View once)
                          </span>
                        </span>
                      ) : lastMsg.type === 'image' ? (
                        <span className="inline-flex items-center gap-1 truncate">
                          <ImageIcon size={13} className="shrink-0" />
                          <span>{lastMsg.content || 'Photo'}</span>
                        </span>
                      ) : lastMsg.type === 'video' ? (
                        <span className="inline-flex items-center gap-1 truncate">
                          <Video size={13} className="shrink-0" />
                          <span>{lastMsg.content || 'Video'}</span>
                        </span>
                      ) : lastMsg.type === 'voice' ? (
                        <span className="inline-flex items-center gap-1 truncate">
                          <Mic size={13} className="text-[#00A884] shrink-0" />
                          <span>Voice message</span>
                        </span>
                      ) : lastMsg.type === 'document' ? (
                        <span className="inline-flex items-center gap-1 truncate">
                          <FileText size={13} className="shrink-0" />
                          <span>{lastMsg.media?.originalName || 'Document'}</span>
                        </span>
                      ) : lastMsg.type === 'poll' ? (
                        <span className="inline-flex items-center gap-1 truncate">
                          <BarChart3 size={13} className="text-[#00A884] shrink-0" />
                          <span className="truncate">
                            Poll: {lastMsg.poll?.question || lastMsg.content}
                          </span>
                        </span>
                      ) : (
                        <span className="truncate">
                          {conv.type === 'group' && lastMsg.type !== 'system'
                            ? `${
                                lastMsg.senderId === currentUser.id
                                  ? 'You'
                                  : lastMsg.senderName.split(' ')[0]
                              }: ${lastMsg.content || ''}`
                            : lastMsg.content}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-[#8696A0]/70 truncate">
                      {conv.type === 'channel'
                        ? conv.channel?.description || 'Tap to view channel posts'
                        : 'Tap to start chatting'}
                    </span>
                  )}
                </div>
              );

              if (conv.type === 'channel') {
                const isFollowed = Boolean(conv.channel?.isFollowed);
                const followerCount = conv.channel?.followerCount ?? 0;
                return (
                  <div
                    key={conv.id}
                    className={`flex items-center gap-2 border-b border-[#202C33]/70 pr-3 transition-colors ${
                      isActive ? 'bg-[#2A3942]' : 'hover:bg-[#202C33]/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectConversation(conv.id)}
                      className="flex-1 min-w-0 pl-3.5 py-3 flex items-center gap-3 text-left cursor-pointer"
                    >
                      <UserAvatar
                        src={conv.avatarUrl}
                        name={conv.title}
                        size={48}
                        isGroup
                      />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[15px] font-medium text-[#E9EDEF] truncate">
                              {conv.title}
                            </span>
                            {isVerified && <VerifiedBadge size={14} />}
                          </div>
                          <span
                            className={`text-[11px] tabular-nums shrink-0 ${
                              isFollowed && conv.unreadCount > 0
                                ? 'text-[#00A884] font-semibold'
                                : 'text-[#8696A0]'
                            }`}
                          >
                            {formatSidebarTime(conv.lastMessageAt)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          {rowPreview}
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isFollowed && conv.isMuted && (
                              <VolumeX size={14} className="text-[#8696A0]" />
                            )}
                            {isFollowed && conv.unreadCount > 0 && (
                              <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00A884] text-[#111B21] text-[11px] font-bold tabular-nums flex items-center justify-center">
                                {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="text-[11px] text-[#8696A0] mt-0.5 tabular-nums">
                          {followerCount} {followerCount === 1 ? 'follower' : 'followers'}
                        </p>
                      </div>
                    </button>

                    {!currentUser.isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          isFollowed
                            ? onUnfollowChannel(conv.id)
                            : onFollowChannel(conv.id)
                        }
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                          isFollowed
                            ? 'bg-[#111B21]/80 hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF]'
                            : 'bg-[#00A884] hover:bg-[#029475] text-[#111B21]'
                        }`}
                      >
                        {isFollowed ? 'Following' : 'Follow'}
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full px-3.5 py-3 flex items-center gap-3 text-left transition-colors border-b border-[#202C33]/70 cursor-pointer ${
                    isActive ? 'bg-[#2A3942]' : 'hover:bg-[#202C33]/70'
                  }`}
                >
                  <UserAvatar
                    src={conv.avatarUrl}
                    name={conv.title}
                    size={48}
                    isGroup={conv.type === 'group'}
                    isOnline={isOnline}
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[15px] font-medium text-[#E9EDEF] truncate">
                          {conv.title}
                        </span>
                        {isVerified && <VerifiedBadge size={14} />}
                      </div>
                      <span
                        className={`text-[11px] tabular-nums shrink-0 ${
                          conv.unreadCount > 0 ? 'text-[#00A884] font-semibold' : 'text-[#8696A0]'
                        }`}
                      >
                        {formatSidebarTime(conv.lastMessageAt)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      {rowPreview}

                      <div className="flex items-center gap-1.5 shrink-0">
                        {conv.isMuted && <VolumeX size={14} className="text-[#8696A0]" />}
                        {conv.unreadCount > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00A884] text-[#111B21] text-[11px] font-bold tabular-nums flex items-center justify-center">
                            {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}

            {/* Dynamic User Discovery Results when searching in Chats */}
            {activeNav === 'chats' && searchQuery.trim() && (
              <div className="pt-2 pb-4">
                <div className="px-4 py-2 text-xs font-semibold text-[#00A884]">
                  Conogram directory
                </div>
                {searchingUsers && (
                  <div className="px-4 py-3 text-xs text-[#8696A0]">Searching users...</div>
                )}
                {!searchingUsers && extraUsers.length === 0 && filteredConversations.length === 0 && (
                  <div className="px-4 py-4 text-xs text-[#8696A0]">
                    No matching chats or friends found for &ldquo;{searchQuery.trim()}&rdquo;.
                  </div>
                )}
                {extraUsers.map((user) => (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchOpen(false);
                      onStartPrivateChat(user.id);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-[#202C33]/70 transition-colors cursor-pointer"
                  >
                    <UserAvatar
                      src={user.avatarUrl}
                      name={user.fullName}
                      size={44}
                      isOnline={user.isOnline}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-medium text-[#E9EDEF] truncate">
                          {user.fullName}
                        </span>
                        {user.isVerified && <VerifiedBadge size={13} />}
                      </div>
                      <div className="text-xs text-[#8696A0] truncate">
                        {user.about || 'Available on Conogram'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Floating Primary Action Button (Image 1 style) */}
          {(activeNav !== 'channels' || currentUser.isAdmin) && (
            <button
              type="button"
              onClick={
                activeNav === 'groups'
                  ? onOpenNewGroup
                  : activeNav === 'channels'
                  ? onOpenNewChannel
                  : onOpenNewFriend
              }
              title={
                activeNav === 'groups'
                  ? 'New group'
                  : activeNav === 'channels'
                  ? 'New channel'
                  : 'New friend'
              }
              aria-label={
                activeNav === 'groups'
                  ? 'New group'
                  : activeNav === 'channels'
                  ? 'New channel'
                  : 'New friend'
              }
              className="absolute bottom-4 right-4 w-14 h-14 rounded-2xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] shadow-xl flex items-center justify-center transition-colors cursor-pointer z-10"
            >
              {activeNav === 'groups' ? (
                <Users size={23} />
              ) : activeNav === 'channels' ? (
                <Radio size={23} />
              ) : (
                <MessageSquarePlus size={23} />
              )}
            </button>
          )}
        </>
      )}

      {/* STORY VIEW */}
      {activeNav === 'story' && (
        <StoriesSection
          currentUser={currentUser}
          myStories={myStories}
          contactUpdates={contactUpdates}
          loading={loadingStories}
          searchQuery={searchQuery}
          onOpenComposer={onOpenStoryComposer}
          onRefreshStories={onRefreshStories}
          onStoryViewedLocal={onStoryViewedLocal}
          onStoryDeletedLocal={onStoryDeletedLocal}
          onStoryReactedLocal={onStoryReactedLocal}
          onStatusMessageSent={onStatusMessageSent}
          onOpenChatFromStory={onOpenChatFromStory}
        />
      )}

      {/* CALLS VIEW */}
      {activeNav === 'calls' && (
        <CallsSection
          calls={calls}
          groupConversations={conversations.filter((c) => c.type === 'group')}
          loading={loadingCalls}
          searchQuery={searchQuery}
          onStartCall={onStartCall}
          onStartGroupCall={onStartGroupCall}
        />
      )}
    </aside>
  );
}
