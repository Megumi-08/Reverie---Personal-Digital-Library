export type HapticPattern = 'tap' | 'success' | 'unlock' | 'celebration';

const HAPTIC_PATTERNS: Record<HapticPattern, number | number[]> = {
  tap: 10,
  success: [14, 34, 24],
  unlock: [14, 30, 22, 30, 40],
  celebration: [18, 42, 28, 42, 48],
};

/**
 * Triggers safe, progressive haptic vibration where supported by the browser/device.
 * Always fails silently on unsupported platforms (e.g. desktop Safari, iOS Safari).
 */
export function triggerHapticFeedback(pattern: HapticPattern = 'tap'): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  try {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return false;
    }

    if (typeof navigator.vibrate === 'function') {
      return navigator.vibrate(HAPTIC_PATTERNS[pattern]);
    }
  } catch {
    // Ignore vibration permission or platform errors
  }

  return false;
}
