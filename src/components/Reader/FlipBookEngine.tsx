import React, { useEffect, useRef, useState, useCallback, useImperativeHandle, forwardRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ZoomIn,
  ZoomOut,
  Volume2,
  VolumeX,
  Sparkles,
  Maximize2,
  RotateCcw,
  BookOpen,
  Eye,
  Sliders,
  Move,
} from 'lucide-react';
import * as PageFlipModule from 'page-flip';
import { ReadingPencilLoader } from '../Loaders';

// Safely resolve PageFlip constructor without ever throwing an uncaught TypeError
function resolvePageFlipConstructor(): any {
  try {
    const mod = PageFlipModule as any;
    if (typeof mod?.PageFlip === 'function') return mod.PageFlip;
    if (typeof mod?.default?.PageFlip === 'function') return mod.default.PageFlip;
    if (typeof mod?.default === 'function') return mod.default;
    if (typeof mod === 'function') return mod;
    if (typeof window !== 'undefined') {
      if (typeof (window as any)?.St?.PageFlip === 'function') return (window as any).St.PageFlip;
      if (typeof (window as any)?.PageFlip === 'function') return (window as any).PageFlip;
    }
  } catch {
    // Ignore constructor inspection errors
  }
  return null;
}

export interface FlipBookPageData {
  id: string | number;
  title?: string;
  chapterTitle?: string;
  pageNumber?: number;
  content: React.ReactNode;
  density?: 'hard' | 'soft';
  isCover?: boolean;
}

export interface FlipBookEngineRef {
  flipNext: (corner?: 'top' | 'bottom') => void;
  flipPrev: (corner?: 'top' | 'bottom') => void;
  flip: (pageIndex: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomToggle: () => void;
  zoomReset: () => void;
  getZoom: () => number;
  triggerTapRipple?: (clientX: number, clientY: number, direction: 'prev' | 'next') => void;
  updatePageImage?: (pageNumber: number, dataUrl: string) => void;
  evictPageImage?: (pageNumber: number) => void;
}

export interface FlipBookEngineProps {
  pages: FlipBookPageData[];
  initialPage?: number; // 0-indexed
  bookTitle: string;
  author?: string;
  coverUrl?: string;
  onPageChange?: (pageIndex: number, totalPages: number) => void;
  width?: number;
  height?: number;
  zoom?: number; // Zoom percentage as factor (1.0 = 100%, 2.5 = 250%)
  onZoomChange?: (zoom: number) => void;
  isSoundEnabled?: boolean;
  onToggleSound?: () => void;
  hideControls?: boolean; // When true, parent renders unified toolbar
  externalTouchHandled?: boolean; // True when ReadingRoom intercepts Flipbook mobile/tablet touch gestures
  onInitError?: (error: Error | string) => void; // Triggered if 3D animation encounters an initialization error
  onInitReady?: () => void; // Triggered once cloned DOM is mounted into StPageFlip container
}

export interface FlipBookErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
  onError?: (error: Error) => void;
}

export interface FlipBookErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class FlipBookErrorBoundary extends React.Component<FlipBookErrorBoundaryProps, FlipBookErrorBoundaryState> {
  override state: FlipBookErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): FlipBookErrorBoundaryState {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.warn('FlipBookErrorBoundary captured unhandled 3D flip engine error:', error, errorInfo);
    if (this.props.onError) {
      this.props.onError(error);
    }
  }

  public override render() {
    if (this.state.hasError) {
      return this.props.fallback || null;
    }
    return this.props.children;
  }
}

// Gentle paper rustle audio synthesizer using Web Audio API
export function playPageFlipSound() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const duration = 0.09; // 90ms
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      // Soft randomized paper friction envelope
      const decay = Math.exp(-i / (bufferSize * 0.4));
      data[i] = (Math.random() * 2 - 1) * decay * 0.6;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    // Filter to simulate warm physical paper texture
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(350, ctx.currentTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.005, ctx.currentTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.onended = () => {
      ctx.close().catch(() => {});
    };
    noise.start();
  } catch {
    // Silently ignore if audio context is restricted
  }
}

