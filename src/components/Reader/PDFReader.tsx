import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Bookmark as BookmarkIcon,
  RotateCcw,
  Loader2,
  Maximize2,
  Minimize2,
  FileText,
  Layers,
  X,
  Upload,
  BookOpen,
  Sparkles,
  Move,
  Volume2,
  VolumeX,
  AlertCircle,
  ScrollText,
  ChevronsUpDown,
  Minus,
  Plus,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';

const READER_MIN_ZOOM = 75;
const READER_MAX_ZOOM = 250;
const READER_ZOOM_STEP = 25;
import { Book, ReadingProgress } from '../../types';
import { SAMPLE_BOOK_CONTENTS } from '../../utils/sampleBooks';
import { getSafePdfDocument, scanPdfBinaryStructure, ensurePdfWorkerInitialized, isValidPdfBytes } from '../../utils/bookParser';
import { storeBookFile } from '../../db/storage';
import { FlipBookEngine, FlipBookPageData, FlipBookEngineRef, playPageFlipSound, FlipBookErrorBoundary } from './FlipBookEngine';
import { getReadableErrorMessage } from '../../utils/safeBrowser';
import {
  extractStructuredPdfPageText,
  buildSmartTextScreens,
  SmartTextScreen,
} from '../../utils/smartTextPagination';

import type { FlipbookRoomController } from './ReadingRoom';
import { BookmarkStickerPicker, DEFAULT_BOOKMARK_ID } from './BookmarkSticker';
import { verifyFileMatchesBook } from '../../utils/bookFileMatcher';
import type { ToastItem } from '../Toast';
import { FriendlyErrorCard } from '../FriendlyErrorCard';
import { recordDiagnosticError, type DiagnosticEntry } from '../../services/diagnosticsService';
import { formatMiddleTruncate } from '../../utils/formatFileName';
import { ReadingPencilLoader } from '../Loaders';

interface PDFReaderProps {
  book: Book;
  fileBuffer?: ArrayBuffer | Blob;
  initialProgress?: ReadingProgress;
  onUpdateProgress: (progress: ReadingProgress) => void;
  onAddBookmark: (page: number, sticker: string, label: string) => void;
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

function revokeUrlIfBlob(url?: string) {
  if (url && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke error
    }
  }
}

async function canvasToOptimizedUrl(canvas: HTMLCanvasElement): Promise<string> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.84)
    );
    if (blob) {
      return URL.createObjectURL(blob);
    }
  }
  return canvas.toDataURL('image/jpeg', 0.84);
}

interface VisualCachedPage {
  url: string;
  width: number;
  height: number;
  aspectRatio: number;
  page: number;
  zoom: number;
}

