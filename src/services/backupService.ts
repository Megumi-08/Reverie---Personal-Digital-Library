import { DB_NAME, DB_VERSION } from '../db/storage';
import { isNativeAndroidRuntime } from '../native/reverieRecovery';
import type {
  Book,
  BookNote,
  Bookmark,
  Library,
  ReadingProgress,
  ReadingSession,
  StreakFreezeState,
  UserSettings,
} from '../types';
import { triggerFileDownload } from '../utils/exportHelpers';
import {
  deleteAndroidFile,
  listAndroidDirectoryFiles,
  readAndroidJsonFile,
  renameAndroidFile,
  verifyAndroidRecoveryPermission,
  writeAndroidJsonFile,
} from './androidRecoveryBridge';
import type { SafOperationErrorCode } from '../native/reverieRecovery';
import {
  APP_VERSION,
  isValidProfileUuid,
  RECOVERY_BACKUP_VERSION,
} from './localProfile';
import {
  recordBackupLifecycleEvent,
  recordDiagnosticError,
  type ReverieErrorCode,
} from './diagnosticsService';
import {
  buildDatedBackupFileName,
  buildReverieManifest,
  buildStagedTempBackupFileName,
  ensureRecoverySubfolders,
  getRecoverySegments,
  isReverieDatedBackupFile,
  isReverieTempBackupFile,
  LATEST_BACKUP_FILE_NAME,
  MANIFEST_FILE_NAME,
  MAX_DATED_BACKUP_GENERATIONS,
  parseRecoveryManifest,
  PREVIOUS_BACKUP_FILE_NAME,
  resolveRecoveryBaseSegments,
  writeReverieManifestSafely,
} from './recoveryFolder';
import { RecoveryPlatform, storageManager } from './storageManager';

export const BACKUP_SCHEMA_VERSION = RECOVERY_BACKUP_VERSION; // 2

export interface ReverieBackupPreferences {
  darkMode: boolean;
  dailyAppUsage: Record<string, number>;
  searchHistory: string[];
  streakFreeze?: StreakFreezeState;
}

export interface ReverieBackupDataV2 {
  books: Book[];
  libraries: Library[];
  bookmarks: Bookmark[];
  notes: BookNote[];
  progress: ReadingProgress[];
  sessions: ReadingSession[];
  settings: UserSettings;
  preferences: ReverieBackupPreferences;
}

export interface ReverieBackupSummary {
  booksCount: number;
  librariesCount: number;
  bookmarksCount: number;
  notesCount: number;
  progressCount: number;
  sessionsCount: number;
  streakDaysCount: number;
  streakFreezeTokensCount: number;
  frozenDatesCount: number;
  hasCustomBanner: boolean;
  customCoverBooksCount: number;
}

export interface ReverieBackupV2 {
  app: 'REVERIE';
  appVersion: string;
  schemaVersion: 2;
  backupVersion: number;
  profileId: string;
  dbName: string;
  dbVersion: number;
  exportedAt: string;
  platform: RecoveryPlatform;
  includesBookBinaries: false;
  checksum: string;
  summary: ReverieBackupSummary;
  data: ReverieBackupDataV2;
}

/**
 * Computes a deterministic dual-32-bit FNV-1a integrity digest synchronously
 * (safe in HTTP/sandboxed contexts as well as native Android WebView).
 */
export function computeBackupChecksum(data: ReverieBackupDataV2): string {
  const canonical = JSON.stringify(data);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildBackupSummary(data: ReverieBackupDataV2): ReverieBackupSummary {
  const customCoverBooksCount = data.books.filter(
    (b) => typeof b.coverUrl === 'string' && b.coverUrl.startsWith('data:image/') && !b.coverUrl.startsWith('data:image/svg+xml')
  ).length;
  const freeze = data.preferences.streakFreeze;

  return {
    booksCount: data.books.length,
    librariesCount: data.libraries.length,
    bookmarksCount: data.bookmarks.length,
    notesCount: data.notes.length,
    progressCount: data.progress.length,
    sessionsCount: data.sessions.length,
    streakDaysCount: Object.keys(data.preferences.dailyAppUsage || {}).length,
    streakFreezeTokensCount:
      typeof freeze?.tokens === 'number' && Number.isFinite(freeze.tokens)
        ? Math.max(0, Math.floor(freeze.tokens))
        : 0,
    frozenDatesCount: Array.isArray(freeze?.frozenDates) ? freeze.frozenDates.length : 0,
    hasCustomBanner: Boolean(
      data.settings.homeBanner?.mode === 'custom' && data.settings.homeBanner?.customUrl
    ),
    customCoverBooksCount,
  };
}

/**
 * Validates that a serialized Schema v2 backup payload and JSON string are complete,
 * structurally intact, and match the embedded deterministic checksum before any
 * recovery file is overwritten.
 */
export function validateBackupPayloadIntegrity(
  payload: ReverieBackupV2,
  json?: string
): { valid: boolean; reason?: string } {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, reason: 'Backup payload is missing.' };
  }
  if (payload.app !== 'REVERIE' || payload.schemaVersion !== 2) {
    return { valid: false, reason: 'Unsupported backup schema metadata.' };
  }
  if (typeof payload.exportedAt !== 'string' || !payload.exportedAt.trim()) {
    return { valid: false, reason: 'Backup timestamp is missing.' };
  }
  if (!payload.data || typeof payload.data !== 'object') {
    return { valid: false, reason: 'Backup data section is missing.' };
  }

  const requiredArrays: Array<keyof ReverieBackupDataV2> = [
    'books',
    'libraries',
    'bookmarks',
    'notes',
    'progress',
    'sessions',
  ];
  for (const key of requiredArrays) {
    if (!Array.isArray(payload.data[key])) {
      return { valid: false, reason: `Backup collection "${key}" is incomplete.` };
    }
  }

  if (!payload.data.settings || typeof payload.data.settings !== 'object') {
    return { valid: false, reason: 'Backup settings object is missing.' };
  }
  if (!payload.data.preferences || typeof payload.data.preferences !== 'object') {
    return { valid: false, reason: 'Backup preferences object is missing.' };
  }
  if (!isValidProfileUuid(payload.profileId)) {
    return { valid: false, reason: 'Backup profile ID is missing or not a valid UUID.' };
  }
  if (
    payload.data.settings.profile?.profileId &&
    payload.data.settings.profile.profileId !== payload.profileId
  ) {
    return { valid: false, reason: 'Backup profile ID does not match embedded settings profile ID.' };
  }

  const expectedChecksum = computeBackupChecksum(payload.data);
  if (payload.checksum !== expectedChecksum) {
    return { valid: false, reason: 'Backup checksum verification failed.' };
  }

  if (typeof json === 'string') {
    if (!json.trim()) {
      return { valid: false, reason: 'Serialized backup JSON is empty.' };
    }
    try {
      const reparsed = JSON.parse(json) as Partial<ReverieBackupV2>;
      if (reparsed?.checksum !== payload.checksum || reparsed?.app !== 'REVERIE') {
        return { valid: false, reason: 'Serialized backup JSON failed round-trip verification.' };
      }
    } catch {
      return { valid: false, reason: 'Serialized backup JSON is malformed.' };
    }
  }

  return { valid: true };
}

