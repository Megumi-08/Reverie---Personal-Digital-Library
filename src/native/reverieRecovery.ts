import { Capacitor, registerPlugin, WebPlugin } from '@capacitor/core';

export interface RecoveryAvailabilityResult {
  available: boolean;
  platform: 'android' | 'web';
  reason?: string;
}

export interface PickFolderResult {
  granted: boolean;
  cancelled?: boolean;
  unsupported?: boolean;
  treeUri?: string;
  folderName?: string;
  readable?: boolean;
  writable?: boolean;
  persisted?: boolean;
  error?: string;
}

export interface FolderPermissionResult {
  granted: boolean;
  readable: boolean;
  writable: boolean;
  persisted: boolean;
  folderExists?: boolean;
  folderName?: string;
  error?: string;
}

export type SafOperationErrorCode =
  | 'insufficient-storage'
  | 'permission-revoked'
  | 'missing-folder'
  | 'read-only'
  | 'unsupported-rename'
  | 'not-found'
  | 'target-exists'
  | 'verification-failed'
  | 'promotion-failed'
  | 'io-error';

export interface EnsureDirectoryOptions {
  treeUri: string;
  segments: string[];
}

export interface EnsureDirectoryResult {
  ok: boolean;
  folderName?: string;
  errorCode?: SafOperationErrorCode;
  error?: string;
}

export interface WriteJsonFileOptions {
  treeUri: string;
  segments: string[];
  fileName: string;
  content: string;
}

export interface WriteJsonFileResult {
  ok: boolean;
  fileName?: string;
  bytesWritten?: number;
  errorCode?: SafOperationErrorCode;
  error?: string;
}

export interface ReadJsonFileOptions {
  treeUri: string;
  segments: string[];
  fileName: string;
}

export interface ReadJsonFileResult {
  ok: boolean;
  found: boolean;
  content?: string;
  lastModified?: number;
  errorCode?: SafOperationErrorCode;
  error?: string;
}

export interface DeleteFileOptions {
  treeUri: string;
  segments: string[];
  fileName: string;
}

export interface DeleteFileResult {
  ok: boolean;
  deleted: boolean;
  found: boolean;
  errorCode?: SafOperationErrorCode;
  error?: string;
}

export interface RenameFileOptions {
  treeUri: string;
  segments: string[];
  fromName: string;
  toName: string;
}

export interface RenameFileResult {
  ok: boolean;
  supported?: boolean;
  unsupportedRename?: boolean;
  targetExists?: boolean;
  fileName?: string;
  errorCode?: SafOperationErrorCode;
  error?: string;
}

export interface ListFilesOptions {
  treeUri: string;
  segments: string[];
}

export interface RecoveryFileEntry {
  name: string;
  sizeBytes: number;
  lastModified: number;
  mimeType: string;
  isDirectory: boolean;
}

export interface ListFilesResult {
  ok: boolean;
  files: RecoveryFileEntry[];
  errorCode?: SafOperationErrorCode;
  error?: string;
}

export interface ReverieRecoveryPlugin {
  checkAvailability(): Promise<RecoveryAvailabilityResult>;
  pickRecoveryFolder(): Promise<PickFolderResult>;
  verifyFolderPermission(options: { treeUri: string }): Promise<FolderPermissionResult>;
  releaseFolderPermission(options: { treeUri: string }): Promise<{ released: boolean }>;
  ensureDirectoryPath(options: EnsureDirectoryOptions): Promise<EnsureDirectoryResult>;
  writeJsonFile(options: WriteJsonFileOptions): Promise<WriteJsonFileResult>;
  readJsonFile(options: ReadJsonFileOptions): Promise<ReadJsonFileResult>;
  deleteFile(options: DeleteFileOptions): Promise<DeleteFileResult>;
  renameFile(options: RenameFileOptions): Promise<RenameFileResult>;
  listFiles(options: ListFilesOptions): Promise<ListFilesResult>;
}

/**
 * Honest web fallback when REVERIE is running in a browser / PWA rather than Capacitor Android.
 * Never fakes native Storage Access Framework (SAF) directory permissions.
 */
