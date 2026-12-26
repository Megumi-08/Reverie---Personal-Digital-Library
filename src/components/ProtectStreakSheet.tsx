import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { animate, type JSAnimation } from 'animejs';
import { X, Calendar, CheckCircle2, Sparkles, KeyRound } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { ProtectStreakShieldArt, StreakSnowflakeIcon } from './StreakFreezeArtwork';
import { formatActiveDuration, parseLocalDateKey } from '../utils/streakTracker';
import { triggerHapticFeedback } from '../utils/haptics';
import { playNotificationSound } from '../utils/notificationSound';

interface HeartBurstSpec {
  id: number;
  angleDeg: number;
  distance: number;
  scale: number;
  rotate: number;
  filled: boolean;
  color: string;
  size: number;
  delay: number;
}

// 16 solid + outline hearts mirroring the attached heart burst choreography
const HEART_BURST_SPECS: readonly HeartBurstSpec[] = [
  { id: 0, angleDeg: -165, distance: 72, scale: 1.05, rotate: -22, filled: true, color: '#f43f5e', size: 16, delay: 0 },
  { id: 1, angleDeg: -135, distance: 86, scale: 1.15, rotate: -14, filled: false, color: '#fb7185', size: 17, delay: 18 },
  { id: 2, angleDeg: -105, distance: 76, scale: 0.92, rotate: 12, filled: true, color: '#fb7185', size: 14, delay: 10 },
  { id: 3, angleDeg: -72, distance: 66, scale: 1.0, rotate: 20, filled: false, color: '#f43f5e', size: 15, delay: 28 },
  { id: 4, angleDeg: -38, distance: 52, scale: 0.88, rotate: 26, filled: true, color: '#ec4899', size: 13, delay: 8 },
  { id: 5, angleDeg: -8, distance: 44, scale: 0.95, rotate: 16, filled: false, color: '#fda4af', size: 15, delay: 34 },
  { id: 6, angleDeg: 28, distance: 46, scale: 1.05, rotate: -16, filled: true, color: '#f43f5e', size: 15, delay: 16 },
  { id: 7, angleDeg: 64, distance: 62, scale: 0.85, rotate: 24, filled: false, color: '#ec4899', size: 14, delay: 42 },
  { id: 8, angleDeg: 98, distance: 74, scale: 1.0, rotate: -12, filled: true, color: '#fb7185', size: 15, delay: 20 },
  { id: 9, angleDeg: 132, distance: 84, scale: 1.12, rotate: -26, filled: false, color: '#f43f5e', size: 16, delay: 12 },
  { id: 10, angleDeg: 162, distance: 82, scale: 0.9, rotate: 18, filled: true, color: '#e11d48', size: 13, delay: 36 },
  { id: 11, angleDeg: -150, distance: 54, scale: 0.72, rotate: -30, filled: false, color: '#fda4af', size: 12, delay: 55 },
  { id: 12, angleDeg: -118, distance: 58, scale: 0.78, rotate: 14, filled: true, color: '#fda4af', size: 12, delay: 48 },
  { id: 13, angleDeg: 146, distance: 58, scale: 0.76, rotate: -20, filled: true, color: '#fb7185', size: 12, delay: 52 },
  { id: 14, angleDeg: 114, distance: 52, scale: 0.7, rotate: 28, filled: false, color: '#fda4af', size: 11, delay: 64 },
  { id: 15, angleDeg: -88, distance: 50, scale: 0.74, rotate: -8, filled: true, color: '#f43f5e', size: 11, delay: 60 },
];

const SECRET_TAP_THRESHOLD = 7;
const SECRET_TAP_WINDOW_MS = 2500;
const SECRET_CODEWORD = 'UWHAHA';
const SECRET_CODE_REWARD_TOKENS = 5;

interface ProtectStreakSheetProps {
  isOpen: boolean;
  onClose: () => void;
  freezeTokens: number;
  initialDateKey?: string | null;
  missedDateKeys: string[];
  dailyActivitySeconds: Record<string, number>;
  isWeekendSpinAvailable?: boolean;
  onOpenWeekendSpin?: () => void;
  onUseFreeze: (dateKey: string) => void;
  onGrantFreezeTokens?: (tokens: number) => void;
}

