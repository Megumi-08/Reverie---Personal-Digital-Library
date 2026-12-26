export const MINUTE_GOAL_PRESETS = [15, 30, 45, 60] as const;
export const PAGE_GOAL_PRESETS = [5, 15, 45, 60] as const;

export function getGoalPresets(type: 'minutes' | 'pages'): readonly number[] {
  return type === 'minutes' ? MINUTE_GOAL_PRESETS : PAGE_GOAL_PRESETS;
}

export function isPresetGoalTarget(type: 'minutes' | 'pages', target: number): boolean {
  return getGoalPresets(type).includes(target);
}

/**
 * Formats minutes as compact label (`45 m`, `60 m`, `1h 30m`, `2h`).
 * Counts in minutes up to 60 m, and switches to hours & minutes after 60 m.
 */
export function formatGoalMinutesCompact(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe <= 60) {
    return `${safe} m`;
  }
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

/**
 * Formats minutes for short progress sentences (`45 mins`, `1h 30m`, `2h`).
 */
export function formatGoalMinutesShortUnit(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe <= 60) {
    return `${safe} ${safe === 1 ? 'min' : 'mins'}`;
  }
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

/**
 * Formats minutes verbosely (`30 minutes`, `60 minutes`, `1 hr 30 mins`, `2 hrs`).
 * Counts in minutes up to 60 m, and switches to hours & minutes after 60 m.
 */
export function formatGoalMinutesVerbose(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe <= 60) {
    return `${safe} ${safe === 1 ? 'minute' : 'minutes'}`;
  }
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  const hrLabel = hrs === 1 ? '1 hr' : `${hrs} hrs`;
  if (rem === 0) return hrLabel;
  const minLabel = rem === 1 ? '1 min' : `${rem} mins`;
  return `${hrLabel} ${minLabel}`;
}

export function formatGoalTargetValue(type: 'minutes' | 'pages', target: number): string {
  const safe = Math.max(1, Math.round(target));
  if (type === 'pages') {
    return `${safe} ${safe === 1 ? 'page' : 'pages'}`;
  }
  return formatGoalMinutesVerbose(safe);
}

export function formatDailyGoalProgressHeading(
  type: 'minutes' | 'pages',
  current: number,
  target: number
): string {
  const safeCurrent = Math.max(0, Math.round(current));
  const safeTarget = Math.max(1, Math.round(target));

  if (type === 'pages') {
    return `${safeCurrent} of ${safeTarget} ${safeTarget === 1 ? 'page' : 'pages'} read`;
  }

  if (safeTarget <= 60 && safeCurrent <= 60) {
    return `${safeCurrent} of ${safeTarget} ${safeTarget === 1 ? 'minute' : 'minutes'} read`;
  }

  return `${formatGoalMinutesShortUnit(safeCurrent)} of ${formatGoalMinutesShortUnit(safeTarget)} read`;
}

export function formatDailyGoalRemainingText(
  type: 'minutes' | 'pages',
  remaining: number
): string {
  const safe = Math.max(0, Math.round(remaining));
  if (type === 'pages') {
    return `${safe} ${safe === 1 ? 'page' : 'pages'} left to hit goal.`;
  }
  if (safe <= 60) {
    return `${safe} ${safe === 1 ? 'min' : 'mins'} left to hit goal.`;
  }
  return `${formatGoalMinutesShortUnit(safe)} left to hit goal.`;
}
