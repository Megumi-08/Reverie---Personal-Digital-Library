import { getReadableErrorMessage, isQuotaExceededError } from '../utils/safeBrowser';
import { recordDiagnosticError } from './diagnosticsService';

export type SaveStatus = 'saving' | 'saved' | 'save-failed';

export interface SaveEngineState {
  status: SaveStatus;
  pendingCount: number;
  activeScopes: string[];
  lastSavedAt: string | null;
  lastSavedScope: string | null;
  lastError: string | null;
  retryAttempt: number;
  maxRetries: number;
  failedCount: number;
}

export interface SaveOperationOptions {
  /**
   * Optional content fingerprint used to skip duplicate writes when the exact
   * state is already committed or pending for the same key.
   */
  fingerprint?: string;
  /**
   * When true (default for idempotent upserts), multiple queued writes for the
   * same key collapse into the latest payload while any in-flight write finishes.
   */
  coalesce?: boolean;
  /**
   * Wait for all currently active writes to commit before running, and pause
   * subsequent writes until this multi-store structural operation commits.
   */
  exclusiveBarrier?: boolean;
  /**
   * Key prefixes whose committed fingerprints should be invalidated once this
   * operation runs (e.g. deleting a book invalidates progress/file/bookmark caches).
   */
  invalidatePrefixes?: string[];
  /**
   * Custom retry limit override for this operation.
   */
  maxRetries?: number;
}

interface QueuedEntry<T = unknown> {
  key: string;
  scope: string;
  operation: () => Promise<T>;
  fingerprint?: string;
  coalesce: boolean;
  maxRetries: number;
  invalidatePrefixes?: string[];
  waiters: Array<{
    resolve: (value: T) => void;
    reject: (reason?: unknown) => void;
  }>;
}

interface FailedOperationRecord {
  key: string;
  scope: string;
  operation: () => Promise<unknown>;
  fingerprint?: string;
  coalesce: boolean;
  invalidatePrefixes?: string[];
  errorMessage: string;
}

export class NonRecoverableStorageError extends Error {
  readonly recoverable = false;
  constructor(message: string) {
    super(message);
    this.name = 'NonRecoverableStorageError';
  }
}

const DEFAULT_RETRY_DELAYS_MS = [80, 220, 500];

export function isRecoverableStorageError(err: unknown): boolean {
  if (!err) return false;
  if (isQuotaExceededError(err)) return false;

  if (typeof err === 'object' && err !== null && 'recoverable' in err) {
    if ((err as { recoverable?: boolean }).recoverable === false) {
      return false;
    }
  }

  const name = err instanceof Error ? err.name : String((err as { name?: string })?.name || '');
  const message = err instanceof Error ? err.message : String((err as { message?: string })?.message || err);

  // Permanent structural / validation errors should fail immediately without pointless retries
  if (
    name === 'DataError' ||
    name === 'DataCloneError' ||
    name === 'ConstraintError' ||
    name === 'NonRecoverableStorageError' ||
    name === 'SecurityError' ||
    name === 'SyntaxError' ||
    name === 'TypeError'
  ) {
    return false;
  }

  // Standard transient IndexedDB failure types
  if (
    name === 'InvalidStateError' ||
    name === 'TransactionInactiveError' ||
    name === 'AbortError' ||
    name === 'UnknownError' ||
    name === 'NotReadableError' ||
    name === 'VersionError'
  ) {
    return true;
  }

  if (/closing|terminated|inactive|aborted|blocked|temporarily|locked|busy|connection/i.test(message)) {
    return true;
  }

  return false;
}

type SaveStatusListener = (state: SaveEngineState) => void;

export class AutoSaveEngine {
  private listeners = new Set<SaveStatusListener>();
  private connectionResetHandler: (() => void) | null = null;
  private retryDelaysMs: number[];

  // Per-key serialization & latest-payload coalescing structures
  private activeKeys = new Map<string, { scope: string; fingerprint?: string; promise: Promise<unknown> }>();
  private queuedByKey = new Map<string, QueuedEntry<any>[]>();
  private activeBarrierPromise: Promise<void> | null = null;
  private barrierChain: Promise<void> = Promise.resolve();

  // Deduplication & failure tracking
  private committedFingerprints = new Map<string, string>();
  private failedOperations = new Map<string, FailedOperationRecord>();

