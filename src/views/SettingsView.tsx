import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  HardDrive,
  RefreshCw,
  FolderUp,
  Database,
  Check,
  AlertTriangle,
  ShieldCheck,
  Sun,
  Moon,
  Palette,
  Target,
  Clock,
  BookOpen,
  Upload,
  FilePlus,
  Loader2,
  FolderPlus,
  CheckCircle2,
  FileText,
  Sparkles,
  Download,
  FileSpreadsheet,
  FileJson,
  NotebookPen,
  Calendar,
  CheckCheck,
  Share2,
  Layers,
  Headphones,
  Volume2,
  VolumeX,
  CloudRain,
  Coffee,
  Flame,
  Play,
  Square,
  Image as ImageIcon,
  RotateCcw,
  Plus,
  X,
  Bell,
  BellRing,
  BellOff,
  Fingerprint,
  Copy,
  Trash2,
  ArrowDown,
} from 'lucide-react';
import {
  UserSettings,
  Book,
  DailyGoal,
  Library,
  ReadingSession,
  BookNote,
  AmbientSoundscapeId,
  HomeBannerPresetId,
  HomeBannerSettings,
  NotificationSettings,
} from '../types';
import { UploadConfirmationModal } from '../components/UploadConfirmationModal';
import { ModalShell } from '../components/ModalShell';
import { AboutButtonTrigger } from '../components/AboutButtonTrigger';
import { AboutFeedbackModal } from '../components/AboutFeedbackModal';
import { ClockTimePickerModal } from '../components/ClockTimePickerModal';
import { SaveStatusBadge } from '../components/SaveStatusBadge';
import {
  triggerFileDownload,
  generateSessionsCSV,
  generateNotesCSV,
  generateCombinedCSV,
  generateStructuredJSON,
} from '../utils/exportHelpers';
import { getAllReadingSessions, getAllBookNotes } from '../db/storage';
import { SOUNDSCAPE_PRESETS, ambientSoundscape } from '../utils/ambientSoundscapes';
import {
  HOME_BANNER_PRESETS,
  DEFAULT_HOME_BANNER,
  resolveHomeBannerAsset,
} from '../data/bannerPresets';
import { getReadableErrorMessage } from '../utils/safeBrowser';
import { PWAInstallButton } from '../components/PWAInstallButton';
import {
  BrowserStorageReport,
  checkBrowserPersistence,
  formatStorageBytes,
  requestBrowserPersistence,
} from '../services/browserPersistence';
import { RecoveryStorageState, storageManager } from '../services/storageManager';
import { autoBackupService, AutoBackupStatus } from '../services/autoBackupService';
import {
  downloadNightlySnapshot,
  getNightlyBackupConfig,
  listNightlySnapshots,
  restoreNightlySnapshot,
  saveNightlyBackupConfig,
  saveNightlySnapshotNow,
  type NightlyBackupConfig,
  type NightlyBackupSnapshotMeta,
} from '../services/nightlyBackupService';
import { isNativeAndroidRuntime } from '../native/reverieRecovery';
import {
  evaluatePlatformStorageProtection,
  PlatformProtectionSnapshot,
} from '../services/platformStorageProtection';
import { APP_VERSION, formatProfileIdShort } from '../services/localProfile';
import { diagnosticsService, type DiagnosticEntry } from '../services/diagnosticsService';
import {
  formatGoalMinutesCompact,
  formatGoalMinutesVerbose,
  formatGoalTargetValue,
  getGoalPresets,
  isPresetGoalTarget,
} from '../utils/goalFormatting';
import { getSessionDateKey, toLocalDateKey } from '../utils/streakTracker';
import {
  BrowserNotificationPermission,
  DEFAULT_LOCAL_NOTIFICATION_SETTINGS,
  formatTime12h,
  getBrowserNotificationPermission,
  isCurrentTimeAtOrPast,
  isEmbeddedIframe,
  isNotificationsApiSupported,
  normalizeTimeHHMM,
  requestBrowserNotificationPermission,
  syncNotificationStateOnPreferenceChange,
} from '../services/localNotificationService';
import { unlockNotificationAudio } from '../utils/notificationSound';

