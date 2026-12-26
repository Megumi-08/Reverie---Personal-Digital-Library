import { openDB, IDBPDatabase } from 'idb';
import { serializeReverieBackupV2, type ReverieBackupSummary } from './backupService';
import { executeValidatedRestore, validateAndPreviewBackupJson } from './restoreService';
import { triggerFileDownload } from '../utils/exportHelpers';
import { safeStorageGet, safeStorageSet } from '../utils/safeBrowser';
import { toLocalDateKey } from '../utils/streakTracker';

const NIGHTLY_DB_NAME = 'reverie_nightly_backups_db';
const NIGHTLY_DB_VERSION = 1;
const NIGHTLY_STORE = 'snapshots';
const NIGHTLY_CONFIG_KEY = 'reverie_nightly_backup_config_v1';
const MAX_NIGHTLY_SNAPSHOTS = 3;

export interface NightlyBackupConfig {
  enabled: boolean;
  timeHHMM: string; // e.g. '23:30'
  lastSnapshotDateKey: string | null; // YYYY-MM-DD
  lastSnapshotAt: string | null; // ISO timestamp
}

export interface NightlyBackupSnapshotMeta {
  id: string;
  dateKey: string;
  createdAt: string;
  checksum: string;
  sizeBytes: number;
  summary: ReverieBackupSummary;
}

interface NightlyBackupRecord extends NightlyBackupSnapshotMeta {
  json: string;
}

const DEFAULT_CONFIG: NightlyBackupConfig = {
  enabled: true,
  timeHHMM: '23:30',
  lastSnapshotDateKey: null,
  lastSnapshotAt: null,
};

let dbPromise: Promise<IDBPDatabase> | null = null;

function getNightlyDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(NIGHTLY_DB_NAME, NIGHTLY_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(NIGHTLY_STORE)) {
          db.createObjectStore(NIGHTLY_STORE, { keyPath: 'id' });
        }
      },
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function normalizeTimeHHMM(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_CONFIG.timeHHMM;
  const match = /^(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!match) return DEFAULT_CONFIG.timeHHMM;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return DEFAULT_CONFIG.timeHHMM;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getNightlyBackupConfig(): NightlyBackupConfig {
  try {
    const raw = safeStorageGet('local', NIGHTLY_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<NightlyBackupConfig>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_CONFIG.enabled,
      timeHHMM: normalizeTimeHHMM(parsed.timeHHMM),
      lastSnapshotDateKey:
        typeof parsed.lastSnapshotDateKey === 'string' ? parsed.lastSnapshotDateKey : null,
      lastSnapshotAt: typeof parsed.lastSnapshotAt === 'string' ? parsed.lastSnapshotAt : null,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveNightlyBackupConfig(partial: Partial<NightlyBackupConfig>): NightlyBackupConfig {
  const current = getNightlyBackupConfig();
  const next: NightlyBackupConfig = {
    enabled: typeof partial.enabled === 'boolean' ? partial.enabled : current.enabled,
    timeHHMM: partial.timeHHMM !== undefined ? normalizeTimeHHMM(partial.timeHHMM) : current.timeHHMM,
    lastSnapshotDateKey:
      partial.lastSnapshotDateKey !== undefined
        ? partial.lastSnapshotDateKey
        : current.lastSnapshotDateKey,
    lastSnapshotAt:
      partial.lastSnapshotAt !== undefined ? partial.lastSnapshotAt : current.lastSnapshotAt,
  };
  safeStorageSet('local', NIGHTLY_CONFIG_KEY, JSON.stringify(next));
  return next;
}

function getMsUntilNextNightlyTime(timeHHMM: string): number {
  const [hStr, mStr] = normalizeTimeHHMM(timeHHMM).split(':');
  const targetH = Number(hStr);
  const targetM = Number(mStr);
  const now = new Date();
  const next = new Date(now);
  next.setHours(targetH, targetM, 0, 0);
  if (next.getTime() <= now.getTime() + 1000) {
    next.setDate(next.getDate() + 1);
  }
  return Math.max(5000, next.getTime() - now.getTime());
}

export async function listNightlySnapshots(): Promise<NightlyBackupSnapshotMeta[]> {
  try {
    const db = await getNightlyDb();
    const all = (await db.getAll(NIGHTLY_STORE)) as NightlyBackupRecord[];
    return all
      .map(({ json: _ignored, ...meta }) => meta)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch {
    return [];
  }
}

export async function saveNightlySnapshotNow(): Promise<{
  ok: boolean;
  snapshot?: NightlyBackupSnapshotMeta;
  error?: string;
}> {
  try {
    const serialized = await serializeReverieBackupV2();
    const now = new Date();
    const dateKey = toLocalDateKey(now);
    const createdAt = serialized.payload.exportedAt || now.toISOString();
    const record: NightlyBackupRecord = {
      id: `nightly-${dateKey}`,
      dateKey,
      createdAt,
      checksum: serialized.payload.checksum,
      sizeBytes: new Blob([serialized.json]).size,
      summary: serialized.payload.summary,
      json: serialized.json,
    };

    const db = await getNightlyDb();
    const tx = db.transaction(NIGHTLY_STORE, 'readwrite');
    await tx.objectStore(NIGHTLY_STORE).put(record);
    const existing = (await tx.objectStore(NIGHTLY_STORE).getAll()) as NightlyBackupRecord[];
    const sorted = existing.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    for (let i = MAX_NIGHTLY_SNAPSHOTS; i < sorted.length; i++) {
      await tx.objectStore(NIGHTLY_STORE).delete(sorted[i].id);
    }
    await tx.done;

    saveNightlyBackupConfig({
      lastSnapshotDateKey: dateKey,
      lastSnapshotAt: createdAt,
    });

    const { json: _ignored, ...meta } = record;
    return { ok: true, snapshot: meta };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not save nightly backup snapshot.',
    };
  }
}

export async function downloadNightlySnapshot(snapshotId?: string): Promise<{
  ok: boolean;
  fileName?: string;
  error?: string;
}> {
  try {
    const db = await getNightlyDb();
    const all = (await db.getAll(NIGHTLY_STORE)) as NightlyBackupRecord[];
    if (all.length === 0) {
      return { ok: false, error: 'No nightly snapshot found yet.' };
    }
    const target = snapshotId
      ? all.find((r) => r.id === snapshotId)
      : all.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (!target) {
      return { ok: false, error: 'Selected nightly snapshot is unavailable.' };
    }
    const fileName = `reverie-nightly-backup-${target.dateKey}.json`;
    triggerFileDownload(target.json, fileName, 'application/json');
    return { ok: true, fileName };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not download nightly snapshot.',
    };
  }
}

export async function restoreNightlySnapshot(snapshotId?: string): Promise<{
  ok: boolean;
  restoredBooks?: number;
  error?: string;
}> {
  try {
    const db = await getNightlyDb();
    const all = (await db.getAll(NIGHTLY_STORE)) as NightlyBackupRecord[];
    if (all.length === 0) {
      return { ok: false, error: 'No nightly snapshot available to restore.' };
    }
    const target = snapshotId
      ? all.find((r) => r.id === snapshotId)
      : all.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (!target) {
      return { ok: false, error: 'Selected nightly snapshot is unavailable.' };
    }
    const preview = await validateAndPreviewBackupJson(target.json);
    if (!preview.valid || !preview.normalizedData) {
      return {
        ok: false,
        error: preview.errors[0] || 'Nightly snapshot failed integrity verification.',
      };
    }
    const result = await executeValidatedRestore(preview.normalizedData, 'merge');
    if (!result.ok) {
      return { ok: false, error: result.error || 'Could not restore nightly snapshot.' };
    }
    return { ok: true, restoredBooks: result.restoredBooks };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to restore nightly snapshot.',
    };
  }
}

/**
 * Starts the automatic nightly backup scheduler.
 * - Immediately performs a catch-up snapshot if last night's snapshot was missed (>20h old or different day past target time).
 * - Schedules the next snapshot at the user's configured nightly time while the app stays open.
 */
export function startNightlyBackupScheduler(
  onSnapshotSaved?: (meta: NightlyBackupSnapshotMeta) => void
): () => void {
  let stopped = false;
  let timerId: number | null = null;

  const scheduleNext = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    const cfg = getNightlyBackupConfig();
    if (!cfg.enabled || stopped) return;

    const delay = getMsUntilNextNightlyTime(cfg.timeHHMM);
    timerId = window.setTimeout(async () => {
      if (stopped) return;
      const latestCfg = getNightlyBackupConfig();
      if (!latestCfg.enabled) return;
      const res = await saveNightlySnapshotNow();
      if (res.ok && res.snapshot) {
        onSnapshotSaved?.(res.snapshot);
      }
      scheduleNext();
    }, delay);
  };

  const checkCatchUp = async () => {
    if (stopped) return;
    const cfg = getNightlyBackupConfig();
    if (!cfg.enabled) return;

    const todayKey = toLocalDateKey(new Date());
    const lastTs = cfg.lastSnapshotAt ? Date.parse(cfg.lastSnapshotAt) : 0;
    const hoursSinceLast = lastTs > 0 ? (Date.now() - lastTs) / (1000 * 60 * 60) : Infinity;

    const [targetH, targetM] = cfg.timeHHMM.split(':').map(Number);
    const now = new Date();
    const pastTodaysWindow =
      now.getHours() > targetH || (now.getHours() === targetH && now.getMinutes() >= targetM);

    const needsCatchUp =
      !cfg.lastSnapshotAt ||
      hoursSinceLast >= 20 ||
      (pastTodaysWindow && cfg.lastSnapshotDateKey !== todayKey);

    if (needsCatchUp) {
      const res = await saveNightlySnapshotNow();
      if (res.ok && res.snapshot) {
        onSnapshotSaved?.(res.snapshot);
      }
    }
  };

  void checkCatchUp();
  scheduleNext();

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      void checkCatchUp();
      scheduleNext();
    }
  };
  document.addEventListener('visibilitychange', handleVisibility);

  return () => {
    stopped = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
    document.removeEventListener('visibilitychange', handleVisibility);
  };
}
