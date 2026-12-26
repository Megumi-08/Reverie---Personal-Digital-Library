import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, Check, Layers } from 'lucide-react';
import { Library, Book } from '../types';

interface SpaceSelectDropdownProps {
  libraries: Library[];
  selectedId: string;
  onSelect: (id: string) => void;
  books?: Book[];
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}

export const SpaceSelectDropdown: React.FC<SpaceSelectDropdownProps> = ({
  libraries,
  selectedId,
  onSelect,
  books = [],
  disabled = false,
  className = '',
  placeholder = 'Select a Library Space',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const selectedLibrary = libraries.find((l) => l.id === selectedId) || libraries[0];

  // Book count per library
  const countMap = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of books) {
      map[b.libraryId] = (map[b.libraryId] || 0) + 1;
    }
    return map;
  }, [books]);

  const handleSelect = (libId: string) => {
    if (disabled) return;
    onSelect(libId);
    setIsOpen(false);
  };

  return (
    <div ref={dropdownRef} className={`relative w-full text-xs font-sans-ui select-none ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl apple-glass transition-all duration-200 cursor-pointer border ${
          disabled
            ? 'opacity-50 cursor-not-allowed'
            : isOpen
            ? 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/20 shadow-xs'
            : 'border-white/60 dark:border-white/10 text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/30'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-5 h-5 rounded-lg bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
            <Layers className="w-3 h-3" />
          </div>
          <span className="font-bold text-xs truncate">
            {selectedLibrary ? selectedLibrary.name : placeholder}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {books.length > 0 && selectedLibrary && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
              {countMap[selectedLibrary.id] || 0} books
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {/* Floating Animated List */}
      <AnimatePresence>
        {isOpen && !disabled && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            role="listbox"
            className="absolute left-0 right-0 top-full mt-1.5 w-full rounded-2xl p-1.5 z-50 bg-[#faf6f0]/95 dark:bg-[#111115]/95 backdrop-blur-xl border border-amber-500/25 dark:border-white/[0.1] shadow-2xl shadow-black/50 text-[#2c241d] dark:text-[#f4f4f5] max-h-60 overflow-y-auto custom-scrollbar"
          >
            {libraries.map((lib) => {
              const isSelected = selectedId === lib.id;
              const count = countMap[lib.id] || 0;

              return (
                <button
                  key={lib.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelect(lib.id)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-all duration-150 cursor-pointer ${
                    isSelected
                      ? 'bg-amber-500/15 text-amber-900 dark:text-amber-200 font-bold border border-amber-500/30'
                      : 'text-[#5a4d41] dark:text-[#c4bbb0] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-amber-500/80 shadow-xs" />
                    <div className="min-w-0">
                      <p className="font-bold text-xs truncate">{lib.name}</p>
                      {lib.description && (
                        <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                          {lib.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {books.length > 0 && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
                        {count} {count === 1 ? 'book' : 'books'}
                      </span>
                    )}
                    {isSelected && (
                      <Check className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                    )}
                  </div>
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
