import {
  DB_NAME,
  DB_VERSION,
  getDB,
  resetDBConnection,
  initializeDatabase,
  onStorageMutation,
  StorageMutationScope,
  StorageMutationMeta,
  getAllBooks,
  getBooksByLibrary,
  getBookById,
  saveBook,
  deleteBook,
  importBookAtomically,
  storeBookFile,
  getBookFile,
  hasBookFile,
  getStoredBookFileIds,
  getAllLibraries,
  saveLibrary,
  deleteLibrary,
  getProgress,
  getAllProgress,
  saveProgress,
  getBookmarksForBook,
  getAllBookmarks,
  saveBookmark,
  deleteBookmark,
  getNotesForBook,
  getAllBookNotes,
  saveBookNote,
  deleteBookNote,
  getAllReadingSessions,
  getSessionsByBook,
  getSessionsByDate,
  recordReadingSession,
  deleteReadingSession,
  getUserSettings,
  saveUserSettings,
  getMirroredStreakFreezeState,
  saveMirroredStreakFreezeState,
  clearMirroredStreakFreezeState,
  getMirroredDailyAppUsage,
  saveMirroredDailyAppUsage,
  clearMirroredDailyAppUsage,
  getSearchHistory,
  addSearchHistory,
  removeSearchHistory,
  clearSearchHistory,
  resetDatabaseToDefaults,
  inspectLocalDatabasePresence,
  getLatestLocalModificationTimestamp,
  LocalDatabasePresence,
} from '../db/storage';
import {
  getStoredLocalProfileId,
  isValidProfileUuid,
  resolveOrCreateLocalProfileId,
  setStoredLocalProfileId,
} from './localProfile';
import {
  autoSaveEngine,
  type SaveStatus,
  type SaveEngineState,
} from './autoSaveEngine';
import type {
  Book,
  Library,
  Bookmark,
  BookNote,
  ReadingProgress,
  ReadingSession,
  StreakFreezeState,
  UserSettings,
} from '../types';
import { safeStorageGet, safeStorageSet, safeStorageRemove } from '../utils/safeBrowser';
import {
  loadDailyAppUsage,
  saveDailyAppUsage,
  clearDailyAppUsage,
  sanitizeDailyAppUsageMap,
  mergeDailyAppUsageMaps,
  loadStreakFreezeState,
  saveStreakFreezeState,
  clearStreakFreezeState,
  sanitizeStreakFreezeState,
  mergeStreakFreezeStates,
} from '../utils/streakTracker';

const RECOVERY_STATE_KEY = 'reverie_recovery_state_v1';
const DARK_MODE_KEY = 'reverie_dark_mode';

export type RecoveryPlatform = 'android-capacitor' | 'browser-pwa' | 'browser-web';
export type PersistenceStatus = 'persistent' | 'best-effort' | 'unknown';
export type BackupSyncStatus = 'idle' | 'pending' | 'success' | 'error';
export type SafPermissionState =
  | 'granted'
  | 'revoked'
  | 'missing-folder'
  | 'read-only'
  | 'unconfigured'
  | 'unavailable';

export const DEFAULT_BACKUP_INACTIVITY_MS = 15000;

export interface RecoveryStorageState {
  platform: RecoveryPlatform;
  profileId: string | null;
  persistenceStatus: PersistenceStatus;
  isPersistent: boolean;
  recoveryConfigured: boolean;
  recoverySkipped: boolean;
  recoveryFolderUri: string | null;
  recoveryFolderLabel: string | null;
  safPermissionState?: SafPermissionState;
  autoBackupEnabled: boolean;
  inactivityDelayMs: number;
  lastBackupAt: string | null;
  lastAttemptedBackupAt: string | null;
  pendingChangesCount: number;
  lastBackupStatus: BackupSyncStatus;
  lastBackupError: string | null;
  lastBackupChecksum: string | null;
  lastBackupDestination: 'android-saf' | 'browser-download' | 'local-snapshot' | null;
  quotaUsageBytes: number | null;
  quotaTotalBytes: number | null;
  schemaVersion: number;
}

