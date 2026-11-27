import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import {
  buildDirectMediaUrl,
  fetchAuthenticatedMediaUrl,
  getMediaToken,
  subscribeMediaToken,
} from '../lib/api';

export function ConogramLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Conogram logo"
    >
      <rect width="40" height="40" rx="12" fill="#00A884" />
      <path
        d="M20 9.5C13.9249 9.5 9 14.0592 9 19.6833C9 22.0247 9.8529 24.181 11.2907 25.9016L10.119 30.2055C9.9978 30.6505 10.4278 31.0457 10.8617 30.8878L15.1462 29.3292C16.6531 29.7985 18.2914 30.0556 20 30.0556C26.0751 30.0556 31 25.3082 31 19.6833C31 14.0592 26.0751 9.5 20 9.5Z"
        fill="#111B21"
      />
      <path
        d="M16.2 19.7C16.2 17.6013 17.9013 15.9 20 15.9C21.3941 15.9 22.6129 16.6507 23.2725 17.7704M16.2 19.7C16.2 21.7987 17.9013 23.5 20 23.5C21.3941 23.5 22.6129 22.7493 23.2725 21.6296"
        stroke="#00A884"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="24.2" cy="19.7" r="1.4" fill="#E9EDEF" />
    </svg>
  );
}

export function VerifiedBadge({
  size = 15,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Verified"
      className={`inline-block shrink-0 ${className}`}
    >
      <path
        d="M12 1.75L14.55 3.65L17.7 3.35L18.75 6.35L21.55 7.75L20.9 10.85L22.5 13.6L20.35 15.95L20.35 19.1L17.25 19.8L15.55 22.45L12.5 21.5L9.45 22.45L7.75 19.8L4.65 19.1L4.65 15.95L2.5 13.6L4.1 10.85L3.45 7.75L6.25 6.35L7.3 3.35L10.45 3.65L12 1.75Z"
        fill="#FFFFFF"
      />
      <path
        d="M8.75 12.25L11 14.5L15.65 9.85"
        stroke="#111B21"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PoweredByCeta({ className = '' }: { className?: string }) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-1.5 select-none ${className}`}
    >
      <img
        src="/assets/aistudio/image_24b64f1d.png"
        alt="CETA logo"
        className="w-8 h-8 object-contain"
      />
      <span className="text-[11px] font-medium tracking-wide text-[#8696A0]">
        Powered by <span className="font-semibold text-[#E9EDEF]">CETA</span>
      </span>
    </div>
  );
}

function useMediaToken(): string | null {
  const [token, setToken] = useState<string | null>(() => getMediaToken());
  useEffect(() => {
    setToken(getMediaToken());
    return subscribeMediaToken(() => {
      setToken(getMediaToken());
    });
  }, []);
  return token;
}

export function useResolvedMediaUrl(
  src: string | null | undefined,
  options?: { variant?: 'thumb' }
): string | null {
  const mediaToken = useMediaToken();
  const variant = options?.variant;
  const [blobFallback, setBlobFallback] = useState<string | null>(null);

  const directUrl =
    src && src.startsWith('/api/media/') && mediaToken
      ? buildDirectMediaUrl(src, variant ? { variant } : undefined)
      : null;

  useEffect(() => {
    if (!src || !src.startsWith('/api/media/') || directUrl) {
      setBlobFallback(null);
      return;
    }

    const requestPath =
      variant === 'thumb'
        ? buildDirectMediaUrl(src, { variant: 'thumb' })
        : src;

    let cancelled = false;
    fetchAuthenticatedMediaUrl(requestPath)
      .then((url) => {
        if (!cancelled) setBlobFallback(url);
      })
      .catch(() => {
        if (!cancelled) setBlobFallback(null);
      });
    return () => {
      cancelled = true;
    };
  }, [src, variant, directUrl]);

  if (!src) return null;
  if (!src.startsWith('/api/media/')) return src;
  return directUrl ?? blobFallback;
}

const AVATAR_TONES = [
  'bg-emerald-700/80 text-emerald-50',
  'bg-teal-700/80 text-teal-50',
  'bg-cyan-800/80 text-cyan-50',
  'bg-sky-800/80 text-sky-50',
  'bg-indigo-800/80 text-indigo-50',
  'bg-amber-800/80 text-amber-50',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function UserAvatar({
  src,
  name,
  size = 44,
  isGroup = false,
  isOnline = false,
  className = '',
}: {
  src?: string | null;
  name: string;
  size?: number;
  isGroup?: boolean;
  isOnline?: boolean;
  className?: string;
}) {
  const resolved = useResolvedMediaUrl(src);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src, resolved]);

  const toneIdx =
    name.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % AVATAR_TONES.length;

  return (
    <div
      className={`relative shrink-0 rounded-full select-none ${className}`}
      style={{ width: size, height: size }}
    >
      {resolved && !imgFailed ? (
        <img
          src={resolved}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full rounded-full object-cover bg-[#2A3942]"
        />
      ) : (
        <div
          className={`w-full h-full rounded-full flex items-center justify-center font-semibold tracking-tight ${
            isGroup ? 'bg-[#2A3942] text-[#8696A0]' : AVATAR_TONES[toneIdx]
          }`}
          style={{ fontSize: Math.max(12, Math.round(size * 0.36)) }}
        >
          {isGroup ? <Users size={Math.round(size * 0.46)} /> : getInitials(name)}
        </div>
      )}
      {isOnline && (
        <span
          className="absolute bottom-0 right-0 rounded-full bg-[#00A884] ring-2 ring-[#202C33]"
          style={{
            width: Math.max(10, Math.round(size * 0.25)),
            height: Math.max(10, Math.round(size * 0.25)),
          }}
          title="Online"
        />
      )}
    </div>
  );
}

export function AuthImage({
  src,
  alt,
  thumbSrc,
  width,
  height,
  loading = 'lazy',
  className = '',
  onClick,
  onLoad,
  onError,
}: {
  src: string;
  alt: string;
  thumbSrc?: string | null;
  width?: number | null;
  height?: number | null;
  loading?: 'lazy' | 'eager';
  className?: string;
  onClick?: () => void;
  onLoad?: () => void;
  onError?: () => void;
}) {
  const resolved = useResolvedMediaUrl(src);
  const resolvedThumb = useResolvedMediaUrl(thumbSrc);
  const [fullLoaded, setFullLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFullLoaded(false);
    setFailed(false);
  }, [src, resolved]);

  const aspectStyle =
    width && height && width > 0 && height > 0
      ? { aspectRatio: `${width} / ${height}` }
      : undefined;

  if (failed) {
    return (
      <div
        className={`bg-[#202C33] flex items-center justify-center text-xs text-[#8696A0] min-w-[180px] min-h-[120px] px-4 py-6 ${className}`}
        style={aspectStyle}
      >
        Unable to load image
      </div>
    );
  }

  if (!resolved) {
    if (resolvedThumb) {
      return (
        <img
          src={resolvedThumb}
          alt={alt}
          decoding="async"
          onClick={onClick}
          style={aspectStyle}
          className={`${className} blur-[2px]`}
        />
      );
    }
    return (
      <div
        className={`bg-[#202C33] animate-pulse flex items-center justify-center text-xs text-[#8696A0] min-w-[200px] min-h-[160px] px-4 py-6 ${className}`}
        style={aspectStyle}
      >
        Loading media...
      </div>
    );
  }

  if (resolvedThumb && !fullLoaded) {
    return (
      <div className="relative flex items-center justify-center max-w-full max-h-full overflow-hidden">
        <img
          src={resolvedThumb}
          alt={alt}
          decoding="async"
          onClick={onClick}
          style={aspectStyle}
          className={`${className} blur-[2px]`}
        />
        <img
          src={resolved}
          alt={alt}
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          onClick={onClick}
          onLoad={() => {
            setFullLoaded(true);
            onLoad?.();
          }}
          onError={() => {
            setFailed(true);
            onError?.();
          }}
          className={`${className} absolute inset-0 w-full h-full opacity-0 pointer-events-none`}
        />
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={alt}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onClick={onClick}
      onLoad={() => {
        setFullLoaded(true);
        onLoad?.();
      }}
      onError={() => {
        setFailed(true);
        onError?.();
      }}
      className={className}
    />
  );
}

export function AuthVideo({
  src,
  posterSrc,
  preload = 'metadata',
  className = '',
  controls = true,
  autoPlay = false,
  videoRef,
  onLoadedData,
  onWaiting,
  onPlaying,
  onPause,
  onEnded,
  onTimeUpdate,
  onError,
}: {
  src: string;
  posterSrc?: string | null;
  preload?: 'none' | 'metadata' | 'auto';
  className?: string;
  controls?: boolean;
  autoPlay?: boolean;
  videoRef?: React.Ref<HTMLVideoElement>;
  onLoadedData?: () => void;
  onWaiting?: () => void;
  onPlaying?: () => void;
  onPause?: () => void;
  onEnded?: () => void;
  onTimeUpdate?: React.ReactEventHandler<HTMLVideoElement>;
  onError?: () => void;
}) {
  const resolved = useResolvedMediaUrl(src);
  const resolvedPoster = useResolvedMediaUrl(posterSrc);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, resolved]);

  if (failed) {
    return (
      <div
        className={`bg-[#202C33] flex items-center justify-center text-xs text-[#8696A0] min-w-[220px] min-h-[180px] px-4 py-6 ${className}`}
      >
        Unable to load video
      </div>
    );
  }

  if (!resolved) {
    return (
      <div
        className={`bg-[#202C33] animate-pulse flex items-center justify-center text-xs text-[#8696A0] min-w-[220px] min-h-[180px] px-4 py-6 ${className}`}
      >
        Loading video...
      </div>
    );
  }

  return (
    <video
      ref={videoRef}
      src={resolved}
      poster={resolvedPoster || undefined}
      preload={preload}
      controls={controls}
      autoPlay={autoPlay}
      onLoadedData={onLoadedData}
      onWaiting={onWaiting}
      onPlaying={onPlaying}
      onPause={onPause}
      onEnded={onEnded}
      onTimeUpdate={onTimeUpdate}
      onError={() => {
        setFailed(true);
        onError?.();
      }}
      className={className}
      playsInline
    />
  );
}
