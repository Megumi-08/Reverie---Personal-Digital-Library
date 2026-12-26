import React, { useState } from 'react';
import { Trash2, AlertTriangle, X, ShieldCheck, Layers } from 'lucide-react';
import { Library, Book } from '../types';
import { ModalShell } from './ModalShell';

interface DeleteLibraryModalProps {
  library: Library;
  libraries: Library[];
  books: Book[];
  onClose: () => void;
  onConfirmDelete: (libraryId: string, fallbackLibraryId?: string) => void;
}

export const DeleteLibraryModal: React.FC<DeleteLibraryModalProps> = ({
  library,
  libraries,
  books,
  onClose,
  onConfirmDelete,
}) => {
  const booksInLibrary = books.filter((b) => b.libraryId === library.id);
  const otherLibraries = libraries.filter((l) => l.id !== library.id);
  const [fallbackId, setFallbackId] = useState<string>(otherLibraries[0]?.id || '');

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="delete-library-modal-title"
      panelClassName="apple-glass-frosted border-2 border-red-500/40 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col text-[#2c241d] dark:text-[#f4efe8] animate-in zoom-in-95 duration-200 my-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-5 border-b border-red-500/20 bg-red-500/10">
        <div className="flex items-center gap-2.5 text-red-600 dark:text-red-400">
          <div className="w-9 h-9 rounded-2xl bg-red-500/20 flex items-center justify-center shrink-0 shadow-xs">
            <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400" />
          </div>
          <h3 id="delete-library-modal-title" className="font-display font-bold text-base text-red-700 dark:text-red-300">
            Delete Library Space?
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
          <div className="p-4 rounded-2xl surface-inset space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
                <Layers className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <h4 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8] truncate">
                  {library.name}
                </h4>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium truncate">
                  {library.description || 'Curated reading collection'}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-white/60 dark:border-white/10 flex items-center justify-between text-xs font-bold">
              <span className="text-[#6b5d4d] dark:text-[#b3a99b]">Books currently shelved:</span>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/20 tabular-nums">
                {booksInLibrary.length} {booksInLibrary.length === 1 ? 'book' : 'books'}
              </span>
            </div>
          </div>

          {booksInLibrary.length > 0 && otherLibraries.length > 0 && (
            <div className="space-y-1.5">
              <label htmlFor="delete-lib-fallback-shelf" className="text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] block uppercase tracking-wider">
                Move contained books to shelf:
              </label>
              <select
                id="delete-lib-fallback-shelf"
                value={fallbackId}
                onChange={(e) => setFallbackId(e.target.value)}
                className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm font-bold rounded-xl px-3 py-2.5 outline-none"
              >
                {otherLibraries.map((lib) => (
                  <option key={lib.id} value={lib.id} className="bg-stone-100 dark:bg-stone-900 text-stone-900 dark:text-stone-100">
                    {lib.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-emerald-800 dark:text-emerald-300">Safe Shelf Removal</p>
              <p className="mt-0.5 text-amber-900/90 dark:text-amber-200/90 text-[11px] font-medium">
                Deleting this custom space will not delete your book files. All contained books will be safely preserved in your selected library shelf.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/60 dark:border-white/10 bg-white/30 dark:bg-black/30 flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:bg-white/60 dark:hover:bg-white/10 transition-all"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onConfirmDelete(library.id, fallbackId);
              onClose();
            }}
            className="px-5 py-2.5 rounded-2xl bg-red-600 hover:bg-red-700 active:scale-95 text-white text-xs font-bold transition-all shadow-md shadow-red-600/20 flex items-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" /> Delete Space
          </button>
        </div>
    </ModalShell>
  );
};
