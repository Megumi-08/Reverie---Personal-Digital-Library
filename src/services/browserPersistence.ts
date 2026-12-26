import { storageManager, PersistenceStatus } from './storageManager';

export type StorageCapacityHealth = 'healthy' | 'warning' | 'critical' | 'unavailable';

export type ServiceWorkerOfflineStatus =
  | 'active'
  | 'installing'
  | 'registered'
  | 'unregistered'
  | 'unsupported';

export interface BrowserStorageReport {
  indexedDbAvailable: boolean;
  supported: boolean;
  canPersist: boolean;
  isPersistent: boolean;
  status: PersistenceStatus;
  usageBytes: number | null;
  quotaBytes: number | null;
  remainingBytes: number | null;
  percentUsed: number | null;
  capacityHealth: StorageCapacityHealth;
  capacityWarningMessage: string | null;
  checkedAt: string;
}

const NEAR_CAPACITY_PERCENT = 75;
const CRITICAL_CAPACITY_PERCENT = 90;
const NEAR_CAPACITY_REMAINING_BYTES = 75 * 1024 * 1024; // 75 MB
const CRITICAL_CAPACITY_REMAINING_BYTES = 25 * 1024 * 1024; // 25 MB

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

export function isStoragePersistenceSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.storage) &&
    typeof navigator.storage.persisted === 'function'
  );
}

export function formatStorageBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return 'Unknown';
  }
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export async function getServiceWorkerOfflineStatus(): Promise<ServiceWorkerOfflineStatus> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }
  try {
    if (navigator.serviceWorker.controller) {
      return 'active';
    }
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return 'unregistered';
    if (reg.active) return 'active';
    if (reg.installing || reg.waiting) return 'installing';
    return 'registered';
  } catch {
    return 'unregistered';
  }
}

async function readEstimate(): Promise<{ usageBytes: number | null; quotaBytes: number | null }> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { usageBytes: null, quotaBytes: null };
  }
  try {
    const estimate = await navigator.storage.estimate();
    return {
      usageBytes:
        typeof estimate.usage === 'number' && Number.isFinite(estimate.usage) ? estimate.usage : null,
      quotaBytes:
        typeof estimate.quota === 'number' && Number.isFinite(estimate.quota) ? estimate.quota : null,
    };
  } catch {
    return { usageBytes: null, quotaBytes: null };
  }
}

function evaluateCapacityHealth(
  indexedDbAvailable: boolean,
  usageBytes: number | null,
  quotaBytes: number | null,
  remainingBytes: number | null,
  percentUsed: number | null
): { capacityHealth: StorageCapacityHealth; capacityWarningMessage: string | null } {
  if (!indexedDbAvailable || (quotaBytes !== null && quotaBytes <= 0)) {
    return {
      capacityHealth: 'unavailable',
      capacityWarningMessage:
        'Local IndexedDB storage is unavailable or restricted in this session. Avoid importing books here and export a JSON backup if possible.',
    };
  }

  const isCriticalByPercent = percentUsed !== null && percentUsed >= CRITICAL_CAPACITY_PERCENT;
  const isCriticalByRemaining =
    remainingBytes !== null && quotaBytes !== null && quotaBytes > 0 && remainingBytes < CRITICAL_CAPACITY_REMAINING_BYTES;

  if (isCriticalByPercent || isCriticalByRemaining) {
    const detail =
      remainingBytes !== null
        ? `${formatStorageBytes(remainingBytes)} remaining`
        : `${percentUsed}% used`;
    return {
      capacityHealth: 'critical',
      capacityWarningMessage: `Storage almost full (${detail}). Export a JSON backup and manually remove unused books or free device space. REVERIE never deletes your library automatically.`,
    };
  }

  const isWarningByPercent = percentUsed !== null && percentUsed >= NEAR_CAPACITY_PERCENT;
  const isWarningByRemaining =
    remainingBytes !== null && quotaBytes !== null && quotaBytes > 0 && remainingBytes < NEAR_CAPACITY_REMAINING_BYTES;

  if (isWarningByPercent || isWarningByRemaining) {
    const detail =
      remainingBytes !== null
        ? `${formatStorageBytes(remainingBytes)} remaining`
        : `${percentUsed}% used`;
    return {
      capacityHealth: 'warning',
      capacityWarningMessage: `Local storage is nearing capacity (${detail}). Back up a JSON snapshot soon; REVERIE never removes user files automatically.`,
    };
  }

  return {
    capacityHealth: 'healthy',
    capacityWarningMessage: null,
  };
}