export type BackupCandidateVerificationStatus =
  | 'valid'
  | 'incomplete'
  | 'corrupted'
  | 'unreadable';

export interface ParsedBackupCandidate {
  status: BackupCandidateVerificationStatus;
  fileName: string;
  rawJson?: string;
  payload?: ReverieBackupV2;
  exportedAtMs: number;
  lastModified: number;
  reason?: string;
}

/**
 * Parses and verifies a backup JSON string read from storage without mutating
 * IndexedDB, clearly distinguishing valid, incomplete/truncated, and corrupted files.
 */
export function parseAndVerifyBackupJsonContent(
  rawJson: string | undefined,
  options?: {
    fileName?: string;
    lastModified?: number;
    expectedProfileId?: string;
    expectedChecksum?: string;
  }
): ParsedBackupCandidate {
  const fileName = options?.fileName || LATEST_BACKUP_FILE_NAME;
  const lastModified = options?.lastModified || 0;

  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return {
      status: 'incomplete',
      fileName,
      exportedAtMs: 0,
      lastModified,
      reason: 'Backup file is empty or contains no JSON data.',
    };
  }

  let parsed: ReverieBackupV2;
  try {
    parsed = JSON.parse(rawJson) as ReverieBackupV2;
  } catch (err) {
    const trimmed = rawJson.trim();
    const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
    const looksTruncated =
      !trimmed.endsWith('}') ||
      errMsg.includes('unexpected end') ||
      errMsg.includes('unterminated');
    return {
      status: looksTruncated ? 'incomplete' : 'corrupted',
      fileName,
      exportedAtMs: 0,
      lastModified,
      reason: looksTruncated
        ? 'Backup JSON appears truncated or incomplete.'
        : 'Backup JSON syntax is corrupted.',
    };
  }

  const integrity = validateBackupPayloadIntegrity(parsed, rawJson);
  if (!integrity.valid) {
    return {
      status: 'corrupted',
      fileName,
      exportedAtMs: 0,
      lastModified,
      reason: integrity.reason || 'Backup payload integrity verification failed.',
    };
  }

  if (options?.expectedProfileId && parsed.profileId !== options.expectedProfileId) {
    return {
      status: 'corrupted',
      fileName,
      exportedAtMs: 0,
      lastModified,
      reason: 'Backup profile UUID mismatch during verification.',
    };
  }

  if (options?.expectedChecksum && parsed.checksum !== options.expectedChecksum) {
    return {
      status: 'corrupted',
      fileName,
      exportedAtMs: 0,
      lastModified,
      reason: 'Backup checksum mismatch during read-back verification.',
    };
  }

  const parsedTs = Date.parse(parsed.exportedAt);
  return {
    status: 'valid',
    fileName,
    rawJson,
    payload: parsed,
    exportedAtMs: Number.isFinite(parsedTs) ? parsedTs : lastModified,
    lastModified,
  };
}

/**
 * Builds a complete, versioned Schema v2 backup payload containing all metadata,
 * covers, libraries/themes, bookmarks, notes, reading progress, sessions,
 * reader settings, dark mode, search history, and 2-min daily streak usage.
 * Heavy PDF/EPUB binary files (`files` store) are intentionally excluded.
 */
export async function createReverieBackupV2(): Promise<ReverieBackupV2> {
  // Wait for any in-flight IndexedDB auto-save commits so we never snapshot partial edits
  await storageManager.waitForPendingSaves();

  const [
    books,
    libraries,
    bookmarks,
    notes,
    progress,
    sessions,
    rawSettings,
    profileId,
    dailyAppUsage,
    streakFreeze,
  ] = await Promise.all([
    storageManager.getAllBooks(),
    storageManager.getAllLibraries(),
    storageManager.getAllBookmarks(),
    storageManager.getAllBookNotes(),
    storageManager.getAllProgress(),
    storageManager.getAllReadingSessions(),
    storageManager.getUserSettings(),
    storageManager.getLocalProfileId(),
    storageManager.getResolvedDailyAppUsage(),
    storageManager.getResolvedStreakFreezeState(),
  ]);

  const settings: UserSettings = {
    ...rawSettings,
    profile: {
      ...rawSettings.profile,
      profileId,
    },
  };

  const data: ReverieBackupDataV2 = {
    books,
    libraries,
    bookmarks,
    notes,
    progress,
    sessions,
    settings,
    preferences: {
      darkMode: storageManager.getDarkMode(),
      dailyAppUsage,
      searchHistory: storageManager.getSearchHistory(),
      streakFreeze,
    },
  };

  const state = storageManager.getRecoveryState();

  return {
    app: 'REVERIE',
    appVersion: APP_VERSION,
    schemaVersion: 2,
    backupVersion: RECOVERY_BACKUP_VERSION,
    profileId,
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    platform: state.platform,
    includesBookBinaries: false,
    checksum: computeBackupChecksum(data),
    summary: buildBackupSummary(data),
    data,
  };
}

export async function serializeReverieBackupV2(): Promise<{
  json: string;
  payload: ReverieBackupV2;
  suggestedFileName: string;
}> {
  const payload = await createReverieBackupV2();
  const json = JSON.stringify(payload, null, 2);
  const integrity = validateBackupPayloadIntegrity(payload, json);
  if (!integrity.valid) {
    const reason = integrity.reason || 'Backup serialization integrity check failed.';
    recordDiagnosticError({
      code: 'REV-BKP-002',
      module: 'Automatic Backups',
      operation: 'Verify serialized backup integrity',
      technicalSummary: reason,
    });
    throw new Error(reason);
  }

  return {
    json,
    payload,
    suggestedFileName: buildDatedBackupFileName(new Date(payload.exportedAt)),
  };
}

export interface BackupExportResult {
  ok: boolean;
  fileName: string;
  bytes: number;
  payload: ReverieBackupV2;
}

/**
 * Triggers a clean browser/PWA download of the Schema v2 backup JSON file.
 */
export async function downloadReverieBackupV2(): Promise<BackupExportResult> {
  const attemptedAt = new Date().toISOString();
  storageManager.updateRecoveryState({
    lastAttemptedBackupAt: attemptedAt,
  });

  const { json, payload, suggestedFileName } = await serializeReverieBackupV2();
  triggerFileDownload(json, suggestedFileName, 'application/json;charset=utf-8;');

  const bytes = new TextEncoder().encode(json).byteLength;
  storageManager.updateRecoveryState({
    lastBackupAt: payload.exportedAt,
    lastAttemptedBackupAt: attemptedAt,
    pendingChangesCount: 0,
    lastBackupStatus: 'success',
    lastBackupDestination: 'browser-download',
    lastBackupError: null,
    lastBackupChecksum: payload.checksum,
  });

  return {
    ok: true,
    fileName: suggestedFileName,
    bytes,
    payload,
  };
}

export type AndroidBackupWriteStage =
  | 'after-temp-write'
  | 'after-temp-verify'
  | 'after-prev-rotate'
  | 'before-promote'
  | 'after-promote';

