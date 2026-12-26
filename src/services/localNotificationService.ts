import type { DailyGoal, NotificationSettings } from '../types';
import { safeStorageGet, safeStorageSet } from '../utils/safeBrowser';
import { toLocalDateKey } from '../utils/streakTracker';

export type BrowserNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export type LocalNotificationKind = 'daily-reminder' | 'evening-goal-nudge';

export interface LocalNotificationTriggerPayload {
  kind: LocalNotificationKind;
  title: string;
  body: string;
  tag: string;
}

interface PersistedNotificationState {
  lastDailyReminderDate?: string;
  lastEveningNudgeDate?: string;
}

const NOTIFICATION_STATE_STORAGE_KEY = 'reverie_notification_state_v1';

export const DEFAULT_LOCAL_NOTIFICATION_SETTINGS: NotificationSettings = {
  dailyReminderEnabled: false,
  dailyReminderTime: '20:00',
  eveningGoalNudgeEnabled: true,
  eveningGoalNudgeTime: '20:30',
  useBrowserNotifications: true,
  useInAppNotifications: true,
};

export function normalizeTimeHHMM(raw: unknown, fallback: string): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(trimmed)) {
      return trimmed;
    }
  }
  return fallback;
}

export function parseTimeHHMM(hhmm: string): { hours: number; minutes: number } {
  const safe = normalizeTimeHHMM(hhmm, '20:00');
  const [hStr, mStr] = safe.split(':');
  return {
    hours: Number.parseInt(hStr, 10),
    minutes: Number.parseInt(mStr, 10),
  };
}

export function formatTime12h(hhmm: string): string {
  const { hours, minutes } = parseTimeHHMM(hhmm);
  const period = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  const mm = String(minutes).padStart(2, '0');
  return `${h12}:${mm} ${period}`;
}

export function isCurrentTimeAtOrPast(hhmm: string, now: Date = new Date()): boolean {
  const { hours, minutes } = parseTimeHHMM(hhmm);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const targetMinutes = hours * 60 + minutes;
  return currentMinutes >= targetMinutes;
}

