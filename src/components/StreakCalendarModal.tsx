import React, { useState, useMemo, useEffect } from 'react';
import {
  Flame,
  ChevronLeft,
  ChevronRight,
  X,
  CheckCircle2,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { ModalShell } from './ModalShell';
import { ProtectStreakSheet } from './ProtectStreakSheet';
import { StreakSnowflakeIcon } from './StreakFreezeArtwork';
import {
  STREAK_MIN_SECONDS,
  toLocalDateKey,
  formatActiveDuration,
} from '../utils/streakTracker';

interface StreakCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentStreak: number;
  dailyActivitySeconds: Record<string, number>;
  frozenDates?: string[];
  freezeTokens?: number;
  isWeekendSpinAvailable?: boolean;
  onOpenWeekendSpin?: () => void;
  onUseStreakFreeze?: (dateKey: string) => void;
  onGrantFreezeTokens?: (tokens: number) => void;
}

interface CalendarDayCell {
  dateKey: string;
  dayNumber: number;
  inMonth: boolean;
  activeSeconds: number;
  isQualified: boolean;
  isFrozen: boolean;
  isStreakAble: boolean;
  isToday: boolean;
  isPast: boolean;
  isFuture: boolean;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const StreakCalendarModal: React.FC<StreakCalendarModalProps> = ({
  isOpen,
  onClose,
  currentStreak,
  dailyActivitySeconds,
  frozenDates = [],
  freezeTokens = 0,
  isWeekendSpinAvailable = false,
  onOpenWeekendSpin,
  onUseStreakFreeze,
  onGrantFreezeTokens,
}) => {
  const todayKey = toLocalDateKey(new Date());
  const nowDate = useMemo(() => new Date(), []);

  const [viewYear, setViewYear] = useState<number>(() => nowDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => nowDate.getMonth()); // 0-indexed
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [protectTargetDate, setProtectTargetDate] = useState<string | null>(null);
  const [showProtectSheet, setShowProtectSheet] = useState(false);

  const frozenDateSet = useMemo(() => new Set(frozenDates), [frozenDates]);

  // Reset viewed month & selected day cleanly each time the modal opens
  useEffect(() => {
    if (isOpen) {
      const current = new Date();
      setViewYear(current.getFullYear());
      setViewMonth(current.getMonth());
      setSelectedDateKey(toLocalDateKey(current));
      setShowProtectSheet(false);
      setProtectTargetDate(null);
    }
  }, [isOpen]);

  const monthTitle = useMemo(() => {
    return new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
  }, [viewYear, viewMonth]);

  const isCurrentMonthView =
    viewYear === nowDate.getFullYear() && viewMonth === nowDate.getMonth();

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    const today = new Date();
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDateKey(toLocalDateKey(today));
  };

  // Build week rows aligned strictly to Sun–Sat columns
  const { weeks, checkInDaysCount, frozenDaysCount, monthMissedDateKeys } = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = firstOfMonth.getDay(); // 0 (Sun) - 6 (Sat)
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const flatCells: (CalendarDayCell | null)[] = [];
    for (let i = 0; i < startOffset; i++) {
      flatCells.push(null);
    }

    let checkIns = 0;
    let frozenCount = 0;
    const missedKeys: string[] = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const secs = dailyActivitySeconds[dateKey] || 0;
      const isQualified = secs >= STREAK_MIN_SECONDS;
      const isFrozen = !isQualified && frozenDateSet.has(dateKey);
      const isStreakAble = isQualified || isFrozen;
      const isToday = dateKey === todayKey;
      const isPast = dateKey < todayKey;
      const isFuture = dateKey > todayKey;

      if (isQualified) {
        checkIns += 1;
      } else if (isFrozen) {
        frozenCount += 1;
      } else if (isPast) {
        missedKeys.push(dateKey);
      }

