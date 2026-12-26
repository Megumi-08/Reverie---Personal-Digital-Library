import { isNativeAndroidRuntime } from '../native/reverieRecovery';
import {
  AndroidSafHealthReport,
  inspectAndroidSafHealth,
} from './androidRecoveryBridge';
import {
  BrowserStorageReport,
  checkBrowserPersistence,
  getServiceWorkerOfflineStatus,
  requestBrowserPersistence,
  ServiceWorkerOfflineStatus,
} from './browserPersistence';
import { RecoveryPlatform, detectRuntimePlatform, storageManager } from './storageManager';

export type PlatformWarningSeverity = 'critical' | 'warning' | 'info';

export type PlatformWarningAction =
  | 'request-persist'
  | 'manual-backup'
  | 'reconnect-folder'
  | 'restore-backup';

export interface PlatformStorageWarning {
  id: string;
  severity: PlatformWarningSeverity;
  title: string;
  message: string;
  actionType?: PlatformWarningAction;
  actionLabel?: string;
}

export interface PlatformRecoveryGuide {
  platform: RecoveryPlatform;
  title: string;
  summary: string;
  capabilities: string[];
  limitations: string[];
  recoverySteps: string[];
}

export interface PlatformProtectionSnapshot {
  environment: RecoveryPlatform;
  environmentLabel: string;
  isOnline: boolean;
  indexedDbAvailable: boolean;
  offlineCapable: boolean;
  serviceWorkerStatus: ServiceWorkerOfflineStatus | 'not-applicable';
  storageReport: BrowserStorageReport;
  safHealth: AndroidSafHealthReport | null;
  nativeBackgroundScheduling: {
    supported: boolean;
    mode: 'in-app-lifecycle-saf' | 'none';
    description: string;
  };
  warnings: PlatformStorageWarning[];
  recoveryGuide: PlatformRecoveryGuide;
  checkedAt: string;
}

export function getEnvironmentLabel(env: RecoveryPlatform): string {
  switch (env) {
    case 'android-capacitor':
      return 'Native Android App';
    case 'browser-pwa':
      return 'Installed PWA';
    case 'browser-web':
    default:
      return 'Standard Web Browser';
  }
}