export interface DatabaseDiagnostics {
  dbName: string;
  dbVersion: number;
  stores: Array<{
    name: string;
    indexes: string[];
    count: number;
  }>;
}

export interface LibrarySnapshotCounts {
  books: number;
  storedBinaries: number;
  libraries: number;
  bookmarks: number;
  notes: number;
  progressEntries: number;
  sessions: number;
  streakTrackedDays: number;
}

export interface StorageChangeNotification {
  reason: 'init' | 'recovery-state' | 'preferences' | StorageMutationScope;
  source?: string;
  important?: boolean;
  timestamp: string;
}

type StorageStateListener = (notification: StorageChangeNotification) => void;

export function detectRuntimePlatform(): RecoveryPlatform {
  if (typeof window === 'undefined') return 'browser-web';
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    matchMedia?: (query: string) => MediaQueryList;
    navigator?: Navigator & { standalone?: boolean };
  };

  if (win.Capacitor?.isNativePlatform?.() && win.Capacitor.getPlatform?.() === 'android') {
    return 'android-capacitor';
  }

  const isStandalonePwa =
    Boolean(win.matchMedia?.('(display-mode: standalone)')?.matches) ||
    Boolean(win.matchMedia?.('(display-mode: minimal-ui)')?.matches) ||
    Boolean(win.matchMedia?.('(display-mode: fullscreen)')?.matches) ||
    Boolean(win.matchMedia?.('(display-mode: window-controls-overlay)')?.matches) ||
    Boolean(win.navigator?.standalone);

  return isStandalonePwa ? 'browser-pwa' : 'browser-web';
}

function getDefaultRecoveryState(): RecoveryStorageState {
  return {
    platform: detectRuntimePlatform(),
    profileId: getStoredLocalProfileId(),
    persistenceStatus: 'unknown',
    isPersistent: false,
    recoveryConfigured: false,
    recoverySkipped: false,
    recoveryFolderUri: null,
    recoveryFolderLabel: null,
    safPermissionState: 'unconfigured',
    autoBackupEnabled: true,
    inactivityDelayMs: DEFAULT_BACKUP_INACTIVITY_MS,
    lastBackupAt: null,
    lastAttemptedBackupAt: null,
    pendingChangesCount: 0,
    lastBackupStatus: 'idle',
    lastBackupError: null,
    lastBackupChecksum: null,
    lastBackupDestination: null,
    quotaUsageBytes: null,
    quotaTotalBytes: null,
    schemaVersion: DB_VERSION,
  };
}

class ReverieStorageManager {
  private listeners = new Set<StorageStateListener>();
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private unsubscribeDbMutations: (() => void) | null = null;

  constructor() {
    this.unsubscribeDbMutations = onStorageMutation((scope, meta?: StorageMutationMeta) => {
      this.emitChange(scope, {
        source: meta?.operation || scope,
        important: meta?.important,
      });
    });
  }

  private emitChange(
    reason: StorageChangeNotification['reason'],
    meta?: { source?: string; important?: boolean }
  ): void {
    const payload: StorageChangeNotification = {
      reason,
      source: meta?.source,
      important: meta?.important,
      timestamp: new Date().toISOString(),
    };
    this.listeners.forEach((listener) => {
      try {
        listener(payload);
      } catch {
        // Keep storage notifications fault-tolerant
      }
    });
  }

