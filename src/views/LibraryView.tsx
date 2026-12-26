import React, { useState, useEffect, useRef } from 'react';
import { Plus, Filter, LayoutGrid, BookOpen, Search, FolderPlus, UploadCloud, Trash2 } from 'lucide-react';
import { Book, Library, ReadingProgress, LibraryTheme } from '../types';
import { Bookshelf } from '../components/Bookshelf';
import { LIBRARY_THEMES } from '../data/themes';
import { SpaceSelectorDropdown } from '../components/SpaceSelectorDropdown';
import { UploadConfirmationModal } from '../components/UploadConfirmationModal';
import { safeStorageGet, safeStorageSet } from '../utils/safeBrowser';

interface LibraryViewProps {
  books: Book[];
  libraries: Library[];
  progressMap: Record<string, ReadingProgress>;
  bookmarkCounts: Record<string, number>;
  onOpenBook: (book: Book) => void;
  onEditCover: (book: Book) => void;
  onRename: (book: Book) => void;
  onMoveLibrary: (book: Book) => void;
  onViewDetails: (book: Book) => void;
  onRemove: (book: Book) => void;
  onCreateLibrary: () => void;
  onOpenDirectoryPicker: (targetLibraryId?: string) => void;
  onEditLibrary?: (lib: Library) => void;
  onDeleteLibrary?: (lib: Library) => void;
  selectedLibraryId?: string | null;
  recentlySlidBookId?: string | null;
  hasSampleBooks?: boolean;
  onClearSampleBooks?: () => void;
  onImportFiles?: (
    files: File[],
    options?: {
      title?: string;
      author?: string;
      libraryId?: string;
      coverUrl?: string;
    }
  ) => Promise<{ count: number; lastBook?: Book }>;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  books,
  libraries,
  progressMap,
  bookmarkCounts,
  onOpenBook,
  onEditCover,
  onRename,
  onMoveLibrary,
  onViewDetails,
  onRemove,
  onCreateLibrary,
  onOpenDirectoryPicker,
  onEditLibrary,
  onDeleteLibrary,
  selectedLibraryId,
  recentlySlidBookId,
  hasSampleBooks = false,
  onClearSampleBooks,
  onImportFiles,
}) => {
  const [activeTab, setActiveTab] = useState<'shelves' | 'all'>('shelves');
  const [formatFilter, setFormatFilter] = useState<'all' | 'pdf' | 'epub' | 'unfinished' | 'finished'>('all');
  const [selectedLibFilter, setSelectedLibFilter] = useState<string>(() => {
    if (selectedLibraryId) return selectedLibraryId;
    const saved = safeStorageGet('session', 'reverie_selected_space_filter');
    if (saved) return saved;
    return 'all';
  });

  // Direct Shelf Book Upload State
  const [activeUploadShelfId, setActiveUploadShelfId] = useState<string | undefined>(undefined);
  const [selectedUploadFiles, setSelectedUploadFiles] = useState<File[]>([]);
  const [showUploadModal, setShowUploadModal] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (selectedLibraryId) {
      setSelectedLibFilter(selectedLibraryId);
      safeStorageSet('session', 'reverie_selected_space_filter', selectedLibraryId);
      safeStorageSet('session', 'reverie_selected_space_id', selectedLibraryId);
    } else if (selectedLibraryId === null) {
      setSelectedLibFilter('all');
    }
  }, [selectedLibraryId]);

  const handleTriggerUpload = (targetShelfId?: string) => {
    const fallbackShelf =
      targetShelfId || (selectedLibFilter !== 'all' ? selectedLibFilter : libraries[0]?.id);
    setActiveUploadShelfId(fallbackShelf);
    if (fallbackShelf) {
      safeStorageSet('session', 'reverie_selected_space_filter', fallbackShelf);
      safeStorageSet('session', 'reverie_selected_space_id', fallbackShelf);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const fileArray = Array.from(fileList);
    setSelectedUploadFiles(fileArray);
    setShowUploadModal(true);
  };

  // Filter books
  const filteredBooks = books.filter((bk) => {
    if (formatFilter === 'pdf' && bk.format !== 'pdf') return false;
    if (formatFilter === 'epub' && bk.format !== 'epub') return false;
    const prog = progressMap[bk.id]?.percentage || 0;
    if (formatFilter === 'unfinished' && prog >= 100) return false;
    if (formatFilter === 'finished' && prog < 100) return false;
    if (selectedLibFilter !== 'all' && bk.libraryId !== selectedLibFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-300 font-sans-ui">
      <h1 className="sr-only">Library Spaces</h1>
      {/* Hidden File Input for Direct Book Uploads into Specific Shelves */}
      <input
        type="file"
        ref={fileInputRef}
        className="sr-only"
        accept=".pdf,.epub,application/pdf,application/epub+zip,application/octet-stream"
        multiple
        aria-label="Upload PDF or EPUB books to shelf"
        onChange={handleFileChange}
      />

      {/* Top Glass Controls Bar */}
      <div className="p-3.5 sm:p-4 rounded-3xl apple-glass flex flex-wrap items-center justify-between gap-3 shadow-sm">
        {/* Tab Switcher */}
        <div className="flex items-center gap-1 p-1 bg-black/5 dark:bg-white/10 rounded-2xl">
          <button
            onClick={() => setActiveTab('shelves')}
            className={`px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'shelves'
                ? 'bg-white dark:bg-[#1d1d22] text-[#b45309] dark:text-amber-400 shadow-sm'
                : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
            }`}
          >
            Visual Shelves
          </button>
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs font-bold transition-all tabular-nums whitespace-nowrap cursor-pointer ${
              activeTab === 'all'
                ? 'bg-white dark:bg-[#1d1d22] text-[#b45309] dark:text-amber-400 shadow-sm'
                : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
            }`}
          >
            All Books ({filteredBooks.length})
          </button>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              handleTriggerUpload(
                selectedLibFilter !== 'all' ? selectedLibFilter : libraries[0]?.id
              )
            }
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-2xl glass-pill hover:bg-black/5 dark:hover:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            title="Import book into current space"
          >
            <FolderPlus className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>Upload Book</span>
          </button>

          <button
            onClick={onCreateLibrary}
            className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" /> <span>New Space</span>
          </button>
        </div>
      </div>

      {/* Filter Tags & Space Selector Bar — Clean single-row scrollable chips on mobile */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 -mx-1 px-1 flex-nowrap">
          <span className="text-[#6b5d4d] dark:text-[#b3a99b] font-bold shrink-0 mr-0.5 text-[11px] uppercase tracking-wider whitespace-nowrap">
            Filter:
          </span>
          {[
            { id: 'all', label: 'All' },
            { id: 'pdf', label: 'PDFs' },
            { id: 'epub', label: 'EPUBs' },
            { id: 'unfinished', label: 'Unfinished' },
            { id: 'finished', label: 'Finished' },
          ].map((tag) => (
            <button
              key={tag.id}
              onClick={() => setFormatFilter(tag.id as any)}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 text-[11px] sm:text-xs whitespace-nowrap cursor-pointer ${
                formatFilter === tag.id
                  ? 'glass-button-primary shadow-xs'
                  : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0]'
              }`}
            >
              {tag.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between sm:justify-start gap-2 shrink-0 w-full lg:w-auto">
          <span className="text-[#6b5d4d] dark:text-[#b3a99b] font-bold text-[11px] shrink-0 uppercase tracking-wider whitespace-nowrap">
            Space:
          </span>
          <SpaceSelectorDropdown
            libraries={libraries}
            selectedLibraryId={selectedLibFilter}
            onSelectLibrary={(id) => {
              setSelectedLibFilter(id);
              safeStorageSet('session', 'reverie_selected_space_filter', id);
            }}
            books={books}
            includeAllOption={true}
            allLabel="All Library Spaces"
            size="sm"
          />
        </div>
      </div>

      {/* Clear Sample Books / Start Your Own Library Banner */}
      {hasSampleBooks && (
        <div className="rounded-2xl apple-glass px-4 py-3 border border-[#6D28D9]/20 dark:border-[#C084FC]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#231A26] dark:text-[#F6F2FA]">
              Sample books are currently shown
            </p>
            <p className="text-[11px] text-[#5E5163] dark:text-[#C5BAD1] mt-0.5">
              Upload your first PDF or EPUB to clear these demo books automatically, or clear them right now.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {onClearSampleBooks && (
              <button
                type="button"
                onClick={onClearSampleBooks}
                className="min-h-[36px] px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#5E5163] dark:text-[#C5BAD1] hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Clear Samples</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleTriggerUpload(libraries.find((l) => l.name.toLowerCase().includes('main'))?.id || libraries[0]?.id)}
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl glass-button-primary text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5 shrink-0" />
              <span>Upload First Book</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <h2 className="sr-only">{activeTab === 'shelves' ? 'Curated Bookshelves' : 'All Indexed Books'}</h2>
      {activeTab === 'shelves' ? (
        <div className="space-y-8">
          {libraries
            .filter((lib) => selectedLibFilter === 'all' || lib.id === selectedLibFilter)
            .map((lib) => {
              const theme: LibraryTheme = LIBRARY_THEMES[lib.themeId] || LIBRARY_THEMES['british-library'];
              const libBooks = filteredBooks.filter((bk) => bk.libraryId === lib.id);

              return (
                <Bookshelf
                  key={lib.id}
                  title={lib.name}
                  theme={theme}
                  books={libBooks}
                  progressMap={progressMap}
                  bookmarkCounts={bookmarkCounts}
                  onOpenBook={onOpenBook}
                  onEditCover={onEditCover}
                  onRename={onRename}
                  onMoveLibrary={onMoveLibrary}
                  onViewDetails={onViewDetails}
                  onRemove={onRemove}
                  onImportToShelf={() => handleTriggerUpload(lib.id)}
                  onEditShelf={onEditLibrary ? () => onEditLibrary(lib) : undefined}
                  onDeleteShelf={
                    onDeleteLibrary && libraries.length > 1 ? () => onDeleteLibrary(lib) : undefined
                  }
                  recentlySlidBookId={recentlySlidBookId}
                />
              );
            })}
        </div>
      ) : (
        /* All Books Grid View */
        <Bookshelf
          title="All Indexed Books"
          books={filteredBooks}
          progressMap={progressMap}
          bookmarkCounts={bookmarkCounts}
          onOpenBook={onOpenBook}
          onEditCover={onEditCover}
          onRename={onRename}
          onMoveLibrary={onMoveLibrary}
          onViewDetails={onViewDetails}
          onRemove={onRemove}
          onImportToShelf={() =>
            handleTriggerUpload(
              selectedLibFilter !== 'all' ? selectedLibFilter : libraries[0]?.id
            )
          }
          recentlySlidBookId={recentlySlidBookId}
        />
      )}

      {/* Upload Confirmation Modal for Direct Space Uploads */}
      <UploadConfirmationModal
        isOpen={showUploadModal}
        onClose={() => {
          setShowUploadModal(false);
          setSelectedUploadFiles([]);
          setActiveUploadShelfId(undefined);
        }}
        files={selectedUploadFiles}
        libraries={libraries}
        existingBooks={books}
        defaultLibraryId={activeUploadShelfId}
        onConfirmUpload={async (filesToUpload, options) => {
          if (!onImportFiles) return { count: 0 };
          return await onImportFiles(filesToUpload, {
            ...options,
            libraryId: options?.libraryId || activeUploadShelfId,
          });
        }}
        onOpenBook={onOpenBook}
        onNavigateToLibrary={(libId) => setSelectedLibFilter(libId)}
      />
    </div>
  );
};
