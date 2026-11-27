import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  CircleDot,
  Clock,
  Copy,
  Download,
  FileText,
  Forward,
  Image as ImageIcon,
  Info,
  Lock,
  Mic,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  Radio,
  Reply,
  Search,
  Send,
  Share2,
  Smile,
  SmilePlus,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { apiFetch, fetchAuthenticatedMediaUrl } from '../lib/api';
import type { MessageDraft } from '../lib/drafts';
import {
  getEstimatedHdDimensions,
  getPhotoDimensions,
  prepareMediaForUpload,
  type PhotoDimensions,
} from '../lib/imageHd';
import { getContrastTextColor, getWallpaperOption } from '../lib/wallpapers';
import { wsClient } from '../lib/ws';
import type {
  AuthUser,
  ChatMessage,
  ConversationSummary,
  MessageReactionItem,
  PollData,
  PublicUser,
} from '../types';
import { ChatWallpaperBackdrop } from './ChatWallpaperBackdrop';
import {
  AuthImage,
  AuthVideo,
  UserAvatar,
  VerifiedBadge,
  useResolvedMediaUrl,
} from './ConogramLogo';
import { EmojiPicker } from './EmojiPicker';
import { MessageInfoModal } from './MessageInfoModal';
import { CreatePollModal, PollVotesModal } from './PollModal';
import { VoicePlayer, VoiceRecorderBar } from './VoiceComponents';

const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏'];

function StoryReplyThumb({
  mediaUrl,
  thumbUrl,
  type,
}: {
  mediaUrl: string | null;
  thumbUrl?: string | null;
  type: 'text' | 'image' | 'video';
}) {
  const source = thumbUrl || (type === 'image' ? mediaUrl : null);
  const resolved = useResolvedMediaUrl(source);
  const [failed, setFailed] = useState(false);

  if (resolved && !failed) {
    return (
      <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[#111B21]">
        <img
          src={resolved}
          alt="Status"
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
        {type === 'video' && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white">
            <Video size={12} />
          </span>
        )}
      </div>
    );
  }
  return (
    <div className="w-10 h-10 rounded-lg bg-[#111B21]/70 text-[#00A884] flex items-center justify-center shrink-0">
      {type === 'video' ? <Video size={16} /> : <ImageIcon size={16} />}
    </div>
  );
}

function formatMessageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateHeading(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isToday) return 'Today';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return 'Yesterday';

  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface ChatAreaProps {
  currentUser: AuthUser;
  conversation: ConversationSummary;
  messages: ChatMessage[];
  loadingMessages: boolean;
  hasMoreMessages?: boolean;
  loadingOlderMessages?: boolean;
  onLoadOlderMessages?: () => void;
  typingUsers: { userId: number; fullName: string }[];
  draft?: MessageDraft | null;
  onDraftChange?: (conversationId: number, draft: MessageDraft | null) => void;
  onBackMobile: () => void;
  onToggleInfo: () => void;
  onMessageSent: (msg: ChatMessage, updatedConv: ConversationSummary) => void;
  onMessageEdited: (msg: ChatMessage) => void;
  onVoiceHeard: (messageId: number, conversationId: number) => void;
  onDeleteMessage: (messageId: number, scope: 'me' | 'everyone') => Promise<void>;
  onDeleteMessages?: (messageIds: number[], scope: 'me' | 'everyone') => Promise<void>;
  onClearChat?: (conversationId: number) => Promise<void>;
  onOpenForward: (msg: ChatMessage) => void;
  onOpenForwardMultiple?: (msgs: ChatMessage[]) => void;
  selectionClearTick?: number;
  onOpenLightbox: (msg: ChatMessage) => void;
  onOpenViewOnce: (msg: ChatMessage) => void;
  onRefreshConversation: () => void;
  onMessageReactionsUpdated?: (
    messageId: number,
    conversationId: number,
    reactions: MessageReactionItem[]
  ) => void;
  onPollUpdated?: (
    messageId: number,
    conversationId: number,
    poll: PollData
  ) => void;
  onRequestLockChat?: (conversation: ConversationSummary) => void;
  onRelockSession?: () => void;
  onRemoveChatLock?: (conversation: ConversationSummary) => void;
  onStartCall?: (peer: PublicUser, callType: 'voice' | 'video', conversationId: number) => void;
  onStartGroupCall?: (conversation: ConversationSummary, callType: 'voice' | 'video') => void;
  onFollowChannel?: (conversationId: number) => void;
  onUnfollowChannel?: (conversationId: number) => void;
}

