import { ReadingSession, StreakFreezeState } from '../types';

export const STREAK_MIN_SECONDS = 120; // 2 minutes minimum daily app activity
const APP_USAGE_STORAGE_KEY = 'reverie_daily_app_usage_v1';
const STREAK_FREEZE_STORAGE_KEY = 'reverie_streak_freeze_v1';
const WEEKEND_NOTIF_SEEN_KEY = 'reverie_weekend_spin_notified_v1';

export const DEFAULT_STREAK_FREEZE_STATE: StreakFreezeState = {
  tokens: 0,
  frozenDates: [],
  claimedSpinDates: [],
  spinHistory: [],
};

/**
 * Formats a Date into local YYYY-MM-DD so calendar days and midnight boundaries
 * always align with the reader's local device clock.
 */
export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses a YYYY-MM-DD string safely into a local midnight Date.
 */
export function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

/**
 * Shifts a YYYY-MM-DD local date key by a signed day delta.
 */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const d = parseLocalDateKey(dateKey);
  d.setDate(d.getDate() + deltaDays);
  return toLocalDateKey(d);
}

/**
 * Returns true on Saturdays (6) and Sundays (0) in the reader's local timezone.
 */
export function isWeekendDate(date: Date = new Date()): boolean {
  const day = date.getDay();
  return day === 0 || day === 6;
}

function parseNonNegativeInt(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.floor(parsed);
    }
  }
  return null;
}

export function sanitizeDailyAppUsageMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const sanitized: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k)) {
      const secs = parseNonNegativeInt(v);
      if (secs !== null) {
        sanitized[k] = secs;
      }
    }
  }
  return sanitized;
}

export function mergeDailyAppUsageMaps(
  current: Record<string, number>,
  incoming: Record<string, number>
): Record<string, number> {
  const merged: Record<string, number> = sanitizeDailyAppUsageMap(current);
  const safeIncoming = sanitizeDailyAppUsageMap(incoming);
  for (const [dateKey, secs] of Object.entries(safeIncoming)) {
    merged[dateKey] = Math.max(merged[dateKey] || 0, secs);
  }
  return merged;
}

export function sanitizeStreakFreezeState(raw: unknown): StreakFreezeState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_STREAK_FREEZE_STATE };
  }
  const obj = raw as Record<string, unknown>;
  const tokens =
    parseNonNegativeInt(obj.tokens) ??
    parseNonNegativeInt(obj.freezeTokens) ??
    parseNonNegativeInt(obj.streakFreezeTokens) ??
    parseNonNegativeInt(obj.cards) ??
    0;

  const isDateKey = (v: unknown): v is string =>
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

  const frozenDates = Array.isArray(obj.frozenDates)
    ? Array.from(new Set(obj.frozenDates.filter(isDateKey))).sort()
    : [];

  const claimedSpinDates = Array.isArray(obj.claimedSpinDates)
    ? Array.from(new Set(obj.claimedSpinDates.filter(isDateKey))).sort()
    : [];

  const rawSpinHistory = Array.isArray(obj.spinHistory)
    ? obj.spinHistory
        .filter((item): item is StreakFreezeState['spinHistory'][number] => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
          const rec = item as Record<string, unknown>;
          const reward = parseNonNegativeInt(rec.rewardTokens);
          const hasValidReward = reward !== null && reward > 0;
          const hasValidDateType = rec.date === undefined || typeof rec.date === 'string';
          const hasValidWonAtType = rec.wonAt === undefined || typeof rec.wonAt === 'string';
          return hasValidReward && hasValidDateType && hasValidWonAtType;
        })
        .map((item) => ({
          ...item,
          rewardTokens: parseNonNegativeInt((item as unknown as Record<string, unknown>).rewardTokens) || 1,
        }))
    : [];

  const spinHistory = mergeSpinHistoryEntries([], rawSpinHistory, 30);

  const updatedAt =
    typeof obj.updatedAt === 'string' &&
    obj.updatedAt.trim() &&
    Number.isFinite(Date.parse(obj.updatedAt.trim()))
      ? obj.updatedAt.trim()
      : undefined;

  return {
    tokens,
    frozenDates,
    claimedSpinDates,
    spinHistory,
    ...(updatedAt ? { updatedAt } : {}),
  };
}

function canonicalizeSpinRecord(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalizeSpinRecord(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalizeSpinRecord(obj[k])}`)
    .join(',')}}`;
}