export interface AndroidBackupWriteResult {
  ok: boolean;
  fileName?: string;
  previousBackupPreserved?: boolean;
  promotionMethod?: 'rename' | 'verified-copy';
  bytesWritten?: number;
  payload?: ReverieBackupV2;
  errorCode?: SafOperationErrorCode;
  error?: string;
}

export interface InterruptedBackupRecoveryResult {
  ok: boolean;
  inspected: boolean;
  primaryStatus: BackupCandidateVerificationStatus | 'missing';
  recovered: boolean;
  recoveredFrom?: string;
  promotedBackupAt?: string;
  cleanedTempFiles: string[];
  availableFallbackFile?: string;
  error?: string;
}

function isWrittenByteCountComplete(bytesWritten: number | undefined, expectedBytes: number): boolean {
  if (typeof bytesWritten !== 'number' || !Number.isFinite(bytesWritten)) {
    return true;
  }
  return bytesWritten >= expectedBytes;
}

function mapSafCodeToDiagnosticCode(errorCode?: SafOperationErrorCode): ReverieErrorCode {
  switch (errorCode) {
    case 'insufficient-storage':
      return 'REV-BKP-006';
    case 'permission-revoked':
      return 'REV-SAF-001';
    case 'missing-folder':
      return 'REV-SAF-002';
    case 'read-only':
      return 'REV-SAF-003';
    case 'verification-failed':
    case 'promotion-failed':
      return 'REV-BKP-007';
    default:
      return 'REV-BKP-003';
  }
}

async function readAndVerifySafBackupFile(
  backupsSegments: string[],
  fileName: string,
  treeUri: string | null | undefined,
  options?: {
    lastModified?: number;
    expectedProfileId?: string;
    expectedChecksum?: string;
  }
): Promise<ParsedBackupCandidate | null> {
  const readRes = await readAndroidJsonFile(backupsSegments, fileName, treeUri);
  if (!readRes.ok) {
    return {
      status: 'unreadable',
      fileName,
      exportedAtMs: 0,
      lastModified: options?.lastModified || 0,
      reason: readRes.error || 'Could not read backup file from SAF folder.',
    };
  }
  if (!readRes.found) {
    return null;
  }

  return parseAndVerifyBackupJsonContent(readRes.content, {
    fileName,
    lastModified: readRes.lastModified ?? options?.lastModified ?? 0,
    expectedProfileId: options?.expectedProfileId,
    expectedChecksum: options?.expectedChecksum,
  });
}

/**
 * Safely preserves `currentPrimaryContent` into `reverie-backup.prev.json` and verifies
 * read-back before allowing replacement of `reverie-backup.json`.
 */
async function preservePreviousValidPrimaryBackup(
  backupsSegments: string[],
  primaryCandidate: ParsedBackupCandidate,
  treeUri: string | null | undefined
): Promise<{ ok: boolean; errorCode?: SafOperationErrorCode; error?: string }> {
  if (primaryCandidate.status !== 'valid' || !primaryCandidate.rawJson || !primaryCandidate.payload) {
    return { ok: true };
  }

  const existingPrev = await readAndVerifySafBackupFile(
    backupsSegments,
    PREVIOUS_BACKUP_FILE_NAME,
    treeUri,
    {
      expectedProfileId: primaryCandidate.payload.profileId,
      expectedChecksum: primaryCandidate.payload.checksum,
    }
  );
  if (existingPrev?.status === 'valid') {
    return { ok: true };
  }

  const expectedBytes = new TextEncoder().encode(primaryCandidate.rawJson).byteLength;
  const writePrev = await writeAndroidJsonFile(
    backupsSegments,
    PREVIOUS_BACKUP_FILE_NAME,
    primaryCandidate.rawJson,
    treeUri
  );
  if (!writePrev.ok || !isWrittenByteCountComplete(writePrev.bytesWritten, expectedBytes)) {
    return {
      ok: false,
      errorCode: writePrev.errorCode || 'io-error',
      error:
        writePrev.error ||
        'Could not preserve previous valid backup copy before replacement.',
    };
  }

  const verifiedPrev = await readAndVerifySafBackupFile(
    backupsSegments,
    PREVIOUS_BACKUP_FILE_NAME,
    treeUri,
    {
      expectedProfileId: primaryCandidate.payload.profileId,
      expectedChecksum: primaryCandidate.payload.checksum,
    }
  );
  if (!verifiedPrev || verifiedPrev.status !== 'valid') {
    return {
      ok: false,
      errorCode: 'verification-failed',
      error:
        verifiedPrev?.reason ||
        'Previous backup generation copy failed read-back verification.',
    };
  }

  return { ok: true };
}

/**
 * Promotes a verified temporary backup (`tempFileName`) to `reverie-backup.json` safely,
 * using SAF rename when supported and falling back to verified copy + read-back verification.
 * Never deletes `tempFileName` unless promotion AND primary read-back verification pass.
 */
async function promoteVerifiedTempToPrimary(
  backupsSegments: string[],
  tempFileName: string,
  json: string,
  payload: ReverieBackupV2,
  primaryExists: boolean,
  treeUri: string | null | undefined
): Promise<{
  ok: boolean;
  promotionMethod?: 'rename' | 'verified-copy';
  bytesWritten?: number;
  errorCode?: SafOperationErrorCode;
  error?: string;
}> {
  const expectedBytes = new TextEncoder().encode(json).byteLength;
  let promotionMethod: 'rename' | 'verified-copy' = 'verified-copy';
  let bytesWritten = expectedBytes;
  let renamedIntoPlace = false;

  if (!primaryExists) {
    const renameRes = await renameAndroidFile(
      backupsSegments,
      tempFileName,
      LATEST_BACKUP_FILE_NAME,
      treeUri
    );
    if (renameRes.ok) {
      renamedIntoPlace = true;
      promotionMethod = 'rename';
    } else if (
      renameRes.errorCode === 'insufficient-storage' ||
      renameRes.errorCode === 'permission-revoked' ||
      renameRes.errorCode === 'missing-folder' ||
      renameRes.errorCode === 'read-only'
    ) {
      return {
        ok: false,
        errorCode: renameRes.errorCode,
        error: renameRes.error || 'Could not rename staged backup to primary.',
      };
    }
  } else {
    // Previous valid primary has already been verified in `reverie-backup.prev.json` (or was corrupt).
    // Attempt delete+rename when supported; if delete or rename is unsupported, fall back cleanly
    // while `tempFileName` and `reverie-backup.prev.json` both remain intact.
    const deletePrimaryRes = await deleteAndroidFile(
      backupsSegments,
      LATEST_BACKUP_FILE_NAME,
      treeUri
    );
    if (deletePrimaryRes.ok) {
      const renameRes = await renameAndroidFile(
        backupsSegments,
        tempFileName,
        LATEST_BACKUP_FILE_NAME,
        treeUri
      );
      if (renameRes.ok) {
        renamedIntoPlace = true;
        promotionMethod = 'rename';
      } else if (
        renameRes.errorCode === 'insufficient-storage' ||
        renameRes.errorCode === 'permission-revoked' ||
        renameRes.errorCode === 'missing-folder' ||
        renameRes.errorCode === 'read-only'
      ) {
        return {
          ok: false,
          errorCode: renameRes.errorCode,
          error: renameRes.error || 'Failed promoting verified staged backup.',
        };
      }
    } else if (
      deletePrimaryRes.errorCode === 'permission-revoked' ||
      deletePrimaryRes.errorCode === 'missing-folder' ||
      deletePrimaryRes.errorCode === 'read-only'
    ) {
      return {
        ok: false,
        errorCode: deletePrimaryRes.errorCode,
        error: deletePrimaryRes.error || 'Unable to replace previous primary backup.',
      };
    }
  }

  if (!renamedIntoPlace) {
    promotionMethod = 'verified-copy';
    const writeMain = await writeAndroidJsonFile(
      backupsSegments,
      LATEST_BACKUP_FILE_NAME,
      json,
      treeUri
    );
    if (!writeMain.ok || !isWrittenByteCountComplete(writeMain.bytesWritten, expectedBytes)) {
      return {
        ok: false,
        errorCode: writeMain.errorCode || 'promotion-failed',
        error:
          writeMain.error ||
          `Incomplete primary backup write (${writeMain.bytesWritten ?? 0}/${expectedBytes} bytes). Previous valid backup preserved.`,
      };
    }
    bytesWritten = writeMain.bytesWritten ?? expectedBytes;
  }

  // Mandatory read-back verification of `reverie-backup.json` before reporting success
  const verifiedPrimary = await readAndVerifySafBackupFile(
    backupsSegments,
    LATEST_BACKUP_FILE_NAME,
    treeUri,
    {
      expectedProfileId: payload.profileId,
      expectedChecksum: payload.checksum,
    }
  );
  if (!verifiedPrimary || verifiedPrimary.status !== 'valid') {
    return {
      ok: false,
      errorCode: 'promotion-failed',
      error:
        verifiedPrimary?.reason ||
        'Primary backup failed post-promotion verification. Previous backup generation preserved.',
    };
  }

  return {
    ok: true,
    promotionMethod,
    bytesWritten,
  };
}

