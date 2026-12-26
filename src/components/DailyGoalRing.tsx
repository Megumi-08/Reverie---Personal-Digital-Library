import React, { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { Flame, Sparkles, BookOpen, ArrowRight, CheckCircle2, Award } from 'lucide-react';
import { DailyGoal } from '../types';
import { safeStorageGet, safeStorageSet, safeStorageRemove } from '../utils/safeBrowser';
import {
  playGoalAchievedSound,
  preloadGoalAchievedSound,
  unlockGoalAchievedAudio,
} from '../utils/goalSound';
import {
  formatDailyGoalProgressHeading,
  formatDailyGoalRemainingText,
  formatGoalMinutesShortUnit,
} from '../utils/goalFormatting';
import { toLocalDateKey } from '../utils/streakTracker';

interface DailyGoalRingProps {
  goal?: DailyGoal;
  todayMinutes?: number;
  todayPages?: number;
  currentStreak?: number;
  celebrateTrigger?: number;
  onOpenSettings?: () => void;
  onStartReading?: () => void;
  activeBookTitle?: string;
}

interface CelebrationParticle {
  x: number;
  y: number;
  rotate: number;
  delay: number;
  className: string;
}

// Radial confetti & sparkle particles around the circular goal meter
const CELEBRATION_PARTICLES: CelebrationParticle[] = [
  { x: -46, y: -38, rotate: -45, delay: 0.02, className: 'w-2 h-2 rounded-full bg-emerald-400' },
  { x: 48, y: -40, rotate: 55, delay: 0.06, className: 'w-2.5 h-1.5 rounded-[2px] bg-amber-400' },
  { x: 58, y: -6, rotate: 110, delay: 0.1, className: 'w-2 h-2 rounded-full bg-teal-300' },
  { x: -58, y: -4, rotate: -95, delay: 0.08, className: 'w-2.5 h-1.5 rounded-[2px] bg-yellow-300' },
  { x: 0, y: -62, rotate: 20, delay: 0.03, className: 'w-2 h-2 rounded-full bg-emerald-300' },
  { x: -24, y: -56, rotate: -30, delay: 0.12, className: 'w-2 h-1.5 rounded-[2px] bg-amber-300' },
  { x: 26, y: -54, rotate: 40, delay: 0.09, className: 'w-1.5 h-1.5 rounded-full bg-emerald-400' },
  { x: -50, y: 28, rotate: -135, delay: 0.11, className: 'w-2 h-2 rounded-full bg-amber-400' },
  { x: 50, y: 30, rotate: 145, delay: 0.13, className: 'w-2.5 h-1.5 rounded-[2px] bg-emerald-400' },
  { x: -22, y: 50, rotate: -160, delay: 0.15, className: 'w-1.5 h-1.5 rounded-full bg-teal-400' },
  { x: 24, y: 52, rotate: 170, delay: 0.16, className: 'w-2 h-1.5 rounded-[2px] bg-amber-300' },
  { x: 0, y: 60, rotate: 90, delay: 0.14, className: 'w-2 h-2 rounded-full bg-emerald-300' },
  { x: -38, y: 44, rotate: -115, delay: 0.07, className: 'w-1.5 h-1.5 rounded-full bg-yellow-400' },
  { x: 38, y: -22, rotate: 75, delay: 0.05, className: 'w-2 h-2 rounded-full bg-emerald-500' },
];

export const DailyGoalRing: React.FC<DailyGoalRingProps> = ({
  goal = { type: 'minutes', target: 30, enabled: true },
  todayMinutes = 0,
  todayPages = 0,
  currentStreak = 0,
  celebrateTrigger = 0,
  onOpenSettings,
  onStartReading,
  activeBookTitle,
}) => {
  const isMinutes = (goal?.type || 'minutes') === 'minutes';
  const currentVal = isMinutes ? todayMinutes : todayPages;
  const targetVal = Math.max(1, goal?.target || (isMinutes ? 30 : 20));
  const isCompleted = Boolean(goal?.enabled) && currentVal >= targetVal;
  const percentage = isCompleted
    ? 100
    : Math.min(99, Math.max(0, Math.floor((currentVal / targetVal) * 100)));

  const [celebrationCount, setCelebrationCount] = useState(0);
  const [ringTapCount, setRingTapCount] = useState(0);
  const [isBurstActive, setIsBurstActive] = useState(false);
  const prevCompletedRef = useRef<boolean | null>(null);
  const prevTriggerRef = useRef<number>(celebrateTrigger);
  const burstTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    preloadGoalAchievedSound();
  }, []);

  const fireCelebration = useCallback((withSound = true) => {
    if (withSound) {
      playGoalAchievedSound();
    }
    if (burstTimeoutRef.current) {
      clearTimeout(burstTimeoutRef.current);
    }
    setCelebrationCount((c) => c + 1);
    setIsBurstActive(true);
    burstTimeoutRef.current = setTimeout(() => {
      setIsBurstActive(false);
    }, 2400);
  }, []);

  const handleGoalRingClick = useCallback(() => {
    if (isCompleted) {
      fireCelebration(true);
    } else {
      playGoalAchievedSound();
      setRingTapCount((c) => c + 1);
    }
  }, [isCompleted, fireCelebration]);

  // Trigger celebratory motion when goal is freshly reached (either live transition, first time seen completed today, or external trigger)
  useEffect(() => {
    const todayKey = `reverie_goal_celebrated_${toLocalDateKey(new Date())}`;

    if (prevCompletedRef.current === null) {
      prevCompletedRef.current = isCompleted;
      if (isCompleted) {
        const alreadyCelebratedToday = safeStorageGet('session', todayKey) === '1';
        if (!alreadyCelebratedToday || celebrateTrigger > 0) {
          safeStorageSet('session', todayKey, '1');
          fireCelebration(true);
        }
      }
      return;
    }

    // Transitioned from incomplete -> completed
    if (!prevCompletedRef.current && isCompleted) {
      safeStorageSet('session', todayKey, '1');
      fireCelebration(true);
    } else if (prevCompletedRef.current && !isCompleted) {
      // Target was raised or sessions changed back below 100%
      safeStorageRemove('session', todayKey);
      setIsBurstActive(false);
    }

    prevCompletedRef.current = isCompleted;
  }, [isCompleted, celebrateTrigger, fireCelebration]);

  // Also trigger when celebrateTrigger explicitly increments (e.g., returning from a Reading Room session that hit 100%)
  useEffect(() => {
    if (celebrateTrigger > prevTriggerRef.current && isCompleted) {
      fireCelebration(true);
    }
    prevTriggerRef.current = celebrateTrigger;
  }, [celebrateTrigger, isCompleted, fireCelebration]);

  useEffect(() => {
    return () => {
      if (burstTimeoutRef.current) {
        clearTimeout(burstTimeoutRef.current);
      }
    };
  }, []);

  // SVG circle calculation
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        layout="position"
        key={`card-state-${celebrationCount > 0 ? 'celebrated' : 'base'}`}
        animate={
          isBurstActive
            ? { scale: [1, 1.018, 1], y: [0, -3, 0] }
            : { scale: 1, y: 0 }
        }
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        className={`apple-glass !bg-[#fcfaf5]/54 dark:!bg-[#0b0b0f]/48 !backdrop-blur-2xl backdrop-saturate-150 !border-white/55 dark:!border-white/14 rounded-2xl lg:rounded-3xl px-3.5 py-3 sm:px-4 sm:py-3.5 md:px-5 md:py-3.5 lg:p-6 relative overflow-hidden group ${
          isCompleted
            ? 'ring-1 ring-emerald-500/45 dark:ring-emerald-400/40 shadow-[0_14px_40px_-10px_rgba(16,185,129,0.26)]'
            : ''
        }`}
      >
        <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/85 dark:via-white/25 to-transparent z-0" />
        {/* Subtle satin-mirror reflection sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/25 via-transparent to-black/[0.03] dark:from-white/[0.08] dark:via-transparent dark:to-black/25 z-0"
        />

        {/* Celebratory Diagonal Sheen Sweep */}
        <AnimatePresence>
          {isCompleted && celebrationCount > 0 && (
            <motion.div
              key={`goal-shimmer-sweep-${celebrationCount}`}
              initial={{ x: '-130%', opacity: 0 }}
              animate={{ x: '170%', opacity: [0, 0.6, 0] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-emerald-400/25 dark:via-emerald-300/20 to-transparent z-0"
            />
          )}
        </AnimatePresence>

        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 sm:gap-3 lg:gap-6 relative z-10">
          {/* Mobile & Tablet Portrait clean header strip: eliminates stacked pill clutter beside the ring */}
          <div className="flex lg:hidden items-center justify-between gap-2 pb-1.5 border-b border-black/5 dark:border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] uppercase tracking-widest text-[#92400e] dark:text-amber-300 font-bold">
                Daily Goal
              </span>
              {isCompleted && (
                <motion.button
                  type="button"
                  onPointerDown={unlockGoalAchievedAudio}
                  onClick={() => fireCelebration(true)}
                  aria-label="Replay daily goal celebration"
                  initial={{ scale: 0.75, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  whileTap={{ scale: 0.94 }}
                  transition={{ type: 'spring', stiffness: 440, damping: 20 }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 cursor-pointer touch-manipulation"
                >
                  <span aria-hidden="true" className="text-[#6b5d4d]/50 dark:text-[#b3a99b]/50">·</span>
                  <motion.span
                    animate={isBurstActive ? { rotate: [0, -18, 18, 0], scale: [1, 1.25, 1] } : {}}
                    transition={{ duration: 0.6 }}
                  >
                    <Sparkles className="w-3 h-3" />
                  </motion.span>
                  <span>Completed</span>
                </motion.button>
              )}
            </div>

            {currentStreak > 0 ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9a3412] dark:text-orange-300 px-2.5 py-0.5 rounded-full bg-orange-500/12 border border-orange-500/20 tabular-nums shrink-0">
                <Flame className="w-3 h-3 fill-current" />
                <span>{currentStreak}d Streak</span>
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums shrink-0">
                {isMinutes
                  ? targetVal > 60
                    ? formatGoalMinutesShortUnit(targetVal)
                    : `${targetVal} min`
                  : `${targetVal} pg`}{' '}
                target
              </span>
            )}
          </div>

          {/* Left: Progress Ring Graphic & Copy */}
          <div className="flex items-center gap-3 sm:gap-3.5 lg:gap-5 py-0">
            <motion.button
              type="button"
              onPointerDown={unlockGoalAchievedAudio}
              onClick={handleGoalRingClick}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.93 }}
              transition={{ type: 'spring', stiffness: 420, damping: 22 }}
              aria-label={
                isCompleted
                  ? 'Goal achieved, click to play goal sound and replay celebration'
                  : `Daily goal progress ${percentage}%, click to preview goal sound`
              }
              title={
                isCompleted
                  ? 'Daily goal achieved! Click to play goal sound'
                  : 'Click to play goal sound'
              }
              className={`relative w-14 h-14 sm:w-16 sm:h-16 md:w-[68px] md:h-[68px] lg:w-24 lg:h-24 flex items-center justify-center shrink-0 rounded-full cursor-pointer select-none touch-manipulation focus:outline-none focus-visible:ring-2 ${
                isCompleted
                  ? 'focus-visible:ring-emerald-400'
                  : 'focus-visible:ring-amber-500/70'
              }`}
            >
              {/* Soft Emerald Halo + Double Pulse Shockwave + Radial Confetti Burst */}
              <AnimatePresence>
                {isCompleted ? (
                  <>
                    <motion.div
                      key="goal-halo"
                      initial={{ scale: 0.75, opacity: 0 }}
                      animate={{
                        scale: [0.96, 1.1, 0.96],
                        opacity: [0.35, 0.68, 0.35],
                      }}
                      exit={{ opacity: 0 }}
                      transition={{
                        duration: 3.2,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      }}
                      className="absolute inset-1 rounded-full bg-emerald-400/25 dark:bg-emerald-400/18 blur-md pointer-events-none"
                    />

                    {/* Expanding Emerald Shockwave Ring */}
                    {celebrationCount > 0 && (
                      <motion.div
                        key={`pulse-emerald-${celebrationCount}`}
                        initial={{ scale: 0.8, opacity: 0.85 }}
                        animate={{ scale: 1.65, opacity: 0 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-1 rounded-full border-2 border-emerald-400/75 pointer-events-none"
                      />
                    )}

                    {/* Secondary Warm Gold Shockwave Ring */}
                    {celebrationCount > 0 && (
                      <motion.div
                        key={`pulse-amber-${celebrationCount}`}
                        initial={{ scale: 0.8, opacity: 0.7 }}
                        animate={{ scale: 1.9, opacity: 0 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 1.15, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-1 rounded-full border border-amber-400/65 pointer-events-none"
                      />
                    )}

                    {/* Radial Confetti & Sparkle Burst */}
                    {celebrationCount > 0 &&
                      CELEBRATION_PARTICLES.map((particle, idx) => (
                        <motion.span
                          key={`celebration-${celebrationCount}-${idx}`}
                          initial={{ x: 0, y: 0, scale: 0, rotate: 0, opacity: 0 }}
                          animate={{
                            x: particle.x,
                            y: [0, particle.y, particle.y + 8],
                            scale: [0, 1.35, 0.2],
                            rotate: particle.rotate,
                            opacity: [0, 1, 1, 0],
                          }}
                          transition={{
                            duration: 1.25,
                            delay: particle.delay,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className={`absolute pointer-events-none z-20 ${particle.className} shadow-xs`}
                        />
                      ))}
                  </>
                ) : (
                  ringTapCount > 0 && (
                    <motion.div
                      key={`tap-pulse-amber-${ringTapCount}`}
                      initial={{ scale: 0.85, opacity: 0.75 }}
                      animate={{ scale: 1.45, opacity: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-1 rounded-full border border-amber-500/60 dark:border-amber-400/55 pointer-events-none"
                    />
                  )
                )}
              </AnimatePresence>

              <svg className="w-full h-full transform -rotate-90 drop-shadow-sm relative z-10 pointer-events-none" viewBox="0 0 100 100">
                <defs>
                  <linearGradient id="daily-goal-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" style={{ stopColor: 'var(--pal-primary, #b45309)' }} />
                    <stop offset="55%" style={{ stopColor: 'var(--pal-secondary, #d97706)' }} />
                    <stop offset="100%" style={{ stopColor: 'var(--pal-tertiary, #f59e0b)' }} />
                  </linearGradient>
                </defs>
                {/* Background track circle */}
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  className="stroke-black/5 dark:stroke-white/10"
                  strokeWidth="8"
                  fill="transparent"
                />
                {/* Animated Progress Ring */}
                <motion.circle
                  cx="50"
                  cy="50"
                  r={radius}
                  stroke={isCompleted ? 'currentColor' : 'url(#daily-goal-ring-grad)'}
                  strokeWidth="8"
                  strokeDasharray={circumference}
                  initial={{ strokeDashoffset: circumference }}
                  animate={{ strokeDashoffset }}
                  transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
                  strokeLinecap="round"
                  fill="transparent"
                  className={
                    isCompleted
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-[#b45309] dark:text-amber-400'
                  }
                />
              </svg>

              {/* Inner Ring Content */}
              {isCompleted ? (
                <motion.div
                  key={`done-${celebrationCount}`}
                  initial={{ scale: 0.65, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 18 }}
                  className="absolute inset-2 rounded-full flex flex-col items-center justify-center text-center select-none z-20 pointer-events-none"
                >
                  <motion.div
                    initial={{ rotate: -18, scale: 0.55 }}
                    animate={{ rotate: [-18, 8, -4, 0], scale: [0.55, 1.18, 1] }}
                    transition={{ duration: 0.7, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                    className="flex flex-col items-center"
                  >
                    <Award className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-emerald-700 dark:text-emerald-400 mb-0.5" />
                    <span className="font-display font-bold text-xs sm:text-sm lg:text-base text-emerald-800 dark:text-emerald-300 leading-none tabular-nums">
                      {percentage}%
                    </span>
                  </motion.div>
                </motion.div>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center select-none z-10 pointer-events-none">
                  <span className="font-display font-bold text-[13px] sm:text-sm md:text-base lg:text-lg text-[#1f1914] dark:text-[#f8f5ef] leading-none tabular-nums">
                    {percentage}%
                  </span>
                  <span className="text-[10px] lg:text-[11px] uppercase tracking-wider text-[#4a3f34] dark:text-[#cfc7bc] font-semibold mt-0.5">
                    Today
                  </span>
                </div>
              )}
            </motion.button>

            {/* Goal Metrics Copy */}
            <div className="space-y-0.5 lg:space-y-1.5 text-left min-w-0 flex-1">
              {/* Desktop Metadata Baseline */}
              <div className="hidden lg:flex items-center gap-2.5 flex-wrap">
                <span className="text-[11px] uppercase tracking-widest text-[#92400e] dark:text-amber-300 font-bold">
                  Daily Goal
                </span>

                <AnimatePresence>
                  {isCompleted && (
                    <motion.button
                      type="button"
                      onPointerDown={unlockGoalAchievedAudio}
                      onClick={() => fireCelebration(true)}
                      aria-label="Replay daily goal celebration"
                      initial={{ scale: 0.75, opacity: 0, y: -4 }}
                      animate={{
                        scale: isBurstActive ? [1, 1.08, 1] : 1,
                        opacity: 1,
                        y: 0,
                      }}
                      exit={{ scale: 0.8, opacity: 0 }}
                      whileTap={{ scale: 0.94 }}
                      transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
                      className="inline-flex items-center gap-1 text-[11px] uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-500/30 cursor-pointer touch-manipulation hover:bg-emerald-500/20"
                    >
                      <motion.span
                        animate={isBurstActive ? { rotate: [0, -20, 20, 0] } : {}}
                        transition={{ duration: 0.6 }}
                      >
                        <Sparkles className="w-3 h-3" />
                      </motion.span>
                      <span>Completed</span>
                    </motion.button>
                  )}
                </AnimatePresence>

                {currentStreak > 0 && (
                  <span className="flex items-center gap-1 text-[11px] font-bold text-[#9a3412] dark:text-orange-300 px-2 py-0.5 rounded-full bg-orange-500/15 border border-orange-500/25 tabular-nums">
                    <Flame className="w-3 h-3 fill-current" />
                    <span>{currentStreak}d Streak</span>
                  </span>
                )}
              </div>

              <h2 className="font-display font-bold text-[15px] sm:text-base md:text-base lg:text-lg text-[#1f1914] dark:text-[#f8f5ef] leading-tight lg:leading-snug tabular-nums">
                {formatDailyGoalProgressHeading(isMinutes ? 'minutes' : 'pages', currentVal, targetVal)}
              </h2>

              <p className="text-[11px] sm:text-xs lg:text-[13px] text-[#4a3f34] dark:text-[#cfc7bc]">
                {isCompleted ? (
                  <motion.span
                    key={`achieved-${celebrationCount}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 22 }}
                    className="text-emerald-800 dark:text-emerald-300 font-semibold inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Daily target achieved!
                  </motion.span>
                ) : (
                  <span className="tabular-nums">
                    {formatDailyGoalRemainingText(
                      isMinutes ? 'minutes' : 'pages',
                      targetVal - currentVal
                    )}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Right: Quick Action Controls */}
          <div className="flex flex-wrap items-center gap-2 lg:gap-2.5 pt-2 lg:pt-0 border-t lg:border-t-0 border-black/8 dark:border-white/12 w-full lg:w-auto justify-end shrink-0">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex-1 lg:flex-initial min-h-[36px] lg:min-h-0 text-center px-3 py-1.5 lg:px-4 lg:py-2 rounded-xl lg:rounded-2xl text-[11px] sm:text-xs font-semibold text-[#3f352b] dark:text-[#e6dfd5] glass-pill transition-all cursor-pointer whitespace-nowrap"
              >
                Adjust Goal
              </button>
            )}

            {onStartReading && (
              <button
                type="button"
                onClick={onStartReading}
                className="flex-1 lg:flex-initial min-h-[36px] lg:min-h-0 flex items-center justify-center gap-1.5 px-3 py-1.5 lg:px-4 lg:py-2 rounded-xl lg:rounded-2xl glass-button-primary text-white text-[11px] sm:text-xs font-bold shadow-sm transition-all active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>{activeBookTitle ? 'Read Now' : 'Read Now'}</span>
                <ArrowRight className="w-3 h-3 shrink-0" />
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </MotionConfig>
  );
};