function parseSpinRecordTimestampMs(rec: { date?: unknown; wonAt?: unknown }): number {
  if (typeof rec.wonAt === 'string' && rec.wonAt.trim()) {
    const wonTs = Date.parse(rec.wonAt.trim());
    if (Number.isFinite(wonTs) && wonTs > 0) return wonTs;
  }
  if (typeof rec.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.date.trim())) {
    const dateTs = Date.parse(`${rec.date.trim()}T00:00:00.000Z`);
    if (Number.isFinite(dateTs) && dateTs > 0) return dateTs;
  }
  if (typeof rec.date === 'string' && rec.date.trim()) {
    const fallbackTs = Date.parse(rec.date.trim());
    if (Number.isFinite(fallbackTs) && fallbackTs > 0) return fallbackTs;
  }
  return 0;
}

/**
 * Deterministically and idempotently merges `spinHistory` arrays:
 * - Uses `${rec.date}:${rec.wonAt}` whenever both fields are non-empty.
 * - Falls back conservatively to canonical record content + occurrence index when
 *   either identity field is missing so unrelated records are preserved.
 * - Preserves all original fields of retained entries.
 * - Sorts chronologically ascending and applies the 30-entry limit AFTER deduplication.
 */
export function mergeSpinHistoryEntries<
  T extends { date?: string; rewardTokens: number; wonAt?: string }
>(currentHistory: readonly T[], incomingHistory: readonly T[], maxEntries: number = 30): T[] {
  const deduped = new Map<string, { record: T; order: number }>();
  let sequence = 0;

  const appendList = (list: readonly T[]) => {
    const missingIdOccurrences = new Map<string, number>();

    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;

      const dateStr = typeof item.date === 'string' ? item.date.trim() : '';
      const wonAtStr = typeof item.wonAt === 'string' ? item.wonAt.trim() : '';

      let key: string;
      if (dateStr && wonAtStr) {
        key = `${dateStr}:${wonAtStr}`;
      } else {
        const canonical = canonicalizeSpinRecord(item);
        const occ = missingIdOccurrences.get(canonical) ?? 0;
        missingIdOccurrences.set(canonical, occ + 1);
        key = `__missing_id__:${canonical}#${occ}`;
      }

      if (!deduped.has(key)) {
        deduped.set(key, { record: { ...item }, order: sequence++ });
      }
    }
  };

  appendList(currentHistory);
  appendList(incomingHistory);

  const sorted = Array.from(deduped.values())
    .sort((a, b) => {
      const tsA = parseSpinRecordTimestampMs(a.record);
      const tsB = parseSpinRecordTimestampMs(b.record);
      if (tsA !== tsB) return tsA - tsB;

      const wonA = typeof a.record.wonAt === 'string' ? a.record.wonAt : '';
      const wonB = typeof b.record.wonAt === 'string' ? b.record.wonAt : '';
      const wonCmp = wonA.localeCompare(wonB);
      if (wonCmp !== 0) return wonCmp;

      const dateA = typeof a.record.date === 'string' ? a.record.date : '';
      const dateB = typeof b.record.date === 'string' ? b.record.date : '';
      const dateCmp = dateA.localeCompare(dateB);
      if (dateCmp !== 0) return dateCmp;

      return a.order - b.order;
    })
    .map((entry) => entry.record);

  if (maxEntries <= 0) return [];
  return sorted.slice(-maxEntries);
}

function getStreakFreezeTimestampMs(state: StreakFreezeState): number {
  let latest = 0;
  if (typeof state.updatedAt === 'string' && state.updatedAt.trim()) {
    const uTs = Date.parse(state.updatedAt.trim());
    if (Number.isFinite(uTs) && uTs > latest) latest = uTs;
  }
  for (const rec of state.spinHistory || []) {
    const ts = parseSpinRecordTimestampMs(rec);
    if (ts > latest) latest = ts;
  }
  for (const dateKey of [...(state.frozenDates || []), ...(state.claimedSpinDates || [])]) {
    if (typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      const ts = Date.parse(`${dateKey}T00:00:00.000Z`);
      if (Number.isFinite(ts) && ts > latest) latest = ts;
    }
  }
  return latest;
}

/**
 * Idempotently merges StreakFreezeState while protecting both backed-up Freeze cards
 * and newer local state. A local balance only overrides a higher incoming backup balance
 * when local usage actually froze additional missed days after the backup snapshot.
 */
