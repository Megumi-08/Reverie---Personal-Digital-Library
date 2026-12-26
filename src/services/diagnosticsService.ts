import { APP_VERSION } from './localProfile';
import { safeCopyToClipboard, safeStorageGet, safeStorageRemove, safeStorageSet } from '../utils/safeBrowser';

export const DIAGNOSTICS_STORAGE_KEY = 'reverie_diagnostics_log_v1';
export const MAX_DIAGNOSTIC_ENTRIES = 40;
export const MAX_DIAGNOSTIC_STORAGE_BYTES = 24 * 1024; // 24 KB hard cap
const MAX_SUMMARY_LENGTH = 260;
const DEDUPE_WINDOW_MS = 3000;

export type DiagnosticModule =
  | 'PDF/EPUB Reader'
  | 'IndexedDB'
  | 'Book Imports'
  | 'Bookmarks & Notes'
  | 'Automatic Backups'
  | 'Recovery & Restoration'
  | 'Native Folder Permissions'
  | 'UI Boundary';

export const BACKUP_LIFECYCLE_STORAGE_KEY = 'reverie_backup_events_v1';
export const MAX_BACKUP_LIFECYCLE_EVENTS = 25;
export const MAX_BACKUP_LIFECYCLE_BYTES = 12 * 1024;

export type BackupLifecycleStage =
  | 'create'
  | 'verify'
  | 'promote'
  | 'recover'
  | 'cleanup'
  | 'failure';

export interface BackupLifecycleEvent {
  id: string;
  timestamp: string;
  stage: BackupLifecycleStage;
  outcome: 'success' | 'warning' | 'error';
  summary: string;
  errorCode?: ReverieErrorCode;
}

export type ReverieErrorCode =
  // PDF/EPUB Reader
  | 'REV-RDR-001' // PDF load/worker failure
  | 'REV-RDR-002' // Invalid PDF header/bytes
  | 'REV-RDR-003' // PDF page render failure
  | 'REV-RDR-004' // EPUB decompression/parse failure
  | 'REV-RDR-005' // Invalid EPUB ZIP container
  | 'REV-RDR-006' // 3D Flipbook runtime fallback
  | 'REV-RDR-007' // Reading Room component boundary catch
  // IndexedDB
  | 'REV-IDB-001' // Database open / init failure
  | 'REV-IDB-002' // IndexedDB read failure
  | 'REV-IDB-003' // IndexedDB transaction write failure
  | 'REV-IDB-004' // IndexedDB quota exceeded
  | 'REV-IDB-005' // IndexedDB delete failure
  | 'REV-IDB-006' // Database reset failure
  | 'REV-IDB-007' // Local preference persistence failure
  // Book Imports
  | 'REV-IMP-001' // File magic-byte / format validation failure
  | 'REV-IMP-002' // Unable to read file bytes from device
  | 'REV-IMP-003' // Import stopped by storage quota limit
  | 'REV-IMP-004' // Atomic import transaction failure
  | 'REV-IMP-005' // Re-attach file verification mismatch
  | 'REV-IMP-006' // Re-attach file read/save failure
  // Bookmarks & Notes
  | 'REV-BKN-001' // Bookmark save failed
  | 'REV-BKN-002' // Bookmark delete failed
  | 'REV-BKN-003' // Note save failed
  | 'REV-BKN-004' // Note update failed
  | 'REV-BKN-005' // Note delete failed
  // Automatic Backups
  | 'REV-BKP-001' // Backup serialization failed
  | 'REV-BKP-002' // Backup payload integrity verification failed
  | 'REV-BKP-003' // Android SAF backup write failed
  | 'REV-BKP-004' // Manual backup export failed
  | 'REV-BKP-005' // Automatic backup coordinator sync failed
  | 'REV-BKP-006' // Backup stopped by insufficient storage
  | 'REV-BKP-007' // Staged backup verification or promotion failed
  // Recovery & Restoration
  | 'REV-RCV-001' // Recovery manifest missing or invalid
  | 'REV-RCV-002' // Backup file invalid or unsupported schema
  | 'REV-RCV-003' // Library restore failed (rolled back safely)
  | 'REV-RCV-004' // Recovery folder inspection failed
  | 'REV-RCV-005' // Interrupted or damaged backup recovered from verified candidate
  // Native Folder Permissions
  | 'REV-SAF-001' // SAF folder permission revoked
  | 'REV-SAF-002' // SAF recovery folder missing or unmounted
  | 'REV-SAF-003' // SAF recovery folder is read-only
  | 'REV-SAF-004' // SAF folder picker error
  | 'REV-SAF-005' // Android recovery bridge check failed
  // UI Boundary
  | 'REV-UIB-001'; // Scoped view crash caught by ErrorBoundary

