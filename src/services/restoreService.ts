import {
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_SETTINGS,
  parseValidTimestamp,
  restoreDatabaseRecords,
} from '../db/storage';
import { isNativeAndroidRuntime } from '../native/reverieRecovery';
import {
  MAX_READING_INTERESTS,
  type Book,
  type BookNote,
  type Bookmark,
  type Library,
  type ReadingProgress,
  type ReadingSession,
  type UserProfile,
  type UserSettings,
} from '../types';
import { safeStorageSet } from '../utils/safeBrowser';
import { sanitizeCoverUrl, sanitizeText } from '../utils/securityValidation';
import {
  mergeDailyAppUsageMaps,
  mergeStreakFreezeStates,
  sanitizeDailyAppUsageMap,
  sanitizeStreakFreezeState,
} from '../utils/streakTracker';
import {
  pickAndroidRecoveryFolder,
  readAndroidJsonFile,
} from './androidRecoveryBridge';
import {
  computeBackupChecksum,
  createReverieBackupV2,
  ReverieBackupDataV2,
  ReverieBackupV2,
} from './backupService';
import {
  APP_VERSION,
  isValidProfileUuid,
  RECOVERY_BACKUP_VERSION,
} from './localProfile';
import {
  getRecoverySegments,
  inspectRecoveryFolder,
  LATEST_BACKUP_FILE_NAME,
  ManifestHealthStatus,
  RecoveryFolderInspection,
  resolveRecoveryBaseSegments,
} from './recoveryFolder';
import { storageManager } from './storageManager';
import { recordDiagnosticError } from './diagnosticsService';

export type RestoreMode = 'merge' | 'replace';

export interface RestorePreviewSummary {
  schemaVersion: number;
  backupVersion: number;
  appVersion: string | null;
  profileId: string | null;
  matchesCurrentProfile: boolean | null;
  exportedAt: string | null;
  checksumValid: boolean;
  checksumVerified: boolean;
  booksCount: number;
  customCoversCount: number;
  librariesCount: number;
  bookmarksCount: number;
  notesCount: number;
  progressCount: number;
  sessionsCount: number;
  streakDaysCount: number;
  streakFreezeTokensCount: number;
  frozenDatesCount: number;
  hasSettings: boolean;
  hasCustomBanner: boolean;
  darkMode: boolean | null;
  missingBinariesCount: number;
  isOlderThanLocalData: boolean;
  localLatestActivityAt: string | null;
}

export interface BackupValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  preview: RestorePreviewSummary | null;
  normalizedData: ReverieBackupDataV2 | null;
}

export interface ExecuteRestoreOptions {
  confirmedReplace?: boolean;
}