export const FlipBookEngine = forwardRef<FlipBookEngineRef, FlipBookEngineProps>(({
  pages,
  initialPage = 0,
  bookTitle,
  author,
  coverUrl,
  onPageChange,
  width = 460,
  height = 640,
  zoom: propZoom,
  onZoomChange,
  isSoundEnabled: propIsSoundEnabled,
  onToggleSound,
  hideControls = false,
  externalTouchHandled = false,
  onInitError,
  onInitReady,
}, ref) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sourcePagesRef = useRef<HTMLDivElement | null>(null);
  const pageFlipInstanceRef = useRef<any>(null);

  const [currentPage, setCurrentPage] = useState<number>(initialPage);
  const [totalPages, setTotalPages] = useState<number>(pages.length);
  const [localSound, setLocalSound] = useState<boolean>(true);
  const isSoundEnabled = typeof propIsSoundEnabled === 'boolean' ? propIsSoundEnabled : localSound;
  const isSoundEnabledRef = useRef<boolean>(isSoundEnabled);
  isSoundEnabledRef.current = isSoundEnabled;
  const onPageChangeRef = useRef(onPageChange);
  onPageChangeRef.current = onPageChange;
  const onInitErrorRef = useRef(onInitError);
  onInitErrorRef.current = onInitError;
  const onInitReadyRef = useRef(onInitReady);
  onInitReadyRef.current = onInitReady;

  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('landscape');
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [initFailed, setInitFailed] = useState<boolean>(false);
  const [sliderVal, setSliderVal] = useState<number>(initialPage);
  const lastFlipTimeRef = useRef<number>(0);

  // Accessible Zoom level in 3D flipbook (0.75 = 75% to 2.5 = 250%, step 25%)
  const [localZoom, setLocalZoom] = useState<number>(1.0);
  const zoom = typeof propZoom === 'number' ? propZoom : localZoom;
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const handleZoomIn = useCallback(() => {
    const next = Math.min(2.5, Math.round((zoom + 0.25) * 100) / 100);
    setLocalZoom(next);
    onZoomChange?.(next);
  }, [zoom, onZoomChange]);

  const handleZoomOut = useCallback(() => {
    const next = Math.max(0.75, Math.round((zoom - 0.25) * 100) / 100);
    setLocalZoom(next);
    onZoomChange?.(next);
  }, [zoom, onZoomChange]);

  const handleZoomToggle = useCallback(() => {
    const next = zoom >= 2.5 ? 1.0 : Math.round((zoom + 0.25) * 100) / 100;
    setLocalZoom(next);
    onZoomChange?.(next);
  }, [zoom, onZoomChange]);

  const handleZoomReset = useCallback(() => {
    setLocalZoom(1.0);
    onZoomChange?.(1.0);
    viewportRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  }, [onZoomChange]);

  const handleToggleSound = useCallback(() => {
    if (onToggleSound) {
      onToggleSound();
    } else {
      setLocalSound((prev) => !prev);
    }
  }, [onToggleSound]);

  const [touchRipple, setTouchRipple] = useState<{
    x: number;
    y: number;
    direction: 'prev' | 'next';
    id: number;
  } | null>(null);
  const touchGestureRef = useRef<{
    x: number;
    y: number;
    time: number;
    lockedAxis: 'h' | 'v' | null;
    multiTouch: boolean;
    rect: DOMRect;
  } | null>(null);

  const triggerTouchRipple = useCallback((x: number, y: number, direction: 'prev' | 'next') => {
    const id = Date.now();
    setTouchRipple({ x, y, direction, id });
    setTimeout(() => {
      setTouchRipple((curr) => (curr && curr.id === id ? null : curr));
    }, 240);
  }, []);

  // Natural page-turn cadence across all viewports (matches original physical book turn timing)
  const handleFlipNext = useCallback((corner: 'top' | 'bottom' = 'top') => {
    const now = Date.now();
    if (now - lastFlipTimeRef.current < 420) return;
    lastFlipTimeRef.current = now;

    if (pageFlipInstanceRef.current) {
      pageFlipInstanceRef.current.flipNext(corner);
    } else if (initFailed) {
      const nextP = Math.min(totalPages - 1, currentPage + 1);
      setCurrentPage(nextP);
      setSliderVal(nextP);
      if (isSoundEnabled) playPageFlipSound();
      if (onPageChange) onPageChange(nextP, totalPages);
    }
    viewportRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [initFailed, totalPages, currentPage, isSoundEnabled, onPageChange]);

  const handleFlipPrev = useCallback((corner: 'top' | 'bottom' = 'top') => {
    const now = Date.now();
    if (now - lastFlipTimeRef.current < 420) return;
    lastFlipTimeRef.current = now;

    if (pageFlipInstanceRef.current) {
      pageFlipInstanceRef.current.flipPrev(corner);
    } else if (initFailed) {
      const prevP = Math.max(0, currentPage - 1);
      setCurrentPage(prevP);
      setSliderVal(prevP);
      if (isSoundEnabled) playPageFlipSound();
      if (onPageChange) onPageChange(prevP, totalPages);
    }
    viewportRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [initFailed, currentPage, isSoundEnabled, onPageChange, totalPages]);

  const handleFlipNextRef = useRef(handleFlipNext);
  handleFlipNextRef.current = handleFlipNext;
  const handleFlipPrevRef = useRef(handleFlipPrev);
  handleFlipPrevRef.current = handleFlipPrev;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Fallback native capture-phase touch handler when FlipBookEngine is rendered standalone
  // (skipped when ReadingRoom owns touch interception via externalTouchHandled)
  useEffect(() => {
    if (externalTouchHandled) return;
    const el = viewportRef.current;
    if (!el) return;

    const onTouchStartCapture = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, textarea, select, a, [role="button"], .no-page-turn')) {
        return;
      }
      if (e.touches.length > 1) {
        if (touchGestureRef.current) {
          touchGestureRef.current.multiTouch = true;
        }
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      const rect = el.getBoundingClientRect();
      // Reserve left & right 28px side rails on mobile/tablet strictly for vertical page scrolling
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        if (touch.clientX <= rect.left + 28 || touch.clientX >= rect.right - 28) {
          return;
        }
      }
      touchGestureRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        time: Date.now(),
        lockedAxis: null,
        multiTouch: false,
        rect,
      };
      if (zoomRef.current <= 1.0) {
        e.stopPropagation();
      }
    };

    const onTouchMoveCapture = (e: TouchEvent) => {
      if (!touchGestureRef.current) return;
      if (e.touches.length > 1) {
        touchGestureRef.current.multiTouch = true;
        return;
      }
      const g = touchGestureRef.current;
      const touch = e.touches[0];
      if (!touch) return;

      const dx = touch.clientX - g.x;
      const dy = touch.clientY - g.y;
      if (!g.lockedAxis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        g.lockedAxis = Math.abs(dx) >= Math.abs(dy) * 0.9 ? 'h' : 'v';
      }
      if (zoomRef.current <= 1.0) {
        if (g.lockedAxis === 'h' && e.cancelable) {
          e.preventDefault();
        }
        e.stopPropagation();
      }
    };

    const onTouchEndCapture = (e: TouchEvent) => {
      if (!touchGestureRef.current) return;
      const g = touchGestureRef.current;
      touchGestureRef.current = null;
      if (zoomRef.current <= 1.0) {
        e.stopPropagation();
      }

      if (g.multiTouch || e.changedTouches.length === 0) return;
      const touch = e.changedTouches[0];
      if (!touch) return;

      const dx = touch.clientX - g.x;
      const dy = touch.clientY - g.y;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const dt = Date.now() - g.time;

      const rect = g.rect;
      const corner: 'top' | 'bottom' = (g.y - rect.top) < rect.height / 2 ? 'top' : 'bottom';
      const rippleX = touch.clientX - rect.left;
      const rippleY = touch.clientY - rect.top;

      // 1. Horizontal Swipe / Flip Gesture (at <= 100% zoom)
      if (zoomRef.current <= 1.0 && absDx >= 22 && absDx > absDy * 1.15 && dt < 1000) {
        if (e.cancelable) e.preventDefault();
        if (dx < 0) {
          handleFlipNextRef.current(corner);
          triggerTouchRipple(rippleX, rippleY, 'next');
        } else {
          handleFlipPrevRef.current(corner);
          triggerTouchRipple(rippleX, rippleY, 'prev');
        }
        return;
      }

      // 2. Crisp Tap Gesture (works both at 100% and while zoomed)
      if (absDx < 14 && absDy < 14 && dt < 420) {
        if (e.cancelable) e.preventDefault();
        const relX = (touch.clientX - rect.left) / Math.max(1, rect.width);
        if (relX < 0.38) {
          handleFlipPrevRef.current(corner);
          triggerTouchRipple(rippleX, rippleY, 'prev');
        } else {
          handleFlipNextRef.current(corner);
          triggerTouchRipple(rippleX, rippleY, 'next');
        }
      }
    };

    const onTouchCancelCapture = () => {
      touchGestureRef.current = null;
    };

    el.addEventListener('touchstart', onTouchStartCapture, { capture: true, passive: false });
    el.addEventListener('touchmove', onTouchMoveCapture, { capture: true, passive: false });
    el.addEventListener('touchend', onTouchEndCapture, { capture: true, passive: false });
    el.addEventListener('touchcancel', onTouchCancelCapture, { capture: true, passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStartCapture, true);
      el.removeEventListener('touchmove', onTouchMoveCapture, true);
      el.removeEventListener('touchend', onTouchEndCapture, true);
      el.removeEventListener('touchcancel', onTouchCancelCapture, true);
    };
  }, [externalTouchHandled, triggerTouchRipple]);

  // Expose methods to parent ref
  useImperativeHandle(ref, () => ({
    flipNext: handleFlipNext,
    flipPrev: handleFlipPrev,
    flip: (idx: number) => {
      const now = Date.now();
      if (now - lastFlipTimeRef.current < 350) return;
      lastFlipTimeRef.current = now;

      if (pageFlipInstanceRef.current && idx >= 0 && idx < totalPages) {
        pageFlipInstanceRef.current.flip(idx);
      } else if (initFailed) {
        const target = Math.max(0, Math.min(totalPages - 1, idx));
        setCurrentPage(target);
        setSliderVal(target);
        if (isSoundEnabled) playPageFlipSound();
        if (onPageChange) onPageChange(target, totalPages);
      }
    },
    zoomIn: handleZoomIn,
    zoomOut: handleZoomOut,
    zoomToggle: handleZoomToggle,
    zoomReset: handleZoomReset,
    getZoom: () => zoom,
    triggerTapRipple: (clientX: number, clientY: number, direction: 'prev' | 'next') => {
      const stageEl = viewportRef.current?.parentElement;
      if (!stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      triggerTouchRipple(clientX - rect.left, clientY - rect.top, direction);
    },
    updatePageImage: (pageNum: number, dataUrl: string) => {
      if (!containerRef.current) return;
      // Target elements only within containerRef (cloned StPageFlip DOM, strictly isolated from React's VDOM)
      const pageEl = containerRef.current.querySelector(`[data-flip-page-idx="${pageNum}"]`);
      if (pageEl) {
        const img = pageEl.querySelector(`[data-flip-img-page="${pageNum}"]`) as HTMLImageElement | null;
        const loader = pageEl.querySelector(`[data-flip-loader-page="${pageNum}"]`) as HTMLElement | null;
        if (img) {
          img.src = dataUrl;
          img.classList.remove('hidden');
          img.classList.add('block');
        }
        if (loader) {
          loader.classList.remove('flex');
          loader.classList.add('hidden');
        }
      }
    },
    evictPageImage: (pageNum: number) => {
      if (!containerRef.current) return;
      const pageEl = containerRef.current.querySelector(`[data-flip-page-idx="${pageNum}"]`);
      if (pageEl) {
        const img = pageEl.querySelector(`[data-flip-img-page="${pageNum}"]`) as HTMLImageElement | null;
        const loader = pageEl.querySelector(`[data-flip-loader-page="${pageNum}"]`) as HTMLElement | null;
        if (img) {
          img.removeAttribute('src');
          img.classList.remove('block');
          img.classList.add('hidden');
        }
        if (loader) {
          loader.classList.remove('hidden');
          loader.classList.add('flex');
        }
      }
    },
  }), [handleFlipNext, handleFlipPrev, totalPages, initFailed, isSoundEnabled, onPageChange, handleZoomIn, handleZoomOut, handleZoomToggle, handleZoomReset, zoom]);

  // Listen to external initialPage changes
  useEffect(() => {
    if (pageFlipInstanceRef.current && typeof initialPage === 'number') {
      const current = pageFlipInstanceRef.current.getCurrentPageIndex?.();
      if (typeof current === 'number' && current !== initialPage && initialPage >= 0 && initialPage < pages.length) {
        pageFlipInstanceRef.current.flip(initialPage);
      }
    }
  }, [initialPage, pages.length]);

  // Desktop Mouse Grab-to-Pan + Click-to-Turn handlers when zoomed (zoom > 1.0)
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, time: 0, scrollLeft: 0, scrollTop: 0 });

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1.0 || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, a, [role="button"], .no-page-turn')) {
      return;
    }
    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
      scrollLeft: viewportRef.current?.scrollLeft || 0,
      scrollTop: viewportRef.current?.scrollTop || 0,
    };
  }, [zoom]);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !viewportRef.current || zoom <= 1.0) return;
    e.preventDefault();
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.hypot(dx, dy) > 6) {
      dragMovedRef.current = true;
    }
    viewportRef.current.scrollLeft = dragStartRef.current.scrollLeft - dx;
    viewportRef.current.scrollTop = dragStartRef.current.scrollTop - dy;
  }, [zoom]);

  const handleMouseUp = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const wasMoved = dragMovedRef.current;
    const start = dragStartRef.current;
    isDraggingRef.current = false;
    dragMovedRef.current = false;

    if (zoom <= 1.0 || wasMoved) return;

    const dt = Date.now() - start.time;
    const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (dist <= 6 && dt < 360) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const corner: 'top' | 'bottom' = (e.clientY - rect.top) < rect.height / 2 ? 'top' : 'bottom';
      if (relX < 0.38) {
        handleFlipPrev(corner);
      } else {
        handleFlipNext(corner);
      }
    }
  }, [zoom, handleFlipPrev, handleFlipNext]);

  const handleMouseLeave = useCallback(() => {
    isDraggingRef.current = false;
    dragMovedRef.current = false;
  }, []);

  // Synchronize book interaction mode:
  // When zoomed (zoom > 1.0), disable 3D page curl gesture listeners so scrolling/panning never triggers a page flip.
  // When at normal zoom (1.0), enable full 3D interactive page turns and corner curls.
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.style.pointerEvents = zoom > 1.0 ? 'none' : 'auto';
    }
    if (pageFlipInstanceRef.current?.setting) {
      try {
        pageFlipInstanceRef.current.setting.useMouseEvents = zoom <= 1.0;
        pageFlipInstanceRef.current.setting.mobileScrollSupport = false;
      } catch {
        // Ignore setting mutation errors
      }
    }
    if (zoom <= 1.0 && viewportRef.current) {
      viewportRef.current.scrollTo({ top: 0, left: 0 });
    }
  }, [zoom]);

  // Responsive page width and height calculation ensuring natural book aspect ratio (1:1.45)
  // across Mobile portrait/landscape, Tablet portrait/landscape, Laptop, and Desktop
  const getDimensions = useCallback(() => {
    if (typeof window === 'undefined') return { w: width, h: height };
    const maxViewportW = window.innerWidth;
    const maxViewportH = window.innerHeight;
    const isSinglePageViewport =
      maxViewportW < 768 || (maxViewportW < 920 && maxViewportH > maxViewportW * 1.1);

    if (isSinglePageViewport) {
      const availableW = Math.min(maxViewportW - 18, 460);
      const availableH = Math.max(240, Math.min(maxViewportH - 135, 800));
      const ratio = 1.45;
      let w = availableW;
      let h = Math.round(w * ratio);
      if (h > availableH) {
        h = availableH;
        w = Math.round(h / ratio);
      }
      return { w: Math.max(w, 220), h: Math.max(h, 240) };
    } else {
      // Double page spread view on landscape tablet, laptop & desktop
      const availableW = Math.min(maxViewportW - 56, 1100);
      const availableH = Math.max(300, Math.min(maxViewportH - 135, 840));
      const ratio = 1.45;
      let singleW = Math.min(Math.round((availableW - 36) / 2), 520);
      let singleH = Math.round(singleW * ratio);
      if (singleH > availableH) {
        singleH = availableH;
        singleW = Math.round(singleH / ratio);
      }
      return { w: Math.max(singleW, 260), h: Math.max(singleH, 320) };
    }
  }, [width, height]);

  // Initialize PageFlip instance
  useEffect(() => {
    if (!containerRef.current || !sourcePagesRef.current || pages.length === 0) return;

    let isDisposed = false;
    setIsInitializing(true);
    setInitFailed(false);

    const PageFlipClass = resolvePageFlipConstructor();
    if (!PageFlipClass) {
      console.warn('PageFlip library constructor not found; activating fallback reader.');
      setIsInitializing(false);
      setInitFailed(true);
      onInitErrorRef.current?.('PageFlip library constructor not found or not supported.');
      return;
    }

    if (pages.length < 2) {
      console.warn('PageFlip requires at least 2 pages; activating fallback reader.');
      setIsInitializing(false);
      setInitFailed(true);
      onInitErrorRef.current?.('Book document requires at least 2 pages for Flipbook animation.');
      return;
    }

    // Create fresh mount node inside container
    const mountNode = document.createElement('div');
    mountNode.className = 'flipbook-mount-node mx-auto';
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(mountNode);

    const dims = getDimensions();

    try {
      const pageFlip = new PageFlipClass(mountNode, {
        width: dims.w,
        height: dims.h,
        size: 'stretch',
        minWidth: 220,
        maxWidth: 600,
        minHeight: 240,
        maxHeight: 850,
        maxShadowOpacity: 0.55,
        showCover: true,
        mobileScrollSupport: false,
        useMouseEvents: true,
        swipeDistance: 20,
        showPageCorners: true,
        flippingTime: 900,
        usePortrait: true,
        startPage: Math.max(0, Math.min(initialPage || 0, Math.max(0, pages.length - 1))),
      });

      pageFlipInstanceRef.current = pageFlip;

      // Extract DOM elements from source container and clone them
      const rawElements = Array.from(sourcePagesRef.current?.children || []) as HTMLElement[];
      if (rawElements.length === 0) {
        setIsInitializing(false);
        return;
      }

      const preparedElements = rawElements.map((el) => {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.style.display = 'block';

        // Copy canvas content if present
        const origCanvases = el.querySelectorAll('canvas');
        const cloneCanvases = clone.querySelectorAll('canvas');
        origCanvases.forEach((origCanvas, i) => {
          const targetCanvas = cloneCanvases[i];
          if (targetCanvas && origCanvas) {
            targetCanvas.width = origCanvas.width;
            targetCanvas.height = origCanvas.height;
            const ctx = targetCanvas.getContext('2d');
            if (ctx) ctx.drawImage(origCanvas, 0, 0);
          }
        });

        return clone;
      });

      pageFlip.loadFromHTML(preparedElements);
      onInitReadyRef.current?.();

      // Event listeners
      pageFlip.on('init', (e: any) => {
        if (isDisposed) return;
        setIsInitializing(false);
        setOrientation(e.data?.mode || 'landscape');
        onInitReadyRef.current?.();
      });

      pageFlip.on('flip', (e: any) => {
        if (isDisposed) return;
        lastFlipTimeRef.current = Date.now();
        const newPageIndex = typeof e.data === 'number' ? e.data : 0;
        setCurrentPage(newPageIndex);
        setSliderVal(newPageIndex);

        if (isSoundEnabledRef.current) {
          playPageFlipSound();
        }

        if (onPageChangeRef.current) {
          onPageChangeRef.current(newPageIndex, pages.length);
        }
      });

      pageFlip.on('changeOrientation', (e: any) => {
        if (isDisposed) return;
        setOrientation(e.data || 'landscape');
      });

      setTotalPages(pageFlip.getPageCount() || pages.length);
    } catch (err: any) {
      console.error('Failed to initialize StPageFlip:', err);
      setInitFailed(true);
      setIsInitializing(false);
      onInitErrorRef.current?.(err instanceof Error ? err : new Error(String(err)));
    }

    return () => {
      isDisposed = true;
      if (pageFlipInstanceRef.current) {
        try {
          pageFlipInstanceRef.current.destroy();
        } catch {
          // Ignore destruction errors on rapid remount
        }
        pageFlipInstanceRef.current = null;
      }
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
  }, [pages.length, bookTitle, getDimensions]);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseInt(e.target.value, 10);
    setSliderVal(val);
  };

  const handleSliderCommit = () => {
    if (pageFlipInstanceRef.current && sliderVal !== currentPage) {
      pageFlipInstanceRef.current.flip(sliderVal);
    } else if (initFailed && sliderVal !== currentPage) {
      setCurrentPage(sliderVal);
      if (isSoundEnabled) playPageFlipSound();
      if (onPageChange) onPageChange(sliderVal, totalPages);
    }
    viewportRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  };

  // Keyboard navigation & zoom shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        handleZoomIn();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        handleZoomOut();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        handleZoomReset();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        handleFlipNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        handleFlipPrev();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleZoomIn, handleZoomOut, handleZoomReset, handleFlipNext, handleFlipPrev]);

  const dims = getDimensions();
  const isLandscape = orientation === 'landscape';
  const bookBaseW = isLandscape ? dims.w * 2 : dims.w;
  const bookBaseH = dims.h;

  return (
    <div className="w-full flex flex-col items-center select-none space-y-3 sm:space-y-4">
      {/* Hidden container storing raw React DOM nodes to be fed into StPageFlip */}
      <div ref={sourcePagesRef} className="hidden" aria-hidden="true">
        {pages.map((p, idx) => {
          const isHardCover = p.density === 'hard' || idx === 0 || idx === pages.length - 1;
          const isLeftPage = idx % 2 !== 0;

          return (
            <div
              key={p.id || idx}
              data-density={isHardCover ? 'hard' : 'soft'}
              className={`page-item w-full h-full relative overflow-hidden flex flex-col justify-between ${
                isHardCover
                  ? 'bg-gradient-to-br from-[#2c241d] via-[#1f1914] to-[#120e0b] text-[#f4efe8] shadow-2xl p-5 sm:p-8 border-4 border-[#8c7863]/30'
                  : `bg-[#fcfaf6] dark:bg-[#1a1714] text-[#2c241d] dark:text-[#ede7df] px-4 sm:px-7 pt-3.5 pb-2.5 sm:pt-5 sm:pb-3.5 ${
                      isLeftPage ? 'book-spine-gutter-left' : 'book-spine-gutter-right'
                    }`
              }`}
              style={{
                boxSizing: 'border-box',
                fontFamily: 'inherit',
              }}
            >
              {/* Paper Sheen and Texture */}
              {!isHardCover && (
                <div className="absolute inset-0 pointer-events-none opacity-[0.03] bg-[radial-gradient(#000_1px,transparent_1px)] [background-size:16px_16px]" />
              )}

              {/* Decorative Header (Page title / Book title) */}
              {!isHardCover && (
                <div className="w-full pb-2 border-b border-black/5 dark:border-white/5 flex items-center justify-between text-[11px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] font-semibold shrink-0">
                  <span className="truncate max-w-[70%]">
                    {p.chapterTitle || bookTitle}
                  </span>
                  <span className="font-mono font-bold">
                    {p.pageNumber !== undefined ? p.pageNumber : idx + 1}
                  </span>
                </div>
              )}

              {/* Page Body Content - Clean top alignment so text never gets vertically cropped */}
              <div className="flex-1 overflow-hidden relative flex flex-col justify-start my-0 w-full pt-1 pb-1">
                {p.content}
              </div>

              {/* Page Footer */}
              {!isHardCover && (
                <div className="w-full pt-2 border-t border-black/5 dark:border-white/5 flex items-center justify-between text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] shrink-0">
                  <span className="font-medium tracking-wider truncate max-w-[65%]">{bookTitle}</span>
                  <span className="font-mono font-bold">
                    Pg {p.pageNumber !== undefined ? p.pageNumber : idx + 1} / {pages.length}
                  </span>
                </div>
              )}

              {/* Hard Cover Spine Foil Accents */}
              {isHardCover && (
                <div className="absolute bottom-4 left-0 right-0 text-center text-[11px] uppercase tracking-widest text-amber-300/80 font-mono">
                  {idx === 0 ? 'Ex Libris • Tap or Drag Corner to Open' : 'Finis • Book End'}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Top Floating FlipBook Controls Bar (Shown if not managed by parent header) */}
      {!hideControls && (
        <div className="w-full max-w-4xl reader-controls-bar rounded-2xl sm:rounded-3xl p-2 sm:p-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg text-xs text-[#2c241d] dark:text-[#f4efe8]">
          {/* Navigation buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleFlipPrev('top')}
              disabled={currentPage <= 0}
              aria-label="Previous page"
              className="min-h-10 sm:min-h-9 px-2.5 sm:px-3 py-1.5 rounded-xl sm:rounded-2xl reader-control-btn disabled:opacity-30 transition-all font-bold flex items-center gap-1 active:scale-95 text-[#2c241d] dark:text-[#f4efe8]"
              title="Turn to Previous Page"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden xs:inline">Prev</span>
            </button>

            <span className="px-2.5 py-1.5 font-mono font-bold text-xs surface-inset text-[#6b5d4d] dark:text-[#c4bbb0] rounded-xl tabular-nums">
              {currentPage + 1} / {totalPages}
            </span>

            <button
              onClick={() => handleFlipNext('top')}
              disabled={currentPage >= totalPages - 1}
              aria-label="Next page"
              className="min-h-10 sm:min-h-9 px-2.5 sm:px-3 py-1.5 rounded-xl sm:rounded-2xl reader-control-btn disabled:opacity-30 transition-all font-bold flex items-center gap-1 active:scale-95 text-[#2c241d] dark:text-[#f4efe8]"
              title="Turn to Next Page"
            >
              <span className="hidden xs:inline">Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Middle: Dedicated Accessible Zoom Controls */}
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-xl sm:rounded-2xl bg-black/5 dark:bg-white/10 p-1 border border-black/5 dark:border-white/10 shadow-xs">
              <button
                onClick={handleZoomOut}
                disabled={zoom <= 0.75}
                aria-label="Zoom out"
                className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center rounded-lg sm:rounded-xl text-stone-700 dark:text-stone-300 hover:text-[#b45309] dark:hover:text-amber-400 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-25 transition-all"
                title="Zoom Out (Ctrl -)"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={handleZoomToggle}
                className="min-h-9 sm:min-h-7 px-2.5 py-1 text-xs font-mono font-bold text-[#92400e] dark:text-amber-300 hover:bg-amber-500/15 rounded-lg transition-colors tabular-nums"
                title="Click to cycle Zoom levels (75% to 250%)"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                onClick={handleZoomIn}
                disabled={zoom >= 2.5}
                aria-label="Zoom in"
                className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center rounded-lg sm:rounded-xl text-stone-700 dark:text-stone-300 hover:text-[#b45309] dark:hover:text-amber-400 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-25 transition-all"
                title="Zoom In (Ctrl +) - Up to 250%"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            {zoom > 1.0 && (
              <button
                onClick={handleZoomReset}
                className="hidden sm:inline-flex px-2 py-1 text-[11px] font-bold rounded-xl bg-amber-500/15 text-[#92400e] dark:text-amber-300 hover:bg-amber-500/25 transition-colors"
                title="Reset Zoom to 100%"
              >
                Reset
              </button>
            )}
          </div>

          {/* Audio Sound Toggle & Return to Cover */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleToggleSound}
              aria-label={isSoundEnabled ? 'Mute page turn sound' : 'Enable page turn sound'}
              className={`min-h-10 min-w-10 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-xl sm:rounded-2xl reader-control-btn transition-colors ${
                isSoundEnabled
                  ? 'text-[#b45309] dark:text-amber-400 bg-amber-500/10'
                  : 'text-[#6b5d4d] dark:text-[#b3a99b]'
              }`}
              title={isSoundEnabled ? 'Page Rustle Sound On' : 'Page Rustle Sound Off'}
            >
              {isSoundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              onClick={() => {
                if (pageFlipInstanceRef.current) {
                  pageFlipInstanceRef.current.flip(0);
                }
              }}
              aria-label="Return to cover"
              className="p-1.5 px-2 sm:p-2 sm:px-2.5 rounded-xl sm:rounded-2xl reader-control-btn text-[11px] font-bold text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white"
              title="Return to Cover"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Flipbook Stage with Zoomable Panning Viewport */}
      <div className="w-full max-w-4xl relative flex flex-col items-center justify-center p-1 sm:p-3 rounded-2xl sm:rounded-3xl apple-glass-frosted border border-white/60 dark:border-white/10 shadow-2xl overflow-hidden">
        {/* Reading Room Pencil Loader */}
        {isInitializing && (
          <div className="absolute inset-0 bg-[#FAF6F2]/85 dark:bg-[#171321]/88 backdrop-blur-md z-30 rounded-2xl sm:rounded-3xl flex flex-col items-center justify-center gap-2 text-xs font-bold text-[#C2410C] dark:text-[#FB923C] animate-in fade-in">
            <ReadingPencilLoader size={108} label="Opening Flipbook Pages..." />
            <span>Opening Flipbook Pages...</span>
          </div>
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

        {/* Natural Book Spine Drop Shadow on Desk */}
        <div className="absolute bottom-4 w-[85%] h-8 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.28)_0%,transparent_70%)] dark:bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.6)_0%,transparent_70%)] rounded-full pointer-events-none" />

        {/* Floating Quick Flip Handles on Left & Right (Shown when standalone OR whenever Zoom > 100% so zoomed users never get stuck) */}
        {(!hideControls || zoom > 1.0) && (
          <>
            <button
              type="button"
              onClick={() => handleFlipPrev('top')}
              disabled={currentPage <= 0}
              aria-label="Previous page"
              className="no-page-turn absolute left-1.5 sm:left-3 top-1/2 -translate-y-1/2 z-30 p-2 sm:p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-md transition-all active:scale-95 disabled:opacity-0 disabled:pointer-events-none shadow-xl border border-white/25"
              title="Turn Previous Page (Left Arrow)"
            >
              <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              type="button"
              onClick={() => handleFlipNext('top')}
              disabled={currentPage >= totalPages - 1}
              aria-label="Next page"
              className="no-page-turn absolute right-1.5 sm:right-3 top-1/2 -translate-y-1/2 z-30 p-2 sm:p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-md transition-all active:scale-95 disabled:opacity-0 disabled:pointer-events-none shadow-xl border border-white/25"
              title="Turn Next Page (Right Arrow)"
            >
              <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </>
        )}

        {/* Zoomable & Scrollable Viewport with Unified Mobile/Tablet Touch Gestures + 4-Way Panning */}
        <div
          ref={viewportRef}
          className={`w-full flex-1 relative z-10 py-1 select-none transition-all ${
            zoom > 1.0
              ? 'overflow-x-auto overflow-y-auto max-h-[80dvh] sm:max-h-[85dvh] cursor-grab active:cursor-grabbing touch-pan-x touch-pan-y custom-scrollbar'
              : 'overflow-hidden flex items-center justify-center max-h-[80dvh] sm:max-h-[85dvh] touch-pan-y'
          }`}
          style={{ WebkitOverflowScrolling: 'touch' }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseLeave}
        >
          {/* Magnification Active Floating Badge with Quick Reset */}
          {zoom > 1.0 && (
            <div className="sticky top-2 right-2 float-right z-30 pointer-events-auto bg-black/80 dark:bg-stone-900/90 backdrop-blur-md text-white text-[11px] font-bold px-3 py-1.5 rounded-full flex items-center gap-2 shadow-xl border border-white/20 opacity-95 transition-all mb-[-36px]">
              <Move className="w-3.5 h-3.5 text-amber-400 motion-safe:animate-pulse" />
              <span>{Math.round(zoom * 100)}% • Panning Active</span>
              <button
                onClick={handleZoomReset}
                className="px-2 py-0.5 rounded-md bg-amber-500/25 hover:bg-amber-500/40 text-amber-300 text-[11px] font-bold transition-colors"
                title="Reset zoom to 100%"
              >
                Reset
              </button>
            </div>
          )}

          {/* Sizer container providing exact physical scroll boundaries in all 4 directions */}
          <div
            className="relative mx-auto transition-all duration-150 ease-out shrink-0"
            style={
              zoom > 1.0
                ? {
                    width: `${Math.round(bookBaseW * zoom)}px`,
                    height: `${Math.round(bookBaseH * zoom)}px`,
                    minWidth: `${Math.round(bookBaseW * zoom)}px`,
                    minHeight: `${Math.round(bookBaseH * zoom)}px`,
                    margin: '16px auto',
                  }
                : zoom < 1.0
                ? {
                    width: `${Math.round(bookBaseW * zoom)}px`,
                    height: `${Math.round(bookBaseH * zoom)}px`,
                    margin: '8px auto',
                  }
                : {
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }
            }
          >
            <div
              style={
                zoom !== 1.0
                  ? {
                      width: `${bookBaseW}px`,
                      height: `${bookBaseH}px`,
                      transform: `scale(${zoom})`,
                      transformOrigin: 'top left',
                      pointerEvents: zoom > 1.0 ? 'none' : 'auto',
                      userSelect: 'none',
                    }
                  : {
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      pointerEvents: 'auto',
                    }
              }
            >
              {/* Mounted StPageFlip Book Container */}
              {!initFailed && (
                <div
                  ref={containerRef}
                  className="w-full flex items-center justify-center relative z-10"
                  style={{ minHeight: `${Math.min(440, dims.h)}px` }}
                />
              )}
            </div>
          </div>
        </div>

        {/* Fallback Clean Presentation if 3D Canvas cannot bind */}
        {initFailed && pages[currentPage] && (
          <div className="w-full max-w-lg aspect-[1/1.4] bg-[#fcfaf7] dark:bg-[#1f1b18] rounded-2xl shadow-xl border border-black/10 dark:border-white/10 p-6 flex flex-col justify-between relative z-10 overflow-hidden animate-in fade-in">
            <div className="flex-1 overflow-y-auto">
              {pages[currentPage].content}
            </div>
            <div className="pt-4 border-t border-black/5 dark:border-white/5 flex items-center justify-between text-xs text-[#6b5d4d] dark:text-[#b3a99b]">
              <span>{pages[currentPage].title || `Page ${currentPage + 1}`}</span>
              <span>{currentPage + 1} / {totalPages}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

FlipBookEngine.displayName = 'FlipBookEngine';
