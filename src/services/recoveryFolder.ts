import { DB_NAME, DB_VERSION } from '../db/storage';
import { isNativeAndroidRuntime, RecoveryFileEntry } from '../native/reverieRecovery';
import {
  deleteAndroidFile,
  ensureAndroidDirectoryPath,
  listAndroidDirectoryFiles,
  readAndroidJsonFile,
  renameAndroidFile,
  verifyAndroidRecoveryPermission,
  writeAndroidJsonFile,
} from './androidRecoveryBridge';
import {
  APP_VERSION,
  isValidProfileUuid,
  RECOVERY_BACKUP_VERSION,
} from './localProfile';
import { LibrarySnapshotCounts, RecoveryPlatform, storageManager } from './storageManager';
import { recordDiagnosticError } from './diagnosticsService';

export const RECOVERY_ROOT_FOLDER = 'Reverie';
export const RECOVERY_SUBFOLDERS = {
  manifest: 'Manifest',
  backups: 'Backups',
  exports: 'Exports',
} as const;

export const MANIFEST_FILE_NAME = 'reverie-manifest.json';
export const LATEST_BACKUP_FILE_NAME = 'reverie-backup.json';
export const PREVIOUS_BACKUP_FILE_NAME = 'reverie-backup.prev.json';
export const TEMP_BACKUP_FILE_NAME = 'reverie-backup.tmp.json';
export const MAX_DATED_BACKUP_GENERATIONS = 5;
export const RECOVERY_SCHEMA_VERSION = RECOVERY_BACKUP_VERSION; // 2

export type ManifestHealthStatus = 'valid' | 'legacy' | 'missing' | 'invalid' | 'inaccessible';

export interface ReverieRecoveryManifest {
  app: 'REVERIE';
  appVersion: string;
  schemaVersion: number;
  backupVersion: number;
  profileId: string;
  timestamp: string;
  dbName: string;
  dbVersion: number;
  platform: RecoveryPlatform;
  createdAt: string;
  updatedAt: string;
  includesBookBinaries: false;
  latestBackupFile: string;
  backupFiles: string[];
  counts: LibrarySnapshotCounts;
}

export interface ManifestParseResult {
  status: 'valid' | 'legacy' | 'invalid';
  manifest: ReverieRecoveryManifest | null;
  issues: string[];
}

export interface RecoveryFolderInitResult {
  ok: boolean;
  baseSegments: string[];
  createdSubfolders: string[];
  manifest?: ReverieRecoveryManifest;
  error?: string;
}

export interface RecoveryFolderInspection {
  accessible: boolean;
  isAndroidNative: boolean;
  baseSegments: string[];
  folderLabel: string | null;
  manifest: ReverieRecoveryManifest | null;
  manifestStatus: ManifestHealthStatus;
  manifestIssues: string[];
  backupFiles: RecoveryFileEntry[];
  tempBackupFiles: RecoveryFileEntry[];
  exportFiles: RecoveryFileEntry[];
  hasRecoverableData: boolean;
  error?: string;
}

/**
 * Joins a base folder prefix (`['Reverie']` or `[]`) with a target recovery subfolder.
 */
export function getRecoverySegments(
  baseSegments: string[],
  subfolder: keyof typeof RECOVERY_SUBFOLDERS
): string[] {
  return [...baseSegments, RECOVERY_SUBFOLDERS[subfolder]];
}

/**
 * Resolves whether the user granted access to a parent folder (needing `Reverie/...`)
 * or selected an existing `Reverie/` folder directly (e.g., during reinstall recovery).
 */
export async function resolveRecoveryBaseSegments(treeUri?: string | null): Promise<string[]> {
  if (!isNativeAndroidRuntime()) {
    return [RECOVERY_ROOT_FOLDER];
  }

  // Check if Manifest/ or Backups/ already sit directly at the selected tree root
  const directRoot = await listAndroidDirectoryFiles([], treeUri);
  if (directRoot.ok) {
    const dirNames = new Set(
      directRoot.files.filter((f) => f.isDirectory).map((f) => f.name.toLowerCase())
    );
    if (dirNames.has('manifest') || dirNames.has('backups')) {
      return [];
    }
    if (dirNames.has('reverie')) {
      return [RECOVERY_ROOT_FOLDER];
    }
  }

  const label = storageManager.getRecoveryState().recoveryFolderLabel?.trim().toLowerCase();
  if (label === 'reverie') {
    return [];
  }

  return [RECOVERY_ROOT_FOLDER];
}

export function buildDatedBackupFileName(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `reverie-backup-${y}-${m}-${d}.json`;
}

