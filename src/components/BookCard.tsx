import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { MoreVertical, BookOpen, Edit3, Image as ImageIcon, Folder, Trash2, Info, Bookmark as BookmarkIcon, X, Check, AlertTriangle, Star } from 'lucide-react';
import { Book, ReadingProgress } from '../types';
import { HighlightText } from './HighlightText';

interface BookCardProps {
  book: Book;
  progress?: ReadingProgress;
  bookmarkCount?: number;
  onOpen: (book: Book) => void;
  onEditCover: (book: Book) => void;
  onRename: (book: Book) => void;
  onMoveLibrary: (book: Book) => void;
  onViewDetails: (book: Book) => void;
  onRemove: (book: Book) => void;
  variant?: 'shelf' | 'grid';
  highlightQuery?: string;
  isRecentlySlid?: boolean;
}

export const BookCard: React.FC<BookCardProps> = ({
  book,
  progress,
  bookmarkCount = 0,
  onOpen,
  onEditCover,
  onRename,
  onMoveLibrary,
  onViewDetails,
  onRemove,
  variant = 'shelf',
  highlightQuery,
  isRecentlySlid = false,
}) => {
  const [showMenu, setShowMenu] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const percent = progress?.percentage || 0;
  const isEverFinished = Boolean(progress?.isEverCompleted || percent >= 100 || (progress?.completionCount || 0) > 0);
  const completionCount = Math.max(isEverFinished ? 1 : 0, progress?.completionCount || 0);
  const isRereading = Boolean(isEverFinished && (progress?.isRereading || (percent > 0 && percent < 100)));

  // Auto-dismiss floating menu on scroll, resize or Escape
  useEffect(() => {
    if (!showMenu) return;

    const handleScrollOrResize = () => {
      setShowMenu(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowMenu(false);
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showMenu]);

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (showMenu) {
      setShowMenu(false);
      return;
    }

    if (cardRef.current) {
      const rect = cardRef.current.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      // Compact width sized perfectly to fit over the book without consuming the whole space
      const menuWidth = Math.min(216, viewportWidth - 20);
      const menuHeight = 295;

      // Center horizontally over the book card, clamped safely inside screen margins
      let left = rect.left + (rect.width / 2) - (menuWidth / 2);
      left = Math.max(8, Math.min(left, viewportWidth - menuWidth - 8));

      // Align vertically over the book cover
      let top = rect.top + 6;

      // Keep inside screen bounds without overflowing bottom dock
      const bottomLimit = viewportHeight - 74;
      if (top + menuHeight > bottomLimit) {
        top = Math.max(12, bottomLimit - menuHeight);
      }
      if (top < 12) {
        top = 12;
      }

      setMenuPos({ top, left, width: menuWidth });
      setShowMenu(true);
    }
  };

  return (
    <motion.div
      ref={cardRef}
      layout="position"
      initial={
        isRecentlySlid && variant === 'shelf'
          ? {
              x: -65,
              y: -12,
              rotate: -4.5,
              opacity: 0.7,
              scale: 0.96,
            }
          : false
      }
      animate={{
        x: 0,
        y: 0,
        rotate: 0,
        opacity: 1,
        scale: 1,
      }}
      transition={{
        type: 'spring',
        stiffness: 240,
        damping: 20,
        mass: 0.85,
      }}
      className={`group relative flex flex-col select-none font-sans cursor-pointer ${
        variant === 'grid' ? 'w-full' : 'shrink-0 w-28 sm:w-36 md:w-40'
      }`}
    >
      {/* Physics Shelf Slide Cue Badge */}
      {isRecentlySlid && variant === 'shelf' && (
        <motion.div
          initial={{ opacity: 0, y: 4, scale: 0.9 }}
          animate={{ opacity: [0, 1, 1, 0], y: [4, -4, -4, -8] }}
          transition={{ duration: 2.2, times: [0, 0.2, 0.75, 1], ease: 'easeInOut' }}
          className="absolute -top-3 left-1/2 -translate-x-1/2 z-30 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-600 to-amber-500 text-white font-bold text-[11px] shadow-md pointer-events-none whitespace-nowrap tracking-wider flex items-center gap-1 border border-amber-300/40"
        >
          <span>Slid onto shelf</span>
          <Check className="w-3 h-3" />
        </motion.div>
      )}

      {/* Sleek Book Cover Display */}
      <button
        type="button"
        onClick={() => onOpen(book)}
        aria-label={`Open ${book.displayTitle}`}
        className="relative w-full aspect-[2/3] rounded-lg overflow-hidden book-cover-3d bg-[#EBE7E0] dark:bg-[#16161b] border border-[#E0D8CC] dark:border-white/[0.08] group-hover:shadow-md transition-all flex items-center justify-center text-center shadow-xs p-0 cursor-pointer"
      >
        {/* Spine line */}
        <div className="book-spine-line z-10" />

        {/* Cover Image or Serif Title fallback */}
        {book.coverUrl ? (
          <img
            src={book.coverUrl}
            alt={book.displayTitle}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full p-2.5 flex flex-col justify-between bg-[#2D2A26] dark:bg-[#111115] text-white">
            <span className="text-[11px] uppercase tracking-widest text-[#c4bbb0] font-semibold text-left">
              {book.format}
            </span>
            <p className="font-serif italic text-xs leading-tight text-[#EBE7E0] line-clamp-3">
              <HighlightText
                text={book.displayTitle}
                query={highlightQuery}
                highlightClassName="bg-amber-400/40 text-amber-200 font-bold px-0.5 rounded-xs"
              />
            </p>
            <p className="text-[11px] text-[#d6cec2] font-sans text-right truncate">
              <HighlightText
                text={book.author || 'Unknown Author'}
                query={highlightQuery}
                highlightClassName="bg-amber-400/40 text-amber-200 font-bold px-0.5 rounded-xs"
              />
            </p>
          </div>
        )}

        {/* Format Tag */}
        <div className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 z-20 px-1.5 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-black/70 text-white">
          {book.format}
        </div>

        {/* Top-Right Status Badges: Golden Star (Finished / Re-read) + Bookmark Count */}
        {(isEverFinished || bookmarkCount > 0) && (
          <div className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 z-20 flex flex-col items-end gap-1 pointer-events-none">
            {isEverFinished && (
              <div
                title={
                  completionCount > 1
                    ? `Finished ${completionCount} times${isRereading ? ' · Re-reading' : ''}`
                    : isRereading
                    ? 'Finished · Currently re-reading'
                    : 'Finished Book'
                }
                className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-extrabold bg-gradient-to-br from-amber-300 via-yellow-400 to-amber-500 text-[#2c1a04] shadow-[0_2px_10px_rgba(245,158,11,0.55)] border border-yellow-100/70 tabular-nums"
              >
                <Star className="w-2.5 h-2.5 fill-[#2c1a04] text-[#2c1a04] shrink-0" />
                {completionCount > 1 && <span>×{completionCount}</span>}
              </div>
            )}
            {bookmarkCount > 0 && (
              <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-[#5A5A40] dark:bg-[#C2410C] text-white shadow-2xs tabular-nums">
                <BookmarkIcon className="w-2.5 h-2.5 fill-current" />
                <span>{bookmarkCount}</span>
              </div>
            )}
          </div>
        )}

        {/* Missing File Alert */}
        {!book.isAvailable && (
          <div className="absolute inset-0 z-30 bg-black/75 flex flex-col items-center justify-center p-2 text-center text-red-200">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <span className="text-[11px] font-medium mt-0.5">Unavailable</span>
          </div>
        )}

        {/* Hairline Reading Progress Indicator at Bottom of Card */}
        <div
          className="absolute bottom-0 left-0 right-0 z-20 h-[3.5px] bg-black/35 dark:bg-black/75 overflow-hidden"
          title={
            percent >= 100
              ? 'Finished (100%)'
              : isRereading
              ? `Re-reading: ${percent}%`
              : percent > 0
              ? `Reading Progress: ${percent}%`
              : 'Unread'
          }
        >
          {percent > 0 ? (
            <div
              className={`h-full transition-all duration-300 ${
                percent >= 100
                  ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                  : isRereading
                  ? 'bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-400 shadow-[0_0_8px_rgba(251,191,36,0.85)]'
                  : 'bg-gradient-to-r from-amber-600 via-amber-500 to-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.9)]'
              }`}
              style={{ width: `${Math.min(100, Math.max(3, percent))}%` }}
            />
          ) : (
            <div className="h-full w-full bg-white/10 dark:bg-white/5" />
          )}
        </div>
      </button>

      {/* Book Metadata Below Cover */}
      <div className="w-full mt-2 px-0.5">
        <div className="flex items-start justify-between gap-1">
          <button
            type="button"
            onClick={() => onOpen(book)}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            <p className="text-xs font-semibold text-[#2D2A26] dark:text-[#F4EFE8] truncate group-hover:text-[#5A5A40] dark:group-hover:text-amber-400 transition-colors leading-tight">
              <HighlightText text={book.displayTitle} query={highlightQuery} />
            </p>
            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate mt-0.5 flex items-center justify-between">
              <span className="truncate">
                <HighlightText text={book.author || 'Unknown Author'} query={highlightQuery} />
              </span>
              {percent > 0 && (
                <span className="shrink-0 text-[11px] font-bold text-[#b45309] dark:text-amber-400 pl-1 tabular-nums">
                  {percent}%
                </span>
              )}
            </p>
          </button>

          {/* Action Menu Trigger Button */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={handleToggleMenu}
              aria-label="Book actions"
              aria-haspopup="menu"
              aria-expanded={showMenu}
              title="Book options"
              className={`relative inline-flex items-center justify-center p-2 -mr-1.5 -my-1 text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2D2A26] dark:hover:text-[#F4EFE8] rounded-xl hover:bg-[#E0D8CC]/60 dark:hover:bg-[#1e1e24] active:scale-95 transition-all after:content-[''] after:absolute after:-inset-2 ${
                showMenu ? 'bg-[#E0D8CC] dark:bg-[#1e1e24] text-[#2D2A26] dark:text-[#F4EFE8]' : ''
              }`}
            >
              <MoreVertical className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Floating Options Menu Overlay over Book (Portaled to document.body to prevent clipping) */}
      {showMenu && menuPos && typeof document !== 'undefined' && createPortal(
        <>
          {/* Lightweight non-intrusive click-away backdrop (does not black out whole screen) */}
          <div
            className="fixed inset-0 z-[9998] bg-black/10 dark:bg-black/30 backdrop-blur-[0.5px] cursor-default transition-opacity animate-in fade-in duration-100"
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(false);
            }}
          />

          {/* Quick Actions Floating Card appearing neatly over the book */}
          <div
            role="menu"
            aria-label={`Options for ${book.displayTitle}`}
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
            }}
            className="z-[9999] bg-white dark:bg-[#111115] rounded-2xl border-2 border-amber-500/40 dark:border-white/[0.12] shadow-2xl p-2 select-none font-sans-ui text-[#1c1917] dark:text-[#f4f4f5] animate-in fade-in zoom-in-95 duration-150 ring-1 ring-black/10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header: Title & Close Button */}
            <div className="flex items-center justify-between pb-1.5 mb-1 px-1 border-b border-stone-200 dark:border-stone-800">
              <div className="flex-1 min-w-0 pr-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#b45309] dark:text-amber-400">
                  Book Options
                </span>
                <p className="text-xs font-bold text-neutral-900 dark:text-neutral-50 truncate leading-tight">
                  {book.displayTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                }}
                aria-label="Close options menu"
                className="min-h-9 min-w-9 flex items-center justify-center rounded-lg text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Menu Items with High Contrast & Clear Color Coding */}
            <div className="space-y-0.5">
              {/* Change Cover - Prominently highlighted at top for quick access */}
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                  onEditCover(book);
                }}
                className="w-full px-2 py-1.5 rounded-xl text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/40 active:scale-[0.98] transition-all flex items-center gap-2 group"
              >
                <div className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                  <ImageIcon className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-emerald-900 dark:text-emerald-300 leading-tight">
                    Change Cover
                  </span>
                  <span className="block text-[11px] font-medium text-emerald-800 dark:text-emerald-400 truncate">
                    Upload image or artwork
                  </span>
                </div>
              </button>

              {/* Read Book */}
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                  onOpen(book);
                }}
                className="w-full px-2 py-1.5 rounded-xl text-left hover:bg-amber-50 dark:hover:bg-amber-950/40 active:scale-[0.98] transition-all flex items-center gap-2 group"
              >
                <div className="w-6 h-6 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                  <BookOpen className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-neutral-900 dark:text-neutral-100 leading-tight">
                    Read Book
                  </span>
                  <span className="block text-[11px] font-medium text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    {progress?.percentage ? `${progress.percentage}% completed` : 'Start reading'}
                  </span>
                </div>
              </button>

              {/* Rename */}
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                  onRename(book);
                }}
                className="w-full px-2 py-1.5 rounded-xl text-left hover:bg-blue-50 dark:hover:bg-blue-950/40 active:scale-[0.98] transition-all flex items-center gap-2 group"
              >
                <div className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                  <Edit3 className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-neutral-900 dark:text-neutral-100 leading-tight">
                    Rename
                  </span>
                  <span className="block text-[11px] font-medium text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    Edit title & author
                  </span>
                </div>
              </button>

              {/* Move / Reassign Space */}
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                  onMoveLibrary(book);
                }}
                className="w-full px-2 py-1.5 rounded-xl text-left hover:bg-purple-50 dark:hover:bg-purple-950/40 active:scale-[0.98] transition-all flex items-center gap-2 group"
              >
                <div className="w-6 h-6 rounded-lg bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                  <Folder className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-neutral-900 dark:text-neutral-100 leading-tight">
                    Reassign Space
                  </span>
                  <span className="block text-[11px] font-medium text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    Move to another shelf
                  </span>
                </div>
              </button>

              {/* Details */}
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                  onViewDetails(book);
                }}
                className="w-full px-2 py-1.5 rounded-xl text-left hover:bg-stone-100 dark:hover:bg-stone-800 active:scale-[0.98] transition-all flex items-center gap-2 group"
              >
                <div className="w-6 h-6 rounded-lg bg-stone-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                  <Info className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-neutral-900 dark:text-neutral-100 leading-tight">
                    Details
                  </span>
                  <span className="block text-[11px] font-medium text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    Format, size & info
                  </span>
                </div>
              </button>

              <div className="my-1 border-t border-stone-200 dark:border-stone-800" />

              {/* Remove Book */}
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                  onRemove(book);
                }}
                className="w-full px-2 py-1.5 rounded-xl text-left hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 active:scale-[0.98] transition-all flex items-center gap-2 group"
              >
                <div className="w-6 h-6 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                  <Trash2 className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="block text-xs font-bold leading-tight">
                    Remove Book
                  </span>
                  <span className="block text-[11px] text-red-700 dark:text-red-400 truncate">
                    Delete from library
                  </span>
                </div>
              </button>
            </div>
          </div>
        </>,
        document.body
      )}
      {/* Wooden shelf contact shadow & glide sheen */}
      {isRecentlySlid && variant === 'shelf' && (
        <motion.div
          initial={{ opacity: 0, scaleX: 0.2 }}
          animate={{ opacity: [0, 0.85, 0], scaleX: [0.2, 1.15, 0.9] }}
          transition={{ duration: 1.2, ease: 'easeOut' }}
          className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-4/5 h-2 bg-gradient-to-r from-amber-600/30 via-amber-400/60 to-amber-600/30 rounded-full pointer-events-none"
        />
      )}
    </motion.div>
  );
};

