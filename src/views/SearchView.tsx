import React, { useState, useEffect, useRef } from 'react';
import { Search, X, BookOpen, AlertCircle, History, ArrowUpRight, Trash2, LayoutGrid, Library as LibraryIcon } from 'lucide-react';
import { Book, ReadingProgress, Library } from '../types';
import { Bookshelf } from '../components/Bookshelf';
import { BookCard } from '../components/BookCard';
import { getSearchHistory, addSearchHistory, removeSearchHistory, clearSearchHistory } from '../db/storage';

interface SearchViewProps {
  books: Book[];
  libraries: Library[];
  progressMap: Record<string, ReadingProgress>;
  bookmarkCounts: Record<string, number>;
  initialQuery?: string;
  onOpenBook: (book: Book) => void;
  onEditCover: (book: Book) => void;
  onRename: (book: Book) => void;
  onMoveLibrary: (book: Book) => void;
  onViewDetails: (book: Book) => void;
  onRemove: (book: Book) => void;
}

export const SearchView: React.FC<SearchViewProps> = ({
  books,
  libraries,
  progressMap,
  bookmarkCounts,
  initialQuery = '',
  onOpenBook,
  onEditCover,
  onRename,
  onMoveLibrary,
  onViewDetails,
  onRemove,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [filterFormat, setFilterFormat] = useState<'all' | 'pdf' | 'epub'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'shelf'>('grid');
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSearchHistory(getSearchHistory());
  }, []);

  // Close history dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowHistory(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSearchSubmit = (searchTerm: string) => {
    setQuery(searchTerm);
    if (searchTerm.trim()) {
      const updated = addSearchHistory(searchTerm.trim());
      setSearchHistory(updated);
    }
    setShowHistory(false);
  };

  const handleRemoveHistoryItem = (e: React.MouseEvent, term: string) => {
    e.stopPropagation();
    const updated = removeSearchHistory(term);
    setSearchHistory(updated);
  };

  const handleClearHistory = () => {
    clearSearchHistory();
    setSearchHistory([]);
  };

  const libMap = libraries.reduce((acc, l) => {
    acc[l.id] = l.name;
    return acc;
  }, {} as Record<string, string>);

  const searchResults = books.filter((bk) => {
    if (filterFormat !== 'all' && bk.format !== filterFormat) return false;
    if (!query.trim()) return true;

    const q = query.toLowerCase().trim();
    const matchTitle = bk.displayTitle.toLowerCase().includes(q);
    const matchAuthor = bk.author.toLowerCase().includes(q);
    const matchFile = bk.originalFileName.toLowerCase().includes(q);
    const matchLib = (libMap[bk.libraryId] || '').toLowerCase().includes(q);
    const matchDesc = (bk.description || '').toLowerCase().includes(q);

    return matchTitle || matchAuthor || matchFile || matchLib || matchDesc;
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-300 font-sans-ui">
      <h1 className="sr-only">Search Books</h1>
      {/* Search Input Container */}
      <div
        ref={containerRef}
        className="apple-glass p-4 sm:p-5 rounded-3xl space-y-3.5 transition-all relative z-30"
      >
        <div
          onClick={() => inputRef.current?.focus()}
          className="relative cursor-text"
        >
          <Search
            aria-hidden="true"
            className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 z-10 text-[#5E5163] dark:text-[#C5BAD1] pointer-events-none"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            aria-label="Search books by title, author, library space, or filename"
            onFocus={() => setShowHistory(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowHistory(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleSearchSubmit(query);
              }
            }}
            placeholder="Search by title, author, library space, or filename..."
            className="w-full apple-glass-input text-[#2c241d] dark:text-[#F4EFE8] placeholder-[#6b5d4d] dark:placeholder-[#9a9083] text-base sm:text-sm md:text-base rounded-2xl pl-12 pr-12 py-3.5 outline-none font-sans-ui"
          />
          {query && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setQuery('');
                setShowHistory(true);
                inputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="absolute right-2 top-1/2 -translate-y-1/2 min-h-10 min-w-10 flex items-center justify-center text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-[#f4efe8] rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {/* Search History Dropdown — solid opaque elevated surface floating cleanly above book cards */}
          {showHistory && searchHistory.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-[#221C30] border border-[#231A26]/12 dark:border-white/12 rounded-2xl shadow-2xl z-50 p-2 text-xs space-y-1 animate-in fade-in zoom-in-95">
              <div className="flex items-center justify-between px-3 py-1.5 text-[11px] uppercase font-bold tracking-wider text-[#6b5d4d] dark:text-[#b3a99b]">
                <div className="flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                  <span>Recent Searches</span>
                </div>
                <button
                  onClick={handleClearHistory}
                  className="hover:text-red-500 transition-colors font-bold"
                >
                  Clear History
                </button>
              </div>

              {searchHistory.map((term) => (
                <div
                  key={term}
                  className="flex items-center justify-between px-2 py-1 rounded-xl hover:bg-white/60 dark:hover:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] font-medium transition-colors group"
                >
                  <button
                    type="button"
                    onClick={() => handleSearchSubmit(term)}
                    className="flex-1 flex items-center gap-2 px-1 py-1 text-left cursor-pointer min-w-0"
                  >
                    <Search className="w-3.5 h-3.5 text-[#6b5d4d] dark:text-[#b3a99b] group-hover:text-[#b45309] dark:group-hover:text-amber-400 shrink-0" />
                    <span className="truncate">{term}</span>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => handleRemoveHistoryItem(e, term)}
                      aria-label={`Remove ${term} from search history`}
                      className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b] hover:text-red-500 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 transition-all"
                      title="Remove from history"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#6b5d4d] dark:text-[#b3a99b] opacity-70 pointer-events-none" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Compact Single-Row Format Segmented Control + View Switcher */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#231A26]/10 dark:border-white/10">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#231A26]/8 dark:border-white/8 min-w-0">
            <span className="hidden xs:inline text-[#5E5163] dark:text-[#B5A9C4] uppercase tracking-wider text-[10px] font-bold pl-2 pr-1.5 whitespace-nowrap shrink-0">
              Format
            </span>
            {(['all', 'pdf', 'epub'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFilterFormat(fmt)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg uppercase text-[11px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  filterFormat === fmt
                    ? 'glass-button-primary shadow-xs'
                    : 'text-[#5E5163] dark:text-[#B5A9C4] hover:text-[#231A26] dark:hover:text-[#F6F2FA]'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-0.5 bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#231A26]/8 dark:border-white/8 p-0.5 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              title="Grid View"
              className={`min-h-8 min-w-8 px-2 py-1 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-[#332948] text-[#C2410C] dark:text-[#FB923C] shadow-xs'
                  : 'text-[#5E5163] dark:text-[#B5A9C4] hover:text-[#231A26] dark:hover:text-[#F6F2FA]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('shelf')}
              aria-label="Shelf view"
              title="Shelf View"
              className={`min-h-8 min-w-8 px-2 py-1 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                viewMode === 'shelf'
                  ? 'bg-white dark:bg-[#332948] text-[#C2410C] dark:text-[#FB923C] shadow-xs'
                  : 'text-[#5E5163] dark:text-[#B5A9C4] hover:text-[#231A26] dark:hover:text-[#F6F2FA]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Shelf</span>
            </button>
          </div>
        </div>
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <h2 className="font-display font-bold text-lg text-[#2c241d] dark:text-[#f4efe8]">
            {query.trim() ? `Results for "${query.trim()}"` : 'All REVERIE Books'}
          </h2>
          {query.trim() && (
            <span className="hidden sm:inline-block text-[11px] bg-amber-500/15 text-[#92400e] dark:text-amber-300 px-2 py-0.5 rounded-full font-semibold">
              Highlighted matches
            </span>
          )}
        </div>
        <span className="text-xs font-bold px-3 py-1 rounded-full surface-inset text-[#6b5d4d] dark:text-[#c8c0b5] tabular-nums">
          {searchResults.length} {searchResults.length === 1 ? 'book' : 'books'} found
        </span>
      </div>

      {searchResults.length === 0 ? (
        <div className="py-16 text-center text-[#6b5d4d] dark:text-[#b3a99b] apple-glass rounded-3xl space-y-2">
          <Search className="w-7 h-7 mx-auto text-[#b45309] dark:text-amber-400" />
          <p className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">No books found matching your query</p>
          <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b]">Try searching for title, author name, or format.</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="apple-glass p-4 sm:p-6 rounded-3xl space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6 justify-items-center">
            {searchResults.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                progress={progressMap[book.id]}
                bookmarkCount={bookmarkCounts[book.id] || 0}
                onOpen={(bk) => {
                  if (query.trim()) addSearchHistory(query.trim());
                  onOpenBook(bk);
                }}
                onEditCover={onEditCover}
                onRename={onRename}
                onMoveLibrary={onMoveLibrary}
                onViewDetails={onViewDetails}
                onRemove={onRemove}
                variant="grid"
                highlightQuery={query}
              />
            ))}
          </div>
        </div>
      ) : (
        <Bookshelf
          title={query.trim() ? 'Search Matches' : 'Local Collection'}
          books={searchResults}
          progressMap={progressMap}
          bookmarkCounts={bookmarkCounts}
          highlightQuery={query}
          onOpenBook={(bk) => {
            if (query.trim()) addSearchHistory(query.trim());
            onOpenBook(bk);
          }}
          onEditCover={onEditCover}
          onRename={onRename}
          onMoveLibrary={onMoveLibrary}
          onViewDetails={onViewDetails}
          onRemove={onRemove}
        />
      )}
    </div>
  );
};


