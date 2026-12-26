import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  getAllBooks,
  getAllLibraries,
  getAllBookmarks,
  getProgress,
  getUserSettings,
  saveBook,
  deleteBook,
  saveLibrary,
  deleteLibrary,
  saveProgress,
  saveBookmark,
  deleteBookmark,
  saveUserSettings,
  storeBookFile,
  importBookAtomically,
  getBookFile,
  resetDatabaseToDefaults,
  generateCoverSvg,
  getAllReadingSessions,
  recordReadingSession,
  deleteReadingSession,
  getAllBookNotes,
  saveBookNote,
  deleteBookNote,
  inspectLocalDatabasePresence,
  clearSampleDataFromDatabase,
  isSampleBookId,
} from './db/storage';
import { storageManager } from './services/storageManager';
import { SaveStatusBadge } from './components/SaveStatusBadge';
import { Book, Library, ReadingProgress, Bookmark, UserSettings, ReadingSession, UserProfile, BookNote, StreakFreezeState } from './types';
import { Navigation } from './components/Navigation';
import { HomeView } from './views/HomeView';
import { LibraryView } from './views/LibraryView';
import { SearchView } from './views/SearchView';
import { SettingsView } from './views/SettingsView';
import { StatisticsView } from './views/StatisticsView';
import { ProfileView } from './views/ProfileView';
import { ReadingRoom } from './components/Reader/ReadingRoom';
import { BookDetailModal } from './components/BookDetailModal';
import { DeleteBookModal } from './components/DeleteBookModal';
import { DeleteLibraryModal } from './components/DeleteLibraryModal';
import { CreateLibraryModal } from './components/CreateLibraryModal';
import { DirectoryPickerModal } from './components/DirectoryPickerModal';
import { ToastContainer, ToastItem } from './components/Toast';
import { OfflineIndicator } from './components/OfflineIndicator';
import { RecoverySetupModal } from './components/RecoverySetupModal';
import { RestoreBackupModal } from './components/RestoreBackupModal';
import { ProfileSetupModal } from './components/ProfileSetupModal';
import {
  OnboardingTutorialModal,
  ONBOARDING_TUTORIAL_STORAGE_KEY,
} from './components/OnboardingTutorialModal';
import { BackupSavedModal } from './components/BackupSavedModal';
import { ReverieLogo } from './components/ReverieLogo';
import { DuplicateBookModal } from './components/DuplicateBookModal';
import { AppBackButton } from './components/AppBackButton';
import {
  StreakCelebrationOverlay,
  type StreakCelebrationEvent,
} from './components/StreakCelebrationOverlay';
import { checkBrowserPersistence, requestBrowserPersistence } from './services/browserPersistence';
import { autoBackupService } from './services/autoBackupService';
import { startNightlyBackupScheduler } from './services/nightlyBackupService';
import { recoverInterruptedAndroidBackups } from './services/backupService';
import { evaluatePlatformStorageProtection } from './services/platformStorageProtection';
import { AndroidFolderRestoreLookup, evaluateStartupRecovery } from './services/restoreService';
import { triggerRadialThemeTransition, type ThemeToggleOrigin } from './utils/themeTransition';
import { triggerHapticFeedback } from './utils/haptics';
import { PaperCubeLoader } from './components/Loaders';
import { formatMemberSince } from './services/localProfile';
import {
  DEFAULT_LOCAL_NOTIFICATION_SETTINGS,
  deliverBrowserNotification,
  evaluateDueLocalNotifications,
  getBrowserNotificationPermission,
  getMsUntilNextOccurrence,
  hasNotificationFiredToday,
  normalizeTimeHHMM,
} from './services/localNotificationService';
import {
  playNotificationSound,
  preloadNotificationSound,
} from './utils/notificationSound';
import {
  parsePDF,
  parseEPUB,
  isValidPdfBytes,
  isValidZipBytes,
  cleanBookMetadataFromFilename,
  scanPdfBinaryStructure,
  extractSafePdfCoverThumbnail,
  extractAggressiveBookCover,
  isValidBookTitle,
  isValidAuthorName,
} from './utils/bookParser';
import { findDuplicateBook } from './utils/duplicateChecker';
import {
  STREAK_MIN_SECONDS,
  DEFAULT_STREAK_FREEZE_STATE,
  loadDailyAppUsage,
  loadStreakFreezeState,
  mergeDailyAppUsageMaps,
  mergeStreakFreezeStates,
  isWeekendDate,
  hasUnclaimedWeekendSpin,
  hasSeenWeekendSpinNotification,
  markWeekendSpinNotificationSeen,
  toLocalDateKey,
  getSessionDateKey,
  buildDailyActivityMap,
  computeActiveStreak,
} from './utils/streakTracker';
import { getNextWeekendNotification } from './utils/streakHumor';
import {
  MAX_AUTHOR_LENGTH,
  MAX_BATCH_UPLOAD_FILES,
  MAX_NOTE_LENGTH,
  MAX_TITLE_LENGTH,
  sanitizeCoverUrl,
  sanitizeFileName,
  sanitizeText,
  validateBookFileForImport,
} from './utils/securityValidation';
import {
  safeStorageGet,
  safeStorageSet,
  getReadableErrorMessage,
} from './utils/safeBrowser';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FriendlyErrorCard } from './components/FriendlyErrorCard';
import { recordDiagnosticError, type DiagnosticEntry } from './services/diagnosticsService';

