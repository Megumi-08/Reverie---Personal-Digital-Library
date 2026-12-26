import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Sun,
  Moon,
  Bookmark as BookmarkIcon,
  NotebookPen,
  Trash2,
  X,
  Sparkles,
  Clock,
  Pause,
  Play,
  Edit3,
  Check,
  Copy,
  Plus,
  FileText,
  ChevronRight,
  BookOpen,
  Headphones,
  Volume2,
  VolumeX,
  CloudRain,
  Coffee,
  Flame,
  Award,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import {
  Book,
  LibraryTheme,
  ReadingProgress,
  Bookmark,
  BookNote,
  AmbientSoundscapeId,
  DailyGoal,
  ReadingSession,
} from '../../types';
import { PDFReader } from './PDFReader';
import { EPUBReader } from './EPUBReader';
import { BookmarkStickerIcon, getBookmarkRibbonPreset } from './BookmarkSticker';
import { LIBRARY_THEMES } from '../../data/themes';
import { ModalShell } from '../ModalShell';
import { SOUNDSCAPE_PRESETS, ambientSoundscape } from '../../utils/ambientSoundscapes';
import { safeCopyToClipboard, safeStorageGet, safeStorageSet } from '../../utils/safeBrowser';
import { playGoalAchievedSound } from '../../utils/goalSound';
import { formatGoalTargetValue } from '../../utils/goalFormatting';
import { toLocalDateKey } from '../../utils/streakTracker';
import type { ToastItem } from '../Toast';
import { SaveStatusBadge } from '../SaveStatusBadge';
import { ErrorBoundary } from '../ErrorBoundary';

interface ReadingRoomProps {
  book: Book;
  themeId?: 'british-library' | 'aurora' | 'medieval' | 'fireplace-study';
  progress?: ReadingProgress;
  bookmarks: Bookmark[];
  notes?: BookNote[];
  fileBuffer?: ArrayBuffer | Blob;
  defaultFontSize?: number;
  defaultFontFamily?: string;
  defaultSoundscape?: AmbientSoundscapeId;
  defaultSoundscapeVolume?: number;
  dailyGoal?: DailyGoal;
  todayMinutes?: number;
  todayPages?: number;
  todaySessions?: ReadingSession[];
  onUpdateTypographyPreferences?: (fontSize: number, fontFamily: string) => void;
  onUpdateSoundscapePreferences?: (soundscape: AmbientSoundscapeId, volume: number) => void;
  onBackToLibrary: () => void;
  onUpdateProgress: (progress: ReadingProgress) => void;
  onAddBookmark: (location: number, sticker: string, label: string) => void;
  onDeleteBookmark: (id: string) => void;
  onAddNote?: (pageNumber: number, content: string, chapterTitle?: string) => void;
  onDeleteNote?: (id: string) => void;
  onUpdateNote?: (note: BookNote) => void;
  onRemoveBook?: (book: Book) => void;
  onRecordSession?: (
    durationSeconds: number,
    pagesRead: number,
    meta?: { sessionId: string; startTime: string; isFinal?: boolean }
  ) => void;
  onShowToast?: (
    type: ToastItem['type'],
    title: string,
    message?: string,
    duration?: number,
    dedupeKey?: string
  ) => void;
  onFileAttached?: (bookId: string, buffer: ArrayBuffer | Blob) => void;
}

export interface FlipbookRoomController {
  flipNext: (corner?: 'top' | 'bottom') => void;
  flipPrev: (corner?: 'top' | 'bottom') => void;
  triggerTapRipple?: (clientX: number, clientY: number, direction: 'prev' | 'next') => void;
  getZoom?: () => number;
}

interface SessionTimerBadgeProps {
  onSessionSecondsChange: (secs: number) => void;
  onPause?: (secs: number) => void;
}

