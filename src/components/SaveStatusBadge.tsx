import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, RotateCw } from 'lucide-react';
import { storageManager, type SaveEngineState } from '../services/storageManager';

interface SaveStatusBadgeProps {
  /**
   * When true, keeps 'Saving' / 'Saved' / 'Save failed' visibly rendered at all times
   * (used inside Settings diagnostics).
   * When false (default), stays completely hidden during normal background saves so reading
   * stays distraction-free, and only surfaces on failures, active retries, or recovery.
   */
  alwaysShow?: boolean;
  /**
   * Compact mode for Reading Room header bar.
   */
  compact?: boolean;
  /**
   * Renders as a fixed subtle indicator outside the Reading Room.
   */
  floating?: boolean;
  className?: string;
}

export const SaveStatusBadge: React.FC<SaveStatusBadgeProps> = ({
  alwaysShow = false,
  compact = false,
  floating = false,
  className = '',
}) => {
  const [saveState, setSaveState] = useState<SaveEngineState>(() => storageManager.getSaveStatus());
  const [showRecoverySavedFlash, setShowRecoverySavedFlash] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const hadFailureOrRetryRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let isMounted = true;

    const unsubscribe = storageManager.subscribeSaveStatus((nextState) => {
      queueMicrotask(() => {
        if (!isMounted) return;

        if (nextState.status === 'save-failed' || nextState.retryAttempt > 0) {
          hadFailureOrRetryRef.current = true;
        }

        setSaveState(nextState);

        if (nextState.status === 'saved' && hadFailureOrRetryRef.current) {
          hadFailureOrRetryRef.current = false;
          if (hideTimerRef.current !== null) {
            window.clearTimeout(hideTimerRef.current);
          }
          setShowRecoverySavedFlash(true);
          hideTimerRef.current = window.setTimeout(() => {
            if (!isMounted) return;
            setShowRecoverySavedFlash(false);
            hideTimerRef.current = null;
          }, 2500);
        } else if (nextState.status !== 'saved' && hideTimerRef.current !== null) {
          window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
          setShowRecoverySavedFlash(false);
        }
      });
    });

    return () => {
      isMounted = false;
      unsubscribe();
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  const shouldRender =
    alwaysShow ||
    saveState.status === 'save-failed' ||
    (saveState.status === 'saving' && saveState.retryAttempt > 0) ||
    showRecoverySavedFlash;

  if (!shouldRender) {
    return null;
  }

  const handleRetry = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isRetrying) return;
    setIsRetrying(true);
    try {
      await storageManager.retryFailedSaves();
    } finally {
      setIsRetrying(false);
    }
  };

  const formattedLastSaved = saveState.lastSavedAt
    ? new Date(saveState.lastSavedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  const wrapperClass = floating
    ? 'fixed bottom-24 md:bottom-5 right-4 z-40 pointer-events-auto'
    : '';

  if (saveState.status === 'saving') {
    return (
      <div className={`${wrapperClass} ${className}`}>
        <div
          role="status"
          aria-live="polite"
          className={`inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-[#fcfaf5]/95 dark:bg-[#17171d]/95 text-[#92400e] dark:text-amber-300 shadow-xs backdrop-blur-md font-bold select-none whitespace-nowrap ${
            compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
          }`}
          title={
            saveState.retryAttempt > 0
              ? `Retrying save (${saveState.retryAttempt}/${saveState.maxRetries})...`
              : `Saving ${saveState.activeScopes.join(', ') || 'changes'} to IndexedDB...`
          }
        >
          <Loader2 className="w-3 h-3 animate-spin shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="tabular-nums">
            {saveState.retryAttempt > 0
              ? `Retrying (${saveState.retryAttempt}/${saveState.maxRetries})`
              : 'Saving'}
          </span>
        </div>
      </div>
    );
  }

  if (saveState.status === 'save-failed') {
    return (
      <div className={`${wrapperClass} ${className}`}>
        <div
          role="status"
          aria-live="assertive"
          className={`inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-50/95 dark:bg-[#221215]/95 text-red-700 dark:text-red-300 shadow-xs backdrop-blur-md font-bold select-none whitespace-nowrap ${
            compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
          }`}
          title={saveState.lastError || 'Save failed. Click Retry to write pending changes.'}
        >
          <AlertCircle className="w-3 h-3 shrink-0 text-red-600 dark:text-red-400" />
          <span>Save failed</span>
          <button
            type="button"
            onClick={handleRetry}
            disabled={isRetrying}
            className="ml-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold transition-colors disabled:opacity-60 cursor-pointer"
          >
            <RotateCw className={`w-2.5 h-2.5 ${isRetrying ? 'animate-spin' : ''}`} />
            <span>{isRetrying ? '...' : 'Retry'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`${wrapperClass} ${className}`}>
      <div
        role="status"
        aria-live="polite"
        className={`inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-50/95 dark:bg-[#111c18]/95 text-emerald-800 dark:text-emerald-300 shadow-xs backdrop-blur-md font-bold select-none whitespace-nowrap ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
        }`}
        title={
          formattedLastSaved
            ? `Saved locally to IndexedDB at ${formattedLastSaved}`
            : 'All changes saved locally'
        }
      >
        <Check className="w-3 h-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span>Saved</span>
        {alwaysShow && formattedLastSaved && (
          <span className="text-[10px] font-mono font-semibold opacity-80 tabular-nums hidden sm:inline">
            • {formattedLastSaved}
          </span>
        )}
      </div>
    </div>
  );
};