/**
 * Deletes only managed REVERIE temp files (`reverie-backup.tmp*.json`) and bounded
 * excess dated archives (`reverie-backup-YYYY-MM-DD.json`) ONLY AFTER a valid primary
 * backup has been verified. Never touches `reverie-backup.json`, `reverie-backup.prev.json`,
 * or any unrelated user files in the recovery directory.
 */
async function cleanupManagedBackupsAfterVerification(
  backupsSegments: string[],
  treeUri: string | null | undefined,
  options?: {
    deleteTempFiles?: boolean;
    maxDatedGenerations?: number;
  }
): Promise<{ cleanedFiles: string[]; remainingBackupNames: string[] }> {
  const listRes = await listAndroidDirectoryFiles(backupsSegments, treeUri);
  if (!listRes.ok) {
    return { cleanedFiles: [], remainingBackupNames: [LATEST_BACKUP_FILE_NAME] };
  }

  const files = listRes.files.filter((f) => !f.isDirectory);
  const primaryVerifiedPresent = files.some(
    (f) => f.name.trim().toLowerCase() === LATEST_BACKUP_FILE_NAME && f.sizeBytes > 0
  );
  if (!primaryVerifiedPresent) {
    return {
      cleanedFiles: [],
      remainingBackupNames: files
        .filter((f) => f.name.toLowerCase().endsWith('.json') && !isReverieTempBackupFile(f.name))
        .map((f) => f.name),
    };
  }

  const cleanedFiles: string[] = [];

  if (options?.deleteTempFiles !== false) {
    const tempEntries = files.filter((f) => isReverieTempBackupFile(f.name));
    for (const tmp of tempEntries) {
      const del = await deleteAndroidFile(backupsSegments, tmp.name, treeUri);
      if (del.ok && del.deleted) {
        cleanedFiles.push(tmp.name);
      }
    }
  }

  const maxDated = options?.maxDatedGenerations ?? MAX_DATED_BACKUP_GENERATIONS;
  const datedEntries = files
    .filter((f) => isReverieDatedBackupFile(f.name))
    .sort((a, b) => {
      if (a.name !== b.name) return b.name.localeCompare(a.name);
      return b.lastModified - a.lastModified;
    });

  if (datedEntries.length > maxDated) {
    const excess = datedEntries.slice(maxDated);
    for (const oldDated of excess) {
      const del = await deleteAndroidFile(backupsSegments, oldDated.name, treeUri);
      if (del.ok && del.deleted) {
        cleanedFiles.push(oldDated.name);
      }
    }
  }

  const cleanedSet = new Set(cleanedFiles);
  const remainingBackupNames = files
    .filter(
      (f) =>
        !cleanedSet.has(f.name) &&
        f.name.toLowerCase().endsWith('.json') &&
        !isReverieTempBackupFile(f.name)
    )
    .map((f) => f.name);

  return { cleanedFiles, remainingBackupNames };
}

/**
 * Inspects `Reverie/Backups/` for interrupted, incomplete, or corrupted backups and
 * safely recovers `reverie-backup.json` from the newest verified candidate (`reverie-backup.tmp-*.json`,
 * `reverie-backup.prev.json`, or dated archive) without overwriting a newer valid primary,
 * without creating duplicate recovery files on normal startups, and without touching unknown files.
 */