export function mergeStreakFreezeStates(
  current: StreakFreezeState,
  incoming: StreakFreezeState
): StreakFreezeState {
  const safeCurrent = sanitizeStreakFreezeState(current);
  const safeIncoming = sanitizeStreakFreezeState(incoming);

  const isCurrentEmpty =
    safeCurrent.tokens === 0 &&
    safeCurrent.frozenDates.length === 0 &&
    safeCurrent.claimedSpinDates.length === 0 &&
    safeCurrent.spinHistory.length === 0;

  const currentTs = getStreakFreezeTimestampMs(safeCurrent);
  const incomingTs = getStreakFreezeTimestampMs(safeIncoming);

  const incomingFrozenSet = new Set(safeIncoming.frozenDates);
  const currentFrozenSet = new Set(safeCurrent.frozenDates);
  const localExtraFrozen = safeCurrent.frozenDates.filter((d) => !incomingFrozenSet.has(d)).length;
  const incomingExtraFrozen = safeIncoming.frozenDates.filter((d) => !currentFrozenSet.has(d)).length;

  let tokens: number;
  if (isCurrentEmpty) {
    tokens = safeIncoming.tokens;
  } else if (incomingTs > currentTs) {
    // Incoming backup is strictly newer: use incoming unless user spent tokens locally afterward
    // or wait — if incoming ALSO didn't spend tokens compared to current, never drop tokens accidentally
    tokens =
      incomingExtraFrozen > 0
        ? safeIncoming.tokens
        : Math.max(safeIncoming.tokens, safeCurrent.tokens);
  } else if (currentTs > incomingTs) {
    // Current local state has newer activity: only accept a lower local balance if tokens were actually spent
    tokens =
      localExtraFrozen > 0
        ? safeCurrent.tokens
        : Math.max(safeCurrent.tokens, safeIncoming.tokens);
  } else {
    // Equal or missing timestamps: deterministically retain the higher token balance
    tokens = Math.max(safeCurrent.tokens, safeIncoming.tokens);
  }

  const updatedAt =
    incomingTs > currentTs
      ? safeIncoming.updatedAt || safeCurrent.updatedAt
      : safeCurrent.updatedAt || safeIncoming.updatedAt;

  return {
    tokens,
    frozenDates: Array.from(
      new Set([...safeCurrent.frozenDates, ...safeIncoming.frozenDates])
    ).sort(),
    claimedSpinDates: Array.from(
      new Set([...safeCurrent.claimedSpinDates, ...safeIncoming.claimedSpinDates])
    ).sort(),
    spinHistory: mergeSpinHistoryEntries(safeCurrent.spinHistory, safeIncoming.spinHistory, 30),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

export function loadStreakFreezeState(): StreakFreezeState {
  if (typeof window === 'undefined') return { ...DEFAULT_STREAK_FREEZE_STATE };
  try {
    const raw = window.localStorage.getItem(STREAK_FREEZE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STREAK_FREEZE_STATE };
    return sanitizeStreakFreezeState(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_STREAK_FREEZE_STATE };
  }
}

export function saveStreakFreezeState(state: StreakFreezeState): boolean {
  if (typeof window === 'undefined') return true;
  try {
    window.localStorage.setItem(
      STREAK_FREEZE_STORAGE_KEY,
      JSON.stringify(sanitizeStreakFreezeState(state))
    );
    return true;
  } catch {
    return false;
  }
}

export function clearStreakFreezeState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STREAK_FREEZE_STORAGE_KEY);
    window.localStorage.removeItem(WEEKEND_NOTIF_SEEN_KEY);
  } catch {
    // Ignore
  }
}

export function hasUnclaimedWeekendSpin(
  state: StreakFreezeState,
  date: Date = new Date()
): boolean {
  if (!isWeekendDate(date)) return false;
  const dateKey = toLocalDateKey(date);
  return !state.claimedSpinDates.includes(dateKey);
}

export function hasSeenWeekendSpinNotification(dateKey: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(WEEKEND_NOTIF_SEEN_KEY) === dateKey;
  } catch {
    return false;
  }
}

export function markWeekendSpinNotificationSeen(dateKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WEEKEND_NOTIF_SEEN_KEY, dateKey);
  } catch {
    // Ignore
  }
}

