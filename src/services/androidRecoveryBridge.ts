import {
  ReverieRecovery,
  isNativeAndroidRuntime,
  PickFolderResult,
  FolderPermissionResult,
  RecoveryFileEntry,
  SafOperationErrorCode,
} from '../native/reverieRecovery';
import { storageManager, type SafPermissionState } from './storageManager';
import { recordDiagnosticError } from './diagnosticsService';

export interface AndroidBridgeCapability {
  isAndroidNative: boolean;
  safAvailable: boolean;
  reason?: string;
}

export interface AndroidSafHealthReport {
  state: SafPermissionState;
  granted: boolean;
  readable: boolean;
  writable: boolean;
  persisted: boolean;
  folderExists: boolean;
  folderLabel: string | null;
  treeUri: string | null;
  message: string;
}

export function classifySafErrorMessage(
  errorMsg?: string | null,
  explicitCode?: SafOperationErrorCode
): SafOperationErrorCode {
  if (explicitCode) return explicitCode;
  const msg = (errorMsg || '').toLowerCase();
  if (
    msg.includes('enospc') ||
    msg.includes('no space left') ||
    msg.includes('not enough space') ||
    msg.includes('insufficient storage') ||
    msg.includes('disk full') ||
    msg.includes('quota')
  ) {
    return 'insufficient-storage';
  }
  if (
    msg.includes('revoked') ||
    msg.includes('permission') ||
    msg.includes('eacces') ||
    msg.includes('securityexception')
  ) {
    return 'permission-revoked';
  }
  if (msg.includes('read-only') || msg.includes('erofs')) {
    return 'read-only';
  }
  if (msg.includes('missing') || msg.includes('unmounted') || msg.includes('enoent')) {
    return 'missing-folder';
  }
  if (msg.includes('unsupported') && msg.includes('rename')) {
    return 'unsupported-rename';
  }
  return 'io-error';
}

