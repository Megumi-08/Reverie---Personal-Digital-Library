import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, History, Sparkles, CheckCircle2, Lock } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { StreakSnowflakeIcon } from './StreakFreezeArtwork';
import { StreakFreezeSpinRecord } from '../types';
import { getNextWeekdayRoast } from '../utils/streakHumor';

export interface WheelRewardSlot {
  id: string;
  label: string;
  tokens: number;
  tier: 'single' | 'double' | 'triple' | 'jackpot';
  weight: number;
  tag?: string;
  colorLight: string;
  colorDark: string;
}

const WHEEL_REWARD_SLOTS: WheelRewardSlot[] = [
  { id: 'slot-1', label: 'Streak Freeze', tokens: 1, tier: 'single', weight: 34, colorLight: '#F4ECE6', colorDark: '#2A223B' },
  { id: 'slot-2', label: 'Streak Freeze', tokens: 2, tier: 'double', weight: 20, colorLight: '#E0F2FE', colorDark: '#1E3A5F' },
  { id: 'slot-3', label: 'Streak Freeze', tokens: 1, tier: 'single', weight: 22, colorLight: '#EFE6F9', colorDark: '#352652' },
  { id: 'slot-4', label: 'Streak Freeze', tokens: 3, tier: 'triple', weight: 9, tag: 'Rare', colorLight: '#FEF3C7', colorDark: '#4B3219' },
  { id: 'slot-5', label: 'Streak Freeze', tokens: 2, tier: 'double', weight: 12, colorLight: '#CCFBF1', colorDark: '#163A38' },
  { id: 'slot-6', label: 'Streak Freeze', tokens: 5, tier: 'jackpot', weight: 3, tag: 'Jackpot', colorLight: '#FDE68A', colorDark: '#5D350A' },
];

const SLICE_COUNT = WHEEL_REWARD_SLOTS.length;
const SLICE_ANGLE = 360 / SLICE_COUNT; // 60deg per segment
const SPIN_DURATION_MS = 4200;

function pickWeightedSlotIndex(): number {
  const totalWeight = WHEEL_REWARD_SLOTS.reduce((acc, s) => acc + s.weight, 0);
  let r = Math.random() * totalWeight;
  for (let i = 0; i < WHEEL_REWARD_SLOTS.length; i++) {
    r -= WHEEL_REWARD_SLOTS[i].weight;
    if (r <= 0) return i;
  }
  return 0;
}

function playSpinTone(freq: number, durationMs = 55, gainLevel = 0.04): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(gainLevel, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, durationMs + 100);
  } catch {
    // AudioContext optional
  }
}

function playWinChord(): void {
  playSpinTone(587.33, 140, 0.06);
  window.setTimeout(() => playSpinTone(783.99, 160, 0.06), 90);
  window.setTimeout(() => playSpinTone(1046.5, 240, 0.07), 180);
}

