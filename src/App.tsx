import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CircleDot,
  Lock,
  MessageSquarePlus,
  Phone,
  Radio,
  Users,
} from 'lucide-react';
import {
  ApiError,
  apiFetch,
  clearMediaBlobCache,
  fetchAuthenticatedMediaUrl,
  getChatUnlockToken,
  setAuthToken,
  setChatUnlockToken,
  setMediaToken,
} from './lib/api';
import { wsClient } from './lib/ws';
import {
  loadStoredDrafts,
  saveStoredDrafts,
  type MessageDraft,
} from './lib/drafts';
import type {
  ActiveNavSection,
  AuthUser,
  CallLogItem,
  CallParticipantInfo,
  ChatMessage,
  ConversationSummary,
  MessageReactionItem,
  PollData,
  PublicUser,
  SharedMediaItem,
  StoryGroup,
  StoryItem,
} from './types';
import { AuthScreen } from './components/AuthScreen';
import { CallOverlay, type ActiveCallSession } from './components/CallOverlay';
import { CameraActionModal } from './components/CameraActionModal';
import { ChatArea } from './components/ChatArea';
import { ChatLockModal } from './components/ChatLockModal';
import { ConogramLogo, PoweredByCeta } from './components/ConogramLogo';
import { InfoPanel } from './components/InfoPanel';
import {
  ForwardModal,
  MediaLightbox,
  NewChannelModal,
  NewChatModal,
  NewGroupModal,
  ViewOnceModal,
} from './components/ModalsAndDrawers';
import { MyAccountModal } from './components/MyAccountModal';
import { NavRail } from './components/NavRail';
import { Sidebar } from './components/Sidebar';
import { StoryComposerModal } from './components/StoriesSection';

function playSubtleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
    window.setTimeout(() => ctx.close().catch(() => {}), 300);
  } catch {
    // ignore audio autoplay restrictions
  }
}