class ReverieRecoveryWeb extends WebPlugin implements ReverieRecoveryPlugin {
  async checkAvailability(): Promise<RecoveryAvailabilityResult> {
    return {
      available: false,
      platform: 'web',
      reason:
        'Android Storage Access Framework (SAF) folder persistence is only available in the installed Android app.',
    };
  }

  async pickRecoveryFolder(): Promise<PickFolderResult> {
    return {
      granted: false,
      unsupported: true,
      error:
        'Android folder permissions require the REVERIE Android app. In your browser, use Persistent Storage and JSON Backups.',
    };
  }

  async verifyFolderPermission(): Promise<FolderPermissionResult> {
    return {
      granted: false,
      readable: false,
      writable: false,
      persisted: false,
      error: 'SAF permissions are unavailable in a browser environment.',
    };
  }

  async releaseFolderPermission(): Promise<{ released: boolean }> {
    return { released: false };
  }

  async ensureDirectoryPath(): Promise<EnsureDirectoryResult> {
    return {
      ok: false,
      errorCode: 'permission-revoked',
      error: 'SAF directory operations are unavailable in a browser environment.',
    };
  }

  async writeJsonFile(): Promise<WriteJsonFileResult> {
    return {
      ok: false,
      errorCode: 'permission-revoked',
      error: 'SAF file writes are unavailable in a browser environment.',
    };
  }

  async readJsonFile(): Promise<ReadJsonFileResult> {
    return {
      ok: false,
      found: false,
      errorCode: 'permission-revoked',
      error: 'SAF file reads are unavailable in a browser environment.',
    };
  }

  async deleteFile(): Promise<DeleteFileResult> {
    return {
      ok: false,
      deleted: false,
      found: false,
      errorCode: 'permission-revoked',
      error: 'SAF file deletions are unavailable in a browser environment.',
    };
  }

  async renameFile(): Promise<RenameFileResult> {
    return {
      ok: false,
      supported: false,
      unsupportedRename: true,
      errorCode: 'unsupported-rename',
      error: 'SAF file renames are unavailable in a browser environment.',
    };
  }

  async listFiles(): Promise<ListFilesResult> {
    return {
      ok: false,
      files: [],
      errorCode: 'permission-revoked',
      error: 'SAF file listing is unavailable in a browser environment.',
    };
  }
}

const RegisteredReverieRecovery = registerPlugin<ReverieRecoveryPlugin>('ReverieRecovery', {
  web: () => new ReverieRecoveryWeb(),
});

let testingPluginOverride: ReverieRecoveryPlugin | null = null;
let testingNativeAndroidOverride: boolean | null = null;

export function setReverieRecoveryPluginForTesting(plugin: ReverieRecoveryPlugin | null): void {
  testingPluginOverride = plugin;
}

export function setNativeAndroidRuntimeForTesting(enabled: boolean | null): void {
  testingNativeAndroidOverride = enabled;
}

export const ReverieRecovery: ReverieRecoveryPlugin = {
  checkAvailability: () => (testingPluginOverride ?? RegisteredReverieRecovery).checkAvailability(),
  pickRecoveryFolder: () => (testingPluginOverride ?? RegisteredReverieRecovery).pickRecoveryFolder(),
  verifyFolderPermission: (options) =>
    (testingPluginOverride ?? RegisteredReverieRecovery).verifyFolderPermission(options),
  releaseFolderPermission: (options) =>
    (testingPluginOverride ?? RegisteredReverieRecovery).releaseFolderPermission(options),
  ensureDirectoryPath: (options) =>
    (testingPluginOverride ?? RegisteredReverieRecovery).ensureDirectoryPath(options),
  writeJsonFile: (options) => (testingPluginOverride ?? RegisteredReverieRecovery).writeJsonFile(options),
  readJsonFile: (options) => (testingPluginOverride ?? RegisteredReverieRecovery).readJsonFile(options),
  deleteFile: (options) => (testingPluginOverride ?? RegisteredReverieRecovery).deleteFile(options),
  renameFile: (options) => (testingPluginOverride ?? RegisteredReverieRecovery).renameFile(options),
  listFiles: (options) => (testingPluginOverride ?? RegisteredReverieRecovery).listFiles(options),
};

export function isNativeAndroidRuntime(): boolean {
  if (testingNativeAndroidOverride !== null) {
    return testingNativeAndroidOverride;
  }
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}
