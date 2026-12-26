import React, { useEffect, useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertCircle, Sparkles, X, Loader2, Undo2, BookOpen } from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning' | 'loading';
  title: string;
  message?: string;
  duration?: number;
  timestamp?: number;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      id="reverie-toast-portal"
      className="fixed top-3 left-3 right-3 sm:left-auto sm:right-6 sm:top-5 z-[9999] flex flex-col items-center sm:items-end gap-2.5 pointer-events-none font-sans-ui max-w-sm sm:max-w-md mx-auto sm:mx-0"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {/* Render newest toasts with smart cascade (LIFO order: latest on top) */}
        {[...toasts].reverse().map((toast, index) => (
          <ToastCard
            key={toast.id}
            toast={toast}
            stackIndex={index}
            totalToasts={toasts.length}
            onDismiss={() => onDismiss(toast.id)}
          />
        ))}
      </AnimatePresence>
    </div>
  );
};

interface ToastCardProps {
  toast: ToastItem;
  stackIndex: number;
  totalToasts: number;
  onDismiss: () => void;
}

const ToastCard: React.FC<ToastCardProps> = ({ toast, stackIndex, onDismiss }) => {
  const baseDuration = toast.duration ?? (toast.type === 'error' ? 5000 : 4000);
  // Stagger dismissals slightly if multiple are stacked (LIFO order)
  const effectiveDuration = toast.type === 'loading' ? 0 : baseDuration + stackIndex * 600;

  const [exitDirection, setExitDirection] = useState<'up' | 'left' | 'right'>('up');
  const [isPaused, setIsPaused] = useState(false);
  const [isActionPending, setIsActionPending] = useState(false);
  const remainingTimeRef = useRef<number>(effectiveDuration);
  const isDismissingRef = useRef<boolean>(false);

  // When toast type or timestamp changes (e.g. from loading to success), reset remaining time
  useEffect(() => {
    remainingTimeRef.current = effectiveDuration;
    isDismissingRef.current = false;
    setIsActionPending(false);
  }, [toast.type, toast.timestamp, effectiveDuration]);

  // Handle accurate pause-aware auto-dismiss timer
  useEffect(() => {
    if (effectiveDuration <= 0) return;

    let timer: NodeJS.Timeout | null = null;
    let startTime = Date.now();
    const remaining = remainingTimeRef.current;

    if (!isPaused && remaining > 0) {
      startTime = Date.now();
      timer = setTimeout(() => {
        if (!isDismissingRef.current) {
          isDismissingRef.current = true;
          setExitDirection('up');
          onDismiss();
        }
      }, remaining);
    }

    return () => {
      if (timer) {
        clearTimeout(timer);
        remainingTimeRef.current = Math.max(0, remaining - (Date.now() - startTime));
      }
    };
  }, [effectiveDuration, isPaused, toast.type, toast.timestamp, onDismiss]);

  const handleDismissWithDirection = (direction: 'up' | 'left' | 'right') => {
    if (isDismissingRef.current) return;
    isDismissingRef.current = true;
    setExitDirection(direction);
    onDismiss();
  };

  const getTheme = () => {
    switch (toast.type) {
      case 'success':
        return {
          icon: <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />,
          iconBg: 'bg-emerald-500/15 dark:bg-emerald-400/20 text-emerald-700 dark:text-emerald-400',
          border: 'border-emerald-500/30 dark:border-emerald-500/30',
          badgeText: 'text-emerald-800 dark:text-emerald-300',
          progressBg: 'bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-500',
          glow: 'shadow-emerald-500/10',
        };
      case 'error':
        return {
          icon: <AlertCircle className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0" />,
          iconBg: 'bg-rose-500/15 dark:bg-rose-400/20 text-rose-700 dark:text-rose-400',
          border: 'border-rose-500/30 dark:border-rose-500/30',
          badgeText: 'text-rose-800 dark:text-rose-300',
          progressBg: 'bg-gradient-to-r from-rose-500 via-red-400 to-rose-500',
          glow: 'shadow-rose-500/10',
        };
      case 'warning':
        return {
          icon: <AlertCircle className="w-5 h-5 text-[#b45309] dark:text-amber-400 shrink-0" />,
          iconBg: 'bg-amber-500/15 dark:bg-amber-400/20 text-[#b45309] dark:text-amber-400',
          border: 'border-amber-500/40 dark:border-amber-500/40',
          badgeText: 'text-[#92400e] dark:text-amber-300 font-bold',
          progressBg: 'bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500',
          glow: 'shadow-amber-500/15',
        };
      case 'loading':
        return {
          icon: <Loader2 className="w-5 h-5 text-[#b45309] dark:text-amber-400 motion-safe:animate-spin shrink-0" />,
          iconBg: 'bg-amber-500/15 dark:bg-amber-400/20 text-[#b45309] dark:text-amber-400',
          border: 'border-amber-500/30 dark:border-amber-500/30',
          badgeText: 'text-[#92400e] dark:text-amber-300',
          progressBg: 'bg-gradient-to-r from-amber-500 to-orange-400',
          glow: 'shadow-amber-500/10',
        };
      case 'info':
      default:
        return {
          icon: <Sparkles className="w-5 h-5 text-[#b45309] dark:text-amber-400 shrink-0" />,
          iconBg: 'bg-amber-500/15 dark:bg-amber-400/20 text-[#b45309] dark:text-amber-400',
          border: 'border-[#d97706]/30 dark:border-amber-500/30',
          badgeText: 'text-[#b45309] dark:text-amber-400',
          progressBg: 'bg-gradient-to-r from-amber-500 via-amber-400 to-amber-300',
          glow: 'shadow-amber-500/10',
        };
    }
  };

  const theme = getTheme();

  // Direction-aware exit variants
  const toastVariants = {
    initial: {
      opacity: 0,
      y: -24,
      scale: 0.94,
      filter: 'blur(6px)',
    },
    animate: {
      opacity: 1,
      y: 0,
      x: 0,
      scale: 1,
      filter: 'blur(0px)',
      transition: {
        type: 'spring',
        damping: 24,
        stiffness: 320,
        mass: 0.7,
      },
    },
    exit: (dir: 'up' | 'left' | 'right') => {
      if (dir === 'left') {
        return {
          opacity: 0,
          x: -360,
          rotate: -6,
          filter: 'blur(4px)',
          transition: {
            duration: 0.25,
            ease: [0.32, 0.72, 0, 1],
          },
        };
      }
      if (dir === 'right') {
        return {
          opacity: 0,
          x: 360,
          rotate: 6,
          filter: 'blur(4px)',
          transition: {
            duration: 0.25,
            ease: [0.32, 0.72, 0, 1],
          },
        };
      }
      return {
        opacity: 0,
        y: -24,
        scale: 0.92,
        filter: 'blur(4px)',
        transition: {
          duration: 0.28,
          ease: [0.32, 0.72, 0, 1],
        },
      };
    },
  };

  return (
    <motion.div
      layout
      custom={exitDirection}
      variants={toastVariants as any}
      initial="initial"
      animate="animate"
      exit="exit"
      drag={true}
      dragConstraints={{ top: 0, bottom: 0, left: 0, right: 0 }}
      dragElastic={{ top: 0.6, bottom: 0.12, left: 0.85, right: 0.85 }}
      onDragEnd={(_, info) => {
        const xOffset = info.offset.x;
        const yOffset = info.offset.y;
        const xVel = info.velocity.x;
        const yVel = info.velocity.y;

        // Dismiss based on flick gesture: Left, Right, or Up
        if (xOffset > 45 || xVel > 220) {
          handleDismissWithDirection('right');
        } else if (xOffset < -45 || xVel < -220) {
          handleDismissWithDirection('left');
        } else if (yOffset < -25 || yVel < -200) {
          handleDismissWithDirection('up');
        }
      }}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={() => setIsPaused(true)}
      onTouchEnd={() => setIsPaused(false)}
      style={{ touchAction: 'none' }}
      className={`pointer-events-auto w-full relative select-none rounded-2xl sm:rounded-3xl apple-glass-frosted border ${theme.border} shadow-2xl p-3 sm:p-4 overflow-hidden cursor-grab active:cursor-grabbing group transition-colors ${theme.glow}`}
    >
      {/* Swipe handle indicator for touch devices (indicates multi-direction gesture capability) */}
      <div className="w-10 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto -mt-0.5 sm:-mt-1 mb-2 pointer-events-none" />

      <div className="flex items-start gap-2.5 sm:gap-3">
        {/* Type Icon Badge with animated transition */}
        <motion.div
          key={toast.type}
          initial={{ scale: 0.8, opacity: 0.5 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', damping: 20, stiffness: 300 }}
          className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl ${theme.iconBg} flex items-center justify-center shrink-0 mt-0.5 shadow-xs`}
        >
          {theme.icon}
        </motion.div>

        {/* Content Body + Responsive Action Control */}
        <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-2.5">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-display font-bold text-xs sm:text-sm text-[#2c241d] dark:text-[#f4efe8] leading-snug line-clamp-2 sm:truncate">
                {toast.title}
              </p>
              {toast.type === 'loading' && (
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#b45309] dark:text-amber-400 motion-safe:animate-pulse shrink-0">
                  In progress
                </span>
              )}
            </div>
            {toast.message && (
              <p className="text-[11px] sm:text-xs text-[#6b5d4d] dark:text-[#c4bbb0] mt-0.5 leading-snug font-medium line-clamp-3 sm:line-clamp-2">
                {toast.message}
              </p>
            )}
          </div>

          {toast.onAction && (
            <button
              type="button"
              disabled={isActionPending}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={async (e) => {
                e.stopPropagation();
                if (isActionPending || isDismissingRef.current) return;
                setIsActionPending(true);
                try {
                  await toast.onAction?.();
                } finally {
                  handleDismissWithDirection('up');
                }
              }}
              aria-label={toast.actionLabel || 'Undo action'}
              className="self-start sm:self-center min-h-7 sm:min-h-8 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[#92400e] dark:text-amber-300 text-[11px] sm:text-xs font-bold flex items-center gap-1 sm:gap-1.5 active:scale-95 transition-all cursor-pointer shrink-0 disabled:opacity-50 whitespace-nowrap"
            >
              {isActionPending ? (
                <Loader2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 motion-safe:animate-spin" />
              ) : toast.actionLabel && /^(read|open)/i.test(toast.actionLabel) ? (
                <BookOpen className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              ) : (
                <Undo2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              )}
              <span>{toast.actionLabel || 'Undo'}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            handleDismissWithDirection('up');
          }}
          aria-label="Dismiss notification"
          className="min-h-8 min-w-8 -mr-1 -mt-0.5 flex items-center justify-center rounded-xl text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-[#f4efe8] hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* GPU-Accelerated Fluid Hairline Countdown Indicator */}
      {effectiveDuration > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-black/5 dark:bg-white/10 overflow-hidden rounded-b-2xl sm:rounded-b-3xl">
          <div
            key={`${toast.id}-${toast.type}-${toast.timestamp || 0}`}
            style={{
              transformOrigin: 'left',
              animationName: 'toastProgressCountdown',
              animationDuration: `${effectiveDuration}ms`,
              animationTimingFunction: 'linear',
              animationFillMode: 'forwards',
              animationPlayState: isPaused ? 'paused' : 'running',
            }}
            className={`h-full w-full ${theme.progressBg} opacity-90`}
          />
        </div>
      )}
    </motion.div>
  );
};
