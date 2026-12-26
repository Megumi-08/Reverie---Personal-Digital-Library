import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, Check, Layers } from 'lucide-react';
import { Library, Book } from '../types';

interface SpaceFilterDropdownProps {
  libraries: Library[];
  selectedId: string;
  books?: Book[];
  onSelect: (id: string) => void;
  className?: string;
}

export const SpaceFilterDropdown: React.FC<SpaceFilterDropdownProps> = ({
  libraries,
  selectedId,
  books = [],
  onSelect,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close when clicking outside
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

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Find currently selected space
  const currentLibrary = libraries.find((l) => l.id === selectedId);

  // Compute book counts per library
  const bookCountMap = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of books) {
      map[b.libraryId] = (map[b.libraryId] || 0) + 1;
    }
    return map;
  }, [books]);

  const handleItemClick = (id: string) => {
    onSelect(id);
    setIsOpen(false);
  };

  return (
    <div ref={dropdownRef} className={`relative inline-block text-xs font-sans-ui ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`group flex items-center justify-between gap-2.5 px-3.5 py-1.5 rounded-2xl glass-pill transition-all duration-200 select-none cursor-pointer border ${
          isOpen
            ? 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200 shadow-sm ring-2 ring-amber-500/20'
            : 'border-white/60 dark:border-white/10 text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/30 hover:bg-white/70 dark:hover:bg-white/10'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
            <div className="w-4 h-4 rounded-full bg-amber-500/20 flex items-center justify-center text-[#b45309] dark:text-amber-400 shrink-0">
              <Layers className="w-2.5 h-2.5" />
            </div>

          <span className="font-bold truncate max-w-[140px] sm:max-w-[200px]">
            {selectedId === 'all' ? 'All Library Spaces' : currentLibrary?.name || 'Selected Space'}
          </span>

          {/* Count pill badge */}
          <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums shrink-0">
            {selectedId === 'all'
              ? `${libraries.length}`
              : `${bookCountMap[selectedId] || 0}`}
          </span>
        </div>

        <ChevronDown
          className={`w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180' : 'group-hover:translate-y-0.5'
          }`}
        />
      </button>

      {/* Luxury Glassmorphic Dropdown Menu */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            role="listbox"
            className="absolute right-0 top-full mt-2 w-72 sm:w-80 max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 z-50 bg-[#faf6f0]/95 dark:bg-[#111115]/95 backdrop-blur-xl border border-amber-500/20 dark:border-white/[0.1] shadow-2xl shadow-black/50 text-[#2c241d] dark:text-[#f4f4f5] overflow-hidden"
          >
            {/* Header label */}
            <div className="px-3 py-1.5 flex items-center justify-between text-[11px] uppercase font-bold tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] border-b border-black/5 dark:border-white/5 mb-1">
              <span>Filter by Space</span>
              <span>{libraries.length} Spaces</span>
            </div>

            <div className="max-h-64 overflow-y-auto custom-scrollbar space-y-1">
              {/* Option: All Library Spaces */}
              <button
                type="button"
                role="option"
                aria-selected={selectedId === 'all'}
                onClick={() => handleItemClick('all')}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-all duration-150 cursor-pointer ${
                  selectedId === 'all'
                    ? 'bg-amber-500/15 text-amber-900 dark:text-amber-200 font-bold border border-amber-500/30'
                    : 'text-[#5a4d41] dark:text-[#c4bbb0] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-5 h-5 rounded-lg bg-amber-500/15 flex items-center justify-center text-[#b45309] dark:text-amber-400 shrink-0">
                    <Layers className="w-3 h-3" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-xs truncate">All Library Spaces</p>
                    <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                      View all shelves together
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
                    {books.length} {books.length === 1 ? 'book' : 'books'}
                  </span>
                  {selectedId === 'all' && (
                    <Check className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                  )}
                </div>
              </button>

              {/* Individual Library Spaces */}
              {libraries.map((lib) => {
                const isSelected = selectedId === lib.id;
                const count = bookCountMap[lib.id] || 0;

                return (
                  <button
                    key={lib.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleItemClick(lib.id)}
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
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
                        {count} {count === 1 ? 'book' : 'books'}
                      </span>
                      {isSelected && (
                        <Check className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