export default function App() {
  const [hydrating, setHydrating] = useState(true);
  const [postAuthLoading, setPostAuthLoading] = useState(false);
  const postAuthTimerRef = useRef<number | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [activeNav, setActiveNav] = useState<ActiveNavSection>('chats');

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<number, ChatMessage[]>>({});
  const [hasMoreMessagesByConv, setHasMoreMessagesByConv] = useState<Record<number, boolean>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [typingMap, setTypingMap] = useState<
    Record<number, { userId: number; fullName: string }[]>
  >({});
  const [draftsMap, setDraftsMap] = useState<Record<number, MessageDraft>>({});

  // Stories state
  const [myStories, setMyStories] = useState<StoryItem[]>([]);
  const [contactUpdates, setContactUpdates] = useState<StoryGroup[]>([]);
  const [loadingStories, setLoadingStories] = useState(false);
  const [storyComposerMode, setStoryComposerMode] = useState<'media' | 'text' | null>(
    null
  );

  // Calls state
  const [calls, setCalls] = useState<CallLogItem[]>([]);
  const [loadingCalls, setLoadingCalls] = useState(false);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [callNotice, setCallNotice] = useState<string | null>(null);

  // Panels & Modals
  const [showInfoPanel, setShowInfoPanel] = useState(false);
  const [showNewFriend, setShowNewFriend] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [showMyAccount, setShowMyAccount] = useState(false);
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [forwardMsgs, setForwardMsgs] = useState<ChatMessage[]>([]);
  const [selectionClearTick, setSelectionClearTick] = useState(0);
  const [lightboxMedia, setLightboxMedia] = useState<{
    url: string;
    thumbUrl?: string | null;
    type: string;
    name: string;
    isHd?: boolean;
  } | null>(null);
  const [viewOnceMsg, setViewOnceMsg] = useState<ChatMessage | null>(null);
  const [isChatsUnlocked, setIsChatsUnlocked] = useState(false);
  const [lockModalConv, setLockModalConv] = useState<ConversationSummary | null>(null);

  const activeConvIdRef = useRef<number | null>(null);
  activeConvIdRef.current = activeConvId;

  const currentUserRef = useRef<AuthUser | null>(null);
  currentUserRef.current = currentUser;

  const conversationsRef = useRef<ConversationSummary[]>([]);
  conversationsRef.current = conversations;

  const isChatsUnlockedRef = useRef(false);
  isChatsUnlockedRef.current = isChatsUnlocked;

  const messagesByConvRef = useRef(messagesByConv);
  messagesByConvRef.current = messagesByConv;

  // Hydrate remembered session on initial mount
  useEffect(() => {
    let active = true;

    async function hydrateSession(attempt = 0) {
      try {
        const res = await apiFetch<{ token: string; mediaToken?: string; user: AuthUser }>(
          '/api/auth/me'
        );
        if (!active) return;
        setAuthToken(res.token);
        setMediaToken(res.mediaToken ?? null);
        setCurrentUser(res.user);
        wsClient.connect(res.token);
      } catch (err) {
        if (
          active &&
          attempt === 0 &&
          !(err instanceof ApiError && err.status === 401)
        ) {
          await new Promise((r) => window.setTimeout(r, 600));
          if (active) {
            return hydrateSession(1);
          }
        }
        // Not signed in
      } finally {
        if (active) setHydrating(false);
      }
    }

    hydrateSession();

    return () => {
      active = false;
      if (postAuthTimerRef.current) {
        window.clearTimeout(postAuthTimerRef.current);
      }
    };
  }, []);

  const fetchConversations = useCallback(async () => {
    try {
      const res = await apiFetch<{ conversations: ConversationSummary[] }>(
        '/api/conversations'
      );
      setConversations(res.conversations);
    } catch {
      // ignore transient error
    }
  }, []);

  const fetchMessages = useCallback(async (convId: number) => {
    setLoadingMessages(true);
    try {
      const res = await apiFetch<{ messages: ChatMessage[]; hasMore?: boolean }>(
        `/api/conversations/${convId}/messages`
      );
      setMessagesByConv((prev) => ({ ...prev, [convId]: res.messages }));
      setHasMoreMessagesByConv((prev) => ({
        ...prev,
        [convId]: Boolean(res.hasMore),
      }));
      await apiFetch(`/api/conversations/${convId}/read`, { method: 'POST' });
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) {
        setChatUnlockToken(null);
        setIsChatsUnlocked(false);
        if (activeConvIdRef.current === convId) {
          setActiveConvId(null);
          setShowInfoPanel(false);
        }
        fetchConversations();
      }
    } finally {
      setLoadingMessages(false);
    }
  }, [fetchConversations]);

  const handleLoadOlderMessages = useCallback(
    async (convId: number) => {
      const currentList = messagesByConvRef.current[convId] || [];
      if (currentList.length === 0 || loadingOlderMessages) return;
      const beforeId = currentList[0].id;
      setLoadingOlderMessages(true);
      try {
        const res = await apiFetch<{ messages: ChatMessage[]; hasMore?: boolean }>(
          `/api/conversations/${convId}/messages?limit=40&beforeId=${beforeId}`
        );
        setMessagesByConv((prev) => {
          const existing = prev[convId] || [];
          const existingIds = new Set(existing.map((m) => m.id));
          const older = res.messages.filter((m) => !existingIds.has(m.id));
          return { ...prev, [convId]: [...older, ...existing] };
        });
        setHasMoreMessagesByConv((prev) => ({
          ...prev,
          [convId]: Boolean(res.hasMore),
        }));
      } catch {
        // ignore transient error
      } finally {
        setLoadingOlderMessages(false);
      }
    },
    [loadingOlderMessages]
  );

  const fetchStories = useCallback(async () => {
    setLoadingStories(true);
    try {
      const res = await apiFetch<{
        myStories: StoryItem[];
        contactUpdates: StoryGroup[];
      }>('/api/stories');
      setMyStories(res.myStories);
      setContactUpdates(res.contactUpdates);
    } catch {
      // ignore
    } finally {
      setLoadingStories(false);
    }
  }, []);

  const fetchCalls = useCallback(async () => {
    setLoadingCalls(true);
    try {
      const res = await apiFetch<{ calls: CallLogItem[] }>('/api/calls');
      setCalls(res.calls);
    } catch {
      // ignore
    } finally {
      setLoadingCalls(false);
    }
  }, []);

  useEffect(() => {
    if (!currentUser?.id) {
      setDraftsMap({});
      return;
    }
    setDraftsMap(loadStoredDrafts(currentUser.id));
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser) return;
    fetchConversations();
    fetchStories();
    fetchCalls();
  }, [currentUser?.id, fetchConversations, fetchStories, fetchCalls]);

  useEffect(() => {
    if (!currentUser || !activeConvId) return;
    fetchMessages(activeConvId);
  }, [currentUser?.id, activeConvId, fetchMessages]);

  // Real-time WebSocket event subscriptions
  useEffect(() => {
    if (!currentUser) return;

    const unsubs = [
      wsClient.on('ws:reconnected', () => {
        const unlockToken = getChatUnlockToken();
        if (unlockToken) {
          wsClient.send('chats:unlock_sync', { unlockToken });
        }
        fetchConversations();
        fetchStories();
        fetchCalls();
        if (activeConvIdRef.current) {
          fetchMessages(activeConvIdRef.current);
        }
      }),

      wsClient.on('message:new', (raw) => {
        const payload = raw as {
          message: ChatMessage;
          conversation?: ConversationSummary;
        };
        const msg = payload.message;
        if (!msg) return;
        if (payload.conversation?.isLocked && !isChatsUnlockedRef.current) return;
        if (
          !payload.conversation &&
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === msg.conversationId)
        ) {
          return;
        }

        setMessagesByConv((prev) => {
          const existing = prev[msg.conversationId] || [];
          if (existing.some((m) => m.id === msg.id)) return prev;
          return { ...prev, [msg.conversationId]: [...existing, msg] };
        });

        const isViewingThisChat = activeConvIdRef.current === msg.conversationId;
        const me = currentUserRef.current;

        if (isViewingThisChat && msg.senderId !== me?.id) {
          apiFetch(`/api/conversations/${msg.conversationId}/read`, {
            method: 'POST',
          }).catch(() => {});
        }

        if (payload.conversation) {
          setConversations((prev) => {
            const updatedConv = isViewingThisChat
              ? { ...payload.conversation!, unreadCount: 0 }
              : payload.conversation!;
            const others = prev.filter((c) => c.id !== updatedConv.id);
            return [updatedConv, ...others].sort(
              (a, b) =>
                new Date(b.lastMessageAt).getTime() -
                new Date(a.lastMessageAt).getTime()
            );
          });
        } else {
          fetchConversations();
        }

        const targetConv = conversationsRef.current.find(
          (c) => c.id === msg.conversationId
        );
        if (
          me &&
          msg.senderId !== me.id &&
          msg.type !== 'system' &&
          me.notificationsEnabled &&
          me.soundEnabled &&
          !targetConv?.isMuted
        ) {
          playSubtleChime();
        }
      }),

      wsClient.on('channel:post_preview', (raw) => {
        const payload = raw as {
          message: ChatMessage;
          conversation?: ConversationSummary;
        };
        const msg = payload.message;
        if (!msg) return;

        setMessagesByConv((prev) => {
          const existing = prev[msg.conversationId];
          if (!existing) return prev;
          if (existing.some((m) => m.id === msg.id)) return prev;
          return { ...prev, [msg.conversationId]: [...existing, msg] };
        });

        setConversations((prev) => {
          const existingConv = prev.find((c) => c.id === msg.conversationId);
          const updatedConv: ConversationSummary | null = payload.conversation
            ? {
                ...payload.conversation,
                unreadCount: payload.conversation.channel?.isFollowed
                  ? payload.conversation.unreadCount
                  : 0,
              }
            : existingConv
            ? {
                ...existingConv,
                lastMessage: msg,
                lastMessageAt: msg.createdAt,
                unreadCount: existingConv.channel?.isFollowed
                  ? existingConv.unreadCount
                  : 0,
              }
            : null;
          if (!updatedConv) return prev;
          const others = prev.filter((c) => c.id !== updatedConv.id);
          return [updatedConv, ...others].sort(
            (a, b) =>
              new Date(b.lastMessageAt).getTime() -
              new Date(a.lastMessageAt).getTime()
          );
        });
      }),

      wsClient.on('channel:created', (raw) => {
        const payload = raw as { conversation?: ConversationSummary };
        if (!payload.conversation) return;
        setConversations((prev) => {
          if (prev.some((c) => c.id === payload.conversation!.id)) return prev;
          return [payload.conversation!, ...prev].sort(
            (a, b) =>
              new Date(b.lastMessageAt).getTime() -
              new Date(a.lastMessageAt).getTime()
          );
        });
      }),

      wsClient.on('channel:updated', (raw) => {
        const payload = raw as {
          conversationId: number;
          channel?: ConversationSummary['channel'];
          conversation?: ConversationSummary;
        };
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== payload.conversationId) return c;
            if (payload.conversation) return payload.conversation;
            if (payload.channel) {
              return {
                ...c,
                title: payload.channel.name,
                avatarUrl: payload.channel.avatarUrl,
                channel: { ...c.channel, ...payload.channel },
              };
            }
            return c;
          })
        );
      }),

      wsClient.on('channel:deleted', (raw) => {
        const payload = raw as { conversationId: number };
        setConversations((prev) =>
          prev.filter((c) => c.id !== payload.conversationId)
        );
        if (activeConvIdRef.current === payload.conversationId) {
          setActiveConvId(null);
          setShowInfoPanel(false);
        }
      }),

      wsClient.on('channel:follower_count', (raw) => {
        const payload = raw as { conversationId: number; followerCount: number };
        setConversations((prev) =>
          prev.map((c) =>
            c.id === payload.conversationId && c.channel
              ? {
                  ...c,
                  channel: { ...c.channel, followerCount: payload.followerCount },
                }
              : c
          )
        );
      }),

      wsClient.on('message:receipt', (raw) => {
        const payload = raw as {
          conversationId: number;
          messageId?: number;
          messageIds?: number[];
          deliveredAt?: string;
          readAt?: string;
        };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === payload.conversationId)
        ) {
          return;
        }
        const ids = new Set<number>(
          payload.messageIds || (payload.messageId ? [payload.messageId] : [])
        );
        if (ids.size === 0) return;

        setMessagesByConv((prev) => {
          const list = prev[payload.conversationId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.conversationId]: list.map((m) => {
              if (!ids.has(m.id)) return m;
              if (payload.readAt) return { ...m, deliveryStatus: 'read' };
              if (payload.deliveredAt && m.deliveryStatus === 'sent') {
                return { ...m, deliveryStatus: 'delivered' };
              }
              return m;
            }),
          };
        });

        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== payload.conversationId || !c.lastMessage) return c;
            if (!ids.has(c.lastMessage.id)) return c;
            return {
              ...c,
              lastMessage: {
                ...c.lastMessage,
                deliveryStatus: payload.readAt
                  ? 'read'
                  : c.lastMessage.deliveryStatus === 'sent'
                  ? 'delivered'
                  : c.lastMessage.deliveryStatus,
              },
            };
          })
        );
      }),

      wsClient.on('message:deleted', (raw) => {
        const payload = raw as {
          conversationId: number;
          messageId: number;
          scope: string;
        };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === payload.conversationId)
        ) {
          return;
        }
        setMessagesByConv((prev) => {
          const list = prev[payload.conversationId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.conversationId]: list.map((m) =>
              m.id === payload.messageId
                ? {
                    ...m,
                    deletedForEveryone: true,
                    content: null,
                    media: null,
                    reactions: [],
                    poll: null,
                  }
                : m
            ),
          };
        });
        fetchConversations();
      }),

      wsClient.on('message:reactions', (raw) => {
        const payload = raw as {
          conversationId: number;
          messageId: number;
          reactions: MessageReactionItem[];
        };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === payload.conversationId)
        ) {
          return;
        }
        setMessagesByConv((prev) => {
          const list = prev[payload.conversationId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.conversationId]: list.map((m) =>
              m.id === payload.messageId
                ? { ...m, reactions: payload.reactions || [] }
                : m
            ),
          };
        });
      }),

      wsClient.on('message:poll_updated', (raw) => {
        const payload = raw as {
          conversationId: number;
          messageId: number;
          poll: PollData;
        };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === payload.conversationId)
        ) {
          return;
        }
        setMessagesByConv((prev) => {
          const list = prev[payload.conversationId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.conversationId]: list.map((m) =>
              m.id === payload.messageId ? { ...m, poll: payload.poll } : m
            ),
          };
        });
      }),

      wsClient.on('conversation:cleared', (raw) => {
        const payload = raw as { conversationId: number };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === payload.conversationId)
        ) {
          return;
        }
        setMessagesByConv((prev) => ({
          ...prev,
          [payload.conversationId]: [],
        }));
        setConversations((prev) =>
          prev.map((c) =>
            c.id === payload.conversationId
              ? { ...c, lastMessage: null, unreadCount: 0 }
              : c
          )
        );
      }),

      wsClient.on('message:edited', (raw) => {
        const payload = raw as {
          conversationId: number;
          messageId: number;
          content: string;
          editedAt: string;
        };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === payload.conversationId)
        ) {
          return;
        }
        setMessagesByConv((prev) => {
          const list = prev[payload.conversationId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.conversationId]: list.map((m) =>
              m.id === payload.messageId
                ? { ...m, content: payload.content, editedAt: payload.editedAt }
                : m
            ),
          };
        });
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== payload.conversationId || !c.lastMessage) return c;
            if (c.lastMessage.id !== payload.messageId) return c;
            return {
              ...c,
              lastMessage: {
                ...c.lastMessage,
                content: payload.content,
              },
            };
          })
        );
      }),

      wsClient.on('message:voice_heard', (raw) => {
        const payload = raw as {
          conversationId: number;
          messageId: number;
        };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === payload.conversationId)
        ) {
          return;
        }
        setMessagesByConv((prev) => {
          const list = prev[payload.conversationId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.conversationId]: list.map((m) =>
              m.id === payload.messageId
                ? { ...m, voiceHeard: true, deliveryStatus: 'read' }
                : m
            ),
          };
        });
      }),

      wsClient.on('view_once:opened', (raw) => {
        const payload = raw as {
          conversationId: number;
          messageId: number;
          openedByUserId: number;
        };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === payload.conversationId)
        ) {
          return;
        }
        setMessagesByConv((prev) => {
          const list = prev[payload.conversationId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.conversationId]: list.map((m) =>
              m.id === payload.messageId
                ? {
                    ...m,
                    viewOnceOpenedByAny: true,
                    viewOnceOpenedByMe:
                      m.viewOnceOpenedByMe ||
                      payload.openedByUserId === currentUserRef.current?.id,
                  }
                : m
            ),
          };
        });
      }),

      wsClient.on('typing:start', (raw) => {
        const p = raw as { conversationId: number; userId: number; fullName: string };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === p.conversationId)
        ) {
          return;
        }
        setTypingMap((prev) => {
          const list = prev[p.conversationId] || [];
          if (list.some((u) => u.userId === p.userId)) return prev;
          return {
            ...prev,
            [p.conversationId]: [...list, { userId: p.userId, fullName: p.fullName }],
          };
        });
      }),

      wsClient.on('typing:stop', (raw) => {
        const p = raw as { conversationId: number; userId: number };
        if (
          !isChatsUnlockedRef.current &&
          !conversationsRef.current.some((c) => c.id === p.conversationId)
        ) {
          return;
        }
        setTypingMap((prev) => {
          const list = prev[p.conversationId] || [];
          return {
            ...prev,
            [p.conversationId]: list.filter((u) => u.userId !== p.userId),
          };
        });
      }),

      wsClient.on('presence:update', (raw) => {
        const p = raw as { userId: number; isOnline: boolean; lastSeen: string };
        setConversations((prev) =>
          prev.map((c) => {
            if (c.type === 'private' && c.peerUser?.id === p.userId) {
              return {
                ...c,
                peerUser: {
                  ...c.peerUser,
                  isOnline: p.isOnline,
                  lastSeen: p.lastSeen,
                },
              };
            }
            return c;
          })
        );
      }),

      wsClient.on('conversation:new', (raw) => {
        const p = raw as { conversation?: ConversationSummary };
        if (p.conversation?.isLocked && !isChatsUnlockedRef.current) {
          return;
        }
        if (p.conversation) {
          setConversations((prev) => {
            if (prev.some((c) => c.id === p.conversation!.id)) return prev;
            return [p.conversation!, ...prev];
          });
        } else {
          fetchConversations();
        }
      }),

      wsClient.on('conversation:removed', (raw) => {
        const p = raw as { conversationId: number };
        setConversations((prev) => prev.filter((c) => c.id !== p.conversationId));
        if (activeConvIdRef.current === p.conversationId) {
          setActiveConvId(null);
          setShowInfoPanel(false);
        }
      }),

      wsClient.on('group:updated', () => {
        fetchConversations();
      }),

      wsClient.on('block:update', () => {
        fetchConversations();
        fetchStories();
      }),

      wsClient.on('alias:updated', () => {
        fetchConversations();
        fetchStories();
        fetchCalls();
        if (activeConvIdRef.current) {
          fetchMessages(activeConvIdRef.current);
        }
      }),

      wsClient.on('user:profile_updated', (raw) => {
        const p = raw as {
          userId: number;
          avatarUrl: string | null;
          fullName?: string;
          about?: string;
          isVerified?: boolean;
          isSelf?: boolean;
        };
        if (p.isSelf && currentUserRef.current?.id === p.userId) {
          setCurrentUser((prev) =>
            prev
              ? {
                  ...prev,
                  avatarUrl: p.avatarUrl,
                  fullName: p.fullName ?? prev.fullName,
                  about: p.about ?? prev.about,
                  isVerified: p.isVerified ?? prev.isVerified,
                }
              : prev
          );
        }
        setConversations((prev) =>
          prev.map((c) => {
            let next = c;
            if (c.type === 'private' && c.peerUser?.id === p.userId) {
              next = {
                ...next,
                title: p.fullName ?? next.title,
                avatarUrl: p.avatarUrl,
                peerUser: {
                  ...c.peerUser,
                  fullName: p.fullName ?? c.peerUser.fullName,
                  avatarUrl: p.avatarUrl,
                  about: p.about ?? c.peerUser.about,
                  isVerified: p.isVerified ?? c.peerUser.isVerified,
                },
              };
            }
            if (next.lastMessage?.senderId === p.userId) {
              next = {
                ...next,
                lastMessage: {
                  ...next.lastMessage,
                  senderName: p.fullName ?? next.lastMessage.senderName,
                  senderAvatarUrl: p.avatarUrl,
                  senderIsVerified: p.isVerified ?? next.lastMessage.senderIsVerified,
                },
              };
            }
            return next;
          })
        );
        setMessagesByConv((prev) => {
          const nextState: typeof prev = {};
          let changedAny = false;
          for (const [convKey, list] of Object.entries(prev)) {
            let changedList = false;
            const updatedList = list.map((m) => {
              let msgChanged = false;
              let nextMsg = m;
              if (m.senderId === p.userId) {
                msgChanged = true;
                nextMsg = {
                  ...nextMsg,
                  senderName: p.fullName ?? nextMsg.senderName,
                  senderAvatarUrl: p.avatarUrl,
                  senderIsVerified: p.isVerified ?? nextMsg.senderIsVerified,
                };
              }
              if (m.reactions?.some((r) => r.userId === p.userId)) {
                msgChanged = true;
                nextMsg = {
                  ...nextMsg,
                  reactions: (nextMsg.reactions || []).map((r) =>
                    r.userId === p.userId
                      ? {
                          ...r,
                          userName: p.fullName ?? r.userName,
                          avatarUrl: p.avatarUrl,
                          isVerified: p.isVerified ?? r.isVerified,
                        }
                      : r
                  ),
                };
              }
              if (
                m.poll?.options.some((o) =>
                  o.voters.some((v) => v.userId === p.userId)
                )
              ) {
                msgChanged = true;
                nextMsg = {
                  ...nextMsg,
                  poll: {
                    ...m.poll,
                    options: m.poll.options.map((o) => ({
                      ...o,
                      voters: o.voters.map((v) =>
                        v.userId === p.userId
                          ? {
                              ...v,
                              userName: p.fullName ?? v.userName,
                              avatarUrl: p.avatarUrl,
                              isVerified: p.isVerified ?? v.isVerified,
                            }
                          : v
                      ),
                    })),
                  },
                };
              }
              if (msgChanged) changedList = true;
              return nextMsg;
            });
            if (changedList) {
              changedAny = true;
              nextState[Number(convKey)] = updatedList;
            } else {
              nextState[Number(convKey)] = list;
            }
          }
          return changedAny ? nextState : prev;
        });
        fetchStories();
        fetchCalls();
      }),

      wsClient.on('story:new', () => {
        fetchStories();
      }),

      wsClient.on('story:deleted', () => {
        fetchStories();
      }),

      wsClient.on('story:viewed', (raw) => {
        const p = raw as { storyId: number; viewCount: number };
        setMyStories((prev) =>
          prev.map((s) =>
            s.id === p.storyId ? { ...s, viewCount: p.viewCount } : s
          )
        );
      }),

      wsClient.on('story:reacted', () => {
        fetchStories();
      }),

      wsClient.on('call:incoming', (raw) => {
        const p = raw as {
          callId: number;
          callType: 'voice' | 'video';
          isGroup?: boolean;
          conversationId?: number;
          groupName?: string;
          groupAvatarUrl?: string | null;
          caller: PublicUser;
          participants?: CallParticipantInfo[];
        };
        setActiveCall({
          callId: p.callId,
          direction: 'incoming',
          callType: p.callType,
          peer: p.caller,
          status: 'ringing',
          isGroup: Boolean(p.isGroup),
          conversationId: p.conversationId ?? null,
          groupName: p.groupName ?? null,
          groupAvatarUrl: p.groupAvatarUrl ?? null,
          participants: p.participants,
        });
        fetchCalls();
      }),

      wsClient.on('call:status', (raw) => {
        const p = raw as {
          callId?: number;
          status?: CallLogItem['status'];
          seenByCallee?: boolean;
        };
        if (p.callId && p.seenByCallee) {
          setCalls((prev) =>
            prev.map((c) =>
              c.id === p.callId
                ? { ...c, seenByCallee: true, status: p.status || c.status }
                : c
            )
          );
        }
        fetchCalls();
      }),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    currentUser?.id,
    fetchConversations,
    fetchMessages,
    fetchStories,
    fetchCalls,
  ]);

  // Mark incoming calls as seen when user opens the Calls tab
  useEffect(() => {
    if (!currentUser || activeNav !== 'calls') return;
    const hasUnseen = calls.some(
      (c) => c.direction === 'incoming' && !c.seenByCallee
    );
    if (!hasUnseen) return;

    setCalls((prev) =>
      prev.map((c) =>
        c.direction === 'incoming' ? { ...c, seenByCallee: true } : c
      )
    );
    apiFetch('/api/calls/mark-seen', { method: 'POST' }).catch(() => {});
  }, [currentUser?.id, activeNav, calls]);

  const handleAuthenticated = (
    user: AuthUser,
    token: string,
    mediaToken?: string
  ) => {
    if (postAuthTimerRef.current) {
      window.clearTimeout(postAuthTimerRef.current);
    }
    setPostAuthLoading(true);
    setAuthToken(token);
    if (mediaToken) {
      setMediaToken(mediaToken);
    }
    setCurrentUser(user);
    wsClient.connect(token);
    postAuthTimerRef.current = window.setTimeout(() => {
      setPostAuthLoading(false);
      postAuthTimerRef.current = null;
    }, 1100);
  };

  const handleLogout = async () => {
    if (postAuthTimerRef.current) {
      window.clearTimeout(postAuthTimerRef.current);
      postAuthTimerRef.current = null;
    }
    setPostAuthLoading(false);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    wsClient.disconnect();
    setChatUnlockToken(null);
    setMediaToken(null);
    setAuthToken(null);
    clearMediaBlobCache();
    setIsChatsUnlocked(false);
    setLockModalConv(null);
    setCurrentUser(null);
    setConversations([]);
    setMessagesByConv({});
    setHasMoreMessagesByConv({});
    setMyStories([]);
    setContactUpdates([]);
    setCalls([]);
    setActiveCall(null);
    setActiveConvId(null);
    setDraftsMap({});
    setShowMyAccount(false);
    setShowInfoPanel(false);
  };

  const handleDraftChange = useCallback(
    (conversationId: number, draft: MessageDraft | null) => {
      const uid = currentUserRef.current?.id;
      setDraftsMap((prev) => {
        const next = { ...prev };
        if (!draft || !draft.text) {
          if (!(conversationId in next)) return prev;
          delete next[conversationId];
        } else {
          next[conversationId] = draft;
        }
        if (uid) {
          const lockedIds = new Set(
            conversationsRef.current.filter((c) => c.isLocked).map((c) => c.id)
          );
          saveStoredDrafts(uid, next, lockedIds);
        }
        return next;
      });
    },
    []
  );

  const handleRelockChats = useCallback(() => {
    const lockedIds = new Set(
      conversationsRef.current.filter((c) => c.isLocked).map((c) => c.id)
    );
    setChatUnlockToken(null);
    setIsChatsUnlocked(false);
    wsClient.send('chats:lock_sync', {});
    apiFetch<{ ok: boolean; mediaToken?: string }>('/api/chats/lock-session', {
      method: 'POST',
    })
      .then((res) => {
        if (res?.mediaToken) setMediaToken(res.mediaToken);
      })
      .catch(() => {});
    clearMediaBlobCache();
    setConversations((prev) => prev.filter((c) => !c.isLocked));
    if (lockedIds.size > 0) {
      setDraftsMap((prev) => {
        const next = { ...prev };
        for (const id of lockedIds) {
          delete next[id];
        }
        return next;
      });
      setMessagesByConv((prev) => {
        const next = { ...prev };
        for (const id of lockedIds) {
          delete next[id];
        }
        return next;
      });
      setTypingMap((prev) => {
        const next = { ...prev };
        for (const id of lockedIds) {
          delete next[id];
        }
        return next;
      });
      if (activeConvIdRef.current && lockedIds.has(activeConvIdRef.current)) {
        setActiveConvId(null);
        setShowInfoPanel(false);
      }
    }
  }, []);

  const handleUnlockWithPassword = useCallback(async (password: string) => {
    try {
      const res = await apiFetch<{
        ok: boolean;
        unlocked: boolean;
        unlockToken: string;
        mediaToken?: string;
        conversations: ConversationSummary[];
      }>('/api/chats/unlock', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      setChatUnlockToken(res.unlockToken);
      if (res.mediaToken) {
        setMediaToken(res.mediaToken);
      }
      setIsChatsUnlocked(true);
      wsClient.send('chats:unlock_sync', { unlockToken: res.unlockToken });
      setConversations((prev) => {
        const unlockedIds = new Set(res.conversations.map((c) => c.id));
        const others = prev.filter((c) => !unlockedIds.has(c.id));
        return [...res.conversations, ...others].sort(
          (a, b) =>
            new Date(b.lastMessageAt).getTime() -
            new Date(a.lastMessageAt).getTime()
        );
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleRemoveChatLock = useCallback(async (conv: ConversationSummary) => {
    try {
      const res = await apiFetch<{
        ok: boolean;
        conversationId: number;
        isLocked: boolean;
        conversation: ConversationSummary | null;
      }>(`/api/chats/${conv.id}/lock`, { method: 'DELETE' });

      const remainingLocked = conversationsRef.current.some(
        (c) => c.id !== conv.id && c.isLocked
      );

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== conv.id) return c;
          return res.conversation ?? { ...c, isLocked: false };
        })
      );

      if (!remainingLocked) {
        setChatUnlockToken(null);
        setIsChatsUnlocked(false);
        wsClient.send('chats:lock_sync', {});
        apiFetch<{ ok: boolean; mediaToken?: string }>('/api/chats/lock-session', {
          method: 'POST',
        })
          .then((r) => {
            if (r?.mediaToken) setMediaToken(r.mediaToken);
          })
          .catch(() => {});
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) {
        setCallNotice('Unlock this chat first before removing its lock.');
        window.setTimeout(() => setCallNotice(null), 4000);
      }
    }
  }, []);

  const handleChatLocked = useCallback(
    (conversationId: number, hasChatLockPassword: boolean) => {
      setCurrentUser((prev) =>
        prev ? { ...prev, hasChatLockPassword } : prev
      );
      setLockModalConv(null);

      const hiddenIds = new Set(
        conversationsRef.current
          .filter((c) => c.isLocked || c.id === conversationId)
          .map((c) => c.id)
      );
      hiddenIds.add(conversationId);

      setChatUnlockToken(null);
      setIsChatsUnlocked(false);
      wsClient.send('chats:lock_sync', {});
      apiFetch<{ ok: boolean; mediaToken?: string }>('/api/chats/lock-session', {
        method: 'POST',
      })
        .then((r) => {
          if (r?.mediaToken) setMediaToken(r.mediaToken);
        })
        .catch(() => {});
      clearMediaBlobCache();

      setConversations((prev) => prev.filter((c) => !hiddenIds.has(c.id)));
      setDraftsMap((prev) => {
        const next = { ...prev };
        for (const id of hiddenIds) {
          delete next[id];
        }
        const uid = currentUserRef.current?.id;
        if (uid) {
          saveStoredDrafts(uid, next, hiddenIds);
        }
        return next;
      });
      setMessagesByConv((prev) => {
        const next = { ...prev };
        for (const id of hiddenIds) {
          delete next[id];
        }
        return next;
      });
      setTypingMap((prev) => {
        const next = { ...prev };
        for (const id of hiddenIds) {
          delete next[id];
        }
        return next;
      });
      if (activeConvIdRef.current && hiddenIds.has(activeConvIdRef.current)) {
        setActiveConvId(null);
        setShowInfoPanel(false);
      }
    },
    []
  );

  const handleStartPrivateChat = async (targetUserId: number) => {
    try {
      const res = await apiFetch<{ conversation: ConversationSummary }>(
        '/api/conversations/private',
        {
          method: 'POST',
          body: JSON.stringify({ targetUserId }),
        }
      );
      setConversations((prev) => {
        const others = prev.filter((c) => c.id !== res.conversation.id);
        return [res.conversation, ...others];
      });
      setActiveNav('chats');
      setActiveConvId(res.conversation.id);
      setShowNewFriend(false);
      setShowInfoPanel(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) {
        setShowNewFriend(false);
        setCallNotice(
          'This chat is locked. Type your chat lock password in search to unlock it.'
        );
        window.setTimeout(() => setCallNotice(null), 4000);
      }
    }
  };

  const handleStartCall = async (
    peer: PublicUser,
    callType: 'voice' | 'video',
    conversationId?: number
  ) => {
    setCallNotice(null);
    try {
      const res = await apiFetch<{ call: CallLogItem; peerOnline: boolean }>(
        '/api/calls',
        {
          method: 'POST',
          body: JSON.stringify({
            targetUserId: peer.id,
            callType,
            conversationId: conversationId ?? null,
          }),
        }
      );
      setActiveCall({
        callId: res.call.id,
        direction: 'outgoing',
        callType,
        peer: res.call.peer,
        status: 'ringing',
      });
      fetchCalls();
      if (!res.peerOnline) {
        setCallNotice(`${res.call.peer.fullName} appears offline right now.`);
        window.setTimeout(() => setCallNotice(null), 4000);
      }
    } catch (err) {
      setCallNotice(err instanceof Error ? err.message : 'Unable to start call.');
      window.setTimeout(() => setCallNotice(null), 4000);
    }
  };

  const handleStartGroupCall = async (
    conversation: ConversationSummary,
    callType: 'voice' | 'video'
  ) => {
    setCallNotice(null);
    try {
      const res = await apiFetch<{
        call: CallLogItem;
        peerOnline: boolean;
        onlineCount?: number;
      }>('/api/calls', {
        method: 'POST',
        body: JSON.stringify({
          isGroup: true,
          conversationId: conversation.id,
          callType,
        }),
      });
      setActiveCall({
        callId: res.call.id,
        direction: 'outgoing',
        callType,
        peer: res.call.peer,
        status: 'connected',
        isGroup: true,
        conversationId: conversation.id,
        groupName: res.call.groupName || conversation.title,
        groupAvatarUrl: res.call.groupAvatarUrl ?? conversation.avatarUrl,
        participants: res.call.participants || [],
      });
      fetchCalls();
      if (!res.peerOnline) {
        setCallNotice(`No members of ${conversation.title} appear online right now.`);
        window.setTimeout(() => setCallNotice(null), 4000);
      }
    } catch (err) {
      setCallNotice(err instanceof Error ? err.message : 'Unable to start group call.');
      window.setTimeout(() => setCallNotice(null), 4000);
    }
  };

  const handleMessageSent = (
    msg: ChatMessage,
    updatedConv: ConversationSummary
  ) => {
    setMessagesByConv((prev) => {
      const list = prev[msg.conversationId] || [];
      if (list.some((m) => m.id === msg.id)) return prev;
      return { ...prev, [msg.conversationId]: [...list, msg] };
    });
    setConversations((prev) => {
      const others = prev.filter((c) => c.id !== updatedConv.id);
      return [updatedConv, ...others];
    });
  };

  const handleDeleteMessage = async (
    messageId: number,
    scope: 'me' | 'everyone'
  ) => {
    try {
      await apiFetch(`/api/messages/${messageId}?scope=${scope}`, {
        method: 'DELETE',
      });
      if (scope === 'me' && activeConvId) {
        setMessagesByConv((prev) => ({
          ...prev,
          [activeConvId]: (prev[activeConvId] || []).filter(
            (m) => m.id !== messageId
          ),
        }));
      }
      fetchConversations();
    } catch {
      // ignore
    }
  };

  const handleDeleteMessages = async (
    messageIds: number[],
    scope: 'me' | 'everyone'
  ) => {
    const uniqueIds = Array.from(new Set(messageIds)).filter((id) => id > 0);
    if (uniqueIds.length === 0) return;

    const succeededIds: number[] = [];
    for (const id of uniqueIds) {
      try {
        await apiFetch(`/api/messages/${id}?scope=${scope}`, {
          method: 'DELETE',
        });
        succeededIds.push(id);
      } catch {
        // continue deleting remaining selected messages
      }
    }

    if (succeededIds.length > 0 && activeConvId) {
      const deletedSet = new Set(succeededIds);
      setMessagesByConv((prev) => {
        const list = prev[activeConvId];
        if (!list) return prev;
        if (scope === 'me') {
          return {
            ...prev,
            [activeConvId]: list.filter((m) => !deletedSet.has(m.id)),
          };
        }
        return {
          ...prev,
          [activeConvId]: list.map((m) =>
            deletedSet.has(m.id)
              ? {
                  ...m,
                  deletedForEveryone: true,
                  content: null,
                  media: null,
                  poll: null,
                  reactions: [],
                }
              : m
          ),
        };
      });
      fetchConversations();
    }
  };

  const handleClearChat = async (conversationId: number) => {
    const res = await apiFetch<{
      ok: boolean;
      conversation: ConversationSummary | null;
    }>(`/api/conversations/${conversationId}/clear`, {
      method: 'POST',
    });
    setMessagesByConv((prev) => ({
      ...prev,
      [conversationId]: [],
    }));
    if (res.conversation) {
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? res.conversation! : c))
      );
    } else {
      fetchConversations();
    }
  };

  const handleFollowChannel = async (conversationId: number) => {
    try {
      const res = await apiFetch<{
        ok: boolean;
        conversation: ConversationSummary | null;
      }>(`/api/channels/${conversationId}/follow`, {
        method: 'POST',
      });
      if (res.conversation) {
        setConversations((prev) =>
          prev.map((c) => (c.id === conversationId ? res.conversation! : c))
        );
      } else {
        fetchConversations();
      }
    } catch {
      // ignore
    }
  };

  const handleUnfollowChannel = async (conversationId: number) => {
    try {
      const res = await apiFetch<{
        ok: boolean;
        conversation: ConversationSummary | null;
      }>(`/api/channels/${conversationId}/follow`, {
        method: 'DELETE',
      });
      if (res.conversation) {
        setConversations((prev) =>
          prev.map((c) => (c.id === conversationId ? res.conversation! : c))
        );
      } else {
        fetchConversations();
      }
    } catch {
      // ignore
    }
  };

  const handleAdminRefresh = () => {
    fetchConversations();
    fetchStories();
    fetchCalls();
    if (activeConvIdRef.current) {
      fetchMessages(activeConvIdRef.current);
    }
  };

  const handleOpenSharedMedia = async (item: SharedMediaItem) => {
    if (item.type === 'document') {
      try {
        const blobUrl = await fetchAuthenticatedMediaUrl(`${item.url}?download=1`);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = item.originalName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch {
        // ignore
      }
      return;
    }
    setLightboxMedia({
      url: item.url,
      thumbUrl: item.thumbUrl,
      type: item.type,
      name: item.originalName,
    });
  };

  if (hydrating || postAuthLoading) {
    return (
      <div className="h-dvh w-screen bg-[#111B21] flex flex-col items-center justify-between p-6">
        <div aria-hidden="true" />
        <div className="flex flex-col items-center gap-5">
          <ConogramLogo size={56} />
          <div className="text-center">
            <h1 className="font-display text-xl font-bold text-[#E9EDEF] tracking-tight">
              Conogram
            </h1>
            <p className="text-xs text-[#8696A0] mt-1">
              {postAuthLoading ? 'Loading your chats...' : 'Connecting securely...'}
            </p>
          </div>
          <div className="w-48 h-1 rounded-full bg-[#202C33] overflow-hidden">
            <div className="h-full w-1/2 bg-[#00A884] rounded-full animate-pulse" />
          </div>
        </div>
        <PoweredByCeta className="pb-2" />
      </div>
    );
  }

  if (!currentUser) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const activeConversation =
    conversations.find((c) => c.id === activeConvId) || null;
  const activeMessages = activeConvId ? messagesByConv[activeConvId] || [] : [];

  const unreadChatsCount = conversations
    .filter((c) => c.type === 'private')
    .reduce((sum, c) => sum + (c.unreadCount > 0 ? 1 : 0), 0);
  const unreadGroupsCount = conversations
    .filter((c) => c.type === 'group')
    .reduce((sum, c) => sum + (c.unreadCount > 0 ? 1 : 0), 0);
  const unreadChannelsCount = conversations
    .filter((c) => c.type === 'channel' && c.channel?.isFollowed)
    .reduce((sum, c) => sum + (c.unreadCount > 0 ? 1 : 0), 0);
  const unviewedStoriesCount = contactUpdates.filter((g) => g.hasUnviewed).length;
  const missedCallsCount = calls.filter(
    (c) =>
      c.direction === 'incoming' &&
      !c.seenByCallee &&
      (c.status === 'missed' || c.status === 'ringing')
  ).length;
  const postableConversations = conversations.filter(
    (c) => c.type !== 'channel' || Boolean(currentUser.isAdmin)
  );

  return (
    <div className="h-dvh w-screen overflow-hidden bg-[#111B21] text-[#E9EDEF] flex flex-col md:flex-row">
      {/* Desktop/Tablet Left Navigation Rail */}
      <NavRail
        variant="desktop"
        activeNav={activeNav}
        onSelectNav={(nav) => {
          setActiveNav(nav);
          setShowInfoPanel(false);
        }}
        unreadChatsCount={unreadChatsCount}
        unreadGroupsCount={unreadGroupsCount}
        unreadChannelsCount={unreadChannelsCount}
        unviewedStoriesCount={unviewedStoriesCount}
        missedCallsCount={missedCallsCount}
      />

      {/* Left List Column (Chats / Groups / Story / Channels / Calls) */}
      <div
        className={`${
          activeConversation ? 'hidden md:flex' : 'flex'
        } flex-1 md:flex-none w-full md:w-[350px] lg:w-[390px] shrink-0 min-h-0`}
      >
        <Sidebar
          activeNav={activeNav}
          currentUser={currentUser}
          conversations={conversations}
          activeConversationId={activeConvId}
          typingMap={typingMap}
          draftsMap={draftsMap}
          myStories={myStories}
          contactUpdates={contactUpdates}
          loadingStories={loadingStories}
          calls={calls}
          loadingCalls={loadingCalls}
          onSelectConversation={(convId) => {
            setActiveConvId(convId);
            setShowInfoPanel(false);
          }}
          onStartPrivateChat={handleStartPrivateChat}
          onOpenNewFriend={() => setShowNewFriend(true)}
          onOpenNewGroup={() => setShowNewGroup(true)}
          onOpenNewChannel={() => setShowNewChannel(true)}
          onFollowChannel={handleFollowChannel}
          onUnfollowChannel={handleUnfollowChannel}
          onOpenMyAccount={() => setShowMyAccount(true)}
          onOpenCamera={() => setShowCameraModal(true)}
          onOpenStoryComposer={(mode) => setStoryComposerMode(mode)}
          onRefreshStories={fetchStories}
          onStoryViewedLocal={(storyId) => {
            setContactUpdates((prev) =>
              prev.map((group) => {
                const updatedStories = group.stories.map((s) =>
                  s.id === storyId ? { ...s, viewedByMe: true } : s
                );
                return {
                  ...group,
                  stories: updatedStories,
                  hasUnviewed: updatedStories.some((s) => !s.viewedByMe),
                };
              })
            );
          }}
          onStoryDeletedLocal={(storyId) => {
            setMyStories((prev) => prev.filter((s) => s.id !== storyId));
          }}
          onStoryReactedLocal={(storyId, emoji) => {
            setContactUpdates((prev) =>
              prev.map((group) => ({
                ...group,
                stories: group.stories.map((s) =>
                  s.id === storyId ? { ...s, myReaction: emoji } : s
                ),
              }))
            );
          }}
          onStatusMessageSent={handleMessageSent}
          onOpenChatFromStory={(convId) => {
            setActiveNav('chats');
            setActiveConvId(convId);
            setShowInfoPanel(false);
          }}
          onStartCall={(peer, callType) => handleStartCall(peer, callType)}
          onStartGroupCall={(conv, callType) => handleStartGroupCall(conv, callType)}
          isChatsUnlocked={isChatsUnlocked}
          onUnlockWithPassword={handleUnlockWithPassword}
          onRelockChats={handleRelockChats}
          onRemoveChatLock={handleRemoveChatLock}
          onLogout={handleLogout}
        />
      </div>

      {/* Mobile Bottom Navigation Bar (hidden inside open chat on mobile) */}
      {!activeConversation && (
        <NavRail
          variant="mobile"
          activeNav={activeNav}
          onSelectNav={(nav) => {
            setActiveNav(nav);
            setShowInfoPanel(false);
          }}
          unreadChatsCount={unreadChatsCount}
          unreadGroupsCount={unreadGroupsCount}
          unreadChannelsCount={unreadChannelsCount}
          unviewedStoriesCount={unviewedStoriesCount}
          missedCallsCount={missedCallsCount}
        />
      )}

      {/* Main Chat / Desktop Contextual Viewport */}
      <main
        className={`${
          activeConversation ? 'flex' : 'hidden md:flex'
        } flex-1 h-full min-w-0 relative`}
      >
        {activeConversation ? (
          <ChatArea
            currentUser={currentUser}
            conversation={activeConversation}
            messages={activeMessages}
            loadingMessages={loadingMessages}
            hasMoreMessages={Boolean(hasMoreMessagesByConv[activeConversation.id])}
            loadingOlderMessages={loadingOlderMessages}
            onLoadOlderMessages={() => handleLoadOlderMessages(activeConversation.id)}
            typingUsers={typingMap[activeConversation.id] || []}
            draft={draftsMap[activeConversation.id] || null}
            onDraftChange={handleDraftChange}
            onBackMobile={() => {
              setActiveConvId(null);
              setShowInfoPanel(false);
            }}
            onToggleInfo={() => setShowInfoPanel((v) => !v)}
            onMessageSent={handleMessageSent}
            onMessageEdited={(edited) => {
              setMessagesByConv((prev) => ({
                ...prev,
                [edited.conversationId]: (prev[edited.conversationId] || []).map((m) =>
                  m.id === edited.id ? edited : m
                ),
              }));
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === edited.conversationId && c.lastMessage?.id === edited.id
                    ? { ...c, lastMessage: { ...c.lastMessage, content: edited.content } }
                    : c
                )
              );
            }}
            onVoiceHeard={(messageId, conversationId) => {
              setMessagesByConv((prev) => ({
                ...prev,
                [conversationId]: (prev[conversationId] || []).map((m) =>
                  m.id === messageId ? { ...m, voiceHeardByMe: true } : m
                ),
              }));
            }}
            onDeleteMessage={handleDeleteMessage}
            onDeleteMessages={handleDeleteMessages}
            onClearChat={handleClearChat}
            onOpenForward={(msg) => setForwardMsgs([msg])}
            onOpenForwardMultiple={(msgs) => setForwardMsgs(msgs)}
            selectionClearTick={selectionClearTick}
            onOpenLightbox={(msg) => {
              if (msg.media?.url) {
                setLightboxMedia({
                  url: msg.media.url,
                  thumbUrl: msg.media.thumbUrl,
                  type: msg.type,
                  name: msg.media.originalName,
                  isHd: Boolean(msg.media.isHd),
                });
              }
            }}
            onOpenViewOnce={(msg) => setViewOnceMsg(msg)}
            onRefreshConversation={fetchConversations}
            onMessageReactionsUpdated={(messageId, conversationId, reactions) => {
              setMessagesByConv((prev) => {
                const list = prev[conversationId];
                if (!list) return prev;
                return {
                  ...prev,
                  [conversationId]: list.map((m) =>
                    m.id === messageId ? { ...m, reactions } : m
                  ),
                };
              });
            }}
            onPollUpdated={(messageId, conversationId, poll) => {
              setMessagesByConv((prev) => {
                const list = prev[conversationId];
                if (!list) return prev;
                return {
                  ...prev,
                  [conversationId]: list.map((m) =>
                    m.id === messageId ? { ...m, poll } : m
                  ),
                };
              });
            }}
            onRequestLockChat={(conv) => setLockModalConv(conv)}
            onRelockSession={handleRelockChats}
            onRemoveChatLock={handleRemoveChatLock}
            onStartCall={(peer, callType, convId) =>
              handleStartCall(peer, callType, convId)
            }
            onStartGroupCall={(conv, callType) =>
              handleStartGroupCall(conv, callType)
            }
            onFollowChannel={handleFollowChannel}
            onUnfollowChannel={handleUnfollowChannel}
          />
        ) : (
          /* Desktop Empty Welcome Canvas tailored to activeNav */
          <div className="w-full h-full bg-[#222E35] border-b-[6px] border-[#00A884] flex flex-col items-center justify-between p-8 text-center">
            <div aria-hidden="true" />
            <div className="max-w-md space-y-5">
              <div className="flex justify-center">
                <ConogramLogo size={64} />
              </div>
              {activeNav === 'story' ? (
                <>
                  <div>
                    <h1 className="font-display text-2xl font-bold text-[#E9EDEF]">
                      Conogram Story
                    </h1>
                    <p className="text-sm text-[#8696A0] mt-2 leading-relaxed">
                      Share photos, videos, or text updates that disappear after 24 hours. Click any contact status on the left to view it or inspect who viewed yours.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setStoryComposerMode('media')}
                      className="px-4 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Camera size={16} />
                      Post photo / video
                    </button>
                    <button
                      type="button"
                      onClick={() => setStoryComposerMode('text')}
                      className="px-4 py-2.5 rounded-xl bg-[#111B21] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <CircleDot size={16} />
                      Post text status
                    </button>
                  </div>
                </>
              ) : activeNav === 'channels' ? (
                <>
                  <div>
                    <h1 className="font-display text-2xl font-bold text-[#E9EDEF]">
                      Conogram Channels
                    </h1>
                    <p className="text-sm text-[#8696A0] mt-2 leading-relaxed">
                      Stay updated with official announcements, polls, and broadcasts from Conogram. Select any channel on the left to read posts or follow for notifications.
                    </p>
                  </div>
                  {currentUser.isAdmin && (
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        onClick={() => setShowNewChannel(true)}
                        className="px-4 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Radio size={16} />
                        Create channel
                      </button>
                    </div>
                  )}
                </>
              ) : activeNav === 'calls' ? (
                <>
                  <div>
                    <h1 className="font-display text-2xl font-bold text-[#E9EDEF]">
                      Conogram Calls
                    </h1>
                    <p className="text-sm text-[#8696A0] mt-2 leading-relaxed">
                      Start a real-time voice or video call with any Conogram friend from your call history or inside a private chat.
                    </p>
                  </div>
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveNav('chats')}
                      className="px-4 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Phone size={16} />
                      Open chats to call
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <h1 className="font-display text-2xl font-bold text-[#E9EDEF]">
                      Conogram Web
                    </h1>
                    <p className="text-sm text-[#8696A0] mt-2 leading-relaxed">
                      Connect. Communicate. Conogram. Select a conversation from the left or discover Conogram friends to start messaging in real time.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowNewFriend(true)}
                      className="px-4 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <MessageSquarePlus size={16} />
                      New friend
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewGroup(true)}
                      className="px-4 py-2.5 rounded-xl bg-[#111B21] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Users size={16} />
                      New group
                    </button>
                  </div>
                </>
              )}
              <p className="text-xs text-[#8696A0]/70 pt-6 flex items-center justify-center gap-1.5">
                <Lock size={12} /> Protected with authenticated sessions &amp; View Once enforcement
              </p>
            </div>
            <PoweredByCeta className="pb-1" />
          </div>
        )}
      </main>

      {/* Right Information Panel */}
      {activeConversation && showInfoPanel && (
        <div className="fixed inset-0 z-30 md:static md:w-[340px] lg:w-[360px] shrink-0 h-full">
          <InfoPanel
            currentUser={currentUser}
            conversation={activeConversation}
            onClose={() => setShowInfoPanel(false)}
            onConversationUpdated={() => {
              fetchConversations();
              if (activeConvId) fetchMessages(activeConvId);
            }}
            onOpenMedia={handleOpenSharedMedia}
            onSelectConversation={(convId) => {
              setActiveConvId(convId);
              setShowInfoPanel(false);
            }}
            onLeaveOrDeleteGroup={() => {
              setShowInfoPanel(false);
              setActiveConvId(null);
              fetchConversations();
            }}
            onFollowChannel={handleFollowChannel}
            onUnfollowChannel={handleUnfollowChannel}
            onAdminModerationDone={handleAdminRefresh}
          />
        </div>
      )}

      {/* Subtle transient call toast */}
      {callNotice && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] shadow-xl">
          {callNotice}
        </div>
      )}

      {/* Modals & Drawers */}
      {showNewFriend && (
        <NewChatModal
          onClose={() => setShowNewFriend(false)}
          onStartChat={handleStartPrivateChat}
          onAliasUpdated={() => {
            fetchConversations();
            fetchStories();
            fetchCalls();
          }}
        />
      )}

      {showNewGroup && (
        <NewGroupModal
          onClose={() => setShowNewGroup(false)}
          onCreated={(conv) => {
            setConversations((prev) => [conv, ...prev]);
            setActiveNav('groups');
            setActiveConvId(conv.id);
            setShowNewGroup(false);
            setShowInfoPanel(false);
          }}
        />
      )}

      {showNewChannel && currentUser.isAdmin && (
        <NewChannelModal
          onClose={() => setShowNewChannel(false)}
          onCreated={(conv) => {
            setConversations((prev) => [
              conv,
              ...prev.filter((c) => c.id !== conv.id),
            ]);
            setActiveNav('channels');
            setActiveConvId(conv.id);
            setShowNewChannel(false);
            setShowInfoPanel(false);
          }}
        />
      )}

      {showMyAccount && (
        <MyAccountModal
          currentUser={currentUser}
          onClose={() => setShowMyAccount(false)}
          onUserUpdated={(updated) => {
            setCurrentUser(updated);
            setConversations((prev) =>
              prev.map((c) =>
                c.lastMessage?.senderId === updated.id
                  ? {
                      ...c,
                      lastMessage: {
                        ...c.lastMessage,
                        senderAvatarUrl: updated.avatarUrl,
                        senderName: updated.fullName,
                      },
                    }
                  : c
              )
            );
            setMessagesByConv((prev) => {
              const nextState: typeof prev = {};
              let changed = false;
              for (const [k, list] of Object.entries(prev)) {
                const updatedList = list.map((m) => {
                  let msg = m;
                  let mChanged = false;
                  if (m.senderId === updated.id) {
                    mChanged = true;
                    msg = {
                      ...msg,
                      senderAvatarUrl: updated.avatarUrl,
                      senderName: updated.fullName,
                    };
                  }
                  if (m.reactions?.some((r) => r.userId === updated.id)) {
                    mChanged = true;
                    msg = {
                      ...msg,
                      reactions: (msg.reactions || []).map((r) =>
                        r.userId === updated.id
                          ? { ...r, avatarUrl: updated.avatarUrl, userName: updated.fullName }
                          : r
                      ),
                    };
                  }
                  if (m.poll?.options.some((o) => o.voters.some((v) => v.userId === updated.id))) {
                    mChanged = true;
                    msg = {
                      ...msg,
                      poll: {
                        ...m.poll,
                        options: m.poll.options.map((o) => ({
                          ...o,
                          voters: o.voters.map((v) =>
                            v.userId === updated.id
                              ? { ...v, avatarUrl: updated.avatarUrl, userName: updated.fullName }
                              : v
                          ),
                        })),
                      },
                    };
                  }
                  if (mChanged) changed = true;
                  return msg;
                });
                nextState[Number(k)] = updatedList;
              }
              return changed ? nextState : prev;
            });
          }}
          onChatLockPasswordChanged={handleRelockChats}
          onAdminUpdated={handleAdminRefresh}
          onLogout={handleLogout}
        />
      )}

      {lockModalConv && (
        <ChatLockModal
          conversation={lockModalConv}
          hasChatLockPassword={Boolean(currentUser.hasChatLockPassword)}
          onClose={() => setLockModalConv(null)}
          onLocked={handleChatLocked}
        />
      )}

      {storyComposerMode && (
        <StoryComposerModal
          initialMode={storyComposerMode}
          onClose={() => setStoryComposerMode(null)}
          onCreated={() => {
            setStoryComposerMode(null);
            setActiveNav('story');
            setActiveConvId(null);
            fetchStories();
          }}
        />
      )}

      {activeCall && (
        <CallOverlay
          currentUserId={currentUser.id}
          currentUserName={currentUser.fullName}
          currentUserAvatar={currentUser.avatarUrl}
          session={activeCall}
          onUpdateStatus={(status) => {
            setActiveCall((prev) => (prev ? { ...prev, status } : null));
            if (status === 'connected') {
              setCalls((prev) =>
                prev.map((c) =>
                  c.id === activeCall.callId
                    ? { ...c, seenByCallee: true, status: 'answered' }
                    : c
                )
              );
            }
          }}
          onUpdateParticipants={(participants) => {
            setActiveCall((prev) => (prev ? { ...prev, participants } : null));
          }}
          onClose={() => {
            setActiveCall(null);
            fetchCalls();
          }}
        />
      )}

      {showCameraModal && (
        <CameraActionModal
          conversations={postableConversations}
          onClose={() => setShowCameraModal(false)}
          onSentToChats={(results) => {
            results.forEach(({ message, conversation }) => {
              handleMessageSent(message, conversation);
            });
            if (results.length > 0) {
              const first = results[0];
              setActiveNav(
                first.conversation.type === 'channel'
                  ? 'channels'
                  : first.conversation.type === 'group'
                  ? 'groups'
                  : 'chats'
              );
              setActiveConvId(first.conversation.id);
            }
            setShowCameraModal(false);
          }}
          onSentToStory={() => {
            setShowCameraModal(false);
            fetchStories();
            setActiveNav('story');
            setActiveConvId(null);
          }}
        />
      )}

      {forwardMsgs.length > 0 && (
        <ForwardModal
          messages={forwardMsgs}
          conversations={postableConversations}
          onClose={() => setForwardMsgs([])}
          onForwarded={() => {
            setForwardMsgs([]);
            setSelectionClearTick((t) => t + 1);
            fetchConversations();
          }}
        />
      )}

      {lightboxMedia && (
        <MediaLightbox
          url={lightboxMedia.url}
          thumbUrl={lightboxMedia.thumbUrl}
          type={lightboxMedia.type}
          name={lightboxMedia.name}
          isHd={lightboxMedia.isHd}
          onClose={() => setLightboxMedia(null)}
        />
      )}

      {viewOnceMsg && (
        <ViewOnceModal
          message={viewOnceMsg}
          onClose={() => setViewOnceMsg(null)}
          onOpened={(msgId) => {
            setMessagesByConv((prev) => ({
              ...prev,
              [viewOnceMsg.conversationId]: (
                prev[viewOnceMsg.conversationId] || []
              ).map((m) =>
                m.id === msgId ? { ...m, viewOnceOpenedByMe: true } : m
              ),
            }));
          }}
        />
      )}
    </div>
  );
}