  // Status fields
  private lastSavedAt: string | null = null;
  private lastSavedScope: string | null = null;
  private lastError: string | null = null;
  private currentRetryAttempt = 0;
  private maxRetries: number;
  private idleWaiters: Array<() => void> = [];

  constructor(options?: { retryDelaysMs?: number[]; maxRetries?: number }) {
    this.retryDelaysMs = options?.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
    this.maxRetries = options?.maxRetries ?? this.retryDelaysMs.length;
  }

  setConnectionResetHandler(handler: (() => void) | null): void {
    this.connectionResetHandler = handler;
  }

  setRetryDelaysForTesting(delaysMs: number[]): void {
    this.retryDelaysMs = delaysMs;
    this.maxRetries = delaysMs.length;
  }

  getState(): SaveEngineState {
    const activeCount = this.activeKeys.size + (this.activeBarrierPromise ? 1 : 0);
    let queuedCount = 0;
    this.queuedByKey.forEach((list) => {
      queuedCount += list.length;
    });
    const pendingCount = activeCount + queuedCount;

    let status: SaveStatus = 'saved';
    if (pendingCount > 0) {
      status = 'saving';
    } else if (this.failedOperations.size > 0) {
      status = 'save-failed';
    }

    const activeScopes = Array.from(this.activeKeys.values()).map((a) => a.scope);
    this.queuedByKey.forEach((list) => {
      list.forEach((entry) => activeScopes.push(entry.scope));
    });

    return {
      status,
      pendingCount,
      activeScopes: Array.from(new Set(activeScopes)),
      lastSavedAt: this.lastSavedAt,
      lastSavedScope: this.lastSavedScope,
      lastError: this.lastError,
      retryAttempt: this.currentRetryAttempt,
      maxRetries: this.maxRetries,
      failedCount: this.failedOperations.size,
    };
  }