/**
 * Reads persisted daily foreground app-usage seconds from localStorage safely.
 */
export function loadDailyAppUsage(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(APP_USAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const sanitized: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        sanitized[k] = Math.floor(v);
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

/**
 * Persists daily foreground app-usage seconds safely to localStorage.
 */
export function saveDailyAppUsage(usage: Record<string, number>): boolean {
  if (typeof window === 'undefined') return true;
  try {
    window.localStorage.setItem(APP_USAGE_STORAGE_KEY, JSON.stringify(usage));
    return true;
  } catch {
    return false;
  }
}

export function clearDailyAppUsage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(APP_USAGE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Resolves a ReadingSession to its local YYYY-MM-DD date key.
 */
export function getSessionDateKey(session: ReadingSession): string {
  if (session.startTime) {
    const parsed = new Date(session.startTime);
    if (!Number.isNaN(parsed.getTime())) {
      return toLocalDateKey(parsed);
    }
  }
  if (session.date && /^\d{4}-\d{2}-\d{2}$/.test(session.date)) {
    return session.date;
  }
  return toLocalDateKey(new Date());
}

/**
 * Combines live app-usage seconds with recorded ReadingSession seconds per date key.
 * Uses Math.max per date so ReadingRoom time isn't double-counted while historical
 * or seeded sessions still credit full reading duration accurately.
 */
export function buildDailyActivityMap(
  sessions: ReadingSession[],
  appUsageByDate: Record<string, number> = {}
): Record<string, number> {
  const sessionSecondsByDate: Record<string, number> = {};
  for (const s of sessions) {
    const key = getSessionDateKey(s);
    const dur = Math.max(0, Math.round(s.durationSeconds || 0));
    sessionSecondsByDate[key] = (sessionSecondsByDate[key] || 0) + dur;
  }

  const combined: Record<string, number> = {};
  const allKeys = new Set([
    ...Object.keys(appUsageByDate),
    ...Object.keys(sessionSecondsByDate),
  ]);

  allKeys.forEach((key) => {
    const secs = Math.max(
      Math.floor(appUsageByDate[key] || 0),
      Math.floor(sessionSecondsByDate[key] || 0)
    );
    if (secs > 0) {
      combined[key] = secs;
    }
  });

  return combined;
}

export function isDayStreakQualified(
  dateKey: string,
  activitySecondsByDate: Record<string, number>,
  minSeconds: number = STREAK_MIN_SECONDS,
  frozenDates?: Iterable<string>
): boolean {
  if ((activitySecondsByDate[dateKey] || 0) >= minSeconds) {
    return true;
  }
  if (frozenDates) {
    const frozenSet = frozenDates instanceof Set ? frozenDates : new Set(frozenDates);
    if (frozenSet.has(dateKey)) return true;
  }
  return false;
}

/**
 * Computes current active consecutive streak using the >= 2 minute (120s) rule
 * or frozen Streak Freeze days. Gracefully preserves an active yesterday streak
 * while today is still in progress.
 */
export function computeActiveStreak(
  activitySecondsByDate: Record<string, number>,
  todayKey: string = toLocalDateKey(new Date()),
  minSeconds: number = STREAK_MIN_SECONDS,
  frozenDates?: Iterable<string>
): number {
  const frozenSet = frozenDates
    ? frozenDates instanceof Set
      ? frozenDates
      : new Set(frozenDates)
    : undefined;

  const todayQualified = isDayStreakQualified(todayKey, activitySecondsByDate, minSeconds, frozenSet);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const yesterdayQualified = isDayStreakQualified(
    yesterdayKey,
    activitySecondsByDate,
    minSeconds,
    frozenSet
  );

  if (!todayQualified && !yesterdayQualified) {
    return 0;
  }

  let cursor = todayQualified ? todayKey : yesterdayKey;
  let streak = 0;

  while (isDayStreakQualified(cursor, activitySecondsByDate, minSeconds, frozenSet)) {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  return streak;
}

/**
 * Formats seconds nicely for calendar tooltips / progress status.
 */
export function formatActiveDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) {
    return `${safe}s`;
  }
  const mins = Math.floor(safe / 60);
  const remSecs = safe % 60;
  if (mins < 5 && remSecs > 0) {
    return `${mins}m ${remSecs}s`;
  }
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  }
  return `${mins} min${mins === 1 ? '' : 's'}`;
}

