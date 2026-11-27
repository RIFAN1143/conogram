import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CircleDot,
  Image as ImageIcon,
  MessageSquare,
  Search,
  Send,
  Square,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  getEstimatedHdDimensions,
  getPhotoDimensions,
  prepareMediaForUpload,
  type PhotoDimensions,
} from '../lib/imageHd';
import type { ChatMessage, ConversationSummary } from '../types';
import { UserAvatar } from './ConogramLogo';

interface CameraActionModalProps {
  conversations: ConversationSummary[];
  onClose: () => void;
  onSentToChats: (
    results: { message: ChatMessage; conversation: ConversationSummary }[]
  ) => void;
  onSentToStory: () => void;
}

type ModalStep = 'choose' | 'camera-photo' | 'camera-video' | 'actions' | 'select-chat';

export function CameraActionModal({
  conversations,
  onClose,
  onSentToChats,
  onSentToStory,
}: CameraActionModalProps) {
  const [step, setStep] = useState<ModalStep>('choose');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<'image' | 'video'>('image');
  const [caption, setCaption] = useState('');
  const [isHdPhoto, setIsHdPhoto] = useState(false);
  const [photoDims, setPhotoDims] = useState<PhotoDimensions | null>(null);
  const [selectedConvIds, setSelectedConvIds] = useState<number[]>([]);
  const [chatSearch, setChatSearch] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const nativePhotoRef = useRef<HTMLInputElement>(null);
  const nativeVideoRef = useRef<HTMLInputElement>(null);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  const stopCameraStream = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const assignPickedFile = (picked: File) => {
    if (!picked.type.startsWith('image/') && !picked.type.startsWith('video/')) {
      setError('Please select a valid photo or video file.');
      return;
    }
    stopCameraStream();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const kind = picked.type.startsWith('video/') ? 'video' : 'image';
    setFile(picked);
    setMediaKind(kind);
    setPreviewUrl(URL.createObjectURL(picked));
    setIsHdPhoto(false);
    setPhotoDims(null);
    setError(null);
    setStep('actions');
    if (kind === 'image') {
      getPhotoDimensions(picked).then((dims) => {
        if (dims) setPhotoDims(dims);
      });
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    assignPickedFile(picked);
  };

  const startLiveCamera = async (mode: 'camera-photo' | 'camera-video') => {
    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (mode === 'camera-photo') nativePhotoRef.current?.click();
        else nativeVideoRef.current?.click();
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: mode === 'camera-video',
      });
      streamRef.current = stream;
      setStep(mode);
      window.setTimeout(() => {
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream;
        }
      }, 30);
    } catch {
      if (mode === 'camera-photo') nativePhotoRef.current?.click();
      else nativeVideoRef.current?.click();
    }
  };

  const handleCapturePhoto = () => {
    const videoEl = videoPreviewRef.current;
    if (!videoEl) return;
    const width = videoEl.videoWidth || 1280;
    const height = videoEl.videoHeight || 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError('Unable to capture photo.');
          return;
        }
        const captured = new File([blob], `conogram-photo-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        assignPickedFile(captured);
      },
      'image/jpeg',
      0.92
    );
  };

  const handleStartVideoRecording = () => {
    if (!streamRef.current) return;
    chunksRef.current = [];
    const preferredMimes = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'];
    const mime = preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const recorder = mime
      ? new MediaRecorder(streamRef.current, { mimeType: mime })
      : new MediaRecorder(streamRef.current);

    const resolvedMime = recorder.mimeType || mime || 'video/webm';
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: resolvedMime });
      const ext = resolvedMime.includes('mp4') ? 'mp4' : 'webm';
      const recordedFile = new File([blob], `conogram-video-${Date.now()}.${ext}`, {
        type: resolvedMime,
      });
      setRecording(false);
      assignPickedFile(recordedFile);
    };

    recorderRef.current = recorder;
    recorder.start(200);
    setRecording(true);
    setRecordSec(0);
    recordTimerRef.current = window.setInterval(() => {
      setRecordSec((s) => s + 1);
    }, 1000);
  };

  const handleStopVideoRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleSendToStory = async () => {
    if (!file || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const prepared = await prepareMediaForUpload(file, mediaKind, isHdPhoto);
      const fd = new FormData();
      fd.append('file', prepared.file);
      if (prepared.thumbnail) fd.append('thumbnail', prepared.thumbnail);
      if (prepared.width) fd.append('width', String(prepared.width));
      if (prepared.height) fd.append('height', String(prepared.height));
      fd.append('scope', 'story');
      if (mediaKind === 'image') fd.append('isHd', String(isHdPhoto));
      const uploadRes = await apiFetch<{ media: { id: number } }>('/api/media/upload', {
        method: 'POST',
        body: fd,
      });
      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          type: mediaKind,
          mediaId: uploadRes.media.id,
          caption: caption.trim() || null,
        }),
      });
      onSentToStory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post to story.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendToSelectedChats = async () => {
    if (!file || selectedConvIds.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const prepared = await prepareMediaForUpload(file, mediaKind, isHdPhoto);
      const results: { message: ChatMessage; conversation: ConversationSummary }[] = [];
      for (const convId of selectedConvIds) {
        const fd = new FormData();
        fd.append('file', prepared.file);
        if (prepared.thumbnail) fd.append('thumbnail', prepared.thumbnail);
        if (prepared.width) fd.append('width', String(prepared.width));
        if (prepared.height) fd.append('height', String(prepared.height));
        fd.append('conversationId', String(convId));
        fd.append('scope', 'message');
        if (mediaKind === 'image') fd.append('isHd', String(isHdPhoto));
        const uploadRes = await apiFetch<{ media: { id: number } }>('/api/media/upload', {
          method: 'POST',
          body: fd,
        });
        const msgRes = await apiFetch<{
          message: ChatMessage;
          conversation: ConversationSummary;
        }>(`/api/conversations/${convId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            type: mediaKind,
            content: caption.trim() || null,
            mediaId: uploadRes.media.id,
          }),
        });
        results.push(msgRes);
      }
      onSentToChats(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send to selected chats.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleConv = (convId: number) => {
    setSelectedConvIds((prev) =>
      prev.includes(convId) ? prev.filter((id) => id !== convId) : [...prev, convId]
    );
  };

  const filteredConvs = conversations.filter((c) => {
    if (c.isBlockedByMe || c.hasBlockedMe) return false;
    if (!chatSearch.trim()) return true;
    return c.title.toLowerCase().includes(chatSearch.trim().toLowerCase());
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <header className="px-5 py-3.5 border-b border-[#2A3942] flex items-center justify-between shrink-0">
          <h2 className="font-display text-base font-bold text-[#E9EDEF]">
            {step === 'select-chat'
              ? 'Select chat or group'
              : step === 'actions'
              ? 'Share photo or video'
              : 'Camera & Media'}
          </h2>
          <button
            type="button"
            onClick={() => {
              stopCameraStream();
              onClose();
            }}
            aria-label="Cancel"
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          onChange={handleFileInput}
          className="hidden"
        />
        <input
          ref={nativePhotoRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileInput}
          className="hidden"
        />
        <input
          ref={nativeVideoRef}
          type="file"
          accept="video/*"
          capture="environment"
          onChange={handleFileInput}
          className="hidden"
        />

        {error && (
          <div className="mx-4 mt-3 p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
            {error}
          </div>
        )}

        {step === 'choose' && (
          <div className="p-5 space-y-3">
            <p className="text-xs text-[#8696A0] leading-relaxed">
              Take a photo, record a video, or pick media from your device to send to a chat or post to your Story.
            </p>

            <div className="grid grid-cols-1 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => startLiveCamera('camera-photo')}
                className="w-full px-4 py-3.5 rounded-xl bg-[#111B21] hover:bg-[#2A3942] border border-[#2A3942] flex items-center gap-3.5 text-left transition-colors cursor-pointer"
              >
                <span className="w-10 h-10 rounded-full bg-[#00A884]/20 text-[#00A884] flex items-center justify-center shrink-0">
                  <Camera size={20} />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#E9EDEF]">Take photo</p>
                  <p className="text-xs text-[#8696A0]">Capture directly using camera</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => startLiveCamera('camera-video')}
                className="w-full px-4 py-3.5 rounded-xl bg-[#111B21] hover:bg-[#2A3942] border border-[#2A3942] flex items-center gap-3.5 text-left transition-colors cursor-pointer"
              >
                <span className="w-10 h-10 rounded-full bg-[#00A884]/20 text-[#00A884] flex items-center justify-center shrink-0">
                  <Video size={20} />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#E9EDEF]">Record video</p>
                  <p className="text-xs text-[#8696A0]">Record a short clip with camera</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full px-4 py-3.5 rounded-xl bg-[#111B21] hover:bg-[#2A3942] border border-[#2A3942] flex items-center gap-3.5 text-left transition-colors cursor-pointer"
              >
                <span className="w-10 h-10 rounded-full bg-[#00A884]/20 text-[#00A884] flex items-center justify-center shrink-0">
                  <ImageIcon size={20} />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#E9EDEF]">Choose photo or video</p>
                  <p className="text-xs text-[#8696A0]">Select media from your gallery or files</p>
                </div>
              </button>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {(step === 'camera-photo' || step === 'camera-video') && (
          <div className="p-4 space-y-3">
            <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] flex items-center justify-center">
              <video
                ref={videoPreviewRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover"
              />
              {recording && (
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-red-600/90 text-white text-xs font-mono tabular-nums flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                  {String(Math.floor(recordSec / 60)).padStart(2, '0')}:
                  {String(recordSec % 60).padStart(2, '0')}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setStep('choose');
                }}
                className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
              >
                Back
              </button>

              {step === 'camera-photo' ? (
                <button
                  type="button"
                  onClick={handleCapturePhoto}
                  className="px-5 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Camera size={16} /> Capture photo
                </button>
              ) : recording ? (
                <button
                  type="button"
                  onClick={handleStopVideoRecording}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Square size={14} className="fill-current" /> Stop recording
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartVideoRecording}
                  className="px-5 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Video size={16} /> Start recording
                </button>
              )}
            </div>
          </div>
        )}

        {step === 'actions' && previewUrl && (
          <div className="p-4 space-y-3.5 overflow-y-auto">
            <div className="relative rounded-2xl overflow-hidden bg-[#0B141A] flex items-center justify-center max-h-60">
              {mediaKind === 'video' ? (
                <video src={previewUrl} controls className="max-h-60 w-full" />
              ) : (
                <>
                  <img
                    src={previewUrl}
                    alt="Captured media preview"
                    className="max-h-60 object-contain"
                    style={isHdPhoto ? { filter: 'contrast(1.04) saturate(1.04)' } : undefined}
                  />
                  {isHdPhoto && (
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-[#00A884] text-[#111B21] text-[10px] font-bold tracking-wider shadow-md">
                      HD ON
                    </span>
                  )}
                </>
              )}
            </div>

            {mediaKind === 'image' && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942]">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#E9EDEF]">
                    {isHdPhoto ? 'HD Photo enabled' : 'Standard Photo'}
                  </p>
                  {photoDims && (
                    <p className="text-[11px] text-[#8696A0] tabular-nums truncate">
                      {isHdPhoto
                        ? (() => {
                            const hd = getEstimatedHdDimensions(photoDims) || photoDims;
                            return `${hd.width} × ${hd.height} · Crisp high-res`;
                          })()
                        : `${photoDims.width} × ${photoDims.height}`}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsHdPhoto((v) => !v)}
                  aria-pressed={isHdPhoto}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer ${
                    isHdPhoto
                      ? 'bg-[#00A884] border-[#00A884] text-[#111B21]'
                      : 'bg-[#202C33] border-[#2A3942] text-[#E9EDEF] hover:border-[#00A884]'
                  }`}
                >
                  <span>HD</span>
                  <span>{isHdPhoto ? 'ON' : 'Make HD'}</span>
                </button>
              </div>
            )}

            <input
              type="text"
              maxLength={300}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption (optional)..."
              className="w-full px-3.5 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
            />

            {/* Strictly the 3 requested options */}
            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setError(null);
                  setStep('select-chat');
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageSquare size={16} />
                {isHdPhoto ? 'Send HD to chat' : 'Send to chat'}
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={handleSendToStory}
                className="w-full py-2.5 px-4 rounded-xl bg-[#111B21] hover:bg-[#2A3942] border border-[#00A884]/50 text-[#00A884] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <CircleDot size={16} />
                {submitting ? 'Posting to story...' : 'Send to story'}
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  stopCameraStream();
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-[#111B21] hover:bg-[#2A3942] border border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF] text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {step === 'select-chat' && (
          <div className="flex flex-col flex-1 min-h-0">
            <div className="p-3 border-b border-[#2A3942]">
              <div className="relative flex items-center">
                <Search size={15} className="absolute left-3 text-[#8696A0]" />
                <input
                  type="text"
                  autoFocus
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search chats or groups..."
                  className="w-full pl-9 pr-3 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#2A3942]/40 max-h-72">
              {filteredConvs.length === 0 ? (
                <p className="p-6 text-center text-xs text-[#8696A0]">
                  No chats or groups found.
                </p>
              ) : (
                filteredConvs.map((conv) => {
                  const picked = selectedConvIds.includes(conv.id);
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => toggleConv(conv.id)}
                      className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#2A3942]/60 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          src={conv.avatarUrl}
                          name={conv.title}
                          size={40}
                          isGroup={conv.type === 'group'}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#E9EDEF] truncate">
                            {conv.title}
                          </p>
                          <p className="text-[11px] text-[#8696A0]">
                            {conv.type === 'group' ? 'Group' : 'Private chat'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          picked
                            ? 'bg-[#00A884] border-[#00A884] text-[#111B21]'
                            : 'border-[#8696A0]/60'
                        }`}
                      >
                        {picked && <Check size={13} strokeWidth={3} />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <footer className="p-3.5 border-t border-[#2A3942] flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep('actions')}
                className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                disabled={selectedConvIds.length === 0 || submitting}
                onClick={handleSendToSelectedChats}
                className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-50 text-[#111B21] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Send size={14} />
                {submitting
                  ? 'Sending...'
                  : `Send (${selectedConvIds.length})`}
              </button>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