export interface ExecuteRestoreResult {
  ok: boolean;
  mode: RestoreMode;
  restoredBooks: number;
  missingBinariesCount: number;
  restoredProfileId: string | null;
  safetySnapshotCreated: boolean;
  settingsApplied?: boolean;
  error?: string;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeBookRecord(raw: unknown): Book | null {
  if (!isObjectRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.displayTitle !== 'string' || !raw.displayTitle.trim()) return null;

  const format = raw.format === 'epub' ? 'epub' : 'pdf';
  const rawCover = typeof raw.coverUrl === 'string' ? raw.coverUrl : undefined;
  const safeCover = rawCover ? sanitizeCoverUrl(rawCover) : undefined;

  return {
    id: raw.id.trim(),
    sourceUri: typeof raw.sourceUri === 'string' ? raw.sourceUri : '',
    originalFileName:
      typeof raw.originalFileName === 'string' ? raw.originalFileName : `${raw.displayTitle}.${format}`,
    displayTitle: sanitizeText(raw.displayTitle, 200) || 'Untitled Book',
    author: typeof raw.author === 'string' ? sanitizeText(raw.author, 140) || 'Unknown Author' : 'Unknown Author',
    format,
    coverUrl: safeCover,
    libraryId: typeof raw.libraryId === 'string' && raw.libraryId.trim() ? raw.libraryId : 'lib-main',
    addedAt: parseValidTimestamp(raw.addedAt) > 0 ? String(raw.addedAt) : '',
    lastOpenedAt: parseValidTimestamp(raw.lastOpenedAt) > 0 ? String(raw.lastOpenedAt) : undefined,
    updatedAt: parseValidTimestamp(raw.updatedAt) > 0 ? String(raw.updatedAt) : undefined,
    isAvailable: typeof raw.isAvailable === 'boolean' ? raw.isAvailable : true,
    fileSize: typeof raw.fileSize === 'string' ? raw.fileSize : undefined,
    pageCount: typeof raw.pageCount === 'number' && Number.isFinite(raw.pageCount) ? raw.pageCount : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
  };
}

function sanitizeLibraryRecord(raw: unknown): Library | null {
  if (!isObjectRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;

  const allowedThemes = new Set(['british-library', 'aurora', 'medieval', 'fireplace-study']);
  const themeId =
    typeof raw.themeId === 'string' && allowedThemes.has(raw.themeId)
      ? (raw.themeId as Library['themeId'])
      : 'british-library';

  return {
    id: raw.id.trim(),
    name: sanitizeText(raw.name, 120) || 'Library Shelf',
    themeId,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    createdAt: parseValidTimestamp(raw.createdAt) > 0 ? String(raw.createdAt) : '',
    updatedAt: parseValidTimestamp(raw.updatedAt) > 0 ? String(raw.updatedAt) : '',
  };
}

function sanitizeBookmarkRecord(raw: unknown): Bookmark | null {
  if (!isObjectRecord(raw)) return null;
  if (typeof raw.id !== 'string' || typeof raw.bookId !== 'string') return null;

  return {
    id: raw.id,
    bookId: raw.bookId,
    location: typeof raw.location === 'number' && Number.isFinite(raw.location) ? raw.location : 1,
    cfi: typeof raw.cfi === 'string' ? raw.cfi : undefined,
    label: typeof raw.label === 'string' ? raw.label : 'Bookmark',
    sticker: typeof raw.sticker === 'string' ? raw.sticker : undefined,
    snippet: typeof raw.snippet === 'string' ? raw.snippet : undefined,
    createdAt: parseValidTimestamp(raw.createdAt) > 0 ? String(raw.createdAt) : '',
    updatedAt: parseValidTimestamp(raw.updatedAt) > 0 ? String(raw.updatedAt) : undefined,
  };
}

function sanitizeNoteRecord(raw: unknown): BookNote | null {
  if (!isObjectRecord(raw)) return null;
  if (typeof raw.id !== 'string' || typeof raw.bookId !== 'string') return null;
  if (typeof raw.content !== 'string') return null;

  return {
    id: raw.id,
    bookId: raw.bookId,
    pageNumber: typeof raw.pageNumber === 'number' && Number.isFinite(raw.pageNumber) ? raw.pageNumber : 1,
    content: raw.content,
    chapterTitle: typeof raw.chapterTitle === 'string' ? raw.chapterTitle : undefined,
    createdAt: parseValidTimestamp(raw.createdAt) > 0 ? String(raw.createdAt) : '',
    updatedAt: parseValidTimestamp(raw.updatedAt) > 0 ? String(raw.updatedAt) : undefined,
  };
}

function sanitizeProgressRecord(raw: unknown): ReadingProgress | null {
  if (!isObjectRecord(raw)) return null;
  if (typeof raw.bookId !== 'string' || !raw.bookId.trim()) return null;

  return {
    bookId: raw.bookId.trim(),
    currentPage: typeof raw.currentPage === 'number' && Number.isFinite(raw.currentPage) ? raw.currentPage : 1,
    totalPages: typeof raw.totalPages === 'number' && Number.isFinite(raw.totalPages) ? raw.totalPages : 1,
    percentage: typeof raw.percentage === 'number' && Number.isFinite(raw.percentage) ? raw.percentage : 0,
    cfi: typeof raw.cfi === 'string' ? raw.cfi : undefined,
    chapterName: typeof raw.chapterName === 'string' ? raw.chapterName : undefined,
    updatedAt: parseValidTimestamp(raw.updatedAt) > 0 ? String(raw.updatedAt) : '',
  };
}

function sanitizeSessionRecord(raw: unknown): ReadingSession | null {
  if (!isObjectRecord(raw)) return null;
  if (typeof raw.id !== 'string' || typeof raw.bookId !== 'string') return null;

  return {
    id: raw.id,
    bookId: raw.bookId,
    bookTitle: typeof raw.bookTitle === 'string' ? raw.bookTitle : 'Book',
    durationSeconds:
      typeof raw.durationSeconds === 'number' && Number.isFinite(raw.durationSeconds)
        ? Math.max(0, raw.durationSeconds)
        : 0,
    pagesRead:
      typeof raw.pagesRead === 'number' && Number.isFinite(raw.pagesRead)
        ? Math.max(0, raw.pagesRead)
        : 0,
    startTime: parseValidTimestamp(raw.startTime) > 0 ? String(raw.startTime) : '',
    endTime: parseValidTimestamp(raw.endTime) > 0 ? String(raw.endTime) : '',
    date: typeof raw.date === 'string' ? raw.date : '',
  };
}

function sanitizeDailyAppUsage(raw: unknown): Record<string, number> {
  return sanitizeDailyAppUsageMap(raw);
}

/**
 * Parses, strictly validates, and previews a REVERIE backup JSON string (Schema v2 or legacy v1).
 * Never mutates IndexedDB or localStorage.
 */
export async function validateAndPreviewBackupJson(rawJson: string): Promise<BackupValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!rawJson || typeof rawJson !== 'string' || rawJson.trim().length < 2) {
    return {
      valid: false,
      errors: ['The selected backup file is empty or unreadable.'],
      warnings: [],
      preview: null,
      normalizedData: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (parseErr) {
    recordDiagnosticError({
      code: 'REV-RCV-002',
      module: 'Recovery & Restoration',
      operation: 'Parse backup JSON file',
      error: parseErr,
    });
    return {
      valid: false,
      errors: ['Invalid JSON syntax. Please choose an unmodified REVERIE backup (.json) file.'],
      warnings: [],
      preview: null,
      normalizedData: null,
    };
  }

  if (!isObjectRecord(parsed)) {
    recordDiagnosticError({
      code: 'REV-RCV-002',
      module: 'Recovery & Restoration',
      operation: 'Validate backup object structure',
      technicalSummary: 'Backup JSON root is not an object.',
    });
    return {
      valid: false,
      errors: ['This file is not a valid REVERIE library backup.'],
      warnings: [],
      preview: null,
      normalizedData: null,
    };
  }

  if (
    !isObjectRecord(parsed.data) &&
    (Array.isArray(parsed.readingSessions) || Array.isArray(parsed.bookNotes))
  ) {
    recordDiagnosticError({
      code: 'REV-RCV-002',
      module: 'Recovery & Restoration',
      operation: 'Validate backup payload schema',
      technicalSummary: 'Selected file is a Sessions & Notes export rather than a full backup.',
      severity: 'warning',
    });
    return {
      valid: false,
      errors: [
        'This file is a Reading Sessions & Notes export archive, not a full REVERIE library backup. To restore your library, select a full backup exported from Profile → Export Full Backup (JSON) or Settings → Backup (.json).',
      ],
      warnings: [],
      preview: null,
      normalizedData: null,
    };
  }

  if (!isObjectRecord(parsed.data)) {
    recordDiagnosticError({
      code: 'REV-RCV-002',
      module: 'Recovery & Restoration',
      operation: 'Validate backup payload structure',
      technicalSummary: 'Backup file missing required data payload.',
    });
    return {
      valid: false,
      errors: ['This file is not a valid REVERIE library backup (missing "data" payload).'],
      warnings: [],
      preview: null,
      normalizedData: null,
    };
  }

  const schemaVersion =
    typeof parsed.schemaVersion === 'number'
      ? parsed.schemaVersion
      : typeof parsed.version === 'number'
      ? parsed.version
      : null;

  if (schemaVersion !== 1 && schemaVersion !== 2) {
    const schemaMsg =
      schemaVersion === null
        ? 'Unsupported backup format: missing schemaVersion.'
        : `Unsupported backup schema version (${schemaVersion}).`;
    recordDiagnosticError({
      code: 'REV-RCV-002',
      module: 'Recovery & Restoration',
      operation: 'Check backup schema version',
      technicalSummary: schemaMsg,
    });
    return {
      valid: false,
      errors: [schemaMsg],
      warnings: [],
      preview: null,
      normalizedData: null,
    };
  }

  if (schemaVersion === 2 && parsed.app !== 'REVERIE') {
    recordDiagnosticError({
      code: 'REV-RCV-002',
      module: 'Recovery & Restoration',
      operation: 'Verify backup application header',
      technicalSummary: 'Schema v2 backup metadata header does not match REVERIE.',
    });
    return {
      valid: false,
      errors: ['Backup metadata header does not match REVERIE.'],
      warnings: [],
      preview: null,
      normalizedData: null,
    };
  }

  const rawData = parsed.data;
  if (!Array.isArray(rawData.books) || !Array.isArray(rawData.libraries)) {
    recordDiagnosticError({
      code: 'REV-RCV-002',
      module: 'Recovery & Restoration',
      operation: 'Verify backup books and libraries arrays',
      technicalSummary: 'Backup payload missing books or libraries arrays.',
    });
    return {
      valid: false,
      errors: ['Backup payload is incomplete (books or libraries list is missing).'],
      warnings: [],
      preview: null,
      normalizedData: null,
    };
  }

  let checksumVerified = false;
  let checksumValid = true;
  if (schemaVersion === 2 && typeof parsed.checksum === 'string') {
    checksumVerified = true;
    const expected = computeBackupChecksum(rawData as unknown as ReverieBackupDataV2);
    if (expected !== parsed.checksum) {
      checksumValid = false;
      warnings.push(
        'Backup checksum did not match exactly (file may have been manually edited). Records were still inspected cleanly.'
      );
    }
  } else if (schemaVersion === 1) {
    warnings.push(
      'Legacy Schema v1 backup detected: books, covers, libraries, bookmarks, notes, progress & sessions will restore cleanly (streak days were added in Schema v2).'
    );
  }

  const books = rawData.books.map(sanitizeBookRecord).filter((b): b is Book => b !== null);
  const libraries = rawData.libraries
    .map(sanitizeLibraryRecord)
    .filter((l): l is Library => l !== null);
  const bookmarks = Array.isArray(rawData.bookmarks)
    ? rawData.bookmarks.map(sanitizeBookmarkRecord).filter((b): b is Bookmark => b !== null)
    : [];
  const notes = Array.isArray(rawData.notes)
    ? rawData.notes.map(sanitizeNoteRecord).filter((n): n is BookNote => n !== null)
    : [];
  const progress = Array.isArray(rawData.progress)
    ? rawData.progress.map(sanitizeProgressRecord).filter((p): p is ReadingProgress => p !== null)
    : [];
  const sessions = Array.isArray(rawData.sessions)
    ? rawData.sessions.map(sanitizeSessionRecord).filter((s): s is ReadingSession => s !== null)
    : [];

  const rawPrefs = isObjectRecord(rawData.preferences) ? rawData.preferences : {};
  const rawSettingsObj = isObjectRecord(rawData.settings) ? rawData.settings : {};
  const dailyAppUsage = sanitizeDailyAppUsage(
    rawPrefs.dailyAppUsage ?? rawData.dailyAppUsage ?? rawSettingsObj.dailyAppUsage
  );
  const darkMode = typeof rawPrefs.darkMode === 'boolean' ? rawPrefs.darkMode : storageManager.getDarkMode();
  const rawStreakFreeze =
    rawPrefs.streakFreeze ?? rawData.streakFreeze ?? rawSettingsObj.streakFreeze;
  const streakFreeze = rawStreakFreeze
    ? sanitizeStreakFreezeState(rawStreakFreeze)
    : undefined;
  const rawSearchHistory = Array.isArray(rawPrefs.searchHistory)
    ? rawPrefs.searchHistory
    : Array.isArray(rawData.searchHistory)
    ? rawData.searchHistory
    : [];
  const searchHistory = rawSearchHistory
    .filter((item): item is string => typeof item === 'string')
    .slice(0, 5);

  const rawSettings = isObjectRecord(rawData.settings)
    ? (rawData.settings as unknown as UserSettings)
    : DEFAULT_SETTINGS;

  // Resolve UUID profileId strictly (never use display name as identifier)
  const rawHeaderProfileId = parsed.profileId;
  const rawEmbeddedProfileId = isObjectRecord(rawSettings.profile)
    ? rawSettings.profile.profileId
    : undefined;
  const backupProfileId = isValidProfileUuid(rawHeaderProfileId)
    ? rawHeaderProfileId.trim()
    : isValidProfileUuid(rawEmbeddedProfileId)
    ? rawEmbeddedProfileId.trim()
    : null;

  if (
    (typeof rawHeaderProfileId === 'string' && rawHeaderProfileId.trim() && !isValidProfileUuid(rawHeaderProfileId)) ||
    (typeof rawEmbeddedProfileId === 'string' && rawEmbeddedProfileId.trim() && !isValidProfileUuid(rawEmbeddedProfileId))
  ) {
    warnings.push('Backup contained a non-UUID profile identifier; a valid local UUID will be preserved.');
  }

  let currentProfileId: string | null = storageManager.getRecoveryState().profileId;
  if (!currentProfileId) {
    try {
      currentProfileId = await storageManager.getLocalProfileId();
    } catch {
      currentProfileId = null;
    }
  }
  const matchesCurrentProfile =
    backupProfileId && currentProfileId ? backupProfileId === currentProfileId : null;

  if (matchesCurrentProfile === false) {
    warnings.push(
      'This backup belongs to a different local profile ID. Use "Replace Library Metadata" to restore that profile identity on this device, or "Merge" to bring its books into your current profile.'
    );
  }

  const rawNotif: Record<string, unknown> = isObjectRecord(rawSettings.notifications)
    ? rawSettings.notifications
    : {};
  const validTime = (val: unknown, fallback: string) =>
    typeof val === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(val) ? val : fallback;

  const normalizedNotifications = {
    dailyReminderEnabled:
      typeof rawNotif.dailyReminderEnabled === 'boolean'
        ? rawNotif.dailyReminderEnabled
        : DEFAULT_NOTIFICATION_SETTINGS.dailyReminderEnabled,
    dailyReminderTime: validTime(rawNotif.dailyReminderTime, DEFAULT_NOTIFICATION_SETTINGS.dailyReminderTime),
    eveningGoalNudgeEnabled:
      typeof rawNotif.eveningGoalNudgeEnabled === 'boolean'
        ? rawNotif.eveningGoalNudgeEnabled
        : DEFAULT_NOTIFICATION_SETTINGS.eveningGoalNudgeEnabled,
    eveningGoalNudgeTime: validTime(
      rawNotif.eveningGoalNudgeTime,
      DEFAULT_NOTIFICATION_SETTINGS.eveningGoalNudgeTime
    ),
    useBrowserNotifications:
      typeof rawNotif.useBrowserNotifications === 'boolean'
        ? rawNotif.useBrowserNotifications
        : DEFAULT_NOTIFICATION_SETTINGS.useBrowserNotifications,
    useInAppNotifications:
      typeof rawNotif.useInAppNotifications === 'boolean'
        ? rawNotif.useInAppNotifications
        : DEFAULT_NOTIFICATION_SETTINGS.useInAppNotifications,
  };

  const rawProfileObj = isObjectRecord(rawSettings.profile)
    ? (rawSettings.profile as Record<string, unknown>)
    : {};
  const sanitizedGenres = Array.isArray(rawProfileObj.favoriteGenres)
    ? rawProfileObj.favoriteGenres
        .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
        .map((g) => sanitizeText(g, 48))
        .filter(Boolean)
        .slice(0, MAX_READING_INTERESTS)
    : DEFAULT_SETTINGS.profile.favoriteGenres;

  const sanitizedProfile: UserProfile = {
    ...DEFAULT_SETTINGS.profile,
    ...(isObjectRecord(rawSettings.profile) ? rawSettings.profile : {}),
    favoriteGenres: sanitizedGenres,
    profileSetupCompleted: true,
    tutorialCompleted: true,
    ...(backupProfileId ? { profileId: backupProfileId } : { profileId: undefined }),
  };

  const settingsUpdatedAt =
    parseValidTimestamp(rawSettings.updatedAt) > 0 ? String(rawSettings.updatedAt) : undefined;

  const sanitizedSettings: UserSettings = {
    ...DEFAULT_SETTINGS,
    ...rawSettings,
    profile: sanitizedProfile,
    notifications: normalizedNotifications,
    ...(rawSettings.homeBanner?.customUrl
      ? {
          homeBanner: {
            ...rawSettings.homeBanner,
            customUrl: sanitizeCoverUrl(rawSettings.homeBanner.customUrl) || undefined,
          },
        }
      : {}),
  };
  if (settingsUpdatedAt) {
    sanitizedSettings.updatedAt = settingsUpdatedAt;
  } else {
    delete sanitizedSettings.updatedAt;
  }

  const normalizedData: ReverieBackupDataV2 = {
    books,
    libraries,
    bookmarks,
    notes,
    progress,
    sessions,
    settings: sanitizedSettings,
    preferences: {
      darkMode,
      dailyAppUsage,
      searchHistory,
      ...(streakFreeze ? { streakFreeze } : {}),
    },
  };

  // Check how many restored books lack cached binaries inside IndexedDB `files` store
  let storedFileIds = new Set<string>();
  try {
    storedFileIds = new Set(await storageManager.getStoredBookFileIds());
  } catch {
    storedFileIds = new Set<string>();
  }
  const missingBinariesCount = books.filter((b) => !storedFileIds.has(b.id)).length;
  const customCoversCount = books.filter(
    (b) => typeof b.coverUrl === 'string' && b.coverUrl.startsWith('data:image/') && !b.coverUrl.startsWith('data:image/svg+xml')
  ).length;

  const backupVersion =
    typeof parsed.backupVersion === 'number' && Number.isFinite(parsed.backupVersion)
      ? parsed.backupVersion
      : schemaVersion;
  const appVersion =
    typeof parsed.appVersion === 'string' && parsed.appVersion.trim()
      ? parsed.appVersion.trim()
      : null;

  const exportedAt =
    typeof parsed.exportedAt === 'string' && parsed.exportedAt.trim()
      ? parsed.exportedAt
      : null;
  const backupExportedTs = parseValidTimestamp(exportedAt);

  let localLatestMs = 0;
  try {
    const [latestLocal, localPresence] = await Promise.all([
      storageManager.getLatestLocalModificationTimestamp(),
      storageManager.inspectLocalDataPresence(),
    ]);
    localLatestMs = latestLocal.latestMs;
    if (!localPresence.isFreshDefaultsOnly) {
      const lastLocalBackupTs = parseValidTimestamp(storageManager.getRecoveryState().lastBackupAt);
      if (lastLocalBackupTs > localLatestMs) {
        localLatestMs = lastLocalBackupTs;
      }
    }
  } catch {
    localLatestMs = 0;
  }

  const isOlderThanLocalData = backupExportedTs > 0 && localLatestMs > backupExportedTs;
  const localLatestActivityAt = localLatestMs > 0 ? new Date(localLatestMs).toISOString() : null;

  if (isOlderThanLocalData && exportedAt) {
    warnings.push(
      `Older Backup Detected: This backup was exported on ${new Date(exportedAt).toLocaleString()}, which is older than your current local library activity. Merge keeps newer local data safe; Replace will overwrite it.`
    );
  }

  const preview: RestorePreviewSummary = {
    schemaVersion,
    backupVersion,
    appVersion,
    profileId: backupProfileId,
    matchesCurrentProfile,
    exportedAt,
    checksumValid,
    checksumVerified,
    booksCount: books.length,
    customCoversCount,
    librariesCount: libraries.length,
    bookmarksCount: bookmarks.length,
    notesCount: notes.length,
    progressCount: progress.length,
    sessionsCount: sessions.length,
    streakDaysCount: Object.keys(dailyAppUsage).length,
    streakFreezeTokensCount: streakFreeze?.tokens ?? 0,
    frozenDatesCount: streakFreeze?.frozenDates.length ?? 0,
    hasSettings: isObjectRecord(rawData.settings),
    hasCustomBanner: Boolean(
      rawSettings.homeBanner?.mode === 'custom' && rawSettings.homeBanner?.customUrl
    ),
    darkMode: typeof rawPrefs.darkMode === 'boolean' ? rawPrefs.darkMode : null,
    missingBinariesCount,
    isOlderThanLocalData,
    localLatestActivityAt,
  };

  return {
    valid: true,
    errors,
    warnings,
    preview,
    normalizedData,
  };
}

/**
 * Executes a validated restore atomically after creating an in-memory safety snapshot.
 * Preserves existing PDF/EPUB binary files in the `files` store and associates
 * the restored installation with the appropriate UUID recovery profile ID.
 */
export async function executeValidatedRestore(
  normalizedData: ReverieBackupDataV2,
  mode: RestoreMode,
  options?: ExecuteRestoreOptions
): Promise<ExecuteRestoreResult> {
  if (mode === 'replace' && options?.confirmedReplace !== true) {
    return {
      ok: false,
      mode,
      restoredBooks: 0,
      missingBinariesCount: 0,
      restoredProfileId: null,
      safetySnapshotCreated: false,
      error: 'Replace mode requires explicit confirmation before overwriting existing local data.',
    };
  }

  let safetySnapshot: ReverieBackupV2 | null = null;
  try {
    safetySnapshot = await createReverieBackupV2();
  } catch {
    safetySnapshot = null;
  }

  const currentProfileId = await storageManager.getLocalProfileId();
  const incomingProfileId = isValidProfileUuid(normalizedData.settings.profile?.profileId)
    ? normalizedData.settings.profile.profileId.trim()
    : null;

  let isFreshInstall = false;
  try {
    const localPresence = await storageManager.inspectLocalDataPresence();
    isFreshInstall = localPresence.isFreshDefaultsOnly;
  } catch {
    isFreshInstall = false;
  }

  // Adopt incoming backup profileId when replacing or restoring onto a fresh reinstall
  const targetProfileId =
    incomingProfileId && (mode === 'replace' || isFreshInstall)
      ? incomingProfileId
      : currentProfileId;

  const restoreSettings: UserSettings = {
    ...normalizedData.settings,
    profile: {
      ...normalizedData.settings.profile,
      profileId: targetProfileId,
    },
  };

  try {
    const dbResult = await restoreDatabaseRecords(
      {
        books: normalizedData.books,
        libraries: normalizedData.libraries,
        bookmarks: normalizedData.bookmarks,
        notes: normalizedData.notes,
        progress: normalizedData.progress,
        sessions: normalizedData.sessions,
        settings: restoreSettings,
      },
      mode
    );

    if (mode === 'replace' || isFreshInstall) {
      storageManager.adoptProfileId(targetProfileId);
    }

    // Restore dark mode preference only on replace OR when incoming settings won the newest-wins merge
    if (typeof normalizedData.preferences.darkMode === 'boolean') {
      if (mode === 'replace' || dbResult.settingsApplied) {
        storageManager.setDarkMode(normalizedData.preferences.darkMode);
      }
    }

    // Restore or merge 2-min daily streak activity map across localStorage + IndexedDB mirror
    const incomingUsage = sanitizeDailyAppUsage(normalizedData.preferences.dailyAppUsage || {});
    if (mode === 'replace') {
      await storageManager.saveDailyAppUsageAsync(incomingUsage, { source: 'restore' });
    } else {
      const currentUsage = await storageManager.getResolvedDailyAppUsage();
      const mergedUsage = mergeDailyAppUsageMaps(currentUsage, incomingUsage);
      if (Object.keys(mergedUsage).length > 0) {
        await storageManager.saveDailyAppUsageAsync(mergedUsage, { source: 'restore' });
      }
    }

    // Restore or merge Streak Freeze cards, frozen dates & spin history across localStorage + IndexedDB mirror
    if (normalizedData.preferences.streakFreeze) {
      const incomingFreeze = sanitizeStreakFreezeState(normalizedData.preferences.streakFreeze);
      if (mode === 'replace') {
        await storageManager.saveStreakFreezeStateAsync(incomingFreeze);
      } else {
        const currentFreeze = await storageManager.getResolvedStreakFreezeState();
        const nextFreeze = mergeStreakFreezeStates(currentFreeze, incomingFreeze);
        await storageManager.saveStreakFreezeStateAsync(nextFreeze);
      }
    } else if (mode === 'replace') {
      storageManager.clearStreakFreezeState();
    } else {
      // Preserve any existing Streak Freeze mirror in IndexedDB if merge backup predates streakFreeze field
      const currentFreeze = await storageManager.getResolvedStreakFreezeState();
      if (
        currentFreeze.tokens > 0 ||
        currentFreeze.frozenDates.length > 0 ||
        currentFreeze.claimedSpinDates.length > 0 ||
        currentFreeze.spinHistory.length > 0
      ) {
        await storageManager.saveStreakFreezeStateAsync(currentFreeze);
      }
    }

    // Restore or merge search history cleanly without overwriting existing local terms
    if (mode === 'replace') {
      if (normalizedData.preferences.searchHistory.length > 0) {
        safeStorageSet(
          'local',
          'reverie_search_history',
          JSON.stringify(normalizedData.preferences.searchHistory.slice(0, 5))
        );
      } else {
        storageManager.clearSearchHistory();
      }
    } else if (normalizedData.preferences.searchHistory.length > 0) {
      const currentHistory = storageManager.getSearchHistory();
      const seen = new Set(currentHistory.map((t) => t.toLowerCase()));
      const mergedHistory = [...currentHistory];
      for (const term of normalizedData.preferences.searchHistory) {
        const lower = term.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          mergedHistory.push(term);
        }
      }
      const trimmed = mergedHistory.slice(0, 5);
      if (JSON.stringify(trimmed) !== JSON.stringify(currentHistory)) {
        safeStorageSet('local', 'reverie_search_history', JSON.stringify(trimmed));
      }
    }

    const storedFileIds = new Set(await storageManager.getStoredBookFileIds());
    const missingBinariesCount = normalizedData.books.filter((b) => !storedFileIds.has(b.id)).length;

    return {
      ok: true,
      mode,
      restoredBooks: normalizedData.books.length,
      missingBinariesCount,
      restoredProfileId: mode === 'replace' || isFreshInstall ? targetProfileId : currentProfileId,
      safetySnapshotCreated: Boolean(safetySnapshot),
      settingsApplied: dbResult.settingsApplied,
    };
  } catch (err) {
    recordDiagnosticError({
      code: 'REV-RCV-003',
      module: 'Recovery & Restoration',
      operation: `Restore library backup (${mode} mode)`,
      error: err,
    });
    // Attempt automatic rollback from safetySnapshot if database write failed partway
    if (safetySnapshot) {
      try {
        await restoreDatabaseRecords(
          {
            books: safetySnapshot.data.books,
            libraries: safetySnapshot.data.libraries,
            bookmarks: safetySnapshot.data.bookmarks,
            notes: safetySnapshot.data.notes,
            progress: safetySnapshot.data.progress,
            sessions: safetySnapshot.data.sessions,
            settings: safetySnapshot.data.settings,
          },
          'replace'
        );
        storageManager.adoptProfileId(currentProfileId);
        await storageManager.saveDailyAppUsageAsync(
          safetySnapshot.data.preferences.dailyAppUsage || {},
          { source: 'restore' }
        );
        if (safetySnapshot.data.preferences.streakFreeze) {
          await storageManager.saveStreakFreezeStateAsync(
            safetySnapshot.data.preferences.streakFreeze
          );
        }
      } catch {
        // Keep original error message
      }
    }
    return {
      ok: false,
      mode,
      restoredBooks: 0,
      missingBinariesCount: 0,
      restoredProfileId: null,
      safetySnapshotCreated: Boolean(safetySnapshot),
      error: err instanceof Error ? err.message : 'Restore failed safely without applying changes.',
    };
  }
}

export interface AndroidFolderRestoreLookup {
  ok: boolean;
  found: boolean;
  treeUri?: string;
  fileName?: string;
  rawJson?: string;
  validation?: BackupValidationResult;
  inspection?: RecoveryFolderInspection;
  error?: string;
}

/**
 * Inspects a specific Android SAF tree URI (`Reverie/Manifest` and `Reverie/Backups`)
 * in read-only mode without modifying local data or overwriting recovery files.
 */
export async function inspectAndroidFolderBackupByUri(
  treeUri: string
): Promise<AndroidFolderRestoreLookup> {
  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      found: false,
      error: 'Android folder scan is only available in the installed Android app.',
    };
  }

  const inspection = await inspectRecoveryFolder(treeUri);
  if (!inspection.accessible) {
    return {
      ok: false,
      found: false,
      treeUri,
      inspection,
      error: inspection.error || 'Selected folder could not be read.',
    };
  }

  const baseSegments = await resolveRecoveryBaseSegments(treeUri);
  const backupsSegments = getRecoverySegments(baseSegments, 'backups');

  const orderedCandidates: string[] = [];
  const pushUnique = (name?: string | null) => {
    if (!name || typeof name !== 'string') return;
    if (!orderedCandidates.includes(name)) orderedCandidates.push(name);
  };

  pushUnique(LATEST_BACKUP_FILE_NAME);
  pushUnique(inspection.manifest?.latestBackupFile);
  for (const tmp of inspection.tempBackupFiles || []) {
    pushUnique(tmp.name);
  }
  pushUnique('reverie-backup.prev.json');
  for (const f of inspection.backupFiles) {
    pushUnique(f.name);
  }

  let firstInvalidMatch: {
    fileName: string;
    rawJson: string;
    validation: BackupValidationResult;
  } | null = null;
  let bestValidMatch: {
    fileName: string;
    rawJson: string;
    validation: BackupValidationResult;
    exportedAtMs: number;
    priority: number;
  } | null = null;

  for (const candidateName of orderedCandidates) {
    const readRes = await readAndroidJsonFile(backupsSegments, candidateName, treeUri);
    if (!readRes.ok || !readRes.found || !readRes.content) {
      continue;
    }

    const validation = await validateAndPreviewBackupJson(readRes.content);
    if (!validation.valid) {
      if (!firstInvalidMatch) {
        firstInvalidMatch = { fileName: candidateName, rawJson: readRes.content, validation };
      }
      continue;
    }

    const exportedTs = validation.preview?.exportedAt
      ? Date.parse(validation.preview.exportedAt)
      : 0;
    const exportedAtMs = Number.isFinite(exportedTs) ? exportedTs : 0;
    const priority =
      candidateName.toLowerCase() === LATEST_BACKUP_FILE_NAME
        ? 4
        : candidateName.toLowerCase().startsWith('reverie-backup.tmp')
        ? 3
        : candidateName.toLowerCase() === 'reverie-backup.prev.json'
        ? 2
        : 1;

    if (
      !bestValidMatch ||
      exportedAtMs > bestValidMatch.exportedAtMs ||
      (exportedAtMs === bestValidMatch.exportedAtMs && priority > bestValidMatch.priority)
    ) {
      bestValidMatch = {
        fileName: candidateName,
        rawJson: readRes.content,
        validation,
        exportedAtMs,
        priority,
      };
    }
  }

  if (bestValidMatch) {
    return {
      ok: true,
      found: true,
      treeUri,
      fileName: bestValidMatch.fileName,
      rawJson: bestValidMatch.rawJson,
      validation: bestValidMatch.validation,
      inspection,
    };
  }

  if (firstInvalidMatch) {
    return {
      ok: true,
      found: true,
      treeUri,
      fileName: firstInvalidMatch.fileName,
      rawJson: firstInvalidMatch.rawJson,
      validation: firstInvalidMatch.validation,
      inspection,
    };
  }

  return {
    ok: true,
    found: false,
    treeUri,
    inspection,
    error: 'No REVERIE backup JSON file was found inside this folder.',
  };
}