export function ChatArea({
  currentUser,
  conversation,
  messages,
  loadingMessages,
  hasMoreMessages = false,
  loadingOlderMessages = false,
  onLoadOlderMessages,
  typingUsers,
  draft = null,
  onDraftChange,
  onBackMobile,
  onToggleInfo,
  onMessageSent,
  onMessageEdited,
  onVoiceHeard,
  onDeleteMessage,
  onDeleteMessages,
  onClearChat,
  onOpenForward,
  onOpenForwardMultiple,
  selectionClearTick = 0,
  onOpenLightbox,
  onOpenViewOnce,
  onRefreshConversation,
  onMessageReactionsUpdated,
  onPollUpdated,
  onRequestLockChat,
  onRelockSession,
  onRemoveChatLock,
  onStartCall,
  onStartGroupCall,
  onFollowChannel,
  onUnfollowChannel,
}: ChatAreaProps) {
  const [text, setText] = useState(() => draft?.text || '');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [infoMsg, setInfoMsg] = useState<ChatMessage | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Pending attachment composer state
  const [pendingFile, setPendingFile] = useState<{
    file: File;
    previewUrl: string | null;
    type: 'image' | 'video' | 'document';
  } | null>(null);
  const [attachmentCaption, setAttachmentCaption] = useState('');
  const [isViewOnce, setIsViewOnce] = useState(false);
  const [isHdPhoto, setIsHdPhoto] = useState(false);
  const [photoDims, setPhotoDims] = useState<PhotoDimensions | null>(null);

  // Header search & menu
  const [searchingChat, setSearchingChat] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [activeMsgMenu, setActiveMsgMenu] = useState<number | null>(null);
  const [reactPickerMsg, setReactPickerMsg] = useState<ChatMessage | null>(null);
  const [reactionDetailMsgId, setReactionDetailMsgId] = useState<number | null>(null);
  const [reactionFilterEmoji, setReactionFilterEmoji] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Multi-message selection state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<Set<number>>(() => new Set());
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Poll state
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollVotesMsgId, setPollVotesMsgId] = useState<number | null>(null);
  const [votingPollId, setVotingPollId] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Clear chat confirmation state
  const [showClearChatConfirm, setShowClearChatConfirm] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);

  const mediaInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const prevScrollMetaRef = useRef<{
    convId: number;
    firstId: number | null;
    lastId: number | null;
    scrollHeight: number;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastTypingSentRef = useRef<number>(0);
  const typingStopTimerRef = useRef<number | null>(null);
  const draftRef = useRef<MessageDraft | null>(draft);
  draftRef.current = draft;
  const restoredReplyConvRef = useRef<number | null>(null);

  const persistDraft = (nextText: string, nextReplyTo: ChatMessage | null = replyTo) => {
    if (!nextText) {
      onDraftChange?.(conversation.id, null);
      return;
    }
    onDraftChange?.(conversation.id, {
      text: nextText,
      replyToId: nextReplyTo?.id ?? null,
      updatedAt: Date.now(),
    });
  };

  const customWallpaperResolved = useResolvedMediaUrl(
    currentUser.chatWallpaper === 'custom' ? currentUser.chatWallpaperUrl : null
  );
  const activeWallpaperOption = getWallpaperOption(currentUser.chatWallpaper);
  const activeWallpaperImageUrl =
    currentUser.chatWallpaper === 'custom'
      ? customWallpaperResolved
      : activeWallpaperOption?.kind === 'image'
      ? activeWallpaperOption.imageUrl || null
      : null;
  const wallpaperOpacity = Math.max(
    0.1,
    Math.min(1, (currentUser.chatWallpaperOpacity ?? 45) / 100)
  );
  const outgoingBubbleColor = currentUser.chatBubbleColor || '#005C4B';
  const outgoingTextColor = getContrastTextColor(outgoingBubbleColor);
  const outgoingMutedTextColor =
    outgoingTextColor === '#111B21'
      ? 'rgba(17, 27, 33, 0.72)'
      : 'rgba(233, 237, 239, 0.72)';

  useEffect(() => {
    const saved = draftRef.current;
    setText(saved?.text || '');
    setReplyTo(null);
    restoredReplyConvRef.current = null;
    setEditingMsg(null);
    setInfoMsg(null);
    setPendingFile(null);
    setIsViewOnce(false);
    setIsHdPhoto(false);
    setPhotoDims(null);
    setAttachmentCaption('');
    setSearchingChat(false);
    setChatSearchQuery('');
    setActiveMsgMenu(null);
    setReactPickerMsg(null);
    setReactionDetailMsgId(null);
    setReactionFilterEmoji('all');
    setShowEmoji(false);
    setShowAttachMenu(false);
    setRecordingVoice(false);
    setSendError(null);
    setSelectionMode(false);
    setSelectedMsgIds(new Set());
    setShowBulkDeleteConfirm(false);
    setBulkDeleting(false);
    setShowPollModal(false);
    setPollVotesMsgId(null);
    setVotingPollId(null);
    setShowClearChatConfirm(false);
    setClearingChat(false);
  }, [conversation.id]);

  useEffect(() => {
    const hasTimedPoll = messages.some(
      (m) => m.type === 'poll' && m.poll?.endsAt && !m.poll.isEnded
    );
    if (!hasTimedPoll) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [messages]);

  useEffect(() => {
    if (selectionClearTick > 0) {
      setSelectionMode(false);
      setSelectedMsgIds(new Set());
      setShowBulkDeleteConfirm(false);
    }
  }, [selectionClearTick]);

  const enterSelectionMode = (initialMsgId: number) => {
    setActiveMsgMenu(null);
    setShowEmoji(false);
    setShowAttachMenu(false);
    setSelectionMode(true);
    setSelectedMsgIds(new Set([initialMsgId]));
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedMsgIds(new Set());
    setShowBulkDeleteConfirm(false);
  };

  const toggleSelectMessage = (msgId: number) => {
    setSelectedMsgIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) {
        next.delete(msgId);
      } else {
        next.add(msgId);
      }
      return next;
    });
  };

  useEffect(() => {
    if (restoredReplyConvRef.current === conversation.id) return;
    if (messages.length === 0) return;
    restoredReplyConvRef.current = conversation.id;
    const savedReplyId = draftRef.current?.replyToId;
    if (savedReplyId && !editingMsg) {
      const found = messages.find((m) => m.id === savedReplyId);
      if (found) setReplyTo(found);
    }
  }, [conversation.id, messages, editingMsg]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    const firstId = messages[0]?.id ?? null;
    const lastId = messages[messages.length - 1]?.id ?? null;
    const prev = prevScrollMetaRef.current;

    if (!chatSearchQuery) {
      if (!prev || prev.convId !== conversation.id || lastId !== prev.lastId) {
        messagesEndRef.current?.scrollIntoView({
          behavior: prev && prev.convId === conversation.id ? 'smooth' : 'auto',
        });
      } else if (
        el &&
        firstId !== null &&
        prev.firstId !== null &&
        firstId !== prev.firstId
      ) {
        const diff = el.scrollHeight - prev.scrollHeight;
        if (diff > 0) {
          el.scrollTop += diff;
        }
      }
    }

    prevScrollMetaRef.current = {
      convId: conversation.id,
      firstId,
      lastId,
      scrollHeight: el?.scrollHeight ?? 0,
    };
  }, [messages, conversation.id, chatSearchQuery]);

  const emitTyping = (isTyping: boolean) => {
    if (isTyping) {
      const now = Date.now();
      if (now - lastTypingSentRef.current > 2000) {
        lastTypingSentRef.current = now;
        wsClient.send('typing:start', { conversationId: conversation.id });
      }
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = window.setTimeout(() => {
        wsClient.send('typing:stop', { conversationId: conversation.id });
      }, 2800);
    } else {
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      wsClient.send('typing:stop', { conversationId: conversation.id });
    }
  };

  const handleSendText = async () => {
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    setSendError(null);
    emitTyping(false);

    try {
      if (editingMsg) {
        const res = await apiFetch<{ ok: boolean; message: ChatMessage }>(
          `/api/messages/${editingMsg.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ content: clean }),
          }
        );
        setText(draftRef.current?.text || '');
        setEditingMsg(null);
        setShowEmoji(false);
        onMessageEdited(res.message);
      } else {
        const res = await apiFetch<{
          message: ChatMessage;
          conversation: ConversationSummary;
        }>(`/api/conversations/${conversation.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            type: 'text',
            content: clean,
            replyToId: replyTo?.id ?? null,
          }),
        });
        setText('');
        setReplyTo(null);
        setShowEmoji(false);
        onDraftChange?.(conversation.id, null);
        onMessageSent(res.message, res.conversation);
      }
    } catch (err) {
      setSendError(
        err instanceof Error
          ? err.message
          : editingMsg
          ? 'Unable to edit message.'
          : 'Unable to send message.'
      );
    } finally {
      setSending(false);
    }
  };

  const handlePlayVoice = (msg: ChatMessage) => {
    if (msg.senderId === currentUser.id || msg.voiceHeardByMe) return;
    onVoiceHeard(msg.id, conversation.id);
    apiFetch(`/api/messages/${msg.id}/heard`, { method: 'POST' }).catch(() => {});
  };

  const handleReactToMessage = async (
    msg: ChatMessage,
    emoji: string,
    remove = false
  ) => {
    setReactPickerMsg(null);
    setActiveMsgMenu(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        messageId: number;
        conversationId: number;
        reactions: MessageReactionItem[];
      }>(`/api/messages/${msg.id}/react`, {
        method: 'POST',
        body: JSON.stringify(remove ? { remove: true } : { emoji }),
      });
      onMessageReactionsUpdated?.(res.messageId, res.conversationId, res.reactions);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to update reaction.');
    }
  };

  const handleVotePoll = async (msg: ChatMessage, optionId: number) => {
    const poll = msg.poll;
    if (!poll || votingPollId === poll.id) return;
    if (poll.isEnded || (poll.endsAt && Date.now() >= new Date(poll.endsAt).getTime())) {
      setSendError('This poll has ended.');
      return;
    }
    setVotingPollId(poll.id);
    try {
      const res = await apiFetch<{
        ok: boolean;
        messageId: number;
        conversationId: number;
        poll: PollData;
      }>(`/api/polls/${poll.id}/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionId }),
      });
      onPollUpdated?.(res.messageId, res.conversationId, res.poll);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to submit vote.');
    } finally {
      setVotingPollId(null);
    }
  };

  const handleConfirmClearChat = async () => {
    if (!onClearChat || clearingChat) return;
    setClearingChat(true);
    setSendError(null);
    try {
      await onClearChat(conversation.id);
      setShowClearChatConfirm(false);
      setSelectionMode(false);
      setSelectedMsgIds(new Set());
      setShowBulkDeleteConfirm(false);
      setReplyTo(null);
      setEditingMsg(null);
      setActiveMsgMenu(null);
      setReactPickerMsg(null);
      setReactionDetailMsgId(null);
      setInfoMsg(null);
      setPollVotesMsgId(null);
      setSearchingChat(false);
      setChatSearchQuery('');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to clear chat.');
      setShowClearChatConfirm(false);
    } finally {
      setClearingChat(false);
    }
  };

  const handleFilePicked = (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'media' | 'document'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;

    let msgType: 'image' | 'video' | 'document' = 'document';
    let previewUrl: string | null = null;
    if (kind === 'media') {
      if (file.type.startsWith('image/')) {
        msgType = 'image';
        previewUrl = URL.createObjectURL(file);
      } else if (file.type.startsWith('video/')) {
        msgType = 'video';
        previewUrl = URL.createObjectURL(file);
      }
    }

    setPendingFile({ file, previewUrl, type: msgType });
    setAttachmentCaption('');
    setIsViewOnce(false);
    setIsHdPhoto(false);
    setPhotoDims(null);
    setSendError(null);
    if (msgType === 'image') {
      getPhotoDimensions(file).then((dims) => {
        if (dims) setPhotoDims(dims);
      });
    }
  };

  const handleSendAttachment = async () => {
    if (!pendingFile || sending) return;
    setSending(true);
    setSendError(null);
    try {
      let fileToUpload = pendingFile.file;
      let thumbFile: File | null = null;
      let dimsWidth: number | undefined;
      let dimsHeight: number | undefined;

      if (pendingFile.type === 'image' || pendingFile.type === 'video') {
        const prepared = await prepareMediaForUpload(
          pendingFile.file,
          pendingFile.type,
          isHdPhoto
        );
        fileToUpload = prepared.file;
        thumbFile = prepared.thumbnail;
        dimsWidth = prepared.width;
        dimsHeight = prepared.height;
      }

      const fd = new FormData();
      fd.append('file', fileToUpload);
      if (thumbFile) fd.append('thumbnail', thumbFile);
      if (dimsWidth) fd.append('width', String(dimsWidth));
      if (dimsHeight) fd.append('height', String(dimsHeight));
      fd.append('conversationId', String(conversation.id));
      fd.append('scope', 'message');
      if (pendingFile.type === 'image') {
        fd.append('isHd', String(isHdPhoto));
      }

      const uploadRes = await apiFetch<{ media: { id: number } }>(
        '/api/media/upload',
        { method: 'POST', body: fd }
      );

      const res = await apiFetch<{
        message: ChatMessage;
        conversation: ConversationSummary;
      }>(`/api/conversations/${conversation.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: pendingFile.type,
          content: attachmentCaption.trim() || null,
          mediaId: uploadRes.media.id,
          replyToId: replyTo?.id ?? null,
          isViewOnce:
            isViewOnce &&
            (pendingFile.type === 'image' || pendingFile.type === 'video'),
        }),
      });

      if (pendingFile.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
      setPendingFile(null);
      setAttachmentCaption('');
      setIsViewOnce(false);
      setIsHdPhoto(false);
      setPhotoDims(null);
      setReplyTo(null);
      onMessageSent(res.message, res.conversation);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to send attachment.');
    } finally {
      setSending(false);
    }
  };

  const handleSendVoice = async (
    blob: Blob,
    durationMs: number,
    waveform: number[],
    mimeType: string
  ) => {
    setSendError(null);
    try {
      const ext = mimeType.includes('ogg')
        ? 'ogg'
        : mimeType.includes('mp4')
        ? 'm4a'
        : 'webm';
      const fd = new FormData();
      fd.append('file', blob, `voice-note-${Date.now()}.${ext}`);
      fd.append('conversationId', String(conversation.id));
      fd.append('scope', 'message');
      fd.append('durationMs', String(durationMs));
      fd.append('waveform', JSON.stringify(waveform));

      const uploadRes = await apiFetch<{ media: { id: number } }>(
        '/api/media/upload',
        { method: 'POST', body: fd }
      );

      const res = await apiFetch<{
        message: ChatMessage;
        conversation: ConversationSummary;
      }>(`/api/conversations/${conversation.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'voice',
          mediaId: uploadRes.media.id,
          replyToId: replyTo?.id ?? null,
        }),
      });

      setRecordingVoice(false);
      setReplyTo(null);
      onMessageSent(res.message, res.conversation);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to send voice note.');
    }
  };

  const handleDownloadDocument = async (url: string, filename: string) => {
    try {
      const blobUrl = await fetchAuthenticatedMediaUrl(`${url}?download=1`);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      setSendError('Unable to download file.');
    }
  };

  const handleCopyText = async (msg: ChatMessage) => {
    if (!msg.content) return;
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
    setActiveMsgMenu(null);
  };

  const scrollToMessage = (messageId: number) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-[#00A884]/70');
      window.setTimeout(() => {
        el.classList.remove('ring-2', 'ring-[#00A884]/70');
      }, 1200);
    }
  };

  const toggleMute = async () => {
    setHeaderMenuOpen(false);
    try {
      await apiFetch(`/api/conversations/${conversation.id}/preferences`, {
        method: 'PATCH',
        body: JSON.stringify({ isMuted: !conversation.isMuted }),
      });
      onRefreshConversation();
    } catch {
      // ignore
    }
  };

  const toggleBlock = async () => {
    setHeaderMenuOpen(false);
    if (!conversation.peerUser) return;
    try {
      if (conversation.isBlockedByMe) {
        await apiFetch(`/api/users/${conversation.peerUser.id}/block`, { method: 'DELETE' });
      } else {
        await apiFetch(`/api/users/${conversation.peerUser.id}/block`, { method: 'POST' });
      }
      onRefreshConversation();
    } catch {
      // ignore
    }
  };

  const statusText = (() => {
    if (typingUsers.length > 0) {
      return conversation.type === 'group'
        ? `${typingUsers.map((u) => u.fullName.split(' ')[0]).join(', ')} typing...`
        : 'typing...';
    }
    if (conversation.type === 'channel') {
      const count = conversation.channel?.followerCount ?? 0;
      return `${count} ${count === 1 ? 'follower' : 'followers'} · click for channel info`;
    }
    if (conversation.type === 'group') {
      return `${conversation.group?.memberCount || 0} members · click for group info`;
    }
    if (conversation.isBlockedByMe) return 'You blocked this contact';
    if (conversation.hasBlockedMe) return 'Unavailable';
    if (conversation.peerUser?.isOnline) return 'online';
    if (conversation.peerUser?.lastSeen) {
      return `last seen ${new Date(conversation.peerUser.lastSeen).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    }
    return 'click here for contact info';
  })();

  const isHeaderVerified =
    (conversation.type === 'private' && Boolean(conversation.peerUser?.isVerified)) ||
    (conversation.type === 'group' && Boolean(conversation.group?.isVerified)) ||
    (conversation.type === 'channel' && Boolean(conversation.channel?.isVerified));

  const displayedMessages = chatSearchQuery.trim()
    ? messages.filter((m) =>
        (m.content || m.media?.originalName || '')
          .toLowerCase()
          .includes(chatSearchQuery.trim().toLowerCase())
      )
    : messages;

  const isBlockedChat = conversation.isBlockedByMe || conversation.hasBlockedMe;

  const selectableMessages = displayedMessages.filter((m) => m.type !== 'system');
  const selectedMsgs = messages.filter(
    (m) => m.type !== 'system' && selectedMsgIds.has(m.id)
  );
  const shareableSelectedMsgs = selectedMsgs.filter(
    (m) => !m.deletedForEveryone && !m.isViewOnce
  );
  const canDeleteAllForEveryone =
    selectedMsgs.length > 0 &&
    selectedMsgs.every(
      (m) => !m.deletedForEveryone && m.senderId === currentUser.id
    );

  const handleBulkShare = () => {
    if (shareableSelectedMsgs.length === 0) return;
    if (onOpenForwardMultiple) {
      onOpenForwardMultiple(shareableSelectedMsgs);
    } else if (shareableSelectedMsgs.length === 1) {
      onOpenForward(shareableSelectedMsgs[0]);
    }
  };

  const handleBulkDelete = async (scope: 'me' | 'everyone') => {
    const ids = selectedMsgs.map((m) => m.id);
    if (ids.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    try {
      if (onDeleteMessages) {
        await onDeleteMessages(ids, scope);
      } else {
        for (const id of ids) {
          await onDeleteMessage(id, scope);
        }
      }
      exitSelectionMode();
    } finally {
      setBulkDeleting(false);
    }
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#0B141A] relative">
      {/* Chat Header */}
      <header className="h-[60px] px-2.5 sm:px-4 bg-[#202C33] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 border-b border-[#2A3942]/60 z-20">
        <div className="flex flex-1 items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to chats"
            className="md:hidden w-8 h-8 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] cursor-pointer shrink-0"
          >
            <ArrowLeft size={20} />
          </button>

          <button
            type="button"
            onClick={onToggleInfo}
            className="flex flex-1 items-center gap-2.5 min-w-0 text-left cursor-pointer group"
          >
            <UserAvatar
              src={conversation.avatarUrl}
              name={conversation.title}
              size={36}
              isGroup={conversation.type === 'group' || conversation.type === 'channel'}
              isOnline={
                conversation.type === 'private' && Boolean(conversation.peerUser?.isOnline)
              }
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-[15px] font-semibold text-[#E9EDEF] truncate group-hover:underline">
                  {conversation.title}
                </h2>
                {isHeaderVerified && <VerifiedBadge size={15} />}
                {conversation.isLocked && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#00A884]/15 border border-[#00A884]/35 text-[#00A884] text-[10px] font-semibold shrink-0">
                    <Unlock size={10} />
                    Unlocked
                  </span>
                )}
              </div>
              <p
                className={`text-xs truncate ${
                  typingUsers.length > 0 || conversation.peerUser?.isOnline
                    ? 'text-[#00A884] font-medium'
                    : 'text-[#8696A0]'
                }`}
              >
                {statusText}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 relative">
          {conversation.type === 'channel' && !currentUser.isAdmin && (
            <button
              type="button"
              onClick={() =>
                conversation.channel?.isFollowed
                  ? onUnfollowChannel?.(conversation.id)
                  : onFollowChannel?.(conversation.id)
              }
              className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 mr-1 ${
                conversation.channel?.isFollowed
                  ? 'bg-[#2A3942] text-[#E9EDEF] hover:bg-[#374853]'
                  : 'bg-[#00A884] text-[#111B21] hover:bg-[#029475]'
              }`}
            >
              {conversation.channel?.isFollowed ? (
                <>
                  <UserCheck size={13} />
                  Following
                </>
              ) : (
                <>
                  <UserPlus size={13} />
                  Follow
                </>
              )}
            </button>
          )}
          {((conversation.type === 'private' &&
            conversation.peerUser &&
            !isBlockedChat &&
            !conversation.peerUser.callDisabled &&
            onStartCall) ||
            (conversation.type === 'group' && onStartGroupCall)) && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (conversation.type === 'group') {
                    onStartGroupCall?.(conversation, 'video');
                  } else if (conversation.peerUser) {
                    onStartCall?.(conversation.peerUser, 'video', conversation.id);
                  }
                }}
                title={conversation.type === 'group' ? 'Group video call' : 'Video call'}
                aria-label={conversation.type === 'group' ? 'Group video call' : 'Video call'}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] cursor-pointer"
              >
                <Video size={19} />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (conversation.type === 'group') {
                    onStartGroupCall?.(conversation, 'voice');
                  } else if (conversation.peerUser) {
                    onStartCall?.(conversation.peerUser, 'voice', conversation.id);
                  }
                }}
                title={conversation.type === 'group' ? 'Group voice call' : 'Audio call'}
                aria-label={conversation.type === 'group' ? 'Group voice call' : 'Audio call'}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] cursor-pointer"
              >
                <Phone size={18} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setHeaderMenuOpen((v) => !v)}
            title="More options"
            aria-label="More options"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] cursor-pointer"
          >
            <MoreVertical size={19} />
          </button>

          {headerMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setHeaderMenuOpen(false)}
              />
              <div className="absolute right-0 top-11 w-48 bg-[#233138] border border-[#2A3942] rounded-xl shadow-2xl py-1.5 z-40">
                <button
                  type="button"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    onToggleInfo();
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 cursor-pointer"
                >
                  {conversation.type === 'channel'
                    ? 'Channel info'
                    : conversation.type === 'group'
                    ? 'Group info'
                    : 'Contact info'}
                </button>
                {conversation.type === 'channel' && !currentUser.isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      if (conversation.channel?.isFollowed) {
                        onUnfollowChannel?.(conversation.id);
                      } else {
                        onFollowChannel?.(conversation.id);
                      }
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm text-[#00A884] hover:bg-[#111B21]/60 cursor-pointer"
                  >
                    {conversation.channel?.isFollowed
                      ? 'Unfollow channel'
                      : 'Follow channel'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setSearchingChat((v) => !v);
                    setChatSearchQuery('');
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 cursor-pointer"
                >
                  Search messages
                </button>
                <button
                  type="button"
                  onClick={toggleMute}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 cursor-pointer"
                >
                  {conversation.isMuted ? 'Unmute notifications' : 'Mute notifications'}
                </button>
                {conversation.type !== 'channel' &&
                  (!conversation.isLocked ? (
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        onRequestLockChat?.(conversation);
                      }}
                      className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2 cursor-pointer"
                    >
                      <Lock size={14} className="text-[#00A884]" />
                      Lock chat
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          onRelockSession?.();
                        }}
                        className="w-full px-4 py-2.5 text-left text-sm text-[#00A884] hover:bg-[#111B21]/60 flex items-center gap-2 cursor-pointer"
                      >
                        <Lock size={14} />
                        Lock &amp; hide chat again
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          onRemoveChatLock?.(conversation);
                        }}
                        className="w-full px-4 py-2.5 text-left text-sm text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2 cursor-pointer"
                      >
                        <Unlock size={14} className="text-[#8696A0]" />
                        Remove chat lock
                      </button>
                    </>
                  ))}
                {conversation.type === 'private' && conversation.peerUser && (
                  <button
                    type="button"
                    onClick={toggleBlock}
                    className="w-full px-4 py-2.5 text-left text-sm text-red-400 hover:bg-[#111B21]/60 cursor-pointer"
                  >
                    {conversation.isBlockedByMe ? 'Unblock user' : 'Block user'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setShowClearChatConfirm(true);
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-red-400 hover:bg-[#111B21]/60 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 size={14} />
                  Clear chat
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Unlocked Chat Contextual Action Strip */}
      {conversation.isLocked && (
        <div className="px-3 sm:px-4 py-1.5 bg-[#182229] border-b border-[#2A3942] flex flex-wrap items-center justify-between gap-2 z-10 shrink-0">
          <span className="text-[11px] text-[#00A884] font-medium flex items-center gap-1.5">
            <Unlock size={12} />
            Unlocked for this session
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onRelockSession?.()}
              className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-medium text-[#E9EDEF] flex items-center gap-1 cursor-pointer"
            >
              <Lock size={11} className="text-[#00A884]" />
              Lock &amp; hide chat again
            </button>
            <button
              type="button"
              onClick={() => onRemoveChatLock?.(conversation)}
              className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-medium text-[#AEBAC1] hover:text-[#E9EDEF] cursor-pointer"
            >
              Remove chat lock
            </button>
          </div>
        </div>
      )}

      {/* In-chat Search Bar */}
      {searchingChat && (
        <div className="px-4 py-2 bg-[#111B21] border-b border-[#2A3942] flex items-center gap-2 z-10">
          <Search size={15} className="text-[#8696A0]" />
          <input
            type="text"
            autoFocus
            value={chatSearchQuery}
            onChange={(e) => setChatSearchQuery(e.target.value)}
            placeholder="Search in conversation..."
            className="flex-1 bg-transparent text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              setSearchingChat(false);
              setChatSearchQuery('');
            }}
            className="text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* Message List */}
      <div
        className="relative flex-1 min-h-0 bg-[#0B141A] overflow-hidden"
        onClick={() => setActiveMsgMenu(null)}
      >
        {/* Wallpaper Background Layer */}
        <ChatWallpaperBackdrop
          wallpaperId={currentUser.chatWallpaper}
          imageUrl={activeWallpaperImageUrl}
          opacity={wallpaperOpacity}
        />

        <div
          ref={scrollContainerRef}
          className="relative z-10 h-full overflow-y-auto px-3 sm:px-6 lg:px-12 py-4 space-y-1.5"
        >
        {hasMoreMessages && !chatSearchQuery && displayedMessages.length > 0 && !loadingMessages && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              disabled={loadingOlderMessages}
              onClick={() => {
                if (scrollContainerRef.current && prevScrollMetaRef.current) {
                  prevScrollMetaRef.current.scrollHeight =
                    scrollContainerRef.current.scrollHeight;
                }
                onLoadOlderMessages?.();
              }}
              className="px-3.5 py-1.5 rounded-full bg-[#202C33]/90 hover:bg-[#2A3942] border border-[#2A3942] text-xs font-medium text-[#00A884] disabled:opacity-50 cursor-pointer"
            >
              {loadingOlderMessages ? 'Loading older messages...' : 'Load older messages'}
            </button>
          </div>
        )}
        {loadingMessages ? (
          <div className="flex items-center justify-center h-full">
            <div className="px-4 py-2 rounded-xl bg-[#202C33] text-xs text-[#8696A0]">
              Loading messages...
            </div>
          </div>
        ) : displayedMessages.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <div className="max-w-sm text-center px-5 py-4 rounded-2xl bg-[#202C33]/90 border border-[#2A3942]">
              <p className="text-sm font-medium text-[#E9EDEF]">
                {chatSearchQuery
                  ? 'No matching messages'
                  : conversation.type === 'channel' && !currentUser.isAdmin
                  ? `No posts in ${conversation.title} yet`
                  : `Say hello to ${conversation.title}`}
              </p>
              <p className="text-xs text-[#8696A0] mt-1">
                {chatSearchQuery
                  ? 'Try a different keyword.'
                  : conversation.type === 'channel' && !currentUser.isAdmin
                  ? `Updates, announcements, and polls from ${conversation.title} will appear here.`
                  : 'Send a text, voice message, file, or View Once photo.'}
              </p>
            </div>
          </div>
        ) : (
          displayedMessages.map((msg, idx) => {
            const prevMsg = displayedMessages[idx - 1];
            const showDateChip =
              !prevMsg ||
              new Date(prevMsg.createdAt).toDateString() !==
                new Date(msg.createdAt).toDateString();

            if (msg.type === 'system') {
              return (
                <React.Fragment key={msg.id}>
                  {showDateChip && (
                    <div className="flex justify-center my-3">
                      <span className="px-3 py-1 rounded-lg bg-[#182229] text-[11px] font-medium text-[#8696A0]">
                        {formatDateHeading(msg.createdAt)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-center my-2">
                    <span className="px-3 py-1 rounded-lg bg-[#182229]/90 text-xs text-[#8696A0] text-center">
                      {msg.content}
                    </span>
                  </div>
                </React.Fragment>
              );
            }

            const isOutgoing = msg.senderId === currentUser.id;
            const showSenderName =
              (conversation.type === 'group' || conversation.type === 'channel') &&
              !isOutgoing &&
              (!prevMsg || prevMsg.senderId !== msg.senderId || prevMsg.type === 'system');
            const msgReactions = !msg.deletedForEveryone ? msg.reactions || [] : [];
            const hasReactions = msgReactions.length > 0;
            const reactionEmojiList: { emoji: string; count: number }[] = [];
            if (hasReactions) {
              const counts = new Map<string, number>();
              for (const r of msgReactions) {
                counts.set(r.emoji, (counts.get(r.emoji) || 0) + 1);
              }
              for (const [emoji, count] of counts.entries()) {
                reactionEmojiList.push({ emoji, count });
              }
            }
            const myReactionEmoji = msgReactions.find(
              (r) => r.userId === currentUser.id
            )?.emoji;

            const isSelected = selectedMsgIds.has(msg.id);

            return (
              <React.Fragment key={msg.id}>
                {showDateChip && (
                  <div className="flex justify-center my-3">
                    <span className="px-3 py-1 rounded-lg bg-[#182229] text-[11px] font-medium text-[#8696A0]">
                      {formatDateHeading(msg.createdAt)}
                    </span>
                  </div>
                )}

                <div
                  id={`msg-${msg.id}`}
                  onClick={selectionMode ? () => toggleSelectMessage(msg.id) : undefined}
                  className={`flex items-center gap-2.5 ${
                    hasReactions ? 'mb-3.5' : ''
                  } group transition-all rounded-xl ${
                    selectionMode
                      ? `px-1.5 py-0.5 cursor-pointer ${
                          isSelected ? 'bg-[#00A884]/12' : 'hover:bg-white/[0.03]'
                        }`
                      : ''
                  }`}
                >
                  {selectionMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectMessage(msg.id);
                      }}
                      aria-label={isSelected ? 'Deselect message' : 'Select message'}
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#00A884] border-[#00A884] text-[#111B21]'
                          : 'border-[#8696A0]/70 bg-[#111B21]/65 hover:border-[#00A884]'
                      }`}
                    >
                      {isSelected && <Check size={13} strokeWidth={2.75} />}
                    </button>
                  )}

                  <div
                    className={`flex-1 flex ${
                      isOutgoing ? 'justify-end' : 'justify-start'
                    } min-w-0 ${selectionMode ? 'pointer-events-none select-none' : ''}`}
                  >
                  <div
                    className={`relative max-w-[84%] sm:max-w-[70%] lg:max-w-[62%] rounded-2xl px-3 py-2 shadow-sm transition-colors ${
                      isOutgoing
                        ? 'rounded-tr-sm'
                        : 'bg-[#202C33] text-[#E9EDEF] rounded-tl-sm'
                    }`}
                    style={
                      isOutgoing
                        ? {
                            backgroundColor: outgoingBubbleColor,
                            color: outgoingTextColor,
                          }
                        : undefined
                    }
                  >
                    {/* Dropdown Menu Trigger */}
                    {!msg.deletedForEveryone && !selectionMode && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMsgMenu((cur) => (cur === msg.id ? null : msg.id));
                        }}
                        aria-label="Message options"
                        className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10 cursor-pointer ${
                          isOutgoing
                            ? ''
                            : 'bg-[#202C33]/90 text-[#E9EDEF]'
                        }`}
                        style={
                          isOutgoing
                            ? {
                                backgroundColor: outgoingBubbleColor,
                                color: outgoingTextColor,
                              }
                            : undefined
                        }
                      >
                        <ChevronDown size={15} />
                      </button>
                    )}

                    {/* Message Context Popover */}
                    {activeMsgMenu === msg.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute top-8 ${
                          isOutgoing ? 'right-0' : 'left-0'
                        } w-48 bg-[#233138] border border-[#2A3942] rounded-xl shadow-2xl py-1 z-30`}
                      >
                        {isOutgoing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMsgMenu(null);
                                setInfoMsg(msg);
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Info size={14} className="text-[#8696A0]" />
                              Message info
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(null);
                                setReplyTo(msg);
                                if (text) persistDraft(text, msg);
                                setActiveMsgMenu(null);
                                textareaRef.current?.focus();
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Reply size={14} className="text-[#8696A0]" />
                              Reply
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMsgMenu(null);
                                setReactPickerMsg(msg);
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <SmilePlus size={14} className="text-[#00A884]" />
                              React
                            </button>
                            {msg.type === 'text' && (
                              <button
                                type="button"
                                disabled={msg.deliveryStatus === 'read'}
                                title={
                                  msg.deliveryStatus === 'read'
                                    ? 'Cannot edit after message is seen'
                                    : 'Edit message'
                                }
                                onClick={() => {
                                  if (msg.deliveryStatus === 'read') return;
                                  setReplyTo(null);
                                  setEditingMsg(msg);
                                  setText(msg.content || '');
                                  setActiveMsgMenu(null);
                                  window.setTimeout(() => textareaRef.current?.focus(), 20);
                                }}
                                className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between gap-2 ${
                                  msg.deliveryStatus === 'read'
                                    ? 'text-[#8696A0]/50 cursor-not-allowed'
                                    : 'text-[#E9EDEF] hover:bg-[#111B21]/60 cursor-pointer'
                                }`}
                              >
                                <span className="flex items-center gap-2.5">
                                  <Pencil size={14} className="text-[#8696A0]" />
                                  Edit
                                </span>
                                {msg.deliveryStatus === 'read' && (
                                  <span className="text-[10px] text-[#8696A0]/60">Seen</span>
                                )}
                              </button>
                            )}
                            {msg.type === 'text' && msg.content && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(msg)}
                                className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                              >
                                <Copy size={14} className="text-[#8696A0]" />
                                {copiedId === msg.id ? 'Copied' : 'Copy'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => enterSelectionMode(msg.id)}
                              className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <CheckSquare size={14} className="text-[#8696A0]" />
                              Select
                            </button>
                            <div className="my-1 border-t border-[#2A3942]" />
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMsgMenu(null);
                                onDeleteMessage(msg.id, 'me');
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs text-red-300 hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Trash2 size={14} />
                              Delete for me
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMsgMenu(null);
                                onDeleteMessage(msg.id, 'everyone');
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs text-red-400 hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Trash2 size={14} />
                              Delete for everyone
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMsgMenu(null);
                                setReactPickerMsg(msg);
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <SmilePlus size={14} className="text-[#00A884]" />
                              React
                            </button>
                            {!(conversation.type === 'channel' && !currentUser.isAdmin) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsg(null);
                                  setReplyTo(msg);
                                  if (text) persistDraft(text, msg);
                                  setActiveMsgMenu(null);
                                  textareaRef.current?.focus();
                                }}
                                className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                              >
                                <Reply size={14} className="text-[#8696A0]" />
                                Reply
                              </button>
                            )}
                            {(msg.type === 'image' ||
                              msg.type === 'video' ||
                              msg.type === 'document') &&
                              !msg.isViewOnce &&
                              msg.media && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveMsgMenu(null);
                                    handleDownloadDocument(
                                      msg.media!.url,
                                      msg.media!.originalName
                                    );
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                                >
                                  <Download size={14} className="text-[#8696A0]" />
                                  Download
                                </button>
                              )}
                            {msg.type === 'text' && msg.content && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(msg)}
                                className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                              >
                                <Copy size={14} className="text-[#8696A0]" />
                                {copiedId === msg.id ? 'Copied' : 'Copy'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => enterSelectionMode(msg.id)}
                              className="w-full px-3.5 py-2 text-left text-xs text-[#E9EDEF] hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <CheckSquare size={14} className="text-[#8696A0]" />
                              Select
                            </button>
                            <div className="my-1 border-t border-[#2A3942]" />
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMsgMenu(null);
                                onDeleteMessage(msg.id, 'me');
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs text-red-300 hover:bg-[#111B21]/60 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Trash2 size={14} />
                              Delete for me
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {/* Sender name in groups & channels */}
                    {showSenderName && (
                      <div className="flex items-center gap-1 mb-1">
                        <p className="text-xs font-semibold text-[#00A884] truncate">
                          {msg.senderName}
                        </p>
                        {msg.senderIsVerified && <VerifiedBadge size={12} />}
                      </div>
                    )}

                    {/* Forwarded label */}
                    {msg.isForwarded && !msg.deletedForEveryone && (
                      <p className="text-[11px] italic text-[#8696A0] flex items-center gap-1 mb-1">
                        <Forward size={12} /> Forwarded
                      </p>
                    )}

                    {/* Status Reply / Reaction Quote */}
                    {msg.storyReply && !msg.deletedForEveryone && (
                      <div className="mb-1.5 px-2.5 py-2 rounded-lg bg-[#111B21]/50 border-l-2 border-[#00A884] flex items-center justify-between gap-2.5 min-w-[180px]">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <CircleDot size={11} className="text-[#00A884] shrink-0" />
                            <p className="text-[11px] font-semibold text-[#00A884] truncate">
                              {msg.storyReply.authorId === currentUser.id
                                ? 'Your status'
                                : `${msg.storyReply.authorName} · Status`}
                            </p>
                          </div>
                          <p className="text-xs text-[#AEBAC1] truncate mt-0.5">
                            {msg.storyReply.type === 'text'
                              ? msg.storyReply.textContent
                              : msg.storyReply.caption ||
                                (msg.storyReply.type === 'video' ? 'Video status' : 'Photo status')}
                          </p>
                        </div>
                        {msg.storyReply.type === 'text' ? (
                          <div
                            className="w-9 h-9 rounded-lg flex items-center justify-center text-[9px] font-semibold text-white p-1 text-center overflow-hidden shrink-0"
                            style={{
                              backgroundColor: msg.storyReply.backgroundColor || '#005C4B',
                            }}
                          >
                            <span className="line-clamp-2 leading-tight">
                              {msg.storyReply.textContent}
                            </span>
                          </div>
                        ) : (
                          <StoryReplyThumb
                            mediaUrl={msg.storyReply.mediaUrl}
                            thumbUrl={msg.storyReply.thumbUrl}
                            type={msg.storyReply.type}
                          />
                        )}
                      </div>
                    )}

                    {/* Reply quote */}
                    {msg.replyTo && !msg.deletedForEveryone && (
                      <button
                        type="button"
                        onClick={() => scrollToMessage(msg.replyTo!.id)}
                        className="w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg bg-[#111B21]/45 hover:bg-[#111B21]/65 transition-colors cursor-pointer"
                      >
                        <p className="text-[11px] font-semibold text-[#00A884] truncate">
                          {msg.replyTo.senderId === currentUser.id
                            ? 'You'
                            : msg.replyTo.senderName}
                        </p>
                        <p className="text-xs text-[#8696A0] truncate">
                          {msg.replyTo.isViewOnce
                            ? 'View once media'
                            : msg.replyTo.content || msg.replyTo.type}
                        </p>
                      </button>
                    )}

                    {/* Deleted placeholder */}
                    {msg.deletedForEveryone ? (
                      <p className="text-sm italic text-[#8696A0] pr-14">
                        This message was deleted
                      </p>
                    ) : msg.isViewOnce ? (
                      /* VIEW ONCE BUBBLE */
                      <div className="py-1 pr-2">
                        {isOutgoing ? (
                          <div className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl bg-[#111B21]/30">
                            <CircleDot size={18} className="text-[#00A884] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#E9EDEF]">
                                {msg.type === 'video' ? 'Video' : 'Photo'}
                              </p>
                              <p className="text-[11px] text-[#8696A0]">
                                {msg.viewOnceOpenedByAny ? 'Opened' : 'View once · Sent'}
                              </p>
                            </div>
                          </div>
                        ) : msg.viewOnceOpenedByMe ? (
                          <div className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl bg-[#111B21]/35">
                            <CircleDot size={18} className="text-[#8696A0] shrink-0" />
                            <div>
                              <p className="text-sm text-[#8696A0] italic">Opened</p>
                              <p className="text-[11px] text-[#8696A0]/70">
                                View once media unavailable
                              </p>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenViewOnce(msg)}
                            className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#111B21]/50 hover:bg-[#111B21]/75 border border-[#00A884]/40 transition-colors cursor-pointer"
                          >
                            <span className="w-7 h-7 rounded-full border-2 border-dashed border-[#00A884] text-[#00A884] text-xs font-bold flex items-center justify-center shrink-0">
                              1
                            </span>
                            <div className="text-left">
                              <p className="text-sm font-medium text-[#E9EDEF]">
                                {msg.type === 'video' ? 'Video' : 'Photo'}
                              </p>
                              <p className="text-[11px] text-[#00A884]">Tap to view once</p>
                            </div>
                          </button>
                        )}
                      </div>
                    ) : (
                      /* STANDARD MEDIA / TEXT CONTENT */
                      <div className="space-y-1.5">
                        {msg.type === 'image' && msg.media && (
                          <button
                            type="button"
                            onClick={() => onOpenLightbox(msg)}
                            className="relative block rounded-xl overflow-hidden max-w-[280px] sm:max-w-[320px] cursor-pointer"
                          >
                            <AuthImage
                              src={msg.media.url}
                              thumbSrc={msg.media.thumbUrl}
                              width={msg.media.width}
                              height={msg.media.height}
                              alt={msg.media.originalName}
                              className="w-full max-h-72 object-cover rounded-xl"
                            />
                            {msg.media.isHd && (
                              <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-black/70 border border-white/25 text-[10px] font-bold tracking-wider text-white">
                                HD
                              </span>
                            )}
                          </button>
                        )}

                        {msg.type === 'video' && msg.media && (
                          <div className="rounded-xl overflow-hidden max-w-[300px] sm:max-w-[340px]">
                            <AuthVideo
                              src={msg.media.url}
                              posterSrc={msg.media.thumbUrl}
                              preload="metadata"
                              className="w-full max-h-72 rounded-xl bg-black"
                            />
                          </div>
                        )}

                        {msg.type === 'voice' && msg.media && (
                          <VoicePlayer
                            src={msg.media.url}
                            durationMs={msg.media.durationMs}
                            waveform={msg.media.waveform}
                            isOutgoing={isOutgoing}
                            voiceHeard={
                              isOutgoing
                                ? Boolean(msg.voiceHeard)
                                : Boolean(msg.voiceHeardByMe)
                            }
                            isDelivered={
                              isOutgoing ? msg.deliveryStatus !== 'sent' : true
                            }
                            outgoingBubbleColor={outgoingBubbleColor}
                            outgoingTextColor={outgoingTextColor}
                            onPlayStart={() => handlePlayVoice(msg)}
                          />
                        )}

                        {msg.type === 'document' && msg.media && (
                          <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#111B21]/40 min-w-[220px]">
                            <div className="w-10 h-10 rounded-lg bg-[#00A884]/20 text-[#00A884] flex items-center justify-center shrink-0">
                              <FileText size={20} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-[#E9EDEF] truncate">
                                {msg.media.originalName}
                              </p>
                              <p className="text-[11px] text-[#8696A0] tabular-nums">
                                {formatFileSize(msg.media.sizeBytes)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handleDownloadDocument(msg.media!.url, msg.media!.originalName)
                              }
                              aria-label="Download document"
                              className="w-8 h-8 rounded-full hover:bg-[#2A3942] flex items-center justify-center text-[#E9EDEF] shrink-0 cursor-pointer"
                            >
                              <Download size={16} />
                            </button>
                          </div>
                        )}

                        {msg.type === 'poll' && msg.poll && (() => {
                          const poll = msg.poll;
                          const endMs = poll.endsAt ? new Date(poll.endsAt).getTime() : null;
                          const isPollEnded =
                            poll.isEnded || (endMs !== null && nowMs >= endMs);
                          const maxVotes = Math.max(
                            ...poll.options.map((o) => o.voteCount),
                            1
                          );

                          let endLabel: string | null = null;
                          if (endMs !== null) {
                            if (isPollEnded) {
                              endLabel = 'Poll ended';
                            } else {
                              const diffMin = Math.max(
                                1,
                                Math.ceil((endMs - nowMs) / 60000)
                              );
                              if (diffMin < 60) {
                                endLabel = `Ends in ${diffMin}m`;
                              } else if (diffMin < 24 * 60) {
                                const hrs = Math.floor(diffMin / 60);
                                const remMin = diffMin % 60;
                                endLabel =
                                  remMin > 0
                                    ? `Ends in ${hrs}h ${remMin}m`
                                    : `Ends in ${hrs}h`;
                              } else {
                                endLabel = `Ends ${new Date(endMs).toLocaleDateString([], {
                                  month: 'short',
                                  day: 'numeric',
                                })}`;
                              }
                            }
                          }

                          return (
                            <div className="min-w-[235px] sm:min-w-[270px] space-y-2.5 pr-2">
                              <div>
                                <p className="text-[15px] font-semibold leading-snug pr-5 break-words">
                                  {poll.question}
                                </p>
                                <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px]">
                                  <span
                                    className="text-[#8696A0]"
                                    style={
                                      isOutgoing
                                        ? { color: outgoingMutedTextColor }
                                        : undefined
                                    }
                                  >
                                    {poll.allowMultiple
                                      ? 'Select one or more'
                                      : 'Select one'}
                                  </span>
                                  {endLabel && (
                                    <span
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                                        isPollEnded
                                          ? 'bg-red-500/20 text-red-200 border border-red-400/30'
                                          : 'bg-black/20 text-[#00A884]'
                                      }`}
                                    >
                                      <Clock size={10} />
                                      {endLabel}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="space-y-2.5">
                                {poll.options.map((opt) => {
                                  const barPct =
                                    opt.voteCount > 0
                                      ? Math.max(8, Math.round((opt.voteCount / maxVotes) * 100))
                                      : 0;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      disabled={isPollEnded || votingPollId === poll.id}
                                      onClick={() => handleVotePoll(msg, opt.id)}
                                      className={`w-full text-left space-y-1.5 group/opt ${
                                        isPollEnded
                                          ? 'opacity-80 cursor-not-allowed'
                                          : 'cursor-pointer'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5">
                                        <span
                                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                                            opt.votedByMe
                                              ? 'bg-[#00A884] border-[#00A884] text-[#111B21]'
                                              : 'border-[#8696A0]/80 group-hover/opt:border-[#00A884]'
                                          }`}
                                        >
                                          {opt.votedByMe && (
                                            <Check size={12} strokeWidth={3} />
                                          )}
                                        </span>
                                        <span className="flex-1 text-[13.5px] font-medium leading-snug break-words">
                                          {opt.text}
                                        </span>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          {opt.voters.length > 0 && (
                                            <div className="flex -space-x-1.5">
                                              {opt.voters.slice(0, 2).map((v) => (
                                                <div
                                                  key={v.userId}
                                                  className="rounded-full ring-1 ring-[#111B21]"
                                                >
                                                  <UserAvatar
                                                    src={v.avatarUrl}
                                                    name={v.userName}
                                                    size={18}
                                                  />
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                          <span
                                            className="text-xs font-semibold tabular-nums min-w-[14px] text-right"
                                            style={
                                              isOutgoing
                                                ? { color: outgoingMutedTextColor }
                                                : undefined
                                            }
                                          >
                                            {opt.voteCount}
                                          </span>
                                        </div>
                                      </div>

                                      <div className="pl-7">
                                        <div className="h-1.5 w-full rounded-full bg-black/25 overflow-hidden">
                                          <div
                                            className="h-full rounded-full bg-[#00A884] transition-all duration-300"
                                            style={{ width: `${barPct}%` }}
                                          />
                                        </div>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>

                              <button
                                type="button"
                                onClick={() => setPollVotesMsgId(msg.id)}
                                className="w-full pt-2 border-t border-white/15 text-center text-xs font-semibold text-[#00A884] hover:underline cursor-pointer"
                              >
                                View votes
                              </button>
                            </div>
                          );
                        })()}

                        {msg.content && msg.type !== 'poll' && (
                          <p
                            className={`${
                              msg.storyReply?.isReaction
                                ? 'text-2xl leading-none py-0.5 pr-6'
                                : 'text-[14.5px] leading-relaxed whitespace-pre-wrap break-words pr-6'
                            }`}
                          >
                            {msg.content}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Timestamp + Delivery/Read Indicators */}
                    <div className="flex items-center justify-end gap-1 mt-1">
                      {msg.editedAt && !msg.deletedForEveryone && (
                        <span
                          className="text-[10px] mr-0.5 text-[#8696A0]"
                          style={
                            isOutgoing ? { color: outgoingMutedTextColor } : undefined
                          }
                        >
                          Edited
                        </span>
                      )}
                      <span
                        className="text-[10.5px] tabular-nums text-[#8696A0]"
                        style={
                          isOutgoing ? { color: outgoingMutedTextColor } : undefined
                        }
                      >
                        {formatMessageTime(msg.createdAt)}
                      </span>
                      {isOutgoing && !msg.deletedForEveryone && (
                        <span>
                          {msg.deliveryStatus === 'read' ? (
                            <CheckCheck size={14} className="text-[#53BDEB]" />
                          ) : msg.deliveryStatus === 'delivered' ? (
                            <CheckCheck size={14} className="text-[#00A884]" />
                          ) : (
                            <Check
                              size={14}
                              className="text-[#8696A0]"
                              style={{ color: outgoingMutedTextColor }}
                            />
                          )}
                        </span>
                      )}
                    </div>

                    {/* WhatsApp-style Floating Reaction Pill */}
                    {hasReactions && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReactionFilterEmoji('all');
                          setReactionDetailMsgId(msg.id);
                        }}
                        aria-label="View message reactions"
                        className={`absolute -bottom-3.5 ${
                          isOutgoing ? 'right-2.5' : 'left-2.5'
                        } z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#202C33] hover:bg-[#2A3942] border ${
                          myReactionEmoji
                            ? 'border-[#00A884]/70'
                            : 'border-[#2A3942]'
                        } shadow-md transition-transform active:scale-95 cursor-pointer`}
                      >
                        <span className="flex items-center gap-0.5 text-[13px] leading-none">
                          {reactionEmojiList.slice(0, 4).map((r) => (
                            <span key={r.emoji}>{r.emoji}</span>
                          ))}
                        </span>
                        {msgReactions.length > 1 && (
                          <span className="text-[11px] font-semibold text-[#AEBAC1] tabular-nums ml-0.5">
                            {msgReactions.length}
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}

        <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Pending Attachment Preview Overlay */}
      {pendingFile && (
        <div className="bg-[#111B21] border-t border-[#2A3942] p-4 space-y-3 z-20">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-semibold text-[#E9EDEF] truncate block">
                Send {pendingFile.type}: {pendingFile.file.name}
              </span>
              {pendingFile.type === 'image' && photoDims && (
                <span className="text-[11px] text-[#8696A0] tabular-nums">
                  {isHdPhoto
                    ? (() => {
                        const hdDims = getEstimatedHdDimensions(photoDims) || photoDims;
                        return `HD Quality · ${hdDims.width} × ${hdDims.height}`;
                      })()
                    : `Standard · ${photoDims.width} × ${photoDims.height}`}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                if (pendingFile.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
                setPendingFile(null);
                setIsHdPhoto(false);
                setPhotoDims(null);
              }}
              className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </div>

          <div className="relative flex justify-center bg-[#0B141A] rounded-xl p-3 max-h-56 overflow-hidden">
            {pendingFile.type === 'image' && pendingFile.previewUrl ? (
              <>
                <img
                  src={pendingFile.previewUrl}
                  alt="Attachment preview"
                  className="max-h-48 rounded-lg object-contain transition-[filter]"
                  style={isHdPhoto ? { filter: 'contrast(1.04) saturate(1.04)' } : undefined}
                />
                {isHdPhoto && (
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-[#00A884] text-[#111B21] text-[10px] font-bold tracking-wider shadow-md">
                    HD ON
                  </span>
                )}
              </>
            ) : pendingFile.type === 'video' && pendingFile.previewUrl ? (
              <video
                src={pendingFile.previewUrl}
                controls
                className="max-h-48 rounded-lg"
              />
            ) : (
              <div className="flex items-center gap-3 py-4 text-[#E9EDEF]">
                <FileText size={28} className="text-[#00A884]" />
                <div>
                  <p className="text-sm font-medium">{pendingFile.file.name}</p>
                  <p className="text-xs text-[#8696A0]">
                    {formatFileSize(pendingFile.file.size)}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            {pendingFile.type === 'image' && (
              <button
                type="button"
                onClick={() => setIsHdPhoto((v) => !v)}
                aria-pressed={isHdPhoto}
                title="Make photo HD and send"
                className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer ${
                  isHdPhoto
                    ? 'bg-[#00A884]/20 border-[#00A884] text-[#00A884]'
                    : 'bg-[#202C33] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                <span className="px-1 py-0.2 rounded border border-current text-[10px] font-extrabold leading-tight">
                  HD
                </span>
                {isHdPhoto ? 'HD' : 'Make HD'}
              </button>
            )}

            {(pendingFile.type === 'image' || pendingFile.type === 'video') && (
              <button
                type="button"
                onClick={() => setIsViewOnce((v) => !v)}
                title="Toggle View Once"
                className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer ${
                  isViewOnce
                    ? 'bg-[#00A884]/20 border-[#00A884] text-[#00A884]'
                    : 'bg-[#202C33] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                <span className="w-4 h-4 rounded-full border border-current flex items-center justify-center text-[10px] font-bold">
                  1
                </span>
                View once
              </button>
            )}

            <input
              type="text"
              value={attachmentCaption}
              onChange={(e) => setAttachmentCaption(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSendAttachment();
                }
              }}
              placeholder={isViewOnce ? 'View once media (caption optional)' : 'Add a caption...'}
              className="flex-1 min-w-[140px] px-3.5 py-2 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
            />

            <button
              type="button"
              onClick={handleSendAttachment}
              disabled={sending}
              className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] font-semibold text-sm flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Send size={16} />
              {sending
                ? isHdPhoto
                  ? 'Sending HD...'
                  : 'Sending...'
                : isHdPhoto
                ? 'Send HD'
                : 'Send'}
            </button>
          </div>
        </div>
      )}

      {/* Edit Message Banner */}
      {!selectionMode && editingMsg && !pendingFile && (
        <div className="px-4 py-2 bg-[#111B21] border-t border-[#2A3942] flex items-center justify-between gap-3 z-10">
          <div className="min-w-0 flex-1 px-3 py-1.5 rounded-lg bg-[#202C33]">
            <p className="text-xs font-semibold text-[#00A884] flex items-center gap-1.5">
              <Pencil size={12} />
              Editing message
            </p>
            <p className="text-xs text-[#8696A0] truncate">{editingMsg.content}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingMsg(null);
              setText(draftRef.current?.text || '');
            }}
            aria-label="Cancel edit"
            className="p-1.5 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
      )}

      {/* Reply Banner */}
      {!selectionMode && replyTo && !editingMsg && !pendingFile && (
        <div className="px-4 py-2 bg-[#111B21] border-t border-[#2A3942] flex items-center justify-between gap-3 z-10">
          <div className="min-w-0 flex-1 px-3 py-1.5 rounded-lg bg-[#202C33]">
            <p className="text-xs font-semibold text-[#00A884]">
              Replying to {replyTo.senderId === currentUser.id ? 'yourself' : replyTo.senderName}
            </p>
            <p className="text-xs text-[#8696A0] truncate">
              {replyTo.isViewOnce
                ? 'View once media'
                : replyTo.content || replyTo.type}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setReplyTo(null);
              if (!editingMsg && text) persistDraft(text, null);
            }}
            aria-label="Cancel reply"
            className="p-1.5 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
      )}

      {/* Send Error Banner */}
      {sendError && (
        <div className="px-4 py-2 bg-red-500/15 border-t border-red-500/30 flex items-center justify-between text-xs text-red-300">
          <span>{sendError}</span>
          <button
            type="button"
            onClick={() => setSendError(null)}
            className="text-red-200 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Bottom Composer or Selection Action Bar */}
      <footer className="px-3 sm:px-4 py-2.5 bg-[#202C33] border-t border-[#2A3942]/60 shrink-0 relative z-20">
        {selectionMode ? (
          <div className="flex items-center justify-between gap-2 min-h-[40px]">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={exitSelectionMode}
                aria-label="Cancel selection"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] cursor-pointer shrink-0"
              >
                <X size={20} />
              </button>
              <span className="text-sm font-semibold text-[#E9EDEF] tabular-nums truncate">
                {selectedMsgs.length} selected
              </span>
              {selectableMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const allSelected = selectableMessages.every((m) =>
                      selectedMsgIds.has(m.id)
                    );
                    if (allSelected) {
                      setSelectedMsgIds(new Set());
                    } else {
                      setSelectedMsgIds(new Set(selectableMessages.map((m) => m.id)));
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#111B21] hover:bg-[#2A3942] text-xs font-medium text-[#AEBAC1] hover:text-[#E9EDEF] cursor-pointer shrink-0"
                >
                  {selectableMessages.every((m) => selectedMsgIds.has(m.id))
                    ? 'Clear'
                    : 'Select all'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleBulkShare}
                disabled={shareableSelectedMsgs.length === 0}
                title={
                  selectedMsgs.length > 0 && shareableSelectedMsgs.length === 0
                    ? 'Selected messages cannot be shared'
                    : 'Share selected messages'
                }
                className="px-3.5 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-45 disabled:cursor-not-allowed text-[#111B21] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 size={15} />
                Share
              </button>
              <button
                type="button"
                onClick={() => setShowBulkDeleteConfirm(true)}
                disabled={selectedMsgs.length === 0}
                className="px-3.5 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 disabled:opacity-45 disabled:cursor-not-allowed text-red-300 border border-red-500/30 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 size={15} />
                Delete
              </button>
            </div>
          </div>
        ) : conversation.type === 'channel' && !currentUser.isAdmin ? (
          <div className="py-1.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0 text-xs text-[#8696A0]">
              <Radio size={15} className="text-[#00A884] shrink-0" />
              <span className="truncate">Only Conogram can post in this channel</span>
            </div>
            <button
              type="button"
              onClick={() =>
                conversation.channel?.isFollowed
                  ? onUnfollowChannel?.(conversation.id)
                  : onFollowChannel?.(conversation.id)
              }
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                conversation.channel?.isFollowed
                  ? 'bg-[#111B21] hover:bg-[#2A3942] text-[#E9EDEF] border border-[#2A3942]'
                  : 'bg-[#00A884] hover:bg-[#029475] text-[#111B21]'
              }`}
            >
              {conversation.channel?.isFollowed ? 'Following' : 'Follow channel'}
            </button>
          </div>
        ) : isBlockedChat ? (
          <div className="py-2 text-center text-xs text-[#8696A0]">
            {conversation.isBlockedByMe
              ? 'You blocked this contact. Unblock them in Contact info to send messages.'
              : 'You cannot send messages to this user.'}
          </div>
        ) : recordingVoice ? (
          <VoiceRecorderBar
            onCancel={() => setRecordingVoice(false)}
            onSend={handleSendVoice}
          />
        ) : (
          <div className="flex items-end gap-1.5 sm:gap-2 relative">
            {/* Emoji Picker Popover */}
            {showEmoji && (
              <div className="absolute bottom-14 left-0">
                <EmojiPicker
                  onSelect={(emoji) => {
                    setText((prev) => {
                      const next = prev + emoji;
                      if (!editingMsg) persistDraft(next);
                      return next;
                    });
                    textareaRef.current?.focus();
                  }}
                  onClose={() => setShowEmoji(false)}
                />
              </div>
            )}

            {/* Attachment Menu Popover */}
            {showAttachMenu && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setShowAttachMenu(false)}
                />
                <div className="absolute bottom-14 left-10 w-52 bg-[#233138] border border-[#2A3942] rounded-2xl shadow-2xl p-1.5 z-30">
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-[#111B21]/60 flex items-center gap-3 text-sm text-[#E9EDEF] cursor-pointer"
                  >
                    <ImageIcon size={18} className="text-[#00A884]" />
                    Photos &amp; Videos
                  </button>
                  <button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-[#111B21]/60 flex items-center gap-3 text-sm text-[#E9EDEF] cursor-pointer"
                  >
                    <FileText size={18} className="text-sky-400" />
                    Document
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowPollModal(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-[#111B21]/60 flex items-center gap-3 text-sm text-[#E9EDEF] cursor-pointer"
                  >
                    <BarChart3 size={18} className="text-amber-400" />
                    Poll
                  </button>
                </div>
              </>
            )}

            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,video/*"
              onChange={(e) => handleFilePicked(e, 'media')}
              className="hidden"
            />
            <input
              ref={docInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.json"
              onChange={(e) => handleFilePicked(e, 'document')}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(false);
                setShowEmoji((v) => !v);
              }}
              aria-label="Insert emoji"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] shrink-0 cursor-pointer"
            >
              <Smile size={21} />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowEmoji(false);
                setShowAttachMenu((v) => !v);
              }}
              aria-label="Attach file"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] shrink-0 cursor-pointer"
            >
              <Paperclip size={21} />
            </button>

            <div className="flex-1 bg-[#2A3942] rounded-2xl px-3.5 py-2 flex items-center">
              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                onChange={(e) => {
                  const val = e.target.value;
                  setText(val);
                  if (!editingMsg) {
                    persistDraft(val);
                  }
                  emitTyping(val.trim().length > 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendText();
                  }
                }}
                placeholder="Type a message"
                className="w-full max-h-28 bg-transparent text-sm text-[#E9EDEF] placeholder-[#8696A0] resize-none focus:outline-none leading-5"
              />
            </div>

            {text.trim().length > 0 ? (
              <button
                type="button"
                onClick={handleSendText}
                disabled={sending}
                aria-label={editingMsg ? 'Save edited message' : 'Send message'}
                className="w-10 h-10 rounded-full bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                {editingMsg ? <Check size={18} strokeWidth={2.5} /> : <Send size={18} />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setRecordingVoice(true)}
                aria-label="Record voice message"
                className="w-10 h-10 rounded-full bg-[#2A3942] hover:bg-[#374853] text-[#E9EDEF] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <Mic size={20} />
              </button>
            )}
          </div>
        )}
      </footer>

      {infoMsg && (
        <MessageInfoModal message={infoMsg} onClose={() => setInfoMsg(null)} />
      )}

      {/* Message Reaction Emoji Window */}
      {reactPickerMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReactPickerMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs sm:max-w-sm bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col items-center"
          >
            <div className="w-full px-4 py-3 border-b border-[#2A3942] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#E9EDEF]">React to message</p>
                <p className="text-[11px] text-[#8696A0] truncate">
                  {reactPickerMsg.senderId === currentUser.id
                    ? 'You'
                    : reactPickerMsg.senderName}
                  {reactPickerMsg.content
                    ? `: ${reactPickerMsg.content}`
                    : ` · ${reactPickerMsg.type}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReactPickerMsg(null)}
                aria-label="Close emoji window"
                className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Quick reaction strip */}
            <div className="w-full px-3 py-2.5 bg-[#182229] border-b border-[#2A3942] flex items-center justify-between gap-1">
              {QUICK_REACTION_EMOJIS.map((emoji) => {
                const isMine = reactPickerMsg.reactions?.some(
                  (r) => r.userId === currentUser.id && r.emoji === emoji
                );
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleReactToMessage(reactPickerMsg, emoji)}
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-xl transition-transform active:scale-90 cursor-pointer ${
                      isMine
                        ? 'bg-[#00A884]/25 ring-1 ring-[#00A884]'
                        : 'hover:bg-[#2A3942]'
                    }`}
                    title={isMine ? 'Tap to remove reaction' : `React with ${emoji}`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>

            {/* Full Emoji Window */}
            <div className="p-2 w-full flex justify-center">
              <EmojiPicker
                onSelect={(emoji) => handleReactToMessage(reactPickerMsg, emoji)}
                onClose={() => setReactPickerMsg(null)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Reaction Breakdown Modal */}
      {reactionDetailMsgId !== null && (() => {
        const targetMsg = messages.find((m) => m.id === reactionDetailMsgId);
        const list = targetMsg?.reactions || [];
        if (!targetMsg || list.length === 0) return null;

        const emojiCounts = new Map<string, number>();
        for (const r of list) {
          emojiCounts.set(r.emoji, (emojiCounts.get(r.emoji) || 0) + 1);
        }
        const filtered =
          reactionFilterEmoji === 'all'
            ? list
            : list.filter((r) => r.emoji === reactionFilterEmoji);

        return (
          <div
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setReactionDetailMsgId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm bg-[#202C33] border-t sm:border border-[#2A3942] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[65vh] flex flex-col"
            >
              <header className="px-4 py-3 border-b border-[#2A3942] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#E9EDEF] tabular-nums">
                  {list.length} {list.length === 1 ? 'reaction' : 'reactions'}
                </h3>
                <button
                  type="button"
                  onClick={() => setReactionDetailMsgId(null)}
                  className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                >
                  <X size={18} />
                </button>
              </header>

              <div className="px-3 py-2 border-b border-[#2A3942] flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setReactionFilterEmoji('all')}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer shrink-0 ${
                    reactionFilterEmoji === 'all'
                      ? 'bg-[#00A884]/20 text-[#00A884]'
                      : 'bg-[#111B21] text-[#8696A0] hover:text-[#E9EDEF]'
                  }`}
                >
                  All {list.length}
                </button>
                {Array.from(emojiCounts.entries()).map(([emoji, count]) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setReactionFilterEmoji(emoji)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0 ${
                      reactionFilterEmoji === emoji
                        ? 'bg-[#00A884]/20 text-[#00A884]'
                        : 'bg-[#111B21] text-[#8696A0] hover:text-[#E9EDEF]'
                    }`}
                  >
                    <span>{emoji}</span>
                    <span className="tabular-nums">{count}</span>
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[#2A3942]/50">
                {filtered.map((r) => {
                  const isMe = r.userId === currentUser.id;
                  return (
                    <button
                      key={`${r.userId}-${r.emoji}`}
                      type="button"
                      disabled={!isMe}
                      onClick={() => {
                        if (!isMe) return;
                        handleReactToMessage(targetMsg, r.emoji, true);
                        if (list.length <= 1) {
                          setReactionDetailMsgId(null);
                        }
                      }}
                      className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left ${
                        isMe ? 'hover:bg-[#111B21]/50 cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          src={r.avatarUrl}
                          name={isMe ? currentUser.fullName : r.userName}
                          size={36}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-medium text-[#E9EDEF] truncate">
                              {isMe ? 'You' : r.userName}
                            </p>
                            {!isMe && r.isVerified && <VerifiedBadge size={12} />}
                          </div>
                          {isMe && (
                            <p className="text-[11px] text-[#8696A0]">Tap to remove</p>
                          )}
                        </div>
                      </div>
                      <span className="text-xl shrink-0">{r.emoji}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Bulk Delete Confirmation Modal */}
      {showBulkDeleteConfirm && selectedMsgs.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !bulkDeleting && setShowBulkDeleteConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-bold text-[#E9EDEF]">
                Delete {selectedMsgs.length}{' '}
                {selectedMsgs.length === 1 ? 'message' : 'messages'}?
              </h3>
              <p className="text-xs text-[#8696A0] mt-1">
                {canDeleteAllForEveryone
                  ? 'Choose whether to remove them only from your view or delete them for everyone in this chat.'
                  : 'Selected messages will be removed from your chat view.'}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              {canDeleteAllForEveryone && (
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => handleBulkDelete('everyone')}
                  className="w-full px-4 py-2.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {bulkDeleting ? 'Deleting...' : 'Delete for everyone'}
                </button>
              )}
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => handleBulkDelete('me')}
                className="w-full px-4 py-2.5 rounded-xl bg-[#111B21] hover:bg-[#2A3942] text-red-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {bulkDeleting ? 'Deleting...' : 'Delete for me'}
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setShowBulkDeleteConfirm(false)}
                className="w-full px-4 py-2.5 rounded-xl bg-transparent hover:bg-[#2A3942]/60 text-[#8696A0] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Create Poll Modal */}
      {showPollModal && (
        <CreatePollModal
          conversationId={conversation.id}
          replyTo={replyTo}
          onClose={() => setShowPollModal(false)}
          onCreated={(createdMsg, updatedConv) => {
            setShowPollModal(false);
            setReplyTo(null);
            onMessageSent(createdMsg, updatedConv);
          }}
        />
      )}

      {/* Poll Votes Breakdown Modal */}
      {pollVotesMsgId !== null && (() => {
        const target = messages.find((m) => m.id === pollVotesMsgId);
        if (!target?.poll) return null;
        const ended =
          target.poll.isEnded ||
          (target.poll.endsAt
            ? nowMs >= new Date(target.poll.endsAt).getTime()
            : false);
        return (
          <PollVotesModal
            poll={target.poll}
            currentUserId={currentUser.id}
            isEnded={ended}
            onClose={() => setPollVotesMsgId(null)}
          />
        );
      })()}

      {/* Clear Chat Confirmation Modal */}
      {showClearChatConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !clearingChat && setShowClearChatConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-bold text-[#E9EDEF]">
                {conversation.type === 'channel'
                  ? 'Clear channel messages?'
                  : conversation.type === 'group'
                  ? 'Clear this group chat?'
                  : 'Clear this chat?'}
              </h3>
              <p className="text-xs text-[#8696A0] mt-1.5 leading-relaxed">
                Are you sure you want to clear all messages in{' '}
                <span className="text-[#E9EDEF] font-medium">{conversation.title}</span>? This will
                clear the conversation history from your view while keeping the chat open for new
                messages.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={clearingChat}
                onClick={() => setShowClearChatConfirm(false)}
                className="px-4 py-2 rounded-xl bg-[#111B21] hover:bg-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingChat}
                onClick={handleConfirmClearChat}
                className="px-4 py-2 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {clearingChat ? 'Clearing...' : 'Clear chat'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
