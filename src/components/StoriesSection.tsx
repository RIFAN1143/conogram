import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  SmilePlus,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { prepareMediaForUpload } from '../lib/imageHd';
import type {
  AuthUser,
  ChatMessage,
  ConversationSummary,
  StoryGroup,
  StoryItem,
  StoryViewerInfo,
} from '../types';
import { AuthImage, AuthVideo, UserAvatar, VerifiedBadge } from './ConogramLogo';
import { EmojiPicker } from './EmojiPicker';

const STORY_QUICK_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '🔥', '👍', '👏'];

function formatStoryTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMin = Math.floor((now.getTime() - date.getTime()) / 60000);
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (diffMin < 1) return `Just now, ${timeStr}`;
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago, ${timeStr}`;

  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isToday) return `Today, ${timeStr}`;

  return `Yesterday, ${timeStr}`;
}

const STORY_COLORS = [
  '#005C4B',
  '#1F2C34',
  '#1D4ED8',
  '#7C3AED',
  '#BE185D',
  '#B45309',
  '#0F766E',
  '#374151',
];

function SegmentedRingAvatar({
  src,
  name,
  count,
  unviewed,
  size = 50,
}: {
  src: string | null;
  name: string;
  count: number;
  unviewed: boolean;
  size?: number;
}) {
  const strokeColor = unviewed ? '#00A884' : '#536471';
  const radius = (size + 8) / 2 - 2;
  const cx = (size + 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const segments = Math.max(1, Math.min(12, count));
  const gap = segments > 1 ? 4 : 0;
  const dash = (circumference - segments * gap) / segments;

  return (
    <div
      className="relative shrink-0 flex items-center justify-center"
      style={{ width: size + 8, height: size + 8 }}
    >
      <svg
        width={size + 8}
        height={size + 8}
        className="absolute inset-0 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={cx}
          cy={cx}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={2.5}
          strokeDasharray={segments > 1 ? `${dash} ${gap}` : undefined}
          strokeLinecap="round"
        />
      </svg>
      <UserAvatar src={src} name={name} size={size} />
    </div>
  );
}

/* STORY COMPOSER MODAL */
export function StoryComposerModal({
  initialMode = 'media',
  onClose,
  onCreated,
}: {
  initialMode?: 'media' | 'text';
  onClose: () => void;
  onCreated: () => void;
}) {
  const [mode, setMode] = useState<'media' | 'text'>(initialMode);
  const [textContent, setTextContent] = useState('');
  const [bgColor, setBgColor] = useState(STORY_COLORS[0]);
  const [fontStyle, setFontStyle] = useState<'sans' | 'serif' | 'mono'>('sans');

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/') && !f.type.startsWith('video/')) {
      setError('Please choose an image or video file.');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(f);
    setPreviewUrl(URL.createObjectURL(f));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (posting) return;
    setError(null);

    if (mode === 'text') {
      if (!textContent.trim()) {
        setError('Type something to share as your status.');
        return;
      }
      setPosting(true);
      try {
        await apiFetch('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            type: 'text',
            textContent: textContent.trim(),
            backgroundColor: bgColor,
            fontStyle,
          }),
        });
        onCreated();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to post status.');
      } finally {
        setPosting(false);
      }
      return;
    }

    if (!file) {
      setError('Select a photo or video to share.');
      return;
    }

    setPosting(true);
    try {
      const kind = file.type.startsWith('video/') ? 'video' : 'image';
      const prepared = await prepareMediaForUpload(file, kind, false);
      const fd = new FormData();
      fd.append('file', prepared.file);
      if (prepared.thumbnail) fd.append('thumbnail', prepared.thumbnail);
      if (prepared.width) fd.append('width', String(prepared.width));
      if (prepared.height) fd.append('height', String(prepared.height));
      fd.append('scope', 'story');
      const uploadRes = await apiFetch<{ media: { id: number; mimeType: string } }>(
        '/api/media/upload',
        { method: 'POST', body: fd }
      );
      const storyType = uploadRes.media.mimeType.startsWith('video/') ? 'video' : 'image';
      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          type: storyType,
          mediaId: uploadRes.media.id,
          caption: caption.trim() || null,
        }),
      });
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post status.');
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <header className="px-5 py-3.5 border-b border-[#2A3942] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#E9EDEF]">Add status update</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        <div className="px-4 pt-3 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('media');
              setError(null);
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'media'
                ? 'bg-[#00A884]/20 text-[#00A884] border border-[#00A884]/40'
                : 'bg-[#111B21] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <Camera size={15} /> Photo / Video
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('text');
              setError(null);
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'text'
                ? 'bg-[#00A884]/20 text-[#00A884] border border-[#00A884]/40'
                : 'bg-[#111B21] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <Type size={15} /> Text status
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {error && (
            <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          )}

          {mode === 'text' ? (
            <>
              <div
                className="w-full h-64 rounded-2xl p-6 flex items-center justify-center text-center transition-colors"
                style={{ backgroundColor: bgColor }}
              >
                <textarea
                  rows={5}
                  maxLength={700}
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  placeholder="Type a status..."
                  className={`w-full bg-transparent text-white placeholder-white/60 text-center text-lg font-medium resize-none focus:outline-none ${
                    fontStyle === 'serif'
                      ? 'font-serif'
                      : fontStyle === 'mono'
                      ? 'font-mono'
                      : 'font-sans'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {STORY_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setBgColor(c)}
                      aria-label={`Select color ${c}`}
                      className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                        bgColor === c ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFontStyle((f) =>
                      f === 'sans' ? 'serif' : f === 'serif' ? 'mono' : 'sans'
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] cursor-pointer shrink-0"
                >
                  Font: {fontStyle}
                </button>
              </div>
            </>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                onChange={handleFileChange}
                className="hidden"
              />
              {previewUrl && file ? (
                <div className="relative rounded-2xl overflow-hidden bg-[#0B141A] flex items-center justify-center max-h-64">
                  {file.type.startsWith('video/') ? (
                    <video src={previewUrl} controls className="max-h-64 w-full" />
                  ) : (
                    <img
                      src={previewUrl}
                      alt="Story preview"
                      className="max-h-64 object-contain"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-black/70 text-xs text-white hover:bg-black cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-56 rounded-2xl border-2 border-dashed border-[#2A3942] hover:border-[#00A884] bg-[#111B21] flex flex-col items-center justify-center gap-2 text-[#8696A0] hover:text-[#E9EDEF] transition-colors cursor-pointer"
                >
                  <Camera size={32} className="text-[#00A884]" />
                  <span className="text-sm font-medium">Choose a photo or video</span>
                  <span className="text-xs text-[#8696A0]">Visible for 24 hours</span>
                </button>
              )}

              <input
                type="text"
                maxLength={300}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a caption (optional)..."
                className="w-full px-3.5 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
              />
            </>
          )}
        </div>

        <footer className="px-5 py-3.5 border-t border-[#2A3942] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={posting}
            className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Send size={14} />
            {posting ? 'Posting...' : 'Share status'}
          </button>
        </footer>
      </form>
    </div>
  );
}