export interface DiagnosticEntry {
  id: string;
  code: ReverieErrorCode;
  timestamp: string;
  appVersion: string;
  module: DiagnosticModule;
  operation: string;
  technicalSummary: string;
  platform: 'browser-web' | 'browser-pwa' | 'android-capacitor';
  severity: 'error' | 'warning';
}

export interface RecordDiagnosticInput {
  code: ReverieErrorCode;
  module: DiagnosticModule;
  operation: string;
  error?: unknown;
  technicalSummary?: string;
  severity?: 'error' | 'warning';
}

export const ERROR_CODE_META: Record<
  ReverieErrorCode,
  { module: DiagnosticModule; title: string; guidance: string }
> = {
  'REV-RDR-001': {
    module: 'PDF/EPUB Reader',
    title: 'Unable to Load PDF Document',
    guidance: 'You can retry loading the PDF, use the preview excerpt if available, or re-attach the original PDF file.',
  },
  'REV-RDR-002': {
    module: 'PDF/EPUB Reader',
    title: 'Invalid PDF File Header',
    guidance: 'The attached PDF binary appears incomplete or damaged. Re-attach your original PDF to restore full rendering.',
  },
  'REV-RDR-003': {
    module: 'PDF/EPUB Reader',
    title: 'PDF Page Render Error',
    guidance: 'A single page failed to render. Retry rendering or switch between Scroll, Visual, and Text modes.',
  },
  'REV-RDR-004': {
    module: 'PDF/EPUB Reader',
    title: 'Unable to Parse EPUB Book',
    guidance: 'The EPUB package could not be decoded cleanly. Retry loading or re-attach a valid EPUB archive.',
  },
  'REV-RDR-005': {
    module: 'PDF/EPUB Reader',
    title: 'Invalid EPUB Archive',
    guidance: 'The attached file is missing a valid EPUB ZIP structure. Re-attach your original EPUB file.',
  },
  'REV-RDR-006': {
    module: 'PDF/EPUB Reader',
    title: 'Flipbook Mode Switched to Scroll',
    guidance: '3D page-turn animation hit a rendering issue and safely switched to smooth scrolling so you can keep reading.',
  },
  'REV-RDR-007': {
    module: 'PDF/EPUB Reader',
    title: 'Reading Room Error Isolated',
    guidance: 'The reader view encountered an unexpected error. Your library, bookmarks, and notes remain safe.',
  },
  'REV-IDB-001': {
    module: 'IndexedDB',
    title: 'Library Database Unavailable',
    guidance: 'Browser IndexedDB could not be opened. Disable private-browsing storage blocks if active and retry.',
  },
  'REV-IDB-002': {
    module: 'IndexedDB',
    title: 'Local Data Read Failed',
    guidance: 'A local record could not be read from IndexedDB. Retry or return to your library.',
  },
  'REV-IDB-003': {
    module: 'IndexedDB',
    title: 'Local Save Transaction Failed',
    guidance: 'Changes were not confirmed as saved. Use Retry to re-commit to IndexedDB.',
  },
  'REV-IDB-004': {
    module: 'IndexedDB',
    title: 'Device Storage Quota Reached',
    guidance: 'Browser storage is full. No existing books were deleted; free space or export a manual backup before retrying.',
  },
  'REV-IDB-005': {
    module: 'IndexedDB',
    title: 'Local Delete Failed',
    guidance: 'The selected item could not be removed from IndexedDB. Retry when storage is idle.',
  },
  'REV-IDB-006': {
    module: 'IndexedDB',
    title: 'Database Reset Failed',
    guidance: 'Local library reset could not complete cleanly. Reload REVERIE and retry.',
  },
  'REV-IDB-007': {
    module: 'IndexedDB',
    title: 'Preference Storage Blocked',
    guidance: 'Local browser preference storage rejected a write. Check browser site storage permissions.',
  },
  'REV-IMP-001': {
    module: 'Book Imports',
    title: 'Unsupported or Invalid Book File',
    guidance: 'Only valid PDF and EPUB documents can be imported into your library.',
  },
  'REV-IMP-002': {
    module: 'Book Imports',
    title: 'Could Not Read Selected File',
    guidance: 'The device prevented reading bytes from the chosen file. Verify file permissions and re-select it.',
  },
  'REV-IMP-003': {
    module: 'Book Imports',
    title: 'Import Paused — Storage Full',
    guidance: 'This import stopped cleanly before exceeding quota. Existing books remain untouched.',
  },
  'REV-IMP-004': {
    module: 'Book Imports',
    title: 'Book Import Transaction Failed',
    guidance: 'The book could not be committed atomically to IndexedDB. Retry importing this file.',
  },
  'REV-IMP-005': {
    module: 'Book Imports',
    title: 'Attached File Did Not Match Book',
    guidance: 'REVERIE blocked attaching a mismatched file so your book metadata and progress stay accurate.',
  },
  'REV-IMP-006': {
    module: 'Book Imports',
    title: 'Failed to Attach Book File',
    guidance: 'Unable to verify or store the attached document binary. Retry selecting the original file.',
  },
  'REV-BKN-001': {
    module: 'Bookmarks & Notes',
    title: 'Bookmark Could Not Be Saved',
    guidance: 'The bookmark was not marked saved. Retry placing the bookmark.',
  },
  'REV-BKN-002': {
    module: 'Bookmarks & Notes',
    title: 'Bookmark Removal Failed',
    guidance: 'Could not delete the bookmark from local storage.',
  },
  'REV-BKN-003': {
    module: 'Bookmarks & Notes',
    title: 'Quick Note Could Not Be Saved',
    guidance: 'Your note was not marked saved. Retry saving or copy your text first.',
  },
  'REV-BKN-004': {
    module: 'Bookmarks & Notes',
    title: 'Quick Note Update Failed',
    guidance: 'The edited note could not be committed to IndexedDB.',
  },
  'REV-BKN-005': {
    module: 'Bookmarks & Notes',
    title: 'Quick Note Removal Failed',
    guidance: 'Could not delete the note from local storage.',
  },
  'REV-BKP-001': {
    module: 'Automatic Backups',
    title: 'Backup Preparation Failed',
    guidance: 'Could not serialize local library data for backup. Existing backups remain intact.',
  },
  'REV-BKP-002': {
    module: 'Automatic Backups',
    title: 'Backup Integrity Verification Failed',
    guidance: 'Generated backup did not pass verification and was aborted before overwriting any backup file.',
  },
  'REV-BKP-003': {
    module: 'Automatic Backups',
    title: 'Android Recovery Folder Backup Failed',
    guidance: 'Could not complete writing the backup to the connected Android folder. Your previous valid backup was preserved.',
  },
  'REV-BKP-004': {
    module: 'Automatic Backups',
    title: 'Manual Backup Export Failed',
    guidance: 'Could not generate or download the JSON backup file. Retry from Settings.',
  },
  'REV-BKP-005': {
    module: 'Automatic Backups',
    title: 'Automatic Backup Sync Error',
    guidance: 'Background backup could not complete and will retry automatically when ready.',
  },
  'REV-BKP-006': {
    module: 'Automatic Backups',
    title: 'Backup Stopped — Insufficient Storage',
    guidance: 'Device storage is full. Your previous valid backup was left untouched; free space and retry backup.',
  },
  'REV-BKP-007': {
    module: 'Automatic Backups',
    title: 'Staged Backup Verification Failed',
    guidance: 'The new backup could not be verified or promoted safely. Your previous valid backup remains protected.',
  },
  'REV-RCV-001': {
    module: 'Recovery & Restoration',
    title: 'Recovery Manifest Invalid or Missing',
    guidance: 'Manifest metadata could not be verified. You can still inspect or import a valid backup JSON file directly.',
  },
  'REV-RCV-002': {
    module: 'Recovery & Restoration',
    title: 'Invalid Backup File',
    guidance: 'The chosen backup file is corrupt or uses an unsupported format. Existing library data was not touched.',
  },
  'REV-RCV-003': {
    module: 'Recovery & Restoration',
    title: 'Restore Failed Safely',
    guidance: 'Restoration did not finish and REVERIE rolled back changes to protect your existing data.',
  },
  'REV-RCV-004': {
    module: 'Recovery & Restoration',
    title: 'Recovery Folder Scan Failed',
    guidance: 'Could not inspect the selected recovery folder. Re-verify folder permissions and retry.',
  },
  'REV-RCV-005': {
    module: 'Recovery & Restoration',
    title: 'Interrupted Backup Recovered',
    guidance: 'An incomplete primary backup was automatically repaired using the newest verified backup candidate.',
  },
  'REV-SAF-001': {
    module: 'Native Folder Permissions',
    title: 'Android Folder Permission Revoked',
    guidance: 'Android revoked access to the connected recovery folder. Re-select the folder to resume automatic backups.',
  },
  'REV-SAF-002': {
    module: 'Native Folder Permissions',
    title: 'Recovery Folder Missing or Unmounted',
    guidance: 'The connected folder could not be found. Reconnect an active device folder.',
  },
  'REV-SAF-003': {
    module: 'Native Folder Permissions',
    title: 'Recovery Folder Is Read-Only',
    guidance: 'Choose a writable Android folder so REVERIE can save updated backups.',
  },
  'REV-SAF-004': {
    module: 'Native Folder Permissions',
    title: 'Folder Picker Interrupted',
    guidance: 'Android folder selection did not complete. Retry choosing a recovery folder.',
  },
  'REV-SAF-005': {
    module: 'Native Folder Permissions',
    title: 'Android Storage Bridge Unavailable',
    guidance: 'Unable to communicate with native folder storage. Retry or export a manual JSON backup.',
  },
  'REV-UIB-001': {
    module: 'UI Boundary',
    title: 'View Encountered an Unexpected Error',
    guidance: 'This screen stopped to protect the rest of your library. Your saved books and reading progress remain safe.',
  },
};

