import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  FileText,
  BookOpen,
  Check,
  X,
  Loader2,
  FolderPlus,
  ArrowRight,
  Library as LibraryIcon,
  Sparkles,
  Edit3,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Book, Library } from '../types';
import { quickInspectFileMetadata, quickInspectFileMetadataMobile, InspectedBookMetadata } from '../utils/bookParser';
import { findDuplicateBook } from '../utils/duplicateChecker';
import { SpaceSelectorDropdown } from './SpaceSelectorDropdown';
import { ModalShell } from './ModalShell';
import { getReadableErrorMessage } from '../utils/safeBrowser';
import { FriendlyErrorCard } from './FriendlyErrorCard';
import { recordDiagnosticError, type DiagnosticEntry } from '../services/diagnosticsService';
import { formatMiddleTruncate } from '../utils/formatFileName';

interface UploadConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  files: File[];
  libraries: Library[];
  existingBooks?: Book[];
  defaultLibraryId?: string;
  onConfirmUpload: (
    files: File[],
    options?: {
      title?: string;
      author?: string;
      libraryId?: string;
      coverUrl?: string;
    }
  ) => Promise<{ count: number; lastBook?: Book }>;
  onOpenBook?: (book: Book) => void;
  onNavigateToLibrary?: (libraryId: string) => void;
}

