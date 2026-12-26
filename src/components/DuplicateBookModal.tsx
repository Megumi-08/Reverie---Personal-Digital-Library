import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, BookOpen, ArrowRight, X, Library as LibraryIcon } from 'lucide-react';
import { Book, Library } from '../types';
import { ModalShell } from './ModalShell';

interface DuplicateBookModalProps {
  isOpen: boolean;
  bookTitle: string;
  existingBook?: Book;
  libraries?: Library[];
  onClose: () => void;
  onOpenBook?: (book: Book) => void;
  onNavigateToLibrary?: (libraryId: string) => void;
}

export const DuplicateBookModal: React.FC<DuplicateBookModalProps> = ({
  isOpen,
  bookTitle,
  existingBook,
  libraries = [],
  onClose,
  onOpenBook,
  onNavigateToLibrary,
}) => {
  if (!isOpen) return null;

  const assignedLib = existingBook
    ? libraries.find((l) => l.id === existingBook.libraryId)
    : undefined;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      backdropId="duplicate-book-modal-backdrop"
      backdropClassName="select-none"
      ariaLabelledBy="duplicate-book-modal-title"
      panelClassName="w-full max-w-md my-auto"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        transition={{ type: 'spring', stiffness: 480, damping: 28 }}
        className="apple-glass-frosted rounded-3xl w-full overflow-hidden shadow-2xl flex flex-col text-[#2c241d] dark:text-[#f4efe8] border border-amber-500/30"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-amber-500/20 bg-amber-500/10 dark:bg-amber-500/15">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/20 text-[#92400e] dark:text-amber-400 border border-amber-500/30 flex items-center justify-center shadow-xs">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 id="duplicate-book-modal-title" className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">
                Duplicate Book Detected
              </h3>
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                Library Duplicate Check
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-xl text-[#6b5d4d] dark:text-[#b3a99b] hover:text-stone-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            title="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4">
          {/* Main Pop Message */}
          <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-900 dark:text-amber-200 leading-relaxed space-y-1">
            <p className="font-display font-bold text-sm sm:text-base">
              A book named "{bookTitle}" is already in your library.
            </p>
            <p className="text-xs text-amber-900/90 dark:text-amber-300/90">
              To avoid duplicates and keep your shelf organized, this file was not imported again.
            </p>
          </div>

          {/* Existing Book Card Preview */}
          {existingBook && (
            <div className="p-3.5 rounded-2xl bg-white/40 dark:bg-white/5 border border-white/60 dark:border-white/10 flex items-center gap-3">
              <div className="w-14 h-20 rounded-xl bg-stone-900 overflow-hidden shrink-0 shadow-sm border border-white/20 flex items-center justify-center">
                {existingBook.coverUrl ? (
                  <img
                    src={existingBook.coverUrl}
                    alt={existingBook.displayTitle}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <BookOpen className="w-5 h-5 text-amber-400 opacity-75" />
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-1">
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-[#92400e] dark:text-amber-300 font-bold uppercase tracking-wider border border-amber-500/20">
                  {existingBook.format.toUpperCase()}
                </span>
                <h4 className="font-display font-bold text-xs sm:text-sm text-[#2c241d] dark:text-[#f4efe8] truncate">
                  {existingBook.displayTitle}
                </h4>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                  {existingBook.author || 'Author'}
                </p>
                {assignedLib && (
                  <p className="text-[11px] font-semibold text-[#b45309] dark:text-amber-400 flex items-center gap-1">
                    <LibraryIcon className="w-3 h-3" />
                    <span>In Space: {assignedLib.name}</span>
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/60 dark:border-white/10 bg-white/30 dark:bg-black/30 flex items-center justify-end gap-2.5">
          {existingBook && onOpenBook && (
            <button
              onClick={() => {
                onClose();
                onOpenBook(existingBook);
              }}
              className="px-4 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Read Now</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {existingBook && onNavigateToLibrary && (
            <button
              onClick={() => {
                onClose();
                onNavigateToLibrary(existingBook.libraryId);
              }}
              className="px-4 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-all cursor-pointer"
            >
              View on Shelf
            </button>
          )}

          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8] transition-all cursor-pointer"
          >
            Got it
          </button>
        </div>
      </motion.div>
    </ModalShell>
  );
};