function validateSafeSegment(segment: string): string | null {
  const trimmed = segment.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return null;
  if (/[\\/\0]/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeSegments(segments: string[]): string[] | null {
  const clean: string[] = [];
  for (const seg of segments) {
    const valid = validateSafeSegment(seg);
    if (!valid) return null;
    clean.push(valid);
  }
  return clean;
}

function validateTreeUri(treeUri: string | null | undefined): string | null {
  if (!treeUri || typeof treeUri !== 'string') return null;
  const trimmed = treeUri.trim();
  if (!trimmed.startsWith('content://')) return null;
  return trimmed;
}

function classifySafPermissionState(status: FolderPermissionResult): SafPermissionState {
  if (status.granted && status.readable && status.writable) {
    return 'granted';
  }
  const errLower = (status.error || '').toLowerCase();
  if (!status.persisted || errLower.includes('revoked')) {
    return 'revoked';
  }
  if (status.folderExists === false || errLower.includes('missing') || errLower.includes('removed')) {
    return 'missing-folder';
  }
  if (status.readable && !status.writable) {
    return 'read-only';
  }
  if (errLower.includes('read-only') || errLower.includes('write')) {
    return 'read-only';
  }
  return 'revoked';
}

/**
 * Checks whether native Android SAF recovery is active on the current runtime.
 */
export async function checkAndroidBridgeCapability(): Promise<AndroidBridgeCapability> {
  const isAndroidNative = isNativeAndroidRuntime();
  if (!isAndroidNative) {
    return {
      isAndroidNative: false,
      safAvailable: false,
      reason: 'Running in web/PWA browser runtime; Android SAF is inactive.',
    };
  }

  try {
    const result = await ReverieRecovery.checkAvailability();
    return {
      isAndroidNative: true,
      safAvailable: Boolean(result.available),
      reason: result.reason,
    };
  } catch (err) {
    recordDiagnosticError({
      code: 'REV-SAF-005',
      module: 'Native Folder Permissions',
      operation: 'Check Android SAF availability',
      error: err,
    });
    return {
      isAndroidNative: true,
      safAvailable: false,
      reason: err instanceof Error ? err.message : 'Unable to query Android SAF plugin.',
    };
  }
}

/**
 * Launches Android's native ACTION_OPEN_DOCUMENT_TREE picker and persists read/write permissions.
 * Updates Central Storage Manager state when granted.
 */
export async function pickAndroidRecoveryFolder(
  options?: { deferConfigure?: boolean }
): Promise<PickFolderResult> {
  if (!isNativeAndroidRuntime()) {
    return {
      granted: false,
      unsupported: true,
      error: 'Native recovery folder selection is only available in the REVERIE Android app.',
    };
  }

  try {
    const result = await ReverieRecovery.pickRecoveryFolder();
    if (result.granted && result.treeUri && !options?.deferConfigure) {
      storageManager.updateRecoveryState({
        recoveryFolderUri: result.treeUri,
        recoveryFolderLabel: result.folderName || 'Selected Recovery Folder',
        recoveryConfigured: true,
        safPermissionState: 'granted',
        recoverySkipped: false,
        lastBackupError: null,
      });
    } else if (!result.granted && !result.cancelled) {
      recordDiagnosticError({
        code: 'REV-SAF-004',
        module: 'Native Folder Permissions',
        operation: 'Pick Android SAF recovery folder',
        technicalSummary: result.error || 'Android folder permission grant was not obtained.',
      });
    }
    return result;
  } catch (err) {
    recordDiagnosticError({
      code: 'REV-SAF-004',
      module: 'Native Folder Permissions',
      operation: 'Open Android SAF folder picker',
      error: err,
    });
    return {
      granted: false,
      error: err instanceof Error ? err.message : 'Failed to open Android folder picker.',
    };
  }
}

/**
 * Verifies persisted read+write permissions on an already-stored SAF tree URI.
 * Automatically pauses recoveryConfigured while preserving folder label/URI so users can reconnect cleanly.
 */
export async function verifyAndroidRecoveryPermission(
  treeUri?: string | null
): Promise<FolderPermissionResult> {
  const targetUri = validateTreeUri(treeUri ?? storageManager.getRecoveryState().recoveryFolderUri);
  if (!targetUri || !isNativeAndroidRuntime()) {
    if (isNativeAndroidRuntime() && !targetUri) {
      storageManager.updateRecoveryState({
        safPermissionState: 'unconfigured',
        recoveryConfigured: false,
      });
    }
    return {
      granted: false,
      readable: false,
      writable: false,
      persisted: false,
      folderExists: false,
      error: !isNativeAndroidRuntime()
        ? 'Not running on Android native runtime.'
        : 'No valid SAF folder URI stored.',
    };
  }

  try {
    const status = await ReverieRecovery.verifyFolderPermission({ treeUri: targetUri });
    const safState = classifySafPermissionState(status);
    if (safState !== 'granted') {
      const reason =
        status.error ||
        (safState === 'missing-folder'
          ? 'The connected recovery folder is missing or unavailable.'
          : safState === 'read-only'
          ? 'Recovery folder is read-only; write access is required.'
          : 'Folder permission was revoked by Android. Reconnect to resume backups.');

      storageManager.updateRecoveryState({
        recoveryConfigured: false,
        safPermissionState: safState,
        lastBackupError: reason,
      });
      recordDiagnosticError({
        code:
          safState === 'missing-folder'
            ? 'REV-SAF-002'
            : safState === 'read-only'
            ? 'REV-SAF-003'
            : 'REV-SAF-001',
        module: 'Native Folder Permissions',
        operation: 'Verify persisted Android SAF permission',
        technicalSummary: reason,
      });
      return {
        ...status,
        error: reason,
      };
    }

    storageManager.updateRecoveryState({
      recoveryFolderLabel: status.folderName || storageManager.getRecoveryState().recoveryFolderLabel,
      recoveryConfigured: true,
      safPermissionState: 'granted',
      lastBackupError: null,
    });
    return status;
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Unable to verify folder permission.';
    recordDiagnosticError({
      code: 'REV-SAF-001',
      module: 'Native Folder Permissions',
      operation: 'Verify persisted Android SAF permission',
      error: err,
    });
    storageManager.updateRecoveryState({
      recoveryConfigured: false,
      safPermissionState: 'revoked',
      lastBackupError: errorMsg,
    });
    return {
      granted: false,
      readable: false,
      writable: false,
      persisted: false,
      folderExists: false,
      error: errorMsg,
    };
  }
}

/**
 * Structured Android SAF folder health check differentiating unconfigured, revoked,
 * missing-folder, and read-only states without ever deleting local library data.
 */
export async function inspectAndroidSafHealth(
  treeUri?: string | null
): Promise<AndroidSafHealthReport> {
  const state = storageManager.getRecoveryState();
  const targetUri = validateTreeUri(treeUri ?? state.recoveryFolderUri);

  if (!isNativeAndroidRuntime()) {
    return {
      state: 'unavailable',
      granted: false,
      readable: false,
      writable: false,
      persisted: false,
      folderExists: false,
      folderLabel: null,
      treeUri: null,
      message: 'Android SAF folder access is only available inside the installed REVERIE Android app.',
    };
  }

  if (!targetUri) {
    storageManager.updateRecoveryState({ safPermissionState: 'unconfigured' });
    return {
      state: 'unconfigured',
      granted: false,
      readable: false,
      writable: false,
      persisted: false,
      folderExists: false,
      folderLabel: null,
      treeUri: null,
      message: 'No Android recovery folder is connected yet. Select a folder to back up metadata and restore after reinstall.',
    };
  }

  const perm = await verifyAndroidRecoveryPermission(targetUri);
  const safState = classifySafPermissionState(perm);
  const folderLabel = perm.folderName || state.recoveryFolderLabel || 'Connected Folder';

  let message = `Connected to "${folderLabel}" with read and write access.`;
  if (safState === 'revoked') {
    message = `Access to "${folderLabel}" was revoked. Choose the folder again to resume automatic recovery backups.`;
  } else if (safState === 'missing-folder') {
    message = `The recovery folder "${folderLabel}" could not be found (deleted, moved, or storage unmounted). Choose a folder to reconnect.`;
  } else if (safState === 'read-only') {
    message = `"${folderLabel}" currently allows reading only. Select a writable folder for REVERIE backups.`;
  }

  return {
    state: safState,
    granted: perm.granted,
    readable: perm.readable,
    writable: perm.writable,
    persisted: perm.persisted,
    folderExists: perm.folderExists !== false && safState !== 'missing-folder',
    folderLabel,
    treeUri: targetUri,
    message,
  };
}

/**
 * Releases a persisted Android SAF URI grant cleanly when user disconnects recovery folder.
 */
export async function disconnectAndroidRecoveryFolder(): Promise<boolean> {
  const currentUri = validateTreeUri(storageManager.getRecoveryState().recoveryFolderUri);
  let released = false;

  if (currentUri && isNativeAndroidRuntime()) {
    try {
      const res = await ReverieRecovery.releaseFolderPermission({ treeUri: currentUri });
      released = Boolean(res.released);
    } catch {
      released = false;
    }
  }

  storageManager.updateRecoveryState({
    recoveryFolderUri: null,
    recoveryFolderLabel: null,
    recoveryConfigured: false,
    safPermissionState: 'unconfigured',
    lastBackupError: null,
  });

  return released;
}

export async function ensureAndroidDirectoryPath(
  segments: string[],
  treeUri?: string | null
): Promise<{ ok: boolean; folderName?: string; errorCode?: SafOperationErrorCode; error?: string }> {
  const targetUri = validateTreeUri(treeUri ?? storageManager.getRecoveryState().recoveryFolderUri);
  const cleanSegments = sanitizeSegments(segments);

  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      errorCode: 'permission-revoked',
      error: 'Android SAF runtime unavailable on web.',
    };
  }
  if (!targetUri) {
    return { ok: false, errorCode: 'missing-folder', error: 'No recovery folder selected.' };
  }
  if (!cleanSegments) {
    return { ok: false, errorCode: 'io-error', error: 'Invalid directory path segment.' };
  }

  try {
    const res = await ReverieRecovery.ensureDirectoryPath({
      treeUri: targetUri,
      segments: cleanSegments,
    });
    if (!res.ok) {
      return {
        ...res,
        errorCode: classifySafErrorMessage(res.error, res.errorCode),
      };
    }
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to ensure recovery directory path.';
    return {
      ok: false,
      errorCode: classifySafErrorMessage(message),
      error: message,
    };
  }
}