interface SettingsViewProps {
  settings: UserSettings;
  books: Book[];
  libraries?: Library[];
  sessions?: ReadingSession[];
  notes?: BookNote[];
  onSaveSettings: (settings: UserSettings) => void;
  onOpenDirectoryPicker: () => void;
  onRefreshLibrary: () => void;
  onResetDatabase: () => void;
  onImportFiles?: (
    files: File[],
    options?: {
      title?: string;
      author?: string;
      libraryId?: string;
      coverUrl?: string;
    },
    onProgress?: (progressPercent: number, currentFileName: string, step: string) => void
  ) => Promise<{ count: number; lastBook?: Book }>;
  onOpenBook?: (book: Book) => void;
  onNavigateToLibrary?: (libraryId: string) => void;
  isRefreshing?: boolean;
  isDarkMode?: boolean;
  onToggleDarkMode?: (event?: React.MouseEvent<HTMLElement>) => void;
  onSettingsBackupClicked?: () => void;
  onOpenRecoverySetup?: () => void;
  onOpenRestoreBackup?: () => void;
  onOpenTutorial?: () => void;
  highlightRecoveryBackupToken?: number | null;
  onConsumeHighlightRecoveryBackup?: () => void;
  onBackupDownloaded?: (info: {
    fileName?: string;
    destination: 'browser-download' | 'android-saf';
  }) => void;
  onRestoreFromNightly?: () => Promise<void> | void;
  onShowToast?: (
    type: 'success' | 'error' | 'info' | 'warning',
    title: string,
    message?: string,
    duration?: number,
    customId?: string,
    action?: { label?: string; onAction: () => void | Promise<void> }
  ) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = React.memo(({
  settings,
  books,
  libraries = [],
  sessions = [],
  notes = [],
  onSaveSettings,
  onOpenDirectoryPicker,
  onRefreshLibrary,
  onResetDatabase,
  onImportFiles,
  onOpenBook,
  onNavigateToLibrary,
  isRefreshing = false,
  isDarkMode = false,
  onToggleDarkMode,
  onSettingsBackupClicked,
  onOpenRecoverySetup,
  onOpenRestoreBackup,
  onOpenTutorial,
  highlightRecoveryBackupToken,
  onConsumeHighlightRecoveryBackup,
  onBackupDownloaded,
  onRestoreFromNightly,
  onShowToast,
}) => {
  const [fontSize, setFontSize] = useState(settings.fontSize);
  const [pageTurnAnimation, setPageTurnAnimation] = useState(settings.pageTurnAnimation);
  const [selectedSoundscape, setSelectedSoundscape] = useState<AmbientSoundscapeId>(
    settings.ambientSoundscape || 'off'
  );
  const [ambientVolume, setAmbientVolume] = useState<number>(settings.ambientVolume ?? 0.45);
  const [isPreviewingSoundscape, setIsPreviewingSoundscape] = useState(false);
  const [dailyGoal, setDailyGoal] = useState<DailyGoal>(
    settings.dailyGoal || { type: 'minutes', target: 30, enabled: true }
  );
  const [isCustomGoalOpen, setIsCustomGoalOpen] = useState(false);
  const [customGoalInput, setCustomGoalInput] = useState<string>(
    String((settings.dailyGoal || { target: 30 }).target)
  );
  const customGoalInputRef = useRef<HTMLInputElement>(null);
  const [homeBanner, setHomeBanner] = useState<HomeBannerSettings>(
    settings.homeBanner || DEFAULT_HOME_BANNER
  );
  const [isProcessingBanner, setIsProcessingBanner] = useState(false);
  const bannerFileInputRef = useRef<HTMLInputElement>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [storageReport, setStorageReport] = useState<BrowserStorageReport | null>(null);
  const [protectionSnapshot, setProtectionSnapshot] = useState<PlatformProtectionSnapshot | null>(
    null
  );
  const [showRecoveryGuide, setShowRecoveryGuide] = useState(false);
  const [isCheckingPersistence, setIsCheckingPersistence] = useState(false);
  const [recoveryState, setRecoveryState] = useState<RecoveryStorageState>(() =>
    storageManager.getRecoveryState()
  );
  const [autoBackupStatus, setAutoBackupStatus] = useState<AutoBackupStatus>(() =>
    autoBackupService.getStatus()
  );
  const [isManualBackingUp, setIsManualBackingUp] = useState(false);
  const recoveryCardRef = useRef<HTMLDivElement>(null);
  const [showBackupPointer, setShowBackupPointer] = useState(false);
  const consumeHighlightRef = useRef(onConsumeHighlightRecoveryBackup);
  consumeHighlightRef.current = onConsumeHighlightRecoveryBackup;
  const [diagnosticLogs, setDiagnosticLogs] = useState<DiagnosticEntry[]>(() =>
    diagnosticsService.getLogs()
  );
  const [nightlyConfig, setNightlyConfig] = useState<NightlyBackupConfig>(() =>
    getNightlyBackupConfig()
  );
  const [nightlySnapshots, setNightlySnapshots] = useState<NightlyBackupSnapshotMeta[]>([]);
  const [isRunningNightlyAction, setIsRunningNightlyAction] = useState(false);

  useEffect(() => {
    listNightlySnapshots()
      .then((items) => setNightlySnapshots(items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!highlightRecoveryBackupToken) return;
    setShowBackupPointer(true);

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const scrollTimer = window.setTimeout(() => {
      recoveryCardRef.current?.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'center',
      });
      // Consume token strictly AFTER scrolling so returning to Settings via nav never auto-scrolls again
      consumeHighlightRef.current?.();
    }, 180);

    return () => {
      window.clearTimeout(scrollTimer);
    };
  }, [highlightRecoveryBackupToken]);

  useEffect(() => {
    if (!showBackupPointer) return;
    const hideTimer = window.setTimeout(() => {
      setShowBackupPointer(false);
    }, 10000);
    return () => window.clearTimeout(hideTimer);
  }, [showBackupPointer]);

  useEffect(() => {
    setDiagnosticLogs(diagnosticsService.getLogs());
    return diagnosticsService.subscribe(setDiagnosticLogs);
  }, []);

  const [notifSettings, setNotifSettings] = useState<NotificationSettings>(() => ({
    ...DEFAULT_LOCAL_NOTIFICATION_SETTINGS,
    ...(settings.notifications || {}),
  }));
  const [browserNotifPermission, setBrowserNotifPermission] = useState<BrowserNotificationPermission>(() =>
    getBrowserNotificationPermission()
  );
  const [isRequestingNotifPermission, setIsRequestingNotifPermission] = useState(false);
  const [activeClockTarget, setActiveClockTarget] = useState<'daily' | 'evening' | null>(null);

  const todayGoalProgress = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    const todaySessions = sessions.filter((s) => getSessionDateKey(s) === todayKey);
    const totalSec = todaySessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0);
    const mins = Math.floor(totalSec / 60);
    const pgs = todaySessions.reduce((acc, s) => acc + (s.pagesRead || 0), 0);
    return { todayMinutes: mins, todayPages: pgs };
  }, [sessions]);

  useEffect(() => {
    let active = true;
    const refreshProtection = () => {
      evaluatePlatformStorageProtection()
        .then((snapshot) => {
          if (!active) return;
          setProtectionSnapshot(snapshot);
          setStorageReport(snapshot.storageReport);
          setRecoveryState(storageManager.getRecoveryState());
        })
        .catch(() => {
          checkBrowserPersistence()
            .then((report) => {
              if (active) setStorageReport(report);
            })
            .catch(() => {});
        });
    };

    refreshProtection();
    window.addEventListener('focus', refreshProtection);

    const unsubscribeStorage = storageManager.subscribe(() => {
      if (active) {
        setRecoveryState(storageManager.getRecoveryState());
      }
    });
    const unsubscribeAutoBackup = autoBackupService.subscribe((status) => {
      if (active) {
        setAutoBackupStatus(status);
      }
    });
    return () => {
      active = false;
      window.removeEventListener('focus', refreshProtection);
      unsubscribeStorage();
      unsubscribeAutoBackup();
    };
  }, []);

  const handleManualBackupNow = async () => {
    setShowBackupPointer(false);
    onConsumeHighlightRecoveryBackup?.();
    onSettingsBackupClicked?.();
    setIsManualBackingUp(true);
    try {
      const res = await autoBackupService.runManualBackupNow();
      if (res.ok) {
        if (onBackupDownloaded) {
          onBackupDownloaded({
            fileName: res.fileName,
            destination: res.destination,
          });
        } else {
          onShowToast?.(
            'success',
            res.destination === 'android-saf' ? 'Recovery Folder Updated' : 'Backup Exported',
            res.destination === 'android-saf'
              ? `Saved ${res.fileName || 'reverie-backup.json'} and refreshed recovery manifest.`
              : `Downloaded ${res.fileName || 'REVERIE backup JSON'}.`
          );
        }
      } else {
        onShowToast?.('error', 'Backup Failed', res.error || 'Could not complete backup.');
      }
    } catch (err) {
      onShowToast?.(
        'error',
        'Backup Failed',
        getReadableErrorMessage(err, 'Could not complete backup.')
      );
    } finally {
      setIsManualBackingUp(false);
    }
  };

  const handleRequestPersistence = async () => {
    setIsCheckingPersistence(true);
    try {
      const report = await requestBrowserPersistence();
      setStorageReport(report);
      evaluatePlatformStorageProtection()
        .then(setProtectionSnapshot)
        .catch(() => {});
      if (report.isPersistent) {
        onShowToast?.(
          'success',
          'Persistent Storage Enabled',
          'Your browser has granted durable storage protection for your REVERIE library.'
        );
      } else {
        onShowToast?.(
          'info',
          'Best-Effort Browser Storage',
          'Your browser currently keeps REVERIE in best-effort mode. Install REVERIE as an app or export JSON backups regularly.'
        );
      }
    } finally {
      setIsCheckingPersistence(false);
    }
  };

  useEffect(() => {
    if (settings.homeBanner) {
      setHomeBanner(settings.homeBanner);
    }
  }, [settings.homeBanner]);

  useEffect(() => {
    setNotifSettings({
      ...DEFAULT_LOCAL_NOTIFICATION_SETTINGS,
      ...(settings.notifications || {}),
    });
  }, [settings.notifications]);

  useEffect(() => {
    const refreshPermission = () => {
      setBrowserNotifPermission(getBrowserNotificationPermission());
    };
    refreshPermission();
    window.addEventListener('focus', refreshPermission);
    document.addEventListener('visibilitychange', refreshPermission);
    return () => {
      window.removeEventListener('focus', refreshPermission);
      document.removeEventListener('visibilitychange', refreshPermission);
    };
  }, []);

  // Stop soundscape preview if user leaves Settings tab
  useEffect(() => {
    const unsubscribe = ambientSoundscape.subscribe(() => {
      setIsPreviewingSoundscape(ambientSoundscape.getState().isPlaying);
    });
    return () => {
      unsubscribe();
      ambientSoundscape.stop();
    };
  }, []);

  // Upload confirmation modal state
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[]>([]);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Uploading state and progress tracking
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [currentFileName, setCurrentFileName] = useState('');
  const [uploadStep, setUploadStep] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Export State & Data Sync
  const [activeSessions, setActiveSessions] = useState<ReadingSession[]>(sessions);
  const [activeNotes, setActiveNotes] = useState<BookNote[]>(notes);
  const [exportScope, setExportScope] = useState<'all' | 'sessions' | 'notes'>('all');
  const [exportFormat, setExportFormat] = useState<'json' | 'csv'>('json');
  const [isExporting, setIsExporting] = useState(false);
  const [lastExported, setLastExported] = useState<{
    format: string;
    timestamp: string;
    count: number;
    name: string;
  } | null>(null);

  // Sync sessions & notes when props change or load from DB if initial props are empty
  useEffect(() => {
    let active = true;
    if (sessions && sessions.length > 0) {
      setActiveSessions(sessions);
    } else {
      getAllReadingSessions()
        .then((s) => {
          if (active && s && s.length > 0) setActiveSessions(s);
        })
        .catch((err) => {
          console.warn('Could not load reading sessions for export:', err);
        });
    }
    return () => {
      active = false;
    };
  }, [sessions]);

  useEffect(() => {
    let active = true;
    if (notes && notes.length > 0) {
      setActiveNotes(notes);
    } else {
      getAllBookNotes()
        .then((n) => {
          if (active && n && n.length > 0) setActiveNotes(n);
        })
        .catch((err) => {
          console.warn('Could not load book notes for export:', err);
        });
    }
    return () => {
      active = false;
    };
  }, [notes]);

  // Compute metrics for export overview (memoized to keep theme/UI renders instantaneous)
  const { totalDurationSeconds, totalPagesRead, booksWithNotesCount } = useMemo(() => {
    const duration = activeSessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0);
    const pages = activeSessions.reduce((acc, s) => acc + (s.pagesRead || 0), 0);
    const notedBooks = new Set(activeNotes.map((n) => n.bookId)).size;
    return {
      totalDurationSeconds: duration,
      totalPagesRead: pages,
      booksWithNotesCount: notedBooks,
    };
  }, [activeSessions, activeNotes]);

  const lastBackupLabel = useMemo(
    () => (recoveryState.lastBackupAt ? new Date(recoveryState.lastBackupAt).toLocaleString() : 'None yet'),
    [recoveryState.lastBackupAt]
  );

  const lastAttemptedBackupLabel = useMemo(
    () =>
      recoveryState.lastAttemptedBackupAt
        ? new Date(recoveryState.lastAttemptedBackupAt).toLocaleString()
        : 'None yet',
    [recoveryState.lastAttemptedBackupAt]
  );

  // Handle Export Generation
  const handleExportData = (scope: 'all' | 'sessions' | 'notes', format: 'json' | 'csv') => {
    const today = new Date().toISOString().slice(0, 10);
    const effectiveSessions = activeSessions;
    const effectiveNotes = activeNotes;

    if (effectiveSessions.length === 0 && effectiveNotes.length === 0 && scope === 'all') {
      if (onShowToast) {
        onShowToast('info', 'No Data Yet', 'You do not have any reading sessions or book notes logged yet.');
      }
      return;
    }

    if (scope === 'sessions' && effectiveSessions.length === 0) {
      if (onShowToast) {
        onShowToast('info', 'No Sessions Yet', 'No reading sessions have been logged yet. Read books in the Reading Room to record sessions.');
      }
      return;
    }

    if (scope === 'notes' && effectiveNotes.length === 0) {
      if (onShowToast) {
        onShowToast('info', 'No Notes Yet', 'No book notes saved yet. Use the Notes icon in the Reading Room to record notes.');
      }
      return;
    }

    setIsExporting(true);

    try {
      if (format === 'json') {
        let jsonData: any;
        let fileName = '';
        let recordCount = 0;

        if (scope === 'sessions') {
          jsonData = {
            app: 'REVERIE Personal Digital Library',
            exportType: 'Reading Sessions',
            exportedAt: new Date().toISOString(),
            reader: settings?.profile?.name || 'Reader',
            summary: {
              totalSessions: effectiveSessions.length,
              totalMinutesRead: Math.round(effectiveSessions.reduce((a, s) => a + (s.durationSeconds || 0), 0) / 60),
              totalPagesRead: effectiveSessions.reduce((a, s) => a + (s.pagesRead || 0), 0),
            },
            sessions: effectiveSessions.map((s) => {
              const bk = books.find((b) => b.id === s.bookId);
              return {
                id: s.id,
                date: s.date,
                bookId: s.bookId,
                bookTitle: s.bookTitle || bk?.displayTitle || 'Unknown Book',
                author: bk?.author || 'Unknown Author',
                durationSeconds: s.durationSeconds,
                durationMinutes: Math.round((s.durationSeconds / 60) * 10) / 10,
                pagesRead: s.pagesRead,
                startTime: s.startTime,
                endTime: s.endTime,
              };
            }),
          };
          fileName = `reverie-reading-sessions-${today}.json`;
          recordCount = effectiveSessions.length;
        } else if (scope === 'notes') {
          jsonData = {
            app: 'REVERIE Personal Digital Library',
            exportType: 'Book Notes',
            exportedAt: new Date().toISOString(),
            reader: settings?.profile?.name || 'Reader',
            summary: {
              totalNotes: effectiveNotes.length,
              totalBooksNoted: new Set(effectiveNotes.map((n) => n.bookId)).size,
            },
            notes: effectiveNotes.map((n) => {
              const bk = books.find((b) => b.id === n.bookId);
              return {
                id: n.id,
                bookId: n.bookId,
                bookTitle: bk?.displayTitle || 'Unknown Book',
                author: bk?.author || 'Unknown Author',
                pageNumber: n.pageNumber,
                chapterTitle: n.chapterTitle || null,
                content: n.content,
                createdAt: n.createdAt,
                updatedAt: n.updatedAt || n.createdAt,
              };
            }),
          };
          fileName = `reverie-book-notes-${today}.json`;
          recordCount = effectiveNotes.length;
        } else {
          jsonData = generateStructuredJSON(
            effectiveSessions,
            effectiveNotes,
            books,
            settings?.profile?.name || 'Reader'
          );
          fileName = `reverie-reading-archive-${today}.json`;
          recordCount = effectiveSessions.length + effectiveNotes.length;
        }

        const jsonStr = JSON.stringify(jsonData, null, 2);
        triggerFileDownload(jsonStr, fileName, 'application/json;charset=utf-8');
        setLastExported({
          format: 'JSON',
          timestamp: new Date().toLocaleTimeString(),
          count: recordCount,
          name: fileName,
        });

        if (onShowToast) {
          onShowToast('success', 'Export Complete', `Saved ${fileName} (${recordCount} records).`);
        }
      } else {
        // CSV Format
        let csvContent = '';
        let fileName = '';
        let recordCount = 0;

        if (scope === 'sessions') {
          csvContent = generateSessionsCSV(effectiveSessions, books);
          fileName = `reverie-reading-sessions-${today}.csv`;
          recordCount = effectiveSessions.length;
        } else if (scope === 'notes') {
          csvContent = generateNotesCSV(effectiveNotes, books);
          fileName = `reverie-book-notes-${today}.csv`;
          recordCount = effectiveNotes.length;
        } else {
          csvContent = generateCombinedCSV(effectiveSessions, effectiveNotes, books);
          fileName = `reverie-reading-records-${today}.csv`;
          recordCount = effectiveSessions.length + effectiveNotes.length;
        }

        triggerFileDownload(csvContent, fileName, 'text/csv;charset=utf-8');
        setLastExported({
          format: 'CSV',
          timestamp: new Date().toLocaleTimeString(),
          count: recordCount,
          name: fileName,
        });

        if (onShowToast) {
          onShowToast('success', 'Export Complete', `Saved ${fileName} (${recordCount} records).`);
        }
      }
    } catch (err) {
      console.error('Export error:', err);
      if (onShowToast) {
        onShowToast('error', 'Export Failed', 'An error occurred while generating your export file.');
      }
    } finally {
      setIsExporting(false);
    }
  };

  const persistSoundscapeSettings = (nextSoundscape: AmbientSoundscapeId, nextVol: number) => {
    onSaveSettings({
      ...settings,
      fontSize,
      pageTurnAnimation,
      dailyGoal,
      glassStyle: 'clear',
      ambientSoundscape: nextSoundscape,
      ambientVolume: nextVol,
    });
  };

  const handleSelectSoundscape = async (nextId: AmbientSoundscapeId) => {
    setSelectedSoundscape(nextId);
    persistSoundscapeSettings(nextId, ambientVolume);
    const presetName =
      nextId === 'off'
        ? 'Silent (No audio)'
        : SOUNDSCAPE_PRESETS.find((p) => p.id === nextId)?.name || nextId;
    try {
      if (nextId === 'off') {
        ambientSoundscape.stop();
        setIsPreviewingSoundscape(false);
        onShowToast?.('info', 'Soundscape Updated', 'Ambient audio turned off.');
      } else if (isPreviewingSoundscape) {
        const ok = await ambientSoundscape.play(nextId, ambientVolume);
        setIsPreviewingSoundscape(ok);
        if (!ok) {
          onShowToast?.('info', 'Audio Blocked', 'Your browser prevented automatic audio playback. Click Preview again.');
        } else {
          onShowToast?.('info', 'Soundscape Playing', `Now previewing ${presetName}.`);
        }
      } else {
        onShowToast?.('info', 'Soundscape Selected', `${presetName} set for your Reading Room.`);
      }
    } catch (err) {
      console.warn('Ambient soundscape selection audio error:', err);
      setIsPreviewingSoundscape(false);
    }
  };

  const handleTogglePreviewSoundscape = async () => {
    if (isPreviewingSoundscape) {
      ambientSoundscape.stop();
      setIsPreviewingSoundscape(false);
      return;
    }
    const targetId = selectedSoundscape === 'off' ? 'rain' : selectedSoundscape;
    if (selectedSoundscape === 'off') {
      setSelectedSoundscape(targetId);
      persistSoundscapeSettings(targetId, ambientVolume);
    }
    try {
      const ok = await ambientSoundscape.play(targetId, ambientVolume);
      setIsPreviewingSoundscape(ok);
      if (!ok && onShowToast) {
        onShowToast('error', 'Audio Unavailable', 'Unable to start ambient audio playback on this device.');
      }
    } catch (err) {
      console.warn('Ambient soundscape preview failed:', err);
      setIsPreviewingSoundscape(false);
      if (onShowToast) {
        onShowToast('error', 'Audio Unavailable', 'Unable to start ambient audio playback on this device.');
      }
    }
  };

  const handleVolumeChange = (nextVol: number) => {
    setAmbientVolume(nextVol);
    ambientSoundscape.setVolume(nextVol);
    persistSoundscapeSettings(selectedSoundscape, nextVol);
  };

  const handleSelectBannerPreset = (presetId: HomeBannerPresetId) => {
    const next: HomeBannerSettings = {
      ...homeBanner,
      mode: 'preset',
      presetId,
    };
    setHomeBanner(next);
    onSaveSettings({
      ...settings,
      homeBanner: next,
    });
    const presetName = HOME_BANNER_PRESETS.find((p) => p.id === presetId)?.name || 'Preset';
    onShowToast?.('success', 'Home Banner Applied', `${presetName} is now live on Home.`);
  };

  const handleUploadCustomBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const extMatch = /\.(jpe?g|png|webp)$/i.test(file.name);
    const mimeMatch = /^image\/(jpeg|jpg|png|webp)$/i.test(file.type);
    if (!mimeMatch && !(file.type === '' && extMatch)) {
      onShowToast?.('error', 'Unsupported Image', 'Please upload a JPG, PNG, or WebP image.');
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      onShowToast?.('error', 'Image Too Large', 'Please choose a banner image under 20 MB.');
      return;
    }

    setIsProcessingBanner(true);
    const objectUrl = URL.createObjectURL(file);

    try {
      // Decode once to verify the file is a valid image and meets minimum dimensions,
      // then store the exact original file bytes without canvas downscaling or JPEG re-compression.
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('The selected image could not be decoded.'));
        el.src = objectUrl;
      });

      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (srcW < 320 || srcH < 180) {
        onShowToast?.('error', 'Resolution Too Low', 'Please choose a wider image (at least 320×180 pixels).');
        return;
      }

      const rawDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
            resolve(reader.result);
          } else {
            reject(new Error('Could not read the selected image file.'));
          }
        };
        reader.onerror = () => reject(new Error('Failed to read the selected image file.'));
        reader.readAsDataURL(file);
      });

      const next: HomeBannerSettings = {
        ...homeBanner,
        mode: 'custom',
        customUrl: rawDataUrl,
      };
      setHomeBanner(next);
      onSaveSettings({
        ...settings,
        homeBanner: next,
      });

      if (srcW < srcH) {
        onShowToast?.(
          'info',
          'Custom Backdrop Saved',
          'Your original-quality image was saved and centered to fit the Home header.'
        );
      } else {
        onShowToast?.(
          'success',
          'Custom Backdrop Saved',
          'Your original-quality greeting backdrop is now live on Home.'
        );
      }
    } catch (err) {
      onShowToast?.('error', 'Banner Upload Failed', getReadableErrorMessage(err, 'Could not process this image.'));
    } finally {
      URL.revokeObjectURL(objectUrl);
      setIsProcessingBanner(false);
    }
  };

  const handleOpenCustomGoalEditor = () => {
    setCustomGoalInput(String(dailyGoal.target));
    setIsCustomGoalOpen(true);
    setTimeout(() => {
      customGoalInputRef.current?.focus();
      customGoalInputRef.current?.select();
    }, 10);
  };

  const handleCustomGoalInputChange = (rawVal: string) => {
    // Allow digits only so users can enter any positive number without upper caps
    const digitsOnly = rawVal.replace(/[^\d]/g, '');
    setCustomGoalInput(digitsOnly);
    const parsed = Number.parseInt(digitsOnly, 10);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      setDailyGoal((prev) => ({ ...prev, target: parsed }));
    }
  };

  const handleConfirmCustomGoal = () => {
    const parsed = Number.parseInt(customGoalInput, 10);
    if (Number.isNaN(parsed) || parsed < 1) {
      onShowToast?.(
        'error',
        'Invalid Daily Target',
        `Please enter a number of ${dailyGoal.type === 'minutes' ? 'minutes' : 'pages'} (1 or higher).`
      );
      return;
    }
    setDailyGoal((prev) => ({ ...prev, target: parsed }));
    setIsCustomGoalOpen(false);
    onShowToast?.(
      'info',
      'Custom Target Set',
      `Set to ${formatGoalTargetValue(dailyGoal.type, parsed)} / day. Click Save Reading Goal to apply.`
    );
  };

  const persistNotificationSettings = (nextNotif: NotificationSettings) => {
    setNotifSettings(nextNotif);
    onSaveSettings({
      ...settings,
      fontSize,
      pageTurnAnimation,
      dailyGoal,
      glassStyle: 'clear',
      ambientSoundscape: selectedSoundscape,
      ambientVolume,
      homeBanner,
      notifications: nextNotif,
    });
  };

  const handleRequestSystemNotifications = async () => {
    setIsRequestingNotifPermission(true);
    try {
      const perm = await requestBrowserNotificationPermission();
      setBrowserNotifPermission(perm);

      if (perm === 'granted') {
        if (!notifSettings.useBrowserNotifications) {
          persistNotificationSettings({
            ...notifSettings,
            useBrowserNotifications: true,
          });
        }
        onShowToast?.(
          'success',
          'System Notifications Enabled',
          'Browser & device notifications are now authorized for your local REVERIE reminders.'
        );
      } else if (perm === 'denied') {
        onShowToast?.(
          'warning',
          'Notifications Blocked',
          isEmbeddedIframe()
            ? 'Embedded preview frames can block system prompts. Open the deployed app or installed PWA to grant permission.'
            : 'Notification permission was denied. Re-enable it in your browser or phone Site Settings.'
        );
      } else if (perm === 'unsupported') {
        onShowToast?.(
          'info',
          'In-App Notifications Active',
          'This browser does not expose the system Notifications API, so REVERIE will deliver in-app nudges.'
        );
      } else {
        onShowToast?.(
          'info',
          'Permission Not Granted',
          'You can grant browser notification access anytime from this panel.'
        );
      }
    } finally {
      setIsRequestingNotifPermission(false);
    }
  };

  const handleToggleDailyReminder = async () => {
    unlockNotificationAudio();
    const nextEnabled = !notifSettings.dailyReminderEnabled;
    const cleanTime = normalizeTimeHHMM(
      notifSettings.dailyReminderTime,
      DEFAULT_LOCAL_NOTIFICATION_SETTINGS.dailyReminderTime
    );
    const scheduleTiming = syncNotificationStateOnPreferenceChange(
      'daily-reminder',
      nextEnabled,
      cleanTime
    );
    const nextNotif: NotificationSettings = {
      ...notifSettings,
      dailyReminderEnabled: nextEnabled,
      dailyReminderTime: cleanTime,
    };
    persistNotificationSettings(nextNotif);

    if (nextEnabled) {
      if (
        nextNotif.useBrowserNotifications &&
        browserNotifPermission === 'default' &&
        isNotificationsApiSupported()
      ) {
        const perm = await requestBrowserNotificationPermission();
        setBrowserNotifPermission(perm);
      }
      onShowToast?.(
        'success',
        'Daily Reminder Enabled',
        scheduleTiming === 'tomorrow'
          ? `Scheduled daily at ${formatTime12h(cleanTime)} (starting tomorrow since today's time has passed).`
          : `Daily reading reminder set for ${formatTime12h(cleanTime)} today.`
      );
    } else {
      onShowToast?.('info', 'Daily Reminder Paused', 'Scheduled daily reading reminders are turned off.');
    }
  };

  const handleChangeDailyReminderTime = (rawTime: string) => {
    const cleanTime = normalizeTimeHHMM(rawTime, notifSettings.dailyReminderTime);
    const scheduleTiming = syncNotificationStateOnPreferenceChange(
      'daily-reminder',
      notifSettings.dailyReminderEnabled,
      cleanTime
    );
    persistNotificationSettings({
      ...notifSettings,
      dailyReminderTime: cleanTime,
    });
    if (notifSettings.dailyReminderEnabled) {
      onShowToast?.(
        'info',
        'Reminder Time Updated',
        scheduleTiming === 'tomorrow'
          ? `Daily reminder set to ${formatTime12h(cleanTime)} (next fires tomorrow).`
          : `Daily reminder set to ${formatTime12h(cleanTime)} today.`
      );
    }
  };

  const handleToggleEveningNudge = async () => {
    unlockNotificationAudio();
    const nextEnabled = !notifSettings.eveningGoalNudgeEnabled;
    const cleanTime = normalizeTimeHHMM(
      notifSettings.eveningGoalNudgeTime,
      DEFAULT_LOCAL_NOTIFICATION_SETTINGS.eveningGoalNudgeTime
    );
    const scheduleTiming = syncNotificationStateOnPreferenceChange(
      'evening-goal-nudge',
      nextEnabled,
      cleanTime
    );
    const nextNotif: NotificationSettings = {
      ...notifSettings,
      eveningGoalNudgeEnabled: nextEnabled,
      eveningGoalNudgeTime: cleanTime,
    };
    persistNotificationSettings(nextNotif);

    if (nextEnabled) {
      if (
        nextNotif.useBrowserNotifications &&
        browserNotifPermission === 'default' &&
        isNotificationsApiSupported()
      ) {
        const perm = await requestBrowserNotificationPermission();
        setBrowserNotifPermission(perm);
      }
      onShowToast?.(
        'success',
        'Evening Goal Nudge Enabled',
        scheduleTiming === 'tomorrow'
          ? `Checks daily goal at ${formatTime12h(cleanTime)} starting tomorrow.`
          : `Will nudge at ${formatTime12h(cleanTime)} if your daily goal isn't met.`
      );
    } else {
      onShowToast?.('info', 'Evening Nudge Paused', 'Evening goal check-ins are turned off.');
    }
  };

  const handleChangeEveningNudgeTime = (rawTime: string) => {
    const cleanTime = normalizeTimeHHMM(rawTime, notifSettings.eveningGoalNudgeTime);
    const scheduleTiming = syncNotificationStateOnPreferenceChange(
      'evening-goal-nudge',
      notifSettings.eveningGoalNudgeEnabled,
      cleanTime
    );
    persistNotificationSettings({
      ...notifSettings,
      eveningGoalNudgeTime: cleanTime,
    });
    if (notifSettings.eveningGoalNudgeEnabled) {
      onShowToast?.(
        'info',
        'Evening Cutoff Updated',
        scheduleTiming === 'tomorrow'
          ? `Evening goal nudge set to ${formatTime12h(cleanTime)} (next check tomorrow).`
          : `Evening goal nudge set to ${formatTime12h(cleanTime)} today.`
      );
    }
  };

  const handleApplyClockTime = async (target: 'daily' | 'evening', rawTime: string) => {
    unlockNotificationAudio();
    setActiveClockTarget(null);
    if (target === 'daily') {
      const cleanTime = normalizeTimeHHMM(
        rawTime,
        DEFAULT_LOCAL_NOTIFICATION_SETTINGS.dailyReminderTime
      );
      const scheduleTiming = syncNotificationStateOnPreferenceChange(
        'daily-reminder',
        true,
        cleanTime
      );
      const nextNotif: NotificationSettings = {
        ...notifSettings,
        dailyReminderEnabled: true,
        dailyReminderTime: cleanTime,
      };
      persistNotificationSettings(nextNotif);

      if (
        nextNotif.useBrowserNotifications &&
        browserNotifPermission === 'default' &&
        isNotificationsApiSupported()
      ) {
        const perm = await requestBrowserNotificationPermission();
        setBrowserNotifPermission(perm);
      }

      onShowToast?.(
        'success',
        'Daily Reminder Activated',
        scheduleTiming === 'tomorrow'
          ? `Reminder set for ${formatTime12h(cleanTime)} (starting tomorrow since today's time passed).`
          : `Daily reading reminder activated for ${formatTime12h(cleanTime)} today.`
      );
    } else {
      const cleanTime = normalizeTimeHHMM(
        rawTime,
        DEFAULT_LOCAL_NOTIFICATION_SETTINGS.eveningGoalNudgeTime
      );
      const scheduleTiming = syncNotificationStateOnPreferenceChange(
        'evening-goal-nudge',
        true,
        cleanTime
      );
      const nextNotif: NotificationSettings = {
        ...notifSettings,
        eveningGoalNudgeEnabled: true,
        eveningGoalNudgeTime: cleanTime,
      };
      persistNotificationSettings(nextNotif);

      if (
        nextNotif.useBrowserNotifications &&
        browserNotifPermission === 'default' &&
        isNotificationsApiSupported()
      ) {
        const perm = await requestBrowserNotificationPermission();
        setBrowserNotifPermission(perm);
      }

      onShowToast?.(
        'success',
        'Evening Nudge Activated',
        scheduleTiming === 'tomorrow'
          ? `Goal check set for ${formatTime12h(cleanTime)} (next check tomorrow).`
          : `Evening goal nudge activated for ${formatTime12h(cleanTime)} today.`
      );
    }
  };

  const handleSave = () => {
    const parsedCustom = Number.parseInt(customGoalInput, 10);
    const sanitizedTarget =
      isCustomGoalOpen && !Number.isNaN(parsedCustom) && parsedCustom >= 1
        ? parsedCustom
        : Math.max(1, Math.round(dailyGoal.target || 1));

    const normalizedDailyGoal: DailyGoal = {
      ...dailyGoal,
      target: sanitizedTarget,
    };
    setDailyGoal(normalizedDailyGoal);
    setIsCustomGoalOpen(false);

    const updated: UserSettings = {
      ...settings,
      fontSize,
      pageTurnAnimation,
      dailyGoal: normalizedDailyGoal,
      glassStyle: 'clear',
      ambientSoundscape: selectedSoundscape,
      ambientVolume,
      homeBanner,
      notifications: notifSettings,
    };
    onSaveSettings(updated);
    setSavedSuccess(true);
    if (onShowToast) {
      onShowToast('success', 'Settings Saved', 'Your preferences have been updated.');
    }
    setTimeout(() => setSavedSuccess(false), 2500);
  };

  // Open confirmation modal for selected files
  const handleSelectFiles = (filesList: FileList | File[]) => {
    const filesArray = Array.from(filesList);
    const validFiles = filesArray.filter((f) => {
      const lower = f.name.toLowerCase();
      return lower.endsWith('.pdf') || lower.endsWith('.epub');
    });

    if (validFiles.length === 0) {
      if (onShowToast) {
        onShowToast('error', 'Unsupported File Type', 'Please choose .pdf or .epub documents.');
      }
      return;
    }

    setPendingUploadFiles(validFiles);
    setShowConfirmModal(true);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleSelectFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleSelectFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-7 max-w-4xl mx-auto font-sans-ui">
      {/* Settings Title Header + Whimsical About Trigger */}
      <div>
        <div className="apple-glass p-5 sm:p-7 rounded-3xl shadow-sm border border-white/60 dark:border-white/10">
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#2c241d] dark:text-[#f4efe8]">
            REVERIE Settings
          </h1>
          <p className="text-xs sm:text-sm text-[#6b5d4d] dark:text-[#b3a99b] mt-1 font-medium">
            Upload books, manage directory permissions, configure reading goals, and customize reading preferences.
          </p>
        </div>

        {/* Compact About & Feedback Trigger tucked neatly below REVERIE Settings */}
        <AboutButtonTrigger onClick={() => setIsAboutModalOpen(true)} />
      </div>

      {savedSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400" /> Settings updated
        </div>
      )}

      {/* 📁 Upload & Document Ingestion Section (PRIMARY EXCLUSIVE UPLOAD LOCATION) */}
      <section className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm space-y-5 border border-white/60 dark:border-white/10">
        <div className="flex items-center gap-2.5 pb-2 border-b border-white/60 dark:border-white/10">
          <Upload className="w-5 h-5 text-[#b45309] dark:text-amber-400" />
          <div>
            <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">
              Upload Books & Add Folders
            </h2>
            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
              Import single or multiple PDF & EPUB files, or connect on-device document folders.
            </p>
          </div>
        </div>

        {/* Live Upload Progress Bar Container */}
        {isUploading && (
          <div className="p-4 sm:p-5 rounded-2xl apple-glass-frosted border-2 border-amber-500/40 shadow-xl space-y-3 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 min-w-0 pr-2">
                <Loader2 className="w-4 h-4 text-[#b45309] dark:text-amber-400 motion-safe:animate-spin shrink-0" />
                <span className="font-bold text-[#2c241d] dark:text-[#f4efe8] truncate">
                  {currentFileName ? `Processing: ${currentFileName}` : 'Uploading files...'}
                </span>
              </div>
              <span className="font-mono font-bold text-[#b45309] dark:text-amber-400 shrink-0">
                {uploadProgress}%
              </span>
            </div>

            {/* Glowing Glass Progress Bar */}
            <div className="w-full h-3 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden p-0.5 relative">
              <div
                className="h-full bg-gradient-to-r from-amber-500 via-amber-400 to-amber-600 rounded-full transition-all duration-300 shadow-md relative"
                style={{ width: `${uploadProgress}%` }}
              >
                <div className="absolute inset-0 bg-white/20 motion-safe:animate-pulse" />
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
              <span>{uploadStep || 'Storing document securely in IndexedDB...'}</span>
              <span>100% Local</span>
            </div>
          </div>
        )}

        {/* Upload & Add Folder Action Cards */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.epub,application/pdf,application/epub+zip,application/octet-stream"
          onChange={handleFileInputChange}
          className="sr-only"
          aria-label="Upload PDF or EPUB book files"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          {/* File Upload Trigger Area */}
          <button
            type="button"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`p-5 sm:p-6 rounded-2xl border-2 border-dashed transition-all duration-300 flex flex-col items-center justify-center text-center cursor-pointer group active:scale-98 ${
              isDragOver
                ? 'border-amber-500 bg-amber-500/15 scale-[1.01]'
                : 'border-amber-500/30 hover:border-amber-500/60 bg-amber-500/5 hover:bg-amber-500/10'
            }`}
          >
            <div className="w-12 h-12 rounded-2xl surface-inset flex items-center justify-center text-[#b45309] dark:text-amber-400 group-hover:scale-105 transition-transform mb-3">
              <FilePlus className="w-6 h-6" />
            </div>
            <span className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
              Upload PDF / EPUB
            </span>
            <span className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-1 font-medium max-w-[220px]">
              Tap to browse files or drag & drop documents directly here.
            </span>
            <span className="mt-3 px-3 py-1 rounded-xl glass-button-primary text-white text-[11px] font-bold shadow-xs">
              Select Files
            </span>
          </button>

          {/* Add Folder / Permitted Directory Trigger */}
          <button
            type="button"
            onClick={onOpenDirectoryPicker}
            className="p-5 sm:p-6 rounded-2xl border-2 border-dashed border-amber-500/30 hover:border-amber-500/60 bg-amber-500/5 hover:bg-amber-500/10 transition-all duration-300 flex flex-col items-center justify-center text-center cursor-pointer group active:scale-98"
          >
            <div className="w-12 h-12 rounded-2xl surface-inset flex items-center justify-center text-[#b45309] dark:text-amber-400 group-hover:scale-105 transition-transform mb-3">
              <FolderPlus className="w-6 h-6" />
            </div>
            <span className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
              Add Folder (Scanner)
            </span>
            <span className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-1 font-medium max-w-[220px]">
              Authorize folders on your device to recursively scan and sync books.
            </span>
            <span className="mt-3 px-3 py-1 rounded-xl surface-inset text-[#2c241d] dark:text-[#f4efe8] text-[11px] font-bold">
              Manage Folders
            </span>
          </button>
        </div>

        {/* Quick Active Directories Badge & Rescan */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 p-4 rounded-2xl surface-inset">
          <div className="min-w-0">
            <span className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] block">
              Active Storage Permissions:
            </span>
            <span className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
              {settings.allowedDirectories.filter((d) => d.active).length} folder(s) permitted ({books.length} books in library)
            </span>
          </div>

          <button
            onClick={() => {
              onRefreshLibrary();
              if (onShowToast) {
                onShowToast('info', 'Rescanning Library', 'Checking permitted directories for new files...');
              }
            }}
            disabled={isRefreshing}
            className="px-4 py-2.5 rounded-xl glass-pill text-[#2c241d] dark:text-[#f4efe8] text-xs font-bold hover:bg-white/60 dark:hover:bg-white/10 transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isRefreshing ? 'motion-safe:animate-spin text-[#b45309] dark:text-amber-400' : ''}`} />
            <span>Rescan All Folders</span>
          </button>
        </div>
      </section>

      {/* Tutorial & First-Book Upload Guide (Directly before Daily Reading Goal) */}
      <section
        aria-label="Tutorial and First-Book Guide"
        className="apple-glass rounded-3xl p-5 sm:p-6 shadow-sm border border-[#C2410C]/18 dark:border-[#FB923C]/22 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-[#C2410C]/12 dark:bg-[#FB923C]/16 text-[#C2410C] dark:text-[#FB923C] border border-[#C2410C]/20 dark:border-[#FB923C]/25 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="font-display font-bold text-base text-[#231A26] dark:text-[#F6F2FA] leading-tight">
              Tutorial &amp; First-Book Guide
            </h2>
            <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] leading-relaxed">
              Follow the interactive 5-step walkthrough to upload a book to Main Library and explore Reverie’s reading tools.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenTutorial?.()}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-2xl bg-[#C2410C] dark:bg-[#FB923C] text-white dark:text-[#171321] text-xs font-bold hover:brightness-110 active:scale-95 transition-all shadow-md shadow-[#C2410C]/20 dark:shadow-[#FB923C]/20 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 fill-current shrink-0" />
          <span>Start Tutorial</span>
        </button>
      </section>

      {/* Daily Reading Goal Section */}
      <section className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm space-y-5 border border-white/60 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-white/60 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <Target className="w-5 h-5 text-[#b45309] dark:text-amber-400 shrink-0" />
            <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">
              Daily Reading Goal &amp; Habit Target
            </h2>
          </div>
          <button
            onClick={() => setDailyGoal({ ...dailyGoal, enabled: !dailyGoal.enabled })}
            className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all shadow-xs whitespace-nowrap shrink-0 cursor-pointer ${
              dailyGoal.enabled
                ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                : 'glass-pill text-[#6b5d4d] dark:text-[#b3a99b]'
            }`}
          >
            {dailyGoal.enabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
          Set a daily habit benchmark to track on your Home screen progress ring and Statistics analytics.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Goal Unit Type */}
          <div className="p-4 rounded-2xl surface-inset space-y-2.5">
            <label className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] block">Goal Measurement:</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setDailyGoal((prev) => ({ ...prev, type: 'minutes' }));
                }}
                className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  dailyGoal.type === 'minutes'
                    ? 'glass-button-primary'
                    : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0]'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>Minutes</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDailyGoal((prev) => ({ ...prev, type: 'pages' }));
                }}
                className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  dailyGoal.type === 'pages'
                    ? 'glass-button-primary'
                    : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Pages</span>
              </button>
            </div>
          </div>

          {/* Goal Target Value */}
          <div className="p-4 rounded-2xl surface-inset space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
              <span>Daily Target:</span>
              <span className="font-display font-bold text-[#b45309] dark:text-amber-400 text-sm tabular-nums whitespace-nowrap">
                {formatGoalTargetValue(dailyGoal.type, dailyGoal.target)} / day
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {getGoalPresets(dailyGoal.type).map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setDailyGoal({ ...dailyGoal, target: val });
                    setCustomGoalInput(String(val));
                    setIsCustomGoalOpen(false);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer tabular-nums ${
                    dailyGoal.target === val && !isCustomGoalOpen
                      ? 'glass-button-primary'
                      : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0]'
                  }`}
                >
                  {val} {dailyGoal.type === 'minutes' ? 'm' : 'p'}
                </button>
              ))}

              {/* Custom Target Trigger (+) */}
              <button
                type="button"
                onClick={() => {
                  if (isCustomGoalOpen) {
                    setIsCustomGoalOpen(false);
                  } else {
                    handleOpenCustomGoalEditor();
                  }
                }}
                aria-label={`Enter custom daily ${dailyGoal.type} target`}
                title={`Enter custom ${dailyGoal.type} target`}
                className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer tabular-nums ${
                  isCustomGoalOpen || !isPresetGoalTarget(dailyGoal.type, dailyGoal.target)
                    ? 'glass-button-primary'
                    : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-white'
                }`}
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                {!isPresetGoalTarget(dailyGoal.type, dailyGoal.target) && (
                  <span>
                    {dailyGoal.type === 'minutes'
                      ? formatGoalMinutesCompact(dailyGoal.target)
                      : `${dailyGoal.target} p`}
                  </span>
                )}
              </button>
            </div>

            {/* Inline Unlimited Custom Number Input */}
            {isCustomGoalOpen && (
              <div className="pt-2 border-t border-black/5 dark:border-white/10 space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      ref={customGoalInputRef}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={customGoalInput}
                      onChange={(e) => handleCustomGoalInputChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleConfirmCustomGoal();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setIsCustomGoalOpen(false);
                        }
                      }}
                      placeholder={dailyGoal.type === 'minutes' ? 'e.g. 90' : 'e.g. 100'}
                      aria-label={`Custom daily target in ${dailyGoal.type}`}
                      className="w-full px-3 py-2 pr-14 rounded-xl bg-white/80 dark:bg-black/30 border border-black/10 dark:border-white/15 text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] placeholder:text-[#6b5d4d]/50 dark:placeholder:text-[#b3a99b]/50 focus:outline-none focus:ring-2 focus:ring-[#b45309]/40 dark:focus:ring-amber-400/40 tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b3a99b]">
                      {dailyGoal.type === 'minutes' ? 'min' : 'pages'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleConfirmCustomGoal}
                    className="px-3 py-2 rounded-xl glass-button-primary text-white text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer active:scale-95"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Set</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsCustomGoalOpen(false)}
                    aria-label="Close custom target input"
                    className="p-2 rounded-xl glass-pill text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {dailyGoal.type === 'minutes' &&
                  Number.parseInt(customGoalInput, 10) > 60 && (
                    <p className="text-[11px] font-semibold text-[#b45309] dark:text-amber-400 tabular-nums">
                      Counts as {formatGoalMinutesVerbose(Number.parseInt(customGoalInput, 10))} per day
                    </p>
                  )}
              </div>
            )}
          </div>
        </div>

        <div className="pt-2">
          <button
            onClick={handleSave}
            className="px-6 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 active:scale-95"
          >
            <Check className="w-4 h-4" /> Save Reading Goal
          </button>
        </div>
      </section>

      {/* Reading Reminders & Notifications Section */}
      <section
        aria-labelledby="settings-notifications-heading"
        className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm space-y-5 border border-white/60 dark:border-white/10"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-2 border-b border-white/60 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <BellRing className="w-5 h-5 text-[#b45309] dark:text-amber-400 shrink-0" />
            <div>
              <h2
                id="settings-notifications-heading"
                className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]"
              >
                Reading Reminders &amp; Notifications
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {browserNotifPermission === 'default' && isNotificationsApiSupported() && (
              <button
                type="button"
                disabled={isRequestingNotifPermission}
                onClick={handleRequestSystemNotifications}
                className="px-3 py-1 rounded-full glass-button-primary text-white text-[11px] font-bold shadow-xs transition-all active:scale-95 disabled:opacity-60 cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                {isRequestingNotifPermission ? (
                  <Loader2 className="w-3 h-3 motion-safe:animate-spin" />
                ) : (
                  <Bell className="w-3 h-3" />
                )}
                <span>Enable System Alerts</span>
              </button>
            )}

            <span
              className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${
                notifSettings.dailyReminderEnabled ||
                (notifSettings.eveningGoalNudgeEnabled && dailyGoal.enabled)
                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                  : 'glass-pill text-[#6b5d4d] dark:text-[#b3a99b]'
              }`}
            >
              {notifSettings.dailyReminderEnabled ||
              (notifSettings.eveningGoalNudgeEnabled && dailyGoal.enabled)
                ? 'Active'
                : 'Paused'}
            </span>
          </div>
        </div>

        <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
          Schedule daily reading reminders and evening goal check-ins.
        </p>

        {browserNotifPermission === 'denied' && !isEmbeddedIframe() && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-[#92400e] dark:text-amber-300">
            System notifications are blocked in your browser site settings. In-app notifications remain active.
          </div>
        )}

        {/* Two Core Notification Subcards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Subcard 1: Daily Reading Reminder */}
          <div className="p-4 sm:p-5 rounded-2xl surface-inset space-y-3.5 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                      Daily Reading Reminder
                    </h3>
                    <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium mt-0.5">
                      Daily reading prompt at your chosen time.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={notifSettings.dailyReminderEnabled}
                  aria-label="Toggle Daily Reading Reminder"
                  onClick={handleToggleDailyReminder}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    notifSettings.dailyReminderEnabled
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : 'bg-black/20 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                      notifSettings.dailyReminderEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                    Reminder Time:
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveClockTarget('daily')}
                    aria-label="Open clock picker for Daily Reading Reminder"
                    className="px-3.5 py-1.5 rounded-xl bg-white/85 dark:bg-black/35 border border-black/15 dark:border-white/15 hover:border-amber-500/50 text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-2 transition-all active:scale-95 tabular-nums cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
                  >
                    <span>{formatTime12h(notifSettings.dailyReminderTime)}</span>
                    <Clock className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: '9:00 AM', value: '09:00' },
                    { label: '1:00 PM', value: '13:00' },
                    { label: '8:00 PM', value: '20:00' },
                    { label: '9:30 PM', value: '21:30' },
                  ].map((preset) => {
                    const isSelected = notifSettings.dailyReminderTime === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => handleChangeDailyReminderTime(preset.value)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer tabular-nums whitespace-nowrap ${
                          isSelected
                            ? 'glass-button-primary text-white'
                            : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] hover:border-amber-500/35'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-2.5 border-t border-black/5 dark:border-white/10 text-[11px] font-medium text-[#6b5d4d] dark:text-[#b3a99b]">
              {notifSettings.dailyReminderEnabled ? (
                <span className="text-emerald-800 dark:text-emerald-300 font-semibold">
                  {isCurrentTimeAtOrPast(notifSettings.dailyReminderTime)
                    ? `Active • Next reminder at ${formatTime12h(notifSettings.dailyReminderTime)} (tomorrow if already sent today)`
                    : `Active • Scheduled today at ${formatTime12h(notifSettings.dailyReminderTime)}`}
                </span>
              ) : (
                <span>Paused • Pick a time on the clock or toggle on to activate.</span>
              )}
            </div>
          </div>

          {/* Subcard 2: Evening Daily Goal Nudge */}
          <div className="p-4 sm:p-5 rounded-2xl surface-inset space-y-3.5 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                      Evening Daily Goal Nudge
                    </h3>
                    <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium mt-0.5">
                      Nudges only if today&apos;s reading goal isn&apos;t met by evening.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={notifSettings.eveningGoalNudgeEnabled}
                  aria-label="Toggle Evening Daily Goal Nudge"
                  onClick={handleToggleEveningNudge}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    notifSettings.eveningGoalNudgeEnabled
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : 'bg-black/20 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                      notifSettings.eveningGoalNudgeEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                    Evening Cutoff Time:
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveClockTarget('evening')}
                    aria-label="Open clock picker for Evening Daily Goal Nudge"
                    className="px-3.5 py-1.5 rounded-xl bg-white/85 dark:bg-black/35 border border-black/15 dark:border-white/15 hover:border-amber-500/50 text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-2 transition-all active:scale-95 tabular-nums cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
                  >
                    <span>{formatTime12h(notifSettings.eveningGoalNudgeTime)}</span>
                    <Clock className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: '7:00 PM', value: '19:00' },
                    { label: '8:00 PM', value: '20:00' },
                    { label: '8:30 PM', value: '20:30' },
                    { label: '9:30 PM', value: '21:30' },
                  ].map((preset) => {
                    const isSelected = notifSettings.eveningGoalNudgeTime === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => handleChangeEveningNudgeTime(preset.value)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer tabular-nums whitespace-nowrap ${
                          isSelected
                            ? 'glass-button-primary text-white'
                            : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] hover:border-amber-500/35'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-2.5 border-t border-black/5 dark:border-white/10 text-[11px] font-medium">
              {(() => {
                if (!notifSettings.eveningGoalNudgeEnabled) {
                  return (
                    <span className="text-[#6b5d4d] dark:text-[#b3a99b]">
                      Paused • Pick a time on the clock or toggle on to activate.
                    </span>
                  );
                }
                if (!dailyGoal.enabled) {
                  return (
                    <span className="text-[#92400e] dark:text-amber-300 font-semibold">
                      Waiting on Daily Goal • Enable &quot;Daily Reading Goal&quot; above.
                    </span>
                  );
                }
                const currentProgress =
                  dailyGoal.type === 'minutes'
                    ? todayGoalProgress.todayMinutes
                    : todayGoalProgress.todayPages;
                const unitLabel = dailyGoal.type === 'minutes' ? 'min' : 'pages';
                if (currentProgress >= dailyGoal.target) {
                  return (
                    <span className="text-emerald-800 dark:text-emerald-300 font-semibold tabular-nums">
                      Goal met today ({currentProgress}/{dailyGoal.target} {unitLabel}) — no nudge tonight.
                    </span>
                  );
                }
                return (
                  <span className="text-[#b45309] dark:text-amber-400 font-semibold tabular-nums">
                    Nudges at {formatTime12h(notifSettings.eveningGoalNudgeTime)} if under {dailyGoal.target} {unitLabel} ({currentProgress}/{dailyGoal.target} read today).
                  </span>
                );
              })()}
            </div>
          </div>
        </div>

        {/* Notification Delivery Channels Subcard */}
        <div className="p-4 rounded-2xl surface-inset space-y-3">
          <p className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
            Notification Channels
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/45 dark:bg-white/5 border border-black/5 dark:border-white/10">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                  Browser / Device System Alerts
                </p>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                  Native Notifications API
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notifSettings.useBrowserNotifications}
                aria-label="Toggle Browser System Notifications"
                onClick={async () => {
                  const nextVal = !notifSettings.useBrowserNotifications;
                  persistNotificationSettings({
                    ...notifSettings,
                    useBrowserNotifications: nextVal,
                  });
                  if (nextVal && getBrowserNotificationPermission() === 'default') {
                    const perm = await requestBrowserNotificationPermission();
                    setBrowserNotifPermission(perm);
                  }
                  onShowToast?.(
                    'info',
                    nextVal ? 'System Channel Enabled' : 'System Channel Muted',
                    nextVal
                      ? 'System notifications will fire when permitted.'
                      : 'Only in-app notifications will be shown.'
                  );
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  notifSettings.useBrowserNotifications
                    ? 'bg-emerald-600 dark:bg-emerald-500'
                    : 'bg-black/20 dark:bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    notifSettings.useBrowserNotifications ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/45 dark:bg-white/5 border border-black/5 dark:border-white/10">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                  REVERIE In-App Notifications
                </p>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                  Interactive banner inside REVERIE
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notifSettings.useInAppNotifications}
                aria-label="Toggle REVERIE In-App Notifications"
                onClick={() => {
                  const nextVal = !notifSettings.useInAppNotifications;
                  persistNotificationSettings({
                    ...notifSettings,
                    useInAppNotifications: nextVal,
                  });
                  onShowToast?.(
                    'info',
                    nextVal ? 'In-App Nudges Enabled' : 'In-App Nudges Muted',
                    nextVal
                      ? 'Interactive reading nudges enabled inside the app.'
                      : 'In-app reminder banners muted.'
                  );
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  notifSettings.useInAppNotifications
                    ? 'bg-emerald-600 dark:bg-emerald-500'
                    : 'bg-black/20 dark:bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    notifSettings.useInAppNotifications ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {!notifSettings.useBrowserNotifications && !notifSettings.useInAppNotifications && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-[#92400e] dark:text-amber-300">
              <BellOff className="w-3.5 h-3.5 shrink-0" />
              <span>Both notification channels are muted. Enable at least one channel above.</span>
            </div>
          )}
        </div>
      </section>

      {/* Theme & Appearance Section */}
      <section className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm space-y-4 border border-white/60 dark:border-white/10">
        <div className="flex items-center gap-2.5 pb-2 border-b border-white/60 dark:border-white/10">
          <Palette className="w-5 h-5 text-[#b45309] dark:text-amber-400" />
          <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">
            Appearance & Theme
          </h2>
        </div>

        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 p-4 rounded-2xl surface-inset">
          <div className="min-w-0">
            <h3 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
              REVERIE Visual Mode
            </h3>
            <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
              Choose between Warm Daylight parchment or Midnight Noir ambiance.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-pressed={!isDarkMode}
              onClick={(e) => {
                if (isDarkMode && onToggleDarkMode) onToggleDarkMode(e);
              }}
              className={`flex-1 lg:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                !isDarkMode
                  ? 'glass-button-primary'
                  : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0]'
              }`}
            >
              <Sun className="w-4 h-4 text-amber-300 shrink-0" />
              <span>Light</span>
            </button>

            <button
              type="button"
              aria-pressed={isDarkMode}
              onClick={(e) => {
                if (!isDarkMode && onToggleDarkMode) onToggleDarkMode(e);
              }}
              className={`flex-1 lg:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                isDarkMode
                  ? 'glass-button-primary'
                  : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0]'
              }`}
            >
              <Moon className="w-4 h-4 text-amber-200 shrink-0" />
              <span>Dark</span>
            </button>
          </div>
        </div>

        {/* Home Greeting Banner Studio (Accessible Exclusively Here in Settings) */}
        <div className="p-4 sm:p-5 rounded-2xl surface-inset space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
                <ImageIcon className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                  Home Greeting Backdrop
                </h3>
                <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
                  Choose an atmospheric preset or upload a custom 16:9 image. Automatically blends into Light or Dark mode.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {homeBanner.mode === 'custom' && (
                <button
                  type="button"
                  onClick={() => handleSelectBannerPreset(homeBanner.presetId || 'hearth-study')}
                  className="px-3 py-2 rounded-xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8] flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Use Preset</span>
                </button>
              )}
              <input
                ref={bannerFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleUploadCustomBanner}
                className="hidden"
                aria-label="Upload custom 16:9 home banner image"
              />
              <button
                type="button"
                disabled={isProcessingBanner}
                onClick={() => bannerFileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl glass-button-primary text-white text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 cursor-pointer shadow-xs whitespace-nowrap"
              >
                {isProcessingBanner ? (
                  <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin shrink-0" />
                ) : (
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>Upload 16:9 Image</span>
              </button>
            </div>
          </div>

          {/* Live 16:9 Theme-Adaptive Preview */}
          {(() => {
            const previewAsset = resolveHomeBannerAsset(homeBanner);
            return (
              <div
                className="relative w-full aspect-[16/9] max-h-52 rounded-2xl overflow-hidden border border-black/10 dark:border-white/10 shadow-md select-none"
                style={{ background: previewAsset.fallbackGradient }}
              >
                <img
                  src={previewAsset.imageUrl}
                  alt={previewAsset.alt}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover object-center"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#070709]/80 via-[#070709]/35 to-transparent" />
                <div
                  className={`absolute inset-x-0 bottom-0 h-20 transition-colors duration-300 ${
                    isDarkMode
                      ? 'bg-gradient-to-t from-[#070709] via-[#070709]/75 to-transparent'
                      : 'bg-gradient-to-t from-[#f4efe8] via-[#f4efe8]/75 to-transparent'
                  }`}
                />
                <div className="relative z-10 h-full flex flex-col justify-between p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display font-bold text-lg sm:text-xl text-[#FDFBF7] drop-shadow-sm">
                        Good evening,
                      </p>
                      <p className="text-[11px] sm:text-xs text-[#F4EFE8]/90 mt-0.5 drop-shadow-xs">
                        Live horizon blend ({isDarkMode ? 'Dark Mode' : 'Warm Light Mode'})
                      </p>
                    </div>
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-black/45 border border-white/20 text-[#FDFBF7] backdrop-blur-md">
                      {homeBanner.mode === 'custom' ? 'Custom 16:9' : previewAsset.alt}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 3 Built-In Atmospheric Presets */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {HOME_BANNER_PRESETS.map((preset) => {
              const isSelected = homeBanner.mode === 'preset' && homeBanner.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleSelectBannerPreset(preset.id)}
                  className={`group rounded-2xl overflow-hidden text-left transition-all cursor-pointer border flex flex-col ${
                    isSelected
                      ? 'border-amber-500 ring-2 ring-amber-500/35 shadow-md bg-amber-500/10'
                      : 'border-black/10 dark:border-white/10 glass-pill hover:border-amber-500/40'
                  }`}
                >
                  <div
                    className="relative aspect-[16/9] w-full overflow-hidden"
                    style={{ background: preset.fallbackGradient }}
                  >
                    <img
                      src={preset.imageUrl}
                      alt={preset.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                    {isSelected && (
                      <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center shadow-md">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                  <div className="p-2.5 sm:p-3 space-y-0.5">
                    <p className="font-display font-bold text-xs text-[#2c241d] dark:text-[#f4efe8] truncate">
                      {preset.name}
                    </p>
                    <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] line-clamp-1">
                      {preset.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Reading Room Preferences */}
      <section className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm space-y-4 border border-white/60 dark:border-white/10">
        <div className="flex items-center gap-2.5 pb-2 border-b border-white/60 dark:border-white/10">
          <Headphones className="w-5 h-5 text-[#b45309] dark:text-amber-400" />
          <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">
            Reading Room & Ambiance
          </h2>
        </div>

        <div className="text-xs text-[#2c241d] dark:text-[#f4efe8]">
          <div className="p-4 rounded-2xl surface-inset space-y-2">
            <label htmlFor="settings-epub-font-size" className="font-bold block">
              Default EPUB Font Size: {fontSize}px
            </label>
            <input
              id="settings-epub-font-size"
              type="range"
              min={14}
              max={26}
              value={fontSize}
              aria-label="Default EPUB Font Size"
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="w-full accent-[#d97706]"
            />
          </div>
        </div>

        {/* Ambient Soundscapes Control Panel */}
        <div className="p-4 sm:p-5 rounded-2xl surface-inset space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
                <Headphones className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                    Ambient Soundscapes
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${
                      selectedSoundscape !== 'off'
                        ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                        : 'glass-pill text-[#6b5d4d] dark:text-[#b3a99b]'
                    }`}
                  >
                    {selectedSoundscape === 'off'
                      ? 'Off'
                      : SOUNDSCAPE_PRESETS.find((p) => p.id === selectedSoundscape)?.name || 'Active'}
                  </span>
                </div>
                <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
                  Loop subtle background audio in the Reading Room for deeper focus.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleTogglePreviewSoundscape}
              aria-pressed={isPreviewingSoundscape}
              className={`self-start lg:self-center min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all active:scale-95 cursor-pointer shrink-0 whitespace-nowrap ${
                isPreviewingSoundscape
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                  : 'glass-pill text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40'
              }`}
            >
              {isPreviewingSoundscape ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span>Stop Preview</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current text-[#b45309] dark:text-amber-400 shrink-0" />
                  <span>{selectedSoundscape === 'off' ? 'Preview Rain' : 'Preview Audio'}</span>
                </>
              )}
            </button>
          </div>

          {/* Soundscape Preset Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <button
              type="button"
              aria-pressed={selectedSoundscape === 'off'}
              onClick={() => handleSelectSoundscape('off')}
              className={`p-3 rounded-xl text-left transition-all cursor-pointer border-2 flex items-center sm:flex-col sm:items-start gap-2.5 sm:gap-1.5 ${
                selectedSoundscape === 'off'
                  ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-1 ring-amber-500/35 shadow-xs text-[#2c241d] dark:text-[#f4efe8]'
                  : 'glass-pill border-transparent text-[#6b5d4d] dark:text-[#b3a99b] hover:border-amber-500/25'
              }`}
            >
              <VolumeX className={`w-4 h-4 shrink-0 ${selectedSoundscape === 'off' ? 'text-[#b45309] dark:text-amber-400' : ''}`} />
              <div>
                <div className="font-display font-bold text-xs text-[#2c241d] dark:text-[#f4efe8]">Silent</div>
                <div className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">No audio</div>
              </div>
            </button>

            {SOUNDSCAPE_PRESETS.map((preset) => {
              const isSelected = selectedSoundscape === preset.id;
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
                  onClick={() => handleSelectSoundscape(preset.id)}
                  className={`p-3 rounded-xl text-left transition-all cursor-pointer border-2 flex items-center sm:flex-col sm:items-start gap-2.5 sm:gap-1.5 ${
                    isSelected
                      ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-1 ring-amber-500/35 shadow-xs text-[#2c241d] dark:text-[#f4efe8]'
                      : 'glass-pill border-transparent text-[#6b5d4d] dark:text-[#b3a99b] hover:border-amber-500/25'
                  }`}
                >
                  <PresetIcon className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#b45309] dark:text-amber-400' : ''}`} />
                  <div className="min-w-0">
                    <div className="font-display font-bold text-xs text-[#2c241d] dark:text-[#f4efe8] truncate">
                      {preset.name}
                    </div>
                    <div className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                      {preset.shortLabel} loop
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Ambient Volume Slider */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] shrink-0">
              <Volume2 className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
              <label htmlFor="settings-ambient-volume">Ambience Volume</label>
            </div>
            <div className="flex items-center gap-3 flex-1">
              <input
                id="settings-ambient-volume"
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={ambientVolume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className="w-full accent-[#d97706] cursor-pointer"
                aria-label="Ambient soundscape volume"
              />
              <span className="text-xs font-mono font-bold text-[#b45309] dark:text-amber-400 tabular-nums w-10 text-right shrink-0">
                {Math.round(ambientVolume * 100)}%
              </span>
            </div>
          </div>
        </div>

        <div className="pt-2">
          <button
            onClick={handleSave}
            className="px-6 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 active:scale-95"
          >
            <Check className="w-4 h-4" /> Save Preferences
          </button>
        </div>
      </section>

      {/* Export Reading History & Book Notes Section */}
      <section className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm space-y-6 border border-white/60 dark:border-white/10 relative overflow-hidden">
        {/* Section Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-white/60 dark:border-white/10 relative z-10">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/20 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
              <Download className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">
                Export Reading Data &amp; Notes
              </h2>
              <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
                Download your personal reading session logs and book notes as structured JSON or CSV.
              </p>
            </div>
          </div>

          <span className="self-start lg:self-auto px-3 py-1 rounded-xl surface-inset text-[11px] font-bold text-[#92400e] dark:text-amber-300 border border-amber-500/30 whitespace-nowrap shrink-0">
            100% Offline &amp; Private
          </span>
        </div>

        {/* Metrics Overview Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 relative z-10">
          <div className="p-3.5 rounded-2xl surface-inset flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b]">
                Reading Sessions
              </p>
              <p className="font-display font-bold text-sm sm:text-base text-[#2c241d] dark:text-[#f4efe8] truncate tabular-nums">
                {activeSessions.length} {activeSessions.length === 1 ? 'Session' : 'Sessions'}
              </p>
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
                {Math.round(totalDurationSeconds / 60)} mins • {totalPagesRead} pages
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl surface-inset flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
              <NotebookPen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b]">
                Book Notes &amp; Snippets
              </p>
              <p className="font-display font-bold text-sm sm:text-base text-[#2c241d] dark:text-[#f4efe8] truncate tabular-nums">
                {activeNotes.length} {activeNotes.length === 1 ? 'Note' : 'Notes'}
              </p>
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
                Across {booksWithNotesCount} {booksWithNotesCount === 1 ? 'book' : 'books'}
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl surface-inset flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b]">
                Export Formats
              </p>
              <p className="font-display font-bold text-sm sm:text-base text-[#2c241d] dark:text-[#f4efe8] truncate">
                JSON &amp; CSV Ready
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                Excel &amp; Notion Friendly
              </p>
            </div>
          </div>
        </div>

        {/* Export Configuration Controls */}
        <div className="space-y-4 pt-1 relative z-10">
          {/* Step 1: Select Scope */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex flex-wrap items-center justify-between gap-2">
              <span>1. Choose Records to Export:</span>
              <span className="text-[11px] font-normal text-[#6b5d4d] dark:text-[#b3a99b]">
                Select dataset
              </span>
            </label>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setExportScope('all')}
                className={`p-3 rounded-2xl text-left border-2 transition-all cursor-pointer ${
                  exportScope === 'all'
                    ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-1 ring-amber-500/30 font-bold text-[#b45309] dark:text-amber-400 shadow-xs'
                    : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] opacity-85 hover:opacity-100 border-transparent'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-xs text-[#2c241d] dark:text-[#f4efe8]">
                    Both Sessions & Notes
                  </span>
                  {exportScope === 'all' && <Check className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />}
                </div>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
                  Complete reading history ({activeSessions.length + activeNotes.length} records)
                </p>
              </button>

              <button
                type="button"
                onClick={() => setExportScope('sessions')}
                className={`p-3 rounded-2xl text-left border-2 transition-all cursor-pointer ${
                  exportScope === 'sessions'
                    ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-1 ring-amber-500/30 font-bold text-[#b45309] dark:text-amber-400 shadow-xs'
                    : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] opacity-85 hover:opacity-100 border-transparent'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-xs text-[#2c241d] dark:text-[#f4efe8]">
                    Reading Sessions Only
                  </span>
                  {exportScope === 'sessions' && <Check className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />}
                </div>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
                  Dates, durations, page counts ({activeSessions.length} logs)
                </p>
              </button>

              <button
                type="button"
                onClick={() => setExportScope('notes')}
                className={`p-3 rounded-2xl text-left border-2 transition-all cursor-pointer ${
                  exportScope === 'notes'
                    ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-1 ring-amber-500/30 font-bold text-[#b45309] dark:text-amber-400 shadow-xs'
                    : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] opacity-85 hover:opacity-100 border-transparent'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-xs text-[#2c241d] dark:text-[#f4efe8]">
                    Book Notes Only
                  </span>
                  {exportScope === 'notes' && <Check className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />}
                </div>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
                  Page snippets, quotes, reflections ({activeNotes.length} notes)
                </p>
              </button>
            </div>
          </div>

          {/* Step 2: Select Format */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex flex-wrap items-center justify-between gap-2">
              <span>2. Choose File Format:</span>
              <span className="text-[11px] font-normal text-[#6b5d4d] dark:text-[#b3a99b]">
                Both formats are human-readable and portable
              </span>
            </label>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {/* Option A: Structured JSON */}
              <button
                type="button"
                aria-pressed={exportFormat === 'json'}
                onClick={() => setExportFormat('json')}
                className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3.5 text-left ${
                  exportFormat === 'json'
                    ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-1 ring-amber-500/35 shadow-md'
                    : 'glass-pill opacity-85 hover:opacity-100 border-transparent'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
                  <FileJson className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                      Structured JSON (.json)
                    </span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/20 text-[#92400e] dark:text-amber-300 font-bold uppercase whitespace-nowrap shrink-0">
                      JSON
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-1 leading-relaxed">
                    Hierarchical schema with overall reading metrics, book titles, page numbers, and timestamps. Ideal for personal reading logs, Notion, and code.
                  </p>
                </div>
              </button>

              {/* Option B: Spreadsheet CSV */}
              <button
                type="button"
                aria-pressed={exportFormat === 'csv'}
                onClick={() => setExportFormat('csv')}
                className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3.5 text-left ${
                  exportFormat === 'csv'
                    ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-1 ring-amber-500/35 shadow-md'
                    : 'glass-pill opacity-85 hover:opacity-100 border-transparent'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                      Spreadsheet CSV (.csv)
                    </span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-bold uppercase whitespace-nowrap shrink-0">
                      CSV
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-1 leading-relaxed">
                    RFC 4180 compliant with UTF-8 BOM. Double-click to open in Excel, Apple Numbers, Google Sheets, or import into Notion tables.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Action Button & Quick Download Buttons */}
          <div className="pt-2 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 border-t border-white/40 dark:border-white/10">
            {/* Primary Download Button */}
            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleExportData(exportScope, exportFormat)}
              className="py-3 px-6 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>
                Download {exportScope === 'all' ? 'Sessions & Notes' : exportScope === 'sessions' ? 'Reading Sessions' : 'Book Notes'} (.{exportFormat})
              </span>
            </button>

            {/* Quick 1-Click Exports */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b]">
                Quick:
              </span>
              <button
                type="button"
                onClick={() => handleExportData('sessions', 'csv')}
                className="px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-colors flex items-center gap-1 active:scale-95 cursor-pointer whitespace-nowrap"
                title="Download Sessions as CSV"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Sessions CSV</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportData('notes', 'csv')}
                className="px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-colors flex items-center gap-1 active:scale-95 cursor-pointer whitespace-nowrap"
                title="Download Notes as CSV"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Notes CSV</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportData('all', 'json')}
                className="px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-colors flex items-center gap-1 active:scale-95 cursor-pointer whitespace-nowrap"
                title="Download Reading Sessions & Notes JSON"
              >
                <FileJson className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                <span>Sessions &amp; Notes JSON</span>
              </button>
            </div>
          </div>

          {/* Export status indicator */}
          {lastExported && (
            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <div className="flex items-center gap-2">
                <CheckCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span className="tabular-nums">
                  Exported <strong className="font-bold">{lastExported.name}</strong> ({lastExported.count} records)
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-emerald-800 dark:text-emerald-400">
                {lastExported.timestamp}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Local-First & Privacy Verification */}
      <section className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm space-y-4 border border-white/60 dark:border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-2 border-b border-white/60 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">
              Local Privacy &amp; Offline Storage
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <SaveStatusBadge alwaysShow />
            <PWAInstallButton
              compact
              onInstalled={() => {
                checkBrowserPersistence().then(setStorageReport).catch(() => {});
                onShowToast?.(
                  'success',
                  'REVERIE Installed',
                  'REVERIE is now installed on your device for offline reading.'
                );
              }}
            />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-900 dark:text-emerald-200 text-xs leading-relaxed space-y-2">
          <p className="font-bold text-sm flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>100% On-Device Storage Guaranteed</span>
          </p>
          <p className="font-medium">
            Your books, covers, bookmarks, and reading history reside exclusively inside your device&apos;s IndexedDB database. REVERIE operates with 0 cloud sync, 0 external trackers, and 0 backend servers.
          </p>
        </div>

        {/* Compact Storage & Backup Status Indicator */}
        <div className="p-3.5 rounded-2xl surface-inset flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b]">
                Storage Status
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  autoBackupStatus.isBackingUp
                    ? 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                    : recoveryState.lastBackupStatus === 'error'
                    ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30'
                    : autoBackupStatus.pendingChangesCount > 0 ||
                      recoveryState.lastBackupStatus === 'pending'
                    ? 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                    : recoveryState.lastBackupStatus === 'success' || recoveryState.lastBackupAt
                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                    : 'bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#b3a99b] border border-black/10 dark:border-white/10'
                }`}
              >
                {autoBackupStatus.isBackingUp
                  ? 'Backing Up...'
                  : recoveryState.lastBackupStatus === 'error'
                  ? 'Backup Error'
                  : autoBackupStatus.pendingChangesCount > 0 ||
                    recoveryState.lastBackupStatus === 'pending'
                  ? `Pending (${Math.max(1, autoBackupStatus.pendingChangesCount || recoveryState.pendingChangesCount)})`
                  : recoveryState.lastBackupStatus === 'success' || recoveryState.lastBackupAt
                  ? 'Backed Up'
                  : 'Ready'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  storageReport?.isPersistent
                    ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20'
                    : 'bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#b3a99b] border border-black/10 dark:border-white/10'
                }`}
              >
                {storageReport?.isPersistent ? 'Persistent' : 'Best-Effort'}
              </span>
              {protectionSnapshot && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-black/5 dark:bg-white/10 text-[#6b5d4d] dark:text-[#b3a99b] border border-black/10 dark:border-white/10">
                  {protectionSnapshot.environmentLabel}
                </span>
              )}
              {protectionSnapshot && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    protectionSnapshot.offlineCapable
                      ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20'
                      : 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {protectionSnapshot.environment === 'android-capacitor'
                    ? protectionSnapshot.indexedDbAvailable
                      ? 'Offline App Ready'
                      : 'Storage Unavailable'
                    : protectionSnapshot.serviceWorkerStatus === 'active'
                    ? 'Offline SW Ready'
                    : protectionSnapshot.serviceWorkerStatus === 'installing' ||
                      protectionSnapshot.serviceWorkerStatus === 'registered'
                    ? 'Offline SW Caching'
                    : 'SW Unavailable'}
                </span>
              )}
            </div>

            {recoveryState.lastBackupStatus === 'error' && (
              <button
                type="button"
                disabled={autoBackupStatus.isBackingUp}
                onClick={() => {
                  autoBackupService.flushNow({ force: true, reason: 'manual-retry' }).catch(() => {
                    // Error state reflected in indicator
                  });
                }}
                className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold transition-colors disabled:opacity-60 cursor-pointer flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${autoBackupStatus.isBackingUp ? 'animate-spin' : ''}`} />
                <span>Retry Backup</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-2 text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
            <div>
              <span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Last successful: </span>
              <span className="tabular-nums">
                {lastBackupLabel}
              </span>
            </div>
            <div>
              <span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Last attempt: </span>
              <span className="tabular-nums">
                {lastAttemptedBackupLabel}
              </span>
            </div>
            <div>
              <span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Pending changes: </span>
              <span className="tabular-nums">
                {Math.max(0, autoBackupStatus.pendingChangesCount || recoveryState.pendingChangesCount)}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-white/25 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
            <span
              className="inline-flex items-center gap-1.5"
              title={`Local device profile ID: ${recoveryState.profileId || settings.profile?.profileId || ''}`}
            >
              <Fingerprint className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
              <span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Profile ID:</span>
              <code className="font-mono">
                {formatProfileIdShort(recoveryState.profileId || settings.profile?.profileId)}
              </code>
            </span>
            <span className="font-medium tabular-nums">
              App v{APP_VERSION} • Backup v2
            </span>
          </div>

          {recoveryState.lastBackupStatus === 'error' && recoveryState.lastBackupError && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] font-semibold text-red-700 dark:text-red-300">
                {recoveryState.lastBackupError}
              </p>
              <button
                type="button"
                onClick={async () => {
                  const ok = await diagnosticsService.copyReportToClipboard();
                  onShowToast?.(
                    ok ? 'success' : 'error',
                    ok ? 'Error Report Copied' : 'Copy Failed',
                    ok
                      ? 'Redacted diagnostic report copied to clipboard.'
                      : 'Clipboard access was blocked.'
                  );
                }}
                className="px-2.5 py-1 rounded-lg glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>Copy Error Report</span>
              </button>
            </div>
          )}

          {/* Compact Local Diagnostics Row */}
          <div className="pt-2 border-t border-white/25 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 flex-wrap text-[#6b5d4d] dark:text-[#b3a99b]">
              <span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">
                Local Diagnostics:
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  diagnosticLogs.length > 0
                    ? 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                    : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20'
                }`}
              >
                {diagnosticLogs.length === 0
                  ? '0 local errors'
                  : `${diagnosticLogs.length} local log${diagnosticLogs.length === 1 ? '' : 's'} (redacted)`}
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={async () => {
                  const ok = await diagnosticsService.copyReportToClipboard();
                  onShowToast?.(
                    ok ? 'success' : 'error',
                    ok ? 'Error Report Copied' : 'Copy Failed',
                    ok
                      ? 'Redacted local diagnostic report copied to clipboard.'
                      : 'Clipboard access was blocked.'
                  );
                }}
                className="px-2.5 py-1 rounded-lg glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3 text-[#b45309] dark:text-amber-400" />
                <span>Copy Report</span>
              </button>

              {diagnosticLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    diagnosticsService.clearLogs();
                    onShowToast?.(
                      'info',
                      'Diagnostic Logs Cleared',
                      'Local diagnostic logs were cleared.'
                    );
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsAboutModalOpen(true)}
                className="px-2.5 py-1 rounded-lg glass-pill text-[11px] font-bold text-[#b45309] dark:text-amber-400 hover:border-amber-500/40 cursor-pointer"
              >
                View in About
              </button>
            </div>
          </div>
        </div>

        {/* Browser Storage Persistence & Quota Diagnostics */}
        <div className="p-4 rounded-2xl surface-inset flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                Browser Persistence Status:
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  storageReport?.isPersistent
                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                }`}
              >
                {!storageReport
                  ? 'Checking...'
                  : storageReport.isPersistent
                  ? 'Persistent Protection Active'
                  : storageReport.supported
                  ? 'Best-Effort Browser Mode'
                  : 'Standard Storage Mode'}
              </span>
            </div>

            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
              {storageReport && storageReport.quotaBytes !== null
                ? `Local quota used: ${formatStorageBytes(storageReport.usageBytes)} of ${formatStorageBytes(storageReport.quotaBytes)}${
                    storageReport.percentUsed !== null ? ` (${storageReport.percentUsed}%)` : ''
                  }${
                    storageReport.remainingBytes !== null
                      ? ` • ${formatStorageBytes(storageReport.remainingBytes)} free`
                      : ''
                  }`
                : 'Checking local browser storage estimate...'}
            </p>
            {storageReport &&
              (storageReport.capacityHealth === 'warning' ||
                storageReport.capacityHealth === 'critical' ||
                storageReport.capacityHealth === 'unavailable') &&
              storageReport.capacityWarningMessage && (
                <p
                  className={`text-[11px] font-semibold flex items-start gap-1.5 pt-0.5 ${
                    storageReport.capacityHealth === 'warning'
                      ? 'text-[#92400e] dark:text-amber-300'
                      : 'text-red-700 dark:text-red-300'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{storageReport.capacityWarningMessage}</span>
                </p>
              )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {storageReport && !storageReport.isPersistent && storageReport.canPersist && (
              <button
                type="button"
                disabled={isCheckingPersistence}
                onClick={handleRequestPersistence}
                className="px-3.5 py-2 rounded-xl glass-button-primary text-white text-[11px] font-bold shadow-xs transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                {isCheckingPersistence ? 'Requesting...' : 'Protect Storage'}
              </button>
            )}
            <button
              type="button"
              disabled={isCheckingPersistence}
              onClick={async () => {
                setIsCheckingPersistence(true);
                try {
                  const [snapshot] = await Promise.all([
                    evaluatePlatformStorageProtection(),
                    new Promise((resolve) => setTimeout(resolve, 350)),
                  ]);
                  const report = snapshot.storageReport;
                  setProtectionSnapshot(snapshot);
                  setStorageReport(report);
                  setRecoveryState(storageManager.getRecoveryState());
                  const quotaText =
                    report.quotaBytes !== null
                      ? `${formatStorageBytes(report.usageBytes)} used of ${formatStorageBytes(report.quotaBytes)}${
                          report.percentUsed !== null ? ` (${report.percentUsed}%)` : ''
                        }`
                      : 'Local storage check complete';
                  onShowToast?.(
                    report.capacityHealth === 'critical' || report.capacityHealth === 'unavailable'
                      ? 'warning'
                      : report.isPersistent
                      ? 'success'
                      : 'info',
                    report.capacityHealth === 'critical'
                      ? 'Storage Nearing Limit'
                      : report.isPersistent
                      ? 'Persistent Storage Active'
                      : 'Storage Status Checked',
                    `${report.isPersistent ? 'Browser durable protection verified' : 'Best-effort browser mode'} • ${quotaText}.`
                  );
                } catch (err) {
                  onShowToast?.(
                    'error',
                    'Storage Check Failed',
                    getReadableErrorMessage(err, 'Could not inspect browser storage status.')
                  );
                } finally {
                  setIsCheckingPersistence(false);
                }
              }}
              aria-label="Refresh browser persistence status"
              className="px-3 py-2 rounded-xl glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-colors cursor-pointer disabled:opacity-60"
              title="Refresh storage quota check"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingPersistence ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Recovery Folder & Reinstall Backup Configuration */}
        <div
          ref={recoveryCardRef}
          id="local-recovery-reinstall-protection-card"
          className={`p-4 rounded-2xl surface-inset space-y-3 transition-shadow duration-300 ${
            showBackupPointer
              ? 'ring-2 ring-amber-500/60 dark:ring-amber-400/55 shadow-[0_0_24px_rgba(217,119,6,0.18)]'
              : ''
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                  Local Recovery &amp; Reinstall Protection:
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${
                    recoveryState.lastBackupStatus === 'error' ||
                    (isNativeAndroidRuntime() &&
                      (recoveryState.safPermissionState === 'revoked' ||
                        recoveryState.safPermissionState === 'missing-folder'))
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30'
                      : (isNativeAndroidRuntime() ? recoveryState.recoveryConfigured : storageReport?.isPersistent || recoveryState.recoveryConfigured)
                      ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {autoBackupStatus.isBackingUp || recoveryState.lastBackupStatus === 'pending'
                    ? 'Syncing Changes...'
                    : isNativeAndroidRuntime() && recoveryState.safPermissionState === 'revoked'
                    ? 'Permission Revoked'
                    : isNativeAndroidRuntime() && recoveryState.safPermissionState === 'missing-folder'
                    ? 'Folder Missing'
                    : isNativeAndroidRuntime() && recoveryState.safPermissionState === 'read-only'
                    ? 'Folder Read-Only'
                    : recoveryState.lastBackupStatus === 'error'
                    ? 'Sync Attention Needed'
                    : isNativeAndroidRuntime()
                    ? recoveryState.recoveryConfigured
                      ? `Folder: ${recoveryState.recoveryFolderLabel || 'Connected'}`
                      : recoveryState.recoverySkipped
                      ? 'Skipped (Optional)'
                      : 'Not Set Up'
                    : storageReport?.isPersistent
                    ? 'Persistent Storage Active'
                    : recoveryState.lastBackupDestination === 'browser-download'
                    ? 'Manual Backup Exported'
                    : recoveryState.lastBackupAt
                    ? 'Local Snapshot Verified'
                    : recoveryState.recoverySkipped
                    ? 'Skipped (Optional)'
                    : 'Not Set Up'}
                </span>
              </div>

              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
                {protectionSnapshot?.safHealth &&
                (protectionSnapshot.safHealth.state === 'revoked' ||
                  protectionSnapshot.safHealth.state === 'missing-folder' ||
                  protectionSnapshot.safHealth.state === 'read-only')
                  ? protectionSnapshot.safHealth.message
                  : recoveryState.lastBackupStatus === 'error' && recoveryState.lastBackupError
                  ? recoveryState.lastBackupError
                  : recoveryState.lastBackupAt
                  ? `Last backup saved: ${new Date(recoveryState.lastBackupAt).toLocaleString()}`
                  : isNativeAndroidRuntime()
                  ? 'Choose a device folder to preserve metadata, covers, bookmarks, notes, and streaks inside Reverie/.'
                  : autoBackupStatus.lastVerifiedAt
                  ? `Local IndexedDB snapshot verified: ${new Date(autoBackupStatus.lastVerifiedAt).toLocaleTimeString()}`
                  : 'Enable persistent storage or download a Schema v2 JSON backup snapshot to protect your library.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative inline-flex">
                {showBackupPointer && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-20 flex flex-col items-center"
                  >
                    <div className="animate-backup-pointer flex flex-col items-center">
                      <span className="px-2 py-0.5 rounded-lg bg-[#2c241d] dark:bg-amber-400 text-white dark:text-[#111114] text-[10px] font-bold whitespace-nowrap shadow-md">
                        Tap here
                      </span>
                      <ArrowDown className="w-5 h-5 text-[#b45309] dark:text-amber-400 drop-shadow-[0_2px_6px_rgba(217,119,6,0.45)] -mt-0.5 stroke-[2.75]" />
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  disabled={isManualBackingUp || autoBackupStatus.isBackingUp}
                  onClick={handleManualBackupNow}
                  className={`px-3.5 py-2 rounded-xl glass-button-primary text-white text-[11px] font-bold shadow-xs transition-all active:scale-95 disabled:opacity-60 cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    showBackupPointer
                      ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-[#f4efe8] dark:ring-offset-[#151519]'
                      : ''
                  }`}
                >
                  {isManualBackingUp || autoBackupStatus.isBackingUp ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{isNativeAndroidRuntime() && recoveryState.recoveryConfigured ? 'Back Up Now' : 'Backup (.json)'}</span>
                </button>
              </div>

              {onOpenRestoreBackup && (
                <button
                  type="button"
                  onClick={() => {
                    setShowBackupPointer(false);
                    onConsumeHighlightRecoveryBackup?.();
                    onOpenRestoreBackup();
                  }}
                  className="px-3.5 py-2 rounded-xl glass-pill text-[11px] font-bold text-[#b45309] dark:text-amber-400 hover:border-amber-500/45 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Restore Backup</span>
                </button>
              )}

              {onOpenRecoverySetup && (
                <button
                  type="button"
                  onClick={() => {
                    setShowBackupPointer(false);
                    onConsumeHighlightRecoveryBackup?.();
                    onOpenRecoverySetup();
                  }}
                  className="px-3.5 py-2 rounded-xl glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {recoveryState.recoveryConfigured || storageReport?.isPersistent
                    ? 'Manage Recovery'
                    : 'Configure Recovery'}
                </button>
              )}
            </div>
          </div>

          {/* Automatic Background Sync Row */}
          <div className="pt-2.5 border-t border-white/30 dark:border-white/10 space-y-2.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                  Automatic Background Backup
                </p>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                  {isNativeAndroidRuntime()
                    ? 'Batches edits while reading and writes to Reverie/Backups/ after inactivity without overwriting valid backups.'
                    : 'Verifies local snapshot health after edits without interrupting reading. Browsers cannot write arbitrary folders after a tab closes.'}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={recoveryState.autoBackupEnabled}
                onClick={() => {
                  const nextEnabled = !recoveryState.autoBackupEnabled;
                  autoBackupService.setAutoBackupEnabled(nextEnabled);
                  onShowToast?.(
                    nextEnabled ? 'success' : 'info',
                    nextEnabled ? 'Auto-Backup Enabled' : 'Auto-Backup Paused',
                    nextEnabled
                      ? isNativeAndroidRuntime()
                        ? 'Changes will quietly sync to your Reverie recovery folder.'
                        : 'Local IndexedDB snapshot checks will run automatically after edits.'
                      : 'Automatic background backup is paused. You can still back up manually anytime.'
                  );
                }}
                className={`self-start lg:self-center relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  recoveryState.autoBackupEnabled
                    ? 'bg-emerald-600 dark:bg-emerald-500'
                    : 'bg-black/20 dark:bg-white/20'
                }`}
                title="Toggle automatic background backup"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    recoveryState.autoBackupEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {recoveryState.autoBackupEnabled && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b3a99b]">
                  Backup after inactivity:
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { label: '5s', ms: 5000 },
                    { label: '15s', ms: 15000 },
                    { label: '30s', ms: 30000 },
                    { label: '60s', ms: 60000 },
                  ].map((opt) => {
                    const selected = recoveryState.inactivityDelayMs === opt.ms;
                    return (
                      <button
                        key={opt.ms}
                        type="button"
                        onClick={() => {
                          autoBackupService.setInactivityDelayMs(opt.ms);
                          onShowToast?.(
                            'info',
                            'Backup Delay Updated',
                            `Automatic backups will wait ${opt.label} after your last change.`
                          );
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                          selected
                            ? 'bg-amber-600 text-white shadow-xs'
                            : 'glass-pill text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Nightly Auto-Backup (Rolling Local Snapshot) */}
            <div className="pt-3 border-t border-white/30 dark:border-white/10 space-y-2.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                    Nightly Auto-Backup
                  </p>
                  <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
                    {nightlySnapshots[0]
                      ? `Last nightly snapshot: ${new Date(nightlySnapshots[0].createdAt).toLocaleString()} (${nightlySnapshots[0].summary.booksCount} books · ${nightlySnapshots[0].summary.streakFreezeTokensCount} freeze cards · keeping latest ${nightlySnapshots.length}/3).`
                      : 'Automatically saves a verified rolling backup snapshot every night in protected browser storage.'}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={nightlyConfig.enabled}
                  onClick={() => {
                    const updated = saveNightlyBackupConfig({ enabled: !nightlyConfig.enabled });
                    setNightlyConfig(updated);
                    onShowToast?.(
                      updated.enabled ? 'success' : 'info',
                      updated.enabled ? 'Nightly Auto-Backup Enabled' : 'Nightly Auto-Backup Paused',
                      updated.enabled
                        ? `Snapshots will run nightly at ${updated.timeHHMM}.`
                        : 'Manual backups in Settings remain available anytime.'
                    );
                  }}
                  className={`self-start lg:self-center relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    nightlyConfig.enabled
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : 'bg-black/20 dark:bg-white/20'
                  }`}
                  title="Toggle nightly automatic backup snapshot"
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                      nightlyConfig.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {nightlyConfig.enabled && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b3a99b]">
                    Nightly schedule:
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {['22:00', '23:00', '23:30', '00:00'].map((slot) => {
                      const active = nightlyConfig.timeHHMM === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => {
                            const updated = saveNightlyBackupConfig({ timeHHMM: slot });
                            setNightlyConfig(updated);
                            onShowToast?.(
                              'info',
                              'Nightly Schedule Updated',
                              `Auto-backup will run around ${slot} each night (or on next open).`
                            );
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-600 text-white shadow-xs'
                              : 'glass-pill text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
                          }`}
                        >
                          {formatTime12h(slot)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={isRunningNightlyAction}
                  onClick={async () => {
                    setIsRunningNightlyAction(true);
                    try {
                      const res = await saveNightlySnapshotNow();
                      if (res.ok) {
                        const list = await listNightlySnapshots();
                        setNightlySnapshots(list);
                        setNightlyConfig(getNightlyBackupConfig());
                        onShowToast?.(
                          'success',
                          'Nightly Snapshot Saved',
                          'Your complete library, streaks, and freeze cards are safely captured.'
                        );
                      } else {
                        onShowToast?.('error', 'Snapshot Failed', res.error || 'Could not save snapshot.');
                      }
                    } finally {
                      setIsRunningNightlyAction(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  Save Snapshot Now
                </button>

                {nightlySnapshots.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={isRunningNightlyAction}
                      onClick={async () => {
                        setIsRunningNightlyAction(true);
                        try {
                          const res = await downloadNightlySnapshot(nightlySnapshots[0].id);
                          if (res.ok) {
                            onBackupDownloaded?.({
                              fileName: res.fileName,
                              destination: 'browser-download',
                            });
                          } else {
                            onShowToast?.('error', 'Download Failed', res.error || 'Could not download snapshot.');
                          }
                        } finally {
                          setIsRunningNightlyAction(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      Download Latest
                    </button>

                    <button
                      type="button"
                      disabled={isRunningNightlyAction}
                      onClick={async () => {
                        setIsRunningNightlyAction(true);
                        try {
                          const res = await restoreNightlySnapshot(nightlySnapshots[0].id);
                          if (res.ok) {
                            await onRestoreFromNightly?.();
                            onShowToast?.(
                              'success',
                              'Nightly Snapshot Restored',
                              `Merged ${res.restoredBooks ?? 0} book records safely.`
                            );
                          } else {
                            onShowToast?.('error', 'Restore Failed', res.error || 'Could not restore snapshot.');
                          }
                        } finally {
                          setIsRunningNightlyAction(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#b45309] dark:text-amber-400 hover:border-amber-500/40 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      Restore Latest
                    </button>
                  </>
                )}
              </div>
            </div>

            {protectionSnapshot && (
              <div className="pt-2 border-t border-white/25 dark:border-white/10 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowRecoveryGuide((prev) => !prev)}
                  className="text-[11px] font-bold text-[#b45309] dark:text-amber-400 hover:underline cursor-pointer flex items-center gap-1.5"
                >
                  <span>
                    {showRecoveryGuide
                      ? `Hide ${protectionSnapshot.environmentLabel} Recovery Guide`
                      : `View ${protectionSnapshot.environmentLabel} Storage & Recovery Guide`}
                  </span>
                </button>

                {showRecoveryGuide && (
                  <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 space-y-2 text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                    <p className="font-bold text-[#2c241d] dark:text-[#f4efe8]">
                      {protectionSnapshot.recoveryGuide.title}
                    </p>
                    <p className="leading-relaxed">{protectionSnapshot.recoveryGuide.summary}</p>
                    <div className="space-y-1">
                      <p className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Recovery Steps:</p>
                      <ol className="list-decimal pl-4 space-y-1">
                        {protectionSnapshot.recoveryGuide.recoverySteps.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
                    </div>
                    <div className="space-y-1">
                      <p className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Platform Limits:</p>
                      <ul className="list-disc pl-4 space-y-1">
                        {protectionSnapshot.recoveryGuide.limitations.map((limit, i) => (
                          <li key={i}>{limit}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Reset & Danger Zone */}
      <section className="apple-glass border-red-500/30 rounded-3xl p-5 sm:p-7 shadow-sm space-y-4 border border-red-500/20">
        <div className="flex items-center gap-2.5 pb-2 border-b border-red-500/20 text-red-700 dark:text-red-400">
          <Database className="w-5 h-5" />
          <h2 className="font-display font-bold text-base">Database Operations</h2>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 rounded-2xl bg-red-500/10 border border-red-500/20">
          <div className="min-w-0">
            <h3 className="font-display font-bold text-sm text-red-900 dark:text-red-300">Reset Local REVERIE</h3>
            <p className="text-xs text-red-700 dark:text-red-400 font-medium">
              Restore default libraries and pre-loaded classic books. (Original PDF/EPUB files on your device will NEVER be deleted).
            </p>
          </div>
          <button
            onClick={() => setShowResetConfirm(true)}
            className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-all shadow-sm shadow-red-600/25 shrink-0 whitespace-nowrap cursor-pointer self-start lg:self-auto"
          >
            Reset Library
          </button>
        </div>
      </section>

      {/* Reset Confirmation Dialog */}
      <ModalShell
        isOpen={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        ariaLabelledBy="reset-confirm-modal-title"
        panelClassName="apple-glass-frosted border-2 border-red-500/40 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl my-auto text-[#2c241d] dark:text-[#f4efe8]"
      >
        <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
          <AlertTriangle className="w-6 h-6 shrink-0" />
          <h2 id="reset-confirm-modal-title" className="font-display font-bold text-lg">Reset Local REVERIE?</h2>
        </div>
        <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed font-medium">
          This will reset custom covers, library spaces, bookmarks, and reading history to initial sample defaults. Your actual document files on disk remain safe and untouched.
        </p>
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            onClick={() => setShowResetConfirm(false)}
            className="px-4 py-2 rounded-xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#b3a99b] whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              setShowResetConfirm(false);
              onResetDatabase();
            }}
            className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 shadow-md shadow-red-600/25 whitespace-nowrap shrink-0"
          >
            Confirm Reset
          </button>
        </div>
      </ModalShell>

      {/* Book Upload Confirmation Modal with live metadata inspection */}
      <UploadConfirmationModal
        isOpen={showConfirmModal}
        onClose={() => {
          setShowConfirmModal(false);
          setPendingUploadFiles([]);
        }}
        files={pendingUploadFiles}
        libraries={libraries}
        onConfirmUpload={async (filesToUpload, options) => {
          if (!onImportFiles) return { count: 0 };
          return await onImportFiles(filesToUpload, options);
        }}
        onOpenBook={onOpenBook}
        onNavigateToLibrary={onNavigateToLibrary}
      />

      {/* About The Developer & Formspree Feedback Dialog */}
      <AboutFeedbackModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
        onShowToast={onShowToast}
      />

      {/* Interactive Circular Clock Time Picker Modal */}
      <ClockTimePickerModal
        isOpen={activeClockTarget !== null}
        title={
          activeClockTarget === 'daily'
            ? 'Daily Reading Reminder'
            : 'Evening Daily Goal Nudge'
        }
        initialTime={
          activeClockTarget === 'daily'
            ? notifSettings.dailyReminderTime
            : notifSettings.eveningGoalNudgeTime
        }
        onCancel={() => setActiveClockTarget(null)}
        onApply={(nextTime24h) => {
          if (activeClockTarget) {
            void handleApplyClockTime(activeClockTarget, nextTime24h);
          }
        }}
      />
    </div>
  );
});

SettingsView.displayName = 'SettingsView';