export async function recoverInterruptedAndroidBackups(
  treeUri?: string | null,
  options?: { readOnly?: boolean; skipWriteManifest?: boolean }
): Promise<InterruptedBackupRecoveryResult> {
  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      inspected: false,
      primaryStatus: 'missing',
      recovered: false,
      cleanedTempFiles: [],
      error: 'Interrupted backup recovery only runs inside the REVERIE Android app.',
    };
  }

  const targetUri = treeUri ?? storageManager.getRecoveryState().recoveryFolderUri;
  const perm = await verifyAndroidRecoveryPermission(targetUri);
  if (!perm.granted || !perm.readable) {
    return {
      ok: false,
      inspected: false,
      primaryStatus: 'unreadable',
      recovered: false,
      cleanedTempFiles: [],
      error: perm.error || 'Recovery folder is inaccessible.',
    };
  }

  const baseSegments = await resolveRecoveryBaseSegments(targetUri);
  const backupsSegments = getRecoverySegments(baseSegments, 'backups');
  const listRes = await listAndroidDirectoryFiles(backupsSegments, targetUri);
  if (!listRes.ok) {
    return {
      ok: false,
      inspected: false,
      primaryStatus: 'unreadable',
      recovered: false,
      cleanedTempFiles: [],
      error: listRes.error || 'Could not list recovery folder backups.',
    };
  }

  const files = listRes.files.filter((f) => !f.isDirectory);
  const primaryEntry = files.find(
    (f) => f.name.trim().toLowerCase() === LATEST_BACKUP_FILE_NAME
  );
  const tempEntries = files
    .filter((f) => isReverieTempBackupFile(f.name))
    .sort((a, b) => b.lastModified - a.lastModified);

  // Fast idempotent exit when startup is clean (no temp files & valid primary)
  if (tempEntries.length === 0 && primaryEntry) {
    const quickPrimary = await readAndVerifySafBackupFile(
      backupsSegments,
      primaryEntry.name,
      targetUri,
      { lastModified: primaryEntry.lastModified }
    );
    if (quickPrimary?.status === 'valid') {
      return {
        ok: true,
        inspected: true,
        primaryStatus: 'valid',
        recovered: false,
        cleanedTempFiles: [],
      };
    }
  }

  const primaryCandidate = primaryEntry
    ? await readAndVerifySafBackupFile(backupsSegments, primaryEntry.name, targetUri, {
        lastModified: primaryEntry.lastModified,
      })
    : null;
  const primaryStatus: BackupCandidateVerificationStatus | 'missing' =
    primaryCandidate?.status ?? 'missing';

  const tempCandidates: ParsedBackupCandidate[] = [];
  for (const tmp of tempEntries) {
    const verified = await readAndVerifySafBackupFile(backupsSegments, tmp.name, targetUri, {
      lastModified: tmp.lastModified,
    });
    if (verified) tempCandidates.push(verified);
  }

  const prevEntry = files.find(
    (f) => f.name.trim().toLowerCase() === PREVIOUS_BACKUP_FILE_NAME
  );
  const prevCandidate = prevEntry
    ? await readAndVerifySafBackupFile(backupsSegments, prevEntry.name, targetUri, {
        lastModified: prevEntry.lastModified,
      })
    : null;

  const datedEntries = files
    .filter((f) => isReverieDatedBackupFile(f.name))
    .sort((a, b) => b.lastModified - a.lastModified);
  const datedCandidates: ParsedBackupCandidate[] = [];
  for (const dated of datedEntries) {
    const verified = await readAndVerifySafBackupFile(backupsSegments, dated.name, targetUri, {
      lastModified: dated.lastModified,
    });
    if (verified) datedCandidates.push(verified);
  }

  const priorityRank = (name: string): number => {
    if (isReverieTempBackupFile(name)) return 3;
    if (name.trim().toLowerCase() === PREVIOUS_BACKUP_FILE_NAME) return 2;
    return 1;
  };

  const validFallbacks = [
    ...tempCandidates.filter((c) => c.status === 'valid'),
    ...(prevCandidate?.status === 'valid' ? [prevCandidate] : []),
    ...datedCandidates.filter((c) => c.status === 'valid'),
  ].sort((a, b) => {
    if (b.exportedAtMs !== a.exportedAtMs) return b.exportedAtMs - a.exportedAtMs;
    if (b.lastModified !== a.lastModified) return b.lastModified - a.lastModified;
    return priorityRank(b.fileName) - priorityRank(a.fileName);
  });

  // Case 1: Primary backup is already valid
  if (primaryCandidate?.status === 'valid' && primaryCandidate.payload) {
    const newerValidTemp = tempCandidates
      .filter(
        (c) =>
          c.status === 'valid' &&
          c.payload &&
          c.exportedAtMs > primaryCandidate.exportedAtMs &&
          c.payload.checksum !== primaryCandidate.payload!.checksum
      )
      .sort((a, b) => b.exportedAtMs - a.exportedAtMs)[0];

    const cleanedTempFiles: string[] = [];

    if (newerValidTemp && newerValidTemp.rawJson && newerValidTemp.payload) {
      if (options?.readOnly || !perm.writable) {
        return {
          ok: true,
          inspected: true,
          primaryStatus: 'valid',
          recovered: false,
          availableFallbackFile: newerValidTemp.fileName,
          cleanedTempFiles: [],
        };
      }

      const prevRes = await preservePreviousValidPrimaryBackup(
        backupsSegments,
        primaryCandidate,
        targetUri
      );
      if (!prevRes.ok) {
        return {
          ok: false,
          inspected: true,
          primaryStatus: 'valid',
          recovered: false,
          cleanedTempFiles: [],
          error: prevRes.error,
        };
      }

      const promo = await promoteVerifiedTempToPrimary(
        backupsSegments,
        newerValidTemp.fileName,
        newerValidTemp.rawJson,
        newerValidTemp.payload,
        true,
        targetUri
      );
      if (!promo.ok) {
        return {
          ok: false,
          inspected: true,
          primaryStatus: 'valid',
          recovered: false,
          cleanedTempFiles: [],
          error: promo.error,
        };
      }

      for (const tmp of tempCandidates) {
        if (tmp.status !== 'unreadable' && tmp.exportedAtMs <= newerValidTemp.exportedAtMs) {
          const del = await deleteAndroidFile(backupsSegments, tmp.fileName, targetUri);
          if (del.ok && del.deleted) cleanedTempFiles.push(tmp.fileName);
        }
      }

      if (!options?.skipWriteManifest) {
        const listAfter = await listAndroidDirectoryFiles(backupsSegments, targetUri);
        const backupNames = listAfter.ok
          ? listAfter.files
              .filter(
                (f) =>
                  !f.isDirectory &&
                  f.name.toLowerCase().endsWith('.json') &&
                  !isReverieTempBackupFile(f.name)
              )
              .map((f) => f.name)
          : [LATEST_BACKUP_FILE_NAME, PREVIOUS_BACKUP_FILE_NAME];
        const manifestRead = await readAndroidJsonFile(
          getRecoverySegments(baseSegments, 'manifest'),
          MANIFEST_FILE_NAME,
          targetUri
        );
        const prevManifest =
          manifestRead.ok && manifestRead.found && manifestRead.content
            ? parseRecoveryManifest(manifestRead.content)
            : null;
        const manifest = await buildReverieManifest(
          prevManifest?.createdAt,
          backupNames,
          newerValidTemp.payload.profileId
        );
        await writeReverieManifestSafely(manifest, baseSegments, targetUri);
      }

      recordDiagnosticError({
        code: 'REV-RCV-005',
        module: 'Recovery & Restoration',
        operation: 'Promote verified interrupted temporary backup',
        technicalSummary: `Promoted verified staged backup (${newerValidTemp.fileName}) to primary after interrupted save.`,
        severity: 'warning',
      });
      recordBackupLifecycleEvent({
        stage: 'recover',
        outcome: 'warning',
        errorCode: 'REV-RCV-005',
        summary: 'Recovered newer verified staged temporary backup to primary.',
      });

      const currentRecovery = storageManager.getRecoveryState();
      const prevTs = currentRecovery.lastBackupAt ? Date.parse(currentRecovery.lastBackupAt) : 0;
      if (newerValidTemp.exportedAtMs > prevTs) {
        storageManager.updateRecoveryState({
          lastBackupAt: newerValidTemp.payload.exportedAt,
          lastBackupChecksum: newerValidTemp.payload.checksum,
          lastBackupDestination: 'android-saf',
          lastBackupError: null,
        });
      }

      return {
        ok: true,
        inspected: true,
        primaryStatus: 'valid',
        recovered: true,
        recoveredFrom: newerValidTemp.fileName,
        promotedBackupAt: newerValidTemp.payload.exportedAt,
        cleanedTempFiles,
      };
    }

    // Primary is valid and strictly newer/equal; clean only obsolete/incomplete/older temps
    if (!options?.readOnly && perm.writable && tempCandidates.length > 0) {
      for (const tmp of tempCandidates) {
        if (
          tmp.status === 'incomplete' ||
          tmp.status === 'corrupted' ||
          (tmp.status === 'valid' && tmp.exportedAtMs <= primaryCandidate.exportedAtMs)
        ) {
          const del = await deleteAndroidFile(backupsSegments, tmp.fileName, targetUri);
          if (del.ok && del.deleted) cleanedTempFiles.push(tmp.fileName);
        }
      }
    }

    return {
      ok: true,
      inspected: true,
      primaryStatus: 'valid',
      recovered: false,
      cleanedTempFiles,
    };
  }

  // Case 2: Primary is missing, incomplete, or corrupted
  const bestFallback = validFallbacks[0];
  if (!bestFallback || !bestFallback.rawJson || !bestFallback.payload) {
    // Do NOT delete any potentially recoverable files when primary is invalid and no valid fallback exists
    return {
      ok: false,
      inspected: true,
      primaryStatus,
      recovered: false,
      cleanedTempFiles: [],
      error:
        primaryCandidate?.reason ||
        'Primary backup is missing or damaged and no valid recovery generation was found.',
    };
  }

  if (options?.readOnly || !perm.writable) {
    return {
      ok: true,
      inspected: true,
      primaryStatus,
      recovered: false,
      availableFallbackFile: bestFallback.fileName,
      cleanedTempFiles: [],
    };
  }

  let promoted = false;
  if (isReverieTempBackupFile(bestFallback.fileName)) {
    const promo = await promoteVerifiedTempToPrimary(
      backupsSegments,
      bestFallback.fileName,
      bestFallback.rawJson,
      bestFallback.payload,
      Boolean(primaryEntry),
      targetUri
    );
    promoted = promo.ok;
    if (!promo.ok) {
      return {
        ok: false,
        inspected: true,
        primaryStatus,
        recovered: false,
        availableFallbackFile: bestFallback.fileName,
        cleanedTempFiles: [],
        error: promo.error,
      };
    }
  } else {
    // Copy from .prev.json or dated backup WITHOUT deleting the source generation
    const expectedBytes = new TextEncoder().encode(bestFallback.rawJson).byteLength;
    const writeRestored = await writeAndroidJsonFile(
      backupsSegments,
      LATEST_BACKUP_FILE_NAME,
      bestFallback.rawJson,
      targetUri
    );
    if (!writeRestored.ok || !isWrittenByteCountComplete(writeRestored.bytesWritten, expectedBytes)) {
      return {
        ok: false,
        inspected: true,
        primaryStatus,
        recovered: false,
        availableFallbackFile: bestFallback.fileName,
        cleanedTempFiles: [],
        error: writeRestored.error || 'Could not restore primary backup from previous generation.',
      };
    }
    const verifiedRestored = await readAndVerifySafBackupFile(
      backupsSegments,
      LATEST_BACKUP_FILE_NAME,
      targetUri,
      {
        expectedProfileId: bestFallback.payload.profileId,
        expectedChecksum: bestFallback.payload.checksum,
      }
    );
    if (!verifiedRestored || verifiedRestored.status !== 'valid') {
      return {
        ok: false,
        inspected: true,
        primaryStatus,
        recovered: false,
        availableFallbackFile: bestFallback.fileName,
        cleanedTempFiles: [],
        error: 'Restored primary backup failed verification.',
      };
    }
    promoted = true;
  }

  const cleanedTempFiles: string[] = [];
  if (promoted) {
    for (const tmp of tempCandidates) {
      if (
        tmp.status === 'incomplete' ||
        tmp.status === 'corrupted' ||
        (tmp.status === 'valid' && tmp.exportedAtMs <= bestFallback.exportedAtMs)
      ) {
        const del = await deleteAndroidFile(backupsSegments, tmp.fileName, targetUri);
        if (del.ok && del.deleted) cleanedTempFiles.push(tmp.fileName);
      }
    }

    if (!options?.skipWriteManifest) {
      const listAfter = await listAndroidDirectoryFiles(backupsSegments, targetUri);
      const backupNames = listAfter.ok
        ? listAfter.files
            .filter(
              (f) =>
                !f.isDirectory &&
                f.name.toLowerCase().endsWith('.json') &&
                !isReverieTempBackupFile(f.name)
            )
            .map((f) => f.name)
        : [LATEST_BACKUP_FILE_NAME];
      const manifestRead = await readAndroidJsonFile(
        getRecoverySegments(baseSegments, 'manifest'),
        MANIFEST_FILE_NAME,
        targetUri
      );
      const prevManifest =
        manifestRead.ok && manifestRead.found && manifestRead.content
          ? parseRecoveryManifest(manifestRead.content)
          : null;
      const manifest = await buildReverieManifest(
        prevManifest?.createdAt,
        backupNames,
        bestFallback.payload.profileId
      );
      await writeReverieManifestSafely(manifest, baseSegments, targetUri);
    }

    recordDiagnosticError({
      code: 'REV-RCV-005',
      module: 'Recovery & Restoration',
      operation: 'Recover corrupted or missing primary backup',
      technicalSummary: `Primary backup (${primaryStatus}) repaired from verified generation (${bestFallback.fileName}).`,
      severity: 'warning',
    });
    recordBackupLifecycleEvent({
      stage: 'recover',
      outcome: 'warning',
      errorCode: 'REV-RCV-005',
      summary: `Recovered primary backup from ${bestFallback.fileName} after detecting ${primaryStatus} primary.`,
    });

    const currentRecovery = storageManager.getRecoveryState();
    const prevTs = currentRecovery.lastBackupAt ? Date.parse(currentRecovery.lastBackupAt) : 0;
    if (bestFallback.exportedAtMs >= prevTs) {
      storageManager.updateRecoveryState({
        lastBackupAt: bestFallback.payload.exportedAt,
        lastBackupChecksum: bestFallback.payload.checksum,
        lastBackupDestination: 'android-saf',
        lastBackupError: null,
      });
    }
  }

  return {
    ok: true,
    inspected: true,
    primaryStatus,
    recovered: promoted,
    recoveredFrom: bestFallback.fileName,
    promotedBackupAt: bestFallback.payload.exportedAt,
    cleanedTempFiles,
  };
}