export async function writeAndroidJsonFile(
  segments: string[],
  fileName: string,
  content: string,
  treeUri?: string | null
): Promise<{ ok: boolean; bytesWritten?: number; errorCode?: SafOperationErrorCode; error?: string }> {
  const targetUri = validateTreeUri(treeUri ?? storageManager.getRecoveryState().recoveryFolderUri);
  const cleanSegments = sanitizeSegments(segments);
  const cleanFileName = validateSafeSegment(fileName);

  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      errorCode: 'permission-revoked',
      error: 'Android SAF runtime unavailable on web.',
    };
  }
  if (!targetUri) {
    return { ok: false, errorCode: 'missing-folder', error: 'No recovery folder selected.' };
  }
  if (!cleanSegments || !cleanFileName) {
    return { ok: false, errorCode: 'io-error', error: 'Invalid SAF path or file name.' };
  }

  try {
    const res = await ReverieRecovery.writeJsonFile({
      treeUri: targetUri,
      segments: cleanSegments,
      fileName: cleanFileName,
      content,
    });
    if (!res.ok) {
      return {
        ...res,
        errorCode: classifySafErrorMessage(res.error, res.errorCode),
      };
    }
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed writing SAF JSON file.';
    return {
      ok: false,
      errorCode: classifySafErrorMessage(message),
      error: message,
    };
  }
}