export default function App() {
  const [isDbReady, setIsDbReady] = useState(false);
  const [dbInitError, setDbInitError] = useState<string | null>(null);
  const [dbInitDiagEntry, setDbInitDiagEntry] = useState<DiagnosticEntry | null>(null);
  const [currentTab, setCurrentTab] = useState(() => {
    const saved = safeStorageGet('session', 'reverie_current_tab');
    if (saved && ['home', 'library', 'search', 'stats', 'profile', 'settings'].includes(saved)) {
      return saved;
    }
    return 'home';
  });
  const [selectedLibraryFilterId, setSelectedLibraryFilterId] = useState<string | null>(() => {
    return safeStorageGet('session', 'reverie_selected_space_id') || null;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [recentlySlidBookId, setRecentlySlidBookId] = useState<string | null>(null);
  const [duplicatePopModal, setDuplicatePopModal] = useState<{
    isOpen: boolean;
    bookTitle: string;
    existingBook?: Book;
  }>({ isOpen: false, bookTitle: '' });

  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = safeStorageGet('local', 'reverie_dark_mode');
    if (saved !== null) {
      return saved === 'true';
    }
    return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Toast Notification Trigger
  const showToast = useCallback(
    (
      type: 'success' | 'error' | 'info' | 'warning' | 'loading',
      title: string,
      message?: string,
      duration?: number,
      customId?: string,
      action?: {
        label?: string;
        onAction: () => void | Promise<void>;
      }
    ) => {
      const id = customId || `toast-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      setToasts((prev) => {
        const existingIdx = prev.findIndex((t) => t.id === id);
        const item: ToastItem = {
          id,
          type,
          title,
          message,
          duration,
          timestamp: Date.now(),
          actionLabel: action?.label,
          onAction: action?.onAction,
        };
        if (existingIdx !== -1) {
          const next = [...prev];
          next[existingIdx] = item;
          return next;
        }
        // Keep screen clean on mobile by capping simultaneous toasts to 2
        const trimmed = prev.length >= 2 ? prev.slice(prev.length - 1) : prev;
        return [...trimmed, item];
      });
      return id;
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Global Save Engine failure listener with user-triggered Retry
  const lastSaveStatusRef = useRef<'saving' | 'saved' | 'save-failed'>('saved');
  useEffect(() => {
    return storageManager.subscribeSaveStatus((saveState) => {
      const prev = lastSaveStatusRef.current;
      lastSaveStatusRef.current = saveState.status;
      if (saveState.status === 'save-failed' && prev !== 'save-failed') {
        showToast(
          'error',
          'Auto-Save Failed',
          saveState.lastError || 'Changes could not be saved locally.',
          9000,
          'auto-save-failed',
          {
            label: 'Retry',
            onAction: async () => {
              const ok = await storageManager.retryFailedSaves();
              if (ok) {
                showToast(
                  'success',
                  'Changes Saved',
                  'All pending changes were saved locally.',
                  3500,
                  'auto-save-failed'
                );
              }
            },
          }
        );
      }
    });
  }, [showToast]);

  const prevTabRef = useRef(currentTab);
  const skipNextTabScrollTopRef = useRef(false);
  const [highlightRecoveryBackupToken, setHighlightRecoveryBackupToken] = useState<number | null>(null);
  const [highlightArchiveToken, setHighlightArchiveToken] = useState<number | null>(null);
  const [statsSubView, setStatsSubView] = useState<'overview' | 'pages' | 'hours'>('overview');
  const isPoppingHistoryRef = useRef(false);
  const historyDepthRef = useRef(0);
  const activeBookRef = useRef<Book | null>(null);
  const handleDismissBackupSuggestionFromSettings = useCallback(() => {
    // Kept as a no-op hook for SettingsView compatibility (Home backup banner is permanently removed)
  }, []);

  // Scroll workspace cleanly to top (supports window & scrollingElement across all browsers/viewports)
  const scrollWorkspaceToTop = useCallback((behavior: ScrollBehavior = 'smooth') => {
    if (typeof window === 'undefined') return;
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const effectiveBehavior: ScrollBehavior = prefersReduced ? 'auto' : behavior;

    try {
      window.scrollTo({ top: 0, left: 0, behavior: effectiveBehavior });
    } catch {
      window.scrollTo(0, 0);
    }

    const scrollingEl = document.scrollingElement || document.documentElement;
    if (scrollingEl) {
      try {
        scrollingEl.scrollTo({ top: 0, left: 0, behavior: effectiveBehavior });
      } catch {
        scrollingEl.scrollTop = 0;
      }
    }

    if (document.body) {
      document.body.scrollTop = 0;
    }
  }, []);

  // Reset scroll position to top whenever switching to a different tab
  useLayoutEffect(() => {
    if (prevTabRef.current !== currentTab) {
      prevTabRef.current = currentTab;
      if (skipNextTabScrollTopRef.current) {
        skipNextTabScrollTopRef.current = false;
        return;
      }
      scrollWorkspaceToTop('auto');
      const rafId = window.requestAnimationFrame(() => {
        scrollWorkspaceToTop('auto');
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [currentTab, scrollWorkspaceToTop]);

  // History API Back-Stack Manager (powers mobile hardware back button & top-left Back button)
  const pushAppHistory = useCallback(
    (nextTab: string, nextStatsSubView: 'overview' | 'pages' | 'hours' = 'overview', nextBookId: string | null = null) => {
      if (typeof window === 'undefined' || isPoppingHistoryRef.current) return;
      try {
        historyDepthRef.current += 1;
        window.history.pushState(
          {
            __reverie: true,
            tab: nextTab,
            statsSubView: nextStatsSubView,
            bookId: nextBookId,
            depth: historyDepthRef.current,
          },
          ''
        );
      } catch {
        // Safe fallback if History API is restricted
      }
    },
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const existing = window.history.state;
      if (!existing || !existing.__reverie) {
        window.history.replaceState(
          {
            __reverie: true,
            tab: currentTab,
            statsSubView: 'overview',
            bookId: null,
            depth: 0,
          },
          ''
        );
      } else if (typeof existing.depth === 'number') {
        historyDepthRef.current = existing.depth;
      }
    } catch {
      // Ignore
    }

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as
        | { __reverie?: boolean; tab?: string; statsSubView?: 'overview' | 'pages' | 'hours'; bookId?: string | null; depth?: number }
        | null;

      isPoppingHistoryRef.current = true;
      try {
        if (state && state.__reverie) {
          historyDepthRef.current = typeof state.depth === 'number' ? state.depth : Math.max(0, historyDepthRef.current - 1);
          if (!state.bookId && activeBookRef.current) {
            setActiveBook(null);
          }
          if (state.statsSubView) {
            setStatsSubView(state.statsSubView);
          } else {
            setStatsSubView('overview');
          }
          if (state.tab && ['home', 'library', 'search', 'stats', 'profile', 'settings'].includes(state.tab)) {
            setCurrentTab(state.tab);
            safeStorageSet('session', 'reverie_current_tab', state.tab);
          }
        } else {
          // Fallback if browser popped above initial entry
          if (activeBookRef.current) {
            setActiveBook(null);
          } else if (currentTab !== 'home') {
            setStatsSubView('overview');
            setCurrentTab('home');
            safeStorageSet('session', 'reverie_current_tab', 'home');
          }
        }
      } finally {
        window.setTimeout(() => {
          isPoppingHistoryRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tab Navigation Handler:
  // - Always clears any pending Home -> Backup scroll trigger so normal Settings clicks never auto-scroll
  // - Re-clicking the already active tab smoothly scrolls to the top of that tab
  // - Pushes entry to PWA History back-stack so hardware/software Back restores exact previous view
  const handleSetCurrentTab = useCallback(
    (tab: string) => {
      setHighlightRecoveryBackupToken(null);
      skipNextTabScrollTopRef.current = false;
      if (tab === currentTab) {
        if (tab === 'stats' && statsSubView !== 'overview') {
          setStatsSubView('overview');
          pushAppHistory('stats', 'overview', null);
        } else {
          scrollWorkspaceToTop('smooth');
        }
        return;
      }
      setStatsSubView('overview');
      setCurrentTab(tab);
      safeStorageSet('session', 'reverie_current_tab', tab);
      pushAppHistory(tab, 'overview', null);
      scrollWorkspaceToTop('auto');
    },
    [currentTab, statsSubView, scrollWorkspaceToTop, pushAppHistory]
  );

  const handleChangeStatsSubView = useCallback(
    (view: 'overview' | 'pages' | 'hours') => {
      setStatsSubView(view);
      pushAppHistory('stats', view, null);
      scrollWorkspaceToTop('smooth');
    },
    [pushAppHistory, scrollWorkspaceToTop]
  );

  const handleNavigateBack = useCallback(() => {
    if (typeof window !== 'undefined' && historyDepthRef.current > 0) {
      window.history.back();
      return;
    }
    if (statsSubView !== 'overview' && currentTab === 'stats') {
      setStatsSubView('overview');
      return;
    }
    setCurrentTab('home');
    safeStorageSet('session', 'reverie_current_tab', 'home');
    scrollWorkspaceToTop('auto');
  }, [statsSubView, currentTab, scrollWorkspaceToTop]);

  const handleNavigateToProfileArchive = useCallback(() => {
    skipNextTabScrollTopRef.current = true;
    setHighlightArchiveToken(Date.now());
    setStatsSubView('overview');
    if (currentTab !== 'profile') {
      setCurrentTab('profile');
      safeStorageSet('session', 'reverie_current_tab', 'profile');
      pushAppHistory('profile', 'overview', null);
    }
  }, [currentTab, pushAppHistory]);

  const handleConsumeHighlightArchive = useCallback(() => {
    setHighlightArchiveToken(null);
  }, []);

  const handleNavigateToBackupRecovery = useCallback(() => {
    skipNextTabScrollTopRef.current = true;
    setHighlightRecoveryBackupToken(Date.now());
    if (currentTab !== 'settings') {
      setCurrentTab('settings');
      safeStorageSet('session', 'reverie_current_tab', 'settings');
      pushAppHistory('settings', 'overview', null);
    }
  }, [currentTab, pushAppHistory]);

  const handleConsumeHighlightRecoveryBackup = useCallback(() => {
    setHighlightRecoveryBackupToken(null);
  }, []);

  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;

  // Toggle Dark Mode with radial circular View Transition across all viewports (with instant fallback)
  const handleToggleDarkMode = useCallback((origin?: ThemeToggleOrigin) => {
    const next = !isDarkModeRef.current;
    isDarkModeRef.current = next;
    // Persist raw localStorage flag immediately without triggering subscriber re-renders mid-animation;
    // defer storageManager/save-badge/auto-backup emissions until after the circular reveal settles.
    safeStorageSet('local', 'reverie_dark_mode', String(next));

    triggerRadialThemeTransition(
      () => {
        if (typeof document !== 'undefined') {
          document.documentElement.classList.toggle('dark', next);
          document.body.classList.toggle('dark', next);
          const themeMeta = document.querySelector('meta[name="theme-color"]');
          const nextThemeColor = next ? '#171321' : '#FAF6F2';
          if (themeMeta && themeMeta.getAttribute('content') !== nextThemeColor) {
            themeMeta.setAttribute('content', nextThemeColor);
          }
          const appleBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
          const nextBarStyle = next ? 'black-translucent' : 'default';
          if (appleBar && appleBar.getAttribute('content') !== nextBarStyle) {
            appleBar.setAttribute('content', nextBarStyle);
          }
        }
        setIsDarkMode(next);
      },
      origin,
      () => {
        storageManager.setDarkMode(isDarkModeRef.current);
      }
    );
  }, []);

  useEffect(() => {
    if (document.documentElement.classList.contains('dark') !== isDarkMode) {
      document.documentElement.classList.toggle('dark', isDarkMode);
    }
    if (document.body.classList.contains('dark') !== isDarkMode) {
      document.body.classList.toggle('dark', isDarkMode);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.removeAttribute('data-palette');
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      const targetColor = isDarkMode ? '#171321' : '#FAF6F2';
      if (themeMeta && themeMeta.getAttribute('content') !== targetColor) {
        themeMeta.setAttribute('content', targetColor);
      }
    }
    const appleBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    const targetBarStyle = isDarkMode ? 'black-translucent' : 'default';
    if (appleBar && appleBar.getAttribute('content') !== targetBarStyle) {
      appleBar.setAttribute('content', targetBarStyle);
    }
  }, [isDarkMode]);

  // Core Data State
  const [books, setBooks] = useState<Book[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, ReadingProgress>>({});
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  const [notes, setNotes] = useState<BookNote[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [dailyAppUsage, setDailyAppUsage] = useState<Record<string, number>>(() => loadDailyAppUsage());
  const [streakFreezeState, setStreakFreezeState] = useState<StreakFreezeState>(() =>
    loadStreakFreezeState()
  );
  const streakFreezeRef = useRef<StreakFreezeState>(streakFreezeState);
  streakFreezeRef.current = streakFreezeState;
  const [showWeekendSpinWheel, setShowWeekendSpinWheel] = useState(false);
  const [streakCelebration, setStreakCelebration] = useState<StreakCelebrationEvent | null>(null);

  // Track active foreground app usage per calendar day (minimum 2 mins qualifies a streak day)
  const initialDailyUsageCountRef = useRef(Object.keys(dailyAppUsage).length);
  const dailyUsageRef = useRef<Record<string, number>>(dailyAppUsage);
  dailyUsageRef.current = dailyAppUsage;
  const sessionsRef = useRef<ReadingSession[]>(sessions);
  sessionsRef.current = sessions;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const STREAK_CELEBRATED_DATE_KEY = 'reverie_streak_celebrated_date';
    let lastTickMs = Date.now();

    const flushActiveSeconds = (allowHiddenFlush = false) => {
      const nowMs = Date.now();
      const rawElapsedSec = Math.floor((nowMs - lastTickMs) / 1000);
      lastTickMs = nowMs;

      if ((!allowHiddenFlush && document.visibilityState !== 'visible') || rawElapsedSec <= 0) {
        return;
      }

      // Clamp single delta to avoid counting laptop sleep or suspended background tabs
      const safeDelta = Math.min(rawElapsedSec, 60);
      const todayKey = toLocalDateKey(new Date(nowMs));
      const prevMap = dailyUsageRef.current;
      const prevSeconds = prevMap[todayKey] || 0;
      const prevActivityMap = buildDailyActivityMap(sessionsRef.current, prevMap);
      const prevCombinedToday = prevActivityMap[todayKey] || 0;

      const nextSeconds = prevSeconds + safeDelta;
      const updated = {
        ...prevMap,
        [todayKey]: nextSeconds,
      };
      dailyUsageRef.current = updated;

      const crossedMinuteBoundary = Math.floor(prevSeconds / 60) !== Math.floor(nextSeconds / 60);
      const crossedStreakThreshold =
        prevCombinedToday < STREAK_MIN_SECONDS && nextSeconds >= STREAK_MIN_SECONDS;

      storageManager.saveDailyAppUsage(updated, {
        source:
          allowHiddenFlush || crossedStreakThreshold || crossedMinuteBoundary
            ? 'usage-milestone'
            : 'usage-tick',
      });
      setDailyAppUsage(updated);

      if (
        crossedStreakThreshold &&
        safeStorageGet('local', STREAK_CELEBRATED_DATE_KEY) !== todayKey
      ) {
        safeStorageSet('local', STREAK_CELEBRATED_DATE_KEY, todayKey);
        const nextActivityMap = buildDailyActivityMap(sessionsRef.current, updated);
        const unlockedStreak = Math.max(
          1,
          computeActiveStreak(
            nextActivityMap,
            todayKey,
            STREAK_MIN_SECONDS,
            streakFreezeRef.current.frozenDates
          )
        );
        playNotificationSound(0.85);
        triggerHapticFeedback('celebration');
        setStreakCelebration({ id: nowMs, streakDays: unlockedStreak });
      }
    };

    // Commit foreground activity continuously every 5s without relying on beforeunload/browser close events
    const intervalId = window.setInterval(() => flushActiveSeconds(false), 5000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushActiveSeconds(true);
      } else {
        lastTickMs = Date.now();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      flushActiveSeconds(true);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Active Reading Room Book
  const [activeBook, setActiveBook] = useState<Book | null>(null);
  const [activeFileBuffer, setActiveFileBuffer] = useState<ArrayBuffer | Blob | undefined>(undefined);

  // Modal States
  const [showDirectoryPicker, setShowDirectoryPicker] = useState(false);
  const [directoryPickerTargetLibId, setDirectoryPickerTargetLibId] = useState<string | undefined>(undefined);
  const [showRecoverySetup, setShowRecoverySetup] = useState(false);
  const [showRestoreBackup, setShowRestoreBackup] = useState(false);
  const [showProfileSetup, setShowProfileSetup] = useState(false);
  const [showOnboardingTutorial, setShowOnboardingTutorial] = useState(false);
  const [backupSavedModalInfo, setBackupSavedModalInfo] = useState<{
    fileName?: string;
    destination: 'browser-download' | 'android-saf';
  } | null>(null);
  const [startupDetectedBackup, setStartupDetectedBackup] = useState<AndroidFolderRestoreLookup | null>(null);
  const [preloadedRestoreLookup, setPreloadedRestoreLookup] = useState<AndroidFolderRestoreLookup | null>(null);
  const hasCheckedRecoverySetupRef = useRef(false);
  const shouldPromptNewUserProfileRef = useRef(false);
  const shouldPromptTutorialRef = useRef(false);
  const recoveryClosedForRestoreRef = useRef(false);
  const shownProtectionWarningsRef = useRef<Set<string>>(new Set());
  const lastProtectionCheckMsRef = useRef<number>(0);
  const [showCreateLibrary, setShowCreateLibrary] = useState(false);
  const [libraryToEdit, setLibraryToEdit] = useState<Library | undefined>(undefined);
  const [libraryToDelete, setLibraryToDelete] = useState<Library | null>(null);
  const [bookToDelete, setBookToDelete] = useState<Book | null>(null);
  const [bookDetailState, setBookDetailState] = useState<{
    book: Book;
    mode: 'details' | 'cover' | 'rename' | 'move';
  } | null>(null);

  // Load Database on Mount
  const reloadData = useCallback(async () => {
    try {
      setDbInitError(null);
      await storageManager.init();
      // Check browser storage persistence & attempt silent persistent-storage grant when supported
      evaluatePlatformStorageProtection({ requestPersistIfUnset: true })
        .then((snapshot) => {
          snapshot.warnings
            .filter(
              (w) =>
                w.severity === 'critical' ||
                w.id === 'storage-near-capacity' ||
                w.id === 'android-saf-revoked' ||
                w.id === 'android-saf-missing'
            )
            .forEach((warning) => {
              if (!shownProtectionWarningsRef.current.has(warning.id)) {
                shownProtectionWarningsRef.current.add(warning.id);
                showToast(
                  warning.severity === 'critical' ? 'error' : 'warning',
                  warning.title,
                  warning.message
                );
              }
            });
        })
        .catch(() => {
          checkBrowserPersistence()
            .then((report) => {
              if (report.canPersist && !report.isPersistent) {
                return requestBrowserPersistence();
              }
              return report;
            })
            .catch(() => {
              // Non-fatal: browser remains functional in best-effort mode
            });
        });
      const fetchedBooks = await getAllBooks();
      const fetchedLibs = await getAllLibraries();
      const fetchedBm = await getAllBookmarks();
      const fetchedSettings = await getUserSettings();
      const fetchedSessions = await getAllReadingSessions();
      const fetchedNotes = await getAllBookNotes();

      // Fetch progress for each book
      const progRecord: Record<string, ReadingProgress> = {};
      for (const bk of fetchedBooks) {
        const p = await getProgress(bk.id);
        if (p) progRecord[bk.id] = p;
      }

      const hydratedUsage = mergeDailyAppUsageMaps(
        dailyUsageRef.current,
        storageManager.getDailyAppUsage()
      );
      dailyUsageRef.current = hydratedUsage;
      setDailyAppUsage(hydratedUsage);

      const hydratedFreeze = mergeStreakFreezeStates(
        streakFreezeRef.current,
        storageManager.getStreakFreezeState()
      );
      streakFreezeRef.current = hydratedFreeze;
      setStreakFreezeState(hydratedFreeze);

      setBooks(fetchedBooks);
      setLibraries(fetchedLibs);
      setBookmarks(fetchedBm);
      setProgressMap(progRecord);
      setSessions(fetchedSessions);
      setNotes(fetchedNotes);
      setSettings(fetchedSettings);
      setIsDbReady(true);
    } catch (err) {
      console.error('Failed to load REVERIE database:', err);
      const message = getReadableErrorMessage(
        err,
        'Unable to access browser IndexedDB storage. Ensure private/incognito storage restrictions are disabled.'
      );
      setDbInitError(message);
      setDbInitDiagEntry(
        recordDiagnosticError({
          code: 'REV-IDB-001',
          module: 'IndexedDB',
          operation: 'Initialize REVERIE local database',
          error: err,
        })
      );
      throw err;
    }
  }, [showToast]);

  useEffect(() => {
    reloadData().catch(() => {
      // Initial boot error state handled by dbInitError UI
    });
  }, [reloadData]);

  // Start automatic debounced background backup observer, nightly snapshot scheduler & monitor storage health
  useEffect(() => {
    if (!isDbReady) return;
    const stopBackup = autoBackupService.start();
    const stopNightlyBackup = startNightlyBackupScheduler();

    const checkProtectionOnResume = () => {
      const now = Date.now();
      if (now - lastProtectionCheckMsRef.current < 30000) return;
      lastProtectionCheckMsRef.current = now;

      evaluatePlatformStorageProtection()
        .then((snapshot) => {
          snapshot.warnings
            .filter(
              (w) =>
                w.severity === 'critical' ||
                w.id === 'storage-near-capacity' ||
                w.id === 'android-saf-revoked' ||
                w.id === 'android-saf-missing'
            )
            .forEach((warning) => {
              if (!shownProtectionWarningsRef.current.has(warning.id)) {
                shownProtectionWarningsRef.current.add(warning.id);
                showToast(
                  warning.severity === 'critical' ? 'error' : 'warning',
                  warning.title,
                  warning.message
                );
              }
            });
        })
        .catch(() => {});
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkProtectionOnResume();
      }
    };

    window.addEventListener('focus', checkProtectionOnResume);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      stopBackup();
      stopNightlyBackup();
      window.removeEventListener('focus', checkProtectionOnResume);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isDbReady, showToast]);

  const handleRestoreComplete = useCallback(async () => {
    shouldPromptNewUserProfileRef.current = false;
    shouldPromptTutorialRef.current = false;
    setShowProfileSetup(false);
    setShowOnboardingTutorial(false);
    safeStorageSet('local', ONBOARDING_TUTORIAL_STORAGE_KEY, 'true');
    await reloadData();
    const restoredDarkMode = storageManager.getDarkMode();
    const restoredUsage = await storageManager.getResolvedDailyAppUsage();
    const restoredFreeze = await storageManager.getResolvedStreakFreezeState();

    dailyUsageRef.current = restoredUsage;
    streakFreezeRef.current = restoredFreeze;

    const todayKey = toLocalDateKey(new Date());
    if ((restoredUsage[todayKey] || 0) >= STREAK_MIN_SECONDS) {
      safeStorageSet('local', 'reverie_streak_celebrated_date', todayKey);
    }

    setIsDarkMode(restoredDarkMode);
    setDailyAppUsage(restoredUsage);
    setStreakFreezeState(restoredFreeze);
    setSelectedLibraryFilterId(null);
    safeStorageSet('session', 'reverie_selected_space_id', '');
  }, [reloadData]);

  const handleFinishTutorial = useCallback(async () => {
    shouldPromptTutorialRef.current = false;
    safeStorageSet('local', ONBOARDING_TUTORIAL_STORAGE_KEY, 'true');
    setShowOnboardingTutorial(false);
    setSettings((prev) => {
      const nextSettings: UserSettings = {
        ...prev,
        updatedAt: new Date().toISOString(),
        profile: {
          ...prev.profile,
          tutorialCompleted: true,
        },
      };
      saveUserSettings(nextSettings).catch(() => {});
      return nextSettings;
    });
  }, []);

  // Silent startup health check — never interrupts first-time or returning visitors with Restore/Profile popups.
  // Visitors immediately see the full Reverie interface with sample books; Restore Backup lives strictly in Settings.
  useEffect(() => {
    if (!isDbReady || activeBook || hasCheckedRecoverySetupRef.current) return;
    hasCheckedRecoverySetupRef.current = true;

    let cancelled = false;

    const runSilentStartupCheck = async () => {
      const preState = storageManager.getRecoveryState();
      await Promise.all([
        inspectLocalDatabasePresence().catch(() => null),
        (async () => {
          if (preState.recoveryConfigured && preState.recoveryFolderUri) {
            const recovered = await recoverInterruptedAndroidBackups(
              preState.recoveryFolderUri
            ).catch(() => null);
            if (!cancelled && recovered?.recovered) {
              showToast(
                'warning',
                'Interrupted Backup Recovered',
                'REVERIE repaired an interrupted primary backup from the newest verified recovery file.'
              );
            }
          }
          return evaluateStartupRecovery();
        })(),
      ]);

      shouldPromptNewUserProfileRef.current = false;
      shouldPromptTutorialRef.current = false;
    };

    runSilentStartupCheck().catch(() => {
      // Non-blocking background check
    });

    return () => {
      cancelled = true;
    };
  }, [isDbReady, activeBook, showToast]);

  // Handle Opening Book into Reading Room (optionally jumping to targetPage)
  const handleOpenBook = useCallback(async (book: Book, targetPage?: number) => {
    activeBookRef.current = book;
    pushAppHistory(currentTab, statsSubView, book.id);
    setActiveBook(book);
    setActiveFileBuffer(undefined);

    let buffer: ArrayBuffer | Blob | undefined;
    try {
      buffer = await getBookFile(book.id);
      setActiveFileBuffer(buffer);
    } catch (err) {
      console.error('Failed to load book binary from IndexedDB:', err);
      recordDiagnosticError({
        code: 'REV-IDB-002',
        module: 'IndexedDB',
        operation: 'Read book binary from IndexedDB',
        error: err,
      });
      showToast(
        'warning',
        'Book Binary Unavailable',
        getReadableErrorMessage(err, 'Opening with fallback reader view.')
      );
    }

    const updatedBook = { ...book, lastOpenedAt: new Date().toISOString() };

    // Quickly verify page count only if missing/default without spawning a competing PDF.js worker while ReadingRoom opens
    if (buffer && (!book.pageCount || book.pageCount <= 1)) {
      try {
        if (book.format === 'pdf') {
          const ab = buffer instanceof Blob ? await buffer.arrayBuffer() : buffer;
          const u8 = new Uint8Array(ab);
          if (isValidPdfBytes(u8)) {
            const struct = scanPdfBinaryStructure(u8);
            if (struct.authoritativeCount > 1 && struct.authoritativeCount !== book.pageCount) {
              updatedBook.pageCount = struct.authoritativeCount;
            }
          }
        } else if (book.format === 'epub') {
          const ab = buffer instanceof Blob ? await buffer.arrayBuffer() : buffer;
          const u8 = new Uint8Array(ab);
          if (isValidZipBytes(u8)) {
            const epubInfo = await parseEPUB(ab);
            if (epubInfo.pageCount && epubInfo.pageCount !== book.pageCount) {
              updatedBook.pageCount = epubInfo.pageCount;
            }
          }
        }
      } catch (err) {
        console.warn('Could not re-verify page count on open:', err);
      }
    }

    if (targetPage !== undefined && targetPage > 0) {
      const totalP = updatedBook.pageCount || 100;
      const pct = Math.min(100, Math.round((targetPage / totalP) * 100));
      let savedJumpProg: ReadingProgress = {
        bookId: book.id,
        currentPage: targetPage,
        totalPages: totalP,
        percentage: pct,
        updatedAt: new Date().toISOString(),
      };
      setProgressMap((prev) => {
        const existing = prev[book.id];
        const wasEverCompleted = Boolean(
          existing?.isEverCompleted ||
            (existing?.completionCount || 0) > 0 ||
            (existing?.percentage || 0) >= 100
        );
        savedJumpProg = {
          ...existing,
          bookId: book.id,
          currentPage: targetPage,
          totalPages: totalP,
          percentage: pct,
          updatedAt: new Date().toISOString(),
          ...(wasEverCompleted
            ? {
                isEverCompleted: true,
                isRereading: pct < 98,
                completionCount: Math.max(1, existing?.completionCount || 1),
              }
            : {}),
        };
        return { ...prev, [book.id]: savedJumpProg };
      });
      try {
        await saveProgress(savedJumpProg);
      } catch (err) {
        console.warn('Could not save jump progress:', err);
      }
    }

    setBooks((prev) => prev.map((b) => (b.id === book.id ? updatedBook : b)));
    try {
      await saveBook(updatedBook);
    } catch (err) {
      console.warn('Could not persist lastOpenedAt timestamp:', err);
    }
  }, [showToast, currentTab, statsSubView, pushAppHistory]);

  // Keep activeBookRef in sync for popstate handler
  useEffect(() => {
    activeBookRef.current = activeBook;
  }, [activeBook]);

  // Handle Reading Progress update with permanent Golden Star & Re-Read preservation
  const handleUpdateProgress = async (prog: ReadingProgress) => {
    let enriched: ReadingProgress = prog;
    setProgressMap((prev) => {
      const existing = prev[prog.bookId];
      const wasEverCompleted = Boolean(
        existing?.isEverCompleted ||
          (existing?.completionCount || 0) > 0 ||
          (existing?.percentage || 0) >= 100
      );
      const nowIso = new Date().toISOString();

      if (prog.percentage >= 100) {
        const shouldCountNewCompletion =
          !existing || !wasEverCompleted || Boolean(existing.isRereading) || (existing.percentage || 0) < 100;
        const prevCount = existing?.completionCount || (wasEverCompleted ? 1 : 0);
        const nextCount = shouldCountNewCompletion ? prevCount + 1 : Math.max(1, prevCount);
        const prevDates = Array.isArray(existing?.completionDates) ? existing.completionDates : [];
        const nextDates = shouldCountNewCompletion
          ? [...prevDates, nowIso].slice(-20)
          : prevDates.length > 0
          ? prevDates
          : [existing?.completedAt || nowIso];

        enriched = {
          ...existing,
          ...prog,
          isEverCompleted: true,
          isRereading: false,
          completionCount: nextCount,
          completedAt: shouldCountNewCompletion ? nowIso : existing?.completedAt || nowIso,
          completionDates: nextDates,
          reflectionNote: prog.reflectionNote ?? existing?.reflectionNote,
          reflectionRating: prog.reflectionRating ?? existing?.reflectionRating,
        };
      } else if (wasEverCompleted) {
        // User is re-reading a previously finished book — preserve Golden Star & history!
        enriched = {
          ...existing,
          ...prog,
          isEverCompleted: true,
          isRereading: prog.percentage < 98,
          completionCount: Math.max(1, existing?.completionCount || 1),
          completedAt: existing?.completedAt || existing?.updatedAt,
          completionDates: existing?.completionDates,
          reflectionNote: prog.reflectionNote ?? existing?.reflectionNote,
          reflectionRating: prog.reflectionRating ?? existing?.reflectionRating,
        };
      }

      return { ...prev, [prog.bookId]: enriched };
    });

    try {
      await saveProgress(enriched);
    } catch (err) {
      console.warn('Could not persist reading progress:', err);
    }
  };

  // Start a fresh re-read from page 1 while permanently keeping the Golden Star & history
  const handleRestartBook = useCallback(
    async (book: Book) => {
      const existing = progressMap[book.id];
      const totalPages = existing?.totalPages || book.pageCount || 100;
      const nowIso = new Date().toISOString();
      const restartProg: ReadingProgress = {
        ...existing,
        bookId: book.id,
        currentPage: 1,
        totalPages,
        percentage: 1,
        updatedAt: nowIso,
        isEverCompleted: true,
        isRereading: true,
        completionCount: Math.max(1, existing?.completionCount || 1),
        completedAt: existing?.completedAt || existing?.updatedAt || nowIso,
        completionDates:
          existing?.completionDates && existing.completionDates.length > 0
            ? existing.completionDates
            : [existing?.completedAt || existing?.updatedAt || nowIso],
      };
      setProgressMap((prev) => ({ ...prev, [book.id]: restartProg }));
      saveProgress(restartProg).catch(() => {});
      showToast(
        'info',
        'Re-read Started',
        `Your Golden Star stays safe on "${book.displayTitle}" as you read it again.`
      );
      await handleOpenBook(book, 1);
    },
    [progressMap, handleOpenBook, showToast]
  );

  // Save personal reflection note & 1-5 rating in Profile Archive
  const handleSaveBookReflection = useCallback(
    async (bookId: string, note: string, rating: number) => {
      const existing = progressMap[bookId];
      if (!existing) return;
      const updated: ReadingProgress = {
        ...existing,
        reflectionNote: note,
        reflectionRating: rating,
        updatedAt: existing.updatedAt || new Date().toISOString(),
      };
      setProgressMap((prev) => ({ ...prev, [bookId]: updated }));
      try {
        await saveProgress(updated);
        showToast('success', 'Reflection Saved', 'Your thoughts were saved to your Reading Archive.');
      } catch (err) {
        showToast('error', 'Save Failed', getReadableErrorMessage(err, 'Could not save reflection.'));
      }
    },
    [progressMap, showToast]
  );

  // Handle Recording or incrementally updating a reading session in IndexedDB
  const handleRecordSession = async (
    durationSeconds: number,
    pagesRead: number,
    meta?: { sessionId: string; startTime: string; isFinal?: boolean }
  ) => {
    if (!activeBook || durationSeconds < 5) return;
    const sessionId = meta?.sessionId || `sess-${Date.now()}`;
    const startTime = meta?.startTime || new Date(Date.now() - durationSeconds * 1000).toISOString();
    const sessionRecord: ReadingSession = {
      id: sessionId,
      bookId: activeBook.id,
      bookTitle: activeBook.displayTitle,
      startTime,
      endTime: new Date().toISOString(),
      date: toLocalDateKey(new Date(startTime)),
      durationSeconds,
      pagesRead: Math.max(0, pagesRead),
    };
    try {
      await recordReadingSession(sessionRecord);
      setSessions((prev) => {
        if (prev.some((s) => s.id === sessionRecord.id)) {
          return prev.map((s) => (s.id === sessionRecord.id ? sessionRecord : s));
        }
        return [sessionRecord, ...prev];
      });
    } catch (err) {
      console.error('Failed to record reading session:', err);
      if (meta?.isFinal) {
        showToast('error', 'Session Save Failed', getReadableErrorMessage(err, 'Could not save reading session.'));
      }
    }
  };

  // Handle Delete Session (with Undo snapshot)
  const handleDeleteSession = async (id: string) => {
    const snapshot = sessions.find((s) => s.id === id);
    try {
      await deleteReadingSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      let restored = false;
      showToast(
        'info',
        'Session Removed',
        snapshot ? `"${snapshot.bookTitle}" reading log deleted.` : 'Reading log record deleted.',
        6000,
        `undo-session-${id}`,
        snapshot
          ? {
              label: 'Undo',
              onAction: async () => {
                if (restored) return;
                restored = true;
                try {
                  await recordReadingSession(snapshot);
                  setSessions((prev) =>
                    prev.some((s) => s.id === snapshot.id)
                      ? prev
                      : [snapshot, ...prev].sort(
                          (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
                        )
                  );
                  showToast('success', 'Session Restored', `"${snapshot.bookTitle}" log restored.`);
                } catch (restoreErr) {
                  showToast('error', 'Undo Failed', getReadableErrorMessage(restoreErr, 'Could not restore session.'));
                }
              },
            }
          : undefined
      );
    } catch (err) {
      console.error('Failed to delete session:', err);
      showToast('error', 'Delete Failed', getReadableErrorMessage(err, 'Could not remove reading session.'));
    }
  };

  // Handle Bookmark Creation
  const handleAddBookmark = async (location: number, sticker: string, label: string) => {
    if (!activeBook) return;
    const newBm: Bookmark = {
      id: `bm-${Date.now()}`,
      bookId: activeBook.id,
      location,
      sticker,
      label: sanitizeText(label, MAX_TITLE_LENGTH) || `Page ${location}`,
      createdAt: new Date().toISOString(),
    };
    try {
      await saveBookmark(newBm);
      setBookmarks((prev) => [...prev, newBm]);
      showToast('success', 'Bookmark Placed', `Saved at location ${location}`);
    } catch (err) {
      console.error('Failed to save bookmark:', err);
      recordDiagnosticError({
        code: 'REV-BKN-001',
        module: 'Bookmarks & Notes',
        operation: 'Save bookmark',
        error: err,
      });
      showToast('error', 'Bookmark Failed', getReadableErrorMessage(err, 'Could not save bookmark.'));
    }
  };

  // Handle Bookmark Deletion (with Undo snapshot)
  const handleDeleteBookmark = async (id: string) => {
    const snapshot = bookmarks.find((b) => b.id === id);
    try {
      await deleteBookmark(id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
      let restored = false;
      showToast(
        'info',
        'Bookmark Removed',
        snapshot ? `"${snapshot.label}" deleted.` : 'Bookmark deleted.',
        6000,
        `undo-bm-${id}`,
        snapshot
          ? {
              label: 'Undo',
              onAction: async () => {
                if (restored) return;
                restored = true;
                try {
                  await saveBookmark(snapshot);
                  setBookmarks((prev) => (prev.some((b) => b.id === snapshot.id) ? prev : [...prev, snapshot]));
                  showToast('success', 'Bookmark Restored', `"${snapshot.label}" restored.`);
                } catch (restoreErr) {
                  showToast('error', 'Undo Failed', getReadableErrorMessage(restoreErr, 'Could not restore bookmark.'));
                }
              },
            }
          : undefined
      );
    } catch (err) {
      console.error('Failed to delete bookmark:', err);
      recordDiagnosticError({
        code: 'REV-BKN-002',
        module: 'Bookmarks & Notes',
        operation: 'Delete bookmark',
        error: err,
      });
      showToast('error', 'Delete Failed', getReadableErrorMessage(err, 'Could not delete bookmark.'));
    }
  };

  // Handle Note Creation
  const handleAddNote = useCallback(
    async (pageNumber: number, content: string, chapterTitle?: string) => {
      const cleanContent = sanitizeText(content, MAX_NOTE_LENGTH);
      if (!activeBook || !cleanContent) return;
      const safePage = Math.max(1, Math.min(100000, Math.floor(Number(pageNumber) || 1)));
      const newNote: BookNote = {
        id: `note-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        bookId: activeBook.id,
        pageNumber: safePage,
        content: cleanContent,
        chapterTitle: chapterTitle ? sanitizeText(chapterTitle, MAX_TITLE_LENGTH) : undefined,
        createdAt: new Date().toISOString(),
      };
      try {
        await saveBookNote(newNote);
        setNotes((prev) => [newNote, ...prev]);
        showToast('success', 'Note Saved', `Quick note saved for page ${safePage}.`);
      } catch (err) {
        console.error('Failed to save note:', err);
        recordDiagnosticError({
          code: 'REV-BKN-003',
          module: 'Bookmarks & Notes',
          operation: 'Save quick note',
          error: err,
        });
        showToast('error', 'Note Save Failed', getReadableErrorMessage(err, 'Could not save quick note.'));
      }
    },
    [activeBook, showToast]
  );

  // Handle Note Deletion (with Undo snapshot)
  const handleDeleteNote = useCallback(
    async (id: string) => {
      const snapshot = notes.find((n) => n.id === id);
      try {
        await deleteBookNote(id);
        setNotes((prev) => prev.filter((n) => n.id !== id));
        let restored = false;
        showToast(
          'info',
          'Note Removed',
          'Quick note was deleted.',
          6000,
          `undo-note-${id}`,
          snapshot
            ? {
                label: 'Undo',
                onAction: async () => {
                  if (restored) return;
                  restored = true;
                  try {
                    await saveBookNote(snapshot);
                    setNotes((prev) => (prev.some((n) => n.id === snapshot.id) ? prev : [snapshot, ...prev]));
                    showToast('success', 'Note Restored', 'Your quick note is back.');
                  } catch (restoreErr) {
                    showToast('error', 'Undo Failed', getReadableErrorMessage(restoreErr, 'Could not restore note.'));
                  }
                },
              }
            : undefined
        );
      } catch (err) {
        console.error('Failed to delete note:', err);
        recordDiagnosticError({
          code: 'REV-BKN-005',
          module: 'Bookmarks & Notes',
          operation: 'Delete quick note',
          error: err,
        });
        showToast('error', 'Delete Failed', getReadableErrorMessage(err, 'Could not delete note.'));
      }
    },
    [notes, showToast]
  );

  // Handle Note Update
  const handleUpdateNote = useCallback(
    async (updated: BookNote) => {
      const cleanContent = sanitizeText(updated.content, MAX_NOTE_LENGTH);
      if (!cleanContent) return;
      const sanitizedNote: BookNote = {
        ...updated,
        pageNumber: Math.max(1, Math.min(100000, Math.floor(Number(updated.pageNumber) || 1))),
        content: cleanContent,
        chapterTitle: updated.chapterTitle ? sanitizeText(updated.chapterTitle, MAX_TITLE_LENGTH) : undefined,
        updatedAt: new Date().toISOString(),
      };
      try {
        await saveBookNote(sanitizedNote);
        setNotes((prev) => prev.map((n) => (n.id === sanitizedNote.id ? sanitizedNote : n)));
        showToast('success', 'Note Updated', 'Changes saved.');
      } catch (err) {
        console.error('Failed to update note:', err);
        recordDiagnosticError({
          code: 'REV-BKN-004',
          module: 'Bookmarks & Notes',
          operation: 'Update quick note',
          error: err,
        });
        showToast('error', 'Update Failed', getReadableErrorMessage(err, 'Could not update note.'));
      }
    },
    [showToast]
  );

  // Handle File Import with Strict Magic-Byte Validation, Size Caps & Live Progress Reporting
  const handleImportBookFiles = async (
    files: File[],
    options?: {
      title?: string;
      author?: string;
      libraryId?: string;
      coverUrl?: string;
    },
    onProgress?: (progressPercent: number, currentFileName: string, step: string) => void
  ): Promise<{ count: number; lastBook?: Book }> => {
    let importedCount = 0;
    let lastImportedBook: Book | undefined;
    const fallbackLibId = options?.libraryId || 'lib-main';

    const cappedFiles = files.slice(0, MAX_BATCH_UPLOAD_FILES);
    if (files.length > MAX_BATCH_UPLOAD_FILES) {
      showToast(
        'warning',
        'Batch Limit Applied',
        `Importing the first ${MAX_BATCH_UPLOAD_FILES} files to protect browser memory.`
      );
    }

    const validationResults = await Promise.all(cappedFiles.map((f) => validateBookFileForImport(f)));
    const validEntries = cappedFiles
      .map((file, idx) => ({ file, validation: validationResults[idx] }))
      .filter((entry) => entry.validation.valid);
    const firstRejected = validationResults.find((r) => !r.valid);

    if (validEntries.length === 0) {
      recordDiagnosticError({
        code: 'REV-IMP-001',
        module: 'Book Imports',
        operation: 'Validate selected book files for import',
        technicalSummary: firstRejected?.reason || 'Selected file failed format validation.',
        severity: 'warning',
      });
      showToast(
        'error',
        'Invalid or Unsupported File',
        firstRejected?.reason || 'Please upload valid .pdf or .epub documents.'
      );
      return { count: 0 };
    }

    if (firstRejected) {
      showToast('warning', 'Some Files Skipped', firstRejected.reason);
    }

    const validFiles = validEntries.map((e) => e.file);

    // Check existing books in the whole app first
    let existingDbBooks: Book[] = [];
    try {
      existingDbBooks = await getAllBooks();
    } catch (err) {
      console.error('Could not check existing books before import:', err);
      recordDiagnosticError({
        code: 'REV-IDB-002',
        module: 'IndexedDB',
        operation: 'Query existing books before import',
        error: err,
      });
      showToast('error', 'Import Error', getReadableErrorMessage(err, 'Could not access library database.'));
      return { count: 0 };
    }
    const allExistingBooks = [...existingDbBooks, ...books.filter((b) => !existingDbBooks.some((db) => db.id === b.id))];
    const hadSampleBooksBeforeImport = existingDbBooks.some((b) => isSampleBookId(b.id));
    const hadNoRealBooksBeforeImport = !existingDbBooks.some((b) => !isSampleBookId(b.id));

    const finalizeFirstRealBookIfNeeded = async () => {
      if (hadSampleBooksBeforeImport) {
        await clearSampleDataFromDatabase({ markFirstRealBookUploaded: true }).catch((err) => {
          console.warn('Could not auto-clear sample books after first upload:', err);
        });
      }
      await reloadData().catch((err) => {
        console.warn('Post-import refresh failed:', err);
      });
      if (hadNoRealBooksBeforeImport && !settings?.profile?.profileSetupCompleted) {
        window.setTimeout(() => {
          setShowProfileSetup(true);
        }, 420);
      }
    };

    const total = validFiles.length;

    // Detect if running on mobile phone screen / mobile preview
    const isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 ||
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));

    // DEDICATED STREAMLINED PIPELINE FOR MOBILE PHONE MULTI-BOOK UPLOADS (> 2 books)
    // Eliminates mobile browser memory spikes, OOM restarts, and unexpected redirects to Home Tab
    if (isMobile && total > 2) {
      const batchNewBooks: Book[] = [];
      const batchProgressMap: Record<string, ReadingProgress> = {};

      for (let i = 0; i < total; i++) {
        const file = validFiles[i];
        const isPdf = file.name.toLowerCase().endsWith('.pdf');
        const format = isPdf ? 'pdf' : 'epub';

        if (onProgress) {
          const startPct = Math.round((i / total) * 100);
          onProgress(Math.max(startPct, 5), file.name, `Verifying ${file.name} (${i + 1}/${total})...`);
        }

        const cleanFallback = cleanBookMetadataFromFilename(file.name);
        let title = cleanFallback.title;
        let author = cleanFallback.author;

        let duplicateBook = findDuplicateBook(allExistingBooks, {
          title,
          fileName: file.name,
        });

        if (duplicateBook) {
          setDuplicatePopModal({
            isOpen: true,
            bookTitle: duplicateBook.displayTitle,
            existingBook: duplicateBook,
          });
          showToast(
            'warning',
            'Already in Library',
            `A book named "${duplicateBook.displayTitle}" is already in your library.`,
            5500,
            `dup-${duplicateBook.id}`
          );
          continue;
        }

        let pageCount = isPdf ? 1 : 10;
        const bookId = `book-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;

        if (onProgress) {
          const midPct = Math.round(((i + 0.4) / total) * 100);
          onProgress(midPct, file.name, `Extracting cover & pages for ${file.name}...`);
        }

        let coverUrl: string | undefined;
        try {
          const ab = await file.arrayBuffer();
          const u8 = new Uint8Array(ab);

          if (isPdf) {
            if (isValidPdfBytes(u8)) {
              const struct = scanPdfBinaryStructure(u8);
              if (struct.authoritativeCount > 0) {
                pageCount = struct.authoritativeCount;
              } else {
                pageCount = Math.max(1, Math.min(2500, Math.round(file.size / (70 * 1024))));
              }
              // Aggressively extract real PDF cover (crisp page 1, page 2 if blank, or raw JPEG stream)
              coverUrl = await extractAggressiveBookCover(file, true, title, u8);
            }
          } else {
            // EPUB
            if (isValidZipBytes(u8)) {
              const epubData = await parseEPUB(ab);
              pageCount = epubData.pageCount || 10;
              if (isValidBookTitle(epubData.title)) title = epubData.title;
              if (isValidAuthorName(epubData.author)) author = epubData.author;
              if (epubData.coverUrl) coverUrl = epubData.coverUrl;
            } else {
              pageCount = Math.max(10, Math.min(3000, Math.round(file.size / (35 * 1024))));
            }
            if (!coverUrl) {
              coverUrl = await extractAggressiveBookCover(file, false, title, u8);
            }
          }
        } catch (e) {
          console.warn('Mobile metadata & real cover extraction fallback:', file.name, e);
        }

        // Secondary aggressive recovery attempt before SVG fallback
        if (!coverUrl) {
          coverUrl = await extractAggressiveBookCover(file, isPdf, title);
        }

        // Only fallback to SVG cover if no real cover image exists in document
        if (!coverUrl) {
          coverUrl = generateCoverSvg(
            title,
            author,
            isPdf ? ['#1e3a8a', '#0f172a'] : ['#b45309', '#78350f'],
            isPdf ? 'document' : 'book'
          );
        }

        const safeFileName = sanitizeFileName(file.name);
        const safeTitle = sanitizeText(title, MAX_TITLE_LENGTH) || safeFileName.replace(/\.(pdf|epub)$/i, '');
        const safeAuthor = sanitizeText(author, MAX_AUTHOR_LENGTH) || 'Unknown Author';

        const newBook: Book = {
          id: bookId,
          sourceUri: `/Internal Storage/Books/${safeFileName}`,
          originalFileName: safeFileName,
          displayTitle: safeTitle,
          author: safeAuthor,
          format,
          coverUrl: sanitizeCoverUrl(coverUrl),
          libraryId: fallbackLibId,
          addedAt: new Date().toISOString(),
          isAvailable: true,
          fileSize: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
          pageCount,
          description: '',
        };

        if (onProgress) {
          const storePct = Math.round(((i + 0.8) / total) * 100);
          onProgress(storePct, file.name, `Saving to shelf (${i + 1}/${total})...`);
        }

        try {
          const initialProgress: ReadingProgress = {
            bookId: newBook.id,
            currentPage: 1,
            totalPages: pageCount,
            percentage: 0,
            updatedAt: new Date().toISOString(),
          };
          // Commit book metadata, binary, and initial progress atomically in one IndexedDB transaction
          const storeResult = await importBookAtomically(newBook, file, initialProgress);
          if (!storeResult.ok) {
            recordDiagnosticError({
              code: storeResult.isQuotaExceeded ? 'REV-IMP-003' : 'REV-IMP-004',
              module: 'Book Imports',
              operation: 'Import book atomically on mobile',
              technicalSummary: storeResult.error || 'Atomic mobile book import failed.',
            });
            showToast(
              'error',
              storeResult.isQuotaExceeded ? 'Storage Limit Reached' : 'Save Error',
              storeResult.error || `Could not save "${safeTitle}".`
            );
            continue;
          }

          batchNewBooks.push(newBook);
          batchProgressMap[newBook.id] = initialProgress;
          allExistingBooks.push(newBook);

          importedCount++;
          lastImportedBook = newBook;
        } catch (saveErr) {
          console.error('Error saving book on mobile:', saveErr);
          recordDiagnosticError({
            code: 'REV-IMP-004',
            module: 'Book Imports',
            operation: 'Save imported book on mobile',
            error: saveErr,
          });
          await deleteBook(bookId).catch(() => {});
          showToast(
            'error',
            'Import Failed',
            getReadableErrorMessage(saveErr, `Could not save "${safeTitle}" to IndexedDB.`)
          );
        }

        if (onProgress) {
          const endPct = Math.round(((i + 1) / total) * 100);
          onProgress(endPct, file.name, `Indexed ${file.name}`);
        }

        // Essential: yield to mobile browser event loop & GC between files
        await new Promise((resolve) => setTimeout(resolve, 80));
      }

      if (batchNewBooks.length > 0) {
        setBooks((prev) => [...batchNewBooks, ...prev.filter((b) => !batchNewBooks.some((nb) => nb.id === b.id))]);
        setProgressMap((prev) => ({ ...prev, ...batchProgressMap }));
        setRecentlySlidBookId(batchNewBooks[0].id);
        setTimeout(() => {
          setRecentlySlidBookId(null);
        }, 2800);

        await finalizeFirstRealBookIfNeeded();
        showToast(
          'success',
          hadSampleBooksBeforeImport ? 'Your Library Has Begun' : 'Books Added to Space',
          hadSampleBooksBeforeImport
            ? `Imported ${importedCount} book${importedCount > 1 ? 's' : ''} and cleared the sample demo books.`
            : `Imported ${importedCount} documents onto your shelf.`
        );
      }

      return { count: importedCount, lastBook: lastImportedBook };
    }

    for (let i = 0; i < total; i++) {
      const file = validFiles[i];
      const isPdf = file.name.toLowerCase().endsWith('.pdf');
      const format = isPdf ? 'pdf' : 'epub';

      if (onProgress) {
        const startPct = Math.round((i / total) * 100);
        onProgress(Math.max(startPct, 5), file.name, `Checking library index for ${file.name}...`);
      }

      // Extract clean heuristic metadata from filename as solid default
      const cleanFallback = cleanBookMetadataFromFilename(file.name);
      let title = total === 1 && options?.title ? options.title : cleanFallback.title;
      let author = total === 1 && options?.author ? options.author : cleanFallback.author;

      // 1. Initial duplicate check against filename and candidate title
      let duplicateBook = findDuplicateBook(allExistingBooks, {
        title,
        fileName: file.name,
      });

      if (duplicateBook) {
        // Pop message: "There's a book named "--" is already in the library"
        setDuplicatePopModal({
          isOpen: true,
          bookTitle: duplicateBook.displayTitle,
          existingBook: duplicateBook,
        });
        showToast(
          'warning',
          'Already in Library',
          `A book named "${duplicateBook.displayTitle}" is already in your library.`,
          5500,
          `dup-${duplicateBook.id}`
        );
        continue;
      }

      let pageCount = isPdf ? 1 : 10;
      let description = '';
      let coverUrl: string | undefined = total === 1 && options?.coverUrl ? options.coverUrl : undefined;

      let arrayBuffer: ArrayBuffer;
      try {
        arrayBuffer = await file.arrayBuffer();
      } catch (readErr) {
        console.error('Could not read selected file bytes:', file.name, readErr);
        recordDiagnosticError({
          code: 'REV-IMP-002',
          module: 'Book Imports',
          operation: 'Read bytes from selected book file',
          error: readErr,
        });
        showToast(
          'error',
          'File Read Error',
          `Could not read "${sanitizeFileName(file.name)}" from disk. Verify permissions and try again.`
        );
        continue;
      }

      const bookId = `book-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
      const fileBlob = new Blob([arrayBuffer], {
        type: isPdf ? 'application/pdf' : 'application/epub+zip',
      });

      if (onProgress) {
        const midPct = Math.round(((i + 0.4) / total) * 100);
        onProgress(midPct, file.name, 'Extracting metadata, cover & page count...');
      }

      // Parse metadata & exact pages directly from the real file
      try {
        if (isPdf) {
          const pdfData = await parsePDF(arrayBuffer.slice(0));
          pageCount = pdfData.pageCount || 1;
          if (!options?.title && isValidBookTitle(pdfData.title)) title = pdfData.title;
          if (!options?.author && isValidAuthorName(pdfData.author)) author = pdfData.author;
          if (!coverUrl && pdfData.coverUrl) coverUrl = pdfData.coverUrl;
          if (!coverUrl) {
            coverUrl = await extractAggressiveBookCover(file, true, title, new Uint8Array(arrayBuffer));
          }
        } else {
          const u8 = new Uint8Array(arrayBuffer);
          if (isValidZipBytes(u8)) {
            const epubData = await parseEPUB(arrayBuffer.slice(0));
            pageCount = epubData.pageCount || 10;
            if (!options?.title && isValidBookTitle(epubData.title)) title = epubData.title;
            if (!options?.author && isValidAuthorName(epubData.author)) author = epubData.author;
            if (!coverUrl && epubData.coverUrl) coverUrl = epubData.coverUrl;
            if (epubData.description) description = epubData.description;
          } else {
            console.warn('File has .epub extension but lacks ZIP central directory header:', file.name);
          }
          if (!coverUrl) {
            coverUrl = await extractAggressiveBookCover(file, false, title, u8);
          }
        }
      } catch (e) {
        console.warn('Metadata parsing fallback for file:', file.name, e);
      }

      // Secondary aggressive recovery attempt before SVG fallback
      if (!coverUrl) {
        coverUrl = await extractAggressiveBookCover(file, isPdf, title);
      }

      // Fallback SVG Cover if no embedded cover
      if (!coverUrl) {
        coverUrl = generateCoverSvg(
          title,
          author,
          isPdf ? ['#1e3a8a', '#0f172a'] : ['#b45309', '#78350f'],
          isPdf ? 'document' : 'book'
        );
      }

      const safeFileName = sanitizeFileName(file.name);
      const safeTitle = sanitizeText(title, MAX_TITLE_LENGTH) || safeFileName.replace(/\.(pdf|epub)$/i, '');
      const safeAuthor = sanitizeText(author, MAX_AUTHOR_LENGTH) || 'Unknown Author';

      const newBook: Book = {
        id: bookId,
        sourceUri: `/Internal Storage/Books/${safeFileName}`,
        originalFileName: safeFileName,
        displayTitle: safeTitle,
        author: safeAuthor,
        format,
        coverUrl: sanitizeCoverUrl(coverUrl),
        libraryId: fallbackLibId,
        addedAt: new Date().toISOString(),
        isAvailable: true,
        fileSize: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
        pageCount,
        description: sanitizeText(description, 2000),
      };

      if (onProgress) {
        const storePct = Math.round(((i + 0.8) / total) * 100);
        onProgress(storePct, file.name, 'Writing to IndexedDB storage...');
      }

      try {
        // Initialize progress record
        const initialProgress: ReadingProgress = {
          bookId: newBook.id,
          currentPage: 1,
          totalPages: pageCount,
          percentage: 0,
          updatedAt: new Date().toISOString(),
        };

        // Commit metadata, binary, and initial progress atomically in one IndexedDB transaction
        const storeResult = await importBookAtomically(newBook, fileBlob, initialProgress);
        if (!storeResult.ok) {
          recordDiagnosticError({
            code: storeResult.isQuotaExceeded ? 'REV-IMP-003' : 'REV-IMP-004',
            module: 'Book Imports',
            operation: 'Import book atomically into IndexedDB',
            technicalSummary: storeResult.error || 'Atomic book import failed.',
          });
          showToast(
            'error',
            storeResult.isQuotaExceeded ? 'Storage Limit Reached' : 'Save Error',
            storeResult.error || `Could not save "${safeTitle}" to local storage.`
          );
          continue;
        }

        // Immediately update React state so the book appears on Home & Library screens without delay!
        setBooks((prev) => [newBook, ...prev.filter((b) => b.id !== newBook.id)]);
        allExistingBooks.push(newBook);
        setProgressMap((prev) => ({ ...prev, [newBook.id]: initialProgress }));

        // Trigger subtle physics-based animation simulating book sliding onto the wooden shelf
        setRecentlySlidBookId(newBook.id);
        setTimeout(() => {
          setRecentlySlidBookId((prev) => (prev === newBook.id ? null : prev));
        }, 2800);

        importedCount++;
        lastImportedBook = newBook;
      } catch (saveErr) {
        console.error('Error saving book:', saveErr);
        recordDiagnosticError({
          code: 'REV-IMP-004',
          module: 'Book Imports',
          operation: 'Save imported book to IndexedDB',
          error: saveErr,
        });
        await deleteBook(bookId).catch(() => {});
        showToast(
          'error',
          'Import Failed',
          getReadableErrorMessage(saveErr, `Could not save "${safeTitle}" to IndexedDB.`)
        );
      }

      if (onProgress) {
        const endPct = Math.round(((i + 1) / total) * 100);
        onProgress(endPct, file.name, 'Indexed successfully');
      }
    }

    if (importedCount > 0) {
      await finalizeFirstRealBookIfNeeded();
      showToast(
        'success',
        hadSampleBooksBeforeImport ? 'Your Library Has Begun' : 'Book Added to REVERIE',
        hadSampleBooksBeforeImport
          ? `"${lastImportedBook?.displayTitle || 'Document'}" is now on your shelf. Sample demo books were cleared automatically.`
          : `"${lastImportedBook?.displayTitle || 'Document'}" is now in your library.`
      );
    }
    return { count: importedCount, lastBook: lastImportedBook };
  };

  // Handle Refresh / Rescan
  const handleRefreshLibrary = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    showToast('loading', 'Refreshing REVERIE', 'Syncing your library cache...', 4000, 'library-refresh');
    setTimeout(async () => {
      try {
        await reloadData();
        showToast('success', 'REVERIE Up to Date', 'All books and reading progress synced.', 4500, 'library-refresh');
      } catch (err) {
        showToast(
          'error',
          'Refresh Failed',
          getReadableErrorMessage(err, 'Could not refresh library cache.'),
          4500,
          'library-refresh'
        );
      } finally {
        setIsRefreshing(false);
      }
    }, 950);
  };

  // Handle Save Book Changes
  const handleSaveBook = async (updatedBook: Book) => {
    const existing = books.find((b) => b.id === updatedBook.id);
    const movedToDifferentLibrary = existing && existing.libraryId !== updatedBook.libraryId;

    const sanitizedBook: Book = {
      ...updatedBook,
      displayTitle: sanitizeText(updatedBook.displayTitle, MAX_TITLE_LENGTH) || existing?.displayTitle || 'Untitled',
      author: sanitizeText(updatedBook.author, MAX_AUTHOR_LENGTH) || 'Unknown Author',
      description: sanitizeText(updatedBook.description || '', 2000),
      coverUrl: sanitizeCoverUrl(updatedBook.coverUrl) || existing?.coverUrl,
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveBook(sanitizedBook);
      setBooks((prev) => prev.map((b) => (b.id === sanitizedBook.id ? sanitizedBook : b)));

      if (movedToDifferentLibrary) {
        // Trigger subtle physics-based animation simulating sliding onto the target shelf
        setRecentlySlidBookId(updatedBook.id);
        setTimeout(() => {
          setRecentlySlidBookId((prev) => (prev === updatedBook.id ? null : prev));
        }, 2800);

        const targetLib = libraries.find((l) => l.id === updatedBook.libraryId);
        showToast(
          'success',
          'Book Moved to Shelf',
          `"${updatedBook.displayTitle}" moved to ${targetLib?.name || 'library shelf'}.`,
          3500,
          'book-move'
        );
      } else {
        showToast('success', 'Book Updated', `"${updatedBook.displayTitle}" saved.`, 3500, 'book-update');
      }
    } catch (err) {
      console.error('Failed to save book changes:', err);
      recordDiagnosticError({
        code: 'REV-IDB-003',
        module: 'IndexedDB',
        operation: 'Update book metadata',
        error: err,
      });
      showToast('error', 'Save Failed', getReadableErrorMessage(err, 'Could not update book metadata.'));
    }
  };

  // Handle Remove Book from App Library
  const handleRemoveBook = (book: Book) => {
    setBookToDelete(book);
  };

  const handleConfirmDeleteBook = async (book: Book) => {
    try {
      const snapshotBook = { ...book };
      const snapshotFile = await getBookFile(book.id).catch(() => undefined);
      const snapshotProgress = progressMap[book.id];
      const snapshotBookmarks = bookmarks.filter((b) => b.bookId === book.id);
      const snapshotNotes = notes.filter((n) => n.bookId === book.id);

      await deleteBook(book.id);
      setBooks((prev) => prev.filter((b) => b.id !== book.id));
      setBookmarks((prev) => prev.filter((b) => b.bookId !== book.id));
      setNotes((prev) => prev.filter((n) => n.bookId !== book.id));
      setProgressMap((prev) => {
        const next = { ...prev };
        delete next[book.id];
        return next;
      });
      if (activeBook?.id === book.id) {
        setActiveBook(null);
      }
      if (bookDetailState?.book.id === book.id) {
        setBookDetailState(null);
      }

      let restored = false;
      showToast(
        'info',
        'Book Removed',
        `"${book.displayTitle}" removed from library.`,
        6500,
        `undo-book-${book.id}`,
        {
          label: 'Undo',
          onAction: async () => {
            if (restored) return;
            restored = true;
            try {
              await saveBook(snapshotBook);
              if (snapshotFile) {
                const fileRes = await storeBookFile(snapshotBook.id, snapshotFile);
                if (!fileRes.ok) {
                  throw new Error(fileRes.error || 'Could not restore book document file.');
                }
              }
              if (snapshotProgress) {
                await saveProgress(snapshotProgress);
              }
              for (const bm of snapshotBookmarks) {
                await saveBookmark(bm);
              }
              for (const n of snapshotNotes) {
                await saveBookNote(n);
              }
              await reloadData();
              showToast('success', 'Book Restored', `"${snapshotBook.displayTitle}" is back in your library.`);
            } catch (restoreErr) {
              console.error('Failed to restore deleted book:', restoreErr);
              showToast('error', 'Undo Failed', getReadableErrorMessage(restoreErr, 'Could not restore removed book.'));
            }
          },
        }
      );
    } catch (err) {
      console.error('Failed to delete book:', err);
      recordDiagnosticError({
        code: 'REV-IDB-005',
        module: 'IndexedDB',
        operation: 'Delete book from library',
        error: err,
      });
      showToast('error', 'Remove Failed', getReadableErrorMessage(err, 'Could not remove book from storage.'));
    }
  };

  // Handle Create/Save Library Space
  const handleSaveLibrary = async (lib: Library) => {
    try {
      await saveLibrary(lib);
      setLibraries((prev) => {
        const idx = prev.findIndex((l) => l.id === lib.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = lib;
          return copy;
        }
        return [...prev, lib];
      });
      showToast('success', 'Space Saved', `"${lib.name}" is ready.`);
    } catch (err) {
      console.error('Failed to save library space:', err);
      recordDiagnosticError({
        code: 'REV-IDB-003',
        module: 'IndexedDB',
        operation: 'Save library space',
        error: err,
      });
      showToast('error', 'Save Failed', getReadableErrorMessage(err, 'Could not save library space.'));
    }
  };

  // Handle Delete Library Space (with Undo snapshot)
  const handleConfirmDeleteLibrary = async (libraryId: string, fallbackLibraryId?: string) => {
    const targetFallback = fallbackLibraryId || libraries.find((l) => l.id !== libraryId)?.id || 'lib-fiction';
    const deletedLibrarySnapshot = libraries.find((l) => l.id === libraryId);
    const affectedBookIds = books.filter((b) => b.libraryId === libraryId).map((b) => b.id);

    try {
      await deleteLibrary(libraryId, targetFallback);
      await reloadData();
      setLibraryToDelete(null);

      let restored = false;
      showToast(
        'info',
        'Space Deleted',
        deletedLibrarySnapshot
          ? `"${deletedLibrarySnapshot.name}" removed; books moved safely.`
          : 'Books moved to fallback shelf.',
        6500,
        `undo-lib-${libraryId}`,
        deletedLibrarySnapshot
          ? {
              label: 'Undo',
              onAction: async () => {
                if (restored) return;
                restored = true;
                try {
                  await saveLibrary(deletedLibrarySnapshot);
                  if (affectedBookIds.length > 0) {
                    const currentBooks = await getAllBooks();
                    for (const bk of currentBooks) {
                      if (affectedBookIds.includes(bk.id)) {
                        await saveBook({ ...bk, libraryId: deletedLibrarySnapshot.id });
                      }
                    }
                  }
                  await reloadData();
                  showToast(
                    'success',
                    'Space Restored',
                    `"${deletedLibrarySnapshot.name}" and its collection were restored.`
                  );
                } catch (restoreErr) {
                  console.error('Failed to restore deleted space:', restoreErr);
                  showToast('error', 'Undo Failed', getReadableErrorMessage(restoreErr, 'Could not restore library space.'));
                }
              },
            }
          : undefined
      );
    } catch (err) {
      console.error('Failed to delete library space:', err);
      recordDiagnosticError({
        code: 'REV-IDB-005',
        module: 'IndexedDB',
        operation: 'Delete library space',
        error: err,
      });
      showToast('error', 'Delete Failed', getReadableErrorMessage(err, 'Could not delete library space.'));
    }
  };

  // Handle Profile Updates
  const handleUpdateProfile = async (newProfile: UserProfile) => {
    if (!settings) return;
    const prevSettings = settings;
    const updatedSettings: UserSettings = {
      ...settings,
      updatedAt: new Date().toISOString(),
      profile: {
        ...newProfile,
        profileId: newProfile.profileId || settings.profile?.profileId,
      },
    };
    setSettings(updatedSettings);
    try {
      await saveUserSettings(updatedSettings);
      showToast('success', 'Profile Saved', 'Your reader profile has been updated.');
    } catch (err) {
      console.error('Failed to update profile:', err);
      setSettings(prevSettings);
      recordDiagnosticError({
        code: 'REV-IDB-003',
        module: 'IndexedDB',
        operation: 'Update reader profile',
        error: err,
      });
      showToast('error', 'Profile Save Failed', getReadableErrorMessage(err, 'Could not save profile changes.'));
    }
  };

  // Handle Reset Database
  const handleResetDatabase = async () => {
    try {
      await resetDatabaseToDefaults();
      storageManager.clearDailyAppUsage();
      dailyUsageRef.current = {};
      setDailyAppUsage({});
      safeStorageSet('local', 'reverie_streak_celebrated_date', '');
      storageManager.clearStreakFreezeState();
      const emptyFreeze = { ...DEFAULT_STREAK_FREEZE_STATE };
      streakFreezeRef.current = emptyFreeze;
      setStreakFreezeState(emptyFreeze);
      await reloadData();
      showToast('info', 'Database Reset', 'REVERIE restored to initial defaults.');
    } catch (err) {
      console.error('Failed to reset database:', err);
      recordDiagnosticError({
        code: 'REV-IDB-006',
        module: 'IndexedDB',
        operation: 'Reset local database to defaults',
        error: err,
      });
      showToast('error', 'Reset Failed', getReadableErrorMessage(err, 'Could not reset local database.'));
    }
  };

  // Weekend Spin & Streak Freeze Handlers
  const todayLocalKey = toLocalDateKey(new Date());
  const isWeekendSpinDay = isWeekendDate(new Date());
  const canSpinWeekendToday = hasUnclaimedWeekendSpin(streakFreezeState, new Date());

  const handleWinFreezeTokens = useCallback(
    (wonTokens: number, slotLabel: string) => {
      const dateKey = toLocalDateKey(new Date());
      const nowIso = new Date().toISOString();
      const prev = streakFreezeRef.current;
      const next: StreakFreezeState = {
        tokens: prev.tokens + wonTokens,
        frozenDates: prev.frozenDates,
        claimedSpinDates: Array.from(new Set([...prev.claimedSpinDates, dateKey])).sort(),
        spinHistory: [
          ...(prev.spinHistory || []),
          { date: dateKey, rewardTokens: wonTokens, wonAt: nowIso },
        ].slice(-30),
        updatedAt: nowIso,
      };
      streakFreezeRef.current = next;
      setStreakFreezeState(next);
      storageManager.saveStreakFreezeState(next);
      showToast(
        'success',
        `+${wonTokens} ${slotLabel}${wonTokens > 1 ? 's' : ''} Won!`,
        'Added to your Streak Freeze inventory. Tap any missed day on the Streak Calendar to use it.',
        5500
      );
    },
    [showToast]
  );

  const handleUseStreakFreeze = useCallback(
    (dateKey: string) => {
      const prev = streakFreezeRef.current;
      if (prev.tokens <= 0 || prev.frozenDates.includes(dateKey)) {
        return;
      }
      const next: StreakFreezeState = {
        ...prev,
        tokens: Math.max(0, prev.tokens - 1),
        frozenDates: Array.from(new Set([...prev.frozenDates, dateKey])).sort(),
        updatedAt: new Date().toISOString(),
      };
      streakFreezeRef.current = next;
      storageManager.saveStreakFreezeState(next);
      setStreakFreezeState(next);

      showToast(
        'success',
        'Streak Protected!',
        `Used 1 Streak Freeze on ${dateKey}. Your streak continuity stays intact.`,
        4500
      );
    },
    [showToast]
  );

  const handleGrantAdminFreezeTokens = useCallback(
    (grantTokens: number) => {
      const safeGrant = Math.max(0, Math.floor(grantTokens));
      if (safeGrant <= 0) return;
      const nowIso = new Date().toISOString();
      const prev = streakFreezeRef.current;
      const next: StreakFreezeState = {
        ...prev,
        tokens: prev.tokens + safeGrant,
        updatedAt: nowIso,
      };
      streakFreezeRef.current = next;
      storageManager.saveStreakFreezeState(next);
      setStreakFreezeState(next);
      showToast(
        'success',
        `+${safeGrant} Streak Freeze Tokens`,
        'Added to your Freeze balance and saved for backup export.',
        4500
      );
    },
    [showToast]
  );

  // Compute Bookmark counts per book
  const bookmarkCounts = useMemo(() => {
    return bookmarks.reduce((acc, bm) => {
      acc[bm.bookId] = (acc[bm.bookId] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
  }, [bookmarks]);

  // Compute Today's Reading Stats & 2-Minute Qualified Active Streak (including Frozen Days)
  const { todaySessions, todayMinutes, todayPages, currentStreak, dailyActivitySeconds } = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    const todaysList = sessions.filter((s) => getSessionDateKey(s) === todayKey);
    const sec = todaysList.reduce((acc, s) => acc + (s.durationSeconds || 0), 0);
    const mins = Math.floor(sec / 60);
    const pgs = todaysList.reduce((acc, s) => acc + (s.pagesRead || 0), 0);

    const activityMap = buildDailyActivityMap(sessions, dailyAppUsage);
    const streak = computeActiveStreak(
      activityMap,
      todayKey,
      STREAK_MIN_SECONDS,
      streakFreezeState.frozenDates
    );

    return {
      todaySessions: todaysList,
      todayMinutes: mins,
      todayPages: pgs,
      currentStreak: streak,
      dailyActivitySeconds: activityMap,
    };
  }, [sessions, dailyAppUsage, streakFreezeState.frozenDates]);

  const recentBook = useMemo(() => books[0], [books]);
  const recentProgress = useMemo(
    () => (recentBook ? progressMap[recentBook.id] : undefined),
    [recentBook, progressMap]
  );

  // Detect whether bundled sample demo books are currently active
  const hasSampleBooks = useMemo(
    () => books.some((b) => isSampleBookId(b.id)),
    [books]
  );

  const isProfileIncomplete = Boolean(settings && !settings.profile?.profileSetupCompleted);

  const handleClearSampleBooks = useCallback(async () => {
    try {
      const result = await clearSampleDataFromDatabase();
      await reloadData();
      showToast(
        'success',
        'Sample Books Cleared',
        result.removedBooksCount > 0
          ? `Removed ${result.removedBooksCount} demo book${result.removedBooksCount > 1 ? 's' : ''}. Your shelf is ready for your first book.`
          : 'Your library is clean and ready for your books.'
      );
    } catch (err) {
      showToast(
        'error',
        'Clear Failed',
        getReadableErrorMessage(err, 'Could not clear sample books right now.')
      );
    }
  }, [reloadData, showToast]);

  // Live snapshot ref for local-only reading reminders & evening daily goal nudges
  const localNotifRuntimeRef = useRef({
    settings,
    todayMinutes,
    todayPages,
    currentStreak,
    activeBook,
    recentBook,
    showToast,
    handleOpenBook,
  });
  localNotifRuntimeRef.current = {
    settings,
    todayMinutes,
    todayPages,
    currentStreak,
    activeBook,
    recentBook,
    showToast,
    handleOpenBook,
  };

  // Preload & decode REVERIE notification chime for instant zero-lag playback
  useEffect(() => {
    if (!isDbReady) return;
    preloadNotificationSound();
  }, [isDbReady]);

  useEffect(() => {
    if (!isDbReady || !settings) return;

    const notifCfg = {
      ...DEFAULT_LOCAL_NOTIFICATION_SETTINGS,
      ...(settings.notifications || {}),
    };
    const dailyGoalCfg = settings.dailyGoal || { type: 'minutes' as const, target: 30, enabled: true };
    const anyReminderActive =
      notifCfg.dailyReminderEnabled || (notifCfg.eveningGoalNudgeEnabled && dailyGoalCfg.enabled);

    if (!anyReminderActive) return;

    const runCheck = () => {
      const ctx = localNotifRuntimeRef.current;
      if (!ctx.settings) return;

      const activeNotifCfg = {
        ...DEFAULT_LOCAL_NOTIFICATION_SETTINGS,
        ...(ctx.settings.notifications || {}),
      };
      const dueItems = evaluateDueLocalNotifications({
        notificationSettings: activeNotifCfg,
        dailyGoal: ctx.settings.dailyGoal || { type: 'minutes', target: 30, enabled: true },
        todayMinutes: ctx.todayMinutes,
        todayPages: ctx.todayPages,
        currentStreak: ctx.currentStreak,
        isReadingActive: Boolean(ctx.activeBook),
        recentBookTitle: ctx.recentBook?.displayTitle,
      });

      if (dueItems.length === 0) return;

      // Play REVERIE's notification sound immediately alongside UI alerts (no async SW lag)
      if (activeNotifCfg.useInAppNotifications || activeNotifCfg.useBrowserNotifications) {
        playNotificationSound();
      }

      for (const item of dueItems) {
        if (activeNotifCfg.useInAppNotifications) {
          const targetBook = ctx.recentBook;
          ctx.showToast(
            'info',
            item.title,
            item.body,
            9000,
            `local-notif-${item.kind}`,
            targetBook && !ctx.activeBook
              ? {
                  label: 'Read Now',
                  onAction: () => {
                    void ctx.handleOpenBook(targetBook);
                  },
                }
              : undefined
          );
        }

        if (activeNotifCfg.useBrowserNotifications && getBrowserNotificationPermission() === 'granted') {
          void deliverBrowserNotification({
            title: item.title,
            body: item.body,
            tag: item.tag,
            data: { kind: item.kind, bookId: ctx.recentBook?.id },
          });
        }
      }
    };

    // Check immediately on mount, preference update, or app foregrounding
    runCheck();

    const timers: number[] = [];
    const todayKey = toLocalDateKey(new Date());

    if (notifCfg.dailyReminderEnabled) {
      const timeStr = normalizeTimeHHMM(
        notifCfg.dailyReminderTime,
        DEFAULT_LOCAL_NOTIFICATION_SETTINGS.dailyReminderTime
      );
      const ms = getMsUntilNextOccurrence(
        timeStr,
        hasNotificationFiredToday('daily-reminder', todayKey)
      );
      timers.push(window.setTimeout(runCheck, ms));
    }

    if (notifCfg.eveningGoalNudgeEnabled && dailyGoalCfg.enabled) {
      const timeStr = normalizeTimeHHMM(
        notifCfg.eveningGoalNudgeTime,
        DEFAULT_LOCAL_NOTIFICATION_SETTINGS.eveningGoalNudgeTime
      );
      const ms = getMsUntilNextOccurrence(
        timeStr,
        hasNotificationFiredToday('evening-goal-nudge', todayKey)
      );
      timers.push(window.setTimeout(runCheck, ms));
    }

    const intervalId = window.setInterval(runCheck, 5000);

    const handleWakeCheck = () => {
      if (document.visibilityState === 'visible') {
        void runCheck();
      }
    };
    const handleFocusCheck = () => {
      void runCheck();
    };

    document.addEventListener('visibilitychange', handleWakeCheck);
    window.addEventListener('focus', handleFocusCheck);

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleWakeCheck);
      window.removeEventListener('focus', handleFocusCheck);
    };
  }, [
    isDbReady,
    settings?.notifications?.dailyReminderEnabled,
    settings?.notifications?.dailyReminderTime,
    settings?.notifications?.eveningGoalNudgeEnabled,
    settings?.notifications?.eveningGoalNudgeTime,
    settings?.notifications?.useBrowserNotifications,
    settings?.notifications?.useInAppNotifications,
    settings?.dailyGoal?.enabled,
    settings?.dailyGoal?.type,
    settings?.dailyGoal?.target,
  ]);

  // Weekend Streak Faded Wheel Push + In-App Pop Notification (strictly Sat & Sun when unclaimed)
  useEffect(() => {
    if (!isDbReady || activeBook || !isWeekendSpinDay || !canSpinWeekendToday) return;
    if (hasSeenWeekendSpinNotification(todayLocalKey)) return;

    const timerId = window.setTimeout(() => {
      markWeekendSpinNotificationSeen(todayLocalKey);
      const copy = getNextWeekendNotification();
      const useInApp = settings?.notifications?.useInAppNotifications !== false;
      const useBrowserPush = settings?.notifications?.useBrowserNotifications !== false;

      if (useInApp || useBrowserPush) {
        playNotificationSound();
      }

      if (useInApp) {
        showToast(
          'info',
          copy.title,
          copy.body,
          9500,
          `weekend-spin-${todayLocalKey}`,
          {
            label: 'Spin Now',
            onAction: () => {
              handleSetCurrentTab('stats');
              setShowWeekendSpinWheel(true);
            },
          }
        );
      }

      if (useBrowserPush && getBrowserNotificationPermission() === 'granted') {
        void deliverBrowserNotification({
          title: copy.title,
          body: copy.body,
          tag: `reverie-weekend-spin-${todayLocalKey}`,
          data: { kind: 'weekend-streak-spin', date: todayLocalKey },
        });
      }
    }, 1200);

    return () => window.clearTimeout(timerId);
  }, [
    isDbReady,
    activeBook,
    isWeekendSpinDay,
    canSpinWeekendToday,
    todayLocalKey,
    settings?.notifications?.useInAppNotifications,
    settings?.notifications?.useBrowserNotifications,
    showToast,
    handleSetCurrentTab,
  ]);

  if (!isDbReady || !settings) {
    if (dbInitError) {
      return (
        <div className="min-h-dvh bg-[#070709] flex flex-col items-center justify-center p-6 text-[#f4f4f5] font-sans select-none">
          <FriendlyErrorCard
            code="REV-IDB-001"
            title="Library Storage Unavailable"
            explanation={dbInitError}
            module="IndexedDB"
            operation="Open REVERIE library database"
            technicalSummary={dbInitError}
            diagnosticEntry={dbInitDiagEntry}
            onRetry={() => {
              setDbInitError(null);
              reloadData().catch(() => {});
            }}
            retryLabel="Retry"
            onContinue={handleResetDatabase}
            continueLabel="Reset Index"
          />
        </div>
      );
    }

    return (
      <div className="min-h-dvh bg-[#FAF6F2] dark:bg-[#171321] flex flex-col items-center justify-center p-6 text-[#231A26] dark:text-[#F6F2FA] font-sans select-none">
        <div className="relative flex flex-col items-center space-y-6 animate-in fade-in zoom-in-95 duration-700">
          {/* Master Reverie Icon */}
          <ReverieLogo size={84} variant="icon" className="shadow-2xl border border-[#6D28D9]/25 dark:border-[#C084FC]/30 relative z-10" />

          <div className="text-center space-y-1 relative z-10">
            <h1 className="font-display font-bold text-2xl sm:text-3xl tracking-widest uppercase">
              Reverie
            </h1>
            <p className="text-[11px] uppercase tracking-widest text-[#C2410C] dark:text-[#FB923C] font-bold">
              Personal Digital Library
            </p>
          </div>

          <PaperCubeLoader label="Opening REVERIE library..." className="mt-1" />

          <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] italic font-serif">
            A private universe where your books live...
          </p>
        </div>
      </div>
    );
  }

  const celebrationOverlayNode = (
    <StreakCelebrationOverlay
      celebration={streakCelebration}
      onComplete={(completedId) => {
        setStreakCelebration((prev) => (prev?.id === completedId ? null : prev));
      }}
    />
  );

  // Active Reading Room Mode
  if (activeBook) {
    const activeProgress = progressMap[activeBook.id];
    const activeBookmarks = bookmarks.filter((b) => b.bookId === activeBook.id);
    const activeNotes = notes.filter((n) => n.bookId === activeBook.id);
    const assignedLib = libraries.find((l) => l.id === activeBook.libraryId);

    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        {celebrationOverlayNode}
        <ErrorBoundary
          module="PDF/EPUB Reader"
          errorCode="REV-RDR-007"
          operation={`Render reading room (${activeBook.format.toUpperCase()})`}
          resetKey={activeBook.id}
          title="Reading Room Encountered an Error"
          explanation="This book view paused to protect the rest of your library. Your saved books, bookmarks, notes, and reading history remain safe."
          continueLabel="Continue Using REVERIE"
          onContinue={() => setActiveBook(null)}
        >
          <ReadingRoom
            book={activeBook}
            themeId={assignedLib?.themeId || 'british-library'}
            progress={activeProgress}
            bookmarks={activeBookmarks}
            notes={activeNotes}
            fileBuffer={activeFileBuffer}
            defaultFontSize={settings.fontSize || 18}
            defaultFontFamily={settings.fontFamily || 'Newsreader'}
            defaultSoundscape={settings.ambientSoundscape || 'off'}
            defaultSoundscapeVolume={settings.ambientVolume ?? 0.45}
            dailyGoal={settings.dailyGoal}
            todayMinutes={todayMinutes}
            todayPages={todayPages}
            todaySessions={todaySessions}
            onUpdateTypographyPreferences={(sz, ff) => {
              const updated: UserSettings = {
                ...settings,
                fontSize: sz,
                fontFamily: ff,
              };
              setSettings(updated);
              saveUserSettings(updated).catch((err) => {
                console.warn('Could not save typography preferences:', err);
              });
            }}
            onUpdateSoundscapePreferences={(soundId, vol) => {
              const updated: UserSettings = {
                ...settings,
                ambientSoundscape: soundId,
                ambientVolume: vol,
              };
              setSettings(updated);
              saveUserSettings(updated).catch((err) => {
                console.warn('Could not save soundscape preference:', err);
              });
            }}
            onBackToLibrary={() => {
              if (typeof window !== 'undefined' && historyDepthRef.current > 0) {
                window.history.back();
              } else {
                setActiveBook(null);
              }
            }}
            onUpdateProgress={handleUpdateProgress}
            onAddBookmark={handleAddBookmark}
            onDeleteBookmark={handleDeleteBookmark}
            onAddNote={handleAddNote}
            onDeleteNote={handleDeleteNote}
            onUpdateNote={handleUpdateNote}
            onRemoveBook={handleRemoveBook}
            onRecordSession={handleRecordSession}
            onShowToast={showToast}
            onFileAttached={(bookId, buffer) => {
              if (activeBook?.id === bookId) {
                setActiveFileBuffer(buffer);
              }
            }}
          />
        </ErrorBoundary>
        {bookToDelete && (
          <DeleteBookModal
            book={bookToDelete}
            onClose={() => setBookToDelete(null)}
            onConfirmDelete={handleConfirmDeleteBook}
          />
        )}
      </>
    );
  }

  return (
    <div className="min-h-dvh bg-[#f4efe8] dark:bg-[#070709] text-[#2c241d] dark:text-[#F4F4F5] flex flex-col md:flex-row font-sans-ui selection:bg-[#d97706]/20 overflow-x-clip">
      {/* Toast Notification Container & Celebratory Confetti Overlay */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      {celebrationOverlayNode}

      {/* Left Sidebar / Bottom Dock Navigation */}
      <Navigation
        currentTab={currentTab}
        setCurrentTab={handleSetCurrentTab}
        libraries={libraries}
        selectedLibraryId={selectedLibraryFilterId}
        onSelectLibrary={(libId) => {
          const alreadyOnLibrary = currentTab === 'library';
          setSelectedLibraryFilterId(libId);
          safeStorageSet('session', 'reverie_selected_space_filter', libId);
          safeStorageSet('session', 'reverie_selected_space_id', libId);
          if (alreadyOnLibrary) {
            scrollWorkspaceToTop('smooth');
          } else {
            handleSetCurrentTab('library');
          }
        }}
        recentBook={recentBook}
        recentProgress={recentProgress}
        onOpenBook={handleOpenBook}
        isDarkMode={isDarkMode}
        onToggleDarkMode={handleToggleDarkMode}
        hasStatsNotificationDot={canSpinWeekendToday}
      />

      {/* Main Workspace Frame */}
      <div
        className={`flex-1 min-w-0 pb-28 md:pb-8 max-w-full overflow-x-clip ${
          currentTab === 'home' ? 'p-0' : 'p-4 sm:p-6 md:p-8 space-y-6'
        }`}
      >
        <ErrorBoundary
          inline
          module="UI Boundary"
          errorCode="REV-UIB-001"
          operation={`Render ${currentTab} view`}
          resetKey={currentTab}
          title="This View Hit an Unexpected Issue"
          explanation="This tab paused safely to protect the rest of REVERIE. Your books, reading stats, and local backups remain intact."
          continueLabel="Return to Home"
          onContinue={() => handleSetCurrentTab('home')}
        >
        {currentTab === 'home' ? (
          <div className="w-full">
            <HomeView
              books={books}
              libraries={libraries}
              progressMap={progressMap}
              bookmarkCounts={bookmarkCounts}
              dailyGoal={settings?.dailyGoal || { type: 'minutes', target: 30, enabled: true }}
              todayMinutes={todayMinutes}
              todayPages={todayPages}
              currentStreak={currentStreak}
              isRefreshing={isRefreshing}
              isDarkMode={isDarkMode}
              onRefreshLibrary={handleRefreshLibrary}
              onToggleDarkMode={handleToggleDarkMode}
              glassStyle={settings?.glassStyle || 'clear'}
              homeBanner={settings?.homeBanner}
              profile={settings?.profile}
              onNavigateToProfile={() => handleSetCurrentTab('profile')}
              onOpenBook={handleOpenBook}
              onEditCover={(bk) => setBookDetailState({ book: bk, mode: 'cover' })}
              onRename={(bk) => setBookDetailState({ book: bk, mode: 'rename' })}
              onMoveLibrary={(bk) => setBookDetailState({ book: bk, mode: 'move' })}
              onViewDetails={(bk) => setBookDetailState({ book: bk, mode: 'details' })}
              onRemove={handleRemoveBook}
              onCreateLibrary={() => {
                setLibraryToEdit(undefined);
                setShowCreateLibrary(true);
              }}
              onNavigateToLibrary={(libId) => {
                setSelectedLibraryFilterId(libId || null);
                handleSetCurrentTab('library');
              }}
              onNavigateToSettings={() => handleSetCurrentTab('settings')}
              onNavigateToBackupRecovery={handleNavigateToBackupRecovery}
              showProfileDot={isProfileIncomplete}
              hasSampleBooks={hasSampleBooks}
              onClearSampleBooks={handleClearSampleBooks}
              recentlySlidBookId={recentlySlidBookId}
              onImportFiles={handleImportBookFiles}
            />
          </div>
        ) : (
        <AnimatePresence initial={false} mode="sync">
          <motion.div
            key={currentTab}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: 0.08,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="w-full max-w-6xl mx-auto"
          >
            {/* Top-Left Back Navigation on secondary tabs (Profile & Statistics sub-views render their own integrated Back button) */}
            {currentTab !== 'profile' && !(currentTab === 'stats' && statsSubView !== 'overview') && (
              <div className="mb-3 px-0.5 flex items-center">
                <AppBackButton label="Back" onClick={handleNavigateBack} />
              </div>
            )}

            {/* View Routing */}

            {currentTab === 'library' && (
              <LibraryView
                books={books}
                libraries={libraries}
                progressMap={progressMap}
                bookmarkCounts={bookmarkCounts}
                onOpenBook={handleOpenBook}
                onEditCover={(bk) => setBookDetailState({ book: bk, mode: 'cover' })}
                onRename={(bk) => setBookDetailState({ book: bk, mode: 'rename' })}
                onMoveLibrary={(bk) => setBookDetailState({ book: bk, mode: 'move' })}
                onViewDetails={(bk) => setBookDetailState({ book: bk, mode: 'details' })}
                onRemove={handleRemoveBook}
                onCreateLibrary={() => {
                  setLibraryToEdit(undefined);
                  setShowCreateLibrary(true);
                }}
                onOpenDirectoryPicker={(targetLibId) => {
                  setDirectoryPickerTargetLibId(targetLibId);
                  setShowDirectoryPicker(true);
                }}
                onEditLibrary={(lib) => {
                  setLibraryToEdit(lib);
                  setShowCreateLibrary(true);
                }}
                onDeleteLibrary={(lib) => setLibraryToDelete(lib)}
                selectedLibraryId={selectedLibraryFilterId}
                recentlySlidBookId={recentlySlidBookId}
                hasSampleBooks={hasSampleBooks}
                onClearSampleBooks={handleClearSampleBooks}
                onImportFiles={handleImportBookFiles}
              />
            )}

            {currentTab === 'search' && (
              <SearchView
                books={books}
                libraries={libraries}
                progressMap={progressMap}
                bookmarkCounts={bookmarkCounts}
                initialQuery={searchQuery}
                onOpenBook={handleOpenBook}
                onEditCover={(bk) => setBookDetailState({ book: bk, mode: 'cover' })}
                onRename={(bk) => setBookDetailState({ book: bk, mode: 'rename' })}
                onMoveLibrary={(bk) => setBookDetailState({ book: bk, mode: 'move' })}
                onViewDetails={(bk) => setBookDetailState({ book: bk, mode: 'details' })}
                onRemove={handleRemoveBook}
              />
            )}

            {currentTab === 'stats' && (
              <StatisticsView
                books={books}
                libraries={libraries}
                progressMap={progressMap}
                sessions={sessions}
                dailyGoal={settings?.dailyGoal || { type: 'minutes', target: 30, enabled: true }}
                dailyActivitySeconds={dailyActivitySeconds}
                activeStreak={currentStreak}
                streakFreezeState={streakFreezeState}
                isWeekendSpinDay={isWeekendSpinDay}
                canSpinWeekendToday={canSpinWeekendToday}
                isSpinModalOpen={showWeekendSpinWheel}
                onOpenSpinModal={() => setShowWeekendSpinWheel(true)}
                onCloseSpinModal={() => setShowWeekendSpinWheel(false)}
                onWinFreezeTokens={handleWinFreezeTokens}
                onUseStreakFreeze={handleUseStreakFreeze}
                onGrantFreezeTokens={handleGrantAdminFreezeTokens}
                onOpenBook={handleOpenBook}
                onDeleteSession={handleDeleteSession}
                onNavigateToArchive={handleNavigateToProfileArchive}
                activeSubView={statsSubView}
                onChangeSubView={handleChangeStatsSubView}
              />
            )}

            {currentTab === 'profile' && (
              <ProfileView
                profile={
                  settings.profile || {
                    name: 'Reader',
                    bio: 'Exploring timeless literature, philosophy, and classical manuscripts.',
                    favoriteGenres: ['Fiction & Literature', 'Philosophy', 'Dystopian', 'Self Growth'],
                    avatarIcon: 'owl',
                    joinedDate: formatMemberSince(null, null),
                  }
                }
                books={books}
                sessions={sessions}
                progressMap={progressMap}
                notes={notes}
                dailyGoal={settings?.dailyGoal || { type: 'minutes', target: 30, enabled: true }}
                bookmarkCount={bookmarks.length}
                activeStreak={currentStreak}
                onUpdateProfile={handleUpdateProfile}
                onNavigateToTab={handleSetCurrentTab}
                onNavigateBack={handleNavigateBack}
                onOpenBook={handleOpenBook}
                onRestartBook={handleRestartBook}
                onSaveBookReflection={handleSaveBookReflection}
                highlightArchiveToken={highlightArchiveToken}
                onConsumeHighlightArchive={handleConsumeHighlightArchive}
                onBackupDownloaded={(info) => setBackupSavedModalInfo(info)}
                onShowToast={showToast}
              />
            )}

            {currentTab === 'settings' && (
              <SettingsView
                settings={settings}
                books={books}
                libraries={libraries}
                sessions={sessions}
                notes={notes}
                onSaveSettings={(s) => {
                  setSettings(s);
                  saveUserSettings(s).catch((err) => {
                    showToast('error', 'Settings Error', getReadableErrorMessage(err, 'Could not persist settings.'));
                  });
                }}
                onOpenDirectoryPicker={() => setShowDirectoryPicker(true)}
                onRefreshLibrary={handleRefreshLibrary}
                onResetDatabase={handleResetDatabase}
                onImportFiles={handleImportBookFiles}
                onOpenBook={handleOpenBook}
                onNavigateToLibrary={(libId) => {
                  setSelectedLibraryFilterId(libId || null);
                  handleSetCurrentTab('library');
                }}
                isRefreshing={isRefreshing}
                isDarkMode={isDarkMode}
                onToggleDarkMode={handleToggleDarkMode}
                onSettingsBackupClicked={handleDismissBackupSuggestionFromSettings}
                onOpenRecoverySetup={() => setShowRecoverySetup(true)}
                onOpenRestoreBackup={() => setShowRestoreBackup(true)}
                onOpenTutorial={() => setShowOnboardingTutorial(true)}
                highlightRecoveryBackupToken={highlightRecoveryBackupToken}
                onConsumeHighlightRecoveryBackup={handleConsumeHighlightRecoveryBackup}
                onBackupDownloaded={(info) => setBackupSavedModalInfo(info)}
                onRestoreFromNightly={handleRestoreComplete}
                onShowToast={showToast}
              />
            )}
          </motion.div>
        </AnimatePresence>
        )}
        </ErrorBoundary>
      </div>

      {/* Modals */}
      {bookDetailState && (
        <BookDetailModal
          book={bookDetailState.book}
          libraries={libraries}
          notes={notes.filter((n) => n.bookId === bookDetailState.book.id)}
          mode={bookDetailState.mode}
          onClose={() => setBookDetailState(null)}
          onSaveBook={handleSaveBook}
          onOpenBook={handleOpenBook}
          onRemoveBook={handleRemoveBook}
          onDeleteNote={handleDeleteNote}
          onShowToast={showToast}
        />
      )}

      {bookToDelete && (
        <DeleteBookModal
          book={bookToDelete}
          onClose={() => setBookToDelete(null)}
          onConfirmDelete={handleConfirmDeleteBook}
        />
      )}

      {libraryToDelete && (
        <DeleteLibraryModal
          library={libraryToDelete}
          libraries={libraries}
          books={books}
          onClose={() => setLibraryToDelete(null)}
          onConfirmDelete={handleConfirmDeleteLibrary}
        />
      )}

      {showCreateLibrary && (
        <CreateLibraryModal
          libraryToEdit={libraryToEdit}
          onClose={() => setShowCreateLibrary(false)}
          onSave={handleSaveLibrary}
        />
      )}

      {showDirectoryPicker && (
        <DirectoryPickerModal
          settings={settings}
          libraries={libraries}
          books={books}
          onClose={() => {
            setShowDirectoryPicker(false);
            setDirectoryPickerTargetLibId(undefined);
          }}
          onSaveSettings={(s) => {
            setSettings(s);
            saveUserSettings(s)
              .then(() => {
                showToast('success', 'Folders Updated', 'Permitted storage directories saved.');
              })
              .catch((err) => {
                showToast('error', 'Settings Error', getReadableErrorMessage(err, 'Could not persist folder settings.'));
              });
          }}
          onImportBookFiles={async (files, options, onProgress) => {
            const res = await handleImportBookFiles(
              files,
              {
                libraryId: options?.libraryId || directoryPickerTargetLibId,
              },
              onProgress
            );
            return res;
          }}
          onNavigateToLibrary={(libId) => {
            setSelectedLibraryFilterId(libId || null);
            safeStorageSet('session', 'reverie_selected_space_id', libId || '');
            safeStorageSet('session', 'reverie_selected_space_filter', libId || '');
            handleSetCurrentTab('library');
          }}
        />
      )}

      {/* Duplicate Book Pop Message Modal */}
      <DuplicateBookModal
        isOpen={duplicatePopModal.isOpen}
        bookTitle={duplicatePopModal.bookTitle}
        existingBook={duplicatePopModal.existingBook}
        libraries={libraries}
        onClose={() => setDuplicatePopModal({ isOpen: false, bookTitle: '' })}
        onOpenBook={handleOpenBook}
        onNavigateToLibrary={(libId) => {
          setSelectedLibraryFilterId(libId);
          handleSetCurrentTab('library');
        }}
      />
      {/* First-Time & Settings Recovery Setup Modal */}
      <RecoverySetupModal
        isOpen={showRecoverySetup}
        onClose={() => {
          setShowRecoverySetup(false);
          setStartupDetectedBackup(null);
          const openedRestore = recoveryClosedForRestoreRef.current;
          recoveryClosedForRestoreRef.current = false;
          if (!openedRestore && !showRestoreBackup && shouldPromptNewUserProfileRef.current) {
            shouldPromptNewUserProfileRef.current = false;
            window.setTimeout(() => {
              if (!recoveryClosedForRestoreRef.current) {
                setShowProfileSetup(true);
              }
            }, 180);
          }
        }}
        initialDetectedBackup={startupDetectedBackup}
        onOpenRestoreBackup={(preloaded) => {
          recoveryClosedForRestoreRef.current = true;
          shouldPromptNewUserProfileRef.current = false;
          shouldPromptTutorialRef.current = false;
          safeStorageSet('local', ONBOARDING_TUTORIAL_STORAGE_KEY, 'true');
          setShowProfileSetup(false);
          setShowOnboardingTutorial(false);
          setPreloadedRestoreLookup(preloaded || null);
          setShowRestoreBackup(true);
        }}
        onBackupDownloaded={(info) => setBackupSavedModalInfo(info)}
        onShowToast={showToast}
      />

      {/* New-User Profile Setup Modal (only runs after Local Library Protection closes without restoring) */}
      <ProfileSetupModal
        isOpen={showProfileSetup}
        existingProfile={settings.profile}
        onComplete={async (newProfile) => {
          const updatedSettings: UserSettings = {
            ...settings,
            updatedAt: new Date().toISOString(),
            profile: {
              ...newProfile,
              profileId: newProfile.profileId || settings.profile?.profileId,
              createdAt: newProfile.createdAt || settings.profile?.createdAt || new Date().toISOString(),
              profileSetupCompleted: true,
            },
          };
          setSettings(updatedSettings);
          try {
            await saveUserSettings(updatedSettings);
            setShowProfileSetup(false);
            if (shouldPromptTutorialRef.current) {
              shouldPromptTutorialRef.current = false;
              window.setTimeout(() => {
                if (!recoveryClosedForRestoreRef.current) {
                  setShowOnboardingTutorial(true);
                }
              }, 220);
            } else {
              showToast(
                'success',
                `Welcome, ${updatedSettings.profile.name}!`,
                'Your REVERIE profile is ready and saved locally.'
              );
            }
          } catch (err) {
            showToast(
              'error',
              'Profile Save Failed',
              getReadableErrorMessage(err, 'Could not save your reader profile.')
            );
          }
        }}
        onSkip={() => {
          // Keep profileSetupCompleted false so the top-right red dot stays visible until they finish setting up
          setShowProfileSetup(false);
          showToast(
            'info',
            'Profile Reminder Saved',
            'Tap the red dot on your profile icon anytime to finish setting up your Reader Profile.',
            4500
          );
        }}
      />

      {/* Interactive 5-Step First-Book Upload Tutorial (New Users + Replayable in Settings) */}
      <OnboardingTutorialModal
        isOpen={showOnboardingTutorial}
        readerName={settings.profile?.name}
        isDarkMode={isDarkMode}
        mainLibraryName={
          libraries.find((l) => l.name.toLowerCase().includes('main'))?.name ||
          libraries[0]?.name ||
          'Main Library'
        }
        onImportFirstBook={async (file) => {
          const targetLibId =
            libraries.find((l) => l.name.toLowerCase().includes('main'))?.id ||
            libraries[0]?.id;
          return handleImportBookFiles([file], targetLibId ? { libraryId: targetLibId } : undefined);
        }}
        onOpenBook={handleOpenBook}
        onComplete={handleFinishTutorial}
        onSkip={handleFinishTutorial}
      />

      {/* Validated Library Restore Modal */}
      <RestoreBackupModal
        isOpen={showRestoreBackup}
        onClose={() => {
          setShowRestoreBackup(false);
          setPreloadedRestoreLookup(null);
        }}
        initialLookup={preloadedRestoreLookup}
        onRestoreComplete={async () => {
          setPreloadedRestoreLookup(null);
          setStartupDetectedBackup(null);
          await handleRestoreComplete();
        }}
        onShowToast={showToast}
      />

      {/* Backup Downloaded Confirmation Pop-up */}
      <BackupSavedModal
        isOpen={Boolean(backupSavedModalInfo)}
        fileName={backupSavedModalInfo?.fileName}
        destination={backupSavedModalInfo?.destination}
        onClose={() => setBackupSavedModalInfo(null)}
      />

      {/* Offline Status Pill & Failure/Retry Save Status Pill (outside active reading room) */}
      {!activeBook && <OfflineIndicator />}
      {!activeBook && <SaveStatusBadge floating />}
    </div>
  );
}
