import { isNativeAndroidRuntime } from '../native/reverieRecovery';
import {
  downloadReverieBackupV2,
  serializeReverieBackupV2,
  writeBackupToAndroidRecoveryFolder,
} from './backupService';
import {
  DEFAULT_BACKUP_INACTIVITY_MS,
  storageManager,
  StorageChangeNotification,
} from './storageManager';
import { recordDiagnosticError } from './diagnosticsService';

const DEFAULT_IMPORTANT_BACKUP_DELAY_MS = 300;
const DEFAULT_RETRY_COOLDOWN_MS = 10000;
const DEFAULT_STARTUP_FLUSH_DELAY_MS = 400;

const TRIGGERABLE_REASONS = new Set<StorageChangeNotification['reason']>([
  'books',
  'libraries',
  'bookmarks',
  'notes',
  'progress',
  'sessions',
  'settings',
  'restore',
  'preferences',
]);

export type BackupCoordinatorStatus =
  | 'idle'
  | 'pending'
  | 'backing-up'
  | 'success'
  | 'error';

export interface AutoBackupStatus {
  started: boolean;
  isBackingUp: boolean;
  status: BackupCoordinatorStatus;
  pendingChangesCount: number;
  inactivityDelayMs: number;
  lastChangeReason: string | null;
  lastSuccessfulBackupAt: string | null;
  lastAttemptedBackupAt: string | null;
  lastVerifiedAt: string | null;
  lastBackupChecksum: string | null;
  lastSkippedAt: string | null;
  lastError: string | null;
}

export interface AutoBackupRunResult {
  ok: boolean;
  skipped?: boolean;
  destination: 'android-saf' | 'browser-verified' | 'none';
  checksum?: string;
  error?: string;
}

export interface ManualBackupResult {
  ok: boolean;
  destination: 'android-saf' | 'browser-download';
  fileName?: string;
  needsFolderSetup?: boolean;
  error?: string;
}

type AutoBackupListener = (status: AutoBackupStatus) => void;

class ReverieAutoBackupService {
  private started = false;
  private isBackingUp = false;
  private status: BackupCoordinatorStatus = 'idle';
  private rerunRequested = false;
  private pendingImportant = false;
  private pendingChangesCount = 0;
  private inactivityDelayMs = DEFAULT_BACKUP_INACTIVITY_MS;
  private testingInactivityOverrideMs: number | null = null;
  private importantDelayMs = DEFAULT_IMPORTANT_BACKUP_DELAY_MS;
  private retryCooldownMs = DEFAULT_RETRY_COOLDOWN_MS;
  private startupFlushDelayMs = DEFAULT_STARTUP_FLUSH_DELAY_MS;

  private lastChangeReason: string | null = null;
  private lastVerifiedAt: string | null = null;
  private lastSkippedAt: string | null = null;
  private lastAttemptedBackupAt: string | null = null;
  private lastError: string | null = null;
  private lastFailedAttemptMs = 0;

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private activePromise: Promise<AutoBackupRunResult> | null = null;
  private unsubscribeStorage: (() => void) | null = null;
  private listeners = new Set<AutoBackupListener>();

  private visibilityHandler: (() => void) | null = null;
  private pagehideHandler: (() => void) | null = null;
  private focusHandler: (() => void) | null = null;
  private onlineHandler: (() => void) | null = null;

  constructor() {
    this.syncFromRecoveryState();
  }

  private syncFromRecoveryState(): void {
    const recovery = storageManager.getRecoveryState();
    this.inactivityDelayMs =
      this.testingInactivityOverrideMs ??
      (recovery.inactivityDelayMs || DEFAULT_BACKUP_INACTIVITY_MS);
    this.pendingChangesCount = Math.max(0, recovery.pendingChangesCount || 0);
    this.lastAttemptedBackupAt = recovery.lastAttemptedBackupAt || null;
    this.lastError = recovery.lastBackupError || null;

    if (this.isBackingUp) {
      this.status = 'backing-up';
    } else if (recovery.lastBackupStatus === 'error') {
      this.status = 'error';
    } else if (this.pendingChangesCount > 0 || recovery.lastBackupStatus === 'pending') {
      this.status = 'pending';
    } else if (recovery.lastBackupStatus === 'success' || recovery.lastBackupAt) {
      this.status = 'success';
    } else {
      this.status = 'idle';
    }
  }