export const UploadConfirmationModal: React.FC<UploadConfirmationModalProps> = ({
  isOpen,
  onClose,
  files,
  libraries,
  existingBooks = [],
  defaultLibraryId,
  onConfirmUpload,
  onOpenBook,
  onNavigateToLibrary,
}) => {
  const [isInspecting, setIsInspecting] = useState(true);
  const [inspectedList, setInspectedList] = useState<InspectedBookMetadata[]>([]);
  
  // Editable fields for single-book confirmation
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [selectedLibraryId, setSelectedLibraryId] = useState<string>(
    defaultLibraryId || (libraries.some((l) => l.id === 'lib-main') ? 'lib-main' : libraries[0]?.id || 'lib-main')
  );

  // Uploading state
  const [isUploading, setIsUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadDiagEntry, setUploadDiagEntry] = useState<DiagnosticEntry | null>(null);

  // Completed state
  const [completedBook, setCompletedBook] = useState<Book | null>(null);

  // Synchronize target space when modal opens or defaultLibraryId changes
  useEffect(() => {
    if (isOpen) {
      if (defaultLibraryId) {
        setSelectedLibraryId(defaultLibraryId);
      } else {
        const hasMain = libraries.some((l) => l.id === 'lib-main');
        setSelectedLibraryId(hasMain ? 'lib-main' : libraries[0]?.id || 'lib-main');
      }
    }
  }, [isOpen, defaultLibraryId, libraries]);

  // Inspect files whenever modal opens with fresh files
  useEffect(() => {
    if (!isOpen || files.length === 0) {
      setInspectedList([]);
      setIsInspecting(false);
      setIsUploading(false);
      setCompletedBook(null);
      setUploadPercent(0);
      setUploadError(null);
      setUploadDiagEntry(null);
      return;
    }

    let isCancelled = false;
    setIsInspecting(true);
    setIsUploading(false);
    setCompletedBook(null);
    setUploadError(null);

    async function inspectAll() {
      const isMobile =
        typeof window !== 'undefined' &&
        (window.innerWidth < 768 ||
          /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));

      const results: InspectedBookMetadata[] = [];
      for (const file of files) {
        if (isCancelled) return;
        try {
          // On mobile phone screen when uploading > 2 books, use lightweight mobile inspection
          // to eliminate browser memory spikes and OOM crashes
          const inspected =
            isMobile && files.length > 2
              ? await quickInspectFileMetadataMobile(file)
              : await quickInspectFileMetadata(file);
          results.push(inspected);

          // Yield to event loop on mobile phone to keep the UI smooth and avoid watchdog timeouts
          if (isMobile) {
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
        } catch (err) {
          console.warn('Inspection fallback for:', file.name, err);
          results.push({
            file,
            fileName: file.name,
            format: file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'epub',
            fileSizeStr: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
            title: file.name.replace(/\.(pdf|epub)$/i, '').replace(/[_.-]/g, ' '),
            author: 'Local Author',
            pageCount: 1,
          });
        }
      }

      if (!isCancelled) {
        setInspectedList(results);
        if (results.length > 0) {
          setTitle(results[0].title);
          setAuthor(results[0].author);
        }
        setIsInspecting(false);
      }
    }

    inspectAll();

    return () => {
      isCancelled = true;
    };
  }, [isOpen, files]);

  const isSingle = files.length === 1;
  const primaryItem = inspectedList[0];

  // Check for duplicates in the library
  const singleCandidateTitle = isSingle ? (title.trim() || primaryItem?.title || '') : '';
  const singleDuplicate = isSingle && primaryItem
    ? findDuplicateBook(existingBooks, {
        title: singleCandidateTitle,
        fileName: primaryItem.fileName,
      })
    : undefined;

  const duplicateInfoMap = new Map<number, Book | undefined>();
  let duplicateCount = 0;
  if (isOpen && inspectedList.length > 0) {
    inspectedList.forEach((item, idx) => {
      const dup = findDuplicateBook(existingBooks, {
        title: item.title,
        fileName: item.fileName,
      });
      duplicateInfoMap.set(idx, dup);
      if (dup) duplicateCount++;
    });
  }

  const allAreDuplicates = !isSingle && inspectedList.length > 0 && duplicateCount === inspectedList.length;

  const handleConfirm = async () => {
    // If single file is duplicate, block upload
    if (singleDuplicate) return;

    // Filter out duplicates in multi-file upload
    const filesToUpload = isSingle
      ? files
      : files.filter((_, idx) => !duplicateInfoMap.get(idx));

    if (filesToUpload.length === 0) return;

    setIsUploading(true);
    setUploadError(null);
    setUploadPercent(15);
    setUploadStatus('Reading file binary...');

    try {
      setUploadPercent(45);
      setUploadStatus('Extracting content and indexing pages...');

      const res = await onConfirmUpload(filesToUpload, {
        title: isSingle ? title.trim() : undefined,
        author: isSingle ? author.trim() : undefined,
        libraryId: selectedLibraryId,
        coverUrl: isSingle ? primaryItem?.coverUrl : undefined,
      });

      if (res.count === 0) {
        const errMsg = 'No books were imported. Verify the file is not damaged or already in your library.';
        setUploadError(errMsg);
        setUploadDiagEntry(
          recordDiagnosticError({
            code: 'REV-IMP-001',
            module: 'Book Imports',
            operation: 'Confirm document upload',
            technicalSummary: errMsg,
            severity: 'warning',
          })
        );
        setIsUploading(false);
        return;
      }

      setUploadPercent(100);
      setUploadStatus(isSingle ? 'Document saved to REVERIE.' : 'All documents imported.');

      const isMobile =
        typeof window !== 'undefined' &&
        (window.innerWidth < 768 ||
          /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));

      if (isSingle && res.lastBook) {
        setCompletedBook(res.lastBook);
      } else {
        // Multi-book upload: smoothly close modal so user lands directly in their space shelf
        setTimeout(() => {
          onClose();
        }, isMobile ? 450 : 800);
      }
    } catch (err) {
      console.error('Upload error in confirmation modal:', err);
      setUploadError(getReadableErrorMessage(err, 'Failed to save document to local storage.'));
      setUploadDiagEntry(
        recordDiagnosticError({
          code: 'REV-IMP-004',
          module: 'Book Imports',
          operation: 'Commit imported book to local library',
          error: err,
        })
      );
      setIsUploading(false);
    }
  };

  if (!isOpen || files.length === 0) return null;

  return (
    <ModalShell
      isOpen={isOpen && files.length > 0}
      onClose={onClose}
      disableEscape={isUploading}
      backdropId="upload-confirmation-backdrop"
      backdropClassName="select-none"
      ariaLabelledBy="upload-confirmation-modal-title"
      panelClassName="w-full max-w-lg my-auto"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        transition={{ type: 'spring', stiffness: 500, damping: 30 }}
        className="apple-glass-frosted rounded-3xl w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[88dvh] overflow-hidden shadow-2xl flex flex-col text-[#2c241d] dark:text-[#f4efe8] border border-white/60 dark:border-white/15"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-white/60 dark:border-white/10 bg-white/40 dark:bg-black/40 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-amber-600 to-amber-400 flex items-center justify-center text-white shadow-md shadow-amber-500/25 shrink-0">
              <FileText className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 id="upload-confirmation-modal-title" className="font-display font-bold text-base sm:text-lg text-[#2c241d] dark:text-[#f4efe8] leading-tight truncate">
                {completedBook
                  ? 'Document Added to REVERIE'
                  : isSingle
                  ? 'Confirm Document Upload'
                  : `Confirm Upload (${files.length} Documents)`}
              </h3>
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
                {completedBook
                  ? 'Your book is indexed and ready to read'
                  : 'Review metadata before importing into your personal library'}
              </p>
            </div>
          </div>

          {!isUploading && (
            <button
              onClick={onClose}
              aria-label="Close modal"
              className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-xl text-[#6b5d4d] dark:text-[#b3a99b] hover:text-stone-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              title="Cancel (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Content Body */}
        <div
          className="p-4 sm:p-6 space-y-4 flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y custom-scrollbar"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {uploadError && (
            <FriendlyErrorCard
              compact
              code={uploadDiagEntry?.code || 'REV-IMP-004'}
              title="Import Did Not Complete"
              explanation={uploadError}
              module="Book Imports"
              operation="Import selected document"
              technicalSummary={uploadError}
              diagnosticEntry={uploadDiagEntry}
              onContinue={() => {
                setUploadError(null);
                setUploadDiagEntry(null);
              }}
              continueLabel="Dismiss"
            />
          )}

          {/* 1. Loading / Inspecting State */}
          {isInspecting && (
            <div className="py-8 flex flex-col items-center justify-center gap-3 text-center">
              <div className="w-10 h-10 border-3 border-amber-500 border-t-transparent rounded-full motion-safe:animate-spin" />
              <div className="space-y-1">
                <p className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                  Reading Document Metadata...
                </p>
                <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b]">
                  Analyzing page counts, author details & cover art
                </p>
              </div>
            </div>
          )}

          {/* 2. Success Completed State */}
          {!isInspecting && completedBook && (
            <div className="space-y-4 animate-in fade-in zoom-in-95">
              <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    Added to Library
                  </p>
                  <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 truncate">
                    Saved to local IndexedDB storage.
                  </p>
                </div>
              </div>

              {/* Book Card Summary */}
              <div className="p-4 rounded-2xl bg-white/40 dark:bg-white/5 border border-white/60 dark:border-white/10 flex items-center gap-3.5">
                <div className="w-16 h-22 rounded-xl bg-stone-800 overflow-hidden shrink-0 shadow-md border border-white/20 flex items-center justify-center">
                  {completedBook.coverUrl ? (
                    <img
                      src={completedBook.coverUrl}
                      alt={completedBook.displayTitle}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <BookOpen className="w-6 h-6 text-amber-400 opacity-75" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-[#92400e] dark:text-amber-300 font-bold uppercase tracking-wider border border-amber-500/20">
                    {completedBook.format.toUpperCase()}
                  </span>
                  <h4 className="font-display font-bold text-sm sm:text-base text-[#2c241d] dark:text-[#f4efe8] truncate">
                    {completedBook.displayTitle}
                  </h4>
                  <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] truncate font-medium">
                    {completedBook.author}
                  </p>
                  <p className="text-[11px] text-[#b45309] dark:text-amber-400 font-bold">
                    {completedBook.pageCount} pages • {completedBook.fileSize}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* 3. Single File Confirmation Form */}
          {!isInspecting && !completedBook && isSingle && primaryItem && (
            <div className="space-y-4 pb-1">
              {/* Question Banner or Duplicate Alert */}
              {singleDuplicate ? (
                <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-900 dark:text-amber-200 text-xs font-medium flex items-center gap-2.5">
                  <AlertCircle className="w-5 h-5 text-[#b45309] dark:text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-display font-bold text-xs sm:text-sm">
                      A book named &ldquo;{singleDuplicate.displayTitle}&rdquo; is already in your library.
                    </p>
                    <p className="text-[11px] text-amber-900/90 dark:text-amber-300/90 mt-0.5">
                      To avoid duplicates and keep your shelf organized, this document was not imported again.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-[#92400e] dark:text-amber-300 text-xs font-medium flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0" />
                  <span>
                    Do you want to upload <strong className="font-bold">"{primaryItem.title}"</strong> to REVERIE?
                  </span>
                </div>
              )}

              {/* Book Preview Card */}
              <div className="p-4 rounded-2xl bg-white/40 dark:bg-white/5 border border-white/60 dark:border-white/10 flex flex-col sm:flex-row gap-4 items-center sm:items-start">
                {/* Cover Preview */}
                <div className="w-24 sm:w-28 h-34 sm:h-40 rounded-2xl bg-stone-900 overflow-hidden shadow-lg border border-white/20 shrink-0 flex items-center justify-center relative group">
                  {primaryItem.coverUrl ? (
                    <img
                      src={primaryItem.coverUrl}
                      alt={primaryItem.title}
                      className="w-full h-full object-cover rounded-xl"
                    />
                  ) : (
                    <BookOpen className="w-8 h-8 text-amber-400 opacity-75" />
                  )}
                  <div className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-black/80 text-[11px] font-mono font-bold text-amber-300 uppercase">
                    {primaryItem.format}
                  </div>
                </div>

                {/* Editable Metadata Fields */}
                <div className="flex-1 min-w-0 w-full space-y-3">
                  <div>
                    <label htmlFor="upload-confirm-title" className="text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] block mb-1">
                      Display Title
                    </label>
                    <input
                      id="upload-confirm-title"
                      type="text"
                      value={title}
                      disabled={isUploading}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Book title"
                      className="w-full px-3 py-2 rounded-xl apple-glass text-base sm:text-sm font-display font-bold text-[#2c241d] dark:text-[#f4efe8] border border-white/60 dark:border-white/10 focus:outline-hidden focus:ring-2 focus:ring-amber-500/40"
                    />
                  </div>

                  <div>
                    <label htmlFor="upload-confirm-author" className="text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] block mb-1">
                      Author
                    </label>
                    <input
                      id="upload-confirm-author"
                      type="text"
                      value={author}
                      disabled={isUploading}
                      onChange={(e) => setAuthor(e.target.value)}
                      placeholder="Author name"
                      className="w-full px-3 py-2 rounded-xl apple-glass text-base sm:text-sm font-sans text-[#2c241d] dark:text-[#f4efe8] border border-white/60 dark:border-white/10 focus:outline-hidden focus:ring-2 focus:ring-amber-500/40"
                    />
                  </div>

                  {/* Metadata Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b3a99b]">
                    <span className="px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/10">
                      {primaryItem.fileSizeStr}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/10">
                      ~{primaryItem.pageCount} Pages
                    </span>
                    <span
                      title={primaryItem.fileName}
                      className="px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/10 font-mono max-w-[185px] truncate"
                    >
                      {formatMiddleTruncate(primaryItem.fileName, 26)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Target Space / Library Dropdown */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-1.5">
                  <LibraryIcon className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                  <span>Assign to Library Space / Shelf</span>
                </label>
                <SpaceSelectorDropdown
                  libraries={libraries}
                  selectedLibraryId={selectedLibraryId}
                  onSelectLibrary={setSelectedLibraryId}
                  books={existingBooks}
                  includeAllOption={false}
                  disabled={isUploading}
                  menuPlacement="top"
                  matchTriggerWidth={true}
                  className="w-full"
                />
              </div>

              {/* Upload Progress Bar (when active) */}
              {isUploading && (
                <div className="space-y-2 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25">
                  <div className="flex justify-between items-center text-xs font-bold text-amber-900 dark:text-amber-300 gap-2">
                    <span className="truncate min-w-0">{uploadStatus || 'Importing document...'}</span>
                    <span className="shrink-0">{uploadPercent}%</span>
                  </div>
                  <div className="w-full h-2 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-gradient-to-r from-amber-600 to-amber-400 rounded-full"
                      animate={{ width: `${uploadPercent}%` }}
                      transition={{ duration: 0.3 }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. Multiple Files Confirmation Form */}
          {!isInspecting && !completedBook && !isSingle && (
            <div className="space-y-4 pb-1">
              {allAreDuplicates ? (
                <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-900 dark:text-amber-200 text-xs font-medium flex items-center gap-2.5">
                  <AlertCircle className="w-5 h-5 text-[#b45309] dark:text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-display font-bold text-xs sm:text-sm">
                      A book named &ldquo;{inspectedList[0]?.title}&rdquo; is already in your library.
                    </p>
                    <p className="text-[11px] text-amber-900/90 dark:text-amber-300/90 mt-0.5">
                      All selected documents already exist in REVERIE. To avoid duplicates, none were imported again.
                    </p>
                  </div>
                </div>
              ) : duplicateCount > 0 ? (
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-900 dark:text-amber-300 text-xs font-medium flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0" />
                    <span>
                      {duplicateCount} of {files.length} documents already exist and will be skipped to avoid duplicates.
                    </span>
                  </div>
                  <span className="font-bold text-[11px] px-2 py-0.5 rounded-md bg-amber-500/20 text-[#92400e] dark:text-amber-300 shrink-0 tabular-nums">
                    {files.length - duplicateCount} New
                  </span>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-[#92400e] dark:text-amber-300 text-xs font-medium flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0" />
                  <span>
                    Do you want to upload these <strong className="font-bold">{files.length} documents</strong> to REVERIE?
                  </span>
                </div>
              )}

              {/* List of files */}
              <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar p-1">
                {inspectedList.map((item, idx) => {
                  const isDup = !!duplicateInfoMap.get(idx);
                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-2xl border flex items-center gap-3 transition-colors ${
                        isDup
                          ? 'bg-amber-500/10 border-amber-500/30 opacity-90'
                          : 'bg-white/40 dark:bg-white/5 border-white/60 dark:border-white/10'
                      }`}
                    >
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-[#92400e] dark:text-amber-300 font-bold uppercase tracking-wider border border-amber-500/20 shrink-0">
                        {item.format}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] truncate">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                          {item.author} • {item.fileSizeStr} • ~{item.pageCount} pages
                        </p>
                      </div>
                      {isDup && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-500/20 text-[#92400e] dark:text-amber-300 border border-amber-500/30 shrink-0">
                          Already in Library
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Target Space Dropdown */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-1.5">
                  <LibraryIcon className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                  <span>Assign to Library Space</span>
                </label>
                <SpaceSelectorDropdown
                  libraries={libraries}
                  selectedLibraryId={selectedLibraryId}
                  onSelectLibrary={setSelectedLibraryId}
                  books={existingBooks}
                  includeAllOption={false}
                  disabled={isUploading}
                  menuPlacement="top"
                  matchTriggerWidth={true}
                  className="w-full"
                />
              </div>

              {/* Upload Progress Bar */}
              {isUploading && (
                <div className="space-y-2 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25">
                  <div className="flex justify-between items-center text-xs font-bold text-amber-900 dark:text-amber-300 gap-2">
                    <span className="truncate min-w-0">{uploadStatus || 'Importing documents...'}</span>
                    <span className="shrink-0">{uploadPercent}%</span>
                  </div>
                  <div className="w-full h-2 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-gradient-to-r from-amber-600 to-amber-400 rounded-full"
                      animate={{ width: `${uploadPercent}%` }}
                      transition={{ duration: 0.3 }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Dedicated Pinned Footer Bar (Always visible & unobstructed on all viewports) */}
        {!isInspecting && completedBook && (
          <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-black/10 dark:border-white/10 bg-white/55 dark:bg-black/45 backdrop-blur-md flex flex-col sm:flex-row gap-2.5 shrink-0">
            {onOpenBook && (
              <button
                onClick={() => {
                  onOpenBook(completedBook);
                  onClose();
                }}
                className="flex-1 min-h-11 sm:min-h-10 py-2.5 px-4 glass-button-primary rounded-2xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-white"
              >
                <BookOpen className="w-4 h-4" />
                <span>Open & Read Now</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {onNavigateToLibrary && (
              <button
                onClick={() => {
                  onNavigateToLibrary(completedBook.libraryId);
                  onClose();
                }}
                className="flex-1 min-h-11 sm:min-h-10 py-2.5 px-4 glass-pill rounded-2xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-[#2c241d] dark:text-[#f4efe8]"
              >
                <LibraryIcon className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                <span>View in Library</span>
              </button>
            )}

            <button
              onClick={onClose}
              className="min-h-11 sm:min-h-10 py-2.5 px-4 glass-pill rounded-2xl text-xs font-bold transition-all text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8] cursor-pointer"
            >
              Done
            </button>
          </div>
        )}

        {!isInspecting && !completedBook && ((isSingle && primaryItem) || !isSingle) && (
          <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-black/10 dark:border-white/10 bg-white/55 dark:bg-black/45 backdrop-blur-md flex items-center justify-end gap-3 shrink-0">
            <button
              type="button"
              disabled={isUploading}
              onClick={onClose}
              className="min-h-11 sm:min-h-10 px-5 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>

            {isSingle ? (
              <button
                type="button"
                disabled={isUploading || !title.trim() || !!singleDuplicate}
                onClick={handleConfirm}
                className="min-h-11 sm:min-h-10 px-6 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
                    <span>Importing...</span>
                  </>
                ) : singleDuplicate ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>Already in Library</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Confirm & Upload</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={isUploading || allAreDuplicates}
                onClick={handleConfirm}
                className="min-h-11 sm:min-h-10 px-6 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
                    <span>Importing...</span>
                  </>
                ) : allAreDuplicates ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>All Files Already in Library</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      Confirm & Upload {duplicateCount > 0 ? `${files.length - duplicateCount} New Books` : `${files.length} Books`}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </motion.div>
    </ModalShell>
  );
};