const SessionTimerBadge: React.FC<SessionTimerBadgeProps> = React.memo(({ onSessionSecondsChange, onPause }) => {
  const [seconds, setSeconds] = useState(0);
  const [isRunning, setIsRunning] = useState(true);
  const secondsRef = useRef(0);

  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    if (isRunning) {
      interval = setInterval(() => {
        secondsRef.current += 1;
        const currentVal = secondsRef.current;
        setSeconds(currentVal);
        onSessionSecondsChange(currentVal);
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isRunning, onSessionSecondsChange]);

  const formatSessionTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const s = sec % 60;
    if (mins === 0) return `${s}s`;
    return `${mins}m ${s.toString().padStart(2, '0')}s`;
  };

  return (
    <div
      style={{ transform: 'translateZ(0)', contain: 'layout style' }}
      className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-xl sm:rounded-2xl surface-inset text-[#2c241d] dark:text-[#f4efe8] text-[11px] sm:text-xs font-bold shadow-xs select-none shrink-0"
      title="Session Reading Timer"
    >
      <span className="relative flex h-1.5 sm:h-2 w-1.5 sm:w-2 items-center justify-center shrink-0">
        <span
          className={`inline-flex rounded-full h-1.5 sm:h-2 w-1.5 sm:w-2 transition-colors duration-300 ${
            isRunning
              ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.9)] ring-2 ring-emerald-400/30'
              : 'bg-stone-500 ring-2 ring-stone-400/20'
          }`}
        />
      </span>
      <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#b45309] dark:text-amber-400 shrink-0 hidden xs:inline" />
      <span className="tabular-nums font-mono text-[11px] font-bold text-center shrink-0">
        {formatSessionTime(seconds)}
      </span>
      <button
        onClick={() => {
          const nextRunning = !isRunning;
          setIsRunning(nextRunning);
          if (!nextRunning) {
            onPause?.(secondsRef.current);
          }
        }}
        aria-label={isRunning ? 'Pause timer' : 'Resume timer'}
        className="relative ml-0.5 p-1 -my-1 hover:text-[#b45309] dark:hover:text-amber-400 transition-colors shrink-0 after:content-[''] after:absolute after:-inset-2"
        title={isRunning ? 'Pause Timer' : 'Resume Timer'}
      >
        {isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
      </button>
    </div>
  );
});

export const ReadingRoom: React.FC<ReadingRoomProps> = ({
  book,
  themeId = 'british-library',
  progress,
  bookmarks,
  notes = [],
  fileBuffer,
  defaultFontSize = 18,
  defaultFontFamily = 'Newsreader',
  defaultSoundscape = 'off',
  defaultSoundscapeVolume = 0.45,
  dailyGoal,
  todayMinutes = 0,
  todayPages = 0,
  todaySessions,
  onUpdateTypographyPreferences,
  onUpdateSoundscapePreferences,
  onBackToLibrary,
  onUpdateProgress,
  onAddBookmark,
  onDeleteBookmark,
  onAddNote,
  onDeleteNote,
  onUpdateNote,
  onRemoveBook,
  onRecordSession,
  onShowToast,
  onFileAttached,
}) => {
  const [showBookmarksDrawer, setShowBookmarksDrawer] = useState(false);
  const [showNotesDrawer, setShowNotesDrawer] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fontSize, setFontSize] = useState(defaultFontSize || 18);
  const [fontFamily, setFontFamily] = useState(defaultFontFamily || 'Newsreader');

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        setShowSoundscapeMenu(false);
        setShowNotesDrawer(false);
        setShowBookmarksDrawer(false);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  useEffect(() => {
    if (defaultFontSize) setFontSize(defaultFontSize);
  }, [defaultFontSize]);

  useEffect(() => {
    if (defaultFontFamily) setFontFamily(defaultFontFamily);
  }, [defaultFontFamily]);

  // Ambient Soundscape state
  const [soundscapeId, setSoundscapeId] = useState<AmbientSoundscapeId>(defaultSoundscape);
  const [soundscapeVolume, setSoundscapeVolume] = useState<number>(defaultSoundscapeVolume);
  const [isSoundPlaying, setIsSoundPlaying] = useState(false);
  const [showSoundscapeMenu, setShowSoundscapeMenu] = useState(false);
  const soundscapeMenuRef = useRef<HTMLDivElement>(null);

  // Reading Room Touch Interception (Mobile & Tablet Flipbook Swipe-to-Turn + Side Vertical Scroll Rails for All Modes)
  const mainWorkspaceRef = useRef<HTMLElement>(null);
  const flipbookControllerRef = useRef<FlipbookRoomController | null>(null);
  const registerFlipbookController = useCallback((controller: FlipbookRoomController | null) => {
    flipbookControllerRef.current = controller;
  }, []);

  useEffect(() => {
    const workspaceEl = mainWorkspaceRef.current;
    if (!workspaceEl) return;

    let activeTouch: {
      mode: 'scroll-rail' | 'flipbook';
      startX: number;
      startY: number;
      lastY: number;
      startTime: number;
      lockedAxis: 'h' | 'v' | null;
      multiTouch: boolean;
      zoomAtStart: number;
      rect: DOMRect;
    } | null = null;

    const scrollDocumentVertically = (deltaY: number) => {
      if (Math.abs(deltaY) < 0.5) return;
      const scroller = (document.scrollingElement || document.documentElement) as HTMLElement | null;
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 2) {
        scroller.scrollTop += deltaY;
      } else {
        window.scrollBy({ top: deltaY, behavior: 'auto' });
      }
      // Also scroll any parent overflow-y container if ReadingRoom is embedded inside one
      let parent = workspaceEl.parentElement;
      while (parent) {
        if (parent.scrollHeight > parent.clientHeight + 2) {
          const prev = parent.scrollTop;
          parent.scrollTop += deltaY;
          if (parent.scrollTop !== prev) break;
        }
        parent = parent.parentElement;
      }
    };

    const onTouchStartCapture = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        if (activeTouch) activeTouch.multiTouch = true;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, textarea, select, a, [role="button"], label, .no-page-turn')) {
        return;
      }

      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const isMobileOrTablet = vw < 1024;
      const wsRect = workspaceEl.getBoundingClientRect();
      const railWidth = vw < 640 ? 28 : 34;

      // 1. Left & Right Vertical Scroll Rails (Mobile & Tablet across ALL 4 modes: Flipbook, Scroll, Visual, Text)
      if (
        isMobileOrTablet &&
        (touch.clientX <= Math.max(railWidth, wsRect.left + railWidth) ||
          touch.clientX >= Math.min(vw - railWidth, wsRect.right - railWidth))
      ) {
        activeTouch = {
          mode: 'scroll-rail',
          startX: touch.clientX,
          startY: touch.clientY,
          lastY: touch.clientY,
          startTime: Date.now(),
          lockedAxis: 'v',
          multiTouch: false,
          zoomAtStart: 1.0,
          rect: wsRect,
        };
        return;
      }

      // 2. Flipbook Mode Wrapper Touch Interception (Horizontal swipe-to-turn & light taps)
      const flipWrapper = target?.closest('[data-flipbook-wrapper="true"]') as HTMLElement | null;
      if (flipWrapper) {
        const controller = flipbookControllerRef.current;
        const currentZoom = controller?.getZoom?.() ?? 1.0;
        const wrapperRect = flipWrapper.getBoundingClientRect();
        activeTouch = {
          mode: 'flipbook',
          startX: touch.clientX,
          startY: touch.clientY,
          lastY: touch.clientY,
          startTime: Date.now(),
          lockedAxis: null,
          multiTouch: false,
          zoomAtStart: currentZoom,
          rect: wrapperRect,
        };
        if (currentZoom <= 1.0) {
          e.stopPropagation();
        }
      }
    };

    const onTouchMoveCapture = (e: TouchEvent) => {
      if (!activeTouch) return;
      if (e.touches.length > 1) {
        activeTouch.multiTouch = true;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;

      if (activeTouch.mode === 'scroll-rail') {
        const stepY = activeTouch.lastY - touch.clientY;
        activeTouch.lastY = touch.clientY;
        if (Math.abs(stepY) > 0.5) {
          scrollDocumentVertically(stepY);
          if (e.cancelable) e.preventDefault();
        }
        e.stopPropagation();
        return;
      }

      // Flipbook mode touch move
      const dx = touch.clientX - activeTouch.startX;
      const dy = touch.clientY - activeTouch.startY;
      if (!activeTouch.lockedAxis && (Math.abs(dx) > 7 || Math.abs(dy) > 7)) {
        activeTouch.lockedAxis = Math.abs(dx) >= Math.abs(dy) * 0.95 ? 'h' : 'v';
      }

      if (activeTouch.zoomAtStart <= 1.0) {
        if (activeTouch.lockedAxis === 'h' && e.cancelable) {
          e.preventDefault();
        } else if (activeTouch.lockedAxis === 'v') {
          // Allow vertical drag on mobile/tablet to smoothly scroll the Reading Room view
          const stepY = activeTouch.lastY - touch.clientY;
          activeTouch.lastY = touch.clientY;
          if (Math.abs(stepY) > 0.5) {
            scrollDocumentVertically(stepY);
          }
        }
        e.stopPropagation();
      }
    };

    const onTouchEndCapture = (e: TouchEvent) => {
      if (!activeTouch) return;
      const state = activeTouch;
      activeTouch = null;

      if (state.mode === 'scroll-rail') {
        // Vertical scroll rails strictly scroll — never turn pages on release
        return;
      }

      if (state.zoomAtStart <= 1.0) {
        e.stopPropagation();
      }

      if (state.multiTouch || e.changedTouches.length === 0) return;
      const touch = e.changedTouches[0];
      if (!touch) return;

      const controller = flipbookControllerRef.current;
      if (!controller) return;

      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const dt = Date.now() - state.startTime;

      const rect = state.rect;
      const corner: 'top' | 'bottom' = (state.startY - rect.top) < rect.height / 2 ? 'top' : 'bottom';

      // High-precision horizontal swipe-to-turn (when zoom <= 1.0)
      if (state.zoomAtStart <= 1.0 && absDx >= 20 && absDx > absDy * 1.1 && dt < 1000) {
        if (e.cancelable) e.preventDefault();
        if (dx < 0) {
          controller.flipNext(corner);
          controller.triggerTapRipple?.(touch.clientX, touch.clientY, 'next');
        } else {
          controller.flipPrev(corner);
          controller.triggerTapRipple?.(touch.clientX, touch.clientY, 'prev');
        }
        return;
      }

      // Light tap response (works even when mobile toolbars are visible & when zoomed)
      if (absDx < 14 && absDy < 14 && dt < 450) {
        if (e.cancelable) e.preventDefault();
        const relX = (touch.clientX - rect.left) / Math.max(1, rect.width);
        if (relX < 0.38) {
          controller.flipPrev(corner);
          controller.triggerTapRipple?.(touch.clientX, touch.clientY, 'prev');
        } else {
          controller.flipNext(corner);
          controller.triggerTapRipple?.(touch.clientX, touch.clientY, 'next');
        }
      }
    };

    const onTouchCancelCapture = () => {
      activeTouch = null;
    };

    workspaceEl.addEventListener('touchstart', onTouchStartCapture, { capture: true, passive: false });
    workspaceEl.addEventListener('touchmove', onTouchMoveCapture, { capture: true, passive: false });
    workspaceEl.addEventListener('touchend', onTouchEndCapture, { capture: true, passive: false });
    workspaceEl.addEventListener('touchcancel', onTouchCancelCapture, { capture: true, passive: true });

    return () => {
      workspaceEl.removeEventListener('touchstart', onTouchStartCapture, true);
      workspaceEl.removeEventListener('touchmove', onTouchMoveCapture, true);
      workspaceEl.removeEventListener('touchend', onTouchEndCapture, true);
      workspaceEl.removeEventListener('touchcancel', onTouchCancelCapture, true);
    };
  }, []);

  // Page and chapter tracking
  const [currentPage, setCurrentPage] = useState<number>(progress?.currentPage || 1);
  const currentChapterRef = useRef<string | undefined>(progress?.chapterName);

  // Quick note composer state
  const [noteContent, setNoteContent] = useState('');
  const [targetNotePage, setTargetNotePage] = useState<number>(progress?.currentPage || 1);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [notesFilter, setNotesFilter] = useState<'all' | 'current'>('all');
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);
  const [isSavedFeedback, setIsSavedFeedback] = useState(false);

  // Session-based reading tracker refs (persisted incrementally to IndexedDB without depending on unload events)
  const startPageRef = useRef(progress?.currentPage || 1);
  const maxPageRef = useRef(progress?.currentPage || 1);
  const sessionSecondsRef = useRef(0);
  const activeSessionRef = useRef<{
    bookId: string;
    sessionId: string;
    startTime: string;
    lastSavedSec: number;
    lastSavedPages: number;
  }>({
    bookId: book.id,
    sessionId: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    startTime: new Date().toISOString(),
    lastSavedSec: 0,
    lastSavedPages: 0,
  });

  useEffect(() => {
    if (activeSessionRef.current.bookId !== book.id) {
      startPageRef.current = progress?.currentPage || 1;
      maxPageRef.current = progress?.currentPage || 1;
      sessionSecondsRef.current = 0;
      activeSessionRef.current = {
        bookId: book.id,
        sessionId: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        startTime: new Date().toISOString(),
        lastSavedSec: 0,
        lastSavedPages: 0,
      };
    }
  }, [book.id, progress?.currentPage]);

  const persistActiveSessionSnapshot = useCallback(
    (force = false) => {
      if (!onRecordSession) return;
      const elapsed = sessionSecondsRef.current;
      if (elapsed < 5) return;

      const pagesFlipped = Math.max(0, maxPageRef.current - startPageRef.current);
      const tracker = activeSessionRef.current;
      if (!force && elapsed - tracker.lastSavedSec < 5 && pagesFlipped <= tracker.lastSavedPages) {
        return;
      }

      tracker.lastSavedSec = elapsed;
      tracker.lastSavedPages = pagesFlipped;

      try {
        onRecordSession(elapsed, pagesFlipped, {
          sessionId: tracker.sessionId,
          startTime: tracker.startTime,
          isFinal: force,
        });
      } catch (err) {
        console.warn('Could not persist reading session snapshot:', err);
      }
    },
    [onRecordSession]
  );

  // Live Goal Achievement celebration inside Reading Room
  const [showLiveGoalBanner, setShowLiveGoalBanner] = useState(false);
  const celebratedGoalKeyRef = useRef<string | null>(null);
  const liveBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Compute exact today progress strictly excluding the active ReadingRoom session so time/pages are never double-counted
  const getPriorTodayProgress = useCallback(() => {
    const activeId = activeSessionRef.current.sessionId;
    if (Array.isArray(todaySessions)) {
      let priorSeconds = 0;
      let priorPages = 0;
      for (const s of todaySessions) {
        if (s.id === activeId) continue;
        priorSeconds += Math.max(0, Number(s.durationSeconds) || 0);
        priorPages += Math.max(0, Number(s.pagesRead) || 0);
      }
      return { priorSeconds, priorPages };
    }
    return {
      priorSeconds: Math.max(0, todayMinutes * 60 - activeSessionRef.current.lastSavedSec),
      priorPages: Math.max(0, todayPages - activeSessionRef.current.lastSavedPages),
    };
  }, [todaySessions, todayMinutes, todayPages]);

  // First inspect "Daily Reading Goal & Habit Target" settings and confirm exact minutes/pages completion
  const evaluateConfiguredDailyGoal = useCallback(
    (liveSessionSeconds: number, liveSessionPages: number) => {
      if (!dailyGoal || !dailyGoal.enabled) {
        return { enabled: false as const, met: false, signature: null as string | null };
      }

      const goalType: 'minutes' | 'pages' = dailyGoal.type === 'pages' ? 'pages' : 'minutes';
      const goalTarget = Math.floor(Number(dailyGoal.target) || 0);
      if (!Number.isFinite(goalTarget) || goalTarget < 1) {
        return { enabled: false as const, met: false, signature: null as string | null };
      }

      const todayKey = toLocalDateKey(new Date());
      const signature = `${todayKey}:${goalType}:${goalTarget}`;
      const { priorSeconds, priorPages } = getPriorTodayProgress();

      const priorMet =
        goalType === 'minutes' ? priorSeconds >= goalTarget * 60 : priorPages >= goalTarget;
      const totalMet =
        goalType === 'minutes'
          ? priorSeconds + Math.max(0, liveSessionSeconds) >= goalTarget * 60
          : priorPages + Math.max(0, liveSessionPages) >= goalTarget;

      return {
        enabled: true as const,
        goalType,
        goalTarget,
        signature,
        priorMet,
        met: totalMet,
      };
    },
    [dailyGoal, getPriorTodayProgress]
  );

  // Sync baseline whenever Daily Reading Goal & Habit Target settings change or ReadingRoom opens
  useEffect(() => {
    const check = evaluateConfiguredDailyGoal(0, 0);
    if (!check.enabled || !check.signature) {
      celebratedGoalKeyRef.current = null;
      return;
    }

    const sessionGoalStorageKey = `reverie_goal_live_notified_${check.signature}`;
    const alreadyNotifiedThisSession = safeStorageGet('session', sessionGoalStorageKey) === '1';

    if (check.priorMet || alreadyNotifiedThisSession) {
      celebratedGoalKeyRef.current = check.signature;
    } else if (celebratedGoalKeyRef.current !== check.signature) {
      celebratedGoalKeyRef.current = null;
    }
  }, [dailyGoal?.enabled, dailyGoal?.type, dailyGoal?.target, book.id, evaluateConfiguredDailyGoal]);

  const checkAndTriggerLiveGoalNotification = useCallback(
    (liveSessionSeconds: number, liveSessionPages: number) => {
      const check = evaluateConfiguredDailyGoal(liveSessionSeconds, liveSessionPages);
      if (!check.enabled || !check.signature || !check.met) {
        return;
      }

      if (celebratedGoalKeyRef.current === check.signature) {
        return;
      }

      const sessionGoalStorageKey = `reverie_goal_live_notified_${check.signature}`;
      if (safeStorageGet('session', sessionGoalStorageKey) === '1') {
        celebratedGoalKeyRef.current = check.signature;
        return;
      }

      celebratedGoalKeyRef.current = check.signature;
      safeStorageSet('session', sessionGoalStorageKey, '1');
      persistActiveSessionSnapshot(true);
      playGoalAchievedSound();
      setShowLiveGoalBanner(true);
      if (liveBannerTimerRef.current) clearTimeout(liveBannerTimerRef.current);
      liveBannerTimerRef.current = setTimeout(() => {
        setShowLiveGoalBanner(false);
      }, 5000);
    },
    [evaluateConfiguredDailyGoal, persistActiveSessionSnapshot]
  );

  useEffect(() => {
    return () => {
      if (liveBannerTimerRef.current) clearTimeout(liveBannerTimerRef.current);
    };
  }, []);

  const handleSessionSecondsChange = useCallback(
    (secs: number) => {
      sessionSecondsRef.current = secs;
      if (secs >= 5 && secs - activeSessionRef.current.lastSavedSec >= 5) {
        persistActiveSessionSnapshot(false);
      }
      if (dailyGoal?.enabled && dailyGoal.type === 'minutes') {
        const livePages = Math.max(0, maxPageRef.current - startPageRef.current);
        checkAndTriggerLiveGoalNotification(secs, livePages);
      }
    },
    [dailyGoal, persistActiveSessionSnapshot, checkAndTriggerLiveGoalNotification]
  );

  // Initialize and clean up HTML5 Audio Ambient Soundscapes in Reading Room
  useEffect(() => {
    let active = true;
    const unsubscribe = ambientSoundscape.subscribe(() => {
      if (active) {
        setIsSoundPlaying(ambientSoundscape.getState().isPlaying);
      }
    });

    if (defaultSoundscape && defaultSoundscape !== 'off') {
      ambientSoundscape
        .play(defaultSoundscape, defaultSoundscapeVolume)
        .then((playing) => {
          if (active) setIsSoundPlaying(playing);
        })
        .catch(() => {
          if (active) setIsSoundPlaying(false);
        });
    } else {
      ambientSoundscape.stop();
    }

    return () => {
      active = false;
      unsubscribe();
      ambientSoundscape.stop();
    };
  }, [defaultSoundscape, defaultSoundscapeVolume]);

  // Close soundscape popover on outside click or Escape
  useEffect(() => {
    if (!showSoundscapeMenu) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (soundscapeMenuRef.current && !soundscapeMenuRef.current.contains(e.target as Node)) {
        setShowSoundscapeMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSoundscapeMenu(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showSoundscapeMenu]);

  const handleSelectRoomSoundscape = async (nextId: AmbientSoundscapeId) => {
    setSoundscapeId(nextId);
    onUpdateSoundscapePreferences?.(nextId, soundscapeVolume);
    try {
      if (nextId === 'off') {
        ambientSoundscape.stop();
        setIsSoundPlaying(false);
      } else {
        const ok = await ambientSoundscape.play(nextId, soundscapeVolume);
        setIsSoundPlaying(ok);
      }
    } catch {
      setIsSoundPlaying(false);
    }
  };

  const handleTogglePlayPauseSoundscape = async () => {
    if (isSoundPlaying) {
      ambientSoundscape.pause();
      setIsSoundPlaying(false);
      return;
    }
    const targetId = soundscapeId === 'off' ? 'rain' : soundscapeId;
    if (soundscapeId === 'off') {
      setSoundscapeId(targetId);
      onUpdateSoundscapePreferences?.(targetId, soundscapeVolume);
    }
    try {
      const ok = await ambientSoundscape.play(targetId, soundscapeVolume);
      setIsSoundPlaying(ok);
    } catch {
      setIsSoundPlaying(false);
    }
  };

  const handleSoundscapeVolumeChange = (nextVol: number) => {
    setSoundscapeVolume(nextVol);
    ambientSoundscape.setVolume(nextVol);
    onUpdateSoundscapePreferences?.(soundscapeId, nextVol);
  };

  // Flush final session state on explicit exit (incremental saves already committed every 5s)
  const handleExit = useCallback(() => {
    ambientSoundscape.stop();
    persistActiveSessionSnapshot(true);
    onBackToLibrary();
  }, [persistActiveSessionSnapshot, onBackToLibrary]);

  const handleProgressUpdate = useCallback(
    (newProg: ReadingProgress) => {
      if (newProg.currentPage > maxPageRef.current) {
        maxPageRef.current = newProg.currentPage;
      }
      const sessionPages = Math.max(0, maxPageRef.current - startPageRef.current);
      if (dailyGoal?.enabled && dailyGoal.type === 'pages') {
        checkAndTriggerLiveGoalNotification(sessionSecondsRef.current, sessionPages);
      }
      setCurrentPage(newProg.currentPage);
      // Auto-sync composer target page if user is actively reading
      setTargetNotePage(newProg.currentPage);
      if (newProg.chapterName) {
        currentChapterRef.current = newProg.chapterName;
      }
      onUpdateProgress(newProg);
      if (sessionSecondsRef.current >= 5) {
        if (sessionPages > activeSessionRef.current.lastSavedPages) {
          persistActiveSessionSnapshot(false);
        }
      }
    },
    [onUpdateProgress, dailyGoal, checkAndTriggerLiveGoalNotification, persistActiveSessionSnapshot]
  );

  const handleSaveNote = () => {
    if (!noteContent.trim() || !onAddNote) return;
    onAddNote(targetNotePage, noteContent.trim(), currentChapterRef.current);
    setNoteContent('');
    setIsSavedFeedback(true);
    setTimeout(() => setIsSavedFeedback(false), 2000);
  };

  const handleNoteKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSaveNote();
    }
  };

  const handleCopyNoteSnippet = async (id: string, text: string) => {
    const copied = await safeCopyToClipboard(text);
    if (copied) {
      setCopiedNoteId(id);
      setTimeout(() => setCopiedNoteId(null), 2000);
    }
  };

  const handleStartEditNote = (note: BookNote) => {
    setEditingNoteId(note.id);
    setEditingContent(note.content);
  };

  const handleSaveEditNote = (note: BookNote) => {
    if (!editingContent.trim() || !onUpdateNote) return;
    onUpdateNote({
      ...note,
      content: editingContent.trim(),
      updatedAt: new Date().toISOString(),
    });
    setEditingNoteId(null);
  };

  const activeTheme: LibraryTheme = LIBRARY_THEMES[themeId] || LIBRARY_THEMES['british-library'];

  const filteredNotes = notesFilter === 'current'
    ? notes.filter((n) => n.pageNumber === currentPage)
    : notes;

  const notesOnCurrentPageCount = notes.filter((n) => n.pageNumber === currentPage).length;

  return (
    <div className={`relative min-h-dvh ${activeTheme.roomBgClass} transition-colors duration-500 flex flex-col font-sans-ui`}>

      {/* Celebratory Framer Motion Goal Reached Toast Overlay (Non-blocking) */}
      <AnimatePresence>
        {showLiveGoalBanner && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
            className="fixed top-24 md:top-16 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-4 w-full max-w-sm"
          >
            <div className="bg-[#fcfaf5] dark:bg-[#121216] border border-emerald-500/45 rounded-2xl shadow-[0_18px_45px_-10px_rgba(16,185,129,0.35)] px-4 py-3 flex items-center gap-3 relative overflow-hidden">
              <motion.div
                initial={{ x: '-120%' }}
                animate={{ x: '160%' }}
                transition={{ duration: 1.2, ease: 'easeInOut' }}
                className="absolute inset-y-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-emerald-400/20 to-transparent"
              />
              <motion.div
                initial={{ rotate: -22, scale: 0.55 }}
                animate={{ rotate: [-22, 10, -5, 0], scale: [0.55, 1.18, 1] }}
                transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
                className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30"
              >
                <Award className="w-5 h-5" />
              </motion.div>
              <div className="min-w-0 relative z-10">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Daily Reading Goal Reached!</span>
                </div>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium mt-0.5 tabular-nums">
                  {formatGoalTargetValue(
                    dailyGoal?.type === 'pages' ? 'pages' : 'minutes',
                    dailyGoal?.target || 30
                  )}{' '}
                  completed today
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Apple Glass Reading Room Header Bar - Responsive Non-Overlapping Layout */}
      <header
        style={{
          transform: 'translateZ(0)',
          isolation: 'isolate',
          paddingTop: 'max(0.375rem, env(safe-area-inset-top, 0px))',
        }}
        className="sticky top-0 z-40 apple-glass-frosted border-b border-white/60 dark:border-white/10 px-2.5 sm:px-4 pb-1.5 sm:pb-2 flex flex-wrap md:flex-nowrap items-center justify-between text-[#2c241d] dark:text-[#f4efe8] shadow-sm select-none gap-x-2 gap-y-1.5"
      >
        {/* Back Button + Title (Always unobstructed on Row 1) */}
        <div className="order-1 flex items-center gap-2 min-w-0 flex-1">
          <button
            onClick={handleExit}
            aria-label="Back to library"
            className="min-h-9 sm:min-h-8 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] transition-all shrink-0 active:scale-95 shadow-xs hover:border-amber-500/30"
          >
            <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span className="hidden xs:inline">Library</span>
          </button>

          <div className="border-l border-black/10 dark:border-white/10 pl-2 sm:pl-2.5 min-w-0 flex-1">
            <h1 className="font-display font-bold text-xs sm:text-sm text-[#2c241d] dark:text-[#f4efe8] truncate leading-tight">
              {book.displayTitle}
            </h1>
            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate font-medium">
              {book.author || 'Unknown Author'}
            </p>
          </div>
        </div>

        {/* Live Session Timer & Error/Retry Save Status Badge (Far-right of Row 1 on mobile, inline on desktop) */}
        <div className="order-2 shrink-0 flex items-center gap-1.5">
          <SaveStatusBadge compact />
          <SessionTimerBadge
            onSessionSecondsChange={handleSessionSecondsChange}
            onPause={() => persistActiveSessionSnapshot(true)}
          />
        </div>

        {/* Reader Tools Strip (Hidden in Full Screen View; Delete button permanently removed) */}
        {!isFullscreen && (
        <div className="order-3 w-full md:w-auto flex items-center justify-between md:justify-end gap-1.5 pt-1.5 md:pt-0 border-t border-black/5 dark:border-white/10 md:border-t-0 relative md:static shrink-0">
          {/* Ambient Soundscapes Toggle & Popover */}
          <div className="md:relative shrink-0" ref={soundscapeMenuRef}>
            <button
              type="button"
              onClick={() => {
                setShowSoundscapeMenu((prev) => !prev);
                setShowNotesDrawer(false);
                setShowBookmarksDrawer(false);
              }}
              aria-expanded={showSoundscapeMenu}
              aria-haspopup="dialog"
              aria-label={`Ambient Soundscapes: ${
                soundscapeId === 'off'
                  ? 'Off'
                  : SOUNDSCAPE_PRESETS.find((p) => p.id === soundscapeId)?.name || soundscapeId
              }`}
              title="Ambient Soundscapes"
              className={`min-h-9 sm:min-h-8 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer relative ${
                isSoundPlaying
                  ? 'apple-glass-frosted border-amber-500/45 text-[#b45309] dark:text-amber-400 shadow-xs ring-1 ring-amber-500/25'
                  : showSoundscapeMenu
                  ? 'apple-glass-frosted border-amber-500/40 text-[#2c241d] dark:text-[#f4efe8]'
                  : 'glass-pill text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
              }`}
            >
              {isSoundPlaying ? (
                <Volume2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#b45309] dark:text-amber-400" />
              ) : (
                <Headphones className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              )}
              <span className="hidden lg:inline">
                {soundscapeId === 'off'
                  ? 'Sound'
                  : SOUNDSCAPE_PRESETS.find((p) => p.id === soundscapeId)?.shortLabel || 'Sound'}
              </span>
              {isSoundPlaying && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.9)] shrink-0" />
              )}
            </button>

            {showSoundscapeMenu && (
              <div
                role="dialog"
                aria-label="Ambient Soundscapes"
                className="absolute left-0 right-0 md:left-auto md:right-0 top-full mt-2 md:w-80 bg-[#fcfaf5] dark:bg-[#121216] border border-[#dfd4c4] dark:border-white/14 rounded-2xl shadow-[0_22px_50px_-12px_rgba(28,22,16,0.3)] dark:shadow-[0_24px_60px_-10px_rgba(0,0,0,0.92)] p-4 z-50 space-y-3 text-[#2c241d] dark:text-[#f4f4f5] animate-in fade-in zoom-in-95 duration-150"
              >
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#e5dccf] dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
                      <Headphones className="w-4 h-4" />
                    </div>
                    <span className="font-display font-bold text-xs sm:text-sm text-[#2c241d] dark:text-[#f4f4f5]">
                      Ambient Soundscapes
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleTogglePlayPauseSoundscape}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs ${
                      isSoundPlaying
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'glass-button-primary text-white'
                    }`}
                  >
                    {isSoundPlaying ? (
                      <>
                        <Pause className="w-3 h-3" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current" />
                        <span>{soundscapeId === 'off' ? 'Play Rain' : 'Play'}</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <button
                    type="button"
                    aria-pressed={soundscapeId === 'off'}
                    onClick={() => handleSelectRoomSoundscape('off')}
                    className={`w-full px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center justify-between transition-all cursor-pointer border ${
                      soundscapeId === 'off'
                        ? 'bg-[#fef3c7] dark:bg-amber-500/20 text-[#92400e] dark:text-amber-300 border-amber-500/50 shadow-xs'
                        : 'bg-[#f4eee4] dark:bg-[#191920] border-[#e5dccf] dark:border-white/8 text-[#4e4236] dark:text-[#b3a99b] hover:bg-[#ebe3d4] dark:hover:bg-[#21212a] hover:text-[#2c241d] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <VolumeX className="w-4 h-4 shrink-0" />
                      <span>Silent (Off)</span>
                    </span>
                    {soundscapeId === 'off' && <Check className="w-4 h-4 shrink-0" />}
                  </button>

                  {SOUNDSCAPE_PRESETS.map((preset) => {
                    const isSelected = soundscapeId === preset.id;
                    const PresetIcon =
                      preset.id === 'rain'
                        ? CloudRain
                        : preset.id === 'cafe'
                        ? Coffee
                        : preset.id === 'fireplace'
                        ? Flame
                        : BookOpen;

                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectRoomSoundscape(preset.id)}
                        className={`w-full px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer flex items-center justify-between gap-2.5 border ${
                          isSelected
                            ? 'bg-[#fef3c7] dark:bg-amber-500/20 text-[#92400e] dark:text-amber-300 border-amber-500/50 shadow-xs'
                            : 'bg-[#f4eee4] dark:bg-[#191920] border-[#e5dccf] dark:border-white/8 text-[#2c241d] dark:text-[#f4f4f5] hover:bg-[#ebe3d4] dark:hover:bg-[#21212a]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <PresetIcon
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              isSelected ? 'text-[#b45309] dark:text-amber-400' : 'text-[#6b5d4d] dark:text-[#9ca3af]'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-xs leading-tight">{preset.name}</div>
                            <div
                              className={`text-[11px] leading-snug mt-0.5 ${
                                isSelected ? 'text-[#78350f] dark:text-amber-200/80' : 'text-[#6b5d4d] dark:text-[#9ca3af]'
                              }`}
                            >
                              {preset.description}
                            </div>
                          </div>
                        </div>
                        {isSelected && (
                          <span className="shrink-0 flex items-center gap-1 text-[11px] font-bold">
                            {isSoundPlaying ? (
                              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)] motion-safe:animate-pulse" />
                            ) : (
                              <Check className="w-4 h-4" />
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Volume Slider */}
                <div className="pt-2.5 border-t border-[#e5dccf] dark:border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#4e4236] dark:text-[#b3a99b]">
                    <label htmlFor="reader-ambient-volume">Volume</label>
                    <span className="font-mono text-[#b45309] dark:text-amber-400 tabular-nums">
                      {Math.round(soundscapeVolume * 100)}%
                    </span>
                  </div>
                  <input
                    id="reader-ambient-volume"
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={soundscapeVolume}
                    onChange={(e) => handleSoundscapeVolumeChange(Number(e.target.value))}
                    className="w-full accent-[#d97706] cursor-pointer"
                    aria-label="Reading room ambient soundscape volume"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Quick Notes Drawer Trigger */}
          <button
            onClick={() => {
              setShowNotesDrawer(!showNotesDrawer);
              setShowBookmarksDrawer(false);
              setShowSoundscapeMenu(false);
            }}
            aria-label="Toggle Quick Notes"
            className={`min-h-9 sm:min-h-8 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] transition-all relative shadow-xs shrink-0 cursor-pointer active:scale-95 ${
              showNotesDrawer
                ? 'apple-glass-frosted border-amber-500/50 text-[#b45309] dark:text-amber-400 shadow-xs ring-1 ring-amber-500/30'
                : 'hover:border-amber-500/30'
            }`}
            title="Quick Notes for this book"
          >
            <NotebookPen className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#b45309] dark:text-amber-400" />
            <span className="hidden md:inline">Notes</span>
            {notes.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white font-bold text-[11px] leading-none tabular-nums">
                {notes.length}
              </span>
            )}
          </button>

          {/* Bookmarks Drawer Trigger */}
          <button
            onClick={() => {
              setShowBookmarksDrawer(!showBookmarksDrawer);
              setShowNotesDrawer(false);
              setShowSoundscapeMenu(false);
            }}
            aria-label="Toggle Bookmarks"
            className="min-h-9 sm:min-h-8 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] transition-all relative shadow-xs shrink-0 cursor-pointer active:scale-95"
            title="Bookmarks"
          >
            <BookmarkIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5 fill-current text-[#b45309] dark:text-amber-400" />
            <span className="hidden md:inline">Bookmarks</span>
            {bookmarks.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white font-bold text-[11px] leading-none tabular-nums">
                {bookmarks.length}
              </span>
            )}
          </button>
        </div>
        )}
      </header>

      {/* Main Reading Workspace Canvas - Expanded Book Breathing Room + Mobile/Tablet Side Scroll Rails */}
      <main
        ref={mainWorkspaceRef}
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 0px))' }}
        className="flex-1 px-2 sm:px-4 pt-1.5 sm:pt-2 flex flex-col items-center justify-start relative z-10 w-full overflow-x-hidden"
      >
        {/* Subtle Mobile/Tablet Vertical Scroll Rail Edge Indicators (Left & Right 28px touch zones across all 4 modes) */}
        <div
          aria-hidden="true"
          className="lg:hidden pointer-events-none fixed inset-y-24 left-0 w-7 z-20 flex items-center justify-start pl-0.5 opacity-35"
        >
          <div className="w-[2px] h-14 rounded-full bg-stone-400/45 dark:bg-stone-500/35" />
        </div>
        <div
          aria-hidden="true"
          className="lg:hidden pointer-events-none fixed inset-y-24 right-0 w-7 z-20 flex items-center justify-end pr-0.5 opacity-35"
        >
          <div className="w-[2px] h-14 rounded-full bg-stone-400/45 dark:bg-stone-500/35" />
        </div>

        <ErrorBoundary
          inline
          module="PDF/EPUB Reader"
          errorCode="REV-RDR-007"
          operation={`Render ${book.format.toUpperCase()} reader pane`}
          resetKey={book.id}
          title="Reader View Hit a Snag"
          explanation="This document view encountered an unexpected rendering error. Your bookmarks, notes, and reading progress remain safe."
          continueLabel="Return to Library"
          onContinue={onBackToLibrary}
        >
          {book.format === 'pdf' ? (
            <PDFReader
              book={book}
              fileBuffer={fileBuffer}
              initialProgress={progress}
              onUpdateProgress={handleProgressUpdate}
              onAddBookmark={onAddBookmark}
              onRegisterFlipbookController={registerFlipbookController}
              onShowToast={onShowToast}
              onFileAttached={onFileAttached}
              isFullscreen={isFullscreen}
              onToggleFullscreen={handleToggleFullscreen}
            />
          ) : (
            <EPUBReader
              book={book}
              fileBuffer={fileBuffer}
              initialProgress={progress}
              fontSize={fontSize}
              fontFamily={fontFamily}
              onUpdateProgress={handleProgressUpdate}
              onAddBookmark={onAddBookmark}
              onUpdateSettings={(sz, ff) => {
                setFontSize(sz);
                setFontFamily(ff);
                onUpdateTypographyPreferences?.(sz, ff);
              }}
              onRegisterFlipbookController={registerFlipbookController}
              onShowToast={onShowToast}
              onFileAttached={onFileAttached}
              isFullscreen={isFullscreen}
              onToggleFullscreen={handleToggleFullscreen}
            />
          )}
        </ErrorBoundary>
      </main>

      {/* Bookmarks Drawer Overlay */}
      <ModalShell
        isOpen={showBookmarksDrawer}
        onClose={() => setShowBookmarksDrawer(false)}
        variant="drawer"
        ariaLabelledBy="bookmarks-drawer-title"
        panelClassName="w-full max-w-md apple-glass-frosted border-l border-white/60 dark:border-white/10 text-[#2c241d] dark:text-[#f4efe8] flex flex-col h-full shadow-2xl"
      >
        <div className="p-4 border-b border-white/60 dark:border-white/10 flex items-center justify-between bg-white/30 dark:bg-black/30">
          <div className="flex items-center gap-2">
            <BookmarkIcon className="w-5 h-5 text-[#b45309] dark:text-amber-400 fill-amber-400/20" />
            <h2 id="bookmarks-drawer-title" className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8] tabular-nums">
              Bookmarks ({bookmarks.length})
            </h2>
          </div>
          <button
            onClick={() => setShowBookmarksDrawer(false)}
            aria-label="Close bookmarks drawer"
            className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-full glass-pill text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3 flex-1">
          {bookmarks.length === 0 ? (
            <div className="py-12 text-center text-[#6b5d4d] dark:text-[#b3a99b] text-xs space-y-2">
              <BookmarkIcon className="w-7 h-7 mx-auto text-[#b45309] dark:text-amber-400" />
              <p className="font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">No bookmarks saved yet</p>
              <p className="font-medium">Tap "Bookmark" inside the reader to save quotes and locations.</p>
            </div>
          ) : (
            bookmarks.map((bm) => {
              const preset = getBookmarkRibbonPreset(bm.sticker);
              return (
                <div
                  key={bm.id}
                  className="p-3.5 rounded-2xl surface-inset flex items-start gap-3 transition-all hover:border-amber-500/40"
                >
                  <BookmarkStickerIcon
                    stickerKey={bm.sticker}
                    alt={preset.label}
                    className="w-8 h-[88px] shrink-0"
                  />

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-[#b45309] dark:text-amber-400 tabular-nums">
                        {book.format === 'pdf' ? `Page ${bm.location}` : `Chapter ${bm.location}`}
                      </span>
                      <button
                        onClick={() => onDeleteBookmark(bm.id)}
                        aria-label="Delete bookmark"
                        className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b] hover:text-red-500 transition-colors shrink-0"
                        title="Delete Bookmark"
                      >
                        <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>

                    <p className="font-display font-bold text-xs text-[#2c241d] dark:text-[#f4efe8]">{bm.label}</p>

                    {bm.snippet && (
                      <p className="font-serif italic text-xs text-[#6b5d4d] dark:text-[#c4bbb0] border-l-2 border-amber-500/40 pl-2 py-0.5">
                        "{bm.snippet}"
                      </p>
                    )}

                    <div className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-sans font-medium">
                      Saved {new Date(bm.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </ModalShell>

      {/* Quick Notes Drawer Overlay */}
      <ModalShell
        isOpen={showNotesDrawer}
        onClose={() => setShowNotesDrawer(false)}
        variant="drawer"
        ariaLabelledBy="notes-drawer-title"
        panelClassName="w-full max-w-md apple-glass-frosted border-l border-white/60 dark:border-white/10 text-[#2c241d] dark:text-[#f4efe8] flex flex-col h-full shadow-2xl"
      >
        {/* Drawer Header */}
        <div className="p-4 border-b border-white/60 dark:border-white/10 flex items-center justify-between bg-white/30 dark:bg-black/30 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-[#92400e] dark:text-amber-400 flex items-center justify-center">
              <NotebookPen className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 id="notes-drawer-title" className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8] leading-tight">
                Quick Notes
              </h2>
              <p className="text-[11px] font-medium text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
                Reading Page {currentPage} • {notes.length} note{notes.length === 1 ? '' : 's'} saved
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowNotesDrawer(false)}
            aria-label="Close notes drawer"
            className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-full glass-pill text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-white cursor-pointer active:scale-95"
            title="Close Notes"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

            {/* Drawer Content */}
            <div className="p-4 overflow-y-auto space-y-4 flex-1">
              {/* Note Composer Card */}
              <div className="p-3.5 rounded-2xl apple-glass-frosted border border-amber-500/30 shadow-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-[#92400e] dark:text-amber-300 font-bold text-[11px] border border-amber-500/30 tabular-nums">
                      Page {targetNotePage}
                    </span>
                    {targetNotePage !== currentPage && (
                      <button
                        onClick={() => setTargetNotePage(currentPage)}
                        className="text-[11px] font-bold text-[#92400e] dark:text-amber-400 hover:underline"
                        title="Reset to current page"
                      >
                        (Current: {currentPage})
                      </button>
                    )}
                  </div>
                  {/* Page Adjustment Controls */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTargetNotePage((p) => Math.max(1, p - 1))}
                      aria-label="Previous note page"
                      className="w-10 h-10 sm:w-7 sm:h-7 rounded-lg glass-pill flex items-center justify-center text-sm sm:text-xs font-bold hover:bg-black/10 dark:hover:bg-white/10"
                      title="Previous Page"
                    >
                      -
                    </button>
                    <span className="text-xs sm:text-[11px] font-mono font-bold text-[#6b5d4d] dark:text-[#b3a99b] px-1 tabular-nums">
                      P.{targetNotePage}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTargetNotePage((p) => Math.min(book.pageCount || 9999, p + 1))}
                      aria-label="Next note page"
                      className="w-10 h-10 sm:w-7 sm:h-7 rounded-lg glass-pill flex items-center justify-center text-sm sm:text-xs font-bold hover:bg-black/10 dark:hover:bg-white/10"
                      title="Next Page"
                    >
                      +
                    </button>
                  </div>
                </div>

                <textarea
                  aria-label={`Quick note for page ${targetNotePage}`}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  onKeyDown={handleNoteKeyDown}
                  placeholder={`Type a note snippet or reflection for Page ${targetNotePage}...`}
                  rows={3}
                  className="w-full apple-glass-input text-base sm:text-sm rounded-xl p-3 outline-none resize-none font-sans placeholder:text-[#6b5d4d]/70 dark:placeholder:text-[#b3a99b]/70 leading-relaxed"
                />

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                    Press <kbd className="px-1 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-[11px]">Cmd+Enter</kbd> to save
                  </span>
                  <button
                    onClick={handleSaveNote}
                    disabled={!noteContent.trim()}
                    className="px-3.5 py-1.5 rounded-xl glass-button-primary text-white text-xs font-bold disabled:opacity-40 flex items-center gap-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                  >
                    {isSavedFeedback ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-300" />
                        <span>Saved</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Save Note</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Filter Tabs */}
              {notes.length > 0 && (
                <div className="flex gap-1.5 p-1 rounded-xl bg-black/5 dark:bg-white/5 text-[11px] font-bold">
                  <button
                    onClick={() => setNotesFilter('all')}
                    className={`flex-1 py-1.5 rounded-lg text-center transition-all tabular-nums ${
                      notesFilter === 'all'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    All Notes ({notes.length})
                  </button>
                  <button
                    onClick={() => setNotesFilter('current')}
                    className={`flex-1 py-1.5 rounded-lg text-center transition-all tabular-nums ${
                      notesFilter === 'current'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    Page {currentPage} ({notesOnCurrentPageCount})
                  </button>
                </div>
              )}

              {/* Notes List */}
              <div className="space-y-3">
                {filteredNotes.length === 0 ? (
                  <div className="py-10 text-center text-[#6b5d4d] dark:text-[#b3a99b] text-xs space-y-2">
                    <NotebookPen className="w-7 h-7 mx-auto text-[#b45309] dark:text-amber-400" />
                    <p className="font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                      {notesFilter === 'current' ? `No notes on Page ${currentPage}` : 'No notes saved yet'}
                    </p>
                    <p className="font-medium text-[11px] max-w-xs mx-auto">
                      {notesFilter === 'current'
                        ? `Type in the box above to jot down thoughts for Page ${currentPage}.`
                        : 'Capture quotes, ideas, and reflections while reading.'}
                    </p>
                  </div>
                ) : (
                  filteredNotes.map((note) => (
                    <div
                      key={note.id}
                      className={`p-3.5 rounded-2xl apple-glass-frosted border transition-all space-y-2 ${
                        note.pageNumber === currentPage
                          ? 'border-amber-500/50 ring-1 ring-amber-500/20 shadow-xs'
                          : 'border-white/60 dark:border-white/10 hover:border-amber-500/30'
                      }`}
                    >
                      {/* Note Header */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-[#92400e] dark:text-amber-300 font-bold text-[11px] border border-amber-500/30">
                            Page {note.pageNumber}
                          </span>
                          {note.pageNumber === currentPage && (
                            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 motion-safe:animate-pulse" />
                              Current
                            </span>
                          )}
                          {note.chapterTitle && (
                            <span className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate max-w-[130px]">
                              {note.chapterTitle}
                            </span>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyNoteSnippet(note.id, note.content)}
                            aria-label="Copy note snippet"
                            className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#b45309] dark:hover:text-amber-400 transition-colors cursor-pointer"
                            title="Copy snippet"
                          >
                            {copiedNoteId === note.id ? (
                              <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-emerald-700 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            )}
                          </button>
                          {onUpdateNote && (
                            <button
                              type="button"
                              onClick={() => handleStartEditNote(note)}
                              aria-label="Edit note"
                              className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#b45309] dark:hover:text-amber-400 transition-colors cursor-pointer"
                              title="Edit note"
                            >
                              <Edit3 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            </button>
                          )}
                          {onDeleteNote && (
                            <button
                              type="button"
                              onClick={() => onDeleteNote(note.id)}
                              aria-label="Delete note"
                              className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center rounded-lg text-[#6b5d4d] dark:text-[#b3a99b] hover:text-red-500 transition-colors cursor-pointer"
                              title="Delete note"
                            >
                              <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Note Content / Inline Edit */}
                      {editingNoteId === note.id ? (
                        <div className="space-y-2 pt-1">
                          <textarea
                            aria-label="Edit quick note content"
                            value={editingContent}
                            onChange={(e) => setEditingContent(e.target.value)}
                            rows={3}
                            className="w-full apple-glass-input text-base sm:text-sm rounded-xl p-2.5 outline-none font-sans resize-none"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => setEditingNoteId(null)}
                              className="px-2.5 py-1 rounded-lg glass-pill text-[11px] font-bold text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => handleSaveEditNote(note)}
                              className="px-3 py-1 rounded-lg glass-button-primary text-white text-[11px] font-bold"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="font-serif text-xs sm:text-sm text-[#2c241d] dark:text-[#f4efe8] whitespace-pre-wrap leading-relaxed">
                          {note.content}
                        </p>
                      )}

                      <div className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium pt-1 border-t border-black/5 dark:border-white/5 flex items-center justify-between">
                        <span>
                          {new Date(note.createdAt).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </span>
                        {note.updatedAt && <span className="italic text-[11px]">Edited</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
      </ModalShell>
    </div>
  );
};