      flatCells.push({
        dateKey,
        dayNumber: day,
        inMonth: true,
        activeSeconds: secs,
        isQualified,
        isFrozen,
        isStreakAble,
        isToday,
        isPast,
        isFuture,
      });
    }

    while (flatCells.length % 7 !== 0) {
      flatCells.push(null);
    }

    const groupedWeeks: (CalendarDayCell | null)[][] = [];
    for (let i = 0; i < flatCells.length; i += 7) {
      groupedWeeks.push(flatCells.slice(i, i + 7));
    }

    return {
      weeks: groupedWeeks,
      checkInDaysCount: checkIns,
      frozenDaysCount: frozenCount,
      monthMissedDateKeys: missedKeys,
    };
  }, [viewYear, viewMonth, dailyActivitySeconds, frozenDateSet, todayKey]);

  // Also include recent missed days (last 45 days) so Frozen Days card shortcut works smoothly
  const recentMissedDateKeys = useMemo(() => {
    const keys = new Set(monthMissedDateKeys);
    const now = new Date();
    for (let i = 1; i <= 45; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const dk = toLocalDateKey(d);
      const secs = dailyActivitySeconds[dk] || 0;
      if (secs < STREAK_MIN_SECONDS && !frozenDateSet.has(dk)) {
        keys.add(dk);
      }
    }
    return Array.from(keys).sort((a, b) => (a > b ? -1 : 1));
  }, [monthMissedDateKeys, dailyActivitySeconds, frozenDateSet]);

  const todaySeconds = dailyActivitySeconds[todayKey] || 0;
  const todayQualified = todaySeconds >= STREAK_MIN_SECONDS;
  const todayRemainingMins = Math.max(1, Math.ceil((STREAK_MIN_SECONDS - todaySeconds) / 60));

  const selectedDayInfo = useMemo(() => {
    const secs = dailyActivitySeconds[selectedDateKey] || 0;
    const isQualified = secs >= STREAK_MIN_SECONDS;
    const isFrozen = !isQualified && frozenDateSet.has(selectedDateKey);
    const isToday = selectedDateKey === todayKey;
    const isPast = selectedDateKey < todayKey;
    const isFuture = selectedDateKey > todayKey;
    const [y, m, d] = selectedDateKey.split('-').map((n) => parseInt(n, 10));
    const formattedDate =
      y && m && d
        ? new Date(y, m - 1, d).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        : selectedDateKey;

    return {
      formattedDate,
      secs,
      isQualified,
      isFrozen,
      isToday,
      isPast,
      isFuture,
    };
  }, [selectedDateKey, dailyActivitySeconds, frozenDateSet, todayKey]);

  const openProtectForDate = (dateKey?: string | null) => {
    setProtectTargetDate(dateKey || null);
    setShowProtectSheet(true);
  };

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        ariaLabelledBy="streak-calendar-title"
        panelClassName="w-full max-w-[430px] max-h-[92dvh] rounded-[28px] overflow-hidden shadow-2xl border border-white/25 dark:border-white/10 bg-[#faf6ef] dark:bg-[#101014] flex flex-col animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Top Hero Banner */}
        <div className="relative px-5 sm:px-6 pt-5 pb-5 overflow-hidden shrink-0 bg-gradient-to-br from-[#7c2d12] via-[#9a3412] to-[#c2410c] dark:from-[#431026] dark:via-[#5e1530] dark:to-[#29101a] text-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 -bottom-10 w-44 h-44 rounded-full bg-gradient-to-tr from-amber-400/40 via-orange-400/25 to-transparent blur-2xl"
          />

          <div className="relative z-10 flex items-start justify-between gap-3">
            <div>
              <div className="flex items-baseline gap-2.5">
                <span
                  id="streak-calendar-title"
                  className="font-display font-extrabold text-4xl sm:text-5xl tracking-tight leading-none tabular-nums drop-shadow-sm"
                >
                  {currentStreak}
                </span>
                <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-amber-200/95">
                  {currentStreak === 1 ? 'day streak!' : 'days streak!'}
                </span>
              </div>

              <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/25 border border-white/15 text-[11px] font-semibold text-amber-100">
                {todayQualified ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>Today achieved ({formatActiveDuration(todaySeconds)})</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span>
                      {formatActiveDuration(todaySeconds)} / 2 min today ({todayRemainingMins}m left)
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div
                aria-hidden="true"
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-amber-400/30 to-orange-600/35 border border-amber-300/35 flex items-center justify-center shadow-lg"
              >
                <Flame className="w-7 h-7 sm:w-8 sm:h-8 text-amber-300 fill-amber-400 drop-shadow-[0_2px_10px_rgba(251,191,36,0.55)]" />
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close streak calendar"
                className="min-h-10 min-w-10 rounded-full bg-black/25 hover:bg-black/45 border border-white/15 flex items-center justify-center text-white/90 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Calendar Sheet Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 bg-[#faf6ef] dark:bg-[#101014] text-[#2c241d] dark:text-[#f4efe8]">
          {/* Month Navigation Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="font-display font-bold text-lg sm:text-xl text-[#2c241d] dark:text-[#f4efe8]">
                {monthTitle}
              </h3>
              {!isCurrentMonthView && (
                <button
                  type="button"
                  onClick={handleJumpToday}
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-[#b45309] dark:text-amber-300 border border-amber-500/25 hover:bg-amber-500/25 transition-colors cursor-pointer"
                >
                  Today
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Previous month"
                className="min-h-9 min-w-9 rounded-full surface-inset hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#2c241d] dark:text-[#f4efe8] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Next month"
                className="min-h-9 min-w-9 rounded-full surface-inset hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#2c241d] dark:text-[#f4efe8] transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Two Stat Cards (Screenshot 1): Check-in Days & Frozen Days */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-2xl surface-inset flex items-center gap-2.5 border border-orange-500/20 dark:border-white/[0.08]">
              <div className="w-9 h-9 rounded-xl bg-orange-500/15 text-[#ea580c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <Flame className="w-4 h-4 fill-current" />
              </div>
              <div className="min-w-0">
                <div className="font-display font-bold text-sm sm:text-base text-[#ea580c] dark:text-orange-400 tabular-nums leading-tight">
                  {checkInDaysCount} {checkInDaysCount === 1 ? 'day' : 'days'}
                </div>
                <div className="text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                  Check-in Days
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openProtectForDate(recentMissedDateKeys[0] || null)}
              className="text-left p-3 rounded-2xl surface-inset flex items-center justify-between gap-2 border border-sky-500/20 dark:border-white/[0.08] hover:border-sky-500/45 transition-all active:scale-[0.985] cursor-pointer group"
              title="Open Streak Freeze protection"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <StreakSnowflakeIcon className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm sm:text-base text-sky-700 dark:text-sky-400 tabular-nums leading-tight">
                    {frozenDaysCount} {frozenDaysCount === 1 ? 'day' : 'days'}
                  </div>
                  <div className="text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    Frozen Days
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-sky-600/75 dark:text-sky-400/75 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>
          </div>

          {/* Sun - Sat Weekday Labels */}
          <div className="space-y-1.5 pt-1">
            <div className="grid grid-cols-7 text-center">
              {WEEKDAY_LABELS.map((day) => (
                <span
                  key={day}
                  className="text-[11px] font-semibold text-[#7a6b5a] dark:text-[#9c9489] tracking-wide"
                >
                  {day}
                </span>
              ))}
            </div>

            {/* Connected Streak Pill Rows (bridging Active Orange + Frozen Ice-Blue Days) */}
            <div className="space-y-1.5">
              {weeks.map((week, rowIdx) => (
                <div key={`week-${rowIdx}`} className="grid grid-cols-7 items-center">
                  {week.map((cell, colIdx) => {
                    if (!cell) {
                      return <div key={`empty-${rowIdx}-${colIdx}`} className="h-10 sm:h-11" />;
                    }

                    const prevCell = colIdx > 0 ? week[colIdx - 1] : null;
                    const nextCell = colIdx < 6 ? week[colIdx + 1] : null;
                    const connectLeft = cell.isStreakAble && Boolean(prevCell?.isStreakAble);
                    const connectRight = cell.isStreakAble && Boolean(nextCell?.isStreakAble);

                    let pillRadiusClass = 'rounded-full mx-0.5';
                    if (cell.isStreakAble) {
                      if (connectLeft && connectRight) {
                        pillRadiusClass = 'rounded-none mx-0';
                      } else if (!connectLeft && connectRight) {
                        pillRadiusClass = 'rounded-l-full rounded-r-none ml-0.5 mr-0';
                      } else if (connectLeft && !connectRight) {
                        pillRadiusClass = 'rounded-r-full rounded-l-none ml-0 mr-0.5';
                      }
                    }

                    const isSelected = selectedDateKey === cell.dateKey;

                    const handleCellClick = () => {
                      setSelectedDateKey(cell.dateKey);
                      // Clicking any missed past day opens "Protect Your Streak" sheet!
                      if (cell.isPast && !cell.isQualified && !cell.isFrozen && onUseStreakFreeze) {
                        openProtectForDate(cell.dateKey);
                      }
                    };

                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        onClick={handleCellClick}
                        aria-label={`${cell.dateKey}: ${
                          cell.isFrozen
                            ? 'Protected with Streak Freeze'
                            : cell.isQualified
                            ? `Streak achieved, ${formatActiveDuration(cell.activeSeconds)}`
                            : cell.isPast
                            ? `Missed streak, tap to freeze`
                            : cell.isToday
                            ? `Today in progress, ${formatActiveDuration(cell.activeSeconds)}`
                            : 'Upcoming day'
                        }`}
                        aria-pressed={isSelected}
                        className={`relative h-10 sm:h-11 flex flex-col items-center justify-center text-xs sm:text-[13px] transition-all cursor-pointer select-none tabular-nums ${pillRadiusClass} ${
                          cell.isFrozen
                            ? 'bg-gradient-to-b from-[#334155]/90 to-[#1e293b]/95 dark:from-[#263246] dark:to-[#182234] text-white font-bold shadow-[0_2px_8px_rgba(14,165,233,0.22)]'
                            : cell.isQualified
                            ? 'bg-gradient-to-b from-[#f97316] to-[#ea580c] text-white font-bold shadow-[0_2px_8px_rgba(234,88,12,0.28)]'
                            : cell.isToday
                            ? 'bg-amber-500/12 border-2 border-dashed border-amber-500/80 text-[#b45309] dark:text-amber-300 font-bold'
                            : cell.isPast
                            ? 'text-[#6b5d4d] dark:text-[#9c9489] hover:bg-black/5 dark:hover:bg-white/5 font-semibold'
                            : 'text-[#b5a999] dark:text-[#4e4c53] hover:bg-black/[0.03] dark:hover:bg-white/[0.03] font-medium'
                        }`}
                      >
                        {cell.isFrozen ? (
                          <span
                            className={`w-8 h-8 rounded-full bg-gradient-to-b from-[#38bdf8] to-[#0284c7] flex items-center justify-center text-white shadow-sm ${
                              isSelected ? 'ring-2 ring-white/90' : ''
                            }`}
                          >
                            <StreakSnowflakeIcon className="w-4.5 h-4.5" />
                          </span>
                        ) : (
                          <>
                            <span
                              className={`relative z-10 leading-none ${
                                isSelected
                                  ? cell.isQualified
                                    ? 'underline decoration-2 underline-offset-4'
                                    : 'text-[#b45309] dark:text-amber-300 font-bold underline decoration-2 underline-offset-4'
                                  : ''
                              }`}
                            >
                              {cell.dayNumber}
                            </span>

                            {/* Subtle missed indicator dot for past days where < 2 mins was reached */}
                            {cell.isPast && !cell.isQualified && (
                              <span
                                aria-hidden="true"
                                className="mt-1 w-1.5 h-1.5 rounded-full bg-rose-500/60 dark:bg-rose-400/55"
                              />
                            )}

                            {/* Today's ring accent when already qualified */}
                            {cell.isToday && cell.isQualified && (
                              <span
                                aria-hidden="true"
                                className="mt-0.5 w-1.5 h-1 rounded-full bg-white/90"
                              />
                            )}
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Selected Day Details Strip + Legend */}
          <div className="pt-2 border-t border-black/8 dark:border-white/10 space-y-2.5">
            <div className="p-2.5 px-3 rounded-2xl surface-inset flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="font-display font-bold text-[#2c241d] dark:text-[#f4efe8]">
                  {selectedDayInfo.formattedDate}
                </span>
                <span className="mx-1.5 text-[#8a7968] dark:text-[#7c766d]">•</span>
                <span
                  className={`font-semibold ${
                    selectedDayInfo.isFrozen
                      ? 'text-sky-700 dark:text-sky-300'
                      : selectedDayInfo.isQualified
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : selectedDayInfo.isFuture
                      ? 'text-[#7a6b5a] dark:text-[#8e877e]'
                      : selectedDayInfo.isToday
                      ? 'text-[#b45309] dark:text-amber-300'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {selectedDayInfo.isFrozen
                    ? 'Frozen with Streak Freeze'
                    : selectedDayInfo.isQualified
                    ? 'Streak achieved'
                    : selectedDayInfo.isFuture
                    ? 'Upcoming day'
                    : selectedDayInfo.isToday
                    ? 'In progress today'
                    : 'Missed streak'}
                </span>
              </div>

              {selectedDayInfo.isPast && !selectedDayInfo.isQualified && !selectedDayInfo.isFrozen && onUseStreakFreeze ? (
                <button
                  type="button"
                  onClick={() => openProtectForDate(selectedDateKey)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/25 text-[11px] font-bold text-sky-700 dark:text-sky-300 shrink-0 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-3 h-3" />
                  <span>Freeze Day</span>
                </button>
              ) : (
                !selectedDayInfo.isFuture && (
                  <span className="text-[11px] font-bold text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums shrink-0">
                    {selectedDayInfo.secs > 0
                      ? `${formatActiveDuration(selectedDayInfo.secs)} active`
                      : selectedDayInfo.isFrozen
                      ? 'Protected'
                      : '0 mins'}
                  </span>
                )
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b3a99b] px-1">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-b from-[#f97316] to-[#ea580c]" />
                  <span>Active (≥2m)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-sky-500 text-white inline-flex items-center justify-center">
                    <StreakSnowflakeIcon className="w-2 h-2" />
                  </span>
                  <span>Frozen</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500/65 dark:bg-rose-400/60" />
                  <span>Missed</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full border-2 border-dashed border-amber-500" />
                  <span>Today</span>
                </span>
              </div>
              <span className="text-[10px] opacity-85 shrink-0 tabular-nums">
                Tokens: {freezeTokens}
              </span>
            </div>
          </div>
        </div>
      </ModalShell>

      {/* Protect Your Streak Sheet (opened via missed calendar day or Frozen Days > button) */}
      {onUseStreakFreeze && (
        <ProtectStreakSheet
          isOpen={showProtectSheet}
          onClose={() => setShowProtectSheet(false)}
          freezeTokens={freezeTokens}
          initialDateKey={protectTargetDate}
          missedDateKeys={recentMissedDateKeys}
          dailyActivitySeconds={dailyActivitySeconds}
          isWeekendSpinAvailable={isWeekendSpinAvailable}
          onOpenWeekendSpin={() => {
            setShowProtectSheet(false);
            onClose();
            onOpenWeekendSpin?.();
          }}
          onUseFreeze={(dateKey) => {
            onUseStreakFreeze(dateKey);
          }}
          onGrantFreezeTokens={onGrantFreezeTokens}
        />
      )}
    </>
  );
};
