import React, { useState } from 'react';
import { X, Check, Sparkles } from 'lucide-react';
import { Library } from '../types';
import { ModalShell } from './ModalShell';

interface CreateLibraryModalProps {
  libraryToEdit?: Library;
  onClose: () => void;
  onSave: (library: Library) => void;
}

export const CreateLibraryModal: React.FC<CreateLibraryModalProps> = ({
  libraryToEdit,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(libraryToEdit?.name || '');
  const themeId = libraryToEdit?.themeId || 'british-library';
  const [description, setDescription] = useState(libraryToEdit?.description || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const newLibrary: Library = {
      id: libraryToEdit?.id || `lib-${Date.now()}`,
      name: name.trim(),
      themeId,
      description: description.trim(),
      createdAt: libraryToEdit?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    onSave(newLibrary);
    onClose();
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="create-library-modal-title"
      panelClassName="apple-glass-frosted rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col text-[#2c241d] dark:text-[#f4efe8] my-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-5 border-b border-white/60 dark:border-white/10 bg-white/30 dark:bg-black/30">
        <h3 id="create-library-modal-title" className="font-display font-bold text-lg text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-[#b45309] dark:text-amber-400" />
          {libraryToEdit ? 'Edit Library Space' : 'Create Library Space'}
        </h3>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-full glass-pill text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-[#f4efe8] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto max-h-[75svh]">
          <div>
            <label htmlFor="create-lib-name" className="block text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] mb-1.5 uppercase tracking-wider">
              Library Space Name:
            </label>
            <input
              id="create-lib-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Existential Books, Sci-Fi Classics"
              className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-2xl px-4 py-3 outline-none font-bold"
            />
          </div>

          <div>
            <label htmlFor="create-lib-description" className="block text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] mb-1.5 uppercase tracking-wider">
              Description (Optional):
            </label>
            <input
              id="create-lib-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Philosophical novels & short stories"
              className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-2xl px-4 py-3 outline-none font-medium"
            />
          </div>

          {/* Footer */}
          <div className="pt-3 border-t border-white/60 dark:border-white/10 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:bg-white/60 dark:hover:bg-white/10 transition-all"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 active:scale-95"
            >
              <Check className="w-4 h-4" /> Save Library
            </button>
          </div>
        </form>
    </ModalShell>
  );
};
