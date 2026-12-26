import React, { useEffect, useRef, useState } from 'react';
import { ModalShell } from './ModalShell';

interface ClockTimePickerModalProps {
  isOpen: boolean;
  title: string;
  initialTime: string; // 'HH:MM' 24h
  onCancel: () => void;
  onApply: (nextTime24h: string) => void;
}

const HOUR_TICKS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTE_TICKS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

function parse24hTo12h(hhmm: string): {
  hour12: number;
  minute: number;
  period: 'AM' | 'PM';
} {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
  const h24 = match ? Number.parseInt(match[1], 10) : 20;
  const m = match ? Number.parseInt(match[2], 10) : 0;
  const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12: h12, minute: m, period };
}

function to24hString(hour12: number, minute: number, period: 'AM' | 'PM'): string {
  let h24 = hour12 % 12;
  if (period === 'PM') {
    h24 += 12;
  }
  return `${String(h24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export const ClockTimePickerModal: React.FC<ClockTimePickerModalProps> = ({
  isOpen,
  title,
  initialTime,
  onCancel,
  onApply,
}) => {
  const [mode, setMode] = useState<'hours' | 'minutes'>('hours');
  const [hour12, setHour12] = useState<number>(8);
  const [minute, setMinute] = useState<number>(0);
  const [period, setPeriod] = useState<'AM' | 'PM'>('PM');
  const dialRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    const parsed = parse24hTo12h(initialTime);
    setHour12(parsed.hour12);
    setMinute(parsed.minute);
    setPeriod(parsed.period);
    setMode('hours');
  }, [isOpen, initialTime]);

  const updateFromPointer = (clientX: number, clientY: number, currentMode: 'hours' | 'minutes') => {
    const dial = dialRef.current;
    if (!dial) return;
    const rect = dial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;

    let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (angleDeg < 0) angleDeg += 360;

    if (currentMode === 'hours') {
      const snapped = Math.round(angleDeg / 30) % 12;
      setHour12(snapped === 0 ? 12 : snapped);
    } else {
      const snappedMin = Math.round(angleDeg / 6) % 60;
      setMinute(snappedMin);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    isDraggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
    updateFromPointer(e.clientX, e.clientY, mode);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    updateFromPointer(e.clientX, e.clientY, mode);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    updateFromPointer(e.clientX, e.clientY, mode);
    if (mode === 'hours') {
      setMode('minutes');
    }
  };

  const handAngleDeg = mode === 'hours' ? (hour12 % 12) * 30 : minute * 6;
  const handAngleRad = (handAngleDeg * Math.PI) / 180;
  // SVG coordinate space 240x240, center (120, 120), tick radius 94 (~39.2%)
  const svgEndX = 120 + Math.sin(handAngleRad) * 94;
  const svgEndY = 120 - Math.cos(handAngleRad) * 94;
  const selectorLeftPct = 50 + Math.sin(handAngleRad) * 39.2;
  const selectorTopPct = 50 - Math.cos(handAngleRad) * 39.2;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onCancel}
      ariaLabelledBy="clock-time-picker-title"
      panelClassName="w-full max-w-[340px] sm:max-w-[368px] rounded-3xl apple-glass-frosted border border-white/70 dark:border-white/15 shadow-2xl p-5 sm:p-6 space-y-5 text-[#2c241d] dark:text-[#f4efe8] my-auto select-none"
    >
      {/* Header & Digital Readout */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3
            id="clock-time-picker-title"
            className="font-display font-bold text-sm sm:text-base text-[#2c241d] dark:text-[#f4efe8] truncate"
          >
            {title}
          </h3>
          <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
            {mode === 'hours' ? 'Select hour' : 'Select minute'}
          </p>
        </div>

        {/* Clickable HH:MM Switcher */}
        <div className="flex items-center gap-1 shrink-0 font-mono font-bold text-lg tabular-nums">
          <button
            type="button"
            onClick={() => setMode('hours')}
            aria-label="Pick hour"
            className={`px-2 py-1 rounded-xl transition-colors cursor-pointer ${
              mode === 'hours'
                ? 'bg-[#2563eb] text-white shadow-xs'
                : 'bg-black/5 dark:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] hover:bg-black/10 dark:hover:bg-white/15'
            }`}
          >
            {String(hour12).padStart(2, '0')}
          </button>
          <span className="text-[#6b5d4d] dark:text-[#b3a99b]">:</span>
          <button
            type="button"
            onClick={() => setMode('minutes')}
            aria-label="Pick minute"
            className={`px-2 py-1 rounded-xl transition-colors cursor-pointer ${
              mode === 'minutes'
                ? 'bg-[#2563eb] text-white shadow-xs'
                : 'bg-black/5 dark:bg-white/10 text-[#2c241d] dark:text-[#f4efe8] hover:bg-black/10 dark:hover:bg-white/15'
            }`}
          >
            {String(minute).padStart(2, '0')}
          </button>
        </div>
      </div>

      {/* Circular Analog Clock Face */}
      <div className="flex justify-center">
        <div
          ref={dialRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            isDraggingRef.current = false;
          }}
          role="slider"
          aria-label={mode === 'hours' ? 'Clock hour dial' : 'Clock minute dial'}
          aria-valuemin={mode === 'hours' ? 1 : 0}
          aria-valuemax={mode === 'hours' ? 12 : 59}
          aria-valuenow={mode === 'hours' ? hour12 : minute}
          style={{ touchAction: 'none' }}
          className="relative w-[240px] h-[240px] sm:w-[256px] sm:h-[256px] rounded-full bg-[#eef0f4] dark:bg-white/10 border border-black/5 dark:border-white/10 shadow-inner cursor-pointer"
        >
          {/* Clock Hand Line & Center Pivot */}
          <svg
            viewBox="0 0 240 240"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <line
              x1={120}
              y1={120}
              x2={svgEndX}
              y2={svgEndY}
              stroke="#3b82f6"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx={120} cy={120} r="4.5" fill="#3b82f6" />
          </svg>

          {/* Active Blue Selector Circle */}
          <div
            style={{
              left: `${selectorLeftPct}%`,
              top: `${selectorTopPct}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#2563eb] shadow-md pointer-events-none flex items-center justify-center text-white text-sm font-bold tabular-nums"
          >
            {mode === 'hours' ? hour12 : String(minute).padStart(2, '0')}
          </div>

          {/* 12 Dial Numbers */}
          {(mode === 'hours' ? HOUR_TICKS : MINUTE_TICKS).map((val, idx) => {
            const angleRad = ((idx * 30 - 90) * Math.PI) / 180;
            const leftPct = 50 + Math.cos(angleRad) * 39.2;
            const topPct = 50 + Math.sin(angleRad) * 39.2;
            const isActive = mode === 'hours' ? hour12 === val : minute === val;

            return (
              <span
                key={`${mode}-${val}`}
                style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold tabular-nums pointer-events-none transition-colors ${
                  isActive
                    ? 'text-white font-bold'
                    : 'text-[#2c241d] dark:text-[#f4efe8]'
                }`}
              >
                {mode === 'hours' ? val : String(val).padStart(2, '0')}
              </span>
            );
          })}
        </div>
      </div>

      {/* AM / PM Period Selector */}
      <div className="flex items-center justify-between px-1">
        <button
          type="button"
          onClick={() => setPeriod('AM')}
          aria-pressed={period === 'AM'}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            period === 'AM'
              ? 'bg-[#2563eb] text-white shadow-sm'
              : 'text-[#2c241d] dark:text-[#e5dfd6] hover:bg-black/5 dark:hover:bg-white/10'
          }`}
        >
          AM
        </button>

        <button
          type="button"
          onClick={() => setPeriod('PM')}
          aria-pressed={period === 'PM'}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            period === 'PM'
              ? 'bg-[#2563eb] text-white shadow-sm'
              : 'text-[#2c241d] dark:text-[#e5dfd6] hover:bg-black/5 dark:hover:bg-white/10'
          }`}
        >
          PM
        </button>
      </div>

      {/* Cancel / Apply Footer */}
      <div className="grid grid-cols-2 gap-3 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="py-2.5 px-4 rounded-xl border border-black/15 dark:border-white/15 bg-white/80 dark:bg-white/5 hover:bg-black/5 dark:hover:bg-white/10 text-xs sm:text-sm font-bold text-[#2c241d] dark:text-[#f4efe8] transition-all active:scale-95 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onApply(to24hString(hour12, minute, period))}
          className="py-2.5 px-4 rounded-xl bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs sm:text-sm font-bold shadow-md transition-all active:scale-95 cursor-pointer"
        >
          Apply
        </button>
      </div>
    </ModalShell>
  );
};