  subscribe(listener: StorageStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async init(force = false): Promise<void> {
    if (this.initialized && !force) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        await initializeDatabase();
        const [settings, mirroredUsage, mirroredFreeze] = await Promise.all([
          getUserSettings(),
          getMirroredDailyAppUsage(),
          getMirroredStreakFreezeState(),
        ]);

        // Reconcile dailyAppUsage & StreakFreezeState between localStorage and IndexedDB mirrors
        const localUsage = loadDailyAppUsage();
        if (mirroredUsage) {
          const reconciledUsage = mergeDailyAppUsageMaps(localUsage, mirroredUsage);
          if (JSON.stringify(reconciledUsage) !== JSON.stringify(localUsage)) {
            saveDailyAppUsage(reconciledUsage);
          }
          if (JSON.stringify(reconciledUsage) !== JSON.stringify(sanitizeDailyAppUsageMap(mirroredUsage))) {
            saveMirroredDailyAppUsage(reconciledUsage).catch(() => {});
          }
        } else if (Object.keys(localUsage).length > 0) {
          saveMirroredDailyAppUsage(localUsage).catch(() => {});
        }

        const localFreeze = loadStreakFreezeState();
        if (mirroredFreeze) {
          const safeMirroredFreeze = sanitizeStreakFreezeState(mirroredFreeze);
          const reconciledFreeze = mergeStreakFreezeStates(localFreeze, safeMirroredFreeze);
          if (JSON.stringify(reconciledFreeze) !== JSON.stringify(localFreeze)) {
            saveStreakFreezeState(reconciledFreeze);
          }
          if (JSON.stringify(reconciledFreeze) !== JSON.stringify(safeMirroredFreeze)) {
            saveMirroredStreakFreezeState(reconciledFreeze).catch(() => {});
          }
        } else if (
          localFreeze.tokens > 0 ||
          localFreeze.frozenDates.length > 0 ||
          localFreeze.claimedSpinDates.length > 0 ||
          localFreeze.spinHistory.length > 0
        ) {
          saveMirroredStreakFreezeState(localFreeze).catch(() => {});
        }

        const { profileId } = resolveOrCreateLocalProfileId([settings.profile?.profileId]);
        // Ensure recovery state metadata reflects current runtime platform & UUID profileId without wiping user flags
        const current = this.getRecoveryState();
        const detected = detectRuntimePlatform();
        if (
          current.platform !== detected ||
          current.schemaVersion !== DB_VERSION ||
          current.profileId !== profileId
        ) {
          this.saveRecoveryState({
            ...current,
            profileId,
            platform: detected,
            schemaVersion: DB_VERSION,
          });
        }
        this.initialized = true;
        this.emitChange('init');
      })().finally(() => {
        this.initPromise = null;
      });
    }
    return this.initPromise;
  }

  getRecoveryState(): RecoveryStorageState {
    const defaults = getDefaultRecoveryState();
    const raw = safeStorageGet('local', RECOVERY_STATE_KEY);
    if (!raw) return defaults;
    try {
      const parsed = JSON.parse(raw) as Partial<RecoveryStorageState>;
      if (!parsed || typeof parsed !== 'object') return defaults;
      const delay =
        typeof parsed.inactivityDelayMs === 'number' && Number.isFinite(parsed.inactivityDelayMs)
          ? Math.min(300000, Math.max(2000, Math.round(parsed.inactivityDelayMs)))
          : DEFAULT_BACKUP_INACTIVITY_MS;
      const pending =
        typeof parsed.pendingChangesCount === 'number' && Number.isFinite(parsed.pendingChangesCount)
          ? Math.max(0, Math.floor(parsed.pendingChangesCount))
          : 0;
      const validProfileId = isValidProfileUuid(parsed.profileId)
        ? parsed.profileId.trim()
        : getStoredLocalProfileId();
      return {
        ...defaults,
        ...parsed,
        profileId: validProfileId,
        inactivityDelayMs: delay,
        pendingChangesCount: pending,
        platform: detectRuntimePlatform(),
        schemaVersion: DB_VERSION,
      };
    } catch {
      return defaults;
    }
  }

  private saveRecoveryState(nextState: RecoveryStorageState): void {
    safeStorageSet('local', RECOVERY_STATE_KEY, JSON.stringify(nextState));
  }

  updateRecoveryState(patch: Partial<RecoveryStorageState>): RecoveryStorageState {
    const current = this.getRecoveryState();
    const rawNext: RecoveryStorageState = {
      ...current,
      ...patch,
      platform: detectRuntimePlatform(),
      schemaVersion: DB_VERSION,
    };
    rawNext.inactivityDelayMs =
      typeof rawNext.inactivityDelayMs === 'number' && Number.isFinite(rawNext.inactivityDelayMs)
        ? Math.min(300000, Math.max(2000, Math.round(rawNext.inactivityDelayMs)))
        : DEFAULT_BACKUP_INACTIVITY_MS;
    rawNext.pendingChangesCount =
      typeof rawNext.pendingChangesCount === 'number' && Number.isFinite(rawNext.pendingChangesCount)
        ? Math.max(0, Math.floor(rawNext.pendingChangesCount))
        : 0;

    this.saveRecoveryState(rawNext);
    this.emitChange('recovery-state');
    return rawNext;
  }

  resetRecoveryState(): void {
    safeStorageRemove('local', RECOVERY_STATE_KEY);
    this.emitChange('recovery-state');
  }

  // Diagnostics & Snapshot Telemetry
  async getDatabaseDiagnostics(): Promise<DatabaseDiagnostics> {
    const db = await getDB();
    const storeNames = Array.from(db.objectStoreNames);
    const tx = db.transaction(storeNames, 'readonly');

    const stores = await Promise.all(
      storeNames.map(async (name) => {
        const store = tx.objectStore(name);
        const count = await store.count();
        return {
          name,
          indexes: Array.from(store.indexNames),
          count,
        };
      })
    );
    await tx.done;

    return {
      dbName: DB_NAME,
      dbVersion: DB_VERSION,
      stores,
    };
  }

  async getSnapshotCounts(): Promise<LibrarySnapshotCounts> {
    const db = await getDB();
    const [
      books,
      storedBinaries,
      libraries,
      bookmarks,
      notes,
      progressEntries,
      sessions,
    ] = await Promise.all([
      db.count('books'),
      db.count('files'),
      db.count('libraries'),
      db.count('bookmarks'),
      db.count('notes'),
      db.count('progress'),
      db.count('sessions'),
    ]);

    const appUsage = loadDailyAppUsage();

    return {
      books,
      storedBinaries,
      libraries,
      bookmarks,
      notes,
      progressEntries,
      sessions,
      streakTrackedDays: Object.keys(appUsage).length,
    };
  }

  async getLocalProfileId(): Promise<string> {
    const settings = await getUserSettings();
    const currentRecoveryId = this.getRecoveryState().profileId;
    const { profileId } = resolveOrCreateLocalProfileId([
      settings.profile?.profileId,
      currentRecoveryId,
    ]);
    if (currentRecoveryId !== profileId) {
      this.saveRecoveryState({ ...this.getRecoveryState(), profileId });
    }
    return profileId;
  }

  adoptProfileId(profileId: string): string | null {
    if (!isValidProfileUuid(profileId)) return null;
    const normalized = profileId.trim();
    setStoredLocalProfileId(normalized);
    this.updateRecoveryState({ profileId: normalized });
    return normalized;
  }

  async inspectLocalDataPresence(): Promise<
    LocalDatabasePresence & {
      streakTrackedDays: number;
      hasStreakActivity: boolean;
      hasExistingLocalData: boolean;
    }
  > {
    const base = await inspectLocalDatabasePresence();
    const appUsage = loadDailyAppUsage();
    const freeze = loadStreakFreezeState();
    const streakTrackedDays = Object.keys(appUsage).length;
    const hasStreakActivity =
      streakTrackedDays > 0 ||
      freeze.tokens > 0 ||
      freeze.frozenDates.length > 0 ||
      freeze.claimedSpinDates.length > 0 ||
      freeze.spinHistory.length > 0;
    const hasExistingLocalData = base.hasExistingUserData || hasStreakActivity;
    return {
      ...base,
      isFreshDefaultsOnly: !hasExistingLocalData,
      streakTrackedDays,
      hasStreakActivity,
      hasExistingLocalData,
    };
  }

  // Centralized Save Engine Status & Control
  getSaveStatus(): SaveEngineState {
    return autoSaveEngine.getState();
  }

  subscribeSaveStatus(listener: (state: SaveEngineState) => void): () => void {
    return autoSaveEngine.subscribe(listener);
  }

  waitForPendingSaves(): Promise<void> {
    return autoSaveEngine.whenIdle();
  }

  retryFailedSaves(): Promise<boolean> {
    return autoSaveEngine.retryFailed();
  }

  resetDBConnection = resetDBConnection;

  // IndexedDB Book Operations
  getAllBooks = getAllBooks;
  getBooksByLibrary = getBooksByLibrary;
  getBookById = getBookById;
  saveBook = saveBook;
  deleteBook = deleteBook;
  importBookAtomically = importBookAtomically;

  async updateBookMetadata(bookId: string, patch: Partial<Omit<Book, 'id'>>): Promise<Book | undefined> {
    const existing = await getBookById(bookId);
    if (!existing) return undefined;
    const updated: Book = {
      ...existing,
      ...patch,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    await saveBook(updated);
    return updated;
  }

  async updateBookCover(bookId: string, coverUrl: string): Promise<Book | undefined> {
    return this.updateBookMetadata(bookId, { coverUrl });
  }

  // Book Binary Operations
  storeBookFile = storeBookFile;
  getBookFile = getBookFile;
  hasBookFile = hasBookFile;
  getStoredBookFileIds = getStoredBookFileIds;

  // Library Operations
  getAllLibraries = getAllLibraries;
  saveLibrary = saveLibrary;
  deleteLibrary = deleteLibrary;

  // Progress Operations
  getProgress = getProgress;
  getAllProgress = getAllProgress;
  saveProgress = saveProgress;

  // Bookmark Operations
  getBookmarksForBook = getBookmarksForBook;
  getAllBookmarks = getAllBookmarks;
  saveBookmark = saveBookmark;
  deleteBookmark = deleteBookmark;

  // Book Notes Operations
  getNotesForBook = getNotesForBook;
  getAllBookNotes = getAllBookNotes;
  saveBookNote = saveBookNote;
  deleteBookNote = deleteBookNote;

  // Reading Sessions Operations
  getAllReadingSessions = getAllReadingSessions;
  getSessionsByBook = getSessionsByBook;
  getSessionsByDate = getSessionsByDate;
  recordReadingSession = recordReadingSession;
  deleteReadingSession = deleteReadingSession;

  // User Settings Operations
  getUserSettings = getUserSettings;
  saveUserSettings = saveUserSettings;
  getLatestLocalModificationTimestamp = getLatestLocalModificationTimestamp;

  async updateUserSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
    const current = await getUserSettings();
    const updated: UserSettings = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
      dailyGoal: patch.dailyGoal ? { ...current.dailyGoal, ...patch.dailyGoal } : current.dailyGoal,
      profile: patch.profile ? { ...current.profile, ...patch.profile } : current.profile,
      homeBanner: patch.homeBanner
        ? { ...current.homeBanner, ...patch.homeBanner }
        : current.homeBanner,
    };
    await saveUserSettings(updated);
    return updated;
  }

  // LocalStorage Preferences, Streaks & Search History
  hasExplicitDarkModePreference(): boolean {
    return safeStorageGet('local', DARK_MODE_KEY) !== null;
  }

  getDarkMode(): boolean {
    const val = safeStorageGet('local', DARK_MODE_KEY);
    return val === 'true';
  }

  setDarkMode(enabled: boolean): void {
    const ok = safeStorageSet('local', DARK_MODE_KEY, String(enabled));
    autoSaveEngine.recordPreferenceWrite('theme', ok, ok ? undefined : 'Could not persist theme preference.');
    this.emitChange('preferences', { source: 'theme' });
  }

  getDailyAppUsage(): Record<string, number> {
    return loadDailyAppUsage();
  }

  async getResolvedDailyAppUsage(): Promise<Record<string, number>> {
    const localUsage = loadDailyAppUsage();
    const mirroredUsage = await getMirroredDailyAppUsage();
    if (!mirroredUsage) return localUsage;
    const merged = mergeDailyAppUsageMaps(localUsage, mirroredUsage);
    if (JSON.stringify(merged) !== JSON.stringify(localUsage)) {
      saveDailyAppUsage(merged);
    }
    return merged;
  }

  saveDailyAppUsage(
    usage: Record<string, number>,
    options?: { source?: 'usage-tick' | 'usage-milestone' | 'restore' }
  ): void {
    const sanitized = sanitizeDailyAppUsageMap(usage);
    const ok = saveDailyAppUsage(sanitized);
    if (options?.source !== 'usage-tick') {
      saveMirroredDailyAppUsage(sanitized).catch(() => {});
    }
    autoSaveEngine.recordPreferenceWrite('usage', ok, ok ? undefined : 'Could not persist daily reading usage.');
    this.emitChange('preferences', { source: options?.source || 'usage-milestone' });
  }

  async saveDailyAppUsageAsync(
    usage: Record<string, number>,
    options?: { source?: 'usage-tick' | 'usage-milestone' | 'restore' }
  ): Promise<void> {
    const sanitized = sanitizeDailyAppUsageMap(usage);
    const ok = saveDailyAppUsage(sanitized);
    await saveMirroredDailyAppUsage(sanitized).catch(() => {});
    autoSaveEngine.recordPreferenceWrite('usage', ok, ok ? undefined : 'Could not persist daily reading usage.');
    this.emitChange('preferences', { source: options?.source || 'usage-milestone' });
  }

  clearDailyAppUsage(): void {
    clearDailyAppUsage();
    clearMirroredDailyAppUsage().catch(() => {});
    this.emitChange('preferences', { source: 'usage-milestone' });
  }

  getStreakFreezeState(): StreakFreezeState {
    return loadStreakFreezeState();
  }

  async getResolvedStreakFreezeState(): Promise<StreakFreezeState> {
    const localFreeze = loadStreakFreezeState();
    const mirroredFreeze = await getMirroredStreakFreezeState();
    if (!mirroredFreeze) return localFreeze;
    const merged = mergeStreakFreezeStates(localFreeze, sanitizeStreakFreezeState(mirroredFreeze));
    if (JSON.stringify(merged) !== JSON.stringify(localFreeze)) {
      saveStreakFreezeState(merged);
    }
    return merged;
  }

  saveStreakFreezeState(state: StreakFreezeState): void {
    const sanitized = sanitizeStreakFreezeState(state);
    const ok = saveStreakFreezeState(sanitized);
    saveMirroredStreakFreezeState(sanitized).catch(() => {});
    autoSaveEngine.recordPreferenceWrite(
      'streak-freeze',
      ok,
      ok ? undefined : 'Could not persist streak freeze state.'
    );
    this.emitChange('preferences', { source: 'streak-freeze', important: true });
  }

  async saveStreakFreezeStateAsync(state: StreakFreezeState): Promise<void> {
    const sanitized = sanitizeStreakFreezeState(state);
    const ok = saveStreakFreezeState(sanitized);
    await saveMirroredStreakFreezeState(sanitized).catch(() => {});
    autoSaveEngine.recordPreferenceWrite(
      'streak-freeze',
      ok,
      ok ? undefined : 'Could not persist streak freeze state.'
    );
    this.emitChange('preferences', { source: 'streak-freeze', important: true });
  }

  clearStreakFreezeState(): void {
    clearStreakFreezeState();
    clearMirroredStreakFreezeState().catch(() => {});
    this.emitChange('preferences', { source: 'streak-freeze' });
  }

  getSearchHistory = getSearchHistory;
  addSearchHistory = addSearchHistory;
  removeSearchHistory = removeSearchHistory;
  clearSearchHistory = clearSearchHistory;
  resetDatabaseToDefaults = resetDatabaseToDefaults;

  dispose(): void {
    if (this.unsubscribeDbMutations) {
      this.unsubscribeDbMutations();
      this.unsubscribeDbMutations = null;
    }
    this.listeners.clear();
  }
}

export const storageManager = new ReverieStorageManager();

export type {
  Book,
  Library,
  Bookmark,
  BookNote,
  ReadingProgress,
  ReadingSession,
  UserSettings,
  StorageMutationScope,
  SaveStatus,
  SaveEngineState,
};
