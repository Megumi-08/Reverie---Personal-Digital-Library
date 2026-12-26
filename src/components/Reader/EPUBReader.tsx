import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Type,
  Bookmark as BookmarkIcon,
  BookOpen,
  List,
  Check,
  Sparkles,
  Loader2,
  X,
  FileText,
  ZoomIn,
  ZoomOut,
  Minus,
  Plus,
  Volume2,
  VolumeX,
  AlertCircle,
  Upload,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { Book, ReadingProgress } from '../../types';
import { SAMPLE_BOOK_CONTENTS } from '../../utils/sampleBooks';
import { parseEPUB, ParsedChapter, isValidZipBytes } from '../../utils/bookParser';
import { storeBookFile } from '../../db/storage';
import { verifyFileMatchesBook } from '../../utils/bookFileMatcher';
import { getReadableErrorMessage } from '../../utils/safeBrowser';
import { FlipBookEngine, FlipBookPageData, FlipBookEngineRef, playPageFlipSound, FlipBookErrorBoundary } from './FlipBookEngine';
import { getEpubViewportCapacity } from '../../utils/smartTextPagination';

import type { FlipbookRoomController } from './ReadingRoom';
import { BookmarkStickerPicker, DEFAULT_BOOKMARK_ID } from './BookmarkSticker';
import type { ToastItem } from '../Toast';
import { FriendlyErrorCard } from '../FriendlyErrorCard';
import { recordDiagnosticError, type DiagnosticEntry } from '../../services/diagnosticsService';
import { formatMiddleTruncate } from '../../utils/formatFileName';
import { ReadingPencilLoader } from '../Loaders';