export function getPlatformRecoveryGuide(env: RecoveryPlatform): PlatformRecoveryGuide {
  if (env === 'android-capacitor') {
    return {
      platform: 'android-capacitor',
      title: 'Android App Storage & SAF Recovery',
      summary:
        'REVERIE keeps books and history in local IndexedDB inside the app and backs up lightweight metadata snapshots to your chosen Android SAF folder.',
      capabilities: [
        'Offline reading, notes, bookmarks, and streaks run 100% on-device without internet.',
        'Automatic debounced SAF backups update Reverie/Backups/ and Reverie/Manifest/ while the app is active or transitioning to background.',
        'Original PDF and EPUB documents stay in your own folders and are never copied inside Backups.',
      ],
      limitations: [
        'Android can revoke SAF folder permissions if app storage is cleared, the folder is moved/deleted, or OS permissions are reset.',
        'Headless OS-killed background WorkManager cannot directly read Chromium WebView IndexedDB; backups sync while the app is open, paused, or resumed.',
      ],
      recoverySteps: [
        'Open Settings → Local Privacy & Offline Storage → Manage Recovery.',
        'If folder access was revoked or the folder went missing, tap Choose Recovery Folder and re-select your Documents/Reverie parent folder.',
        'After reinstalling REVERIE on Android, select your previous recovery folder and confirm Restore Existing Profile to recover your UUID identity, covers, shelves, bookmarks, notes, and streaks.',
        'Re-attach original PDF/EPUB files in Reading Room only when prompted for large documents.',
      ],
    };
  }

  if (env === 'browser-pwa') {
    return {
      platform: 'browser-pwa',
      title: 'Installed PWA Storage & Recovery',
      summary:
        'Running REVERIE as an installed app provides offline shell caching via the Service Worker and durable IndexedDB protection when approved by your browser.',
      capabilities: [
        'Full offline UI and local library access via the REVERIE Service Worker and IndexedDB.',
        'Persistent browser storage protects your library against automatic browser eviction under disk pressure.',
        'Instant manual Schema v2 JSON export and validated Restore Backup workflow.',
      ],
      limitations: [
        'Web browsers and PWAs cannot automatically write to arbitrary folders on disk or guarantee background backups after the app window closes.',
        'Clearing browser site data or uninstalling the PWA removes on-device IndexedDB data unless you exported a JSON backup.',
      ],
      recoverySteps: [
        'Verify Persistent Protection Active in Settings so the browser avoids evicting your library.',
        'Tap Backup (.json) periodically and store the file in a safe folder or cloud drive.',
        'To restore after clearing site data or switching devices, open Settings → Restore Backup and select your latest reverie-backup-*.json file.',
        'Note: Original PDF/EPUB files are not inside JSON backups and can be re-selected cleanly when opened.',
      ],
    };
  }

  return {
    platform: 'browser-web',
    title: 'Web Browser Storage & Recovery',
    summary:
      'REVERIE operates 100% locally in your browser using IndexedDB and an offline Service Worker without servers or cloud accounts.',
    capabilities: [
      'Works offline once cached by the Service Worker, keeping notes, progress, and streaks local.',
      'Can request persistent storage (navigator.storage.persist()) and monitor storage quota usage.',
      'One-click Schema v2 JSON backup export and validated Restore Backup anytime.',
    ],
    limitations: [
      'Standard web browsers may run in Best-Effort mode and evict site data when device storage gets critically low.',
      'Browsers do not allow silent background writes to arbitrary local folders or guaranteed backups after closing the tab.',
    ],
    recoverySteps: [
      'Tap Protect Storage (or install REVERIE as a PWA) to improve durable storage protection.',
      'Download a Backup (.json) snapshot regularly—especially before clearing browser history/cookies or using private windows.',
      'If browser storage is cleared or you move to another browser, open Settings → Restore Backup and import your saved .json file.',
      'REVERIE never deletes your books automatically when space runs low; free space manually if capacity warnings appear.',
    ],
  };
}

/**
 * Evaluates full platform-aware storage protection, quota health, offline SW readiness,
 * and Android SAF permission validity without ever deleting user data.
 */