export function getMsUntilNextOccurrence(
  hhmm: string,
  alreadyHandledToday: boolean,
  now: Date = new Date()
): number {
  const { hours, minutes } = parseTimeHHMM(hhmm);
  const target = new Date(now);
  target.setHours(hours, minutes, 0, 20);

  if (alreadyHandledToday || target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  // Clamp to safe setTimeout range (max 24.8 days, here always <= 48h)
  return Math.max(250, target.getTime() - now.getTime());
}

function loadPersistedNotificationState(): PersistedNotificationState {
  try {
    const raw = safeStorageGet('local', NOTIFICATION_STATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      lastDailyReminderDate:
        typeof parsed.lastDailyReminderDate === 'string' ? parsed.lastDailyReminderDate : undefined,
      lastEveningNudgeDate:
        typeof parsed.lastEveningNudgeDate === 'string' ? parsed.lastEveningNudgeDate : undefined,
    };
  } catch {
    return {};
  }
}

function savePersistedNotificationState(state: PersistedNotificationState): void {
  safeStorageSet('local', NOTIFICATION_STATE_STORAGE_KEY, JSON.stringify(state));
}

export function hasNotificationFiredToday(
  kind: LocalNotificationKind,
  todayKey: string = toLocalDateKey(new Date())
): boolean {
  const state = loadPersistedNotificationState();
  return kind === 'daily-reminder'
    ? state.lastDailyReminderDate === todayKey
    : state.lastEveningNudgeDate === todayKey;
}

export function markNotificationHandledToday(
  kind: LocalNotificationKind,
  todayKey: string = toLocalDateKey(new Date())
): void {
  const state = loadPersistedNotificationState();
  if (kind === 'daily-reminder') {
    state.lastDailyReminderDate = todayKey;
  } else {
    state.lastEveningNudgeDate = todayKey;
  }
  savePersistedNotificationState(state);
}

/**
 * Keeps same-day trigger tracking accurate when the user edits reminder times or toggles in Settings:
 * - If the newly selected time is STILL IN THE FUTURE today, clear today's handled flag so it triggers today.
 * - If the newly selected time has ALREADY PASSED today, mark today as handled so enabling/editing
 *   at night does not immediately burst-fire a past-due reminder — it schedules cleanly for tomorrow.
 */
export function syncNotificationStateOnPreferenceChange(
  kind: LocalNotificationKind,
  enabled: boolean,
  hhmm: string,
  now: Date = new Date()
): 'today' | 'tomorrow' | 'paused' {
  if (!enabled) return 'paused';
  const todayKey = toLocalDateKey(now);
  const state = loadPersistedNotificationState();
  const alreadyPast = isCurrentTimeAtOrPast(hhmm, now);

  if (kind === 'daily-reminder') {
    state.lastDailyReminderDate = alreadyPast ? todayKey : undefined;
  } else {
    state.lastEveningNudgeDate = alreadyPast ? todayKey : undefined;
  }
  savePersistedNotificationState(state);
  return alreadyPast ? 'tomorrow' : 'today';
}

export function isNotificationsApiSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
  if (!isNotificationsApiSupported()) return 'unsupported';
  try {
    const perm = window.Notification.permission;
    if (perm === 'granted' || perm === 'denied' || perm === 'default') {
      return perm;
    }
    return 'default';
  } catch {
    return 'unsupported';
  }
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (!isNotificationsApiSupported()) return 'unsupported';
  try {
    const current = getBrowserNotificationPermission();
    if (current === 'granted' || current === 'denied') {
      return current;
    }
    const result = await new Promise<NotificationPermission>((resolve) => {
      try {
        const maybePromise = window.Notification.requestPermission((legacyResult) => {
          resolve(legacyResult);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve).catch(() => resolve('denied'));
        }
      } catch {
        resolve('denied');
      }
    });
    if (result === 'granted' || result === 'denied' || result === 'default') {
      return result;
    }
    return getBrowserNotificationPermission();
  } catch {
    return getBrowserNotificationPermission();
  }
}

export interface BrowserNotificationDeliverResult {
  ok: boolean;
  via?: 'service-worker' | 'window-notification';
  reason?: string;
}

/**
 * Triggers a native browser/OS notification safely across Desktop browsers and installed Android/iOS PWAs.
 * Uses ServiceWorkerRegistration.showNotification first because Android Chrome/Brave PWAs reject `new Notification()`.
 */
export async function deliverBrowserNotification(payload: {
  title: string;
  body: string;
  tag: string;
  data?: Record<string, unknown>;
}): Promise<BrowserNotificationDeliverResult> {
  const perm = getBrowserNotificationPermission();
  if (perm === 'unsupported') {
    return { ok: false, reason: 'Notifications API is not supported in this browser.' };
  }
  if (perm !== 'granted') {
    return {
      ok: false,
      reason:
        perm === 'denied'
          ? 'System notifications are blocked in browser settings.'
          : 'System notification permission has not been granted yet.',
    };
  }

  const options: NotificationOptions = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag,
    data: {
      url: '/',
      ...(payload.data || {}),
    },
  };

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registration = await Promise.race([
        navigator.serviceWorker.getRegistration(),
        new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 1000)),
      ]);

      const activeReg =
        registration && (registration.active || registration.waiting || registration.installing)
          ? registration
          : await Promise.race([
              navigator.serviceWorker.ready,
              new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 1200)),
            ]);

      if (activeReg && typeof activeReg.showNotification === 'function') {
        await activeReg.showNotification(payload.title, options);
        return { ok: true, via: 'service-worker' };
      }
    } catch {
      // Fall through to window.Notification fallback on desktop browsers
    }
  }

  try {
    const notification = new window.Notification(payload.title, options);
    notification.onclick = () => {
      try {
        window.focus();
        notification.close();
      } catch {
        // Ignore
      }
    };
    return { ok: true, via: 'window-notification' };
  } catch (err) {
    return {
      ok: false,
      reason:
        err instanceof Error
          ? err.message
          : 'This browser requires an active installed PWA service worker for system notifications.',
    };
  }
}