function detectDiagnosticPlatform(): DiagnosticEntry['platform'] {
  try {
    const cap = (globalThis as any)?.Capacitor || (globalThis as any)?.window?.Capacitor;
    const custom = (globalThis as any)?.CapacitorCustomPlatform || (globalThis as any)?.window?.CapacitorCustomPlatform;
    if (
      (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) ||
      custom?.name === 'android'
    ) {
      return 'android-capacitor';
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        (window.navigator as any)?.standalone === true;
      if (standalone) return 'browser-pwa';
    }
  } catch {
    // Default safely
  }
  return 'browser-web';
}

/**
 * Aggressively strips personal paths, SAF URIs, emails, tokens, passwords,
 * long quoted text (potential book/note content), and document filenames so
 * diagnostic summaries remain strictly technical and privacy-safe.
 */
export function sanitizeDiagnosticText(raw: string): string {
  if (!raw || typeof raw !== 'string') return 'Unknown technical error.';

  let cleaned = raw
    // Strip newlines/control chars to keep single-line technical summary
    .replace(/[\r\n\t]+/g, ' ')
    // Redact SAF content:// and file:// URIs
    .replace(/(?:content|file|blob|data):\/\/[^\s"'<>)]+/gi, '[REDACTED_URI]')
    // Redact URL query parameters / tokens
    .replace(/(https?:\/\/[^\s?#"']+)\?[^\s"'<>)]+/gi, '$1?[REDACTED_QUERY]')
    // Redact Windows paths (C:\Users\...)
    .replace(/[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\\/:*?"<>|\r\n]*/g, '[REDACTED_PATH]')
    // Redact Unix / Android filesystem paths (/storage/..., /Users/..., /Internal Storage/...)
    .replace(
      /\/(?:storage|emulated|Internal Storage|Users|home|var|data|sdcard|mnt|Documents|Downloads|Books|Android|tmp)(?:\/[^\s"'<>)]*)+/gi,
      '[REDACTED_PATH]'
    )
    // Redact any remaining multi-segment filesystem paths (/foo/bar/baz)
    .replace(/(?:^|\s)\/(?:[\w.%-]+\/){2,}[\w .%-]+/g, ' [REDACTED_PATH]')
    // Redact email addresses
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    // Redact key=value secret/password fields
    .replace(
      /\b(password|passwd|pwd|passcode|pin|secret|token|apikey|api_key|authorization|bearer)\b\s*[:=]\s*[^\s,;]+/gi,
      '$1=[REDACTED]'
    )
    // Redact document file names (.pdf/.epub) that might reveal user reading history
    .replace(/[^\s"'/\\]+\.(?:pdf|epub)\b/gi, '[REDACTED_BOOK_FILE]')
    // Redact long quoted strings (> 20 chars) that may contain titles, notes, or excerpts
    .replace(/"[^"]{20,}"/g, '"[REDACTED_TEXT]"')
    .replace(/'[^']{20,}'/g, "'[REDACTED_TEXT]'")
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) {
    cleaned = 'Technical error details redacted.';
  }

  if (cleaned.length > MAX_SUMMARY_LENGTH) {
    cleaned = `${cleaned.slice(0, MAX_SUMMARY_LENGTH - 3)}...`;
  }

  return cleaned;
}

export function extractSanitizedErrorSummary(err: unknown, fallbackSummary?: string): string {
  if (typeof err === 'string' && err.trim()) {
    return sanitizeDiagnosticText(err);
  }
  if (err instanceof Error) {
    const prefix = err.name && err.name !== 'Error' ? `${err.name}: ` : '';
    const rawMsg = err.message || fallbackSummary || 'Unexpected runtime failure.';
    return sanitizeDiagnosticText(`${prefix}${rawMsg}`);
  }
  if (err && typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown; error?: unknown };
    const msg =
      typeof rec.message === 'string'
        ? rec.message
        : typeof rec.error === 'string'
        ? rec.error
        : fallbackSummary || 'Unexpected object error.';
    const prefix = typeof rec.name === 'string' && rec.name !== 'Error' ? `${rec.name}: ` : '';
    return sanitizeDiagnosticText(`${prefix}${msg}`);
  }
  return sanitizeDiagnosticText(fallbackSummary || 'Unexpected error occurred.');
}

type DiagnosticsListener = (entries: DiagnosticEntry[]) => void;

class ReverieDiagnosticsService {
  private cache: DiagnosticEntry[] | null = null;
  private backupEventsCache: BackupLifecycleEvent[] | null = null;
  private listeners = new Set<DiagnosticsListener>();

  private loadBackupEvents(): BackupLifecycleEvent[] {
    if (this.backupEventsCache !== null) {
      return this.backupEventsCache;
    }
    const raw = safeStorageGet('local', BACKUP_LIFECYCLE_STORAGE_KEY);
    if (!raw) {
      this.backupEventsCache = [];
      return this.backupEventsCache;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        this.backupEventsCache = [];
        return this.backupEventsCache;
      }
      const valid: BackupLifecycleEvent[] = [];
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof item.timestamp === 'string' &&
          typeof item.stage === 'string' &&
          typeof item.summary === 'string'
        ) {
          valid.push({
            id: typeof item.id === 'string' ? item.id : `bkp-evt-${valid.length}`,
            timestamp: item.timestamp,
            stage: item.stage as BackupLifecycleStage,
            outcome:
              item.outcome === 'error' || item.outcome === 'warning' ? item.outcome : 'success',
            summary: sanitizeDiagnosticText(item.summary),
            errorCode: typeof item.errorCode === 'string' ? (item.errorCode as ReverieErrorCode) : undefined,
          });
        }
      }
      this.backupEventsCache = this.enforceBackupEventBounds(valid);
      return this.backupEventsCache;
    } catch {
      this.backupEventsCache = [];
      return this.backupEventsCache;
    }
  }

  private enforceBackupEventBounds(events: BackupLifecycleEvent[]): BackupLifecycleEvent[] {
    const trimmed = events.slice(0, MAX_BACKUP_LIFECYCLE_EVENTS);
    while (trimmed.length > 1) {
      try {
        if (JSON.stringify(trimmed).length <= MAX_BACKUP_LIFECYCLE_BYTES) {
          break;
        }
      } catch {
        break;
      }
      trimmed.pop();
    }
    return trimmed;
  }

  private persistBackupEvents(events: BackupLifecycleEvent[]): void {
    const bounded = this.enforceBackupEventBounds(events);
    this.backupEventsCache = bounded;
    try {
      safeStorageSet('local', BACKUP_LIFECYCLE_STORAGE_KEY, JSON.stringify(bounded));
    } catch {
      // Keep bounded in-memory timeline if localStorage is restricted
    }
  }

  private loadLogs(): DiagnosticEntry[] {
    if (this.cache !== null) {
      return this.cache;
    }

    const raw = safeStorageGet('local', DIAGNOSTICS_STORAGE_KEY);
    if (!raw) {
      this.cache = [];
      return this.cache;
    }

    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        this.cache = [];
        return this.cache;
      }

      const valid: DiagnosticEntry[] = [];
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof item.code === 'string' &&
          typeof item.timestamp === 'string' &&
          typeof item.module === 'string' &&
          typeof item.operation === 'string' &&
          typeof item.technicalSummary === 'string'
        ) {
          valid.push({
            id: typeof item.id === 'string' ? item.id : `diag-${valid.length}`,
            code: item.code as ReverieErrorCode,
            timestamp: item.timestamp,
            appVersion: typeof item.appVersion === 'string' ? item.appVersion : APP_VERSION,
            module: item.module as DiagnosticModule,
            operation: sanitizeDiagnosticText(item.operation),
            technicalSummary: sanitizeDiagnosticText(item.technicalSummary),
            platform:
              item.platform === 'browser-pwa' || item.platform === 'android-capacitor'
                ? item.platform
                : 'browser-web',
            severity: item.severity === 'warning' ? 'warning' : 'error',
          });
        }
      }

      this.cache = this.enforceBounds(valid);
      return this.cache;
    } catch {
      this.cache = [];
      return this.cache;
    }
  }

  private enforceBounds(entries: DiagnosticEntry[]): DiagnosticEntry[] {
    const trimmed = entries.slice(0, MAX_DIAGNOSTIC_ENTRIES);
    while (trimmed.length > 1) {
      try {
        const serialized = JSON.stringify(trimmed);
        if (serialized.length <= MAX_DIAGNOSTIC_STORAGE_BYTES) {
          break;
        }
      } catch {
        break;
      }
      trimmed.pop();
    }
    return trimmed;
  }

  private persistLogs(entries: DiagnosticEntry[]): void {
    const bounded = this.enforceBounds(entries);
    this.cache = bounded;
    try {
      safeStorageSet('local', DIAGNOSTICS_STORAGE_KEY, JSON.stringify(bounded));
    } catch {
      // Keep bounded in-memory log even if localStorage is blocked
    }
    this.emit();
  }

  private emit(): void {
    const snapshot = this.getLogs();
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch {
        // Listener errors must never cascade
      }
    });
  }

  subscribe(listener: DiagnosticsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getLogs(): DiagnosticEntry[] {
    return [...this.loadLogs()];
  }

  getBackupLifecycleEvents(): BackupLifecycleEvent[] {
    return [...this.loadBackupEvents()];
  }

  recordBackupLifecycle(input: {
    stage: BackupLifecycleStage;
    outcome: 'success' | 'warning' | 'error';
    summary: string;
    errorCode?: ReverieErrorCode;
  }): BackupLifecycleEvent {
    const current = this.loadBackupEvents();
    const entry: BackupLifecycleEvent = {
      id: `bkp-evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      stage: input.stage,
      outcome: input.outcome,
      summary: sanitizeDiagnosticText(input.summary),
      errorCode: input.errorCode,
    };
    this.persistBackupEvents([entry, ...current]);
    return entry;
  }

  getLatestLog(): DiagnosticEntry | null {
    const logs = this.loadLogs();
    return logs.length > 0 ? logs[0] : null;
  }

  getCount(): number {
    return this.loadLogs().length;
  }

  record(input: RecordDiagnosticInput): DiagnosticEntry {
    const current = this.loadLogs();
    const nowIso = new Date().toISOString();
    const cleanOperation = sanitizeDiagnosticText(input.operation || 'Unknown operation');
    const cleanSummary = input.technicalSummary
      ? sanitizeDiagnosticText(input.technicalSummary)
      : extractSanitizedErrorSummary(input.error);

    const latest = current[0];
    if (
      latest &&
      latest.code === input.code &&
      latest.operation === cleanOperation &&
      latest.technicalSummary === cleanSummary
    ) {
      const elapsed = Date.now() - new Date(latest.timestamp).getTime();
      if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < DEDUPE_WINDOW_MS) {
        return latest;
      }
    }

    const entry: DiagnosticEntry = {
      id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      code: input.code,
      timestamp: nowIso,
      appVersion: APP_VERSION,
      module: input.module,
      operation: cleanOperation,
      technicalSummary: cleanSummary,
      platform: detectDiagnosticPlatform(),
      severity: input.severity ?? 'error',
    };

    this.persistLogs([entry, ...current]);
    return entry;
  }

  clearLogs(): void {
    this.cache = [];
    this.backupEventsCache = [];
    safeStorageRemove('local', DIAGNOSTICS_STORAGE_KEY);
    safeStorageRemove('local', BACKUP_LIFECYCLE_STORAGE_KEY);
    this.emit();
  }

  resetForTesting(): void {
    this.cache = null;
    this.backupEventsCache = null;
    this.listeners.clear();
  }

  formatSingleEntryReport(entry: DiagnosticEntry): string {
    return [
      'REVERIE Diagnostic Error Report',
      '----------------------------------------',
      `Error Code:        ${entry.code}`,
      `Timestamp:         ${entry.timestamp}`,
      `App Version:       ${entry.appVersion}`,
      `Platform:          ${entry.platform}`,
      `Affected Module:   ${entry.module}`,
      `Failed Operation:  ${entry.operation}`,
      `Technical Summary: ${entry.technicalSummary}`,
      '----------------------------------------',
      'Privacy Note: Book content, personal notes, reading history,',
      'passwords, and private file paths are excluded from this report.',
    ].join('\n');
  }

  formatErrorReport(limit = 5): string {
    const logs = this.loadLogs();
    const recentBackupEvents = this.loadBackupEvents().slice(0, 5);
    const backupSection =
      recentBackupEvents.length > 0
        ? [
            '',
            'Recent Backup Lifecycle Events:',
            ...recentBackupEvents.map(
              (evt) =>
                `- [${evt.timestamp}] ${evt.stage.toUpperCase()} (${evt.outcome}${
                  evt.errorCode ? `/${evt.errorCode}` : ''
                }): ${evt.summary}`
            ),
          ]
        : [];

    if (logs.length === 0) {
      return [
        'REVERIE Diagnostic Summary',
        '----------------------------------------',
        `Generated At:      ${new Date().toISOString()}`,
        `App Version:       ${APP_VERSION}`,
        `Platform:          ${detectDiagnosticPlatform()}`,
        'Status:            No local diagnostic errors recorded.',
        ...backupSection,
        '----------------------------------------',
        'Privacy Note: Book content, personal notes, reading history,',
        'passwords, and private file paths are never collected.',
      ].join('\n');
    }

    if (logs.length === 1 || limit === 1) {
      return [this.formatSingleEntryReport(logs[0]), ...backupSection].join('\n');
    }

    const recent = logs.slice(0, Math.max(1, limit));
    const lines = [
      'REVERIE Diagnostic Error Report',
      '========================================',
      `Generated At:      ${new Date().toISOString()}`,
      `App Version:       ${APP_VERSION}`,
      `Platform:          ${detectDiagnosticPlatform()}`,
      `Entries Included:  ${recent.length} of ${logs.length} local logs`,
      '',
    ];

    recent.forEach((entry, idx) => {
      lines.push(`[#${idx + 1}] ${entry.code} (${entry.severity.toUpperCase()})`);
      lines.push(`Timestamp:         ${entry.timestamp}`);
      lines.push(`Affected Module:   ${entry.module}`);
      lines.push(`Failed Operation:  ${entry.operation}`);
      lines.push(`Technical Summary: ${entry.technicalSummary}`);
      lines.push('');
    });

    lines.push(...backupSection);
    lines.push('========================================');
    lines.push('Privacy Note: Book content, personal notes, reading history,');
    lines.push('passwords, and private file paths are excluded from this report.');
    return lines.join('\n');
  }

  async copyReportToClipboard(entry?: DiagnosticEntry): Promise<boolean> {
    const text = entry ? this.formatSingleEntryReport(entry) : this.formatErrorReport(5);
    return safeCopyToClipboard(text);
  }
}

export const diagnosticsService = new ReverieDiagnosticsService();

export function recordDiagnosticError(input: RecordDiagnosticInput): DiagnosticEntry {
  return diagnosticsService.record(input);
}

export function recordBackupLifecycleEvent(input: {
  stage: BackupLifecycleStage;
  outcome: 'success' | 'warning' | 'error';
  summary: string;
  errorCode?: ReverieErrorCode;
}): BackupLifecycleEvent {
  return diagnosticsService.recordBackupLifecycle(input);
}