export function buildStagedTempBackupFileName(nowMs = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `reverie-backup.tmp-${nowMs}-${rand}.json`;
}

export function buildStagedTempManifestFileName(nowMs = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `reverie-manifest.tmp-${nowMs}-${rand}.json`;
}

export function isReveriePrimaryBackupFile(name: string): boolean {
  return name.trim().toLowerCase() === LATEST_BACKUP_FILE_NAME;
}

export function isReveriePreviousBackupFile(name: string): boolean {
  return name.trim().toLowerCase() === PREVIOUS_BACKUP_FILE_NAME;
}

export function isReverieTempBackupFile(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return (
    lower === TEMP_BACKUP_FILE_NAME ||
    (lower.startsWith('reverie-backup.tmp-') && lower.endsWith('.json'))
  );
}

export function isReverieDatedBackupFile(name: string): boolean {
  return /^reverie-backup-\d{4}-\d{2}-\d{2}\.json$/i.test(name.trim());
}

export function isManagedReverieBackupFile(name: string): boolean {
  return (
    isReveriePrimaryBackupFile(name) ||
    isReveriePreviousBackupFile(name) ||
    isReverieTempBackupFile(name) ||
    isReverieDatedBackupFile(name)
  );
}

export function buildExportFileName(prefix = 'reverie-library-export', date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${prefix}-${y}-${m}-${d}.json`;
}

export async function buildReverieManifest(
  existingCreatedAt?: string,
  backupFiles: string[] = [LATEST_BACKUP_FILE_NAME],
  profileIdOverride?: string | null
): Promise<ReverieRecoveryManifest> {
  const counts = await storageManager.getSnapshotCounts();
  const now = new Date().toISOString();
  const state = storageManager.getRecoveryState();
  const resolvedProfileId = isValidProfileUuid(profileIdOverride)
    ? profileIdOverride.trim()
    : await storageManager.getLocalProfileId();

  return {
    app: 'REVERIE',
    appVersion: APP_VERSION,
    schemaVersion: RECOVERY_SCHEMA_VERSION,
    backupVersion: RECOVERY_BACKUP_VERSION,
    profileId: resolvedProfileId,
    timestamp: now,
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    platform: state.platform,
    createdAt: existingCreatedAt || now,
    updatedAt: now,
    includesBookBinaries: false,
    latestBackupFile: LATEST_BACKUP_FILE_NAME,
    backupFiles: Array.from(new Set(backupFiles.filter(Boolean))),
    counts,
  };
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && Number.isFinite(Date.parse(value));
}

export function inspectManifestJson(rawJson: string): ManifestParseResult {
  if (!rawJson || typeof rawJson !== 'string' || !rawJson.trim()) {
    return {
      status: 'invalid',
      manifest: null,
      issues: ['Recovery manifest file is empty.'],
    };
  }

  let parsed: Partial<ReverieRecoveryManifest>;
  try {
    parsed = JSON.parse(rawJson) as Partial<ReverieRecoveryManifest>;
  } catch {
    return {
      status: 'invalid',
      manifest: null,
      issues: ['Recovery manifest contains invalid JSON syntax.'],
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.app !== 'REVERIE') {
    return {
      status: 'invalid',
      manifest: null,
      issues: ['Recovery manifest header does not match REVERIE.'],
    };
  }

  const schemaVersion =
    typeof parsed.schemaVersion === 'number' && Number.isFinite(parsed.schemaVersion)
      ? parsed.schemaVersion
      : typeof parsed.backupVersion === 'number' && Number.isFinite(parsed.backupVersion)
      ? parsed.backupVersion
      : null;

  if (schemaVersion === null || schemaVersion < 1) {
    return {
      status: 'invalid',
      manifest: null,
      issues: ['Recovery manifest is missing a valid backup/schema version.'],
    };
  }

  const rawTimestamp = parsed.timestamp ?? parsed.updatedAt;
  if (!isValidIsoTimestamp(rawTimestamp)) {
    return {
      status: 'invalid',
      manifest: null,
      issues: ['Recovery manifest has a missing or invalid timestamp.'],
    };
  }

  const issues: string[] = [];
  let profileId = '';
  let hasInvalidProfileField = false;

  if (typeof parsed.profileId === 'string' && parsed.profileId.trim().length > 0) {
    if (isValidProfileUuid(parsed.profileId)) {
      profileId = parsed.profileId.trim();
    } else {
      hasInvalidProfileField = true;
      issues.push('Recovery manifest contains an invalid non-UUID profile ID.');
    }
  } else {
    issues.push('Legacy manifest does not include a UUID profile ID.');
  }

  if (typeof parsed.appVersion !== 'string' || !parsed.appVersion.trim()) {
    issues.push('Manifest does not specify an application version.');
  }

  const backupVersion =
    typeof parsed.backupVersion === 'number' && Number.isFinite(parsed.backupVersion)
      ? parsed.backupVersion
      : schemaVersion;

  const manifest: ReverieRecoveryManifest = {
    app: 'REVERIE',
    appVersion:
      typeof parsed.appVersion === 'string' && parsed.appVersion.trim()
        ? parsed.appVersion.trim()
        : '1.0.0',
    schemaVersion,
    backupVersion,
    profileId,
    timestamp: rawTimestamp,
    dbName: typeof parsed.dbName === 'string' ? parsed.dbName : DB_NAME,
    dbVersion: typeof parsed.dbVersion === 'number' ? parsed.dbVersion : DB_VERSION,
    platform: parsed.platform || 'android-capacitor',
    createdAt: isValidIsoTimestamp(parsed.createdAt) ? parsed.createdAt : rawTimestamp,
    updatedAt: isValidIsoTimestamp(parsed.updatedAt) ? parsed.updatedAt : rawTimestamp,
    includesBookBinaries: false,
    latestBackupFile:
      typeof parsed.latestBackupFile === 'string' ? parsed.latestBackupFile : LATEST_BACKUP_FILE_NAME,
    backupFiles: Array.isArray(parsed.backupFiles)
      ? parsed.backupFiles.filter((f): f is string => typeof f === 'string')
      : [LATEST_BACKUP_FILE_NAME],
    counts: parsed.counts || {
      books: 0,
      storedBinaries: 0,
      libraries: 0,
      bookmarks: 0,
      notes: 0,
      progressEntries: 0,
      sessions: 0,
      streakTrackedDays: 0,
    },
  };

  if (hasInvalidProfileField) {
    return {
      status: 'invalid',
      manifest: null,
      issues,
    };
  }

  return {
    status: profileId && typeof parsed.appVersion === 'string' ? 'valid' : 'legacy',
    manifest,
    issues,
  };
}

export function parseRecoveryManifest(rawJson: string): ReverieRecoveryManifest | null {
  return inspectManifestJson(rawJson).manifest;
}

/**
 * Ensures the `Reverie/{Manifest, Backups, Exports}` directory tree exists without
 * modifying or overwriting existing manifest/backup files.
 */
export async function ensureRecoverySubfolders(
  treeUri?: string | null
): Promise<{ ok: boolean; baseSegments: string[]; createdSubfolders: string[]; error?: string }> {
  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      baseSegments: [RECOVERY_ROOT_FOLDER],
      createdSubfolders: [],
      error: 'SAF directory provisioning only runs inside the REVERIE Android app.',
    };
  }

  const perm = await verifyAndroidRecoveryPermission(treeUri);
  if (!perm.granted || !perm.writable) {
    return {
      ok: false,
      baseSegments: [RECOVERY_ROOT_FOLDER],
      createdSubfolders: [],
      error: perm.error || 'Recovery folder write permission is unavailable.',
    };
  }

  const baseSegments = await resolveRecoveryBaseSegments(treeUri);
  const createdSubfolders: string[] = [];

  for (const key of ['manifest', 'backups', 'exports'] as const) {
    const segments = getRecoverySegments(baseSegments, key);
    const res = await ensureAndroidDirectoryPath(segments, treeUri);
    if (!res.ok) {
      return {
        ok: false,
        baseSegments,
        createdSubfolders,
        error: res.error || `Could not create ${segments.join('/')} folder.`,
      };
    }
    createdSubfolders.push(segments.join('/'));
  }

  return {
    ok: true,
    baseSegments,
    createdSubfolders,
  };
}

/**
 * Writes `reverie-manifest.json` using a staged temp manifest + read-back verification
 * so an interrupted manifest write does not leave a truncated manifest.
 */
export async function writeReverieManifestSafely(
  manifest: ReverieRecoveryManifest,
  baseSegments: string[],
  treeUri?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const manifestSegments = getRecoverySegments(baseSegments, 'manifest');
  const json = JSON.stringify(manifest, null, 2);
  const expectedBytes = new TextEncoder().encode(json).byteLength;
  const tempName = buildStagedTempManifestFileName();

  const tempWrite = await writeAndroidJsonFile(manifestSegments, tempName, json, treeUri);
  if (
    !tempWrite.ok ||
    (typeof tempWrite.bytesWritten === 'number' && tempWrite.bytesWritten < expectedBytes)
  ) {
    await deleteAndroidFile(manifestSegments, tempName, treeUri).catch(() => {});
    return {
      ok: false,
      error: tempWrite.error || 'Failed writing staged manifest file.',
    };
  }

  const tempRead = await readAndroidJsonFile(manifestSegments, tempName, treeUri);
  const parsedTemp =
    tempRead.ok && tempRead.found && tempRead.content ? inspectManifestJson(tempRead.content) : null;
  if (!parsedTemp || parsedTemp.status === 'invalid') {
    await deleteAndroidFile(manifestSegments, tempName, treeUri).catch(() => {});
    return {
      ok: false,
      error: 'Staged manifest verification failed.',
    };
  }

  let promoted = false;
  const existing = await readAndroidJsonFile(manifestSegments, MANIFEST_FILE_NAME, treeUri);
  if (!existing.found) {
    const renameRes = await renameAndroidFile(manifestSegments, tempName, MANIFEST_FILE_NAME, treeUri);
    promoted = renameRes.ok;
  }

  if (!promoted) {
    const directWrite = await writeAndroidJsonFile(manifestSegments, MANIFEST_FILE_NAME, json, treeUri);
    await deleteAndroidFile(manifestSegments, tempName, treeUri).catch(() => {});
    if (!directWrite.ok) {
      return {
        ok: false,
        error: directWrite.error || 'Failed updating reverie-manifest.json.',
      };
    }
  }

  return { ok: true };
}

/**
 * Ensures the `Reverie/{Manifest, Backups, Exports}` directory tree exists inside
 * the user-granted Android SAF folder and writes/refreshes `reverie-manifest.json`.
 * Never copies or moves heavy PDF/EPUB binaries.
 */
export async function initializeRecoveryFolderStructure(
  treeUri?: string | null
): Promise<RecoveryFolderInitResult> {
  const ensured = await ensureRecoverySubfolders(treeUri);
  if (!ensured.ok) {
    return {
      ok: false,
      baseSegments: ensured.baseSegments,
      createdSubfolders: ensured.createdSubfolders,
      error: ensured.error,
    };
  }

  const { baseSegments, createdSubfolders } = ensured;
  const existingManifestRead = await readAndroidJsonFile(
    getRecoverySegments(baseSegments, 'manifest'),
    MANIFEST_FILE_NAME,
    treeUri
  );
  const previousManifest =
    existingManifestRead.ok && existingManifestRead.found && existingManifestRead.content
      ? parseRecoveryManifest(existingManifestRead.content)
      : null;

  const backupsList = await listAndroidDirectoryFiles(
    getRecoverySegments(baseSegments, 'backups'),
    treeUri
  );
  const backupNames = backupsList.ok
    ? backupsList.files
        .filter(
          (f) =>
            !f.isDirectory &&
            f.name.toLowerCase().endsWith('.json') &&
            !isReverieTempBackupFile(f.name)
        )
        .map((f) => f.name)
    : [];

  const manifest = await buildReverieManifest(previousManifest?.createdAt, backupNames);
  const writeRes = await writeReverieManifestSafely(manifest, baseSegments, treeUri);

  if (!writeRes.ok) {
    return {
      ok: false,
      baseSegments,
      createdSubfolders,
      error: writeRes.error || 'Created folders but failed writing reverie-manifest.json.',
    };
  }

  storageManager.updateRecoveryState({
    recoveryConfigured: true,
    recoverySkipped: false,
    lastBackupError: null,
  });

  return {
    ok: true,
    baseSegments,
    createdSubfolders,
    manifest,
  };
}

/**
 * Inspects an Android recovery folder for existing REVERIE manifests and backup files.
 * Handles missing, invalid, or inaccessible manifests gracefully without throwing or overwriting.
 */
export async function inspectRecoveryFolder(
  treeUri?: string | null
): Promise<RecoveryFolderInspection> {
  const recoveryState = storageManager.getRecoveryState();
  if (!isNativeAndroidRuntime()) {
    return {
      accessible: false,
      isAndroidNative: false,
      baseSegments: [RECOVERY_ROOT_FOLDER],
      folderLabel: recoveryState.recoveryFolderLabel,
      manifest: null,
      manifestStatus: 'inaccessible',
      manifestIssues: ['Recovery folder inspection requires Android SAF runtime.'],
      backupFiles: [],
      tempBackupFiles: [],
      exportFiles: [],
      hasRecoverableData: false,
      error: 'Recovery folder inspection requires Android SAF runtime.',
    };
  }

  const perm = await verifyAndroidRecoveryPermission(treeUri);
  if (!perm.granted || !perm.readable) {
    return {
      accessible: false,
      isAndroidNative: true,
      baseSegments: [RECOVERY_ROOT_FOLDER],
      folderLabel: recoveryState.recoveryFolderLabel,
      manifest: null,
      manifestStatus: 'inaccessible',
      manifestIssues: [perm.error || 'Recovery folder permission is missing or revoked.'],
      backupFiles: [],
      tempBackupFiles: [],
      exportFiles: [],
      hasRecoverableData: false,
      error: perm.error || 'Recovery folder permission is missing or revoked.',
    };
  }

  const baseSegments = await resolveRecoveryBaseSegments(treeUri);
  const manifestRes = await readAndroidJsonFile(
    getRecoverySegments(baseSegments, 'manifest'),
    MANIFEST_FILE_NAME,
    treeUri
  );

  let manifest: ReverieRecoveryManifest | null = null;
  let manifestStatus: ManifestHealthStatus = 'missing';
  let manifestIssues: string[] = [];

  if (!manifestRes.ok) {
    manifestStatus = 'inaccessible';
    manifestIssues = [manifestRes.error || 'Unable to read recovery manifest file.'];
    recordDiagnosticError({
      code: 'REV-RCV-001',
      module: 'Recovery & Restoration',
      operation: 'Read recovery manifest file',
      technicalSummary: manifestIssues[0],
    });
  } else if (!manifestRes.found || !manifestRes.content) {
    manifestStatus = 'missing';
    manifestIssues = ['No reverie-manifest.json file was found in Manifest/.'];
  } else {
    const inspected = inspectManifestJson(manifestRes.content);
    manifest = inspected.manifest;
    manifestStatus = inspected.status;
    manifestIssues = inspected.issues;
    if (manifestStatus === 'invalid') {
      recordDiagnosticError({
        code: 'REV-RCV-001',
        module: 'Recovery & Restoration',
        operation: 'Validate recovery manifest JSON',
        technicalSummary: manifestIssues.join('; ') || 'Recovery manifest format invalid.',
        severity: 'warning',
      });
    }
  }

  const [backupsRes, exportsRes] = await Promise.all([
    listAndroidDirectoryFiles(getRecoverySegments(baseSegments, 'backups'), treeUri),
    listAndroidDirectoryFiles(getRecoverySegments(baseSegments, 'exports'), treeUri),
  ]);

  const backupFiles = backupsRes.ok
    ? backupsRes.files
        .filter(
          (f) =>
            !f.isDirectory &&
            f.name.toLowerCase().endsWith('.json') &&
            !isReverieTempBackupFile(f.name)
        )
        .sort((a, b) => b.lastModified - a.lastModified)
    : [];

  const tempBackupFiles = backupsRes.ok
    ? backupsRes.files
        .filter((f) => !f.isDirectory && isReverieTempBackupFile(f.name))
        .sort((a, b) => b.lastModified - a.lastModified)
    : [];

  const exportFiles = exportsRes.ok
    ? exportsRes.files
        .filter((f) => !f.isDirectory)
        .sort((a, b) => b.lastModified - a.lastModified)
    : [];

  return {
    accessible: true,
    isAndroidNative: true,
    baseSegments,
    folderLabel: perm.folderName || recoveryState.recoveryFolderLabel,
    manifest,
    manifestStatus,
    manifestIssues,
    backupFiles,
    tempBackupFiles,
    exportFiles,
    hasRecoverableData:
      Boolean(manifest) || backupFiles.length > 0 || tempBackupFiles.length > 0,
  };
}

/**
 * Returns clean human-readable folder layout metadata for Settings & Setup UI.
 */
export function describeRecoveryFolderStructure(rootLabel?: string | null): {
  rootPathDisplay: string;
  folders: Array<{ path: string; purpose: string }>;
  note: string;
} {
  const prefix = rootLabel?.trim().toLowerCase() === 'reverie'
    ? 'Reverie'
    : `${rootLabel || 'Selected Folder'}/Reverie`;

  return {
    rootPathDisplay: prefix,
    folders: [
      {
        path: `${prefix}/Manifest/${MANIFEST_FILE_NAME}`,
        purpose: 'Profile UUID, app/backup version, timestamp, and lightweight library index',
      },
      {
        path: `${prefix}/Backups/${LATEST_BACKUP_FILE_NAME}`,
        purpose: 'Full JSON snapshot of books metadata, covers, shelves, bookmarks, notes, progress & streaks',
      },
      {
        path: `${prefix}/Exports/`,
        purpose: 'Manual CSV/JSON reading history & book notes exports',
      },
    ],
    note: 'Original PDF and EPUB files stay in your chosen device folders and are never duplicated inside Backups.',
  };
}