export interface EvaluateLocalNotificationsInput {
  notificationSettings?: NotificationSettings;
  dailyGoal: DailyGoal;
  todayMinutes: number;
  todayPages: number;
  currentStreak: number;
  isReadingActive: boolean;
  recentBookTitle?: string;
  now?: Date;
}

/**
 * Evaluates whether Daily Reading Reminder or Evening Daily Goal Nudge should fire right now.
 * Marks fired reminders in localStorage so each notification delivers at most once per local calendar day.
 */
export function evaluateDueLocalNotifications(
  input: EvaluateLocalNotificationsInput
): LocalNotificationTriggerPayload[] {
  const now = input.now ?? new Date();
  const todayKey = toLocalDateKey(now);
  const cfg: NotificationSettings = {
    ...DEFAULT_LOCAL_NOTIFICATION_SETTINGS,
    ...(input.notificationSettings || {}),
  };

  const triggered: LocalNotificationTriggerPayload[] = [];
  const state = loadPersistedNotificationState();
  let stateDirty = false;

  // 1. Scheduled Daily Reading Reminder
  if (cfg.dailyReminderEnabled) {
    const reminderTime = normalizeTimeHHMM(
      cfg.dailyReminderTime,
      DEFAULT_LOCAL_NOTIFICATION_SETTINGS.dailyReminderTime
    );
    if (state.lastDailyReminderDate !== todayKey && isCurrentTimeAtOrPast(reminderTime, now)) {
      state.lastDailyReminderDate = todayKey;
      stateDirty = true;
      triggered.push({
        kind: 'daily-reminder',
        title: 'Time for your daily reading',
        body: input.recentBookTitle
          ? `Open "${input.recentBookTitle}" in REVERIE — even a few quiet pages keep your habit alive.`
          : 'Open REVERIE for a calm reading session today.',
        tag: `reverie-daily-reminder-${todayKey}`,
      });
    }
  }

  // 2. Evening Daily Goal Nudge (only if daily goal is active and not yet reached by evening cutoff)
  if (cfg.eveningGoalNudgeEnabled && input.dailyGoal.enabled) {
    const nudgeTime = normalizeTimeHHMM(
      cfg.eveningGoalNudgeTime,
      DEFAULT_LOCAL_NOTIFICATION_SETTINGS.eveningGoalNudgeTime
    );
    const currentProgress = input.dailyGoal.type === 'minutes' ? input.todayMinutes : input.todayPages;
    const goalTarget = Math.max(1, input.dailyGoal.target || 1);

    if (currentProgress >= goalTarget) {
      // Goal is already satisfied for today — mark handled quietly so we never nudge unnecessarily
      if (state.lastEveningNudgeDate !== todayKey) {
        state.lastEveningNudgeDate = todayKey;
        stateDirty = true;
      }
    } else if (
      !input.isReadingActive &&
      state.lastEveningNudgeDate !== todayKey &&
      isCurrentTimeAtOrPast(nudgeTime, now)
    ) {
      state.lastEveningNudgeDate = todayKey;
      stateDirty = true;

      const remaining = Math.max(1, goalTarget - currentProgress);
      const unitLabel =
        input.dailyGoal.type === 'minutes'
          ? remaining === 1
            ? 'minute'
            : 'minutes'
          : remaining === 1
          ? 'page'
          : 'pages';
      const goalUnitPlural = input.dailyGoal.type === 'minutes' ? 'minutes' : 'pages';
      const streakNote =
        input.currentStreak > 0 ? ` Keep your ${input.currentStreak}-day streak going!` : '';

      triggered.push({
        kind: 'evening-goal-nudge',
        title: 'Evening reading goal nudge',
        body: `You've read ${currentProgress} of ${goalTarget} ${goalUnitPlural} today — ${remaining} ${unitLabel} left to hit your daily goal.${streakNote}`,
        tag: `reverie-evening-nudge-${todayKey}`,
      });
    }
  }

  if (stateDirty) {
    savePersistedNotificationState(state);
  }

  return triggered;
}
