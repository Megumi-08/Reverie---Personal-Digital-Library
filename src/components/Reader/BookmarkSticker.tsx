import React, { useState, useEffect } from 'react';
import { Bookmark as BookmarkIcon } from 'lucide-react';

export interface BookmarkRibbonPreset {
  id: string;
  label: string;
  src: string;
}

export const BOOKMARK_RIBBONS: readonly BookmarkRibbonPreset[] = [
  { id: 'cute-vibes', label: 'Cute Vibes', src: '/assets/bookmarks/bookmark-01.png' },
  { id: 'take-it-easy', label: 'Take It Easy', src: '/assets/bookmarks/bookmark-02.png' },
  { id: 'you-are-enough', label: 'You Are Enough', src: '/assets/bookmarks/bookmark-03.png' },
  { id: 'have-a-nice-day', label: 'Have A Nice Day', src: '/assets/bookmarks/bookmark-04.png' },
  { id: 'be-happy', label: 'Be Happy', src: '/assets/bookmarks/bookmark-05.png' },
  { id: 'good-things', label: 'Good Things Take Time', src: '/assets/bookmarks/bookmark-06.png' },
  { id: 'keep-going', label: 'Keep Going', src: '/assets/bookmarks/bookmark-07.png' },
  { id: 'little-steps', label: 'Little Steps Every Day', src: '/assets/bookmarks/bookmark-08.png' },
  { id: 'you-got-this', label: 'You Got This', src: '/assets/bookmarks/bookmark-09.png' },
  { id: 'cherry-good-day', label: 'Cherry Good Day', src: '/assets/bookmarks/bookmark-10.png' },
] as const;

export const DEFAULT_BOOKMARK_ID = 'cute-vibes';

// Seamless upgrade mapping for bookmarks saved with legacy emojis
const LEGACY_BOOKMARK_MAP: Record<string, string> = {
  '🔖': 'cute-vibes',
  '🌙': 'take-it-easy',
  '⭐': 'little-steps',
  '🌸': 'be-happy',
  '☕': 'have-a-nice-day',
  '📜': 'you-are-enough',
  '✨': 'you-got-this',
  '🪲': 'good-things',
  '⚡': 'keep-going',
};

export function normalizeBookmarkStickerId(stickerKey?: string): string {
  if (!stickerKey) return DEFAULT_BOOKMARK_ID;
  const mapped = LEGACY_BOOKMARK_MAP[stickerKey] || stickerKey;
  if (BOOKMARK_RIBBONS.some((bm) => bm.id === mapped)) {
    return mapped;
  }
  return DEFAULT_BOOKMARK_ID;
}

export function getBookmarkRibbonPreset(stickerKey?: string): BookmarkRibbonPreset {
  const normalized = normalizeBookmarkStickerId(stickerKey);
  return BOOKMARK_RIBBONS.find((bm) => bm.id === normalized) || BOOKMARK_RIBBONS[0];
}

export const BookmarkStickerIcon: React.FC<{
  stickerKey?: string;
  className?: string;
  alt?: string;
}> = ({ stickerKey, className = 'w-10 h-28', alt }) => {
  const [imgError, setImgError] = useState(false);
  const preset = getBookmarkRibbonPreset(stickerKey);

  useEffect(() => {
    setImgError(false);
  }, [preset.src]);

  if (imgError) {
    return (
      <span className={`${className} inline-flex items-center justify-center text-amber-400`}>
        <BookmarkIcon className="w-5 h-5" aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={preset.src}
      alt={alt ?? preset.label}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`${className} object-contain select-none pointer-events-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.22)]`}
    />
  );
};

interface BookmarkStickerPickerProps {
  value: string;
  onChange: (nextId: string) => void;
}

export const BookmarkStickerPicker: React.FC<BookmarkStickerPickerProps> = ({
  value,
  onChange,
}) => {
  const activePreset = getBookmarkRibbonPreset(value);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-semibold">
        <span className="uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b]">
          Choose Ribbon Bookmark
        </span>
        <span className="text-[#b45309] dark:text-amber-300 font-bold truncate">
          {activePreset.label}
        </span>
      </div>

      <div className="grid grid-cols-5 gap-2 sm:gap-2.5 p-2.5 rounded-2xl surface-inset">
        {BOOKMARK_RIBBONS.map((ribbon) => {
          const isSelected = activePreset.id === ribbon.id;
          return (
            <button
              key={ribbon.id}
              type="button"
              onClick={() => onChange(ribbon.id)}
              aria-label={ribbon.label}
              aria-pressed={isSelected}
              title={ribbon.label}
              className={`relative flex items-center justify-center rounded-xl py-1.5 px-1 transition-transform duration-150 cursor-pointer ${
                isSelected
                  ? 'bg-amber-500/20 dark:bg-amber-400/20 ring-2 ring-amber-500 dark:ring-amber-400 -translate-y-0.5 scale-[1.03] shadow-md'
                  : 'bg-white/45 dark:bg-white/[0.04] hover:bg-white/80 dark:hover:bg-white/[0.1] hover:-translate-y-0.5 opacity-90 hover:opacity-100'
              }`}
            >
              <img
                src={ribbon.src}
                alt={ribbon.label}
                loading="eager"
                decoding="async"
                referrerPolicy="no-referrer"
                className="h-24 sm:h-28 w-auto object-contain select-none pointer-events-none drop-shadow-[0_3px_8px_rgba(0,0,0,0.18)]"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};