  getStatus(): AutoBackupStatus {
    const recovery = storageManager.getRecoveryState();
    return {
      started: this.started,
      isBackingUp: this.isBackingUp,
      status: this.isBackingUp ? 'backing-up' : this.status,
      pendingChangesCount: this.pendingChangesCount,
      inactivityDelayMs: this.inactivityDelayMs,
      lastChangeReason: this.lastChangeReason,
      lastSuccessfulBackupAt: recovery.lastBackupAt,
      lastAttemptedBackupAt: this.lastAttemptedBackupAt || recovery.lastAttemptedBackupAt,
      lastVerifiedAt: this.lastVerifiedAt,
      lastBackupChecksum: recovery.lastBackupChecksum,
      lastSkippedAt: this.lastSkippedAt,
      lastError: this.lastError ?? recovery.lastBackupError,
    };
  }

  subscribe(listener: AutoBackupListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getStatus();
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch {
        // Keep background listeners fault-tolerant
      }
    });
  }

  private clearDebounceTimer(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private clearStartupTimer(): void {
    if (this.startupTimer !== null) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }

  start(): () => void {
    if (this.started) {
      return () => this.stop();
    }
    this.started = true;
    this.syncFromRecoveryState();

    this.unsubscribeStorage = storageManager.subscribe((notification) => {
      if (notification.reason === 'recovery-state') {
        this.inactivityDelayMs =
          this.testingInactivityOverrideMs ??
          (storageManager.getRecoveryState().inactivityDelayMs || DEFAULT_BACKUP_INACTIVITY_MS);
        this.emit();
        return;
      }

      if (!TRIGGERABLE_REASONS.has(notification.reason)) {
        return;
      }

      // Ignore noisy sub-minute 5s usage ticks so continuous reading never starves the inactivity window
      if (notification.source === 'usage-tick') {
        return;
      }

      const changeLabel = notification.source || notification.reason;
      if (notification.important) {
        this.scheduleBackup(changeLabel, { immediate: true });
      } else {
        this.scheduleBackup(changeLabel);
      }
    });

    const handleResumeOrConnectivity = () => {
      this.retryIfNeeded('lifecycle-resume').catch(() => {
        // Safe non-blocking retry
      });
    };

    const handleBackgroundAndroidFlush = () => {
      if (!isNativeAndroidRuntime()) return;
      const recovery = storageManager.getRecoveryState();
      if (
        recovery.autoBackupEnabled &&
        recovery.recoveryConfigured &&
        recovery.recoveryFolderUri &&
        (this.pendingChangesCount > 0 || recovery.pendingChangesCount > 0)
      ) {
        this.flushNow({ reason: 'android-background-transition' }).catch(() => {
          // Non-blocking best-effort SAF flush before Android suspends WebView
        });
      }
    };

    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (document.visibilityState === 'visible') {
          handleResumeOrConnectivity();
        } else if (document.visibilityState === 'hidden') {
          handleBackgroundAndroidFlush();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.focusHandler = handleResumeOrConnectivity;
      this.onlineHandler = handleResumeOrConnectivity;
      this.pagehideHandler = handleBackgroundAndroidFlush;
      window.addEventListener('focus', this.focusHandler);
      window.addEventListener('online', this.onlineHandler);
      window.addEventListener('pagehide', this.pagehideHandler);
    }

    const recovery = storageManager.getRecoveryState();
    const hasUnfinishedBackup =
      this.pendingChangesCount > 0 ||
      recovery.lastBackupStatus === 'pending' ||
      recovery.lastBackupStatus === 'error';

    if (recovery.autoBackupEnabled && hasUnfinishedBackup) {
      this.clearStartupTimer();
      this.startupTimer = setTimeout(() => {
        this.startupTimer = null;
        if (!this.started) return;
        this.flushNow({ reason: 'startup-recovery' }).catch(() => {
          // Non-blocking startup recovery attempt
        });
      }, this.startupFlushDelayMs);
    }

    this.emit();
    return () => this.stop();
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;

    this.clearDebounceTimer();
    this.clearStartupTimer();
    this.pendingImportant = false;

    if (this.unsubscribeStorage) {
      this.unsubscribeStorage();
      this.unsubscribeStorage = null;
    }

    if (typeof document !== 'undefined' && this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }

    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      if (this.focusHandler) {
        window.removeEventListener('focus', this.focusHandler);
        this.focusHandler = null;
      }
      if (this.onlineHandler) {
        window.removeEventListener('online', this.onlineHandler);
        this.onlineHandler = null;
      }
      if (this.pagehideHandler) {
        window.removeEventListener('pagehide', this.pagehideHandler);
        this.pagehideHandler = null;
      }
    }

    this.emit();
  }

  setAutoBackupEnabled(enabled: boolean): void {
    storageManager.updateRecoveryState({ autoBackupEnabled: enabled });
    if (!enabled) {
      this.clearDebounceTimer();
      this.pendingImportant = false;
    } else if (this.pendingChangesCount > 0 || this.status === 'error') {
      this.armTimer(this.pendingImportant ? this.importantDelayMs : this.inactivityDelayMs);
    }
    this.emit();
  }

  setInactivityDelayMs(delayMs: number): void {
    this.testingInactivityOverrideMs = null;
    const updated = storageManager.updateRecoveryState({ inactivityDelayMs: delayMs });
    this.inactivityDelayMs = updated.inactivityDelayMs;
    if (updated.autoBackupEnabled && this.debounceTimer !== null && !this.pendingImportant) {
      this.armTimer(this.inactivityDelayMs);
    }
    this.emit();
  }

  /**
   * Testing helper for fast deterministic timing verification.
   */
  setTimingForTesting(options: {
    inactivityDelayMs?: number | null;
    importantDelayMs?: number;
    retryCooldownMs?: number;
    startupFlushDelayMs?: number;
  }): void {
    if (options.inactivityDelayMs === null) {
      this.testingInactivityOverrideMs = null;
      this.inactivityDelayMs =
        storageManager.getRecoveryState().inactivityDelayMs || DEFAULT_BACKUP_INACTIVITY_MS;
    } else if (typeof options.inactivityDelayMs === 'number') {
      this.testingInactivityOverrideMs = Math.max(0, options.inactivityDelayMs);
      this.inactivityDelayMs = this.testingInactivityOverrideMs;
    }
    if (typeof options.importantDelayMs === 'number') {
      this.importantDelayMs = Math.max(0, options.importantDelayMs);
    }
    if (typeof options.retryCooldownMs === 'number') {
      this.retryCooldownMs = Math.max(0, options.retryCooldownMs);
    }
    if (typeof options.startupFlushDelayMs === 'number') {
      this.startupFlushDelayMs = Math.max(0, options.startupFlushDelayMs);
    }
  }

  resetForTesting(): void {
    this.stop();
    this.isBackingUp = false;
    this.status = 'idle';
    this.rerunRequested = false;
    this.pendingImportant = false;
    this.pendingChangesCount = 0;
    this.testingInactivityOverrideMs = null;
    this.inactivityDelayMs = DEFAULT_BACKUP_INACTIVITY_MS;
    this.importantDelayMs = DEFAULT_IMPORTANT_BACKUP_DELAY_MS;
    this.retryCooldownMs = DEFAULT_RETRY_COOLDOWN_MS;
    this.startupFlushDelayMs = DEFAULT_STARTUP_FLUSH_DELAY_MS;
    this.lastChangeReason = null;
    this.lastVerifiedAt = null;
    this.lastSkippedAt = null;
    this.lastAttemptedBackupAt = null;
    this.lastError = null;
    this.lastFailedAttemptMs = 0;
    this.activePromise = null;
  }

  private armTimer(delayMs: number): void {
    this.clearDebounceTimer();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.flushNow({
        reason: this.lastChangeReason || 'inactivity-timer',
      }).catch(() => {
        // Non-blocking background backup sync
      });
    }, Math.max(0, delayMs));
  }

  scheduleBackup(reason = 'mutation', options?: { immediate?: boolean }): void {
    const recovery = storageManager.getRecoveryState();
    this.pendingChangesCount += 1;
    this.lastChangeReason = reason;
    if (!this.isBackingUp) {
      this.status = 'pending';
    }

    // Persist pending marker immediately without disturbing last valid backup metadata
    storageManager.updateRecoveryState({
      pendingChangesCount: this.pendingChangesCount,
      lastBackupStatus: 'pending',
    });

    if (!recovery.autoBackupEnabled) {
      this.emit();
      return;
    }

    if (options?.immediate) {
      this.pendingImportant = true;
      this.emit();
      this.armTimer(this.importantDelayMs);
      return;
    }

    this.emit();

    // Preserve faster scheduled commit if an important mutation already queued one
    if (this.pendingImportant && this.debounceTimer !== null) {
      return;
    }

    this.armTimer(this.inactivityDelayMs);
  }

  triggerImmediateBackup(reason = 'important-operation'): Promise<AutoBackupRunResult> {
    this.pendingChangesCount = Math.max(1, this.pendingChangesCount + 1);
    this.lastChangeReason = reason;
    this.pendingImportant = false;
    storageManager.updateRecoveryState({
      pendingChangesCount: this.pendingChangesCount,
      lastBackupStatus: 'pending',
    });
    return this.flushNow({ reason });
  }

  async retryIfNeeded(reason = 'platform-retry'): Promise<AutoBackupRunResult> {
    const recovery = storageManager.getRecoveryState();
    if (!recovery.autoBackupEnabled) {
      return { ok: true, skipped: true, destination: 'none' };
    }
    if (this.isBackingUp) {
      return this.activePromise || { ok: true, skipped: true, destination: 'none' };
    }

    const needsRetry =
      this.status === 'error' ||
      recovery.lastBackupStatus === 'error' ||
      this.pendingChangesCount > 0 ||
      recovery.pendingChangesCount > 0;

    if (!needsRetry) {
      return { ok: true, skipped: true, destination: 'none' };
    }

    const sinceLastFailure = Date.now() - this.lastFailedAttemptMs;
    if (this.lastFailedAttemptMs > 0 && sinceLastFailure < this.retryCooldownMs) {
      return { ok: true, skipped: true, destination: 'none' };
    }

    return this.flushNow({ reason });
  }

  async flushNow(options?: { force?: boolean; reason?: string }): Promise<AutoBackupRunResult> {
    this.clearDebounceTimer();
    this.clearStartupTimer();
    this.pendingImportant = false;

    if (this.activePromise) {
      this.rerunRequested = true;
      return this.activePromise;
    }

    const recovery = storageManager.getRecoveryState();
    if (!recovery.autoBackupEnabled && !options?.force) {
      return { ok: true, skipped: true, destination: 'none' };
    }

    this.isBackingUp = true;
    this.status = 'backing-up';
    this.lastError = null;
    this.emit();

    const executeRun = async (): Promise<AutoBackupRunResult> => {
      const targetChangesSnapshot = this.pendingChangesCount;
      const latestRecovery = storageManager.getRecoveryState();
      const attemptedAt = new Date().toISOString();
      this.lastAttemptedBackupAt = attemptedAt;

      const serialized = await serializeReverieBackupV2();
      const { payload } = serialized;

      const androidFolderActive =
        isNativeAndroidRuntime() &&
        latestRecovery.recoveryConfigured &&
        Boolean(latestRecovery.recoveryFolderUri);

      const checksumAlreadyBackedUp =
        Boolean(latestRecovery.lastBackupChecksum) &&
        payload.checksum === latestRecovery.lastBackupChecksum &&
        (androidFolderActive
          ? latestRecovery.lastBackupDestination === 'android-saf' && Boolean(latestRecovery.lastBackupAt)
          : Boolean(this.lastVerifiedAt || latestRecovery.lastBackupAt));

      if (!options?.force && checksumAlreadyBackedUp) {
        this.pendingChangesCount = Math.max(0, this.pendingChangesCount - targetChangesSnapshot);
        this.lastSkippedAt = attemptedAt;
        this.lastError = null;
        this.status =
          this.pendingChangesCount > 0
            ? 'pending'
            : latestRecovery.lastBackupAt
            ? 'success'
            : 'idle';

        storageManager.updateRecoveryState({
          lastAttemptedBackupAt: attemptedAt,
          pendingChangesCount: this.pendingChangesCount,
          lastBackupStatus:
            this.pendingChangesCount > 0
              ? 'pending'
              : latestRecovery.lastBackupAt
              ? 'success'
              : 'idle',
          lastBackupError: null,
        });

        return {
          ok: true,
          skipped: true,
          destination: 'none',
          checksum: payload.checksum,
        };
      }

      if (androidFolderActive) {
        const res = await writeBackupToAndroidRecoveryFolder({
          treeUri: latestRecovery.recoveryFolderUri,
          includeDatedCopy: false,
          precomputed: serialized,
        });
        if (!res.ok) {
          this.lastError = res.error || 'Background folder sync failed.';
          this.lastFailedAttemptMs = Date.now();
          this.status = 'error';
          this.pendingChangesCount = Math.max(1, this.pendingChangesCount, targetChangesSnapshot);
          storageManager.updateRecoveryState({
            lastAttemptedBackupAt: attemptedAt,
            pendingChangesCount: this.pendingChangesCount,
            lastBackupStatus: 'error',
            lastBackupError: this.lastError,
          });
          return {
            ok: false,
            destination: 'android-saf',
            error: this.lastError,
          };
        }

        this.pendingChangesCount = Math.max(0, this.pendingChangesCount - targetChangesSnapshot);
        this.lastVerifiedAt = res.payload?.exportedAt || payload.exportedAt;
        this.lastFailedAttemptMs = 0;
        this.lastError = null;
        this.status = this.pendingChangesCount > 0 ? 'pending' : 'success';

        if (this.pendingChangesCount > 0) {
          storageManager.updateRecoveryState({
            pendingChangesCount: this.pendingChangesCount,
            lastBackupStatus: 'pending',
          });
        }

        return {
          ok: true,
          destination: 'android-saf',
          checksum: payload.checksum,
        };
      }

      // Browser / PWA: verified complete Schema v2 snapshot & checksum without triggering silent download prompts
      this.pendingChangesCount = Math.max(0, this.pendingChangesCount - targetChangesSnapshot);
      this.lastVerifiedAt = payload.exportedAt;
      this.lastFailedAttemptMs = 0;
      this.lastError = null;
      this.status = this.pendingChangesCount > 0 ? 'pending' : 'success';

      storageManager.updateRecoveryState({
        lastBackupAt: payload.exportedAt,
        lastAttemptedBackupAt: attemptedAt,
        pendingChangesCount: this.pendingChangesCount,
        lastBackupStatus: this.pendingChangesCount > 0 ? 'pending' : 'success',
        lastBackupDestination:
          latestRecovery.lastBackupDestination === 'browser-download'
            ? 'browser-download'
            : 'local-snapshot',
        lastBackupError: null,
        lastBackupChecksum: payload.checksum,
      });

      return {
        ok: true,
        destination: 'browser-verified',
        checksum: payload.checksum,
      };
    };

    this.activePromise = (async () => {
      try {
        let result = await executeRun();
        while (this.rerunRequested) {
          this.rerunRequested = false;
          result = await executeRun();
        }
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected background backup error.';
        const attemptedAt = new Date().toISOString();
        this.lastError = msg;
        this.lastAttemptedBackupAt = attemptedAt;
        this.lastFailedAttemptMs = Date.now();
        this.status = 'error';
        this.pendingChangesCount = Math.max(1, this.pendingChangesCount);

        recordDiagnosticError({
          code: 'REV-BKP-005',
          module: 'Automatic Backups',
          operation: 'Run automatic backup sync',
          error: err,
        });

        storageManager.updateRecoveryState({
          lastAttemptedBackupAt: attemptedAt,
          pendingChangesCount: this.pendingChangesCount,
          lastBackupStatus: 'error',
          lastBackupError: msg,
        });

        return {
          ok: false,
          destination: isNativeAndroidRuntime() ? 'android-saf' : 'browser-verified',
          error: msg,
        };
      } finally {
        this.isBackingUp = false;
        this.activePromise = null;
        this.emit();
      }
    })();

    return this.activePromise;
  }

  /**
   * Explicit user-initiated backup ("Back Up Now" / "Backup (.json)"):
   * - On Android native with connected SAF folder: writes staged `reverie-backup.json` + dated archive + manifest.
   * - Otherwise (Browser/PWA or Android without folder): exports a complete Schema v2 `.json` download.
   */
  async runManualBackupNow(): Promise<ManualBackupResult> {
    this.clearDebounceTimer();
    this.clearStartupTimer();
    this.pendingImportant = false;

    const recovery = storageManager.getRecoveryState();
    const attemptedAt = new Date().toISOString();
    this.lastAttemptedBackupAt = attemptedAt;

    if (isNativeAndroidRuntime() && recovery.recoveryConfigured && recovery.recoveryFolderUri) {
      this.isBackingUp = true;
      this.status = 'backing-up';
      this.lastError = null;
      this.emit();
      try {
        const res = await writeBackupToAndroidRecoveryFolder({
          treeUri: recovery.recoveryFolderUri,
          includeDatedCopy: true,
        });
        if (!res.ok) {
          this.lastError = res.error || 'Could not write backup to recovery folder.';
          this.lastFailedAttemptMs = Date.now();
          this.status = 'error';
          this.pendingChangesCount = Math.max(1, this.pendingChangesCount, recovery.pendingChangesCount || 0);
          storageManager.updateRecoveryState({
            lastAttemptedBackupAt: attemptedAt,
            pendingChangesCount: this.pendingChangesCount,
            lastBackupStatus: 'error',
            lastBackupError: this.lastError,
          });
          return { ok: false, destination: 'android-saf', error: this.lastError };
        }
        this.pendingChangesCount = 0;
        this.lastVerifiedAt = res.payload?.exportedAt || attemptedAt;
        this.lastFailedAttemptMs = 0;
        this.lastError = null;
        this.status = 'success';
        return {
          ok: true,
          destination: 'android-saf',
          fileName: res.fileName,
        };
      } finally {
        this.isBackingUp = false;
        this.emit();
      }
    }

    this.isBackingUp = true;
    this.status = 'backing-up';
    this.lastError = null;
    this.emit();
    try {
      const exported = await downloadReverieBackupV2();
      this.pendingChangesCount = 0;
      this.lastVerifiedAt = exported.payload.exportedAt;
      this.lastFailedAttemptMs = 0;
      this.lastError = null;
      this.status = 'success';
      return {
        ok: true,
        destination: 'browser-download',
        fileName: exported.fileName,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Manual backup export failed.';
      this.lastError = msg;
      this.lastFailedAttemptMs = Date.now();
      this.status = 'error';
      recordDiagnosticError({
        code: 'REV-BKP-004',
        module: 'Automatic Backups',
        operation: 'Export manual library backup',
        error: err,
      });
      storageManager.updateRecoveryState({
        lastAttemptedBackupAt: attemptedAt,
        lastBackupStatus: 'error',
        lastBackupError: msg,
      });
      return {
        ok: false,
        destination: 'browser-download',
        error: msg,
      };
    } finally {
      this.isBackingUp = false;
      this.emit();
    }
  }
}

export const autoBackupService = new ReverieAutoBackupService();
