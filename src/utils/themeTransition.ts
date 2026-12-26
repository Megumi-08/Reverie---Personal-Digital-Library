import type React from 'react';
import { flushSync } from 'react-dom';

export type ThemeToggleOrigin =
  | React.MouseEvent<HTMLElement>
  | MouseEvent
  | { clientX?: number; clientY?: number; currentTarget?: EventTarget | null };

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition?: () => void;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike;
};

let activeTransition: ViewTransitionLike | null = null;
let activeAnimation: Animation | null = null;
let pendingAfterTransition: (() => void) | null = null;
let fallbackCleanupTimer: number | null = null;

function resolveOriginCoordinates(origin?: ThemeToggleOrigin): { x: number; y: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

  if (origin && typeof origin === 'object') {
    const target = 'currentTarget' in origin ? origin.currentTarget : null;
    if (target instanceof HTMLElement) {
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return {
          x: Math.min(Math.max(rect.left + rect.width / 2, 0), vw),
          y: Math.min(Math.max(rect.top + rect.height / 2, 0), vh),
        };
      }
    }

    if (
      'clientX' in origin &&
      typeof origin.clientX === 'number' &&
      'clientY' in origin &&
      typeof origin.clientY === 'number' &&
      (origin.clientX !== 0 || origin.clientY !== 0)
    ) {
      return {
        x: Math.min(Math.max(origin.clientX, 0), vw),
        y: Math.min(Math.max(origin.clientY, 0), vh),
      };
    }
  }

  return { x: vw / 2, y: vh / 2 };
}

function flushDeferredWork(): void {
  const cb = pendingAfterTransition;
  pendingAfterTransition = null;
  if (!cb) return;
  if (typeof window !== 'undefined') {
    window.setTimeout(() => {
      try {
        cb();
      } catch {
        // Keep deferred persistence fault-tolerant
      }
    }, 0);
  } else {
    cb();
  }
}

function clearTransitionState(transitionRef?: ViewTransitionLike | null, runAfter = false): void {
  if (transitionRef && activeTransition && activeTransition !== transitionRef) {
    return;
  }
  if (activeAnimation) {
    try {
      activeAnimation.cancel();
    } catch {
      // Ignore cancellation errors on finished animations
    }
    activeAnimation = null;
  }
  activeTransition = null;
  if (fallbackCleanupTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(fallbackCleanupTimer);
    fallbackCleanupTimer = null;
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('theme-transitioning');
  }
  if (runAfter) {
    flushDeferredWork();
  }
}

export function triggerRadialThemeTransition(
  applyUpdate: () => void,
  origin?: ThemeToggleOrigin,
  onAfterTransition?: () => void
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    applyUpdate();
    onAfterTransition?.();
    return;
  }

  const doc = document as DocumentWithViewTransition;
  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (typeof doc.startViewTransition !== 'function' || prefersReducedMotion) {
    clearTransitionState(null, false);
    pendingAfterTransition = null;
    applyUpdate();
    onAfterTransition?.();
    return;
  }

  if (activeTransition) {
    try {
      activeTransition.skipTransition?.();
    } catch {
      // Ignore skipTransition errors on interrupted transitions
    }
    clearTransitionState(null, false);
  }

  pendingAfterTransition = onAfterTransition || null;

  const { x, y } = resolveOriginCoordinates(origin);
  const endRadius =
    Math.ceil(
      Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      )
    ) + 2;

  // Match the 21st.dev circular reveal pacing: ~800ms on compact screens up to ~920ms on desktop
  const duration = Math.round(Math.min(920, Math.max(800, endRadius * 0.52)));

  document.documentElement.classList.add('theme-transitioning');

  // Guard against environments where transition.finished stalls
  fallbackCleanupTimer = window.setTimeout(() => {
    clearTransitionState(null, true);
  }, duration + 1200);

  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition(() => {
      flushSync(() => {
        applyUpdate();
      });
    });
    activeTransition = transition;
  } catch {
    applyUpdate();
    clearTransitionState(null, true);
    return;
  }

  transition.ready
    .then(() => {
      if (activeTransition !== transition) return;
      try {
        activeAnimation = document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'both',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      } catch {
        // Fallback silently if pseudoElement animate isn't supported in this WebView
      }
    })
    .catch(() => {
      // Expected if skipped by rapid consecutive theme clicks
    });

  transition.finished
    .catch(() => {
      // Expected AbortError if skipped by rapid consecutive theme clicks
    })
    .finally(() => {
      clearTransitionState(transition, true);
    });
}
