import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Library as LibraryIcon, ChevronDown, Check, Layers } from 'lucide-react';
import { Library, Book } from '../types';

interface SpaceSelectorDropdownProps {
  libraries: Library[];
  selectedLibraryId: string;
  onSelectLibrary: (libraryId: string) => void;
  books?: Book[];
  includeAllOption?: boolean;
  allLabel?: string;
  labelPrefix?: string;
  className?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  menuPlacement?: 'auto' | 'top' | 'bottom';
  matchTriggerWidth?: boolean;
}

interface FloatingMenuCoords {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
  openUpwards: boolean;
}

export const SpaceSelectorDropdown: React.FC<SpaceSelectorDropdownProps> = ({
  libraries,
  selectedLibraryId,
  onSelectLibrary,
  books = [],
  includeAllOption = false,
  allLabel = 'All Library Spaces',
  labelPrefix,
  className = '',
  disabled = false,
  size = 'md',
  menuPlacement = 'auto',
  matchTriggerWidth = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuCoords, setMenuCoords] = useState<FloatingMenuCoords | null>(null);

  const isFullWidth = matchTriggerWidth || /\bw-full\b/.test(className);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const preferredWidth = matchTriggerWidth
      ? Math.max(240, rect.width)
      : Math.min(288, vw - 16);
    const width = Math.min(preferredWidth, vw - 16);

    let left = matchTriggerWidth
      ? rect.left
      : vw >= 640
      ? rect.right - width
      : rect.left;
    left = Math.max(8, Math.min(left, vw - width - 8));

    const spaceBelow = Math.max(0, vh - rect.bottom - 12);
    const spaceAbove = Math.max(0, rect.top - 12);

    let openUpwards = false;
    if (menuPlacement === 'top') {
      openUpwards = spaceAbove >= 140 || spaceAbove > spaceBelow;
    } else if (menuPlacement === 'bottom') {
      openUpwards = spaceBelow < 140 && spaceAbove > spaceBelow;
    } else {
      openUpwards = spaceBelow < 220 && spaceAbove > spaceBelow;
    }

    const availableSpace = openUpwards ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(140, Math.min(288, availableSpace));

    if (openUpwards) {
      setMenuCoords({
        left,
        width,
        maxHeight,
        bottom: Math.max(8, vh - rect.top + 8),
        openUpwards: true,
      });
    } else {
      setMenuCoords({
        left,
        width,
        maxHeight,
        top: Math.max(8, rect.bottom + 8),
        openUpwards: false,
      });
    }
  }, [matchTriggerWidth, menuPlacement]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setMenuCoords(null);
      return;
    }
    updateMenuPosition();
  }, [isOpen, updateMenuPosition, libraries.length]);

  // Reposition on resize/scroll and close when clicking outside or pressing Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsOpen(false);
      }
    };

    const handleScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updateMenuPosition();
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isOpen, updateMenuPosition]);

  // Compute book counts per space
  const countsByLib = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of books) {
      map[b.libraryId] = (map[b.libraryId] || 0) + 1;
    }
    return map;
  }, [books]);

  const selectedLib = libraries.find((l) => l.id === selectedLibraryId);
  const displayLabel =
    selectedLibraryId === 'all' && includeAllOption
      ? allLabel
      : selectedLib?.name || (libraries.length > 0 ? libraries[0].name : 'Select Space');

  const selectedCount =
    selectedLibraryId === 'all' && includeAllOption
      ? books.length
      : selectedLib
      ? countsByLib[selectedLib.id] || 0
      : undefined;

  const handleSelect = (id: string) => {
    onSelectLibrary(id);
    setIsOpen(false);
  };

  const dropdownMenu = (
    <AnimatePresence>
      {isOpen && menuCoords && (
        <motion.div
          ref={menuRef}
          initial={{ opacity: 0, y: menuCoords.openUpwards ? 6 : -6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: menuCoords.openUpwards ? 6 : -6, scale: 0.97 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          style={{
            position: 'fixed',
            zIndex: 130,
            left: `${menuCoords.left}px`,
            width: `${menuCoords.width}px`,
            maxHeight: `${menuCoords.maxHeight}px`,
            top: menuCoords.top !== undefined ? `${menuCoords.top}px` : undefined,
            bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
            WebkitOverflowScrolling: 'touch',
          }}
          className="rounded-2xl bg-[#fcfaf5]/95 dark:bg-[#141418]/95 backdrop-blur-xl border border-black/10 dark:border-white/15 shadow-2xl p-1.5 space-y-1 overflow-y-auto overscroll-contain custom-scrollbar focus:outline-hidden font-sans-ui"
          role="listbox"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Header label */}
          <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] border-b border-black/5 dark:border-white/10 flex items-center justify-between sticky top-0 bg-[#fcfaf5]/95 dark:bg-[#141418]/95 backdrop-blur-md z-10 rounded-t-xl">
            <span>Select Space / Shelf</span>
            <span className="font-normal lowercase">
              {libraries.length} {libraries.length === 1 ? 'space' : 'spaces'}
            </span>
          </div>

          {/* Option: All Spaces */}
          {includeAllOption && (
            <button
              type="button"
              onClick={() => handleSelect('all')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-all cursor-pointer ${
                selectedLibraryId === 'all'
                  ? 'bg-amber-500/20 dark:bg-amber-500/30 text-amber-950 dark:text-amber-100 font-bold border border-amber-500/30 shadow-xs'
                  : 'text-[#2c241d] dark:text-[#f4efe8] hover:bg-black/5 dark:hover:bg-white/10 font-medium'
              }`}
              role="option"
              aria-selected={selectedLibraryId === 'all'}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-amber-500/15 dark:bg-amber-400/20 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Layers className="w-3.5 h-3.5" />
                </div>
                <div className="text-left min-w-0">
                  <p className="truncate leading-tight font-display font-bold">{allLabel}</p>
                  <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    View all shelves together
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-2">
                {books.length > 0 && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#c4bbb0]">
                    {books.length}
                  </span>
                )}
                {selectedLibraryId === 'all' && (
                  <Check className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                )}
              </div>
            </button>
          )}

          {includeAllOption && libraries.length > 0 && (
            <div className="h-px bg-black/5 dark:bg-white/10 my-1" />
          )}

          {/* Individual Library Spaces */}
          {libraries.map((lib) => {
            const isSelected = selectedLibraryId === lib.id;
            const count = countsByLib[lib.id] || 0;

            return (
              <button
                key={lib.id}
                type="button"
                onClick={() => handleSelect(lib.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-amber-500/20 dark:bg-amber-500/30 text-amber-950 dark:text-amber-100 font-bold border border-amber-500/30 shadow-xs'
                    : 'text-[#2c241d] dark:text-[#f4efe8] hover:bg-black/5 dark:hover:bg-white/10 font-medium'
                }`}
                role="option"
                aria-selected={isSelected}
                title={lib.name}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-6 h-6 rounded-lg bg-gradient-to-tr from-amber-600 to-amber-400 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <LibraryIcon className="w-3.5 h-3.5" />
                  </div>
                  <div className="text-left min-w-0">
                    <p className="truncate leading-tight font-display font-bold">{lib.name}</p>
                    {lib.description && (
                      <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate max-w-[160px]">
                        {lib.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-2">
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#c4bbb0]">
                    {count} {count === 1 ? 'book' : 'books'}
                  </span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                  )}
                </div>
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={containerRef} className={`relative inline-block text-left select-none ${className}`}>
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`group flex items-center justify-between gap-2.5 rounded-2xl apple-glass transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed border border-white/60 dark:border-white/10 hover:border-amber-500/40 focus:outline-hidden focus:ring-2 focus:ring-amber-500/30 ${
          isFullWidth ? 'w-full' : ''
        } ${size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 sm:py-2.5 text-xs sm:text-sm'} ${
          isOpen ? 'ring-2 ring-amber-500/40 bg-white/70 dark:bg-black/50' : 'bg-white/40 dark:bg-black/30'
        }`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-2 min-w-0">
          {labelPrefix && (
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] shrink-0">
              {labelPrefix}
            </span>
          )}

          <div className="w-5 h-5 rounded-lg bg-amber-500/15 dark:bg-amber-400/20 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
            {selectedLibraryId === 'all' ? (
              <Layers className="w-3 h-3" />
            ) : (
              <LibraryIcon className="w-3 h-3" />
            )}
          </div>

          <span
            className={`font-display font-bold text-[#2c241d] dark:text-[#f4efe8] truncate ${
              isFullWidth ? 'max-w-full' : 'max-w-[140px] sm:max-w-[200px] md:max-w-[240px]'
            }`}
          >
            {displayLabel}
          </span>

          {selectedCount !== undefined && books.length > 0 && (
            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 dark:bg-amber-400/20 text-[#92400e] dark:text-amber-300 shrink-0">
              {selectedCount}
            </span>
          )}
        </div>

        <motion.div
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          className="text-[#6b5d4d] dark:text-[#b3a99b] group-hover:text-[#b45309] dark:group-hover:text-amber-400 shrink-0 ml-1"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </motion.div>
      </button>

      {typeof document !== 'undefined' ? createPortal(dropdownMenu, document.body) : dropdownMenu}
    </div>
  );
};