interface EPUBReaderProps {
  book: Book;
  fileBuffer?: ArrayBuffer | Blob;
  initialProgress?: ReadingProgress;
  fontSize: number;
  fontFamily: string;
  onUpdateProgress: (progress: ReadingProgress) => void;
  onAddBookmark: (location: number, sticker: string, label: string) => void;
  onUpdateSettings?: (fontSize: number, fontFamily: string) => void;
  onRegisterFlipbookController?: (controller: FlipbookRoomController | null) => void;
  onShowToast?: (
    type: ToastItem['type'],
    title: string,
    message?: string,
    duration?: number,
    dedupeKey?: string
  ) => void;
  onFileAttached?: (bookId: string, buffer: ArrayBuffer | Blob) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

interface ChapterPage {
  chapterIndex: number;
  chapterTitle: string;
  pageInChapter: number;
  totalPagesInChapter: number;
  globalPageIndex: number;
  paragraphs: string[];
}

// Helper to paginate chapter paragraphs cleanly based on viewport dimensions, text density, and fontSize
function paginateChapterParagraphs(
  paragraphs: string[],
  fontSize: number,
  viewportWidth: number,
  viewportHeight: number
): string[][] {
  const { baseCapacity, firstPageCapacity } = getEpubViewportCapacity(
    fontSize,
    viewportWidth,
    viewportHeight
  );

  const pages: string[][] = [];
  let currentPage: string[] = [];
  let currentChars = 0;
  let isFirstPage = true;

  const getCapacity = () => (isFirstPage ? firstPageCapacity : baseCapacity);

  for (const rawPara of paragraphs) {
    const para = rawPara.trim();
    if (!para) continue;

    const capacity = getCapacity();
    const remaining = capacity - currentChars;

    // Check if the whole paragraph fits in the remainder of this page
    if (para.length <= remaining || (currentPage.length === 0 && para.length <= capacity * 1.1)) {
      currentPage.push(para);
      currentChars += para.length + 35; // account for paragraph break spacing
      continue;
    }

    // If current page already has substantial content, push it and start a new page
    if (currentPage.length > 0 && currentChars > capacity * 0.4) {
      pages.push(currentPage);
      currentPage = [];
      currentChars = 0;
      isFirstPage = false;
    }

    const freshCapacity = getCapacity();

    // If paragraph fits comfortably on a fresh page
    if (para.length <= freshCapacity) {
      currentPage.push(para);
      currentChars += para.length + 35;
    } else {
      // Paragraph is longer than a single page!
      // Split cleanly into sentences or clauses so no text is ever clipped
      const sentenceRegex = /([^.?!;]+[.?!;]+[\s\n]*|[^.?!;]+$)/g;
      const sentences = para.match(sentenceRegex) || [para];

      let runningChunk = '';
      for (const sent of sentences) {
        const testLength = (runningChunk + sent).length;
        if (testLength > getCapacity() && runningChunk.trim().length > 0) {
          currentPage.push(runningChunk.trim());
          pages.push(currentPage);
          currentPage = [];
          currentChars = 0;
          isFirstPage = false;
          runningChunk = sent;
        } else {
          runningChunk += sent;
        }
      }

      if (runningChunk.trim().length > 0) {
        currentPage.push(runningChunk.trim());
        currentChars += runningChunk.length + 35;
      }
    }
  }

  if (currentPage.length > 0) {
    pages.push(currentPage);
  }

  return pages.length > 0 ? pages : [['(No content in this section)']];
}

export const EPUBReader: React.FC<EPUBReaderProps> = ({
  book,
  fileBuffer,
  initialProgress,
  fontSize,
  fontFamily,
  onUpdateProgress,
  onAddBookmark,
  onUpdateSettings,
  onRegisterFlipbookController,
  onShowToast,
  onFileAttached,
  isFullscreen = false,
  onToggleFullscreen,
}) => {
  const [showTypographyMenu, setShowTypographyMenu] = useState(false);
  const [showChapterMenu, setShowChapterMenu] = useState(false);
  const [showBookmarkForm, setShowBookmarkForm] = useState(false);
  const [sticker, setSticker] = useState<string>(DEFAULT_BOOKMARK_ID);
  const [bookmarkLabel, setBookmarkLabel] = useState('');
  const [chapterTransitionNotice, setChapterTransitionNotice] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'flipbook' | 'flow'>('flipbook');
  const flipBookRef = useRef<FlipBookEngineRef | null>(null);
  const epubFileInputRef = useRef<HTMLInputElement | null>(null);
  const [flipZoom, setFlipZoom] = useState<number>(1.0);
  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(true);

  const [localFileBuffer, setLocalFileBuffer] = useState<ArrayBuffer | Blob | undefined>(fileBuffer);
  const [isAttachingFile, setIsAttachingFile] = useState(false);
  const [attachMismatchError, setAttachMismatchError] = useState<string | null>(null);
  const [isLoadingEpub, setIsLoadingEpub] = useState(false);
  const [epubLoadError, setEpubLoadError] = useState<string | null>(null);
  const [epubDiagEntry, setEpubDiagEntry] = useState<DiagnosticEntry | null>(null);
  const [epubReloadNonce, setEpubReloadNonce] = useState(0);
  const [parsedChapters, setParsedChapters] = useState<ParsedChapter[] | null>(null);
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));

  useEffect(() => {
    if (fileBuffer) {
      setLocalFileBuffer(fileBuffer);
    }
  }, [fileBuffer]);

  useEffect(() => {
    if (!onRegisterFlipbookController) return;
    if (viewMode !== 'flipbook') {
      onRegisterFlipbookController(null);
      return;
    }
    onRegisterFlipbookController({
      flipNext: (corner) => flipBookRef.current?.flipNext(corner),
      flipPrev: (corner) => flipBookRef.current?.flipPrev(corner),
      triggerTapRipple: (x, y, dir) => flipBookRef.current?.triggerTapRipple?.(x, y, dir),
      getZoom: () => flipBookRef.current?.getZoom?.() ?? 1.0,
    });
    return () => {
      onRegisterFlipbookController(null);
    };
  }, [viewMode, onRegisterFlipbookController]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setViewportDims({ width: window.innerWidth, height: window.innerHeight });
      }, 180);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Parse EPUB archive if binary buffer is provided
  useEffect(() => {
    let isCancelled = false;

    async function loadEpub() {
      const activeBuffer = localFileBuffer || fileBuffer;
      if (!activeBuffer) {
        setParsedChapters(null);
        setEpubLoadError(null);
        return;
      }

      try {
        setIsLoadingEpub(true);

        let data: Uint8Array;
        if (activeBuffer instanceof Blob) {
          const ab = await activeBuffer.arrayBuffer();
          data = new Uint8Array(ab);
        } else if (activeBuffer instanceof ArrayBuffer) {
          data = new Uint8Array(activeBuffer.slice(0));
        } else {
          data = new Uint8Array((activeBuffer as any).slice(0));
        }

        if (!isValidZipBytes(data)) {
          console.warn('EPUB buffer missing ZIP central directory / header');
          if (!isCancelled) {
            const msg = 'The attached file does not contain a valid EPUB ZIP container. Showing available text excerpt.';
            setEpubLoadError(msg);
            setEpubDiagEntry(
              recordDiagnosticError({
                code: 'REV-RDR-005',
                module: 'PDF/EPUB Reader',
                operation: 'Validate EPUB ZIP archive signature',
                technicalSummary: 'EPUB buffer lacks valid ZIP central directory or PK header.',
              })
            );
          }
          return;
        }

        const dataBook = await parseEPUB(data.buffer as ArrayBuffer);
        if (isCancelled) return;

        setEpubLoadError(null);
        setEpubDiagEntry(null);
        if (dataBook.chapters && dataBook.chapters.length > 0) {
          setParsedChapters(dataBook.chapters);
        }
      } catch (err: any) {
        console.warn('Error parsing EPUB file (falling back to readable excerpt):', err?.message || err);
        if (!isCancelled) {
          setEpubLoadError(err?.message || 'Unable to decompress EPUB archive');
          setEpubDiagEntry(
            recordDiagnosticError({
              code: 'REV-RDR-004',
              module: 'PDF/EPUB Reader',
              operation: 'Parse EPUB book archive',
              error: err,
            })
          );
        }
      } finally {
        if (!isCancelled) {
          setIsLoadingEpub(false);
        }
      }
    }

    loadEpub();

    return () => {
      isCancelled = true;
    };
  }, [book.id, localFileBuffer, fileBuffer, epubReloadNonce]);

  // Determine active chapters (parsed from real EPUB file, or fallback sample)
  const chapters: Array<{ title: string; content: string[] }> = useMemo(() => {
    if (parsedChapters && parsedChapters.length > 0) {
      return parsedChapters.map((ch) => ({
        title: ch.title,
        content: ch.paragraphs,
      }));
    }

    // Fallback sample
    const sample = SAMPLE_BOOK_CONTENTS[book.id];
    if (sample && sample.chapters) {
      return sample.chapters;
    }

    return [
      {
        title: 'Chapter I: Introduction',
        content: [
          `Reading: ${book.displayTitle}`,
          `By ${book.author}`,
          `This local EPUB document is rendered with full typography controls and smooth reflowable page turning.`,
        ],
      },
    ];
  }, [parsedChapters, book.id, book.displayTitle, book.author]);

  // Build paginated pages from all chapters using intelligent viewport- & content-aware pagination
  const allPages = useMemo(() => {
    const pages: ChapterPage[] = [];
    let globalCounter = 0;

    chapters.forEach((chapter, chIdx) => {
      const chapterPageChunks = paginateChapterParagraphs(
        chapter.content,
        fontSize,
        viewportDims.width,
        viewportDims.height
      );
      const totalInChap = chapterPageChunks.length;

      chapterPageChunks.forEach((chunk, pIdx) => {
        pages.push({
          chapterIndex: chIdx,
          chapterTitle: chapter.title,
          pageInChapter: pIdx,
          totalPagesInChapter: totalInChap,
          globalPageIndex: globalCounter,
          paragraphs: chunk,
        });
        globalCounter++;
      });
    });

    return pages;
  }, [chapters, fontSize, viewportDims.width, viewportDims.height]);

  // Construct 3D FlipBook pages including Cover, Interior Pages, and Back Cover
  const flipPages: FlipBookPageData[] = useMemo(() => {
    const list: FlipBookPageData[] = [];

    // 1. Hard Cover Page
    list.push({
      id: 'epub-cover',
      density: 'hard',
      isCover: true,
      title: book.displayTitle,
      content: (
        <div className="flex flex-col items-center justify-center text-center h-full p-4 sm:p-6 space-y-4">
          {book.coverUrl ? (
            <img
              src={book.coverUrl}
              alt={book.displayTitle}
              className="max-h-52 sm:max-h-64 object-contain rounded-xl shadow-2xl border-2 border-white/20 mb-1"
            />
          ) : (
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center mb-1 shadow-lg">
              <BookOpen className="w-10 h-10 sm:w-12 sm:h-12" />
            </div>
          )}
          <div className="space-y-1.5 max-w-xs mx-auto">
            <p className="text-[11px] tracking-widest uppercase font-mono text-amber-400/90 font-bold">
              Digital Collector Edition
            </p>
            <h1 className="font-display font-bold text-xl sm:text-2xl text-[#f4efe8] leading-tight line-clamp-3">
              {book.displayTitle}
            </h1>
            <p className="text-xs text-[#b3a99b] font-medium pt-0.5">
              By {book.author || 'Unknown Author'}
            </p>
          </div>
          <div className="pt-3 text-[11px] font-mono tracking-widest text-amber-300/80 border-t border-white/10 w-3/4">
            Drag corner or click edge to open
          </div>
        </div>
      ),
    });

    // 2. Interior reading pages
    allPages.forEach((page) => {
      list.push({
        id: `epub-page-${page.globalPageIndex}`,
        chapterTitle: page.chapterTitle,
        pageNumber: page.globalPageIndex + 1,
        density: 'soft',
        content: (
          <div
            className="flex-1 flex flex-col justify-start pt-1 pb-2 space-y-2.5 sm:space-y-3 text-justify select-none overflow-hidden"
            style={{
              fontFamily: fontFamily === 'Newsreader' ? "'Newsreader', Georgia, serif" : fontFamily,
              fontSize: `${fontSize}px`,
              lineHeight: '1.6',
            }}
          >
            {page.pageInChapter === 0 && (
              <h2 className="font-display font-bold text-base sm:text-lg text-[#b45309] dark:text-amber-400 pb-1.5 border-b border-black/10 dark:border-white/10 mb-2">
                {page.chapterTitle}
              </h2>
            )}
            {page.paragraphs.map((para, idx) => (
              <p
                key={idx}
                className={`indent-5 sm:indent-6 leading-relaxed ${
                  page.pageInChapter === 0 && idx === 0
                    ? 'first-letter:font-display first-letter:text-3xl first-letter:font-bold first-letter:text-[#b45309] dark:first-letter:text-amber-400 first-letter:float-left first-letter:mr-2 first-letter:leading-none'
                    : ''
                }`}
              >
                {para}
              </p>
            ))}
          </div>
        ),
      });
    });

    // 3. Hard Back Cover
    list.push({
      id: 'epub-back-cover',
      density: 'hard',
      content: (
        <div className="flex flex-col items-center justify-center text-center h-full p-6 space-y-4 text-[#f4efe8]">
          <BookOpen className="w-10 h-10 text-amber-400 opacity-80 mb-1" />
          <h3 className="font-display font-bold text-xl">The End</h3>
          <p className="text-xs text-[#b3a99b] max-w-xs leading-relaxed">
            You have completed reading <span className="text-white font-bold">{book.displayTitle}</span>.
          </p>
          <div className="text-[11px] font-mono tracking-widest text-amber-300/80 uppercase pt-3 border-t border-white/10 w-3/4">
            Total Pages: {allPages.length}
          </div>
        </div>
      ),
    });

    return list;
  }, [allPages, book.displayTitle, book.author, book.coverUrl, fontFamily, fontSize]);

  const totalGlobalPages = Math.max(1, allPages.length);

  // Active page index
  const [currentGlobalPage, setCurrentGlobalPage] = useState<number>(() => {
    if (initialProgress?.currentPage) {
      return Math.min(Math.max(0, initialProgress.currentPage - 1), totalGlobalPages - 1);
    }
    return 0;
  });

  // Clamp current global page when total pages change
  useEffect(() => {
    if (currentGlobalPage >= totalGlobalPages) {
      setCurrentGlobalPage(Math.max(0, totalGlobalPages - 1));
    }
  }, [totalGlobalPages, currentGlobalPage]);

  const activePage = allPages[currentGlobalPage] || allPages[0] || {
    chapterIndex: 0,
    chapterTitle: 'Chapter I',
    pageInChapter: 0,
    totalPagesInChapter: 1,
    globalPageIndex: 0,
    paragraphs: ['No content found in this book.'],
  };

  // Handle page changes
  const handlePageChange = (newGlobalIndex: number) => {
    if (newGlobalIndex < 0 || newGlobalIndex >= totalGlobalPages) return;

    const prevChapterIdx = activePage.chapterIndex;
    const targetPage = allPages[newGlobalIndex];

    if (targetPage && targetPage.chapterIndex !== prevChapterIdx) {
      setChapterTransitionNotice(targetPage.chapterTitle);
      setTimeout(() => setChapterTransitionNotice(null), 3000);
    }

    setCurrentGlobalPage(newGlobalIndex);
    if (viewMode === 'flipbook' && flipBookRef.current) {
      flipBookRef.current.flip(newGlobalIndex + 1);
    }

    const progress: ReadingProgress = {
      bookId: book.id,
      currentPage: newGlobalIndex + 1,
      totalPages: totalGlobalPages,
      percentage: Math.round(((newGlobalIndex + 1) / totalGlobalPages) * 100),
      chapterName: targetPage?.chapterTitle,
      updatedAt: new Date().toISOString(),
    };
    onUpdateProgress(progress);
  };

  // Touch / Click on Book's Space Navigation (Left for Previous, Right for Next)
  const pointerStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const [touchRipple, setTouchRipple] = useState<{
    x: number;
    y: number;
    direction: 'prev' | 'next';
    id: number;
  } | null>(null);
  const [hoverSide, setHoverSide] = useState<'left' | 'right' | null>(null);

  const handleBookPointerDown = (e: React.PointerEvent) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now() };
  };

  const handleBookPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerStartRef.current) return;
    const start = pointerStartRef.current;
    pointerStartRef.current = null;

    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    const dt = Date.now() - start.time;

    // Ignore drag, scroll, long-hold
    if (dx > 15 || dy > 15 || dt > 500) {
      return;
    }

    // Ignore if user has highlighted/selected text
    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) {
      return;
    }

    // Ignore clicks on interactive controls
    const target = e.target as HTMLElement;
    if (target.closest('button, input, textarea, a, select, [role="button"], label, form, .no-page-turn')) {
      return;
    }

    // Determine left vs right half of the book's container
    const rect = e.currentTarget.getBoundingClientRect();
    // On mobile & tablet, ignore taps inside left/right 28px vertical scroll rails
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      const railW = window.innerWidth < 640 ? 28 : 34;
      if (e.clientX <= Math.max(railW, rect.left + railW) || e.clientX >= Math.min(window.innerWidth - railW, rect.right - railW)) {
        return;
      }
    }
    const clickX = e.clientX - rect.left;
    const isLeftHalf = clickX < rect.width / 2;

    const rippleX = e.clientX - rect.left;
    const rippleY = e.clientY - rect.top;

    // Flipbook owns its unified touch/tap/swipe handling cleanly inside FlipBookEngine
    if (viewMode === 'flipbook') {
      return;
    }

    if (isLeftHalf) {
      // Previous Page
      if (currentGlobalPage > 0) {
        handlePageChange(currentGlobalPage - 1);
        if (isSoundEnabled) playPageFlipSound();
      }
      setTouchRipple({ x: rippleX, y: rippleY, direction: 'prev', id: Date.now() });
    } else {
      // Next Page
      if (currentGlobalPage < totalGlobalPages - 1) {
        handlePageChange(currentGlobalPage + 1);
        if (isSoundEnabled) playPageFlipSound();
      }
      setTouchRipple({ x: rippleX, y: rippleY, direction: 'next', id: Date.now() });
    }

    setTimeout(() => {
      setTouchRipple((curr) => (curr && Date.now() - curr.id >= 280 ? null : curr));
    }, 300);
  };

  const handleBookMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const isLeft = (e.clientX - rect.left) < rect.width / 2;
    setHoverSide(isLeft ? 'left' : 'right');
  };

  const handleBookMouseLeave = () => {
    setHoverSide(null);
  };

  // Jump to specific chapter
  const handleJumpToChapter = (chapIdx: number) => {
    const firstPageOfChapter = allPages.findIndex((p) => p.chapterIndex === chapIdx);
    if (firstPageOfChapter !== -1) {
      handlePageChange(firstPageOfChapter);
    }
    setShowChapterMenu(false);
  };

  // Bookmark creation
  const handleCreateBookmark = () => {
    const label = bookmarkLabel.trim() || `${activePage.chapterTitle} (Page ${activePage.pageInChapter + 1})`;
    onAddBookmark(currentGlobalPage + 1, sticker, label);
    setBookmarkLabel('');
    setShowBookmarkForm(false);
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        handlePageChange(currentGlobalPage + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        handlePageChange(currentGlobalPage - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentGlobalPage, totalGlobalPages, activePage]);

  const handleAttachEpubFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsAttachingFile(true);
      setEpubLoadError(null);
      setAttachMismatchError(null);

      const ab = await file.arrayBuffer();
      const verification = await verifyFileMatchesBook(file, book, ab);

      if (!verification.matches) {
        const mismatchReason =
          verification.reason ||
          `The selected file "${file.name}" does not match "${book.displayTitle}". Please choose the original EPUB for this book.`;
        setAttachMismatchError(mismatchReason);
        recordDiagnosticError({
          code: 'REV-IMP-005',
          module: 'Book Imports',
          operation: 'Verify attached EPUB against book metadata',
          technicalSummary: 'Selected EPUB file did not match expected book metadata or archive.',
          severity: 'warning',
        });
        onShowToast?.(
          'error',
          'Wrong Document Selected',
          mismatchReason,
          6500,
          `epub-attach-mismatch-${book.id}`
        );
        return;
      }

      const epubBlob = new Blob([ab], { type: 'application/epub+zip' });
      const saveResult = await storeBookFile(book.id, epubBlob);
      if (!saveResult.ok) {
        setEpubLoadError(saveResult.error || 'Could not save EPUB to browser storage.');
        setEpubDiagEntry(
          recordDiagnosticError({
            code: saveResult.isQuotaExceeded ? 'REV-IDB-004' : 'REV-IMP-006',
            module: 'Book Imports',
            operation: 'Persist attached EPUB to IndexedDB',
            technicalSummary: saveResult.error || 'Failed to save attached EPUB binary.',
          })
        );
        onShowToast?.(
          'warning',
          'Storage Save Warning',
          saveResult.error || 'Opened temporarily, but could not persist EPUB to browser storage.'
        );
      } else {
        onShowToast?.(
          'success',
          'Book Document Attached',
          `"${book.displayTitle}" verified and saved to your device library.`,
          3500,
          `epub-attach-ok-${book.id}`
        );
      }
      setLocalFileBuffer(ab);
      onFileAttached?.(book.id, epubBlob);
    } catch (attachErr) {
      console.error('Failed to attach EPUB file:', attachErr);
      const errMsg = getReadableErrorMessage(attachErr, 'Failed to read or attach the selected EPUB file.');
      setEpubLoadError(errMsg);
      setEpubDiagEntry(
        recordDiagnosticError({
          code: 'REV-IMP-006',
          module: 'Book Imports',
          operation: 'Attach EPUB document to library book',
          error: attachErr,
        })
      );
      onShowToast?.('error', 'Attach Failed', errMsg);
    } finally {
      e.target.value = '';
      setIsAttachingFile(false);
    }
  };

  const isMissingEpubBinary =
    !localFileBuffer && !fileBuffer && !parsedChapters && !SAMPLE_BOOK_CONTENTS[book.id] && !isLoadingEpub;

  return (
    <div className="flex flex-col items-center w-full max-w-4xl mx-auto space-y-2 sm:space-y-3 font-sans-ui">
      <input
        ref={epubFileInputRef}
        type="file"
        accept="application/epub+zip,.epub,application/octet-stream"
        aria-label="Attach EPUB file from device"
        className="sr-only"
        onChange={handleAttachEpubFile}
      />
      {/* Apple Glass Compact Reader Controls Bar (Hidden in Full Screen View) */}
      {!isFullscreen && (
      <div className="w-full reader-controls-bar rounded-2xl px-2.5 sm:px-3.5 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shadow-md text-xs text-[#2c241d] dark:text-[#f4efe8] select-none">
        {/* Mobile Row 1 / Desktop Left: Page Counter & Mobile Quick Actions */}
        <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto">
          <div className="min-h-10 sm:min-h-8 flex items-center gap-1 px-3 py-1.5 sm:py-1 surface-inset rounded-xl text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] tabular-nums shrink-0">
            <span className="text-[#b45309] dark:text-amber-400 font-bold text-xs">
              Pg {activePage.pageInChapter + 1}
            </span>
            <span className="text-[#6b5d4d] dark:text-[#b3a99b] text-[11px]">
              / {activePage.totalPagesInChapter}
            </span>
            <span className="text-[#6b5d4d] dark:text-[#b3a99b] text-[11px] hidden md:inline">
              • ({currentGlobalPage + 1}/{totalGlobalPages})
            </span>
          </div>

          {/* Quick Actions Grouped on Mobile */}
          <div className="flex sm:hidden items-center gap-1.5 shrink-0">
            {/* Mobile Sound toggle */}
            {viewMode === 'flipbook' && (
              <button
                onClick={() => setIsSoundEnabled(!isSoundEnabled)}
                aria-label={isSoundEnabled ? 'Mute page turn sound' : 'Enable page turn sound'}
                className={`min-h-10 min-w-10 flex items-center justify-center rounded-xl reader-control-btn transition-colors ${
                  isSoundEnabled ? 'text-[#b45309] dark:text-amber-400 bg-amber-500/10' : 'text-[#6b5d4d] dark:text-[#b3a99b]'
                }`}
                title={isSoundEnabled ? 'Page Rustle Sound On' : 'Page Rustle Sound Off'}
              >
                {isSoundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            )}

            {viewMode === 'flipbook' && (
              <div className="flex items-center reader-control-btn rounded-xl p-0.5">
                <button
                  type="button"
                  onClick={() => flipBookRef.current?.zoomOut()}
                  disabled={flipZoom <= 0.75}
                  aria-label="Zoom out"
                  className="min-h-9 min-w-8 flex items-center justify-center rounded-lg text-[#2c241d] dark:text-[#f4efe8] hover:text-amber-500 disabled:opacity-25 transition-all active:scale-95"
                  title="Zoom Out (Min 75%)"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => flipBookRef.current?.zoomReset()}
                  aria-label={`Zoom ${Math.round(flipZoom * 100)}%, tap to reset to 100%`}
                  className="min-h-9 px-1.5 text-[11px] font-mono font-bold text-[#92400e] dark:text-amber-300 tabular-nums"
                  title="Tap to reset zoom to 100%"
                >
                  {Math.round(flipZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => flipBookRef.current?.zoomIn()}
                  disabled={flipZoom >= 2.5}
                  aria-label="Zoom in"
                  className="min-h-9 min-w-8 flex items-center justify-center rounded-lg text-[#2c241d] dark:text-[#f4efe8] hover:text-amber-500 disabled:opacity-25 transition-all active:scale-95"
                  title="Zoom In (Up to 250%)"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Mobile Typography toggle in Flow mode */}
            {viewMode === 'flow' && (
              <button
                onClick={() => setShowTypographyMenu(!showTypographyMenu)}
                aria-label="Typography settings"
                className={`min-h-10 min-w-10 flex items-center justify-center rounded-xl reader-control-btn text-[#b45309] dark:text-amber-400 ${
                  showTypographyMenu ? 'bg-amber-500/20' : ''
                }`}
                title="Typography"
              >
                <Type className="w-4 h-4" />
              </button>
            )}

            {/* Mobile Bookmark */}
            <button
              onClick={() => setShowBookmarkForm(!showBookmarkForm)}
              aria-label="Bookmark current page"
              className="min-h-10 min-w-10 px-2.5 glass-button-primary text-white rounded-xl font-bold shadow-xs transition-all active:scale-95 shrink-0 flex items-center justify-center gap-1 text-xs"
              title="Bookmark Current Page"
            >
              <BookmarkIcon className="w-4 h-4 fill-current" />
            </button>
          </div>
        </div>

        {/* View Mode Selector & TOC / Desktop Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2 w-full sm:w-auto">
          {/* Segmented Mode & TOC Controls */}
          <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
            {/* View Mode Switcher: 3D FlipBook vs Flow */}
            <div className="flex items-center reader-control-btn rounded-xl p-1 sm:p-0.5 flex-1 sm:flex-initial justify-center gap-1 sm:gap-0">
              <button
                onClick={() => setViewMode('flipbook')}
                className={`min-h-9 sm:min-h-7 px-2 py-1 rounded-lg font-bold transition-all flex items-center justify-center gap-1 text-[11px] flex-1 sm:flex-initial ${
                  viewMode === 'flipbook'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white'
                }`}
                title="Interactive Flipbook Turning Animation"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Flipbook</span>
              </button>
              <button
                onClick={() => setViewMode('flow')}
                className={`min-h-9 sm:min-h-7 px-2 py-1 rounded-lg font-bold transition-all flex items-center justify-center gap-1 text-[11px] flex-1 sm:flex-initial ${
                  viewMode === 'flow'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white'
                }`}
                title="Clean Typography Flow View"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Flow</span>
              </button>
            </div>

            {/* Chapter Table of Contents Drawer Toggle */}
            <button
              onClick={() => setShowChapterMenu(!showChapterMenu)}
              className={`min-h-10 sm:min-h-8 px-3 py-1.5 rounded-xl reader-control-btn flex items-center gap-1.5 font-bold transition-all active:scale-95 text-[#2c241d] dark:text-[#f4efe8] text-xs ${
                showChapterMenu ? 'border-amber-500/50 bg-amber-500/15 text-[#b45309] dark:text-amber-400' : ''
              }`}
              title="Chapters / Table of Contents"
            >
              <List className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
              <span className="truncate max-w-[96px] sm:max-w-[110px]">
                {chapters[activePage.chapterIndex]?.title || 'Chapters'}
              </span>
            </button>
          </div>

          {/* Desktop Zoom, Sound & Bookmark Controls */}
          <div className="hidden sm:flex items-center gap-1 sm:gap-1.5">
            {viewMode === 'flipbook' && (
              <>
                <div className="flex items-center reader-control-btn rounded-xl p-0.5">
                  <button
                    onClick={() => flipBookRef.current?.zoomOut()}
                    disabled={flipZoom <= 0.75}
                    aria-label="Zoom out"
                    className="p-1 rounded-lg text-stone-700 dark:text-stone-300 hover:text-amber-500 disabled:opacity-25 transition-all active:scale-95"
                    title="Zoom Out (Min 75%)"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => flipBookRef.current?.zoomToggle()}
                    aria-label={`Cycle zoom level, currently ${Math.round(flipZoom * 100)}%`}
                    className="px-1.5 py-0.5 text-[11px] font-mono font-bold text-[#92400e] dark:text-amber-300 hover:bg-amber-500/15 rounded-md transition-colors tabular-nums"
                    title="Click to cycle Zoom (75% to 250%)"
                  >
                    {Math.round(flipZoom * 100)}%
                  </button>
                  <button
                    onClick={() => flipBookRef.current?.zoomIn()}
                    disabled={flipZoom >= 2.5}
                    aria-label="Zoom in"
                    className="p-1 rounded-lg text-stone-700 dark:text-stone-300 hover:text-amber-500 disabled:opacity-25 transition-all active:scale-95"
                    title="Zoom In (Up to 250%)"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  onClick={() => setIsSoundEnabled(!isSoundEnabled)}
                  aria-label={isSoundEnabled ? 'Mute page turn sound' : 'Enable page turn sound'}
                  className={`p-1.5 rounded-xl reader-control-btn transition-colors ${
                    isSoundEnabled ? 'text-[#b45309] dark:text-amber-400 bg-amber-500/10' : 'text-[#6b5d4d] dark:text-[#b3a99b]'
                  }`}
                  title={isSoundEnabled ? 'Page Rustle Sound On' : 'Page Rustle Sound Off'}
                >
                  {isSoundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                </button>
              </>
            )}

            {viewMode === 'flow' && (
              <button
                onClick={() => setShowTypographyMenu(!showTypographyMenu)}
                className={`p-1.5 px-2 rounded-xl reader-control-btn flex items-center gap-1 font-bold transition-all active:scale-95 text-[#2c241d] dark:text-[#f4efe8] ${
                  showTypographyMenu ? 'border-amber-500/50 bg-amber-500/15 text-[#b45309] dark:text-amber-400' : ''
                }`}
                title="Font & Typography Controls"
              >
                <Type className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                <span className="hidden xs:inline text-xs">Font</span>
              </button>
            )}

            <button
              onClick={() => setShowBookmarkForm(!showBookmarkForm)}
              className="flex items-center gap-1 px-2.5 py-1 glass-button-primary text-white rounded-xl font-bold shadow-xs transition-all active:scale-95 shrink-0 text-xs"
              title="Bookmark Current Page"
            >
              <BookmarkIcon className="w-3.5 h-3.5 fill-current" />
              <span className="hidden sm:inline">Bookmark</span>
            </button>
          </div>
        </div>
      </div>
      )}

      {/* Chapter Transition Toast Notice */}
      {chapterTransitionNotice && (
        <div className="w-full bg-amber-500/20 backdrop-blur-md border border-amber-500/40 text-amber-900 dark:text-amber-200 px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-between animate-in fade-in slide-in-from-top-2 shadow-lg">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
            <span>Advancing to <strong>{chapterTransitionNotice}</strong></span>
          </div>
          <span className="text-[11px] text-[#92400e] dark:text-amber-300">Page 1</span>
        </div>
      )}

      {/* EPUB Load Notice */}
      {epubLoadError && (
        <div className="w-full">
          <FriendlyErrorCard
            compact
            code={epubDiagEntry?.code || 'REV-RDR-004'}
            title="Unable to Render Full EPUB Package"
            explanation="This EPUB package encountered an issue while opening. You can retry loading, continue reading the available text excerpt, or copy a redacted error report."
            module="PDF/EPUB Reader"
            operation="Load EPUB archive"
            technicalSummary={epubLoadError}
            diagnosticEntry={epubDiagEntry}
            onRetry={() => {
              setEpubLoadError(null);
              setEpubReloadNonce((n) => n + 1);
            }}
            retryLabel="Retry Loading"
            onContinue={() => setEpubLoadError(null)}
            continueLabel="Continue Reading"
          />
        </div>
      )}

      {/* Chapters Dropdown / TOC Menu */}
      {!isFullscreen && showChapterMenu && (
        <div className="w-full apple-glass-frosted border-2 border-amber-500/40 rounded-3xl p-4 shadow-xl space-y-2 text-xs text-[#2c241d] dark:text-[#f4efe8] animate-in fade-in zoom-in-95">
          <div className="flex justify-between items-center font-bold border-b border-white/60 dark:border-white/10 pb-2 mb-2">
            <span className="flex items-center gap-1.5 font-display font-bold text-sm">
              <BookOpen className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
              Table of Contents ({chapters.length} Sections)
            </span>
            <button
              onClick={() => setShowChapterMenu(false)}
              aria-label="Close table of contents"
              className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
            {chapters.map((ch, idx) => {
              const isCurrent = activePage.chapterIndex === idx;
              return (
                <button
                  key={idx}
                  onClick={() => handleJumpToChapter(idx)}
                  className={`w-full text-left p-2.5 rounded-2xl font-bold flex items-center justify-between transition-all ${
                    isCurrent
                      ? 'apple-glass-frosted border-amber-500/40 text-[#b45309] dark:text-amber-400'
                      : 'hover:bg-white/40 dark:hover:bg-white/5 opacity-90 hover:opacity-100'
                  }`}
                >
                  <span className="truncate">{ch.title}</span>
                  {isCurrent && <Check className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Typography Controls Popover */}
      {!isFullscreen && showTypographyMenu && (
        <div className="w-full apple-glass-frosted border-2 border-amber-500/40 rounded-3xl p-4 shadow-xl space-y-3 text-xs text-[#2c241d] dark:text-[#f4efe8] animate-in fade-in zoom-in-95">
          <div className="flex justify-between items-center font-bold border-b border-white/60 dark:border-white/10 pb-2">
            <span className="font-display font-bold text-sm">Reading Typography & Layout</span>
            <button
              onClick={() => setShowTypographyMenu(false)}
              aria-label="Close typography settings"
              className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="epub-font-size-slider" className="block text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mb-1 font-bold uppercase tracking-wider">
                Font Size: {fontSize}px
              </label>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onUpdateSettings && onUpdateSettings(Math.max(14, fontSize - 2), fontFamily)}
                  className="min-h-10 sm:min-h-8 px-3 py-1.5 glass-pill rounded-xl font-bold text-xs"
                >
                  A-
                </button>
                <input
                  id="epub-font-size-slider"
                  type="range"
                  min={14}
                  max={28}
                  value={fontSize}
                  aria-label="EPUB font size"
                  onChange={(e) => onUpdateSettings && onUpdateSettings(Number(e.target.value), fontFamily)}
                  className="w-full accent-[#b45309] dark:accent-amber-400"
                />
                <button
                  onClick={() => onUpdateSettings && onUpdateSettings(Math.min(28, fontSize + 2), fontFamily)}
                  className="min-h-10 sm:min-h-8 px-3 py-1.5 glass-pill rounded-xl font-bold text-xs"
                >
                  A+
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="epub-typeface-select" className="block text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mb-1 font-bold uppercase tracking-wider">
                Typeface:
              </label>
              <select
                id="epub-typeface-select"
                value={fontFamily}
                aria-label="EPUB typeface"
                onChange={(e) => onUpdateSettings && onUpdateSettings(fontSize, e.target.value)}
                className="w-full apple-glass-input rounded-xl px-3 py-2 text-base sm:text-sm font-bold text-[#2c241d] dark:text-[#f4efe8] outline-none"
              >
                <option value="Newsreader" className="bg-stone-100 dark:bg-stone-900">Newsreader (Serif)</option>
                <option value="Playfair Display" className="bg-stone-100 dark:bg-stone-900">Playfair Display</option>
                <option value="Plus Jakarta Sans" className="bg-stone-100 dark:bg-stone-900">Jakarta Sans (Sans)</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Bookmark Popup Form */}
      {showBookmarkForm && (
        <div className="w-full apple-glass-frosted border-2 border-amber-500/40 rounded-3xl p-4 shadow-xl space-y-3 animate-in fade-in zoom-in-95 text-xs text-[#2c241d] dark:text-[#f4efe8]">
          <div className="flex justify-between items-center font-bold">
            <span className="font-display font-bold">
              Bookmark: {activePage.chapterTitle} (Page {activePage.pageInChapter + 1})
            </span>
            <button
              onClick={() => setShowBookmarkForm(false)}
              aria-label="Close bookmark form"
              className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <BookmarkStickerPicker value={sticker} onChange={setSticker} />

          <input
            type="text"
            aria-label="Bookmark note, impression or quote snippet"
            placeholder="Add note, impression or quote snippet..."
            value={bookmarkLabel}
            onChange={(e) => setBookmarkLabel(e.target.value)}
            className="w-full apple-glass-input text-base sm:text-sm rounded-xl px-3 py-2.5 outline-none font-medium"
          />

          <button
            onClick={handleCreateBookmark}
            className="w-full py-2.5 glass-button-primary text-white text-xs font-bold rounded-2xl shadow-md transition-all active:scale-95"
          >
            Save Bookmark
          </button>
        </div>
      )}

      {/* Main Content: Missing EPUB Portal OR Flipbook Engine OR Reflowable Flow Container */}
      {isMissingEpubBinary ? (
        <div className="w-full apple-glass-frosted text-[#2c241d] dark:text-[#f4efe8] rounded-3xl shadow-2xl p-4 sm:p-6 md:p-8 flex flex-col relative overflow-hidden">
          <div className="max-w-2xl mx-auto w-full space-y-5">
            <div className="border-b border-white/60 dark:border-white/10 pb-4 flex justify-between items-end gap-3">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold truncate">
                  {book.displayTitle}
                </p>
                <h2 className="font-display font-bold text-xl sm:text-2xl text-[#2c241d] dark:text-[#f4efe8] mt-1 leading-tight">
                  Document Reading Portal
                </h2>
              </div>
              <span className="text-xs font-mono px-2.5 sm:px-3 py-1 surface-inset text-[#6b5d4d] dark:text-[#c4bbb0] rounded-xl font-bold tabular-nums shrink-0 whitespace-nowrap">
                Page {initialProgress?.currentPage || 1} of {book.pageCount || 1}
              </span>
            </div>

            {attachMismatchError && (
              <div
                role="alert"
                className="apple-glass-frosted border border-rose-500/40 bg-rose-500/10 rounded-2xl p-3.5 sm:p-4 text-left space-y-1.5 shadow-sm text-rose-800 dark:text-rose-200 animate-in fade-in"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>Selected File Doesn&rsquo;t Match This Book</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachMismatchError(null)}
                    aria-label="Dismiss mismatch message"
                    className="p-0.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-rose-600 dark:text-rose-300 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed opacity-95 break-words">
                  {attachMismatchError}
                </p>
              </div>
            )}

            <div className="apple-glass-frosted border border-amber-500/30 rounded-2xl p-4 sm:p-6 text-center space-y-4 shadow-md overflow-hidden w-full">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 mx-auto flex items-center justify-center">
                <BookOpen className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                  Attach Original EPUB Document
                </h3>
                <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] max-w-md mx-auto leading-relaxed">
                  To read all chapters and original content inside this book, select your EPUB file:
                </p>
              </div>
              <button
                type="button"
                disabled={isAttachingFile}
                onClick={() => epubFileInputRef.current?.click()}
                title={`Select EPUB file (${book.originalFileName || 'book.epub'})`}
                className="w-full sm:w-auto max-w-full min-w-0 overflow-hidden px-4 sm:px-5 py-2.5 glass-button-primary text-white text-xs font-bold rounded-2xl shadow-md transition-all active:scale-95 disabled:opacity-60 flex sm:inline-flex items-center justify-center gap-2 mx-auto"
              >
                {isAttachingFile ? (
                  <Loader2 className="w-4 h-4 shrink-0 motion-safe:animate-spin" />
                ) : (
                  <Upload className="w-4 h-4 shrink-0" />
                )}
                <span className="min-w-0 flex-1 sm:flex-initial flex flex-col sm:flex-row sm:items-center sm:gap-1.5 items-center justify-center overflow-hidden">
                  <span className="shrink-0 whitespace-nowrap">
                    {isAttachingFile ? 'Verifying EPUB File...' : 'Select EPUB File'}
                  </span>
                  <span
                    title={book.originalFileName || 'book.epub'}
                    className="text-[11px] font-mono font-medium opacity-90 truncate w-full sm:w-auto sm:max-w-[260px]"
                  >
                    ({formatMiddleTruncate(book.originalFileName || 'book.epub', 32)})
                  </span>
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : viewMode === 'flipbook' ? (
        <div
          data-flipbook-wrapper="true"
          className="w-full flex justify-center animate-in fade-in relative select-none cursor-pointer"
          onPointerDown={handleBookPointerDown}
          onPointerUp={handleBookPointerUp}
          onMouseMove={handleBookMouseMove}
          onMouseLeave={handleBookMouseLeave}
        >
          {onToggleFullscreen && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFullscreen();
              }}
              aria-label={isFullscreen ? 'Exit full screen view' : 'Enter full screen view'}
              title={isFullscreen ? 'Exit Full Screen (Esc)' : 'Full Screen View'}
              className="absolute top-2.5 right-2.5 z-40 w-9 h-9 rounded-xl flex items-center justify-center bg-white/85 dark:bg-[#221C30]/88 backdrop-blur-md border border-[#231A26]/12 dark:border-white/14 text-[#231A26] dark:text-[#F6F2FA] hover:text-[#C2410C] dark:hover:text-[#FB923C] shadow-md transition-all active:scale-95 cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          <FlipBookErrorBoundary
            onError={(err) => {
              recordDiagnosticError({
                code: 'REV-RDR-006',
                module: 'PDF/EPUB Reader',
                operation: 'Initialize 3D Flipbook EPUB mode',
                error: err,
                severity: 'warning',
              });
              setViewMode('flow');
            }}
            fallback={null}
          >
            <FlipBookEngine
              ref={flipBookRef}
              pages={flipPages}
              initialPage={currentGlobalPage + 1}
              bookTitle={book.displayTitle}
              author={book.author}
              coverUrl={book.coverUrl}
              zoom={flipZoom}
              onZoomChange={setFlipZoom}
              isSoundEnabled={isSoundEnabled}
              onToggleSound={() => setIsSoundEnabled((p) => !p)}
              hideControls={true}
              externalTouchHandled={Boolean(onRegisterFlipbookController)}
              onInitError={(err) => {
                recordDiagnosticError({
                  code: 'REV-RDR-006',
                  module: 'PDF/EPUB Reader',
                  operation: 'Start StPageFlip EPUB renderer',
                  error: err,
                  severity: 'warning',
                });
                setViewMode('flow');
              }}
              onPageChange={(pageIndex) => {
                const targetIndex = pageIndex === 0 ? 0 : Math.min(pageIndex - 1, allPages.length - 1);
                setCurrentGlobalPage(targetIndex);
                const targetPage = allPages[targetIndex];
                const progress: ReadingProgress = {
                  bookId: book.id,
                  currentPage: targetIndex + 1,
                  totalPages: totalGlobalPages,
                  percentage: Math.round(((targetIndex + 1) / totalGlobalPages) * 100),
                  chapterName: targetPage?.chapterTitle,
                  updatedAt: new Date().toISOString(),
                };
                onUpdateProgress(progress);
              }}
            />
          </FlipBookErrorBoundary>
        </div>
      ) : (
        /* EPUB Reflowable Text Content Page Container */
        <div
          onPointerDown={handleBookPointerDown}
          onPointerUp={handleBookPointerUp}
          onMouseMove={handleBookMouseMove}
          onMouseLeave={handleBookMouseLeave}
          title={
            hoverSide === 'left'
              ? currentGlobalPage > 0
                ? 'Previous Page (Tap Left)'
                : 'First Page'
              : currentGlobalPage < totalGlobalPages - 1
              ? 'Next Page (Tap Right)'
              : 'Last Page'
          }
          className="w-full apple-glass-frosted text-[#2c241d] dark:text-[#f4efe8] rounded-3xl shadow-2xl p-4 sm:p-8 md:p-12 min-h-[460px] sm:min-h-[620px] max-h-[82dvh] sm:max-h-[86dvh] overflow-y-auto custom-scrollbar flex flex-col justify-start transition-all relative select-text cursor-pointer"
        >
          {onToggleFullscreen && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFullscreen();
              }}
              aria-label={isFullscreen ? 'Exit full screen view' : 'Enter full screen view'}
              title={isFullscreen ? 'Exit Full Screen (Esc)' : 'Full Screen View'}
              className="sticky top-0 self-end -mb-9 z-40 w-9 h-9 rounded-xl flex items-center justify-center bg-white/85 dark:bg-[#221C30]/88 backdrop-blur-md border border-[#231A26]/12 dark:border-white/14 text-[#231A26] dark:text-[#F6F2FA] hover:text-[#C2410C] dark:hover:text-[#FB923C] shadow-md transition-all active:scale-95 cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          {/* Compact Small Tap Confirmation Feedback */}
          {touchRipple && (
            <div
              key={touchRipple.id}
              className="absolute pointer-events-none z-40 transform -translate-x-1/2 -translate-y-1/2 rounded-full border border-amber-500/70 bg-amber-400/25 shadow-xs transition-opacity duration-200"
              style={{
                left: touchRipple.x,
                top: touchRipple.y,
                width: 20,
                height: 20,
              }}
            />
          )}

          {/* Subtle Ambient Edge Glow on Desktop Hover */}
          <div
            className={`absolute inset-y-0 left-0 w-8 pointer-events-none z-20 transition-opacity duration-300 bg-gradient-to-r from-amber-500/10 to-transparent ${
              hoverSide === 'left' && currentGlobalPage > 0 ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <div
            className={`absolute inset-y-0 right-0 w-8 pointer-events-none z-20 transition-opacity duration-300 bg-gradient-to-l from-amber-500/10 to-transparent ${
              hoverSide === 'right' && currentGlobalPage < totalGlobalPages - 1 ? 'opacity-100' : 'opacity-0'
            }`}
          />
          {isLoadingEpub && (
            <div className="absolute inset-0 bg-[#FAF6F2]/88 dark:bg-[#171321]/90 backdrop-blur-md z-30 rounded-3xl flex flex-col items-center justify-center gap-2 text-xs font-bold text-[#C2410C] dark:text-[#FB923C]">
              <ReadingPencilLoader size={112} label="Unpacking EPUB book..." />
              <span>Unpacking EPUB chapters &amp; contents...</span>
            </div>
          )}

          <div className="max-w-xl mx-auto w-full space-y-6">
            {/* Chapter Header Banner */}
            <div className="border-b border-white/60 dark:border-white/10 pb-4 flex items-start justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold">
                  {book.displayTitle} — {book.author}
                </p>
                <h2 className="font-display font-bold text-2xl md:text-3xl text-[#2c241d] dark:text-[#f4efe8] mt-1">
                  {activePage.chapterTitle}
                </h2>
              </div>
              <div className="text-right">
                <span className="text-[11px] font-bold px-3 py-1 rounded-full surface-inset text-[#6b5d4d] dark:text-[#c4bbb0]">
                  Pg {activePage.pageInChapter + 1} / {activePage.totalPagesInChapter}
                </span>
              </div>
            </div>

            {/* Paragraphs for the active page */}
            <div
              className="leading-relaxed space-y-6 text-[#3b2f23] dark:text-[#ede7df] transition-all"
              style={{
                fontSize: `${fontSize}px`,
                fontFamily: fontFamily === 'Newsreader' ? "'Newsreader', Georgia, serif" : fontFamily,
              }}
            >
              {activePage.paragraphs.map((paragraph, idx) => (
                <p
                  key={idx}
                  className={`indent-8 text-justify leading-loose ${
                    activePage.pageInChapter === 0 && idx === 0
                      ? 'first-letter:font-display first-letter:text-4xl first-letter:font-bold first-letter:text-[#b45309] dark:first-letter:text-amber-400 first-letter:mr-2 first-letter:float-left'
                      : ''
                  }`}
                >
                  {paragraph}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