  subscribe(listener: SaveStatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch {
        // Status UI errors must never break persistence
      }
    });

    if (snapshot.pendingCount === 0 && this.idleWaiters.length > 0) {
      const waiters = this.idleWaiters.splice(0, this.idleWaiters.length);
      waiters.forEach((resolve) => resolve());
    }
  }

  whenIdle(): Promise<void> {
    if (this.getState().pendingCount === 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.idleWaiters.push(resolve);
    });
  }

  invalidateKey(keyOrPrefix?: string): void {
    if (!keyOrPrefix) {
      this.committedFingerprints.clear();
      return;
    }
    for (const k of Array.from(this.committedFingerprints.keys())) {
      if (k === keyOrPrefix || k.startsWith(keyOrPrefix)) {
        this.committedFingerprints.delete(k);
      }
    }
  }

  /**
   * Records status for synchronous localStorage preference mutations (dark mode, streak usage, freeze tokens).
   */
  recordPreferenceWrite(scope: string, ok: boolean, errorMessage?: string): void {
    if (ok) {
      this.lastSavedAt = new Date().toISOString();
      this.lastSavedScope = scope;
      if (this.failedOperations.has(`pref:${scope}`)) {
        this.failedOperations.delete(`pref:${scope}`);
      }
      if (this.failedOperations.size === 0) {
        this.lastError = null;
      }
    } else {
      const msg = errorMessage || `Failed to persist ${scope} preferences.`;
      this.lastError = msg;
      this.failedOperations.set(`pref:${scope}`, {
        key: `pref:${scope}`,
        scope,
        operation: async () => undefined,
        coalesce: true,
        errorMessage: msg,
      });
      recordDiagnosticError({
        code: 'REV-IDB-007',
        module: 'IndexedDB',
        operation: `Save ${scope} preferences`,
        technicalSummary: msg,
      });
    }
    this.emit();
  }

  private clearFailedKey(key: string): void {
    if (this.failedOperations.delete(key) && this.failedOperations.size === 0) {
      this.lastError = null;
    }
  }

  private async executeWithRetry<T>(
    operation: () => Promise<T>,
    maxRetries: number
  ): Promise<T> {
    let attempt = 0;

    while (true) {
      try {
        const result = await operation();
        this.currentRetryAttempt = 0;
        return result;
      } catch (err) {
        const recoverable = isRecoverableStorageError(err);
        if (!recoverable || attempt >= maxRetries) {
          this.currentRetryAttempt = 0;
          throw err;
        }

        attempt += 1;
        this.currentRetryAttempt = attempt;
        this.emit();

        // Reset stale/closed IndexedDB handle before retrying
        try {
          this.connectionResetHandler?.();
        } catch {
          // Ignore connection reset errors
        }

        const delayMs =
          this.retryDelaysMs[Math.min(attempt - 1, this.retryDelaysMs.length - 1)] ?? 200;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  private applyInvalidations(prefixes?: string[]): void {
    if (!prefixes || prefixes.length === 0) return;
    for (const prefix of prefixes) {
      this.invalidateKey(prefix);
    }
  }

  async enqueue<T>(
    key: string,
    scope: string,
    operation: () => Promise<T>,
    options: SaveOperationOptions = {}
  ): Promise<T> {
    const coalesce = options.coalesce ?? true;
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const fingerprint = options.fingerprint;

    // Exclusive barriers serialize against all in-flight and queued normal operations
    if (options.exclusiveBarrier) {
      const runBarrier = async (): Promise<T> => {
        // Wait for any currently active/queued key operations to settle before running barrier
        while (this.activeKeys.size > 0 || this.queuedByKey.size > 0) {
          const pending = Array.from(this.activeKeys.values()).map((a) => a.promise);
          await Promise.allSettled(pending);
          if (this.queuedByKey.size > 0) {
            await new Promise((r) => setTimeout(r, 5));
          }
        }

        this.applyInvalidations(options.invalidatePrefixes);
        let resolveBarrier!: () => void;
        const barrierDone = new Promise<void>((r) => {
          resolveBarrier = r;
        });
        this.activeBarrierPromise = barrierDone;
        this.emit();

        try {
          const result = await this.executeWithRetry(operation, maxRetries);
          this.clearFailedKey(key);
          this.lastSavedAt = new Date().toISOString();
          this.lastSavedScope = scope;
          if (this.failedOperations.size === 0) {
            this.lastError = null;
          }
          return result;
        } catch (err) {
          const errMsg = getReadableErrorMessage(err, `Failed to save ${scope}.`);
          this.lastError = errMsg;
          this.failedOperations.set(key, {
            key,
            scope,
            operation,
            coalesce: false,
            invalidatePrefixes: options.invalidatePrefixes,
            errorMessage: errMsg,
          });
          recordDiagnosticError({
            code: isQuotaExceededError(err) ? 'REV-IDB-004' : 'REV-IDB-003',
            module: 'IndexedDB',
            operation: `Commit ${scope} write`,
            error: err,
          });
          throw err;
        } finally {
          this.activeBarrierPromise = null;
          resolveBarrier();
          this.emit();
        }
      };

      const nextBarrier = this.barrierChain.then(runBarrier, runBarrier);
      this.barrierChain = nextBarrier.then(
        () => undefined,
        () => undefined
      );
      return nextBarrier;
    }

    // Wait for any active global barrier before queuing normal writes
    if (this.activeBarrierPromise) {
      await this.activeBarrierPromise.catch(() => {});
    }

    const activeForKey = this.activeKeys.get(key);
    const queueList = this.queuedByKey.get(key);
    const lastQueued = queueList && queueList.length > 0 ? queueList[queueList.length - 1] : undefined;

    // Prevent duplicate writes when identical fingerprint is already committed/in-flight/queued
    if (fingerprint !== undefined) {
      if (!activeForKey && !lastQueued && this.committedFingerprints.get(key) === fingerprint) {
        this.clearFailedKey(key);
        return undefined as T;
      }
      if (lastQueued && lastQueued.fingerprint === fingerprint) {
        return new Promise<T>((resolve, reject) => {
          lastQueued.waiters.push({ resolve, reject });
        });
      }
      if (!lastQueued && activeForKey && activeForKey.fingerprint === fingerprint) {
        return activeForKey.promise as Promise<T>;
      }
    }

    // If coalescing and the tail queued entry for this key also allows coalescing,
    // replace its payload with the latest write so intermediate stale states are skipped
    if (coalesce && lastQueued && lastQueued.coalesce) {
      lastQueued.scope = scope;
      lastQueued.operation = operation;
      lastQueued.fingerprint = fingerprint;
      lastQueued.maxRetries = maxRetries;
      lastQueued.invalidatePrefixes = options.invalidatePrefixes;
      return new Promise<T>((resolve, reject) => {
        lastQueued.waiters.push({ resolve, reject });
      });
    }

    // If key currently has an active transaction, queue behind it
    if (activeForKey) {
      return new Promise<T>((resolve, reject) => {
        const entry: QueuedEntry<T> = {
          key,
          scope,
          operation,
          fingerprint,
          coalesce,
          maxRetries,
          invalidatePrefixes: options.invalidatePrefixes,
          waiters: [{ resolve, reject }],
        };
        const list = this.queuedByKey.get(key) || [];
        list.push(entry);
        this.queuedByKey.set(key, list);
        this.emit();
      });
    }

    // Start processing immediately for this key and drain any subsequent queued items
    return new Promise<T>((resolve, reject) => {
      const initialEntry: QueuedEntry<T> = {
        key,
        scope,
        operation,
        fingerprint,
        coalesce,
        maxRetries,
        invalidatePrefixes: options.invalidatePrefixes,
        waiters: [{ resolve, reject }],
      };
      void this.runKeyLoop(key, initialEntry);
    });
  }

  private async runKeyLoop<T>(key: string, initialEntry: QueuedEntry<T>): Promise<void> {
    let current: QueuedEntry<any> | undefined = initialEntry;

    while (current) {
      const entry = current;
      this.applyInvalidations(entry.invalidatePrefixes);

      let resolveEntry!: (val: unknown) => void;
      let rejectEntry!: (err: unknown) => void;
      const entryPromise = new Promise<unknown>((res, rej) => {
        resolveEntry = res;
        rejectEntry = rej;
      });
      // Prevent unhandled rejection if caller doesn't attach directly to activeKeys.promise
      entryPromise.catch(() => {});

      this.activeKeys.set(key, {
        scope: entry.scope,
        fingerprint: entry.fingerprint,
        promise: entryPromise,
      });
      this.emit();

      try {
        const result = await this.executeWithRetry(entry.operation, entry.maxRetries);

        if (entry.fingerprint !== undefined) {
          this.committedFingerprints.set(key, entry.fingerprint);
        } else {
          this.committedFingerprints.delete(key);
        }

        this.clearFailedKey(key);
        this.lastSavedAt = new Date().toISOString();
        this.lastSavedScope = entry.scope;
        if (this.failedOperations.size === 0) {
          this.lastError = null;
        }

        resolveEntry(result);
        entry.waiters.forEach((w) => w.resolve(result));
      } catch (err) {
        const errMsg = getReadableErrorMessage(err, `Failed to save ${entry.scope}.`);
        this.committedFingerprints.delete(key);
        this.lastError = errMsg;
        this.failedOperations.set(key, {
          key,
          scope: entry.scope,
          operation: entry.operation,
          fingerprint: entry.fingerprint,
          coalesce: entry.coalesce,
          invalidatePrefixes: entry.invalidatePrefixes,
          errorMessage: errMsg,
        });
        recordDiagnosticError({
          code: isQuotaExceededError(err) ? 'REV-IDB-004' : 'REV-IDB-003',
          module: 'IndexedDB',
          operation: `Commit ${entry.scope} write`,
          error: err,
        });
        rejectEntry(err);
        entry.waiters.forEach((w) => w.reject(err));
      } finally {
        this.activeKeys.delete(key);
      }

      const list = this.queuedByKey.get(key);
      if (list && list.length > 0) {
        const nextItem = list.shift();
        if (list.length === 0) {
          this.queuedByKey.delete(key);
        }
        current = nextItem;
      } else {
        this.queuedByKey.delete(key);
        current = undefined;
        this.emit();
      }
    }
  }

  async retryFailed(): Promise<boolean> {
    const pendingFailures = Array.from(this.failedOperations.values()).filter(
      (f) => !f.key.startsWith('pref:')
    );
    if (pendingFailures.length === 0) {
      this.failedOperations.clear();
      this.lastError = null;
      this.emit();
      return true;
    }

    let allSucceeded = true;
    for (const rec of pendingFailures) {
      try {
        await this.enqueue(rec.key, rec.scope, rec.operation, {
          fingerprint: rec.fingerprint,
          coalesce: rec.coalesce,
          invalidatePrefixes: rec.invalidatePrefixes,
        });
      } catch {
        allSucceeded = false;
      }
    }
    return allSucceeded;
  }
}

export const autoSaveEngine = new AutoSaveEngine();