/**
 * Safely writes `Reverie/Backups/reverie-backup.json` using a staged crash-safe flow:
 * 1. Writes complete payload to a uniquely named temp file (`reverie-backup.tmp-<ts>-<rand>.json`).
 * 2. Reads back & verifies temp JSON structure, schema, profile UUID, and FNV-1a checksum.
 * 3. Preserves & verifies the previous valid `reverie-backup.json` inside `reverie-backup.prev.json`.
 * 4. Promotes verified temp -> `reverie-backup.json` (SAF rename or verified copy fallback) + read-back verification.
 * 5. Cleans up temp files, rotates bounded dated archives, and stages `reverie-manifest.json`.
 * Never deletes or overwrites the last valid backup before confirming replacement is safe.
 */
export async function writeBackupToAndroidRecoveryFolder(options?: {
  treeUri?: string | null;
  includeDatedCopy?: boolean;
  precomputed?: {
    json: string;
    payload: ReverieBackupV2;
    suggestedFileName: string;
  };
  onStageForTesting?: (stage: AndroidBackupWriteStage) => void | Promise<void>;
}): Promise<AndroidBackupWriteResult> {
  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      errorCode: 'permission-revoked',
      error: 'Android SAF recovery folder backup requires the REVERIE Android app.',
    };
  }

  const attemptedAt = new Date().toISOString();
  storageManager.updateRecoveryState({
    lastAttemptedBackupAt: attemptedAt,
  });

  const targetUri = options?.treeUri ?? storageManager.getRecoveryState().recoveryFolderUri;
  const perm = await verifyAndroidRecoveryPermission(targetUri);
  if (!perm.granted || !perm.writable) {
    const errMsg = perm.error || 'Android recovery folder permission missing or revoked.';
    const errorCode: SafOperationErrorCode =
      perm.folderExists === false
        ? 'missing-folder'
        : perm.readable && !perm.writable
        ? 'read-only'
        : 'permission-revoked';
    const diagCode = mapSafCodeToDiagnosticCode(errorCode);
    recordDiagnosticError({
      code: diagCode,
      module: 'Automatic Backups',
      operation: 'Verify Android folder permission before backup',
      technicalSummary: errMsg,
    });
    recordBackupLifecycleEvent({
      stage: 'failure',
      outcome: 'error',
      errorCode: diagCode,
      summary: 'Backup aborted because Android recovery folder permission is unavailable.',
    });
    storageManager.updateRecoveryState({
      lastAttemptedBackupAt: attemptedAt,
      lastBackupStatus: 'error',
      lastBackupError: errMsg,
    });
    return { ok: false, errorCode, error: errMsg };
  }

  const ensured = await ensureRecoverySubfolders(targetUri);
  if (!ensured.ok) {
    const errMsg = ensured.error || 'Could not verify Reverie subfolders.';
    const errorCode: SafOperationErrorCode = ensured.error
      ?.toLowerCase()
      .includes('read-only')
      ? 'read-only'
      : 'missing-folder';
    const diagCode = mapSafCodeToDiagnosticCode(errorCode);
    recordDiagnosticError({
      code: diagCode,
      module: 'Automatic Backups',
      operation: 'Verify Reverie recovery folders',
      technicalSummary: errMsg,
    });
    recordBackupLifecycleEvent({
      stage: 'failure',
      outcome: 'error',
      errorCode: diagCode,
      summary: 'Backup aborted because recovery subfolders could not be accessed.',
    });
    storageManager.updateRecoveryState({
      lastAttemptedBackupAt: attemptedAt,
      lastBackupStatus: 'error',
      lastBackupError: errMsg,
    });
    return { ok: false, errorCode, error: errMsg };
  }

  const baseSegments = ensured.baseSegments;
  let serialized = options?.precomputed;
  if (!serialized) {
    try {
      serialized = await serializeReverieBackupV2();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to prepare verified backup snapshot.';
      recordDiagnosticError({
        code: 'REV-BKP-001',
        module: 'Automatic Backups',
        operation: 'Serialize library snapshot for backup',
        error: err,
      });
      recordBackupLifecycleEvent({
        stage: 'failure',
        outcome: 'error',
        errorCode: 'REV-BKP-001',
        summary: 'Failed serializing library snapshot for backup.',
      });
      storageManager.updateRecoveryState({
        lastAttemptedBackupAt: attemptedAt,
        lastBackupStatus: 'error',
        lastBackupError: errMsg,
      });
      return { ok: false, errorCode: 'io-error', error: errMsg };
    }
  }

  const { json, payload, suggestedFileName } = serialized;
  const integrity = validateBackupPayloadIntegrity(payload, json);
  if (!integrity.valid) {
    const errMsg = integrity.reason || 'Backup payload failed integrity validation.';
    recordDiagnosticError({
      code: 'REV-BKP-002',
      module: 'Automatic Backups',
      operation: 'Validate backup payload integrity',
      technicalSummary: errMsg,
    });
    recordBackupLifecycleEvent({
      stage: 'failure',
      outcome: 'error',
      errorCode: 'REV-BKP-002',
      summary: 'In-memory backup payload failed integrity validation.',
    });
    storageManager.updateRecoveryState({
      lastAttemptedBackupAt: attemptedAt,
      lastBackupStatus: 'error',
      lastBackupError: errMsg,
    });
    return { ok: false, errorCode: 'verification-failed', error: errMsg };
  }

  const expectedBytes = new TextEncoder().encode(json).byteLength;
  const backupsSegments = getRecoverySegments(baseSegments, 'backups');
  const tempFileName = buildStagedTempBackupFileName();

  // Stage 1: Write complete backup payload to uniquely named temporary file
  const stagedWrite = await writeAndroidJsonFile(
    backupsSegments,
    tempFileName,
    json,
    targetUri
  );
  if (!stagedWrite.ok || !isWrittenByteCountComplete(stagedWrite.bytesWritten, expectedBytes)) {
    // Clean up only this failed temporary file so disk space isn't wasted; primary stays untouched
    await deleteAndroidFile(backupsSegments, tempFileName, targetUri).catch(() => {});
    const errorCode = stagedWrite.errorCode || 'io-error';
    const diagCode = mapSafCodeToDiagnosticCode(errorCode);
    const errMsg =
      stagedWrite.error ||
      `Incomplete staged backup write (${stagedWrite.bytesWritten ?? 0}/${expectedBytes} bytes). Previous valid backup preserved.`;
    recordDiagnosticError({
      code: diagCode,
      module: 'Automatic Backups',
      operation: 'Write staged temporary backup',
      technicalSummary: errMsg,
    });
    recordBackupLifecycleEvent({
      stage: 'failure',
      outcome: 'error',
      errorCode: diagCode,
      summary:
        errorCode === 'insufficient-storage'
          ? 'Staged backup stopped due to insufficient storage; previous valid backup preserved.'
          : 'Staged backup write failed; previous valid backup preserved.',
    });
    storageManager.updateRecoveryState({
      lastAttemptedBackupAt: attemptedAt,
      lastBackupStatus: 'error',
      lastBackupError: errMsg,
    });
    return { ok: false, errorCode, error: errMsg };
  }

  recordBackupLifecycleEvent({
    stage: 'create',
    outcome: 'success',
    summary: `Staged backup written (${expectedBytes} bytes).`,
  });

  if (options?.onStageForTesting) {
    await options.onStageForTesting('after-temp-write');
  }

  // Stage 2: Read back & verify temporary file structure, schema, profile UUID, and checksum
  const verifiedTemp = await readAndVerifySafBackupFile(
    backupsSegments,
    tempFileName,
    targetUri,
    {
      expectedProfileId: payload.profileId,
      expectedChecksum: payload.checksum,
    }
  );
  if (!verifiedTemp || verifiedTemp.status !== 'valid') {
    await deleteAndroidFile(backupsSegments, tempFileName, targetUri).catch(() => {});
    const errMsg =
      verifiedTemp?.reason ||
      'Staged temporary backup failed read-back verification. Previous valid backup preserved.';
    recordDiagnosticError({
      code: 'REV-BKP-007',
      module: 'Automatic Backups',
      operation: 'Verify staged temporary backup read-back',
      technicalSummary: errMsg,
    });
    recordBackupLifecycleEvent({
      stage: 'failure',
      outcome: 'error',
      errorCode: 'REV-BKP-007',
      summary: 'Staged temporary backup failed read-back verification; primary left untouched.',
    });
    storageManager.updateRecoveryState({
      lastAttemptedBackupAt: attemptedAt,
      lastBackupStatus: 'error',
      lastBackupError: errMsg,
    });
    return { ok: false, errorCode: 'verification-failed', error: errMsg };
  }

  recordBackupLifecycleEvent({
    stage: 'verify',
    outcome: 'success',
    summary: `Verified staged backup checksum ${payload.checksum.slice(0, 8)}.`,
  });

  if (options?.onStageForTesting) {
    await options.onStageForTesting('after-temp-verify');
  }

  // Stage 3: Inspect existing primary backup; if valid, preserve it in `reverie-backup.prev.json` first
  const currentPrimary = await readAndVerifySafBackupFile(
    backupsSegments,
    LATEST_BACKUP_FILE_NAME,
    targetUri
  );
  let previousBackupPreserved = false;

  if (currentPrimary?.status === 'valid') {
    const prevResult = await preservePreviousValidPrimaryBackup(
      backupsSegments,
      currentPrimary,
      targetUri
    );
    if (!prevResult.ok) {
      // Abort BEFORE touching `reverie-backup.json`; remove unpromoted temp on insufficient storage
      if (prevResult.errorCode === 'insufficient-storage') {
        await deleteAndroidFile(backupsSegments, tempFileName, targetUri).catch(() => {});
      }
      const diagCode = mapSafCodeToDiagnosticCode(prevResult.errorCode || 'io-error');
      const errMsg =
        prevResult.error ||
        'Could not preserve previous backup generation. Primary backup left untouched.';
      recordDiagnosticError({
        code: diagCode,
        module: 'Automatic Backups',
        operation: 'Preserve previous valid backup generation',
        technicalSummary: errMsg,
      });
      recordBackupLifecycleEvent({
        stage: 'failure',
        outcome: 'error',
        errorCode: diagCode,
        summary: 'Aborted promotion because previous backup generation could not be preserved.',
      });
      storageManager.updateRecoveryState({
        lastAttemptedBackupAt: attemptedAt,
        lastBackupStatus: 'error',
        lastBackupError: errMsg,
      });
      return {
        ok: false,
        errorCode: prevResult.errorCode || 'io-error',
        error: errMsg,
      };
    }
    previousBackupPreserved = true;
  }

  if (options?.onStageForTesting) {
    await options.onStageForTesting('after-prev-rotate');
    await options.onStageForTesting('before-promote');
  }

  // Stage 4: Promote verified temp -> `reverie-backup.json` and verify read-back
  const promoResult = await promoteVerifiedTempToPrimary(
    backupsSegments,
    tempFileName,
    json,
    payload,
    currentPrimary !== null,
    targetUri
  );
  if (!promoResult.ok) {
    // Keep BOTH `reverie-backup.prev.json` AND verified `tempFileName` intact for recovery
    const errorCode = promoResult.errorCode || 'promotion-failed';
    const diagCode = mapSafCodeToDiagnosticCode(errorCode);
    const errMsg =
      promoResult.error ||
      'Backup promotion failed. Previous valid backup and verified staged copy remain safe.';
    recordDiagnosticError({
      code: diagCode,
      module: 'Automatic Backups',
      operation: 'Promote verified backup to primary',
      technicalSummary: errMsg,
    });
    recordBackupLifecycleEvent({
      stage: 'failure',
      outcome: 'error',
      errorCode: diagCode,
      summary: 'Backup promotion to primary failed; verified previous & temp backups kept intact.',
    });
    storageManager.updateRecoveryState({
      lastAttemptedBackupAt: attemptedAt,
      lastBackupStatus: 'error',
      lastBackupError: errMsg,
    });
    return {
      ok: false,
      previousBackupPreserved,
      errorCode,
      error: errMsg,
    };
  }

  recordBackupLifecycleEvent({
    stage: 'promote',
    outcome: 'success',
    summary: `Promoted verified backup via ${promoResult.promotionMethod || 'verified-copy'}.`,
  });

  if (options?.onStageForTesting) {
    await options.onStageForTesting('after-promote');
  }

  // Stage 5: Optional dated archive + bounded cleanup (ONLY after verified primary)
  if (options?.includeDatedCopy) {
    const datedWrite = await writeAndroidJsonFile(
      backupsSegments,
      suggestedFileName,
      json,
      targetUri
    );
    if (!datedWrite.ok) {
      recordDiagnosticError({
        code: mapSafCodeToDiagnosticCode(datedWrite.errorCode),
        module: 'Automatic Backups',
        operation: 'Write dated backup archive',
        technicalSummary:
          datedWrite.error || 'Optional dated backup archive could not be written.',
        severity: 'warning',
      });
    }
  }

  const cleanupRes = await cleanupManagedBackupsAfterVerification(
    backupsSegments,
    targetUri,
    {
      deleteTempFiles: true,
      maxDatedGenerations: MAX_DATED_BACKUP_GENERATIONS,
    }
  );
  if (cleanupRes.cleanedFiles.length > 0) {
    recordBackupLifecycleEvent({
      stage: 'cleanup',
      outcome: 'success',
      summary: `Cleaned ${cleanupRes.cleanedFiles.length} superseded temporary/dated backup file(s).`,
    });
  }

  // Stage 6: Safely update `reverie-manifest.json`
  const manifestRead = await readAndroidJsonFile(
    getRecoverySegments(baseSegments, 'manifest'),
    MANIFEST_FILE_NAME,
    targetUri
  );
  const existingManifest =
    manifestRead.ok && manifestRead.found && manifestRead.content
      ? parseRecoveryManifest(manifestRead.content)
      : null;
  const manifest = await buildReverieManifest(
    existingManifest?.createdAt,
    cleanupRes.remainingBackupNames,
    payload.profileId
  );
  const manifestWrite = await writeReverieManifestSafely(manifest, baseSegments, targetUri);
  if (!manifestWrite.ok) {
    recordDiagnosticError({
      code: 'REV-BKP-003',
      module: 'Automatic Backups',
      operation: 'Update recovery manifest after backup',
      technicalSummary: manifestWrite.error || 'Manifest file could not be refreshed.',
      severity: 'warning',
    });
  }

  storageManager.updateRecoveryState({
    profileId: payload.profileId,
    recoveryConfigured: true,
    recoverySkipped: false,
    lastBackupAt: payload.exportedAt,
    lastAttemptedBackupAt: attemptedAt,
    pendingChangesCount: 0,
    lastBackupStatus: 'success',
    lastBackupDestination: 'android-saf',
    lastBackupError: null,
    lastBackupChecksum: payload.checksum,
  });

  return {
    ok: true,
    fileName: LATEST_BACKUP_FILE_NAME,
    previousBackupPreserved,
    promotionMethod: promoResult.promotionMethod,
    bytesWritten: promoResult.bytesWritten ?? expectedBytes,
    payload,
  };
}