/* FULL-SCREEN STORY VIEWER MODAL */
export function StoryViewerModal({
  stories,
  authorName,
  authorAvatar,
  authorVerified = false,
  isMine,
  initialIndex = 0,
  onClose,
  onStoryViewed,
  onStoryDeleted,
  onStoryReacted,
  onStatusMessageSent,
  onOpenChat,
}: {
  stories: StoryItem[];
  authorName: string;
  authorAvatar: string | null;
  authorVerified?: boolean;
  isMine: boolean;
  initialIndex?: number;
  onClose: () => void;
  onStoryViewed: (storyId: number) => void;
  onStoryDeleted: (storyId: number) => void;
  onStoryReacted?: (storyId: number, emoji: string) => void;
  onStatusMessageSent?: (msg: ChatMessage, conv: ConversationSummary) => void;
  onOpenChat?: (conversationId: number) => void;
}) {
  const [index, setIndex] = useState(
    Math.max(0, Math.min(initialIndex, Math.max(0, stories.length - 1)))
  );
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [viewers, setViewers] = useState<StoryViewerInfo[]>([]);
  const [loadingViewers, setLoadingViewers] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Reply & emoji reaction state
  const [replyText, setReplyText] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [showReactPopover, setShowReactPopover] = useState(false);
  const [showFullEmojiPicker, setShowFullEmojiPicker] = useState(false);
  const [reactingStory, setReactingStory] = useState(false);
  const [localReactions, setLocalReactions] = useState<Record<number, string>>({});
  const [replyFeedback, setReplyFeedback] = useState<{
    text: string;
    conversationId?: number;
  } | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);

  const currentStory = stories[index];
  const [mediaReady, setMediaReady] = useState<boolean>(
    () => !currentStory || currentStory.type === 'text' || !currentStory.mediaUrl
  );
  const [loadedStoryId, setLoadedStoryId] = useState<number | null>(() =>
    !currentStory || currentStory.type === 'text' || !currentStory.mediaUrl
      ? currentStory?.id ?? null
      : null
  );
  const [buffering, setBuffering] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const isInteractionPaused =
    paused ||
    showViewersSheet ||
    replyFocused ||
    replyText.trim().length > 0 ||
    showReactPopover;

  const isCurrentStoryLoaded =
    !currentStory ||
    currentStory.type === 'text' ||
    !currentStory.mediaUrl ||
    (mediaReady && loadedStoryId === currentStory.id);

  useEffect(() => {
    if (!currentStory) {
      onClose();
      return;
    }
    setProgress(0);
    setPaused(false);
    setBuffering(false);
    setReplyText('');
    setReplyFocused(false);
    setShowReactPopover(false);
    setShowFullEmojiPicker(false);
    setReplyError(null);
    const immediateReady = currentStory.type === 'text' || !currentStory.mediaUrl;
    setMediaReady(immediateReady);
    setLoadedStoryId(immediateReady ? currentStory.id : null);

    if (!isMine && !currentStory.viewedByMe) {
      apiFetch(`/api/stories/${currentStory.id}/view`, { method: 'POST' })
        .then(() => onStoryViewed(currentStory.id))
        .catch(() => {});
    }
    if (isMine) {
      setViewers(currentStory.viewers || []);
    }
  }, [currentStory?.id]);

  // Sync video playback with pause/interaction state
  useEffect(() => {
    if (!currentStory || currentStory.type !== 'video') return;
    const vid = videoRef.current;
    if (!vid) return;
    if (isInteractionPaused) {
      if (!vid.paused) vid.pause();
    } else if (isCurrentStoryLoaded && vid.paused && !vid.ended) {
      vid.play().catch(() => {});
    }
  }, [isInteractionPaused, isCurrentStoryLoaded, currentStory?.id]);

  // Auto-advance timer for text and image stories (only runs after loading finishes)
  useEffect(() => {
    if (!currentStory || isInteractionPaused || !isCurrentStoryLoaded) return;
    if (currentStory.type === 'video') return;

    const durationMs = 5500;
    const stepMs = 50;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = prev + (stepMs / durationMs) * 100;
        if (next >= 100) {
          if (index < stories.length - 1) {
            setIndex((i) => i + 1);
            return 0;
          } else {
            onClose();
            return 100;
          }
        }
        return next;
      });
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [
    currentStory?.id,
    isInteractionPaused,
    isCurrentStoryLoaded,
    index,
    stories.length,
  ]);

  const advanceToNextStory = () => {
    if (index < stories.length - 1) {
      setIndex((i) => i + 1);
      setProgress(0);
    } else {
      onClose();
    }
  };

  const openViewers = async () => {
    if (!currentStory || !isMine) return;
    setPaused(true);
    setShowViewersSheet(true);
    setLoadingViewers(true);
    try {
      const res = await apiFetch<{ viewers: StoryViewerInfo[] }>(
        `/api/stories/${currentStory.id}/viewers`
      );
      setViewers(res.viewers);
    } catch {
      setViewers(currentStory.viewers || []);
    } finally {
      setLoadingViewers(false);
    }
  };

  const handleDelete = async () => {
    if (!currentStory || deleting) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/stories/${currentStory.id}`, { method: 'DELETE' });
      onStoryDeleted(currentStory.id);
      if (stories.length <= 1) {
        onClose();
      } else {
        setIndex((i) => Math.max(0, i - 1));
      }
    } finally {
      setDeleting(false);
    }
  };

  const showTimedFeedback = (text: string, conversationId?: number) => {
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    setReplyFeedback({ text, conversationId });
    feedbackTimerRef.current = window.setTimeout(() => {
      setReplyFeedback(null);
    }, 4500);
  };

  const handleSendStatusReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!currentStory || !clean || sendingReply) return;
    setSendingReply(true);
    setReplyError(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: ChatMessage;
        conversation: ConversationSummary;
      }>(`/api/stories/${currentStory.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ content: clean }),
      });
      setReplyText('');
      setReplyFocused(false);
      onStatusMessageSent?.(res.message, res.conversation);
      showTimedFeedback('Reply sent to chat', res.conversation.id);
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleReactStatus = async (emoji: string) => {
    if (!currentStory || reactingStory) return;
    setReactingStory(true);
    setReplyError(null);
    setShowReactPopover(false);
    setShowFullEmojiPicker(false);
    try {
      const res = await apiFetch<{
        ok: boolean;
        storyId: number;
        myReaction: string;
        message: ChatMessage;
        conversation: ConversationSummary;
      }>(`/api/stories/${currentStory.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      setLocalReactions((prev) => ({ ...prev, [currentStory.id]: emoji }));
      onStoryReacted?.(currentStory.id, emoji);
      onStatusMessageSent?.(res.message, res.conversation);
      showTimedFeedback(`Reacted ${emoji} · Sent to chat`, res.conversation.id);
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Unable to react to status.');
    } finally {
      setReactingStory(false);
    }
  };

  if (!currentStory) return null;

  const activeMyReaction =
    localReactions[currentStory.id] ?? currentStory.myReaction ?? null;

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col select-none">
      {/* Segmented progress bars */}
      <div className="px-3 pt-3 pb-1 flex items-center gap-1.5 z-20 max-w-2xl w-full mx-auto">
        {stories.map((s, idx) => (
          <div
            key={s.id}
            className="flex-1 h-1 rounded-full bg-white/25 overflow-hidden"
          >
            <div
              className="h-full bg-[#00A884] transition-all duration-75"
              style={{
                width:
                  idx < index
                    ? '100%'
                    : idx === index
                    ? isCurrentStoryLoaded
                      ? `${progress}%`
                      : '0%'
                    : '0%',
              }}
            />
          </div>
        ))}
      </div>

      {/* Viewer Header */}
      <header className="px-4 py-2.5 flex items-center justify-between gap-3 z-20 max-w-2xl w-full mx-auto">
        <div className="flex items-center gap-3 min-w-0">
          <UserAvatar src={authorAvatar} name={authorName} size={38} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                {isMine ? 'My status' : authorName}
              </p>
              {authorVerified && <VerifiedBadge size={14} />}
            </div>
            <p className="text-[11px] text-white/70 tabular-nums">
              {!isCurrentStoryLoaded || buffering
                ? 'Loading...'
                : formatStoryTime(currentStory.createdAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!isCurrentStoryLoaded}
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? 'Play story' : 'Pause story'}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
          >
            {paused || !isCurrentStoryLoaded || buffering ? (
              <Play size={16} />
            ) : (
              <Pause size={16} />
            )}
          </button>
          {isMine && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              aria-label="Delete status"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-red-500/80 text-white flex items-center justify-center cursor-pointer"
            >
              <Trash2 size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close status viewer"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* Main Story Canvas */}
      <div className="flex-1 relative flex items-center justify-center p-4 overflow-hidden">
        {index > 0 && (
          <button
            type="button"
            onClick={() => {
              setIndex((i) => Math.max(0, i - 1));
              setProgress(0);
            }}
            aria-label="Previous status"
            className="hidden sm:flex absolute left-4 z-20 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-white items-center justify-center cursor-pointer"
          >
            <ChevronLeft size={22} />
          </button>
        )}
        {index < stories.length - 1 && (
          <button
            type="button"
            onClick={() => {
              setIndex((i) => Math.min(stories.length - 1, i + 1));
              setProgress(0);
            }}
            aria-label="Next status"
            className="hidden sm:flex absolute right-4 z-20 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-white items-center justify-center cursor-pointer"
          >
            <ChevronRight size={22} />
          </button>
        )}

        {/* Mobile left/right tap zones for non-video */}
        {currentStory.type !== 'video' && (
          <>
            <div
              onClick={() => {
                if (index > 0) {
                  setIndex((i) => i - 1);
                  setProgress(0);
                }
              }}
              className="absolute inset-y-0 left-0 w-1/3 z-10 sm:hidden"
            />
            <div
              onClick={() => {
                advanceToNextStory();
              }}
              className="absolute inset-y-0 right-0 w-1/3 z-10 sm:hidden"
            />
          </>
        )}

        <div className="max-w-lg w-full h-full flex flex-col items-center justify-center relative">
          {currentStory.type === 'text' ? (
            <div
              className="w-full max-h-[75vh] min-h-[340px] rounded-2xl p-8 flex items-center justify-center text-center shadow-2xl"
              style={{ backgroundColor: currentStory.backgroundColor || '#005C4B' }}
            >
              <p
                className={`text-white text-xl sm:text-2xl font-semibold leading-relaxed whitespace-pre-wrap break-words ${
                  currentStory.fontStyle === 'serif'
                    ? 'font-serif'
                    : currentStory.fontStyle === 'mono'
                    ? 'font-mono'
                    : 'font-sans'
                }`}
              >
                {currentStory.textContent}
              </p>
            </div>
          ) : currentStory.type === 'video' && currentStory.mediaUrl ? (
            <AuthVideo
              key={currentStory.id}
              src={currentStory.mediaUrl}
              posterSrc={currentStory.thumbUrl}
              preload="auto"
              videoRef={videoRef}
              autoPlay={!paused && !showViewersSheet}
              onLoadedData={() => {
                setMediaReady(true);
                setLoadedStoryId(currentStory.id);
                setBuffering(false);
              }}
              onWaiting={() => {
                setBuffering(true);
              }}
              onPlaying={() => {
                setMediaReady(true);
                setLoadedStoryId(currentStory.id);
                setBuffering(false);
                setPaused(false);
              }}
              onPause={() => {
                if (!videoRef.current?.ended) {
                  setPaused(true);
                }
              }}
              onTimeUpdate={(e) => {
                const vid = e.currentTarget;
                if (vid.duration && Number.isFinite(vid.duration)) {
                  setProgress(Math.min(100, (vid.currentTime / vid.duration) * 100));
                }
              }}
              onEnded={advanceToNextStory}
              onError={() => {
                setMediaReady(true);
                setLoadedStoryId(currentStory.id);
                setBuffering(false);
              }}
              className="max-h-[75vh] max-w-full rounded-xl"
            />
          ) : currentStory.mediaUrl ? (
            <AuthImage
              key={currentStory.id}
              src={currentStory.mediaUrl}
              thumbSrc={currentStory.thumbUrl}
              width={currentStory.width}
              height={currentStory.height}
              loading="eager"
              alt="Status photo"
              onLoad={() => {
                setMediaReady(true);
                setLoadedStoryId(currentStory.id);
              }}
              onError={() => {
                setMediaReady(true);
                setLoadedStoryId(currentStory.id);
              }}
              className="max-h-[75vh] max-w-full object-contain rounded-xl"
            />
          ) : null}

          {currentStory.caption && (
            <div className="mt-3 px-4 py-2 rounded-xl bg-black/65 text-sm text-white text-center max-w-md">
              {currentStory.caption}
            </div>
          )}
        </div>
      </div>

      {/* Bottom View Count Bar (Owner only) */}
      {isMine ? (
        <footer className="pb-5 pt-2 flex justify-center z-20">
          <button
            type="button"
            onClick={openViewers}
            className="px-4 py-2 rounded-full bg-[#202C33]/90 hover:bg-[#2A3942] border border-[#2A3942] text-sm font-medium text-[#E9EDEF] flex items-center gap-2 cursor-pointer shadow-lg"
          >
            <Eye size={16} className="text-[#00A884]" />
            <span className="tabular-nums">
              {currentStory.viewCount ?? viewers.length}{' '}
              {(currentStory.viewCount ?? viewers.length) === 1 ? 'view' : 'views'}
            </span>
            {(currentStory.reactionCount ?? 0) > 0 && (
              <span className="text-xs text-[#00A884] font-semibold tabular-nums">
                · {currentStory.reactionCount}{' '}
                {currentStory.reactionCount === 1 ? 'reaction' : 'reactions'}
              </span>
            )}
          </button>
        </footer>
      ) : (
        /* Bottom Reply & Emoji Reaction Bar (for friend statuses) */
        <footer className="pb-4 pt-2 px-3 z-30 max-w-2xl w-full mx-auto relative">
          {replyError && (
            <div className="mb-2 px-3 py-2 rounded-xl bg-red-500/20 border border-red-500/40 text-xs text-red-200 flex items-center justify-between gap-2">
              <span>{replyError}</span>
              <button
                type="button"
                onClick={() => setReplyError(null)}
                className="text-red-200 hover:text-white cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {replyFeedback && (
            <div className="mb-2 px-3.5 py-2 rounded-xl bg-[#202C33]/95 border border-[#00A884]/50 text-xs text-[#E9EDEF] flex items-center justify-between gap-3 shadow-lg">
              <span>{replyFeedback.text}</span>
              {replyFeedback.conversationId && onOpenChat && (
                <button
                  type="button"
                  onClick={() => {
                    const convId = replyFeedback.conversationId!;
                    onClose();
                    onOpenChat(convId);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  Open chat
                </button>
              )}
            </div>
          )}

          {showReactPopover && (
            <div className="mb-2.5 flex flex-col items-start gap-2">
              {showFullEmojiPicker && (
                <div className="shadow-2xl">
                  <EmojiPicker
                    onSelect={(emoji) => handleReactStatus(emoji)}
                    onClose={() => setShowFullEmojiPicker(false)}
                  />
                </div>
              )}
              <div className="px-2.5 py-1.5 rounded-full bg-[#202C33]/95 border border-[#2A3942] shadow-2xl flex items-center gap-1 flex-wrap">
                {STORY_QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    disabled={reactingStory}
                    onClick={() => handleReactStatus(emoji)}
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-xl transition-transform active:scale-90 cursor-pointer ${
                      activeMyReaction === emoji
                        ? 'bg-[#00A884]/25 ring-1 ring-[#00A884]'
                        : 'hover:bg-[#2A3942]'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowFullEmojiPicker((v) => !v)}
                  title="More emojis"
                  aria-label="More emojis"
                  className="w-8 h-8 rounded-full bg-[#111B21] hover:bg-[#2A3942] text-[#E9EDEF] flex items-center justify-center cursor-pointer"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={handleSendStatusReply}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              disabled={reactingStory}
              onClick={() => {
                setShowReactPopover((v) => !v);
                setShowFullEmojiPicker(false);
              }}
              aria-label="React to status"
              title="React with emoji"
              className={`w-11 h-11 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                showReactPopover || activeMyReaction
                  ? 'bg-[#00A884]/20 border-[#00A884]/60 text-[#00A884]'
                  : 'bg-[#202C33]/90 hover:bg-[#2A3942] border-[#2A3942] text-[#E9EDEF]'
              }`}
            >
              {activeMyReaction ? (
                <span className="text-xl leading-none">{activeMyReaction}</span>
              ) : (
                <SmilePlus size={20} />
              )}
            </button>

            <div className="flex-1 flex items-center gap-2 bg-[#202C33]/95 border border-[#2A3942] focus-within:border-[#00A884] rounded-full px-4 py-2">
              <input
                type="text"
                maxLength={1000}
                value={replyText}
                onFocus={() => setReplyFocused(true)}
                onBlur={() => setReplyFocused(false)}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={`Reply to ${authorName}...`}
                className="flex-1 bg-transparent text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={sendingReply || !replyText.trim()}
              aria-label="Send reply to chat"
              className="w-11 h-11 rounded-full bg-[#00A884] hover:bg-[#029475] disabled:opacity-45 text-[#111B21] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Send size={18} />
            </button>
          </form>
        </footer>
      )}

      {/* Viewer List Sheet */}
      {showViewersSheet && isMine && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setShowViewersSheet(false);
            setPaused(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-[#202C33] border-t sm:border border-[#2A3942] rounded-t-2xl sm:rounded-2xl max-h-[65vh] flex flex-col overflow-hidden"
          >
            <header className="px-5 py-3.5 bg-[#005C4B] flex items-center justify-between">
              <div className="flex items-center gap-2 text-white">
                <Eye size={18} />
                <span className="text-sm font-semibold tabular-nums">
                  Viewed by {viewers.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowViewersSheet(false);
                  setPaused(false);
                }}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </header>
            <div className="flex-1 overflow-y-auto divide-y divide-[#2A3942]/50">
              {loadingViewers ? (
                <div className="p-6 text-center text-xs text-[#8696A0]">
                  Loading viewers...
                </div>
              ) : viewers.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8696A0]">
                  No views yet.
                </div>
              ) : (
                viewers.map((v) => (
                  <div
                    key={v.viewerId}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        src={v.avatarUrl}
                        name={v.displayName}
                        size={40}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#E9EDEF] truncate">
                          {v.displayName}
                        </p>
                        <p className="text-xs text-[#8696A0] tabular-nums">
                          {formatStoryTime(v.viewedAt)}
                        </p>
                      </div>
                    </div>
                    {v.reactionEmoji && (
                      <span
                        className="text-xl shrink-0"
                        title={`Reacted ${v.reactionEmoji}`}
                      >
                        {v.reactionEmoji}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* STORIES SECTION LIST (IMAGE 5 LAYOUT IN CONOGRAM DARK THEME) */
interface StoriesSectionProps {
  currentUser: AuthUser;
  myStories: StoryItem[];
  contactUpdates: StoryGroup[];
  loading: boolean;
  searchQuery: string;
  onOpenComposer: (mode: 'media' | 'text') => void;
  onRefreshStories: () => void;
  onStoryViewedLocal: (storyId: number) => void;
  onStoryDeletedLocal: (storyId: number) => void;
  onStoryReactedLocal?: (storyId: number, emoji: string) => void;
  onStatusMessageSent?: (msg: ChatMessage, conv: ConversationSummary) => void;
  onOpenChatFromStory?: (conversationId: number) => void;
}

export function StoriesSection({
  currentUser,
  myStories,
  contactUpdates,
  loading,
  searchQuery,
  onOpenComposer,
  onRefreshStories,
  onStoryViewedLocal,
  onStoryDeletedLocal,
  onStoryReactedLocal,
  onStatusMessageSent,
  onOpenChatFromStory,
}: StoriesSectionProps) {
  const [viewerTarget, setViewerTarget] = useState<{
    stories: StoryItem[];
    authorName: string;
    authorAvatar: string | null;
    authorVerified?: boolean;
    isMine: boolean;
    initialIndex?: number;
  } | null>(null);
  const [showMyStatusList, setShowMyStatusList] = useState(false);

  const q = searchQuery.trim().toLowerCase();
  const filteredContacts = q
    ? contactUpdates.filter((g) => g.user.fullName.toLowerCase().includes(q))
    : contactUpdates;

  const recentUpdates = filteredContacts.filter((g) => g.hasUnviewed);
  const viewedUpdates = filteredContacts.filter((g) => !g.hasUnviewed);

  const latestMine = myStories[myStories.length - 1];
  const totalMyViews = myStories.reduce((acc, s) => acc + (s.viewCount || 0), 0);

  return (
    <div className="flex-1 flex flex-col relative overflow-hidden">
      <div className="flex-1 overflow-y-auto pb-24">
        {/* My status card (Image 5 top row) */}
        <div className="px-3.5 py-3 flex items-center justify-between gap-3 border-b border-[#202C33]">
          <button
            type="button"
            onClick={() => {
              if (myStories.length > 0) {
                setViewerTarget({
                  stories: myStories,
                  authorName: currentUser.fullName,
                  authorAvatar: currentUser.avatarUrl,
                  authorVerified: Boolean(currentUser.isVerified),
                  isMine: true,
                  initialIndex: 0,
                });
              } else {
                onOpenComposer('media');
              }
            }}
            className="flex items-center gap-3.5 flex-1 min-w-0 text-left cursor-pointer"
          >
            <div className="relative shrink-0">
              {myStories.length > 0 ? (
                <SegmentedRingAvatar
                  src={currentUser.avatarUrl}
                  name={currentUser.fullName}
                  count={myStories.length}
                  unviewed
                  size={50}
                />
              ) : (
                <div className="p-1">
                  <UserAvatar
                    src={currentUser.avatarUrl}
                    name={currentUser.fullName}
                    size={50}
                  />
                </div>
              )}
              {myStories.length === 0 && (
                <span className="absolute bottom-1 right-1 w-5 h-5 rounded-full bg-[#00A884] text-[#111B21] ring-2 ring-[#111B21] flex items-center justify-center">
                  <Plus size={13} strokeWidth={3} />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-[15px] font-semibold text-[#E9EDEF]">My status</p>
                {currentUser.isVerified && <VerifiedBadge size={14} />}
              </div>
              <p className="text-xs text-[#8696A0] truncate tabular-nums">
                {latestMine
                  ? `${formatStoryTime(latestMine.createdAt)} · ${totalMyViews} ${
                      totalMyViews === 1 ? 'view' : 'views'
                    }`
                  : 'Tap to add status update'}
              </p>
            </div>
          </button>

          {myStories.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMyStatusList((v) => !v)}
              title="Manage my status updates"
              aria-label="Manage my status updates"
              className="w-9 h-9 rounded-full hover:bg-[#202C33] text-[#00A884] flex items-center justify-center cursor-pointer shrink-0"
            >
              <MoreHorizontal size={20} />
            </button>
          )}
        </div>

        {/* Expandable My Status Items list (for inspecting individual views/deleting) */}
        {showMyStatusList && myStories.length > 0 && (
          <div className="bg-[#0B141A]/70 border-b border-[#2A3942] px-3.5 py-2 space-y-1.5">
            {myStories.map((s, idx) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2.5 py-1.5 px-2 rounded-xl hover:bg-[#202C33]"
              >
                <button
                  type="button"
                  onClick={() =>
                    setViewerTarget({
                      stories: myStories,
                      authorName: currentUser.fullName,
                      authorAvatar: currentUser.avatarUrl,
                      authorVerified: Boolean(currentUser.isVerified),
                      isMine: true,
                      initialIndex: idx,
                    })
                  }
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div
                    className="w-10 h-10 rounded-full overflow-hidden flex items-center justify-center shrink-0 text-[10px] font-semibold text-white"
                    style={{
                      backgroundColor:
                        s.type === 'text' ? s.backgroundColor || '#005C4B' : '#202C33',
                    }}
                  >
                    {s.type === 'text' ? (
                      <span className="truncate px-1">{s.textContent}</span>
                    ) : s.type === 'image' && s.mediaUrl ? (
                      <AuthImage
                        src={s.thumbUrl || s.mediaUrl}
                        alt="My story"
                        className="w-full h-full object-cover"
                      />
                    ) : s.type === 'video' && s.thumbUrl ? (
                      <AuthImage
                        src={s.thumbUrl}
                        alt="My video story"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>Video</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#E9EDEF] tabular-nums">
                      {s.viewCount ?? 0} {(s.viewCount ?? 0) === 1 ? 'view' : 'views'}
                    </p>
                    <p className="text-[11px] text-[#8696A0] tabular-nums truncate">
                      {formatStoryTime(s.createdAt)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/stories/${s.id}`, { method: 'DELETE' });
                    onStoryDeletedLocal(s.id);
                    onRefreshStories();
                  }}
                  aria-label="Delete status"
                  className="p-2 rounded-full text-[#8696A0] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}

        {loading && contactUpdates.length === 0 && myStories.length === 0 && (
          <div className="px-6 py-10 text-center text-xs text-[#8696A0]">
            Loading status updates...
          </div>
        )}

        {!loading && recentUpdates.length === 0 && viewedUpdates.length === 0 && (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#E9EDEF]">No recent status updates</p>
            <p className="text-xs text-[#8696A0] mt-1">
              Share a photo, video, or text status that disappears after 24 hours.
            </p>
          </div>
        )}

        {/* Recent updates */}
        {recentUpdates.length > 0 && (
          <div>
            <div className="px-4 pt-3 pb-1.5 text-xs font-semibold text-[#00A884]">
              Recent updates
            </div>
            {recentUpdates.map((group) => (
              <button
                key={group.user.id}
                type="button"
                onClick={() =>
                  setViewerTarget({
                    stories: group.stories,
                    authorName: group.user.fullName,
                    authorAvatar: group.user.avatarUrl,
                    authorVerified: Boolean(group.user.isVerified),
                    isMine: false,
                    initialIndex: Math.max(
                      0,
                      group.stories.findIndex((s) => !s.viewedByMe)
                    ),
                  })
                }
                className="w-full px-3.5 py-2.5 flex items-center gap-3.5 text-left hover:bg-[#202C33]/70 transition-colors border-b border-[#202C33]/50 cursor-pointer"
              >
                <SegmentedRingAvatar
                  src={group.user.avatarUrl}
                  name={group.user.fullName}
                  count={group.stories.length}
                  unviewed
                  size={50}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF] truncate">
                      {group.user.fullName}
                    </p>
                    {group.user.isVerified && <VerifiedBadge size={14} />}
                  </div>
                  <p className="text-xs text-[#8696A0] tabular-nums truncate mt-0.5">
                    {formatStoryTime(group.latestAt)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Viewed updates */}
        {viewedUpdates.length > 0 && (
          <div>
            <div className="px-4 pt-3 pb-1.5 text-xs font-semibold text-[#8696A0]">
              Viewed updates
            </div>
            {viewedUpdates.map((group) => (
              <button
                key={group.user.id}
                type="button"
                onClick={() =>
                  setViewerTarget({
                    stories: group.stories,
                    authorName: group.user.fullName,
                    authorAvatar: group.user.avatarUrl,
                    authorVerified: Boolean(group.user.isVerified),
                    isMine: false,
                    initialIndex: 0,
                  })
                }
                className="w-full px-3.5 py-2.5 flex items-center gap-3.5 text-left hover:bg-[#202C33]/70 transition-colors border-b border-[#202C33]/50 cursor-pointer"
              >
                <SegmentedRingAvatar
                  src={group.user.avatarUrl}
                  name={group.user.fullName}
                  count={group.stories.length}
                  unviewed={false}
                  size={50}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF] truncate">
                      {group.user.fullName}
                    </p>
                    {group.user.isVerified && <VerifiedBadge size={14} />}
                  </div>
                  <p className="text-xs text-[#8696A0] tabular-nums truncate mt-0.5">
                    {formatStoryTime(group.latestAt)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Floating Story Action Buttons (Text Pen + Camera FAB like Image 5) */}
      <div className="absolute bottom-4 right-4 flex flex-col items-center gap-3 z-10">
        <button
          type="button"
          onClick={() => onOpenComposer('text')}
          title="Post text status"
          aria-label="Post text status"
          className="w-11 h-11 rounded-full bg-[#233138] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] shadow-lg flex items-center justify-center transition-colors cursor-pointer"
        >
          <Pencil size={18} />
        </button>
        <button
          type="button"
          onClick={() => onOpenComposer('media')}
          title="Post photo or video status"
          aria-label="Post photo or video status"
          className="w-14 h-14 rounded-2xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] shadow-xl flex items-center justify-center transition-colors cursor-pointer"
        >
          <Camera size={24} />
        </button>
      </div>

      {viewerTarget && (
        <StoryViewerModal
          stories={viewerTarget.stories}
          authorName={viewerTarget.authorName}
          authorAvatar={viewerTarget.authorAvatar}
          authorVerified={viewerTarget.authorVerified}
          isMine={viewerTarget.isMine}
          initialIndex={viewerTarget.initialIndex}
          onClose={() => setViewerTarget(null)}
          onStoryViewed={(storyId) => {
            onStoryViewedLocal(storyId);
          }}
          onStoryDeleted={(storyId) => {
            onStoryDeletedLocal(storyId);
            onRefreshStories();
          }}
          onStoryReacted={(storyId, emoji) => {
            onStoryReactedLocal?.(storyId, emoji);
          }}
          onStatusMessageSent={onStatusMessageSent}
          onOpenChat={onOpenChatFromStory}
        />
      )}
    </div>
  );
}