// Compute SVG pie wedge path centered at (150,150) with radius r; 0deg is straight up (12 o'clock)
function describeSlice(index: number, radius = 142): string {
  const startDeg = index * SLICE_ANGLE;
  const endDeg = startDeg + SLICE_ANGLE;
  const startRad = ((startDeg - 90) * Math.PI) / 180;
  const endRad = ((endDeg - 90) * Math.PI) / 180;
  const x1 = 150 + radius * Math.cos(startRad);
  const y1 = 150 + radius * Math.sin(startRad);
  const x2 = 150 + radius * Math.cos(endRad);
  const y2 = 150 + radius * Math.sin(endRad);
  return `M 150 150 L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

interface StreakSpinWheelModalProps {
  isOpen: boolean;
  onClose: () => void;
  canSpinToday: boolean;
  isWeekend: boolean;
  freezeTokens: number;
  spinHistory?: StreakFreezeSpinRecord[];
  onWinTokens: (tokens: number, slotLabel: string) => void;
}

export const StreakSpinWheelModal: React.FC<StreakSpinWheelModalProps> = ({
  isOpen,
  onClose,
  canSpinToday,
  isWeekend,
  freezeTokens,
  spinHistory = [],
  onWinTokens,
}) => {
  const finishTimerRef = useRef<number | null>(null);
  const tickRafRef = useRef<number | null>(null);

  const [isSpinning, setIsSpinning] = useState(false);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [wonSlot, setWonSlot] = useState<WheelRewardSlot | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [localWeekdayRoast, setLocalWeekdayRoast] = useState<string>('');
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const htmlEl = document.documentElement;
    const sync = () => setIsDarkTheme(htmlEl.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(htmlEl, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const clearTimers = useCallback(() => {
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (tickRafRef.current !== null) {
      window.cancelAnimationFrame(tickRafRef.current);
      tickRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      clearTimers();
      setIsSpinning(false);
      setWonSlot(null);
      setShowHistory(false);
      return;
    }

    if (!isWeekend) {
      setLocalWeekdayRoast(getNextWeekdayRoast());
    }

    return () => {
      clearTimers();
    };
  }, [isOpen, isWeekend, clearTimers]);

  const handleSpin = () => {
    if (!isWeekend) {
      setLocalWeekdayRoast(getNextWeekdayRoast());
      return;
    }
    if (!canSpinToday || isSpinning) return;

    const winnerIdx = pickWeightedSlotIndex();
    const winnerSlot = WHEEL_REWARD_SLOTS[winnerIdx];

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      const targetAngle = 360 - (winnerIdx * SLICE_ANGLE + SLICE_ANGLE / 2);
      setRotationDeg((prev) => prev + ((targetAngle - (prev % 360) + 360) % 360));
      setWonSlot(winnerSlot);
      playWinChord();
      onWinTokens(winnerSlot.tokens, winnerSlot.label);
      return;
    }

    setIsSpinning(true);
    setWonSlot(null);
    setShowHistory(false);

    // Strictly monotonic clockwise rotation: 6 full spins + exact offset so winning slice center aligns under 12 o'clock pointer
    const winnerCenterDeg = winnerIdx * SLICE_ANGLE + SLICE_ANGLE / 2;
    const desiredMod = (360 - winnerCenterDeg + 360) % 360;
    const currentMod = ((rotationDeg % 360) + 360) % 360;
    const forwardDelta = (desiredMod - currentMod + 360) % 360;
    const fullSpins = 6 * 360;
    const nextTotalRotation = rotationDeg + fullSpins + forwardDelta;

    setRotationDeg(nextTotalRotation);

    // Subtle synchronized tick sound matching wheel deceleration via requestAnimationFrame
    let lastSliceIdx = -1;
    const startMs = performance.now();
    const startAngle = rotationDeg;
    const totalDelta = nextTotalRotation - startAngle;
    const easeOut = (t: number) => 1 - Math.pow(1 - t, 3.6);

    const tickLoop = (now: number) => {
      const progress = Math.min(1, (now - startMs) / SPIN_DURATION_MS);
      const currentAngle = startAngle + totalDelta * easeOut(progress);
      const sliceIdx = Math.floor(currentAngle / SLICE_ANGLE);
      if (sliceIdx !== lastSliceIdx) {
        lastSliceIdx = sliceIdx;
        if (progress < 0.96) {
          playSpinTone(420 + (sliceIdx % 6) * 35, 32, 0.024);
        }
      }
      if (progress < 1) {
        tickRafRef.current = window.requestAnimationFrame(tickLoop);
      }
    };
    tickRafRef.current = window.requestAnimationFrame(tickLoop);

    finishTimerRef.current = window.setTimeout(() => {
      setIsSpinning(false);
      setWonSlot(winnerSlot);
      playWinChord();
      onWinTokens(winnerSlot.tokens, winnerSlot.label);
      finishTimerRef.current = null;
    }, SPIN_DURATION_MS + 60);
  };

  const effectiveCanSpin = isWeekend && canSpinToday;
  const recentFourHistory = spinHistory.slice(-4).reverse();

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={() => {
        if (!isSpinning) onClose();
      }}
      disableEscape={isSpinning}
      closeOnBackdrop={!isSpinning}
      ariaLabelledBy="streak-faded-wheel-title"
      backdropClassName="!items-center !p-3 sm:!p-4"
      panelClassName="w-full max-w-[372px] sm:max-w-[420px] outline-none"
    >
      <div className="relative w-full max-h-[90dvh] overflow-y-auto rounded-3xl sm:rounded-[28px] shadow-2xl border border-[#231A26]/10 dark:border-white/12 bg-[#FAF6F2] dark:bg-[#221C30] text-[#231A26] dark:text-[#F6F2FA] pb-4">
        {/* Top Header */}
        <div className="relative px-4 sm:px-5 py-3 bg-gradient-to-r from-[#C2410C] via-[#9A3412] to-[#6D28D9] text-white flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={isSpinning}
            onClick={onClose}
            aria-label="Close reward wheel"
            className="min-h-9 min-w-9 rounded-full hover:bg-white/15 disabled:opacity-40 flex items-center justify-center text-white/90 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>

          <h2
            id="streak-faded-wheel-title"
            className="font-display font-bold text-sm sm:text-[17px] tracking-tight text-center truncate"
          >
            Weekend Reward Wheel
          </h2>

          <button
            type="button"
            disabled={isSpinning}
            onClick={() => setShowHistory((v) => !v)}
            aria-label={showHistory ? 'Show spin wheel' : 'View last 4 weekend spins'}
            title={showHistory ? 'Back to Wheel' : 'Weekend Spin History'}
            className={`min-h-9 min-w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
              showHistory ? 'bg-white/25 text-amber-200' : 'hover:bg-white/15 text-white/90'
            }`}
          >
            <History className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Status & Token Balance Strip */}
        <div className="px-4 sm:px-5 pt-3 pb-2 flex items-center justify-between gap-1.5 flex-wrap">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0F766E]/12 dark:bg-[#2DD4BF]/14 border border-[#0F766E]/25 dark:border-[#2DD4BF]/30 text-[#0F766E] dark:text-[#2DD4BF] text-xs font-bold tabular-nums">
            <StreakSnowflakeIcon className="w-3.5 h-3.5" />
            <span>Freeze Cards: {freezeTokens}</span>
          </div>

          <span
            className={`text-[11px] font-bold px-2.5 py-1 rounded-full border inline-flex items-center gap-1 whitespace-nowrap ${
              effectiveCanSpin
                ? 'bg-[#C2410C]/12 dark:bg-[#FB923C]/16 text-[#C2410C] dark:text-[#FB923C] border-[#C2410C]/30 dark:border-[#FB923C]/30'
                : 'bg-[#231A26]/6 dark:bg-white/8 text-[#5E5163] dark:text-[#B5A9C4] border-[#231A26]/10 dark:border-white/10'
            }`}
          >
            {!isWeekend && <Lock className="w-3 h-3 shrink-0" />}
            <span>
              {effectiveCanSpin
                ? '1 Free Spin Ready'
                : isWeekend
                ? 'Spun Today'
                : 'Sat & Sun Only'}
            </span>
          </span>
        </div>

        {showHistory ? (
          <div className="px-4 sm:px-5 py-2 space-y-3">
            <div className="p-3.5 rounded-2xl bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#231A26]/8 dark:border-white/10 space-y-1.5">
              <p className="text-xs font-bold text-[#231A26] dark:text-[#F6F2FA] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#C2410C] dark:text-[#FB923C]" />
                How Weekend Spins Work
              </p>
              <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] leading-relaxed">
                Every Saturday and Sunday unlocks one free spin for Streak Freeze cards. Protect any missed day in your Streak Calendar to keep your streak alive.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <p className="text-[11px] uppercase tracking-wider font-bold text-[#5E5163] dark:text-[#B5A9C4]">
                  Last 4 Weekend Spins
                </p>
                <span className="text-[10px] font-semibold text-[#5E5163]/80 dark:text-[#B5A9C4]/80 tabular-nums">
                  {recentFourHistory.length} / 4 shown
                </span>
              </div>

              {recentFourHistory.length === 0 ? (
                <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] px-3 py-5 text-center rounded-2xl bg-[#F4ECE6]/70 dark:bg-[#2A223B]/70">
                  No spins recorded yet. Spin this weekend to earn your first Streak Freeze card!
                </p>
              ) : (
                <div className="space-y-1.5">
                  {recentFourHistory.map((rec, idx) => (
                    <div
                      key={`${rec.date}-${idx}`}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#231A26]/6 dark:border-white/8 text-xs"
                    >
                      <span className="font-semibold text-[#231A26] dark:text-[#F6F2FA] tabular-nums">
                        {rec.date}
                      </span>
                      <span className="font-bold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums">
                        +{rec.rewardTokens} Streak Freeze{rec.rewardTokens > 1 ? 's' : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="w-full min-h-11 rounded-full bg-[#231A26]/8 dark:bg-white/10 hover:bg-[#231A26]/12 dark:hover:bg-white/15 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
            >
              Back to Wheel
            </button>
          </div>
        ) : (
          <div className="px-4 sm:px-5 pt-1 space-y-3.5">
            {!isWeekend && localWeekdayRoast && (
              <div className="rounded-2xl p-3 bg-[#C2410C]/10 dark:bg-[#FB923C]/12 border border-[#C2410C]/25 dark:border-[#FB923C]/25 space-y-1">
                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-[#C2410C] dark:text-[#FB923C]">
                  <Lock className="w-3 h-3" />
                  Locked Until Weekend
                </span>
                <p className="editorial-quote text-xs font-semibold text-[#231A26] dark:text-[#F6F2FA] leading-snug">
                  &ldquo;{localWeekdayRoast}&rdquo;
                </p>
              </div>
            )}

            {wonSlot && (
              <div className="rounded-2xl p-3 bg-[#0F766E]/12 dark:bg-[#2DD4BF]/14 border border-[#0F766E]/30 dark:border-[#2DD4BF]/30 flex items-center gap-2.5 animate-in fade-in duration-300">
                <div className="w-9 h-9 rounded-xl bg-[#0F766E]/20 dark:bg-[#2DD4BF]/20 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-display font-bold text-sm text-[#231A26] dark:text-[#F6F2FA]">
                    Won +{wonSlot.tokens} Streak Freeze{wonSlot.tokens > 1 ? 's' : ''}!
                  </p>
                  <p className="text-[11px] font-medium text-[#5E5163] dark:text-[#B5A9C4]">
                    Added to your Streak Calendar inventory.
                  </p>
                </div>
              </div>
            )}

            {/* Smooth Single-Direction Circular Prize Wheel */}
            <div className={`relative mx-auto w-[264px] h-[264px] sm:w-[292px] sm:h-[292px] flex items-center justify-center select-none ${!isWeekend ? 'opacity-80' : ''}`}>
              {/* Fixed 12 o'clock golden pointer */}
              <div
                aria-hidden="true"
                className="absolute -top-1 left-1/2 -translate-x-1/2 z-20 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]"
              >
                <svg width="28" height="30" viewBox="0 0 28 30" fill="none">
                  <path d="M14 29L2 4H26L14 29Z" fill="#FB923C" stroke="#FAF6F2" strokeWidth="2.5" strokeLinejoin="round" />
                </svg>
              </div>

              {/* Rotating Wheel Disc (single GPU-composited clockwise transform) */}
              <div
                className="w-full h-full rounded-full p-2 bg-gradient-to-br from-[#C2410C] via-[#6D28D9] to-[#0F766E] shadow-[0_14px_34px_-10px_rgba(35,26,38,0.45)] dark:shadow-[0_14px_36px_-8px_rgba(0,0,0,0.75)] will-change-transform"
                style={{
                  transform: `rotate(${rotationDeg}deg)`,
                  transition: isSpinning
                    ? `transform ${SPIN_DURATION_MS}ms cubic-bezier(0.12, 0.85, 0.14, 1)`
                    : 'none',
                }}
              >
                <svg viewBox="0 0 300 300" className="w-full h-full rounded-full">
                  {WHEEL_REWARD_SLOTS.map((slot, idx) => {
                    const midDeg = idx * SLICE_ANGLE + SLICE_ANGLE / 2;
                    const midRad = ((midDeg - 90) * Math.PI) / 180;
                    const textR = 96;
                    const tx = 150 + textR * Math.cos(midRad);
                    const ty = 150 + textR * Math.sin(midRad);
                    const fill = isDarkTheme ? slot.colorDark : slot.colorLight;
                    const ink = isDarkTheme ? '#F6F2FA' : '#231A26';
                    const subInk =
                      slot.tier === 'jackpot'
                        ? isDarkTheme ? '#FDE68A' : '#92400E'
                        : isDarkTheme ? '#2DD4BF' : '#0F766E';

                    return (
                      <g key={slot.id}>
                        <path
                          d={describeSlice(idx, 146)}
                          fill={fill}
                          stroke={isDarkTheme ? 'rgba(255,255,255,0.12)' : 'rgba(35,26,38,0.10)'}
                          strokeWidth="1.5"
                        />
                        <g transform={`translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) rotate(${midDeg})`}>
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            y="-10"
                            fill={ink}
                            fontSize="22"
                            fontWeight="800"
                            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                          >
                            ×{slot.tokens}
                          </text>
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            y="12"
                            fill={subInk}
                            fontSize="10"
                            fontWeight="700"
                            letterSpacing="0.06em"
                            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                          >
                            {slot.tag ? slot.tag.toUpperCase() : 'FREEZE'}
                          </text>
                        </g>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Stationary Center Hub */}
              <div className="absolute z-10 w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full bg-[#FAF6F2] dark:bg-[#221C30] border-4 border-[#C2410C] dark:border-[#FB923C] shadow-lg flex flex-col items-center justify-center pointer-events-none">
                <StreakSnowflakeIcon className="w-6 h-6 text-[#0F766E] dark:text-[#2DD4BF]" />
              </div>
            </div>

            {/* Spin Button */}
            <button
              type="button"
              onClick={handleSpin}
              disabled={!effectiveCanSpin || isSpinning}
              className={`w-full min-h-12 py-3 px-6 rounded-full font-display font-bold text-sm sm:text-base tracking-wide transition-all whitespace-nowrap shadow-lg cursor-pointer ${
                isSpinning
                  ? 'bg-[#C2410C] dark:bg-[#FB923C] text-white dark:text-[#171321] opacity-90 cursor-wait'
                  : effectiveCanSpin
                  ? 'bg-[#C2410C] dark:bg-[#FB923C] hover:brightness-110 active:scale-[0.985] text-white dark:text-[#171321] shadow-[#C2410C]/25 dark:shadow-[#FB923C]/20'
                  : 'bg-[#231A26]/10 dark:bg-white/10 text-[#5E5163] dark:text-[#B5A9C4] shadow-none cursor-not-allowed'
              }`}
            >
              {!isWeekend
                ? 'Opens Next Weekend'
                : isSpinning
                ? 'Spinning...'
                : canSpinToday
                ? 'Spin Wheel'
                : 'Already Spun Today'}
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
