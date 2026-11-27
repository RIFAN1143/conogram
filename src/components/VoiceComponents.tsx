import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Send, Square, Trash2 } from 'lucide-react';
import { useResolvedMediaUrl } from './ConogramLogo';

export function formatDurationMs(ms: number | null | undefined): string {
  const totalSec = Math.max(0, Math.round((ms || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function VoiceRecorderBar({
  onCancel,
  onSend,
}: {
  onCancel: () => void;
  onSend: (blob: Blob, durationMs: number, waveform: number[], mimeType: string) => Promise<void>;
}) {
  const [status, setStatus] = useState<'requesting' | 'recording' | 'preview' | 'error'>('requesting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [liveBars, setLiveBars] = useState<number[]>(Array(24).fill(0.15));
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);
  const [sending, setSending] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordedBlobRef = useRef<Blob | null>(null);
  const recordedMimeRef = useRef<string>('audio/webm');
  const recordedWaveformRef = useRef<number[]>([]);
  const startTimeRef = useRef<number>(0);
  const durationMsRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const cleanupStream = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    let mounted = true;

    async function start() {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Microphone recording is not supported in this browser.');
        }

        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const preferredMimes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/ogg;codecs=opus',
          'audio/mp4',
        ];
        const supportedMime =
          preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || '';

        const recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);

        recordedMimeRef.current = recorder.mimeType || supportedMime || 'audio/webm';
        mediaRecorderRef.current = recorder;
        chunksRef.current = [];
        recordedWaveformRef.current = [];

        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        let lastSampleAt = 0;
        const sampleWaveform = () => {
          if (!mounted) return;
          analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
          const avg = sum / (dataArray.length * 255);
          const normalized = Math.max(0.1, Math.min(1, avg * 2.4));

          const now = performance.now();
          if (now - lastSampleAt > 90) {
            lastSampleAt = now;
            recordedWaveformRef.current.push(Number(normalized.toFixed(2)));
            setLiveBars((prev) => [...prev.slice(1), normalized]);
          }
          rafRef.current = requestAnimationFrame(sampleWaveform);
        };

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, { type: recordedMimeRef.current });
          recordedBlobRef.current = blob;
          const url = URL.createObjectURL(blob);
          setPreviewUrl(url);
          cleanupStream();
          if (mounted) {
            setStatus('preview');
          }
        };

        recorder.start(150);
        startTimeRef.current = Date.now();
        setStatus('recording');
        rafRef.current = requestAnimationFrame(sampleWaveform);

        timerRef.current = window.setInterval(() => {
          const ms = Date.now() - startTimeRef.current;
          durationMsRef.current = ms;
          setElapsedMs(ms);
        }, 100);
      } catch (err) {
        cleanupStream();
        if (mounted) {
          setStatus('error');
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Microphone permission was denied.'
          );
        }
      }
    }

    start();

    return () => {
      mounted = false;
      cleanupStream();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, []);

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      durationMsRef.current = Math.max(500, Date.now() - startTimeRef.current);
      mediaRecorderRef.current.stop();
    }
  };

  const handleDiscard = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    cleanupStream();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    onCancel();
  };

  const togglePreviewPlay = () => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (previewPlaying) {
      audio.pause();
      setPreviewPlaying(false);
    } else {
      audio.play().catch(() => {});
      setPreviewPlaying(true);
    }
  };

  const handleSendVoice = async () => {
    if (!recordedBlobRef.current || sending) return;
    setSending(true);
    try {
      // Compress waveform to 32 bars
      const raw = recordedWaveformRef.current;
      const targetLen = 32;
      const bars: number[] = [];
      if (raw.length === 0) {
        for (let i = 0; i < targetLen; i++) bars.push(0.25);
      } else {
        for (let i = 0; i < targetLen; i++) {
          const idx = Math.floor((i / targetLen) * raw.length);
          bars.push(raw[idx] ?? 0.2);
        }
      }
      await onSend(
        recordedBlobRef.current,
        durationMsRef.current,
        bars,
        recordedMimeRef.current
      );
    } finally {
      setSending(false);
    }
  };

  if (status === 'error') {
    return (
      <div className="flex items-center justify-between gap-3 bg-[#202C33] px-4 py-2.5 rounded-xl border border-red-500/30 w-full">
        <span className="text-xs text-red-300 truncate">{errorMsg}</span>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-lg bg-[#2A3942] text-xs font-medium text-[#E9EDEF] hover:bg-[#374853] shrink-0 cursor-pointer"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 bg-[#202C33] px-3 sm:px-4 py-2 rounded-2xl border border-[#2A3942] w-full">
      <button
        type="button"
        onClick={handleDiscard}
        aria-label="Discard voice message"
        className="w-9 h-9 rounded-full flex items-center justify-center text-red-400 hover:bg-red-500/15 transition-colors shrink-0 cursor-pointer"
      >
        <Trash2 size={18} />
      </button>

      {status === 'requesting' && (
        <div className="flex-1 flex items-center gap-2 text-xs text-[#8696A0]">
          <Mic size={16} className="text-[#00A884] animate-pulse" />
          Requesting microphone access...
        </div>
      )}

      {status === 'recording' && (
        <>
          <div className="flex items-center gap-2 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
            <span className="text-xs font-mono tabular-nums text-[#E9EDEF] w-11">
              {formatDurationMs(elapsedMs)}
            </span>
          </div>

          <div className="flex-1 flex items-center gap-1 h-8 overflow-hidden">
            {liveBars.map((val, idx) => (
              <div
                key={idx}
                className="flex-1 bg-[#00A884] rounded-full transition-all duration-75"
                style={{ height: `${Math.round(val * 100)}%`, minHeight: 4 }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={handleStopRecording}
            aria-label="Stop and preview recording"
            className="px-3 py-1.5 rounded-xl bg-[#2A3942] hover:bg-[#374853] text-xs font-medium text-[#E9EDEF] flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Square size={13} className="fill-current text-red-400" />
            Preview
          </button>
        </>
      )}

      {status === 'preview' && previewUrl && (
        <>
          <audio
            ref={previewAudioRef}
            src={previewUrl}
            onEnded={() => {
              setPreviewPlaying(false);
              setPreviewProgress(0);
            }}
            onTimeUpdate={() => {
              const a = previewAudioRef.current;
              if (a && a.duration && Number.isFinite(a.duration)) {
                setPreviewProgress(a.currentTime / a.duration);
              }
            }}
          />
          <button
            type="button"
            onClick={togglePreviewPlay}
            aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
            className="w-9 h-9 rounded-full bg-[#2A3942] hover:bg-[#374853] text-[#E9EDEF] flex items-center justify-center shrink-0 cursor-pointer"
          >
            {previewPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
          </button>

          <div className="flex-1 flex flex-col gap-1 min-w-0">
            <div className="h-2 w-full bg-[#111B21] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#00A884] transition-all duration-100"
                style={{ width: `${Math.round(previewProgress * 100)}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#8696A0]">
              <span>Voice preview ready</span>
              <span>{formatDurationMs(elapsedMs)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSendVoice}
            disabled={sending}
            aria-label="Send voice message"
            className="w-10 h-10 rounded-full bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Send size={17} />
          </button>
        </>
      )}
    </div>
  );
}

export function VoicePlayer({
  src,
  durationMs,
  waveform,
  isOutgoing,
  voiceHeard = false,
  isDelivered = true,
  outgoingBubbleColor,
  outgoingTextColor = '#E9EDEF',
  onPlayStart,
}: {
  src: string;
  durationMs: number | null;
  waveform: number[] | null;
  isOutgoing: boolean;
  voiceHeard?: boolean;
  isDelivered?: boolean;
  outgoingBubbleColor?: string;
  outgoingTextColor?: string;
  onPlayStart?: () => void;
}) {
  const resolvedUrl = useResolvedMediaUrl(src);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentMs, setCurrentMs] = useState(0);
  const [totalMs, setTotalMs] = useState(durationMs || 0);

  const bars =
    waveform && waveform.length > 0
      ? waveform
      : [0.3, 0.5, 0.8, 0.4, 0.9, 0.6, 0.35, 0.7, 0.85, 0.5, 0.4, 0.75, 0.6, 0.45, 0.8, 0.5, 0.3, 0.65, 0.7, 0.4];

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !resolvedUrl) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      audio.play().catch(() => {});
      setPlaying(true);
      onPlayStart?.();
    }
  };

  const handleSeek = (idx: number) => {
    const audio = audioRef.current;
    if (!audio || !audio.duration || !Number.isFinite(audio.duration)) return;
    const ratio = idx / bars.length;
    audio.currentTime = ratio * audio.duration;
    setProgress(ratio);
  };

  const micColorClass = voiceHeard
    ? 'text-[#53BDEB]'
    : isDelivered
    ? 'text-[#00A884]'
    : 'text-[#8696A0]';

  return (
    <div className="flex items-center gap-3 min-w-[210px] sm:min-w-[250px] py-1">
      {resolvedUrl && (
        <audio
          ref={audioRef}
          src={resolvedUrl}
          onLoadedMetadata={() => {
            const a = audioRef.current;
            if (a && a.duration && Number.isFinite(a.duration)) {
              setTotalMs(Math.round(a.duration * 1000));
            }
          }}
          onTimeUpdate={() => {
            const a = audioRef.current;
            if (!a) return;
            const dur = a.duration && Number.isFinite(a.duration) ? a.duration : (totalMs / 1000) || 1;
            setCurrentMs(Math.round(a.currentTime * 1000));
            setProgress(Math.min(1, a.currentTime / dur));
          }}
          onEnded={() => {
            setPlaying(false);
            setProgress(0);
            setCurrentMs(0);
          }}
        />
      )}

      <div className="relative shrink-0">
        <button
          type="button"
          onClick={togglePlay}
          disabled={!resolvedUrl}
          aria-label={playing ? 'Pause voice message' : 'Play voice message'}
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            isOutgoing
              ? 'bg-black/25 hover:bg-black/35'
              : 'bg-[#2A3942] hover:bg-[#374853] text-[#00A884]'
          }`}
          style={isOutgoing ? { color: outgoingTextColor } : undefined}
        >
          {playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
        </button>
        <span
          title={
            voiceHeard
              ? 'Voice heard'
              : isDelivered
              ? 'Voice received'
              : 'Voice sent'
          }
          className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center ${
            isOutgoing ? '' : 'bg-[#202C33]'
          }`}
          style={
            isOutgoing
              ? { backgroundColor: outgoingBubbleColor || '#005C4B' }
              : undefined
          }
        >
          <Mic size={11} className={micColorClass} />
        </span>
      </div>

      <div className="flex-1 flex flex-col gap-1">
        <div className="flex items-center gap-[2px] h-7">
          {bars.map((val, idx) => {
            const active = idx / bars.length <= progress;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleSeek(idx)}
                aria-label={`Seek audio to ${Math.round((idx / bars.length) * 100)}%`}
                className={`flex-1 rounded-full transition-colors cursor-pointer ${
                  active
                    ? isOutgoing
                      ? ''
                      : 'bg-[#00A884]'
                    : isOutgoing
                    ? ''
                    : 'bg-[#8696A0]/45'
                }`}
                style={{
                  height: `${Math.max(20, Math.round(val * 100))}%`,
                  minWidth: 3,
                  backgroundColor: isOutgoing
                    ? active
                      ? outgoingTextColor
                      : outgoingTextColor === '#111B21'
                      ? 'rgba(17, 27, 33, 0.32)'
                      : 'rgba(233, 237, 239, 0.35)'
                    : undefined,
                }}
              />
            );
          })}
        </div>
        <span
          className="text-[11px] font-mono tabular-nums text-[#8696A0]"
          style={
            isOutgoing
              ? {
                  color:
                    outgoingTextColor === '#111B21'
                      ? 'rgba(17, 27, 33, 0.72)'
                      : 'rgba(233, 237, 239, 0.72)',
                }
              : undefined
          }
        >
          {playing || currentMs > 0 ? formatDurationMs(currentMs) : formatDurationMs(totalMs)}
        </span>
      </div>
    </div>
  );
}