/**
 * Inspects an Android SAF folder (`Reverie/Backups/reverie-backup.json` or newest backup)
 * and returns a validated preview without modifying local data.
 */
export async function loadAndroidRecoveryBackupForPreview(
  pickNewFolder = false
): Promise<AndroidFolderRestoreLookup> {
  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      found: false,
      error: 'Android folder scan is only available in the installed Android app.',
    };
  }

  let treeUri = storageManager.getRecoveryState().recoveryFolderUri;
  if (pickNewFolder || !treeUri) {
    const picked = await pickAndroidRecoveryFolder({ deferConfigure: true });
    if (picked.cancelled) {
      return { ok: false, found: false, error: 'Folder selection cancelled.' };
    }
    if (!picked.granted || !picked.treeUri) {
      return {
        ok: false,
        found: false,
        error: picked.error || 'Could not access the selected folder.',
      };
    }
    treeUri = picked.treeUri;
  }

  return inspectAndroidFolderBackupByUri(treeUri);
}

export interface StartupRecoveryEvaluation {
  currentProfileId: string;
  appVersion: string;
  backupVersion: number;
  hasExistingLocalData: boolean;
  isFreshDefaultsOnly: boolean;
  recoveryFolderAccessible: boolean;
  manifestStatus: ManifestHealthStatus;
  manifestIssues: string[];
  detectedProfileId: string | null;
  profileMatchesCurrent: boolean | null;
  offerRestore: boolean;
  folderInspection: RecoveryFolderInspection | null;
  backupLookup: AndroidFolderRestoreLookup | null;
}