export async function evaluatePlatformStorageProtection(options?: {
  requestPersistIfUnset?: boolean;
}): Promise<PlatformProtectionSnapshot> {
  const environment = detectRuntimePlatform();
  const environmentLabel = getEnvironmentLabel(environment);
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  let storageReport = await checkBrowserPersistence();
  if (
    options?.requestPersistIfUnset &&
    environment !== 'android-capacitor' &&
    storageReport.canPersist &&
    !storageReport.isPersistent
  ) {
    storageReport = await requestBrowserPersistence();
  }

  const serviceWorkerStatus =
    environment === 'android-capacitor'
      ? 'not-applicable'
      : await getServiceWorkerOfflineStatus();

  const safHealth =
    environment === 'android-capacitor' && isNativeAndroidRuntime()
      ? await inspectAndroidSafHealth()
      : null;

  const warnings: PlatformStorageWarning[] = [];

  if (!storageReport.indexedDbAvailable || storageReport.capacityHealth === 'unavailable') {
    warnings.push({
      id: 'storage-unavailable',
      severity: 'critical',
      title: 'Local Storage Unavailable',
      message:
        storageReport.capacityWarningMessage ||
        'IndexedDB storage is unavailable in this browser context (such as restricted Private Browsing). Export any data before closing.',
      actionType: 'manual-backup',
      actionLabel: 'Export Backup (.json)',
    });
  } else if (storageReport.capacityHealth === 'critical') {
    warnings.push({
      id: 'storage-critical',
      severity: 'critical',
      title: 'Storage Almost Full',
      message:
        storageReport.capacityWarningMessage ||
        'On-device storage is almost full. REVERIE never deletes books automatically—export a backup and free space manually.',
      actionType: 'manual-backup',
      actionLabel: 'Back Up Now',
    });
  } else if (storageReport.capacityHealth === 'warning') {
    warnings.push({
      id: 'storage-near-capacity',
      severity: 'warning',
      title: 'Storage Nearing Capacity',
      message:
        storageReport.capacityWarningMessage ||
        'On-device storage is getting full. Export a JSON backup and review large files manually.',
      actionType: 'manual-backup',
      actionLabel: 'Backup (.json)',
    });
  }

  if (environment !== 'android-capacitor') {
    if (storageReport.supported && !storageReport.isPersistent) {
      warnings.push({
        id: 'browser-best-effort',
        severity: 'warning',
        title: 'Best-Effort Browser Storage',
        message:
          'Your browser may clear local site storage if device space runs low, and cannot back up to arbitrary folders after tabs close.',
        actionType: storageReport.canPersist ? 'request-persist' : 'manual-backup',
        actionLabel: storageReport.canPersist ? 'Enable Persistent Storage' : 'Download Backup (.json)',
      });
    } else if (!storageReport.supported && storageReport.indexedDbAvailable) {
      warnings.push({
        id: 'persistence-api-unsupported',
        severity: 'info',
        title: 'Persistence Check Unsupported',
        message:
          'This browser does not expose navigator.storage.persist(). Download periodic JSON backups to protect your library.',
        actionType: 'manual-backup',
        actionLabel: 'Download Backup (.json)',
      });
    }

    if (serviceWorkerStatus === 'unsupported' || serviceWorkerStatus === 'unregistered') {
      warnings.push({
        id: 'sw-offline-limited',
        severity: 'info',
        title: 'Offline Shell Cache Not Active Yet',
        message:
          serviceWorkerStatus === 'unsupported'
            ? 'Service Workers are unavailable in this browser context; reload while online or use a supported browser for full offline app shell caching.'
            : 'Offline Service Worker is not yet active; stay online briefly and reload once to finish caching REVERIE for offline launches.',
      });
    }
  } else if (safHealth) {
    if (safHealth.state === 'revoked') {
      warnings.push({
        id: 'android-saf-revoked',
        severity: 'critical',
        title: 'Recovery Folder Permission Revoked',
        message: safHealth.message,
        actionType: 'reconnect-folder',
        actionLabel: 'Reconnect Folder',
      });
    } else if (safHealth.state === 'missing-folder') {
      warnings.push({
        id: 'android-saf-missing',
        severity: 'critical',
        title: 'Recovery Folder Missing',
        message: safHealth.message,
        actionType: 'reconnect-folder',
        actionLabel: 'Choose Recovery Folder',
      });
    } else if (safHealth.state === 'read-only') {
      warnings.push({
        id: 'android-saf-readonly',
        severity: 'warning',
        title: 'Recovery Folder Read-Only',
        message: safHealth.message,
        actionType: 'reconnect-folder',
        actionLabel: 'Select Writable Folder',
      });
    } else if (safHealth.state === 'unconfigured') {
      warnings.push({
        id: 'android-saf-unconfigured',
        severity: 'info',
        title: 'Recovery Folder Not Connected',
        message: safHealth.message,
        actionType: 'reconnect-folder',
        actionLabel: 'Connect Recovery Folder',
      });
    }
  }

  const offlineCapable =
    environment === 'android-capacitor'
      ? storageReport.indexedDbAvailable
      : storageReport.indexedDbAvailable &&
        (serviceWorkerStatus === 'active' || serviceWorkerStatus === 'registered');

  return {
    environment,
    environmentLabel,
    isOnline,
    indexedDbAvailable: storageReport.indexedDbAvailable,
    offlineCapable,
    serviceWorkerStatus,
    storageReport,
    safHealth,
    nativeBackgroundScheduling:
      environment === 'android-capacitor'
        ? {
            supported: true,
            mode: 'in-app-lifecycle-saf',
            description:
              'Runs debounced SAF folder backups while active, flushes pending changes on app pause/backgrounding, and retries on resume.',
          }
        : {
            supported: false,
            mode: 'none',
            description:
              `Unavailable in ${environmentLabel}: browsers cannot access arbitrary device folders or guarantee background tasks after a tab closes.`,
          },
    warnings,
    recoveryGuide: getPlatformRecoveryGuide(environment),
    checkedAt: new Date().toISOString(),
  };
}