function formatReadableDate(dateKey: string): string {
  const d = parseLocalDateKey(dateKey);
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const ProtectStreakSheet: React.FC<ProtectStreakSheetProps> = ({
  isOpen,
  onClose,
  freezeTokens,
  initialDateKey,
  missedDateKeys,
  dailyActivitySeconds,
  isWeekendSpinAvailable = false,
  onOpenWeekendSpin,
  onUseFreeze,
  onGrantFreezeTokens,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const shieldEntranceRef = useRef<HTMLDivElement>(null);
  const shieldIconRef = useRef<HTMLButtonElement>(null);
  const burstRingRef = useRef<HTMLSpanElement>(null);
  const heartRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const activeAnimsRef = useRef<JSAnimation[]>([]);
  const lastShieldAnimAtRef = useRef<number>(0);

  // Hidden 7-tap unlock state
  const secretTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const secretInputRef = useRef<HTMLInputElement>(null);
  const lastSubmitAtRef = useRef<number>(0);
  const [isSecretUnlocked, setIsSecretUnlocked] = useState(false);
  const [secretCode, setSecretCode] = useState('');
  const [secretError, setSecretError] = useState<string | null>(null);
  const [secretSuccess, setSecretSuccess] = useState<string | null>(null);

  const sortedMissed = useMemo(
    () => [...missedDateKeys].sort((a, b) => (a > b ? -1 : 1)),
    [missedDateKeys]
  );

  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  const cancelActiveBurstAnims = useCallback(() => {
    activeAnimsRef.current.forEach((anim) => {
      try {
        anim.cancel();
      } catch {
        // Ignore already cleaned animations
      }
    });
    activeAnimsRef.current = [];
  }, []);

  // Sync the single target date ONLY when sheet opens or initialDateKey changes (no 10s tick thrash)
  useEffect(() => {
    if (!isOpen) return;
    if (initialDateKey) {
      setSelectedDateKey(initialDateKey);
    } else {
      setSelectedDateKey(sortedMissed[0] || null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialDateKey]);

  // Animate sheet slide-up strictly ONCE per open & reset hidden codeword state on close
  useEffect(() => {
    if (!isOpen) {
      cancelActiveBurstAnims();
      secretTapRef.current = { count: 0, lastAt: 0 };
      setIsSecretUnlocked(false);
      setSecretCode('');
      setSecretError(null);
      setSecretSuccess(null);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (sheetRef.current && !prefersReduced) {
      animate(sheetRef.current, {
        translateY: [56, 0],
        opacity: [0, 1],
        duration: 360,
        ease: 'outCubic',
      });
    }
    if (shieldEntranceRef.current && !prefersReduced) {
      animate(shieldEntranceRef.current, {
        translateY: [10, 0],
        scale: [0.9, 1],
        opacity: [0, 1],
        duration: 420,
        delay: 75,
        ease: 'outBack(1.5)',
      });
    }

    return () => {
      cancelActiveBurstAnims();
    };
  }, [isOpen, cancelActiveBurstAnims]);

  // Heart Burst anime.js choreography triggered on hover or tap/click
  const triggerHeartBurst = useCallback(() => {
    const iconEl = shieldIconRef.current;
    if (!iconEl) return;

    const now = Date.now();
    if (now - lastShieldAnimAtRef.current < 95) return;
    lastShieldAnimAtRef.current = now;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    cancelActiveBurstAnims();

    // 1. Center icon squash + elastic pop
    activeAnimsRef.current.push(
      animate(iconEl, {
        scale: [1, 0.84, 1.18, 0.96, 1.04, 1],
        rotate: [0, -7, 7, -3, 0],
        duration: 580,
        ease: 'outElastic(1, .62)',
      })
    );

    // 2. Concentric expanding ripple ring behind icon
    if (burstRingRef.current) {
      activeAnimsRef.current.push(
        animate(burstRingRef.current, {
          scale: [0.32, 1.85],
          opacity: [0.85, 0],
          duration: 560,
          ease: 'outCubic',
        })
      );
    }

    // 3. Radial scatter burst of solid & outline floating hearts
    HEART_BURST_SPECS.forEach((spec, idx) => {
      const el = heartRefs.current[idx];
      if (!el) return;

      const rad = (spec.angleDeg * Math.PI) / 180;
      const rawDx = Math.cos(rad) * spec.distance;
      // Clamp positive rightward travel gently so narrow mobile viewports never clip
      const dx = rawDx > 0 ? Math.min(rawDx, 42) : rawDx;
      const dy = Math.sin(rad) * spec.distance;

      activeAnimsRef.current.push(
        animate(el, {
          translateX: [0, dx * 0.72, dx],
          translateY: [0, dy * 0.72, dy - 10],
          rotate: [0, spec.rotate * 0.65, spec.rotate],
          scale: [0.2, spec.scale * 1.15, spec.scale * 0.45],
          opacity: [
            { to: 1, duration: 130, ease: 'outQuad' },
            { to: 0.95, duration: 340, ease: 'linear' },
            { to: 0, duration: 320, ease: 'inQuad' },
          ],
          duration: 790,
          delay: spec.delay,
          ease: 'outCubic',
        })
      );
    });
  }, [cancelActiveBurstAnims]);

  // Continuous 7-click handler strictly counting discrete clicks/activations (not hover/pointerdown)
  const handleShieldActivate = useCallback(() => {
    triggerHeartBurst();
    triggerHapticFeedback('tap');

    if (isSecretUnlocked) return;

    const now = Date.now();
    const withinWindow = now - secretTapRef.current.lastAt <= SECRET_TAP_WINDOW_MS;
    const nextCount = withinWindow ? secretTapRef.current.count + 1 : 1;
    secretTapRef.current = { count: nextCount, lastAt: now };

    if (nextCount >= SECRET_TAP_THRESHOLD) {
      secretTapRef.current = { count: 0, lastAt: 0 };
      setIsSecretUnlocked(true);
      setSecretError(null);
      setSecretSuccess(null);
      triggerHapticFeedback('unlock');
      window.setTimeout(() => {
        secretInputRef.current?.focus();
      }, 120);
    }
  }, [isSecretUnlocked, triggerHeartBurst]);

  const handleSecretSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    if (now - lastSubmitAtRef.current < 280) return;
    lastSubmitAtRef.current = now;

    const candidate = secretCode.trim();
    if (candidate !== SECRET_CODEWORD) {
      triggerHapticFeedback('tap');
      setSecretSuccess(null);
      setSecretError('Invalid codeword.');
      return;
    }

    onGrantFreezeTokens?.(SECRET_CODE_REWARD_TOKENS);
    playNotificationSound(0.8);
    triggerHapticFeedback('celebration');
    triggerHeartBurst();
    setSecretCode('');
    setSecretError(null);
    setSecretSuccess(`+${SECRET_CODE_REWARD_TOKENS} Streak Freeze Tokens added & saved for backup!`);
  };

  const isTargetValidMissed = Boolean(selectedDateKey && sortedMissed.includes(selectedDateKey));
  const canUseFreeze = isTargetValidMissed && freezeTokens > 0;

  const handleUseClick = () => {
    if (!selectedDateKey || !canUseFreeze) return;
    onUseFreeze(selectedDateKey);
    onClose();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="protect-streak-title"
      backdropClassName="!items-end sm:!items-center !p-0 sm:!p-4"
      panelClassName="w-full max-w-[440px] outline-none"
    >
      <div
        ref={sheetRef}
        className="relative w-full rounded-t-[28px] sm:rounded-[28px] overflow-visible shadow-2xl border border-sky-400/25 dark:border-sky-300/15 bg-gradient-to-b from-[#eff6ff] via-[#e2edfb] to-[#dbeafe] dark:from-[#0a2346] dark:via-[#081b36] dark:to-[#071529] text-[#172554] dark:text-white"
      >
        {/* Top-right Interactive Freeze Shield + Heart Burst Particle Layer */}
        <div
          ref={shieldEntranceRef}
          className="absolute -top-9 right-4 sm:right-6 z-10 overflow-visible"
        >
          {/* Radial Heart Burst Particles & Ripple Ring */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
          >
            <span
              ref={burstRingRef}
              className="absolute w-20 h-20 rounded-full border-2 border-rose-400/80 opacity-0"
            />
            {HEART_BURST_SPECS.map((spec, idx) => (
              <span
                key={spec.id}
                ref={(el) => {
                  heartRefs.current[idx] = el;
                }}
                className="absolute opacity-0 will-change-transform"
                style={{ width: spec.size, height: spec.size, color: spec.color }}
              >
                <svg viewBox="0 0 24 24" className="w-full h-full overflow-visible">
                  <path
                    d="M12 20.6C12 20.6 3.5 15.1 3.5 9.1C3.5 5.9 6.0 3.5 8.9 3.5C10.6 3.5 12 4.4 12 5.9C12 4.4 13.4 3.5 15.1 3.5C18.0 3.5 20.5 5.9 20.5 9.1C20.5 15.1 12 20.6 12 20.6Z"
                    fill={spec.filled ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth={spec.filled ? 1 : 2.1}
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            ))}
          </div>

          {/* Interactive Hitbox for Mouse Hover (Desktop) & Touch/Click (Mobile/Tablet/Desktop) */}
          <button
            ref={shieldIconRef}
            type="button"
            aria-label="Animate Streak Freeze shield"
            onMouseEnter={triggerHeartBurst}
            onClick={handleShieldActivate}
            className="relative pointer-events-auto cursor-pointer select-none touch-manipulation appearance-none bg-transparent border-0 p-0 drop-shadow-[0_12px_22px_rgba(14,165,233,0.35)] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-2xl"
          >
            <ProtectStreakShieldArt className="w-24 h-24 sm:w-28 sm:h-28" />
          </button>
        </div>

        {/* Scrollable Sheet Content (keeps top-right floating shield unclipped on small screens) */}
        <div
          className="max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-[28px] sm:rounded-[28px]"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }}
        >
          {/* Top Bar & Close Button */}
          <div className="px-5 pt-4 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/15 dark:bg-sky-400/15 border border-sky-500/25 text-[11px] font-bold text-sky-800 dark:text-sky-200">
              <StreakSnowflakeIcon className="w-3.5 h-3.5" />
              <span>Streak Freeze</span>
            </span>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close protect streak sheet"
              className="min-h-9 min-w-9 rounded-full bg-black/5 hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/20 flex items-center justify-center text-[#1e3a8a] dark:text-white/90 transition-colors cursor-pointer mr-24 sm:mr-28"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-5 pt-3 pb-2 space-y-4">
            {/* Header Text */}
            <div className="pr-20 space-y-1.5">
              <h2
                id="protect-streak-title"
                className="font-display font-extrabold text-xl sm:text-2xl tracking-tight text-[#0f172a] dark:text-white"
              >
                Protect Your Streak
              </h2>
              <p className="text-xs sm:text-[13px] text-[#334155] dark:text-slate-300 leading-relaxed font-medium">
                When you miss a day of reading, using a Streak Freeze marks that day as frozen so your reading streak remains unbroken.
              </p>
            </div>

            {/* Token Inventory Row */}
            <div className="flex items-center gap-2 text-sm font-bold">
              <span className="text-[#1e293b] dark:text-slate-100">Your Freeze Tokens:</span>
              <span className="font-display text-base font-extrabold text-[#0284c7] dark:text-[#38bdf8] tabular-nums">
                {freezeTokens}
              </span>
            </div>

            {/* Selected Single Date Card */}
            {selectedDateKey && isTargetValidMissed ? (
              <div className="rounded-2xl p-3.5 bg-white/75 dark:bg-[#0d121d]/85 border border-sky-500/20 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] uppercase tracking-wider font-bold text-[#475569] dark:text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    Selected Missed Day
                  </span>
                  <span className="text-[11px] font-semibold text-[#64748b] dark:text-slate-400 tabular-nums">
                    {formatActiveDuration(dailyActivitySeconds[selectedDateKey] || 0)} read
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-sky-500/12 dark:bg-[#16253f] border border-sky-500/25">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[#0284c7] dark:bg-[#2563eb] text-white flex items-center justify-center shrink-0">
                      <StreakSnowflakeIcon className="w-4 h-4" />
                    </span>
                    <span className="font-display font-bold text-sm text-[#0f172a] dark:text-white truncate">
                      {formatReadableDate(selectedDateKey)}
                    </span>
                  </div>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-700 dark:text-rose-300 shrink-0">
                    Missed
                  </span>
                </div>

                <p className="text-xs font-semibold text-[#1e3a8a] dark:text-sky-200 leading-relaxed">
                  Applying 1 Freeze Token will make <span className="font-bold">{formatReadableDate(selectedDateKey)}</span> count toward your streak.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl p-3.5 bg-emerald-500/12 border border-emerald-500/25 flex items-center gap-2.5 text-xs">
                <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                  No missed days found — your streak is already protected!
                </p>
              </div>
            )}

            {/* Secret Codeword Unlock Box (revealed only after 7 continuous clicks on the Freeze shield) */}
            {isSecretUnlocked && (
              <form
                onSubmit={handleSecretSubmit}
                className="rounded-2xl p-3.5 bg-white/85 dark:bg-[#0d1628]/95 border border-sky-500/35 dark:border-sky-400/30 shadow-sm space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-200"
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="protect-streak-secret-codeword"
                    className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-extrabold text-[#0369a1] dark:text-sky-300"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>Secret Codeword</span>
                  </label>
                  <span className="text-[10px] font-bold text-[#64748b] dark:text-slate-400">
                    +5 Tokens
                  </span>
                </div>

                <div className="flex flex-col xs:flex-row items-stretch xs:items-center gap-2">
                  <input
                    ref={secretInputRef}
                    id="protect-streak-secret-codeword"
                    type="text"
                    value={secretCode}
                    onChange={(e) => {
                      setSecretCode(e.target.value);
                      if (secretError) setSecretError(null);
                    }}
                    placeholder="Enter codeword"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="flex-1 min-w-0 min-h-10 px-3 py-2 rounded-xl bg-white dark:bg-[#08101e] text-[#0f172a] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-sky-500/30 dark:border-sky-400/25 focus:outline-none focus:ring-2 focus:ring-sky-500/60 text-xs sm:text-sm font-mono font-bold tracking-widest"
                  />
                  <button
                    type="submit"
                    className="min-h-10 px-4 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-[#04101f] font-display font-bold text-xs sm:text-sm transition-all active:scale-95 cursor-pointer shrink-0 whitespace-nowrap shadow-xs"
                  >
                    Unlock
                  </button>
                </div>

                {secretError && (
                  <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    {secretError}
                  </p>
                )}

                {secretSuccess && (
                  <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{secretSuccess}</span>
                  </p>
                )}
              </form>
            )}

            {/* Primary Action Button strictly labeled "Use" */}
            <button
              type="button"
              onClick={handleUseClick}
              disabled={!canUseFreeze}
              className={`w-full min-h-12 py-3 px-6 rounded-full font-display font-bold text-base tracking-wide transition-all whitespace-nowrap cursor-pointer ${
                canUseFreeze
                  ? 'bg-gradient-to-r from-[#2563eb] via-[#1d4ed8] to-[#0284c7] hover:brightness-110 active:scale-[0.985] text-white shadow-lg shadow-blue-600/30'
                  : 'bg-black/10 dark:bg-white/10 text-[#64748b] dark:text-slate-400 cursor-not-allowed'
              }`}
            >
              Use
            </button>

            {/* Helpful hint & weekend spin shortcut when 0 tokens */}
            {freezeTokens === 0 ? (
              <div className="flex flex-col items-center gap-2 pt-0.5 text-center">
                <p className="text-[11px] font-medium text-[#475569] dark:text-slate-400">
                  Earn free Streak Freeze tokens every Saturday &amp; Sunday on the Weekend Spin.
                </p>
                {isWeekendSpinAvailable && onOpenWeekendSpin && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenWeekendSpin();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-bold text-[#9a3412] dark:text-amber-300 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Open Weekend Spin Wheel</span>
                  </button>
                )}
              </div>
            ) : (
              <p className="text-center text-[11px] font-medium text-[#475569] dark:text-slate-400 leading-relaxed">
                1 Freeze Token protects 1 missed day so your streak continuity stays intact.
              </p>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