export const PDFReader: React.FC<PDFReaderProps> = React.memo(({
  book,
  fileBuffer,
  initialProgress,
  onUpdateProgress,
  onAddBookmark,
  onRegisterFlipbookController,
  onShowToast,
  onFileAttached,
  isFullscreen = false,
  onToggleFullscreen,
}) => {
  const [currentPage, setCurrentPage] = useState<number>(initialProgress?.currentPage || 1);
  const [totalPages, setTotalPages] = useState<number>(book.pageCount || 1);
  const [zoom, setZoom] = useState<number>(100);
  const [sticker, setSticker] = useState<string>(DEFAULT_BOOKMARK_ID);
  const [bookmarkLabel, setBookmarkLabel] = useState<string>('');
  const [showBookmarkForm, setShowBookmarkForm] = useState(false);
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [isRenderingPage, setIsRenderingPage] = useState(false);
  const [pageJumpInput, setPageJumpInput] = useState<string>('');
  const [showPageJump, setShowPageJump] = useState(false);
  const [viewMode, setViewMode] = useState<'flipbook' | 'scroll' | 'canvas' | 'text'>('canvas');
  const [scrollZoom, setScrollZoom] = useState<number>(100);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollBaseWidth, setScrollBaseWidth] = useState<number>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    return vw < 640 ? Math.max(240, vw - 44) : Math.min(vw - 80, 740);
  });
  // Unified pre-rendered bitmap caches:
  // Base 100% cache holds [current-5 .. current+6], shared seamlessly across Flipbook (5L/5R), Scroll (5U/5D), and Visual (5L/6R).
  const basePageCacheRef = useRef<Record<number, VisualCachedPage>>({});
  const zoomPageCacheRef = useRef<Record<string, VisualCachedPage>>({});
  const [flipPageImages, setFlipPageImages] = useState<Record<number, string>>({});
  const [visualCacheSnapshot, setVisualCacheSnapshot] = useState<Record<string, VisualCachedPage>>({});

  // Non-cancelling priority scheduler refs so fast page turns never abort in-flight renders
  const schedulerDocEpochRef = useRef<number>(0);
  const schedulerWorkersRunningRef = useRef<number>(0);
  const inFlightRenderKeysRef = useRef<Set<string>>(new Set());
  const schedulerDesiredRef = useRef<{
    windowPages: number[];
    zoom: number;
    viewMode: 'flipbook' | 'scroll' | 'canvas' | 'text';
  }>({
    windowPages: [1],
    zoom: 100,
    viewMode: 'canvas',
  });

  // Smart Text mode structured paragraph cache: 5 behind + 10 ahead ([current-5 .. current+10])
  const textCacheRef = useRef<Record<number, string[]>>({});
  const textDocEpochRef = useRef<number>(0);
  const inFlightTextPagesRef = useRef<Set<number>>(new Set());
  const [textCacheVersion, setTextCacheVersion] = useState<number>(0);
  const [textAnchorPage, setTextAnchorPage] = useState<number>(initialProgress?.currentPage || 1);
  const [textPartIndex, setTextPartIndex] = useState<number>(0);
  const [textFontSize, setTextFontSize] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 16 : 18
  );
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));

  const [localFileBuffer, setLocalFileBuffer] = useState<ArrayBuffer | Blob | undefined>(fileBuffer);
  const [isAttachingFile, setIsAttachingFile] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadDiagEntry, setLoadDiagEntry] = useState<DiagnosticEntry | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [attachMismatchError, setAttachMismatchError] = useState<string | null>(null);

  // Fallback handler triggered if Flipbook animation encounters an initialization or runtime error
  const handleFlipError = useCallback((err?: Error | string) => {
    console.warn('Flipbook animation encountered an issue, automatically activating Standard Scroll mode:', err);
    recordDiagnosticError({
      code: 'REV-RDR-006',
      module: 'PDF/EPUB Reader',
      operation: 'Initialize 3D Flipbook PDF mode',
      error: err || 'Flipbook initialization fallback triggered.',
      severity: 'warning',
    });
    setViewMode('scroll');
    setFallbackNotice('Switched to Standard Scroll mode: Flipbook animation encountered an issue, allowing you to continue reading smoothly.');
  }, []);

  const handleFlipInitReady = useCallback(() => {
    for (const [k, entry] of Object.entries(basePageCacheRef.current)) {
      if (entry?.url) {
        flipBookRef.current?.updatePageImage?.(Number(k), entry.url);
      }
    }
  }, []);

  // Authoritative PDF Document state & render tracking
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [hasRenderedOnce, setHasRenderedOnce] = useState(false);
  const [pageAspectRatio, setPageAspectRatio] = useState<number | null>(null);
  const [pageDimensions, setPageDimensions] = useState<{ width: number; height: number } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const readingBoxScrollRef = useRef<HTMLDivElement | null>(null);
  const flipBookRef = useRef<FlipBookEngineRef | null>(null);
  const [flipZoom, setFlipZoom] = useState<number>(1.0);
  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(true);

  // Responsive viewport dimensions for Text/Visual/Scroll adaptation across Mobile, Tablet, Laptop, Desktop
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        setViewportDims({ width: window.innerWidth, height: window.innerHeight });
      }, 150);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Measure available Scroll mode base width so 100% fits cleanly and 75%–250% zooms identically on Mobile & Desktop
  useEffect(() => {
    if (viewMode !== 'scroll') return;
    const el = scrollContainerRef.current;
    if (!el || typeof window === 'undefined') return;

    const measure = () => {
      const cs = window.getComputedStyle(el);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const innerW = el.clientWidth - padX;
      if (innerW > 120) {
        setScrollBaseWidth(Math.min(Math.max(220, Math.floor(innerW)), 740));
      }
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [viewMode]);

  // Register Flipbook controller with ReadingRoom for mobile/tablet swipe-to-turn interception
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

  // Scroll to top of reading box when page or text part changes
  useEffect(() => {
    if (readingBoxScrollRef.current) {
      readingBoxScrollRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  }, [currentPage, textPartIndex]);

  // Sync external fileBuffer changes
  useEffect(() => {
    if (fileBuffer) {
      setLocalFileBuffer(fileBuffer);
    }
  }, [fileBuffer]);

  // Initialize and load PDF document with structural page count detection
  useEffect(() => {
    let isCancelled = false;

    async function loadPdfDocument() {
      const activeBuffer = localFileBuffer || fileBuffer;
      if (!activeBuffer) {
        // No uploaded binary file -> fallback to sample text
        const sample = SAMPLE_BOOK_CONTENTS[book.id];
        if (sample) {
          setTotalPages(Math.max(book.pageCount || 10, sample.chapters.length * 3));
        }
        return;
      }

      try {
        setIsLoadingPdf(true);
        ensurePdfWorkerInitialized();

        let data: Uint8Array;
        if (activeBuffer instanceof Blob) {
          const ab = await activeBuffer.arrayBuffer();
          data = new Uint8Array(ab);
        } else if (activeBuffer instanceof ArrayBuffer) {
          data = new Uint8Array(activeBuffer.slice(0));
        } else {
          data = new Uint8Array((activeBuffer as any).slice(0));
        }

        // Verify PDF binary structure before passing to PDF.js worker
        if (!isValidPdfBytes(data)) {
          console.warn('File buffer does not start with valid %PDF- magic signature');
          const msg = 'The selected file does not appear to be a valid PDF document or its header is corrupt.';
          setLoadError(msg);
          setLoadDiagEntry(
            recordDiagnosticError({
              code: 'REV-RDR-002',
              module: 'PDF/EPUB Reader',
              operation: 'Validate PDF binary header',
              technicalSummary: 'Missing %PDF- magic signature in attached binary buffer.',
            })
          );
          // Fall back to sample text or portal reader
          const sample = SAMPLE_BOOK_CONTENTS[book.id];
          if (sample) {
            setTotalPages(Math.max(book.pageCount || 10, sample.chapters.length * 3));
          }
          return;
        }

        // Reset any previous load error on valid buffer
        setLoadError(null);
        setLoadDiagEntry(null);

        // 1. Direct binary structural inspection to find root /Pages /Count, linearized /N, and leaf counts
        scanPdfBinaryStructure(data);

        // 2. Resilient PDF document loader with worker and fake worker fallback
        const loadedPdf = await getSafePdfDocument(data);
        if (isCancelled) {
          try {
            await loadedPdf.cleanup?.(false);
            await (loadedPdf as any).destroy?.();
          } catch {
            // ignore cleanup error
          }
          return;
        }

        pdfDocRef.current = loadedPdf;
        setPdfDoc(loadedPdf);

        // 3. True renderable page count in PDF.js is strictly loadedPdf.numPages
        const actualPdfPages = Math.max(1, loadedPdf.numPages);
        setTotalPages(actualPdfPages);

        // Ensure current page is within strictly valid bounds [1, actualPdfPages]
        const targetPage = initialProgress?.currentPage
          ? Math.min(Math.max(1, initialProgress.currentPage), actualPdfPages)
          : 1;
        setCurrentPage(targetPage);
      } catch (err: any) {
        console.error('Error loading PDF document:', err);
        setLoadError(err?.message || 'Invalid or unreadable PDF structure.');
        setLoadDiagEntry(
          recordDiagnosticError({
            code: 'REV-RDR-001',
            module: 'PDF/EPUB Reader',
            operation: 'Load PDF document via PDF.js',
            error: err,
          })
        );
        const sample = SAMPLE_BOOK_CONTENTS[book.id];
        if (sample) {
          setTotalPages(Math.max(book.pageCount || 10, sample.chapters.length * 3));
        }
      } finally {
        if (!isCancelled) {
          setIsLoadingPdf(false);
        }
      }
    }

    loadPdfDocument();

    return () => {
      isCancelled = true;
      schedulerDocEpochRef.current += 1;
      textDocEpochRef.current += 1;
      inFlightRenderKeysRef.current.clear();
      inFlightTextPagesRef.current.clear();
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore cancel error
        }
      }
      // Release rendered page image blob URLs on document unload/switch
      Object.values(basePageCacheRef.current).forEach((entry) => revokeUrlIfBlob(entry.url));
      basePageCacheRef.current = {};
      setFlipPageImages({});

      Object.values(zoomPageCacheRef.current).forEach((entry) => revokeUrlIfBlob(entry.url));
      zoomPageCacheRef.current = {};
      setVisualCacheSnapshot({});

      textCacheRef.current = {};
      setTextCacheVersion((v) => v + 1);

      // Destroy active PDF.js worker document to free mobile RAM
      const activeDoc = pdfDocRef.current;
      pdfDocRef.current = null;
      if (activeDoc) {
        Promise.resolve()
          .then(() => activeDoc.cleanup?.(false))
          .then(() => (activeDoc as any).destroy?.())
          .catch(() => {});
      }
    };
  }, [book.id, localFileBuffer, fileBuffer, reloadNonce]);

  // Helper to sync React UI state snapshots cleanly from unified caches
  const syncUnifiedCacheSnapshots = useCallback(() => {
    const baseUrls: Record<number, string> = {};
    const visualMap: Record<string, VisualCachedPage> = {};

    for (const [k, entry] of Object.entries(basePageCacheRef.current)) {
      if (entry) {
        baseUrls[Number(k)] = entry.url;
        visualMap[`${entry.page}_100`] = entry;
      }
    }
    for (const [k, entry] of Object.entries(zoomPageCacheRef.current)) {
      if (entry) {
        visualMap[k] = entry;
      }
    }

    setFlipPageImages(baseUrls);
    setVisualCacheSnapshot(visualMap);
  }, []);

  // Unified high-clarity PDF single page renderer shared across Visual (100%), Scroll, and Flipbook
  const renderPdfPageToBitmap = useCallback(
    async (pdf: pdfjsLib.PDFDocumentProxy, p: number, targetZoom: number): Promise<VisualCachedPage | null> => {
      let page: any = null;
      let offCanvas: HTMLCanvasElement | null = null;
      try {
        page = await pdf.getPage(p);
        const winW = typeof window !== 'undefined' ? window.innerWidth : 1024;
        const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5, winW < 768 ? 1.75 : 2.15);
        const unscaledViewport = page.getViewport({ scale: 1.0 });
        const aspect =
          unscaledViewport.width && unscaledViewport.height
            ? unscaledViewport.width / unscaledViewport.height
            : 1 / 1.414;

        setPageAspectRatio((prev) => prev ?? aspect);

        const containerWidth = Math.min(Math.max(300, winW - 48), 720);
        const baseScale = Math.min(1.5, containerWidth / Math.max(1, unscaledViewport.width));
        const effectiveScale = baseScale * (targetZoom / 100);
        const cssWidth = Math.max(1, Math.round(unscaledViewport.width * effectiveScale));
        const cssHeight = Math.max(1, Math.round(unscaledViewport.height * effectiveScale));

        let pixelScale = effectiveScale * dpr;
        const rawArea = (unscaledViewport.width * pixelScale) * (unscaledViewport.height * pixelScale);
        if (rawArea > 6_000_000) {
          pixelScale *= Math.sqrt(6_000_000 / rawArea);
        }
        const viewport = page.getViewport({ scale: pixelScale });

        offCanvas = document.createElement('canvas');
        offCanvas.width = Math.max(1, Math.round(viewport.width));
        offCanvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = offCanvas.getContext('2d');
        if (!ctx) return null;

        await (page.render({ canvasContext: ctx, viewport } as any)).promise;

        const url = await canvasToOptimizedUrl(offCanvas);

        return {
          url,
          width: cssWidth,
          height: cssHeight,
          aspectRatio: aspect,
          page: p,
          zoom: targetZoom,
        };
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException') {
          console.warn(`Unified page render error on page ${p}:`, err);
        }
        return null;
      } finally {
        if (offCanvas) {
          offCanvas.width = 0;
          offCanvas.height = 0;
          offCanvas = null;
        }
        if (page && typeof page.cleanup === 'function') {
          try {
            page.cleanup();
          } catch {
            // ignore cleanup error
          }
        }
      }
    },
    []
  );

  // Unified Non-Cancelling Priority Pre-Renderer across ALL modes:
  // Keeps 5 pages left/above and up to 6 pages right/below ([current-5 .. current+6]) warm at all times,
  // covering Flipbook (5L/5R+), Scroll (5U/5D), and Visual (5L/6R) simultaneously with zero spinner flashes.
  useEffect(() => {
    if (!pdfDoc) return;

    const total = totalPages || pdfDoc.numPages;
    const safePage = Math.min(Math.max(1, currentPage), total);
    const activeEpoch = schedulerDocEpochRef.current;

    // Prioritize outward from currentPage: 5 left/above + 6 right/below
    const unifiedOffsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6];
    const windowPages = unifiedOffsets
      .map((d) => safePage + d)
      .filter((p, idx, arr) => p >= 1 && p <= total && arr.indexOf(p) === idx);

    // Maintain a +1 hysteresis margin during eviction so oscillating back & forth never thrashes memory
    const keepSet = new Set<number>(windowPages);
    if (safePage - 6 >= 1) keepSet.add(safePage - 6);
    if (safePage + 7 <= total) keepSet.add(safePage + 7);

    let didEvict = false;
    for (const key of Object.keys(basePageCacheRef.current)) {
      const pNum = Number(key);
      if (!keepSet.has(pNum)) {
        revokeUrlIfBlob(basePageCacheRef.current[pNum]?.url);
        delete basePageCacheRef.current[pNum];
        flipBookRef.current?.evictPageImage?.(pNum);
        didEvict = true;
      }
    }

    const activeZoom = viewMode === 'canvas' ? zoom : viewMode === 'scroll' ? scrollZoom : 100;
    for (const key of Object.keys(zoomPageCacheRef.current)) {
      const entry = zoomPageCacheRef.current[key];
      if (!entry || entry.zoom !== activeZoom || !keepSet.has(entry.page) || activeZoom === 100) {
        revokeUrlIfBlob(entry?.url);
        delete zoomPageCacheRef.current[key];
        didEvict = true;
      }
    }

    schedulerDesiredRef.current = {
      windowPages,
      zoom: activeZoom,
      viewMode,
    };

    // Sync active page dimensions immediately if cached
    const cachedZoomed = activeZoom !== 100 ? zoomPageCacheRef.current[`${safePage}_${activeZoom}`] : undefined;
    const cachedBase = basePageCacheRef.current[safePage];
    const bestCached = cachedZoomed || cachedBase;

    if (bestCached) {
      const scaleFactor = cachedZoomed ? 1 : activeZoom / 100;
      setPageDimensions({
        width: Math.round(bestCached.width * scaleFactor),
        height: Math.round(bestCached.height * scaleFactor),
      });
      setPageAspectRatio((prev) => prev ?? bestCached.aspectRatio);
      setHasRenderedOnce(true);
      setIsRenderingPage(false);
    } else if (viewMode === 'canvas') {
      setIsRenderingPage(true);
    } else {
      setIsRenderingPage(false);
    }

    // Ensure FlipBook DOM holds any already-cached pages inside the active window
    for (const p of windowPages) {
      const hit = basePageCacheRef.current[p];
      if (hit?.url) {
        flipBookRef.current?.updatePageImage?.(p, hit.url);
      }
    }

    if (didEvict) {
      syncUnifiedCacheSnapshots();
    }

    // Pump non-cancelling concurrent worker pool without aborting in-flight page renders on fast turns
    const maxConcurrency = typeof window !== 'undefined' && window.innerWidth < 768 ? 2 : 3;

    const pickNextJob = (): { page: number; zoom: number } | null => {
      const desired = schedulerDesiredRef.current;
      // Pass 1: base 100% cache across all modes (so Flipbook, Scroll, Visual are always instant)
      for (const p of desired.windowPages) {
        const key = `${p}_100`;
        if (!basePageCacheRef.current[p] && !inFlightRenderKeysRef.current.has(key)) {
          return { page: p, zoom: 100 };
        }
      }
      // Pass 2: high-DPI zoomed frames when Visual or Scroll zoom !== 100
      if ((desired.viewMode === 'canvas' || desired.viewMode === 'scroll') && desired.zoom !== 100) {
        for (const p of desired.windowPages) {
          const key = `${p}_${desired.zoom}`;
          if (!zoomPageCacheRef.current[key] && !inFlightRenderKeysRef.current.has(key)) {
            return { page: p, zoom: desired.zoom };
          }
        }
      }
      return null;
    };

    const runWorker = async () => {
      schedulerWorkersRunningRef.current += 1;
      try {
        while (schedulerDocEpochRef.current === activeEpoch && pdfDocRef.current === pdfDoc) {
          const job = pickNextJob();
          if (!job) break;

          const jobKey = `${job.page}_${job.zoom}`;
          inFlightRenderKeysRef.current.add(jobKey);

          try {
            const rendered = await renderPdfPageToBitmap(pdfDoc, job.page, job.zoom);
            if (schedulerDocEpochRef.current !== activeEpoch || pdfDocRef.current !== pdfDoc) {
              if (rendered) revokeUrlIfBlob(rendered.url);
              break;
            }
            if (rendered) {
              if (job.zoom === 100) {
                const prevUrl = basePageCacheRef.current[job.page]?.url;
                basePageCacheRef.current[job.page] = rendered;
                if (prevUrl && prevUrl !== rendered.url) revokeUrlIfBlob(prevUrl);
                flipBookRef.current?.updatePageImage?.(job.page, rendered.url);
              } else {
                const prevUrl = zoomPageCacheRef.current[jobKey]?.url;
                zoomPageCacheRef.current[jobKey] = rendered;
                if (prevUrl && prevUrl !== rendered.url) revokeUrlIfBlob(prevUrl);
              }

              // Update page dimensions & clear active loading indicator when the current page finishes
              if (job.page === schedulerDesiredRef.current.windowPages[0]) {
                const activeZ = schedulerDesiredRef.current.zoom;
                const scaleF = job.zoom === activeZ ? 1 : activeZ / 100;
                setPageDimensions({
                  width: Math.round(rendered.width * scaleF),
                  height: Math.round(rendered.height * scaleF),
                });
                setHasRenderedOnce(true);
                setIsRenderingPage(false);
              }

              syncUnifiedCacheSnapshots();
            }
          } finally {
            inFlightRenderKeysRef.current.delete(jobKey);
          }
        }
      } finally {
        schedulerWorkersRunningRef.current -= 1;
      }
    };

    const workersToSpawn = Math.max(0, maxConcurrency - schedulerWorkersRunningRef.current);
    for (let i = 0; i < workersToSpawn; i++) {
      runWorker();
    }
  }, [pdfDoc, currentPage, totalPages, zoom, scrollZoom, viewMode, renderPdfPageToBitmap, syncUnifiedCacheSnapshots]);

  // Text Cache Pre-Extractor: keeps 5 behind + 10 ahead ([current-5 .. current+10]) warm immediately across all modes
  useEffect(() => {
    if (!pdfDoc) return;
    const total = totalPages || pdfDoc.numPages;
    const safePage = Math.min(Math.max(1, currentPage), total);
    const activeEpoch = textDocEpochRef.current;

    const textOffsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, 7, 8, 9, 10];
    const queue = textOffsets
      .map((d) => safePage + d)
      .filter((p, idx, arr) => p >= 1 && p <= total && arr.indexOf(p) === idx);

    let isCancelled = false;

    async function extractWorker() {
      while (!isCancelled && textDocEpochRef.current === activeEpoch && queue.length > 0) {
        const p = queue.shift();
        if (p === undefined) break;
        if (textCacheRef.current[p] !== undefined || inFlightTextPagesRef.current.has(p)) continue;

        inFlightTextPagesRef.current.add(p);
        let page: any = null;
        try {
          page = await pdfDoc!.getPage(p);
          if (isCancelled || textDocEpochRef.current !== activeEpoch) return;
          const tc = await page.getTextContent();
          if (isCancelled || textDocEpochRef.current !== activeEpoch) return;
          textCacheRef.current[p] = extractStructuredPdfPageText(tc, book.displayTitle);
          setTextCacheVersion((v) => v + 1);
        } catch {
          if (!isCancelled && textDocEpochRef.current === activeEpoch) {
            textCacheRef.current[p] = [];
            setTextCacheVersion((v) => v + 1);
          }
        } finally {
          inFlightTextPagesRef.current.delete(p);
          try {
            page?.cleanup?.();
          } catch {
            // ignore
          }
        }
      }
    }

    // Parallel extraction (3 workers when actively reading Text mode, 2 gentle background workers otherwise)
    const workerCount = viewMode === 'text' ? 3 : 2;
    Promise.all(Array.from({ length: workerCount }, () => extractWorker()));

    return () => {
      isCancelled = true;
    };
  }, [pdfDoc, currentPage, totalPages, viewMode, book.displayTitle]);

  // Smart Viewport-Fitted Text Screens across buffered [anchor-5 .. anchor+10] window
  // Uses stable window viewport dimensions directly so container resizing never re-splits active text mid-read.
  const smartTextScreens: SmartTextScreen[] = useMemo(() => {
    if (!pdfDoc) return [];
    const startP = Math.max(1, textAnchorPage - 5);
    const endP = Math.min(totalPages, textAnchorPage + 10);

    return buildSmartTextScreens(
      textCacheRef.current,
      startP,
      endP,
      viewportDims.width,
      viewportDims.height,
      textFontSize
    );
  }, [pdfDoc, textAnchorPage, totalPages, viewportDims.width, viewportDims.height, textFontSize, textCacheVersion]);

  const activeTextScreenIndex = useMemo(() => {
    if (smartTextScreens.length === 0) return -1;
    const exact = smartTextScreens.findIndex(
      (s) => s.startPdfPage <= currentPage && s.endPdfPage >= currentPage && s.partIndex === textPartIndex
    );
    if (exact !== -1) return exact;
    const byPage = smartTextScreens.findIndex(
      (s) => s.startPdfPage <= currentPage && s.endPdfPage >= currentPage
    );
    if (byPage !== -1) return byPage;
    return Math.max(0, smartTextScreens.findIndex((s) => s.startPdfPage >= currentPage));
  }, [smartTextScreens, currentPage, textPartIndex]);

  const activeTextScreen =
    activeTextScreenIndex >= 0 ? smartTextScreens[activeTextScreenIndex] : null;

  // Keep textAnchorPage aligned when jumping externally or switching into Text mode
  useEffect(() => {
    if (viewMode !== 'text') return;
    const startP = Math.max(1, textAnchorPage - 5);
    const endP = Math.min(totalPages, textAnchorPage + 10);
    if (currentPage < startP + 1 && startP > 1) {
      setTextAnchorPage(currentPage);
    } else if (currentPage > endP - 3 && endP < totalPages) {
      setTextAnchorPage(currentPage);
    } else if (currentPage < startP || currentPage > endP) {
      setTextAnchorPage(currentPage);
    }
  }, [viewMode, currentPage, textAnchorPage, totalPages]);

  const navigateTextScreen = useCallback(
    (delta: -1 | 1) => {
      if (smartTextScreens.length === 0) return;
      const currIdx = Math.max(0, activeTextScreenIndex);
      const nextIdx = currIdx + delta;
      if (nextIdx >= 0 && nextIdx < smartTextScreens.length) {
        const target = smartTextScreens[nextIdx];
        setTextPartIndex(target.partIndex);
        setCurrentPage(target.startPdfPage);
        if (isSoundEnabled) playPageFlipSound();
        const maxPages = pdfDocRef.current ? pdfDocRef.current.numPages : totalPages;
        onUpdateProgress({
          bookId: book.id,
          currentPage: target.startPdfPage,
          totalPages: maxPages,
          percentage: Math.round((target.startPdfPage / maxPages) * 100),
          updatedAt: new Date().toISOString(),
        });
        // Slide anchor forward/backward smoothly when approaching buffer edge
        if (delta > 0 && nextIdx >= smartTextScreens.length - 3 && target.endPdfPage < maxPages) {
          setTextAnchorPage(target.startPdfPage);
        } else if (delta < 0 && nextIdx <= 1 && target.startPdfPage > 1) {
          setTextAnchorPage(target.startPdfPage);
        }
      } else {
        // Fallback PDF page step at document edges
        const maxPages = pdfDocRef.current ? pdfDocRef.current.numPages : totalPages;
        const targetPage = Math.min(maxPages, Math.max(1, currentPage + delta));
        if (targetPage !== currentPage) {
          setTextPartIndex(0);
          setTextAnchorPage(targetPage);
          setCurrentPage(targetPage);
          if (isSoundEnabled) playPageFlipSound();
        }
      }
    },
    [smartTextScreens, activeTextScreenIndex, isSoundEnabled, totalPages, book.id, onUpdateProgress, currentPage]
  );

  // Page turn handler
  const handlePageChange = (newPage: number, smoothScroll = true) => {
    const maxPages = pdfDocRef.current ? pdfDocRef.current.numPages : totalPages;
    if (newPage < 1 || newPage > maxPages) return;
    setCurrentPage(newPage);
    setTextPartIndex(0);
    setTextAnchorPage(newPage);
    if (viewMode === 'flipbook' && flipBookRef.current) {
      flipBookRef.current.flip(newPage);
    } else if (viewMode === 'scroll') {
      const pageEl = document.getElementById(`pdf-scroll-page-${newPage}`);
      if (pageEl) {
        pageEl.scrollIntoView({ behavior: smoothScroll ? 'smooth' : 'auto', block: 'start' });
      }
    }

    const progress: ReadingProgress = {
      bookId: book.id,
      currentPage: newPage,
      totalPages: maxPages,
      percentage: Math.round((newPage / maxPages) * 100),
      updatedAt: new Date().toISOString(),
    };
    onUpdateProgress(progress);
  };

  // Synchronize scroll position when entering Standard Scroll mode
  useEffect(() => {
    if (viewMode === 'scroll') {
      const timer = setTimeout(() => {
        const pageEl = document.getElementById(`pdf-scroll-page-${currentPage}`);
        if (pageEl) {
          pageEl.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [viewMode]);

  // Track currently visible page during Standard Scroll mode
  useEffect(() => {
    if (viewMode !== 'scroll' || !scrollContainerRef.current) return;

    const container = scrollContainerRef.current;
    const pageItems = container.querySelectorAll<HTMLElement>('.pdf-scroll-page-item');
    if (pageItems.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestEntry: IntersectionObserverEntry | null = null;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (!bestEntry || entry.intersectionRatio > bestEntry.intersectionRatio) {
              bestEntry = entry;
            }
          }
        }

        if (bestEntry && bestEntry.target) {
          const pageAttr = (bestEntry.target as HTMLElement).dataset.scrollPage;
          if (pageAttr) {
            const pageNum = parseInt(pageAttr, 10);
            if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
              setCurrentPage(pageNum);
              const maxPages = pdfDocRef.current ? pdfDocRef.current.numPages : totalPages;
              onUpdateProgress({
                bookId: book.id,
                currentPage: pageNum,
                totalPages: maxPages,
                percentage: Math.round((pageNum / maxPages) * 100),
                updatedAt: new Date().toISOString(),
              });
            }
          }
        }
      },
      {
        root: container,
        threshold: [0.15, 0.45, 0.75],
      }
    );

    pageItems.forEach((item) => observer.observe(item));

    return () => {
      observer.disconnect();
    };
  }, [viewMode, totalPages, book.id, onUpdateProgress]);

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

    // Ignore drag, scroll, or long-hold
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

    // Do not turn pages or show tap ripple when Document Reading Portal is active without PDF/sample content
    if (!pdfDocRef.current && !SAMPLE_BOOK_CONTENTS[book.id]) {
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

    const maxPages = pdfDocRef.current ? pdfDocRef.current.numPages : totalPages;

    // Flipbook owns its unified touch/tap/swipe handling cleanly inside FlipBookEngine
    if (viewMode === 'flipbook') {
      return;
    }

    if (viewMode === 'text') {
      navigateTextScreen(isLeftHalf ? -1 : 1);
      setTouchRipple({ x: rippleX, y: rippleY, direction: isLeftHalf ? 'prev' : 'next', id: Date.now() });
      setTimeout(() => {
        setTouchRipple((curr) => (curr && Date.now() - curr.id >= 280 ? null : curr));
      }, 300);
      return;
    }

    if (isLeftHalf) {
      // Previous Page
      if (currentPage > 1) {
        handlePageChange(currentPage - 1);
        if (isSoundEnabled) playPageFlipSound();
      }
      setTouchRipple({ x: rippleX, y: rippleY, direction: 'prev', id: Date.now() });
    } else {
      // Next Page
      if (currentPage < maxPages) {
        handlePageChange(currentPage + 1);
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

  const handlePageJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const pageNum = parseInt(pageJumpInput, 10);
    const maxPages = pdfDocRef.current ? pdfDocRef.current.numPages : totalPages;
    if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= maxPages) {
      handlePageChange(pageNum);
      setShowPageJump(false);
    }
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }
      const maxPages = pdfDocRef.current ? pdfDocRef.current.numPages : totalPages;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        if (viewMode === 'text') {
          navigateTextScreen(1);
        } else if (currentPage < maxPages) {
          handlePageChange(currentPage + 1);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        if (viewMode === 'text') {
          navigateTextScreen(-1);
        } else if (currentPage > 1) {
          handlePageChange(currentPage - 1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPage, totalPages, viewMode, navigateTextScreen]);

  const handleCreateBookmark = () => {
    onAddBookmark(
      currentPage,
      sticker,
      bookmarkLabel.trim() || `${book.displayTitle} — Page ${currentPage}`
    );
    setBookmarkLabel('');
    setShowBookmarkForm(false);
  };

  // Attach / replace original PDF file directly inside the reader with smart metadata verification
  const handleAttachPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsAttachingFile(true);
      setLoadError(null);
      setAttachMismatchError(null);

      const ab = await file.arrayBuffer();
      const verification = await verifyFileMatchesBook(file, book, ab);

      if (!verification.matches) {
        const mismatchReason =
          verification.reason ||
          `The selected file "${file.name}" does not match "${book.displayTitle}". Please choose the original PDF for this book.`;
        setAttachMismatchError(mismatchReason);
        recordDiagnosticError({
          code: 'REV-IMP-005',
          module: 'Book Imports',
          operation: 'Verify attached PDF against book metadata',
          technicalSummary: 'Selected PDF file did not match expected book metadata or structure.',
          severity: 'warning',
        });
        onShowToast?.(
          'error',
          'Wrong Document Selected',
          mismatchReason,
          6500,
          `pdf-attach-mismatch-${book.id}`
        );
        return;
      }

      // Store verified binary in durable IndexedDB and verify quota/write result
      const pdfBlob = new Blob([ab], { type: 'application/pdf' });
      const saveResult = await storeBookFile(book.id, pdfBlob);
      if (!saveResult.ok) {
        setLoadError(saveResult.error || 'Could not save PDF to browser storage.');
        setLoadDiagEntry(
          recordDiagnosticError({
            code: saveResult.isQuotaExceeded ? 'REV-IDB-004' : 'REV-IMP-006',
            module: 'Book Imports',
            operation: 'Persist attached PDF to IndexedDB',
            technicalSummary: saveResult.error || 'Failed to save attached PDF binary.',
          })
        );
        onShowToast?.(
          'warning',
          'Storage Save Warning',
          saveResult.error || 'Opened temporarily, but could not persist PDF to browser storage.'
        );
      } else {
        onShowToast?.(
          'success',
          'Book Document Attached',
          `"${book.displayTitle}" verified and saved to your device library.`,
          3500,
          `pdf-attach-ok-${book.id}`
        );
      }
      setLocalFileBuffer(ab);
      onFileAttached?.(book.id, pdfBlob);
    } catch (attachErr) {
      console.error('Failed to attach PDF file:', attachErr);
      const errMsg = getReadableErrorMessage(attachErr, 'Failed to read or attach the selected PDF file.');
      setLoadError(errMsg);
      setLoadDiagEntry(
        recordDiagnosticError({
          code: 'REV-IMP-006',
          module: 'Book Imports',
          operation: 'Attach PDF document to library book',
          error: attachErr,
        })
      );
      onShowToast?.('error', 'Attach Failed', errMsg);
    } finally {
      e.target.value = '';
      setIsAttachingFile(false);
    }
  };

  // Fallback sample content when no PDF binary is present
  const sampleData = SAMPLE_BOOK_CONTENTS[book.id] || null;

  // Unified base bitmap cache now pre-renders across Flipbook, Scroll, and Visual above!
  // Construct FlipBook pages for PDF reader
  const pdfFlipPages: FlipBookPageData[] = useMemo(() => {
    const list: FlipBookPageData[] = [];

    // 1. Cover
    list.push({
      id: 'pdf-cover',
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
              PDF Master Edition
            </p>
            <h1 className="font-display font-bold text-xl sm:text-2xl text-[#f4efe8] leading-tight line-clamp-3">
              {book.displayTitle}
            </h1>
            <p className="text-xs text-[#b3a99b] font-medium pt-0.5">
              By {book.author || 'Unknown Author'}
            </p>
          </div>
          <div className="pt-3 text-[11px] font-mono tracking-widest text-amber-300/80 border-t border-white/10 w-3/4">
            Tap or swipe to turn pages
          </div>
        </div>
      ),
    });

    // 2. Document Pages (always mount both <img> and quiet paper skeleton slots so FlipBookEngine can imperatively populate & evict without DOM rebuild)
    if (pdfDoc) {
      for (let p = 1; p <= totalPages; p++) {
        const imgUrl = basePageCacheRef.current[p]?.url;
        list.push({
          id: `pdf-page-${p}`,
          pageNumber: p,
          density: 'soft',
          title: `Page ${p}`,
          content: (
            <div
              data-flip-page-idx={p}
              className="w-full h-full flex items-center justify-center p-1 relative"
            >
              <img
                data-flip-img-page={p}
                src={imgUrl || undefined}
                alt={`Page ${p}`}
                className={`max-h-full max-w-full object-contain mx-auto select-none pointer-events-none rounded-sm shadow-xs ${
                  imgUrl ? 'block' : 'hidden'
                }`}
              />
              <div
                data-flip-loader-page={p}
                className={`flex-col items-center justify-center w-full h-full p-6 select-none ${
                  imgUrl ? 'hidden' : 'flex'
                }`}
              >
                <div className="w-full max-w-[78%] space-y-3 opacity-35">
                  <div className="h-2.5 w-1/3 rounded-full bg-stone-400/60 dark:bg-stone-600/60 mx-auto" />
                  <div className="h-2 w-full rounded-full bg-stone-300/60 dark:bg-stone-700/60" />
                  <div className="h-2 w-11/12 rounded-full bg-stone-300/60 dark:bg-stone-700/60" />
                  <div className="h-2 w-4/5 rounded-full bg-stone-300/60 dark:bg-stone-700/60" />
                </div>
                <span className="mt-4 text-[11px] font-mono text-stone-400 dark:text-stone-500 tabular-nums">
                  Page {p}
                </span>
              </div>
            </div>
          ),
        });
      }
    } else if (sampleData) {
      let pageCount = 1;
      sampleData.chapters.forEach((ch) => {
        ch.content.forEach((para, idx) => {
          list.push({
            id: `sample-page-${pageCount}`,
            pageNumber: pageCount,
            chapterTitle: ch.title,
            density: 'soft',
            content: (
              <div className="flex-1 flex flex-col justify-start py-2 space-y-3 select-none">
                {idx === 0 && (
                  <h2 className="font-display font-bold text-lg text-[#b45309] dark:text-amber-400 pb-2 border-b border-black/10 dark:border-white/10">
                    {ch.title}
                  </h2>
                )}
                <p className="text-justify leading-relaxed indent-6 text-sm text-[#3b2f23] dark:text-[#ede7df]">
                  {para}
                </p>
              </div>
            ),
          });
          pageCount++;
        });
      });
    }

    // 3. Back Cover
    list.push({
      id: 'pdf-back-cover',
      density: 'hard',
      content: (
        <div className="flex flex-col items-center justify-center text-center h-full p-6 space-y-4 text-[#f4efe8]">
          <BookOpen className="w-10 h-10 text-amber-400 opacity-80 mb-1" />
          <h3 className="font-display font-bold text-xl">The End</h3>
          <p className="text-xs text-[#b3a99b] max-w-xs leading-relaxed">
            You have reached the end of <span className="text-white font-bold">{book.displayTitle}</span>.
          </p>
          <div className="text-[11px] font-mono tracking-widest text-amber-300/80 uppercase pt-3 border-t border-white/10 w-3/4">
            Total Pages: {totalPages}
          </div>
        </div>
      ),
    });

    return list;
  }, [book.displayTitle, book.author, book.coverUrl, pdfDoc, totalPages, sampleData]);

  return (
    <div className="flex flex-col items-center w-full max-w-4xl mx-auto space-y-2 sm:space-y-3 font-sans-ui">
      {/* Hidden file input for attaching/updating PDF file */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf,application/octet-stream"
        aria-label="Attach PDF file from device"
        className="sr-only"
        onChange={handleAttachPdfFile}
      />

      {/* Apple Glass Compact Reader Controls Bar (Hidden in Full Screen View) */}
      {!isFullscreen && (
      <div className="w-full reader-controls-bar rounded-2xl px-2.5 sm:px-3.5 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shadow-md text-xs text-[#2c241d] dark:text-[#f4efe8] select-none">
        {/* Mobile Row 1 / Desktop Left: Page Counter & Jump Pill + Mobile Quick Actions */}
        <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto">
          <button
            onClick={() => {
              setPageJumpInput(currentPage.toString());
              setShowPageJump(!showPageJump);
            }}
            className="min-h-10 sm:min-h-8 flex items-center justify-center gap-1 px-3 py-1.5 sm:py-1 reader-control-btn hover:border-amber-500/50 rounded-xl font-bold cursor-pointer transition-colors duration-150 active:scale-95 text-[#2c241d] dark:text-[#f4efe8] tabular-nums shrink-0"
            title="Click to jump to specific page"
          >
            <span className="text-[#b45309] dark:text-amber-400 font-bold tabular-nums text-xs">
              Pg {currentPage}
            </span>
            <span className="text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums text-[11px]">/ {totalPages}</span>
          </button>

          {/* Quick Actions Grouped on Mobile (Sound, Zoom -, %, +, Bookmark) */}
          <div className="flex sm:hidden items-center gap-1.5 shrink-0">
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

            {(viewMode === 'flipbook' || viewMode === 'scroll' || viewMode === 'canvas') && (() => {
              const activeZoomPct =
                viewMode === 'flipbook'
                  ? Math.round(flipZoom * 100)
                  : viewMode === 'scroll'
                  ? scrollZoom
                  : zoom;

              const onMobileZoomOut = () => {
                if (viewMode === 'flipbook') flipBookRef.current?.zoomOut();
                else if (viewMode === 'scroll') setScrollZoom((z) => Math.max(READER_MIN_ZOOM, z - READER_ZOOM_STEP));
                else setZoom((z) => Math.max(READER_MIN_ZOOM, z - READER_ZOOM_STEP));
              };

              const onMobileZoomIn = () => {
                if (viewMode === 'flipbook') flipBookRef.current?.zoomIn();
                else if (viewMode === 'scroll') setScrollZoom((z) => Math.min(READER_MAX_ZOOM, z + READER_ZOOM_STEP));
                else setZoom((z) => Math.min(READER_MAX_ZOOM, z + READER_ZOOM_STEP));
              };

              const onMobileZoomReset = () => {
                if (viewMode === 'flipbook') flipBookRef.current?.zoomReset();
                else if (viewMode === 'scroll') setScrollZoom(100);
                else {
                  setZoom(100);
                  readingBoxScrollRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                }
              };

              return (
                <div className="flex items-center reader-control-btn rounded-xl p-0.5">
                  <button
                    type="button"
                    onClick={onMobileZoomOut}
                    disabled={activeZoomPct <= READER_MIN_ZOOM}
                    aria-label="Zoom out"
                    className="min-h-9 min-w-8 flex items-center justify-center rounded-lg text-[#2c241d] dark:text-[#f4efe8] hover:text-amber-500 disabled:opacity-25 transition-all active:scale-95"
                    title="Zoom Out (Min 75%)"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onMobileZoomReset}
                    aria-label={`Zoom ${activeZoomPct}%, tap to reset to 100%`}
                    className="min-h-9 px-1.5 text-[11px] font-mono font-bold text-[#92400e] dark:text-amber-300 tabular-nums"
                    title="Tap to reset zoom to 100%"
                  >
                    {activeZoomPct}%
                  </button>
                  <button
                    type="button"
                    onClick={onMobileZoomIn}
                    disabled={activeZoomPct >= READER_MAX_ZOOM}
                    aria-label="Zoom in"
                    className="min-h-9 min-w-8 flex items-center justify-center rounded-lg text-[#2c241d] dark:text-[#f4efe8] hover:text-amber-500 disabled:opacity-25 transition-all active:scale-95"
                    title="Zoom In (Up to 250%)"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })()}

            {viewMode === 'text' && (
              <div className="flex items-center reader-control-btn rounded-xl px-1 gap-0.5">
                <button
                  onClick={() => setTextFontSize((s) => Math.max(14, s - 1))}
                  className="min-h-9 px-2 text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]"
                  title="Smaller text"
                >
                  A-
                </button>
                <span className="text-[11px] font-mono font-bold text-[#92400e] dark:text-amber-300 px-1 tabular-nums">
                  {textFontSize}
                </span>
                <button
                  onClick={() => setTextFontSize((s) => Math.min(24, s + 1))}
                  className="min-h-9 px-2 text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]"
                  title="Larger text"
                >
                  A+
                </button>
              </div>
            )}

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

        {/* View Mode Selector & Desktop Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-1.5 w-full sm:w-auto">
          {/* Segmented View Mode Selector: full-width grid on mobile, inline on desktop */}
          <div className="grid grid-cols-4 sm:flex sm:items-center reader-control-btn rounded-xl p-1 sm:p-0.5 w-full sm:w-auto gap-1 sm:gap-0">
            <button
              onClick={() => setViewMode('flipbook')}
              className={`min-h-9 sm:min-h-7 px-1.5 sm:px-2 py-1 rounded-lg font-bold transition-all flex items-center justify-center gap-1 text-[11px] ${
                viewMode === 'flipbook'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white'
              }`}
              title="Interactive Flipbook Page-Turning Mode"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Flipbook</span>
            </button>
            <button
              onClick={() => setViewMode('scroll')}
              className={`min-h-9 sm:min-h-7 px-1.5 sm:px-2 py-1 rounded-lg font-bold transition-all flex items-center justify-center gap-1 text-[11px] ${
                viewMode === 'scroll'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white'
              }`}
              title="Standard Continuous Scroll Mode"
            >
              <ChevronsUpDown className="w-3.5 h-3.5 shrink-0" />
              <span>Scroll</span>
            </button>
            <button
              onClick={() => setViewMode('canvas')}
              className={`min-h-9 sm:min-h-7 px-1.5 sm:px-2 py-1 rounded-lg font-bold transition-all flex items-center justify-center gap-1 text-[11px] ${
                viewMode === 'canvas'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white'
              }`}
              title="High-DPI Visual Canvas"
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Visual</span>
            </button>
            {pdfDoc && (
              <button
                onClick={() => setViewMode('text')}
                className={`min-h-9 sm:min-h-7 px-1.5 sm:px-2 py-1 rounded-lg font-bold transition-all flex items-center justify-center gap-1 text-[11px] ${
                  viewMode === 'text'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white'
                }`}
                title="Typography Text Mode"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Text</span>
              </button>
            )}
          </div>

          {/* Desktop Zoom, Sound & Bookmark Controls */}
          <div className="hidden sm:flex items-center gap-1 sm:gap-1.5">
            {viewMode === 'flipbook' && (
              <>
                <div className="flex items-center reader-control-btn rounded-xl p-0.5">
                  <button
                    onClick={() => flipBookRef.current?.zoomOut()}
                    disabled={flipZoom <= READER_MIN_ZOOM / 100}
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
                    disabled={flipZoom >= READER_MAX_ZOOM / 100}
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

            {viewMode === 'scroll' && (
              <>
                <div className="flex items-center reader-control-btn rounded-xl p-0.5">
                  <button
                    onClick={() => setScrollZoom((z) => Math.max(READER_MIN_ZOOM, z - READER_ZOOM_STEP))}
                    disabled={scrollZoom <= READER_MIN_ZOOM}
                    aria-label="Zoom out"
                    className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] disabled:opacity-25 transition-colors active:scale-95"
                    title="Zoom Out (Min 75%)"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-bold px-1.5 text-[11px] min-w-[38px] text-center tabular-nums">
                    {scrollZoom}%
                  </span>
                  <button
                    onClick={() => setScrollZoom((z) => Math.min(READER_MAX_ZOOM, z + READER_ZOOM_STEP))}
                    disabled={scrollZoom >= READER_MAX_ZOOM}
                    aria-label="Zoom in"
                    className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] disabled:opacity-25 transition-colors active:scale-95"
                    title="Zoom In (Up to 250%)"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  onClick={() => {
                    setScrollZoom(100);
                    const pageEl = document.getElementById(`pdf-scroll-page-${currentPage}`);
                    if (pageEl) pageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="p-1 px-2 rounded-xl reader-control-btn text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] transition-colors active:scale-95 hidden xs:inline-flex"
                  title="Reset Zoom to 100%"
                >
                  Fit
                </button>
              </>
            )}

            {viewMode === 'canvas' && (
              <>
                <div className="flex items-center reader-control-btn rounded-xl p-0.5">
                  <button
                    onClick={() => setZoom((z) => Math.max(READER_MIN_ZOOM, z - READER_ZOOM_STEP))}
                    disabled={zoom <= READER_MIN_ZOOM}
                    aria-label="Zoom out"
                    className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] disabled:opacity-25 transition-colors active:scale-95"
                    title="Zoom Out (Min 75%)"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-bold px-1.5 text-[11px] min-w-[38px] text-center tabular-nums">
                    {zoom}%
                  </span>
                  <button
                    onClick={() => setZoom((z) => Math.min(READER_MAX_ZOOM, z + READER_ZOOM_STEP))}
                    disabled={zoom >= READER_MAX_ZOOM}
                    aria-label="Zoom in"
                    className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] disabled:opacity-25 transition-colors active:scale-95"
                    title="Zoom In (Up to 250%)"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  onClick={() => {
                    setZoom(100);
                    readingBoxScrollRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                  }}
                  className="p-1 px-2 rounded-xl reader-control-btn text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] transition-colors active:scale-95 hidden xs:inline-flex"
                  title="Reset Zoom to 100%"
                >
                  Fit
                </button>
              </>
            )}

            {viewMode === 'text' && (
              <div className="flex items-center reader-control-btn rounded-xl p-0.5">
                <button
                  onClick={() => setTextFontSize((s) => Math.max(14, s - 1))}
                  className="p-1 px-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] text-[11px] font-bold transition-colors active:scale-95"
                  title="Decrease Text Size"
                >
                  A-
                </button>
                <span className="font-bold px-1.5 text-[11px] text-center tabular-nums">
                  {textFontSize}px
                </span>
                <button
                  onClick={() => setTextFontSize((s) => Math.min(24, s + 1))}
                  className="p-1 px-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] text-[11px] font-bold transition-colors active:scale-95"
                  title="Increase Text Size"
                >
                  A+
                </button>
              </div>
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

      {/* Page Jump Modal / Dropdown */}
      {!isFullscreen && showPageJump && (
        <form
          onSubmit={handlePageJumpSubmit}
          className="w-full max-w-sm apple-glass-frosted border-2 border-amber-500/40 rounded-3xl p-4 shadow-xl flex items-center gap-3 animate-in fade-in zoom-in-95 text-xs text-[#2c241d] dark:text-[#f4efe8]"
        >
          <label htmlFor="pdf-page-jump-input" className="font-bold whitespace-nowrap">Go to page (1–{totalPages}):</label>
          <input
            id="pdf-page-jump-input"
            type="number"
            min={1}
            max={totalPages}
            aria-label="Jump to page number"
            value={pageJumpInput}
            onChange={(e) => setPageJumpInput(e.target.value)}
            autoFocus
            className="w-24 apple-glass-input rounded-xl px-3 py-2 text-base sm:text-sm text-center font-bold outline-none"
          />
          <button
            type="submit"
            className="min-h-10 sm:min-h-8 px-4 py-1.5 glass-button-primary text-white rounded-xl font-bold"
          >
            Go
          </button>
          <button
            type="button"
            onClick={() => setShowPageJump(false)}
            aria-label="Close page jump"
            className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* Bookmark Popup Form */}
      {!isFullscreen && showBookmarkForm && (
        <div className="w-full apple-glass-frosted border-2 border-amber-500/40 rounded-3xl p-4 shadow-xl space-y-3 animate-in fade-in zoom-in-95 text-xs text-[#2c241d] dark:text-[#f4efe8]">
          <div className="flex justify-between items-center font-bold">
            <span>Add Bookmark for Page {currentPage} of {totalPages}</span>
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
            aria-label="Bookmark optional note or label"
            placeholder="Add optional note or label..."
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

      {/* Gentle Fallback Notice Banner */}
      {fallbackNotice && (
        <div className="w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-[#2c241d] dark:text-[#f4efe8] text-xs font-medium animate-in fade-in slide-in-from-top-2 shadow-sm">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{fallbackNotice}</span>
          </div>
          <button
            onClick={() => setFallbackNotice(null)}
            aria-label="Dismiss notification"
            className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg text-stone-500 dark:text-stone-300 transition-colors"
            title="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Document Render Area: 3D FlipBook Engine OR Standard Scroll OR Visual Canvas / Text */}
      <div className="w-full relative">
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
      {viewMode === 'flipbook' ? (
        <div
          data-flipbook-wrapper="true"
          className="w-full flex justify-center animate-in fade-in relative select-none cursor-pointer"
          onPointerDown={handleBookPointerDown}
          onPointerUp={handleBookPointerUp}
          onMouseMove={handleBookMouseMove}
          onMouseLeave={handleBookMouseLeave}
        >
          <FlipBookErrorBoundary onError={handleFlipError} fallback={null}>
            <FlipBookEngine
              ref={flipBookRef}
              pages={pdfFlipPages}
              initialPage={currentPage}
              bookTitle={book.displayTitle}
              author={book.author}
              coverUrl={book.coverUrl}
              zoom={flipZoom}
              onZoomChange={setFlipZoom}
              isSoundEnabled={isSoundEnabled}
              onToggleSound={() => setIsSoundEnabled((p) => !p)}
              hideControls={true}
              externalTouchHandled={Boolean(onRegisterFlipbookController)}
              onInitError={handleFlipError}
              onInitReady={handleFlipInitReady}
              onPageChange={(pageIndex) => {
                const targetP = pageIndex === 0 ? 1 : Math.min(pageIndex, totalPages);
                setCurrentPage(targetP);
                const maxPages = pdfDocRef.current ? pdfDocRef.current.numPages : totalPages;
                onUpdateProgress({
                  bookId: book.id,
                  currentPage: targetP,
                  totalPages: maxPages,
                  percentage: Math.round((targetP / maxPages) * 100),
                  updatedAt: new Date().toISOString(),
                });
              }}
            />
          </FlipBookErrorBoundary>
        </div>
      ) : viewMode === 'scroll' ? (
        /* Standard Scroll Continuous Reading View */
        <div className="w-full flex flex-col items-center">
          <div
            ref={scrollContainerRef}
            id="pdf-scroll-container"
            className="w-full max-h-[82dvh] sm:max-h-[86dvh] overflow-x-auto overflow-y-auto touch-pan-x touch-pan-y rounded-3xl p-2 sm:p-4 md:p-6 custom-scrollbar apple-glass-frosted border border-white/60 dark:border-white/10 shadow-2xl relative select-none"
            style={{
              WebkitOverflowScrolling: 'touch',
            }}
          >
            {/* Scrollable Indicator badge when scrollZoom > 100 */}
            {scrollZoom > 100 && (
              <div className="sticky top-2 right-2 float-right z-20 pointer-events-none bg-black/75 dark:bg-black/85 backdrop-blur-md text-white text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 shadow-lg border border-white/10 opacity-90 transition-opacity mb-[-28px]">
                <Move className="w-3 h-3 text-amber-400" />
                <span>{scrollZoom}% • Scrollable</span>
              </div>
            )}

            <div className="w-fit min-w-full flex flex-col items-center gap-6">
              {/* Book Info Top Banner */}
              <div className="w-full max-w-2xl sticky left-0 py-2.5 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-2 text-xs text-[#6b5d4d] dark:text-[#b3a99b]">
                <div className="flex items-center gap-2 min-w-0">
                  <ScrollText className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0" />
                  <span className="font-bold text-[#2c241d] dark:text-[#f4efe8] truncate">{book.displayTitle}</span>
                </div>
                <span className="font-mono font-bold tabular-nums shrink-0">Standard Scroll • {totalPages} Pages</span>
              </div>

              {/* Document Pages List in Windowed Virtual Continuous Scroll (5 pages above + 5 pages below pre-rendered) */}
              {pdfDoc ? (
                Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
                  const isInWindow = Math.abs(p - currentPage) <= 5;
                  const zoomedUrl = scrollZoom !== 100 ? visualCacheSnapshot[`${p}_${scrollZoom}`]?.url : undefined;
                  const imgUrl = isInWindow ? (zoomedUrl || flipPageImages[p]) : undefined;
                  const pageWidthPx = Math.round(scrollBaseWidth * (scrollZoom / 100));
                  return (
                    <div
                      key={`scroll-page-${p}`}
                      id={`pdf-scroll-page-${p}`}
                      data-scroll-page={p}
                      className="pdf-scroll-page-item shrink-0 flex flex-col items-center transition-[width] duration-150"
                      style={{
                        width: `${pageWidthPx}px`,
                        contentVisibility: 'auto',
                        containIntrinsicSize: `${pageWidthPx}px ${Math.round(pageWidthPx / (pageAspectRatio || 1 / 1.414))}px`,
                      }}
                    >
                      {/* Page Container Card with Paper Shadow & Elevation */}
                      <div className="w-full rounded-2xl bg-white dark:bg-[#1a1714] text-[#2c241d] dark:text-[#f4efe8] shadow-xl border border-black/10 dark:border-white/10 overflow-hidden relative group">
                        {/* Page Top Header Bar */}
                        <div className="px-3.5 py-1.5 bg-black/5 dark:bg-white/5 border-b border-black/5 dark:border-white/10 flex items-center justify-between text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                          <span className="font-bold font-mono tabular-nums">
                            Page {p} <span className="opacity-80">/ {totalPages}</span>
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentPage(p);
                                setShowBookmarkForm(true);
                              }}
                              className="flex items-center gap-1 font-bold text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#b45309] dark:hover:text-amber-400 transition-colors cursor-pointer"
                              title={`Bookmark Page ${p}`}
                            >
                              <BookmarkIcon className="w-3 h-3" />
                              <span className="hidden sm:inline">Bookmark</span>
                            </button>
                          </div>
                        </div>

                        {/* Page Content Display — 5 above & 5 below held pre-rendered in unified bitmap cache */}
                        <div className="w-full flex items-center justify-center p-2 sm:p-4 bg-[#fbf9f6] dark:bg-[#15120f]">
                          {imgUrl ? (
                            <img
                              src={imgUrl}
                              alt={`Page ${p}`}
                              className="w-full h-auto object-contain rounded-lg shadow-xs select-none pointer-events-none"
                            />
                          ) : (
                            <div
                              className="w-full flex flex-col items-center justify-center text-[#6b5d4d] dark:text-[#b3a99b] space-y-3 p-6"
                              style={{
                                aspectRatio: pageAspectRatio ? `${pageAspectRatio}` : '1 / 1.414',
                              }}
                            >
                              <div className={`w-full max-w-[74%] space-y-2.5 ${isInWindow ? 'motion-safe:animate-pulse opacity-45' : 'opacity-25'}`}>
                                <div className="h-2.5 w-1/3 rounded-full bg-stone-400/50 dark:bg-stone-600/50 mx-auto" />
                                <div className="h-2 w-full rounded-full bg-stone-300/50 dark:bg-stone-700/50" />
                                <div className="h-2 w-11/12 rounded-full bg-stone-300/50 dark:bg-stone-700/50" />
                                <div className="h-2 w-4/5 rounded-full bg-stone-300/50 dark:bg-stone-700/50" />
                              </div>
                              <span className="text-xs font-medium font-mono tabular-nums opacity-70">
                                Page {p}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : sampleData ? (
                sampleData.chapters.map((ch, chIdx) => {
                  const pageWidthPx = Math.round(scrollBaseWidth * (scrollZoom / 100));
                  return (
                    <div
                      key={`scroll-chapter-${chIdx}`}
                      id={`pdf-scroll-page-${chIdx + 1}`}
                      data-scroll-page={chIdx + 1}
                      className="pdf-scroll-page-item shrink-0 bg-white dark:bg-[#1a1714] text-[#2c241d] dark:text-[#f4efe8] rounded-2xl shadow-xl border border-black/10 dark:border-white/10 p-6 sm:p-8 space-y-4 transition-[width] duration-150"
                      style={{ width: `${pageWidthPx}px` }}
                    >
                      <h2 className="font-display font-bold text-xl text-[#b45309] dark:text-amber-400 border-b border-black/10 dark:border-white/10 pb-2">
                        {ch.title}
                      </h2>
                      <div className="space-y-4 font-serif text-base leading-relaxed text-[#3b2f23] dark:text-[#ede7df]">
                        {ch.content.map((para, pIdx) => (
                          <p key={pIdx} className="text-justify indent-6 leading-loose">
                            {para}
                          </p>
                        ))}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-8 px-4 text-center text-[#6b5d4d] dark:text-[#b3a99b] space-y-3 max-w-md mx-auto">
                  {isLoadingPdf ? (
                    <>
                      <FileText className="w-8 h-8 mx-auto text-amber-500 motion-safe:animate-pulse" />
                      <p className="font-bold text-sm">Loading document pages...</p>
                    </>
                  ) : (
                    <>
                      <BookOpen className="w-8 h-8 mx-auto text-amber-500" />
                      <p className="font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                        Original PDF Not Attached
                      </p>
                      <p className="text-xs opacity-90">
                        Attach the PDF file for &ldquo;{book.displayTitle}&rdquo; to read all pages.
                      </p>
                      <button
                        type="button"
                        disabled={isAttachingFile}
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full sm:w-auto max-w-full min-w-0 overflow-hidden px-4 py-2.5 glass-button-primary text-white text-xs font-bold rounded-2xl shadow-md transition-all active:scale-95 disabled:opacity-60 flex sm:inline-flex items-center justify-center gap-2 mx-auto"
                      >
                        <Upload className="w-4 h-4 shrink-0" />
                        <span className="truncate">Select PDF File</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          id="reading-box"
          onPointerDown={handleBookPointerDown}
          onPointerUp={handleBookPointerUp}
          onMouseMove={handleBookMouseMove}
          onMouseLeave={handleBookMouseLeave}
          title={
            pdfDoc
              ? hoverSide === 'left'
                ? currentPage > 1
                  ? 'Previous Page (Tap Left)'
                  : 'First Page'
                : currentPage < totalPages
                ? 'Next Page (Tap Right)'
                : 'Last Page'
              : undefined
          }
          className="w-full apple-glass-frosted text-[#2c241d] dark:text-[#f4efe8] rounded-3xl shadow-2xl p-2 sm:p-4 md:p-6 transition-colors duration-300 flex flex-col relative overflow-hidden select-none cursor-pointer"
        >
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

        {/* Subtle Ambient Edge Glow on Desktop Hover (only when readable PDF is active) */}
        <div
          className={`absolute inset-y-0 left-0 w-8 pointer-events-none z-20 transition-opacity duration-300 bg-gradient-to-r from-amber-500/10 to-transparent ${
            pdfDoc && hoverSide === 'left' && currentPage > 1 ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <div
          className={`absolute inset-y-0 right-0 w-8 pointer-events-none z-20 transition-opacity duration-300 bg-gradient-to-l from-amber-500/10 to-transparent ${
            pdfDoc && hoverSide === 'right' && currentPage < totalPages ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {/* Reading Room Pencil Loader (Only shown during initial PDF load/attach or rare cold page miss) */}
        {(isLoadingPdf || (viewMode === 'canvas' && isRenderingPage && !visualCacheSnapshot[`${currentPage}_${zoom}`] && !visualCacheSnapshot[`${currentPage}_100`]) || isAttachingFile) && (
          <div className="absolute inset-0 bg-[#FAF6F2]/88 dark:bg-[#171321]/90 backdrop-blur-md z-30 rounded-3xl flex flex-col items-center justify-center gap-2 text-xs font-bold text-[#C2410C] dark:text-[#FB923C]">
            <ReadingPencilLoader size={112} label="Opening PDF book..." />
            <span>
              {isAttachingFile
                ? 'Verifying & Attaching PDF File...'
                : isLoadingPdf
                ? 'Analyzing Structure & Opening PDF...'
                : `Opening Page ${currentPage} of ${totalPages}...`}
            </span>
          </div>
        )}

        {/* Scrollable Document Viewport within Reading Box */}
        <div
          ref={readingBoxScrollRef}
          id="reading-box-viewport"
          tabIndex={0}
          className="w-full flex-1 max-h-[80dvh] sm:max-h-[85dvh] overflow-x-auto overflow-y-auto rounded-2xl touch-pan-x touch-pan-y relative custom-scrollbar focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70"
          style={{
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {/* Zoomed & Pan Indicator badge when zoom > 100 */}
          {zoom > 100 && viewMode === 'canvas' && (
            <div className="sticky top-2 right-2 float-right z-20 pointer-events-none bg-black/75 dark:bg-black/85 backdrop-blur-md text-white text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 shadow-lg border border-white/10 opacity-90 transition-opacity mb-[-28px]">
              <Move className="w-3 h-3 text-amber-400" />
              <span>{zoom}% • Scrollable</span>
            </div>
          )}

          {/* Real PDF Display */}
          {pdfDoc ? (
            viewMode === 'text' ? (
              /* Smart Viewport-Fitted Adaptive Theme Text Mode with 5-behind / 10-ahead pre-extracted buffer */
              <div className="max-w-2xl mx-auto w-full rounded-2xl bg-[#f7f2e8] dark:bg-[#111115] border border-black/8 dark:border-white/[0.08] shadow-inner p-4 sm:p-6 md:p-7 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="border-b border-black/10 dark:border-white/10 pb-3 flex flex-wrap justify-between items-end gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold truncate">
                        {book.displayTitle}
                      </p>
                      <h2 className="font-display font-bold text-lg sm:text-xl text-[#2c241d] dark:text-[#f4efe8] mt-0.5">
                        {activeTextScreen
                          ? activeTextScreen.startPdfPage === activeTextScreen.endPdfPage
                            ? `Page ${activeTextScreen.startPdfPage}${
                                activeTextScreen.totalPartsInPage > 1
                                  ? ` • Part ${activeTextScreen.partIndex + 1}/${activeTextScreen.totalPartsInPage}`
                                  : ''
                              }`
                            : `Pages ${activeTextScreen.startPdfPage}–${activeTextScreen.endPdfPage}`
                          : `Page ${currentPage}`}
                      </h2>
                    </div>
                    <span className="text-xs font-mono px-2.5 py-1 surface-inset text-[#6b5d4d] dark:text-[#c4bbb0] rounded-xl font-bold tabular-nums shrink-0">
                      Pg {currentPage} / {totalPages}
                    </span>
                  </div>

                  {activeTextScreen && !activeTextScreen.isVisualOnly && activeTextScreen.paragraphs.length > 0 ? (
                    <div
                      className="max-w-[62ch] mx-auto w-full font-serif-book space-y-3.5 text-[#2c241d] dark:text-[#e8e1d7] text-left break-words"
                      style={{
                        fontSize: `${textFontSize}px`,
                        lineHeight: 1.7,
                      }}
                    >
                      {activeTextScreen.paragraphs.map((para, idx) => (
                        <p key={`${activeTextScreen.id}-${idx}`} className="leading-[1.7] tracking-[0.005em]">
                          {para}
                        </p>
                      ))}
                    </div>
                  ) : activeTextScreen?.isVisualOnly ? (
                    <div className="py-10 text-center text-[#6b5d4d] dark:text-[#b3a99b] space-y-3">
                      <FileText className="w-10 h-10 mx-auto opacity-60" />
                      <p className="font-bold text-sm">
                        Page {activeTextScreen.startPdfPage} is a visual or scanned page
                      </p>
                      <button
                        onClick={() => setViewMode('canvas')}
                        className="mt-2 px-4 py-2 glass-button-primary text-white text-xs font-bold rounded-xl"
                      >
                        Switch to Visual Mode
                      </button>
                    </div>
                  ) : (
                    <div className="py-8 space-y-3 motion-safe:animate-pulse opacity-45">
                      <div className="h-3 w-2/3 rounded-full bg-stone-400/50 dark:bg-stone-600/50" />
                      <div className="h-2.5 w-full rounded-full bg-stone-300/50 dark:bg-stone-700/50" />
                      <div className="h-2.5 w-11/12 rounded-full bg-stone-300/50 dark:bg-stone-700/50" />
                      <div className="h-2.5 w-4/5 rounded-full bg-stone-300/50 dark:bg-stone-700/50" />
                    </div>
                  )}
                </div>

                {/* Clean Screen Turn Footer */}
                <div className="pt-3 border-t border-black/10 dark:border-white/10 flex items-center justify-between gap-2 text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium shrink-0">
                  <button
                    type="button"
                    onClick={() => navigateTextScreen(-1)}
                    disabled={currentPage <= 1 && activeTextScreenIndex <= 0}
                    className="no-page-turn min-h-9 px-3 py-1 rounded-xl reader-control-btn disabled:opacity-30 flex items-center gap-1 font-bold text-[#2c241d] dark:text-[#f4efe8] shrink-0"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <span className="truncate text-center tabular-nums">
                    {activeTextScreen?.wordCount ? `${activeTextScreen.wordCount} words fitted` : `Page ${currentPage}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigateTextScreen(1)}
                    disabled={currentPage >= totalPages && activeTextScreenIndex >= smartTextScreens.length - 1}
                    className="no-page-turn min-h-9 px-3 py-1 rounded-xl reader-control-btn disabled:opacity-30 flex items-center gap-1 font-bold text-[#2c241d] dark:text-[#f4efe8] shrink-0"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              /* High-DPI Visual Canvas Mode with Instant 5-Left / 6-Right Pre-Rendered Frames */
              <div className="w-fit min-w-full flex flex-col items-center justify-start p-1 sm:p-3">
                {(() => {
                  const zoomedVisual = visualCacheSnapshot[`${currentPage}_${zoom}`];
                  const baseVisual = visualCacheSnapshot[`${currentPage}_100`];
                  const cachedVisual = zoomedVisual || baseVisual;
                  const scaleRatio = !zoomedVisual && baseVisual ? zoom / 100 : 1;
                  const renderW = cachedVisual ? Math.round(cachedVisual.width * scaleRatio) : pageDimensions?.width;
                  const renderH = cachedVisual ? Math.round(cachedVisual.height * scaleRatio) : pageDimensions?.height;

                  return (
                    <div
                      className="shadow-2xl rounded-2xl border border-white/60 dark:border-white/10 bg-white dark:bg-[#1a1714] relative transition-all duration-150 shrink-0"
                      style={{
                        width: renderW ? `${renderW}px` : undefined,
                        height: renderH ? `${renderH}px` : undefined,
                        minHeight: hasRenderedOnce || cachedVisual ? undefined : '360px',
                        aspectRatio:
                          !cachedVisual && !pageDimensions && pageAspectRatio
                            ? `${pageAspectRatio}`
                            : undefined,
                      }}
                    >
                      {cachedVisual ? (
                        <img
                          src={cachedVisual.url}
                          alt={`Page ${currentPage}`}
                          width={renderW}
                          height={renderH}
                          className="block rounded-2xl select-none pointer-events-none"
                          style={{
                            width: `${renderW}px`,
                            height: `${renderH}px`,
                          }}
                        />
                      ) : currentPage === 1 && book.coverUrl && !hasRenderedOnce ? (
                        <img
                          src={book.coverUrl}
                          alt={book.displayTitle}
                          className="max-w-full max-h-[75dvh] object-contain rounded-2xl animate-in fade-in duration-150"
                        />
                      ) : null}
                      <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
                    </div>
                  );
                })()}
              </div>
            )
          ) : (
            /* When PDF document binary is not yet attached to the book record */
            <div className="max-w-2xl mx-auto w-full space-y-5 p-3 sm:p-6 min-h-full cursor-default">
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
                  Page {currentPage} of {totalPages}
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

              {loadError && (
                <FriendlyErrorCard
                  compact
                  code={loadDiagEntry?.code || 'REV-RDR-001'}
                  title="Unable to Render PDF Document"
                  explanation="This PDF could not be opened cleanly. Your saved bookmarks, notes, and library remain safe. You can retry loading, continue with the excerpt below, or re-attach your original PDF."
                  module="PDF/EPUB Reader"
                  operation="Load PDF document"
                  technicalSummary={loadError}
                  diagnosticEntry={loadDiagEntry}
                  onRetry={() => {
                    setLoadError(null);
                    setReloadNonce((n) => n + 1);
                  }}
                  retryLabel="Retry Loading"
                  onContinue={() => setLoadError(null)}
                  continueLabel="Dismiss"
                />
              )}

              <div className="apple-glass-frosted border border-amber-500/30 rounded-2xl p-4 sm:p-6 text-center space-y-4 shadow-md overflow-hidden w-full">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 mx-auto flex items-center justify-center">
                  <BookOpen className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                    Attach Original PDF Document
                  </h3>
                  <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] max-w-md mx-auto leading-relaxed">
                    To view all original formatted pages, illustrations, and typography inside this book, select your PDF file:
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isAttachingFile}
                  onClick={() => fileInputRef.current?.click()}
                  title={`Select PDF file (${book.originalFileName || 'document.pdf'})`}
                  className="w-full sm:w-auto max-w-full min-w-0 overflow-hidden px-4 sm:px-5 py-2.5 glass-button-primary text-white text-xs font-bold rounded-2xl shadow-md transition-all active:scale-95 disabled:opacity-60 flex sm:inline-flex items-center justify-center gap-2 mx-auto"
                >
                  {isAttachingFile ? (
                    <Loader2 className="w-4 h-4 shrink-0 motion-safe:animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 sm:flex-initial flex flex-col sm:flex-row sm:items-center sm:gap-1.5 items-center justify-center overflow-hidden">
                    <span className="shrink-0 whitespace-nowrap">
                      {isAttachingFile ? 'Verifying PDF File...' : 'Select PDF File'}
                    </span>
                    <span
                      title={book.originalFileName || 'document.pdf'}
                      className="text-[11px] font-mono font-medium opacity-90 truncate w-full sm:w-auto sm:max-w-[260px]"
                    >
                      ({formatMiddleTruncate(book.originalFileName || 'document.pdf', 32)})
                    </span>
                  </span>
                </button>
              </div>

              {sampleData && sampleData.chapters.length > 0 && (
                <div className="font-serif text-sm leading-relaxed space-y-3 text-[#3b2f23] dark:text-[#ede7df] opacity-90">
                  <p className="font-bold text-xs uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b]">
                    Preview Excerpt:
                  </p>
                  {sampleData.chapters[0].content.slice(0, 2).map((para, idx) => (
                    <p key={idx} className="indent-4 text-justify">
                      {para}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      )}
      </div>
    </div>
  );
});
