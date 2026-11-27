import React, { useEffect, useState } from 'react';
import { Check, CheckCheck, Palette, Send, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  CHAT_BUBBLE_COLOR_PRESETS,
  getContrastTextColor,
  getWallpaperOption,
  type ChatWallpaperId,
} from '../lib/wallpapers';
import type { AuthUser } from '../types';
import { ChatWallpaperBackdrop } from './ChatWallpaperBackdrop';
import { useResolvedMediaUrl } from './ConogramLogo';

export interface WallpaperEditorDraft {
  wallpaper: ChatWallpaperId;
  wallpaperUrl: string | null;
  pendingFile?: File | null;
  localPreviewUrl?: string | null;
  defaultName: string;
  initialOpacity: number;
  initialBubbleColor: string;
  initialModeName: string;
}

interface WallpaperEditorModalProps {
  draft: WallpaperEditorDraft;
  onClose: () => void;
  onSaved: (updatedUser: AuthUser) => void;
}

export function WallpaperEditorModal({
  draft,
  onClose,
  onSaved,
}: WallpaperEditorModalProps) {
  const [opacity, setOpacity] = useState<number>(draft.initialOpacity);
  const [bubbleColor, setBubbleColor] = useState<string>(draft.initialBubbleColor);
  const [modeName, setModeName] = useState<string>(draft.initialModeName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolvedRemoteCustomUrl = useResolvedMediaUrl(
    draft.wallpaper === 'custom' && !draft.localPreviewUrl ? draft.wallpaperUrl : null
  );

  useEffect(() => {
    return () => {
      if (draft.localPreviewUrl) {
        URL.revokeObjectURL(draft.localPreviewUrl);
      }
    };
  }, [draft.localPreviewUrl]);

  const builtinOption = getWallpaperOption(draft.wallpaper);
  const previewImageUrl =
    draft.wallpaper === 'custom'
      ? draft.localPreviewUrl || resolvedRemoteCustomUrl
      : builtinOption?.kind === 'image'
      ? builtinOption.imageUrl || null
      : null;

  const bubbleTextColor = getContrastTextColor(bubbleColor);
  const secondaryBubbleTextColor =
    bubbleTextColor === '#111B21' ? 'rgba(17, 27, 33, 0.72)' : 'rgba(233, 237, 239, 0.72)';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedMode = modeName.trim();
    if (!trimmedMode) {
      setError('Please enter a name for this mode.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      let finalWallpaperUrl = draft.wallpaperUrl;
      if (draft.wallpaper === 'custom' && draft.pendingFile) {
        const fd = new FormData();
        fd.append('wallpaper', draft.pendingFile);
        const uploadRes = await apiFetch<{ wallpaperUrl: string }>(
          '/api/users/me/wallpaper',
          {
            method: 'POST',
            body: fd,
          }
        );
        finalWallpaperUrl = uploadRes.wallpaperUrl;
      }

      const res = await apiFetch<{ user: AuthUser }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          chatWallpaper: draft.wallpaper,
          chatWallpaperUrl: draft.wallpaper === 'custom' ? finalWallpaperUrl : null,
          chatWallpaperOpacity: opacity,
          chatBubbleColor: bubbleColor,
          chatThemeMode: trimmedMode,
          saveAsMode: true,
        }),
      });
      onSaved(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save chat mode.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <form
        onSubmit={handleSave}
        className="w-full max-w-lg bg-[#111B21] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
      >
        {/* Window Header */}
        <header className="px-5 py-3.5 bg-[#202C33] border-b border-[#2A3942] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-[#E9EDEF] truncate">
              Customize Chat Mode
            </h3>
            <p className="text-[11px] text-[#8696A0] truncate">
              {draft.defaultName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallpaper editor"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          )}

          {/* Live Interactive Preview */}
          <div className="rounded-2xl overflow-hidden border border-[#2A3942] bg-[#0B141A] shadow-inner">
            <div className="px-3.5 py-2 bg-[#202C33]/95 border-b border-[#2A3942] flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 truncate">
                <Sparkles size={13} className="text-[#00A884] shrink-0" />
                <span className="truncate">{modeName.trim() || 'Untitled Mode'}</span>
              </span>
              <span className="text-[11px] text-[#8696A0] tabular-nums shrink-0">
                Opacity {opacity}%
              </span>
            </div>

            <div className="relative h-56 sm:h-60 bg-[#0B141A] overflow-hidden flex flex-col justify-between">
              {/* Background Wallpaper Layer */}
              <ChatWallpaperBackdrop
                wallpaperId={draft.wallpaper}
                imageUrl={previewImageUrl}
                opacity={opacity / 100}
                forceDesktopFit
              />

              {/* Sample Messages inside Preview */}
              <div className="relative z-10 p-3.5 space-y-2.5 flex-1 flex flex-col justify-center">
                <div className="self-start max-w-[78%] px-3 py-2 rounded-2xl rounded-tl-sm bg-[#202C33]/95 text-[#E9EDEF] shadow-md">
                  <p className="text-xs leading-relaxed">
                    Hey! How does this wallpaper look?
                  </p>
                  <p className="text-[10px] text-[#8696A0] text-right mt-0.5 tabular-nums">
                    09:41 AM
                  </p>
                </div>

                <div
                  className="self-end max-w-[82%] px-3 py-2 rounded-2xl rounded-tr-sm shadow-md transition-colors duration-150"
                  style={{
                    backgroundColor: bubbleColor,
                    color: bubbleTextColor,
                  }}
                >
                  <p className="text-xs leading-relaxed">
                    Super clean! Text &amp; opacity update live here.
                  </p>
                  <div
                    className="flex items-center justify-end gap-1 mt-0.5 text-[10px] tabular-nums"
                    style={{ color: secondaryBubbleTextColor }}
                  >
                    <span>09:42 AM</span>
                    <CheckCheck size={13} className="text-[#53BDEB]" />
                  </div>
                </div>
              </div>

              {/* Sample Mini Composer Bar */}
              <div className="relative z-10 px-3 py-2 bg-[#202C33]/90 border-t border-[#2A3942]/80 flex items-center gap-2">
                <div className="flex-1 px-3 py-1.5 rounded-xl bg-[#2A3942]/90 text-[11px] text-[#8696A0]">
                  Type a message...
                </div>
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors"
                  style={{
                    backgroundColor: bubbleColor,
                    color: bubbleTextColor,
                  }}
                >
                  <Send size={13} />
                </div>
              </div>
            </div>
          </div>

          {/* Mode Name */}
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              Name this mode
            </label>
            <input
              type="text"
              required
              maxLength={50}
              value={modeName}
              onChange={(e) => setModeName(e.target.value)}
              placeholder="e.g. Night Drive Mode"
              className="w-full px-3.5 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
            />
          </div>

          {/* Wallpaper Opacity Slider */}
          <div className="p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#E9EDEF] flex items-center gap-2">
                <SlidersHorizontal size={14} className="text-[#00A884]" />
                Wallpaper opacity
              </span>
              <span className="text-xs font-semibold text-[#00A884] tabular-nums">
                {opacity}%
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              step={1}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              aria-label="Wallpaper opacity"
              className="w-full accent-[#00A884] cursor-pointer"
            />
            <div className="flex items-center justify-between gap-2">
              {[25, 50, 75, 100].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setOpacity(val)}
                  className={`flex-1 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                    opacity === val
                      ? 'bg-[#00A884] text-[#111B21]'
                      : 'bg-[#111B21] text-[#8696A0] hover:text-[#E9EDEF]'
                  }`}
                >
                  {val}%
                </button>
              ))}
            </div>
          </div>

          {/* Chat Text Box Color Picker */}
          <div className="p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#E9EDEF] flex items-center gap-2">
                <Palette size={14} className="text-[#00A884]" />
                Chat text box color
              </span>
              <span className="text-[11px] font-mono text-[#8696A0] uppercase">
                {bubbleColor}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {CHAT_BUBBLE_COLOR_PRESETS.map((swatch) => {
                const selected = bubbleColor.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={swatch.name}
                    aria-label={`Select ${swatch.name} chat box color`}
                    onClick={() => setBubbleColor(swatch.hex)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-transform cursor-pointer border-2 ${
                      selected
                        ? 'border-white scale-110'
                        : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  >
                    {selected && (
                      <Check
                        size={14}
                        strokeWidth={3}
                        style={{ color: getContrastTextColor(swatch.hex) }}
                      />
                    )}
                  </button>
                );
              })}

              <label
                title="Pick custom color"
                className="relative w-8 h-8 rounded-full border-2 border-dashed border-[#8696A0] hover:border-[#00A884] flex items-center justify-center cursor-pointer overflow-hidden"
                style={{ backgroundColor: bubbleColor }}
              >
                <span
                  className="text-[10px] font-bold"
                  style={{ color: bubbleTextColor }}
                >
                  +
                </span>
                <input
                  type="color"
                  value={bubbleColor}
                  onChange={(e) => setBubbleColor(e.target.value)}
                  aria-label="Custom chat text box color"
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
            </div>
          </div>
        </div>

        <footer className="px-5 py-3.5 bg-[#202C33] border-t border-[#2A3942] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#111B21] hover:bg-[#2A3942] text-xs font-medium text-[#E9EDEF] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] text-xs font-semibold cursor-pointer"
          >
            {saving ? 'Saving mode...' : 'Save & Apply Mode'}
          </button>
        </footer>
      </form>
    </div>
  );
}
