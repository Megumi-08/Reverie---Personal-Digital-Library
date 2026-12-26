import React from 'react';
import { motion } from 'motion/react';
import { Book, ReadingProgress, LibraryTheme } from '../types';
import { BookCard } from './BookCard';
import { Plus, Trash2, Edit3, BookOpen } from 'lucide-react';

interface BookshelfProps {
  title: string;
  theme?: LibraryTheme;
  books: Book[];
  progressMap: Record<string, ReadingProgress>;
  bookmarkCounts?: Record<string, number>;
  onOpenBook: (book: Book) => void;
  onEditCover: (book: Book) => void;
  onRename: (book: Book) => void;
  onMoveLibrary: (book: Book) => void;
  onViewDetails: (book: Book) => void;
  onRemove: (book: Book) => void;
  onImportToShelf?: () => void;
  onDeleteShelf?: () => void;
  onEditShelf?: () => void;
  highlightQuery?: string;
  recentlySlidBookId?: string | null;
}

export const Bookshelf: React.FC<BookshelfProps> = ({
  title,
  theme,
  books,
  progressMap,
  bookmarkCounts = {},
  onOpenBook,
  onEditCover,
  onRename,
  onMoveLibrary,
  onViewDetails,
  onRemove,
  onImportToShelf,
  onDeleteShelf,
  onEditShelf,
  highlightQuery,
  recentlySlidBookId,
}) => {
  const shelfStyle = theme?.shelfClass || 'wooden-shelf';

  return (
    <div className="space-y-3 my-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h3 className="font-display font-bold text-lg md:text-xl text-[#2c241d] dark:text-[#f4efe8] tracking-tight">
            {title}
          </h3>
          <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#eae2d5] dark:bg-[#18181c] text-[#6b5d4d] dark:text-[#c8c0b5] font-semibold border border-transparent dark:border-white/[0.08] tabular-nums whitespace-nowrap shrink-0">
            {books.length} {books.length === 1 ? 'book' : 'books'}
          </span>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-auto">
          {onEditShelf && (
            <button
              onClick={onEditShelf}
              aria-label={`Edit ${title}`}
              title="Edit Space"
              className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 rounded-lg text-[#6b5d4d] dark:text-[#b3a99b] hover:bg-[#eae2d5] dark:hover:bg-[#1c1c22] transition-colors text-xs inline-flex items-center justify-center font-medium shrink-0"
            >
              <Edit3 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </button>
          )}

          {onDeleteShelf && (
            <button
              onClick={onDeleteShelf}
              aria-label={`Delete ${title}`}
              title="Delete Space"
              className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 rounded-lg text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors text-xs inline-flex items-center justify-center font-medium shrink-0"
            >
              <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </button>
          )}

          {onImportToShelf && (
            <button
              onClick={onImportToShelf}
              className="min-h-10 sm:min-h-8 px-2 text-xs font-semibold text-[#b45309] hover:text-[#92400e] dark:text-amber-400 dark:hover:text-amber-300 inline-flex items-center gap-1 hover:underline transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" /> Add Books
            </button>
          )}
        </div>
      </div>

      {/* Bookshelf Container */}
      <div className="relative pt-5 pb-3 px-3 sm:px-6 rounded-2xl bg-[#fcf9f2]/70 dark:bg-[#0e0e11] border border-[#e2d5c3]/80 dark:border-white/[0.07] shadow-sm transition-colors duration-300">
        {books.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-center text-[#6b5d4d] dark:text-[#b3a99b]">
            <div className="w-14 h-14 rounded-2xl bg-[#f4efe8] dark:bg-[#16161b] border border-[#e2d5c3] dark:border-white/[0.08] flex items-center justify-center shadow-inner mb-3">
              <BookOpen className="w-6 h-6 text-[#b45309] dark:text-amber-400" />
            </div>
            <p className="font-display font-semibold text-sm text-[#2c241d] dark:text-[#f4efe8]">This shelf is empty</p>
            <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-1 max-w-xs">
              Your books are waiting in your device directories. Assign or import books here.
            </p>
            {onImportToShelf && (
              <button
                onClick={onImportToShelf}
                className="mt-4 px-4 py-2 rounded-xl bg-[#b45309] text-white text-xs font-semibold hover:bg-[#92400e] transition-all shadow-sm"
              >
                + Add First Book
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-12">
            {/* Shelf Row */}
            <div className="relative pt-2 pb-4">
              <div className="flex items-end gap-5 sm:gap-8 overflow-x-auto pb-4 scrollbar-thin px-2 pt-2">
                {books.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    progress={progressMap[book.id]}
                    bookmarkCount={bookmarkCounts[book.id] || 0}
                    onOpen={onOpenBook}
                    onEditCover={onEditCover}
                    onRename={onRename}
                    onMoveLibrary={onMoveLibrary}
                    onViewDetails={onViewDetails}
                    onRemove={onRemove}
                    highlightQuery={highlightQuery}
                    isRecentlySlid={recentlySlidBookId === book.id}
                  />
                ))}
              </div>

              {/* 3D Wooden/Themed Shelf Bar with Physics Slide Friction Effect */}
              <div className={`relative w-full h-4 rounded-md mt-1 ${shelfStyle} overflow-hidden`}>
                {recentlySlidBookId && books.some((b) => b.id === recentlySlidBookId) && (
                  <motion.div
                    initial={{ opacity: 0, scaleX: 0.15 }}
                    animate={{ opacity: [0, 0.9, 0], scaleX: [0.15, 1, 0.9] }}
                    transition={{ duration: 1.4, ease: 'easeOut' }}
                    className="absolute inset-0 bg-amber-400/40 rounded-md pointer-events-none"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
