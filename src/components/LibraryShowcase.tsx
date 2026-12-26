import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Compass, ArrowRight, BookOpen, Shuffle, Layers, Plus, UploadCloud } from 'lucide-react';
import { Library, Book, ReadingProgress } from '../types';

interface LibraryShowcaseProps {
  libraries: Library[];
  books: Book[];
  progressMap?: Record<string, ReadingProgress>;
  onNavigateToLibrary: (libId: string) => void;
  onOpenBook: (book: Book) => void;
  onQuickAdd?: (files: File[], targetLibraryId: string) => void;
  className?: string;
}

export const LibraryShowcase: React.FC<LibraryShowcaseProps> = ({
  libraries,
  books,
  progressMap = {},
  onNavigateToLibrary,
  onOpenBook,
  onQuickAdd,
  className = '',
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [shuffleDirection, setShuffleDirection] = useState<1 | -1>(1);
  const [shuffleCount, setShuffleCount] = useState<number>(0);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Pick a random library on initial mount
  useEffect(() => {
    if (libraries.length > 0) {
      const randomIndex = Math.floor(Math.random() * libraries.length);
      setSelectedIndex(randomIndex);
    }
  }, [libraries.length]);

  const featuredLibrary = libraries[selectedIndex] || libraries[0];

  // Books belonging to this featured collection
  const libraryBooks = useMemo(() => {
    if (!featuredLibrary) return [];
    return books.filter((b) => b.libraryId === featuredLibrary.id);
  }, [books, featuredLibrary]);

  // Handle shuffle to another library with playful card-deck swap
  const handleShuffle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (libraries.length <= 1 || isAnimating) return;
    setIsAnimating(true);
    setShuffleDirection((prev) => (prev === 1 ? -1 : 1));
    setShuffleCount((c) => c + 1);
    let nextIndex = Math.floor(Math.random() * libraries.length);
    if (nextIndex === selectedIndex) {
      nextIndex = (selectedIndex + 1) % libraries.length;
    }
    setSelectedIndex(nextIndex);
    setTimeout(() => setIsAnimating(false), 500);
  };

  // Quick Add click handler
  const handleQuickAddClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    fileInputRef.current?.click();
  };

  // File input change handler
  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const fileList = Array.from(e.target.files);
      const validFiles = fileList.filter((f) => {
        const lower = f.name.toLowerCase();
        return lower.endsWith('.pdf') || lower.endsWith('.epub');
      });

      if (validFiles.length > 0 && featuredLibrary) {
        onQuickAdd?.(validFiles, featuredLibrary.id);
      }
      e.target.value = '';
    }
  };

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const fileList = Array.from(e.dataTransfer.files);
      const validFiles = fileList.filter((f) => {
        const lower = f.name.toLowerCase();
        return lower.endsWith('.pdf') || lower.endsWith('.epub');
      });

      if (validFiles.length > 0 && featuredLibrary) {
        onQuickAdd?.(validFiles, featuredLibrary.id);
      }
    }
  };

  if (!featuredLibrary) return null;

  const totalPagesInLib = libraryBooks.reduce((acc, b) => acc + (b.pageCount || 0), 0);

  return (
    <section className={`space-y-3 font-sans-ui select-none ${className}`}>
      {/* Hidden file input for Quick Add targeting this featured library */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.epub,application/pdf,application/epub+zip,application/octet-stream"
        multiple
        aria-label={`Quick add PDF or EPUB files to ${featuredLibrary.name}`}
        className="sr-only"
        onChange={handleFileInputChange}
      />

      {/* Section Header with Unboxed Metadata & Action Controls */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
          <h2 className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold">
            Library Showcase
          </h2>
          <span className="text-xs text-[#6b5d4d] dark:text-[#b3a99b]">·</span>
          <span className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium hidden sm:inline">
            Featured Space
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Quick Add Header Button */}
          <button
            type="button"
            onClick={handleQuickAddClick}
            title={`Import a book specifically into "${featuredLibrary.name}"`}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-pill text-xs font-semibold text-[#5b4d3f] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8] hover:border-amber-500/40 transition-all active:scale-95 cursor-pointer shadow-xs group/quick"
          >
            <Plus className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 group-hover/quick:rotate-90 transition-transform duration-200" />
            <span>Quick Add</span>
          </button>

          {libraries.length > 1 && (
            <button
              type="button"
              onClick={handleShuffle}
              title="Discover another space"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-pill text-xs font-semibold text-[#5b4d3f] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8] transition-all active:scale-95 cursor-pointer shadow-xs whitespace-nowrap"
            >
              <span
                key={shuffleCount}
                className={`inline-flex items-center justify-center ${
                  isAnimating ? 'rev-shuffle-icon-active' : ''
                }`}
              >
                <Shuffle className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
              </span>
              <span className="hidden sm:inline">Shuffle Space</span>
            </button>
          )}
        </div>
      </div>

      {/* Featured Showcase Card with Deck-Swap Transition & Drag & Drop Import Support */}
      <AnimatePresence mode="wait">
        <motion.div
          key={featuredLibrary.id}
          initial={{ opacity: 0, x: 26 * shuffleDirection, rotate: 1.2 * shuffleDirection, scale: 0.96 }}
          animate={{ opacity: 1, x: 0, rotate: 0, scale: 1 }}
          exit={{ opacity: 0, x: -24 * shuffleDirection, rotate: -1.1 * shuffleDirection, scale: 0.96 }}
          transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`apple-glass-frosted rounded-3xl p-6 sm:p-7 md:p-8 relative overflow-hidden transition-all duration-300 border shadow-lg group ${
            isDragOver
              ? 'border-amber-500 ring-4 ring-amber-500/20 bg-amber-500/5'
              : 'border-white/70 dark:border-white/10'
          }`}
        >
          {/* Drag Overlay Hint */}
          {isDragOver && (
            <div className="absolute inset-0 z-30 bg-amber-500/10 flex flex-col items-center justify-center pointer-events-none space-y-2 border-2 border-dashed border-amber-500/60 rounded-2xl m-2 animate-in fade-in">
              <UploadCloud className="w-10 h-10 text-[#b45309] dark:text-amber-400 motion-safe:animate-bounce" />
              <p className="font-display font-bold text-sm sm:text-base text-amber-900 dark:text-amber-200">
                Drop files to add directly to {featuredLibrary.name}
              </p>
              <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                Supports .PDF and .EPUB formats
              </p>
            </div>
          )}

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            {/* Left: Space Narrative & Description */}
            <div className="space-y-3.5 max-w-xl">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[#6b5d4d] dark:text-[#b3a99b]">
                <span className="tabular-nums">{libraryBooks.length} {libraryBooks.length === 1 ? 'Volume' : 'Volumes'}</span>
                {totalPagesInLib > 0 && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums">{totalPagesInLib.toLocaleString()} pages</span>
                  </>
                )}
              </div>

              <div>
                <h3 className="font-display font-bold text-2xl sm:text-3xl text-[#2D2A26] dark:text-[#F4EFE8] tracking-tight leading-tight">
                  {featuredLibrary.name}
                </h3>
                <p className="text-xs sm:text-sm text-[#5b4d3f] dark:text-[#c4bbb0] mt-1.5 leading-relaxed font-medium">
                  {featuredLibrary.description || 'A Reverie collection for curated literary works.'}
                </p>
              </div>

              {/* Action Buttons: Explore Shelf + Quick Add into this Featured Library */}
              <div className="pt-1 flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => onNavigateToLibrary(featuredLibrary.id)}
                  className="min-h-[42px] px-5 py-2.5 glass-button-primary rounded-2xl text-xs font-bold text-white transition-all shadow-md flex items-center gap-2 active:scale-95 cursor-pointer"
                >
                  <span>Explore Collection Shelf</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>

                {/* Primary Quick Add Button */}
                <button
                  type="button"
                  onClick={handleQuickAddClick}
                  title={`Import book specifically into "${featuredLibrary.name}"`}
                  className="min-h-[42px] px-4 py-2.5 rounded-2xl glass-pill hover:border-amber-500/40 text-xs font-bold text-[#2D2A26] dark:text-[#F4EFE8] flex items-center gap-2 transition-all shadow-xs active:scale-95 cursor-pointer group/btn"
                >
                  <Plus className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 group-hover/btn:scale-110 transition-transform" />
                  <span>Quick Add</span>
                </button>
              </div>
            </div>

            {/* Right: Featured Books Visual Ribbon */}
            <div className="lg:w-auto shrink-0 pt-2 lg:pt-0">
              {libraryBooks.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] font-bold px-1">
                    <span>In this Collection</span>
                    <span>Tap to Read</span>
                  </div>

                  <div className="flex items-center gap-3 sm:gap-4 overflow-x-auto no-scrollbar py-2 px-1">
                    {libraryBooks.slice(0, 4).map((book, idx) => {
                      const bookProgress = progressMap[book.id];
                      const bookPercent = bookProgress?.percentage || 0;

                      return (
                        <button
                          key={book.id}
                          type="button"
                          onClick={() => onOpenBook(book)}
                          aria-label={`Read ${book.displayTitle}`}
                          title={`Read "${book.displayTitle}" by ${book.author || 'Unknown'}`}
                          className="group/book cursor-pointer flex flex-col items-center space-y-1.5 shrink-0 text-center"
                        >
                          {/* Book Cover with 3D Float Elevation */}
                          <div
                            className="w-20 sm:w-22 md:w-24 h-28 sm:h-32 md:h-34 rounded-xl bg-stone-900 shadow-md group-hover/book:shadow-xl group-hover/book:-translate-y-1.5 transition-all duration-300 relative overflow-hidden border border-white/60 dark:border-white/10 flex items-center justify-center text-center p-1"
                            style={{
                              transform: `rotate(${idx % 2 === 0 ? '-1.5deg' : '1.5deg'})`,
                            }}
                          >
                            {book.coverUrl ? (
                              <img
                                src={book.coverUrl}
                                alt={book.displayTitle}
                                className="w-full h-full object-cover rounded-lg"
                              />
                            ) : (
                              <div className="p-2 space-y-1 text-white">
                                <BookOpen className="w-5 h-5 mx-auto opacity-70" />
                                <p className="font-display italic text-[11px] leading-tight line-clamp-2">
                                  {book.displayTitle}
                                </p>
                              </div>
                            )}

                            {/* Format & Progress Badge */}
                            {bookPercent > 0 && (
                              <div className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-md bg-black/75 text-[11px] font-bold text-amber-300 font-mono tabular-nums">
                                {bookPercent}%
                              </div>
                            )}
                          </div>

                          <div className="w-20 sm:w-22 md:w-24 text-center">
                            <p className="text-[11px] font-bold text-[#2D2A26] dark:text-[#F4EFE8] truncate group-hover/book:text-[#b45309] dark:group-hover/book:text-amber-400 transition-colors">
                              {book.displayTitle}
                            </p>
                            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                              {book.author || 'Author'}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-5 sm:p-6 rounded-2xl border border-dashed border-black/15 dark:border-white/15 text-center space-y-3 max-w-xs mx-auto lg:mx-0 bg-white/30 dark:bg-black/20">
                  <Layers className="w-6 h-6 mx-auto text-[#6b5d4d] dark:text-[#b3a99b]" />
                  <div>
                    <p className="text-xs font-semibold text-[#2D2A26] dark:text-[#F4EFE8]">
                      No volumes yet in this space
                    </p>
                    <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
                      Import directly or assign existing books.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleQuickAddClick}
                    className="w-full py-2 px-3 rounded-xl glass-button-primary text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-xs cursor-pointer active:scale-95"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Quick Add Book</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </section>
  );
};