/**
 * Runs safely at application startup to check existing local data and accessible
 * recovery profiles without ever overwriting existing local or backup data.
 */
export async function evaluateStartupRecovery(): Promise<StartupRecoveryEvaluation> {
  const [currentProfileId, localPresence] = await Promise.all([
    storageManager.getLocalProfileId(),
    storageManager.inspectLocalDataPresence(),
  ]);
  const recoveryState = storageManager.getRecoveryState();

  const baseResult: StartupRecoveryEvaluation = {
    currentProfileId,
    appVersion: APP_VERSION,
    backupVersion: RECOVERY_BACKUP_VERSION,
    hasExistingLocalData: localPresence.hasExistingLocalData,
    isFreshDefaultsOnly: localPresence.isFreshDefaultsOnly,
    recoveryFolderAccessible: false,
    manifestStatus: 'missing',
    manifestIssues: [],
    detectedProfileId: null,
    profileMatchesCurrent: null,
    offerRestore: false,
    folderInspection: null,
    backupLookup: null,
  };

  if (!isNativeAndroidRuntime() || !recoveryState.recoveryFolderUri) {
    return baseResult;
  }

  try {
    const inspection = await inspectRecoveryFolder(recoveryState.recoveryFolderUri);
    if (!inspection.accessible) {
      return {
        ...baseResult,
        recoveryFolderAccessible: false,
        manifestStatus: inspection.manifestStatus,
        manifestIssues: inspection.manifestIssues,
        folderInspection: inspection,
      };
    }

    let backupLookup: AndroidFolderRestoreLookup | null = null;
    if (inspection.hasRecoverableData) {
      backupLookup = await inspectAndroidFolderBackupByUri(recoveryState.recoveryFolderUri);
    }

    const detectedProfileId =
      (inspection.manifest?.profileId && isValidProfileUuid(inspection.manifest.profileId)
        ? inspection.manifest.profileId
        : null) ||
      backupLookup?.validation?.preview?.profileId ||
      null;

    const profileMatchesCurrent =
      detectedProfileId !== null ? detectedProfileId === currentProfileId : null;

    const hasValidRestorableBackup = Boolean(
      backupLookup?.found && backupLookup.validation?.valid
    );

    const offerRestore =
      hasValidRestorableBackup &&
      (localPresence.isFreshDefaultsOnly || profileMatchesCurrent === false);

    return {
      ...baseResult,
      recoveryFolderAccessible: true,
      manifestStatus: inspection.manifestStatus,
      manifestIssues: inspection.manifestIssues,
      detectedProfileId,
      profileMatchesCurrent,
      offerRestore,
      folderInspection: inspection,
      backupLookup,
    };
  } catch (err) {
    recordDiagnosticError({
      code: 'REV-RCV-004',
      module: 'Recovery & Restoration',
      operation: 'Inspect Android recovery folder at startup',
      error: err,
    });
    return {
      ...baseResult,
      recoveryFolderAccessible: false,
      manifestStatus: 'inaccessible',
      manifestIssues: ['Recovery folder could not be inspected cleanly at startup.'],
    };
  }
}