function buildReport(
  indexedDbAvailable: boolean,
  supported: boolean,
  canPersist: boolean,
  isPersistent: boolean,
  usageBytes: number | null,
  quotaBytes: number | null
): BrowserStorageReport {
  const status: PersistenceStatus = !supported
    ? 'unknown'
    : isPersistent
    ? 'persistent'
    : 'best-effort';

  const remainingBytes =
    usageBytes !== null && quotaBytes !== null && quotaBytes >= 0
      ? Math.max(0, quotaBytes - usageBytes)
      : null;

  const percentUsed =
    usageBytes !== null && quotaBytes !== null && quotaBytes > 0
      ? Math.min(100, Math.round((usageBytes / quotaBytes) * 1000) / 10)
      : null;

  const { capacityHealth, capacityWarningMessage } = evaluateCapacityHealth(
    indexedDbAvailable,
    usageBytes,
    quotaBytes,
    remainingBytes,
    percentUsed
  );

  return {
    indexedDbAvailable,
    supported,
    canPersist,
    isPersistent,
    status,
    usageBytes,
    quotaBytes,
    remainingBytes,
    percentUsed,
    capacityHealth,
    capacityWarningMessage,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Inspects browser persistence status, IndexedDB availability, and quota estimate
 * without triggering permission prompts. Syncs status cleanly into Central Storage Manager.
 */
export async function checkBrowserPersistence(): Promise<BrowserStorageReport> {
  const indexedDbAvailable = isIndexedDbAvailable();
  const supported = isStoragePersistenceSupported();
  const canPersist = supported && typeof navigator.storage.persist === 'function';

  let isPersistent = false;
  if (supported) {
    try {
      isPersistent = await navigator.storage.persisted();
    } catch {
      isPersistent = false;
    }
  }

  const { usageBytes, quotaBytes } = await readEstimate();
  const report = buildReport(
    indexedDbAvailable,
    supported,
    canPersist,
    isPersistent,
    usageBytes,
    quotaBytes
  );

  storageManager.updateRecoveryState({
    persistenceStatus: report.status,
    isPersistent: report.isPersistent,
    quotaUsageBytes: report.usageBytes,
    quotaTotalBytes: report.quotaBytes,
  });

  return report;
}

/**
 * Requests durable browser storage persistence (`navigator.storage.persist()`) when supported.
 * Never throws; returns honest granted vs. best-effort status for UI messaging.
 */
export async function requestBrowserPersistence(): Promise<BrowserStorageReport> {
  const indexedDbAvailable = isIndexedDbAvailable();
  const supported = isStoragePersistenceSupported();
  const canPersist = supported && typeof navigator.storage.persist === 'function';

  let isPersistent = false;
  if (supported) {
    try {
      isPersistent = await navigator.storage.persisted();
      if (!isPersistent && canPersist) {
        isPersistent = await navigator.storage.persist();
      }
    } catch {
      isPersistent = false;
    }
  }

  const { usageBytes, quotaBytes } = await readEstimate();
  const report = buildReport(
    indexedDbAvailable,
    supported,
    canPersist,
    isPersistent,
    usageBytes,
    quotaBytes
  );

  storageManager.updateRecoveryState({
    persistenceStatus: report.status,
    isPersistent: report.isPersistent,
    quotaUsageBytes: report.usageBytes,
    quotaTotalBytes: report.quotaBytes,
  });

  return report;
}
