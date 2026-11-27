import React, { useEffect, useState } from 'react';
import { getChatWallpaperClass } from '../lib/wallpapers';

interface ChatWallpaperBackdropProps {
  wallpaperId?: string | null;
  imageUrl?: string | null;
  opacity: number;
  forceDesktopFit?: boolean;
}

export function ChatWallpaperBackdrop({
  wallpaperId,
  imageUrl,
  opacity,
  forceDesktopFit = false,
}: ChatWallpaperBackdropProps) {
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setNaturalSize(null);
  }, [imageUrl]);

  if (!imageUrl) {
    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${getChatWallpaperClass(
          wallpaperId
        )} transition-opacity duration-200`}
        style={{ opacity }}
      />
    );
  }

  const isPixelArt = Boolean(wallpaperId && wallpaperId.startsWith('pixel-'));
  const isPortrait = naturalSize ? naturalSize.h > naturalSize.w : true;

  // For portrait wallpapers on wide desktop chat panes, render a soft blurred ambient fill
  // alongside a crisp proportional centerpiece so the wallpaper is never blurred/cropped by 3x+ horizontal cover zoom.
  const desktopContainerClass = forceDesktopFit
    ? 'flex'
    : 'hidden md:flex';
  const mobileCoverClass = forceDesktopFit ? 'hidden' : 'block md:hidden';

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Hidden preloader to capture natural aspect ratio reliably */}
      <img
        src={imageUrl}
        alt=""
        onLoad={(e) => {
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
          }
        }}
        className="hidden"
      />

      {isPortrait ? (
        <>
          {/* Mobile / narrow screens: portrait fits naturally */}
          <img
            src={imageUrl}
            alt=""
            className={`${mobileCoverClass} w-full h-full object-cover object-center transition-opacity duration-200`}
            style={{
              opacity,
              imageRendering: isPixelArt ? 'pixelated' : 'auto',
            }}
          />

          {/* Desktop / landscape window: ambient fill + crisp proportional artwork */}
          <div
            className={`${desktopContainerClass} absolute inset-0 items-center justify-center overflow-hidden transition-opacity duration-200`}
            style={{ opacity }}
          >
            <img
              src={imageUrl}
              alt=""
              className="absolute inset-0 w-full h-full object-cover scale-110 blur-3xl saturate-125 brightness-[0.55]"
            />
            <img
              src={imageUrl}
              alt=""
              className="relative z-10 h-full w-auto max-w-full object-contain drop-shadow-2xl"
              style={{
                imageRendering: isPixelArt ? 'pixelated' : 'auto',
                filter: isPixelArt ? undefined : 'contrast(1.04) saturate(1.03)',
                WebkitMaskImage:
                  'linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)',
                maskImage:
                  'linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)',
              }}
            />
          </div>
        </>
      ) : (
        <img
          src={imageUrl}
          alt=""
          className="w-full h-full object-cover object-center transition-opacity duration-200"
          style={{
            opacity,
            imageRendering: isPixelArt ? 'pixelated' : 'auto',
          }}
        />
      )}
    </div>
  );
}