export async function readAndroidJsonFile(
  segments: string[],
  fileName: string,
  treeUri?: string | null
): Promise<{
  ok: boolean;
  found: boolean;
  content?: string;
  lastModified?: number;
  errorCode?: SafOperationErrorCode;
  error?: string;
}> {
  const targetUri = validateTreeUri(treeUri ?? storageManager.getRecoveryState().recoveryFolderUri);
  const cleanSegments = sanitizeSegments(segments);
  const cleanFileName = validateSafeSegment(fileName);

  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      found: false,
      errorCode: 'permission-revoked',
      error: 'Android SAF runtime unavailable on web.',
    };
  }
  if (!targetUri) {
    return {
      ok: false,
      found: false,
      errorCode: 'missing-folder',
      error: 'No recovery folder selected.',
    };
  }
  if (!cleanSegments || !cleanFileName) {
    return {
      ok: false,
      found: false,
      errorCode: 'io-error',
      error: 'Invalid SAF path or file name.',
    };
  }

  try {
    const res = await ReverieRecovery.readJsonFile({
      treeUri: targetUri,
      segments: cleanSegments,
      fileName: cleanFileName,
    });
    if (!res.ok) {
      return {
        ...res,
        errorCode: classifySafErrorMessage(res.error, res.errorCode),
      };
    }
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed reading SAF JSON file.';
    return {
      ok: false,
      found: false,
      errorCode: classifySafErrorMessage(message),
      error: message,
    };
  }
}

