import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

const EMOJI_CATEGORIES = [
  {
    id: 'smileys',
    label: 'Smileys',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '😉', '😊', '😇',
      '🥰', '😍', '🤩', '😘', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭',
      '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '😌',
      '😔', '😪', '😴', '😷', '🤒', '🤕', '🤢', '🥵', '🥶', '🥳', '😎', '🤓',
      '🧐', '😕', '😟', '🙁', '😮', '😯', '😲', '😳', '🥺', '😦', '😢', '😭',
      '😱', '😖', '😞', '😓', '😩', '😤', '😡', '🤬', '🤯', '😇',
    ],
  },
  {
    id: 'gestures',
    label: 'People',
    emojis: [
      '👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤌', '🤏', '✌️', '🤞', '🤟', '🤘',
      '🤙', '👈', '👉', '👆', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜',
      '👏', '🙌', '🫶', '👐', '🤲', '🤝', '🙏', '💪', '👀', '🧠', '🫂', '💁',
    ],
  },
  {
    id: 'hearts',
    label: 'Hearts',
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕',
      '💞', '💓', '💗', '💖', '💘', '💝', '✨', '🌟', '💫', '🔥', '💥', '💯',
      '🎉', '🎊', '🎈', '🎁', '🏆', '🥇', '⚡', '🌈',
    ],
  },
  {
    id: 'objects',
    label: 'Objects',
    emojis: [
      '💬', '📱', '💻', '🎧', '📷', '📹', '🎬', '🎵', '🎶', '🎤', '📌', '📍',
      '📎', '📁', '📄', '🔒', '🔑', '💡', '☕', '🍵', '🍕', '🍔', '🍰', '🚀',
      '✈️', '🌍', '🌙', '☀️', '⛅', '🌧️', '✅', '❌', '⚠️', '❓', '❗', '⏰',
    ],
  },
];

export function EmojiPicker({
  onSelect,
  onClose,
}: {
  onSelect: (emoji: string) => void;
  onClose: () => void;
}) {
  const [activeCategory, setActiveCategory] = useState(EMOJI_CATEGORIES[0].id);
  const [search, setSearch] = useState('');

  const displayedEmojis = useMemo(() => {
    if (search.trim()) {
      return EMOJI_CATEGORIES.flatMap((c) => c.emojis);
    }
    return EMOJI_CATEGORIES.find((c) => c.id === activeCategory)?.emojis || [];
  }, [activeCategory, search]);

  return (
    <div
      className="w-72 sm:w-80 bg-[#233138] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden z-40"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="p-2.5 border-b border-[#2A3942]">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8696A0]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Browse emojis..."
            className="w-full pl-8 pr-3 py-1.5 bg-[#111B21] rounded-lg text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex items-center border-b border-[#2A3942] px-2 pt-1.5 gap-1">
        {EMOJI_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => {
              setSearch('');
              setActiveCategory(cat.id);
            }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-t-lg transition-colors cursor-pointer ${
              activeCategory === cat.id && !search
                ? 'text-[#00A884] border-b-2 border-[#00A884]'
                : 'text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="h-56 overflow-y-auto p-2.5 grid grid-cols-8 gap-1">
        {displayedEmojis.map((emoji, idx) => (
          <button
            key={`${emoji}-${idx}`}
            type="button"
            onClick={() => onSelect(emoji)}
            className="h-8 w-8 flex items-center justify-center rounded-lg hover:bg-[#2A3942] text-lg transition-transform active:scale-90 cursor-pointer"
          >
            {emoji}
          </button>
        ))}
      </div>

      <div className="px-3 py-1.5 bg-[#111B21]/60 border-t border-[#2A3942] flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
}
