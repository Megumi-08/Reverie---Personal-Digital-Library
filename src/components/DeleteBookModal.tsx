import React from 'react';
import { Trash2, X, ShieldCheck, BookOpen } from 'lucide-react';
import { Book } from '../types';
import { ModalShell } from './ModalShell';
import { formatMiddleTruncate } from '../utils/formatFileName';

interface DeleteBookModalProps {
  book: Book;
  onClose: () => void;
  onConfirmDelete: (book: Book) => void;
}

export const DeleteBookModal: React.FC<DeleteBookModalProps> = ({
  book,
  onClose,
  onConfirmDelete,
}) => {
  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="delete-book-modal-title"
      panelClassName="apple-glass-frosted border-2 border-red-500/40 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col text-[#2c241d] dark:text-[#f4efe8] animate-in zoom-in-95 duration-200 my-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-5 border-b border-red-500/20 bg-red-500/10">
        <div className="flex items-center gap-2.5 text-red-600 dark:text-red-400">
          <div className="w-9 h-9 rounded-2xl bg-red-500/20 flex items-center justify-center shrink-0 shadow-xs">
            <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400" />
          </div>
          <h3 id="delete-book-modal-title" className="font-display font-bold text-base text-red-700 dark:text-red-300">
            Remove Book from REVERIE?
          </h3>
        </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-full glass-pill text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-[#f4efe8] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-4 p-3.5 rounded-2xl surface-inset">
            <div className="w-14 h-20 rounded-xl overflow-hidden shrink-0 border border-white/40 dark:border-white/10 bg-stone-200 dark:bg-stone-800 shadow-sm flex items-center justify-center">
              {book.coverUrl ? (
                <img src={book.coverUrl} alt={book.displayTitle} className="w-full h-full object-cover" />
              ) : (
                <BookOpen className="w-5 h-5 text-[#6b5d4d] dark:text-[#b3a99b]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="inline-block px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-500/15 text-[#92400e] dark:text-amber-300 mb-1 border border-amber-500/20">
                {book.format.toUpperCase()}
              </div>
              <h4 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8] truncate">
                {book.displayTitle}
              </h4>
              <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] truncate font-serif italic mt-0.5">
                {book.author || 'Unknown Author'}
              </p>
              <p
                title={book.originalFileName}
                className="text-[11px] font-mono text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 truncate"
              >
                {formatMiddleTruncate(book.originalFileName, 34)}
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-emerald-800 dark:text-emerald-300">Disk Protection Guaranteed</p>
              <p className="mt-0.5 text-amber-900/90 dark:text-amber-200/90 text-[11px] font-medium">
                Your physical file on your computer/phone will <span className="font-bold underline">not</span> be deleted. This action only removes the book and its bookmarks from your REVERIE library index.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/60 dark:border-white/10 bg-white/30 dark:bg-black/30 flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:bg-white/60 dark:hover:bg-white/10 transition-all whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onConfirmDelete(book);
              onClose();
            }}
            className="px-5 py-2.5 rounded-2xl bg-red-600 hover:bg-red-700 active:scale-95 text-white text-xs font-bold transition-all shadow-md shadow-red-600/25 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-4 h-4 shrink-0" /> Remove Book
          </button>
        </div>
    </ModalShell>
  );
};