export async function deleteAndroidFile(
  segments: string[],
  fileName: string,
  treeUri?: string | null
): Promise<{
  ok: boolean;
  deleted: boolean;
  found: boolean;
  errorCode?: SafOperationErrorCode;
  error?: string;
}> {
  const targetUri = validateTreeUri(treeUri ?? storageManager.getRecoveryState().recoveryFolderUri);
  const cleanSegments = sanitizeSegments(segments);
  const cleanFileName = validateSafeSegment(fileName);

  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      deleted: false,
      found: false,
      errorCode: 'permission-revoked',
      error: 'Android SAF runtime unavailable on web.',
    };
  }
  if (!targetUri) {
    return {
      ok: false,
      deleted: false,
      found: false,
      errorCode: 'missing-folder',
      error: 'No recovery folder selected.',
    };
  }
  if (!cleanSegments || !cleanFileName) {
    return {
      ok: false,
      deleted: false,
      found: false,
      errorCode: 'io-error',
      error: 'Invalid SAF path or file name.',
    };
  }

  try {
    const res = await ReverieRecovery.deleteFile({
      treeUri: targetUri,
      segments: cleanSegments,
      fileName: cleanFileName,
    });
    if (!res.ok) {
      return {
        ...res,
        errorCode: classifySafErrorMessage(res.error, res.errorCode),
      };
    }
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed deleting SAF file.';
    return {
      ok: false,
      deleted: false,
      found: false,
      errorCode: classifySafErrorMessage(message),
      error: message,
    };
  }
}

export async function renameAndroidFile(
  segments: string[],
  fromName: string,
  toName: string,
  treeUri?: string | null
): Promise<{
  ok: boolean;
  supported?: boolean;
  unsupportedRename?: boolean;
  targetExists?: boolean;
  fileName?: string;
  errorCode?: SafOperationErrorCode;
  error?: string;
}> {
  const targetUri = validateTreeUri(treeUri ?? storageManager.getRecoveryState().recoveryFolderUri);
  const cleanSegments = sanitizeSegments(segments);
  const cleanFromName = validateSafeSegment(fromName);
  const cleanToName = validateSafeSegment(toName);

  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      supported: false,
      unsupportedRename: true,
      errorCode: 'unsupported-rename',
      error: 'Android SAF runtime unavailable on web.',
    };
  }
  if (!targetUri) {
    return {
      ok: false,
      supported: false,
      errorCode: 'missing-folder',
      error: 'No recovery folder selected.',
    };
  }
  if (!cleanSegments || !cleanFromName || !cleanToName) {
    return {
      ok: false,
      supported: false,
      errorCode: 'io-error',
      error: 'Invalid SAF path or file name for rename.',
    };
  }

  try {
    const res = await ReverieRecovery.renameFile({
      treeUri: targetUri,
      segments: cleanSegments,
      fromName: cleanFromName,
      toName: cleanToName,
    });
    if (!res.ok) {
      return {
        ...res,
        errorCode: classifySafErrorMessage(res.error, res.errorCode),
      };
    }
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SAF rename operation failed.';
    const errorCode = classifySafErrorMessage(message);
    return {
      ok: false,
      supported: errorCode !== 'unsupported-rename',
      unsupportedRename: errorCode === 'unsupported-rename',
      errorCode,
      error: message,
    };
  }
}

export async function listAndroidDirectoryFiles(
  segments: string[],
  treeUri?: string | null
): Promise<{
  ok: boolean;
  files: RecoveryFileEntry[];
  errorCode?: SafOperationErrorCode;
  error?: string;
}> {
  const targetUri = validateTreeUri(treeUri ?? storageManager.getRecoveryState().recoveryFolderUri);
  const cleanSegments = sanitizeSegments(segments);

  if (!isNativeAndroidRuntime()) {
    return {
      ok: false,
      files: [],
      errorCode: 'permission-revoked',
      error: 'Android SAF runtime unavailable on web.',
    };
  }
  if (!targetUri) {
    return {
      ok: false,
      files: [],
      errorCode: 'missing-folder',
      error: 'No recovery folder selected.',
    };
  }
  if (!cleanSegments) {
    return { ok: false, files: [], errorCode: 'io-error', error: 'Invalid directory path segment.' };
  }

  try {
    const res = await ReverieRecovery.listFiles({
      treeUri: targetUri,
      segments: cleanSegments,
    });
    if (!res.ok) {
      return {
        ...res,
        errorCode: classifySafErrorMessage(res.error, res.errorCode),
      };
    }
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed listing SAF files.';
    return {
      ok: false,
      files: [],
      errorCode: classifySafErrorMessage(message),
      error: message,
    };
  }
}
