import React, { useEffect, useRef } from 'react';
import { animate, type JSAnimation } from 'animejs';
import { Flame, Sparkles } from 'lucide-react';

export interface StreakCelebrationEvent {
  id: number;
  streakDays: number;
}

interface StreakCelebrationOverlayProps {
  celebration: StreakCelebrationEvent | null;
  onComplete: (id: number) => void;
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  color: string;
  shape: 'ribbon' | 'circle' | 'spark';
  rotation: number;
  rotationSpeed: number;
  wobblePhase: number;
  wobbleSpeed: number;
  gravity: number;
  drag: number;
  opacity: number;
  fadeRate: number;
}

const CONFETTI_COLORS = [
  '#f59e0b', // warm amber
  '#f97316', // streak orange
  '#fbbf24', // golden glow
  '#10b981', // emerald accent
  '#38bdf8', // sky blue
  '#fb7185', // rose highlight
  '#fde68a', // cream gold
];

export const StreakCelebrationOverlay: React.FC<StreakCelebrationOverlayProps> = ({
  celebration,
  onComplete,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const rippleOuterRef = useRef<HTMLSpanElement | null>(null);
  const rippleInnerRef = useRef<HTMLSpanElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!celebration) return;

    const currentId = celebration.id;
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const anims: JSAnimation[] = [];

    // Smooth haptic-style tactile spring + ripple waves on the banner
    if (badgeRef.current && !prefersReduced) {
      anims.push(
        animate(badgeRef.current, {
          translateY: [-28, 4, -2, 0],
          translateX: [0, -3, 3, -2, 2, 0],
          scale: [0.84, 1.07, 0.97, 1.03, 1],
          opacity: [0, 1],
          duration: 680,
          ease: 'outElastic(1, .6)',
        })
      );
    }

    if (rippleInnerRef.current && !prefersReduced) {
      anims.push(
        animate(rippleInnerRef.current, {
          scale: [0.85, 1.28],
          opacity: [0.75, 0],
          duration: 750,
          delay: 60,
          ease: 'outCubic',
        })
      );
    }

    if (rippleOuterRef.current && !prefersReduced) {
      anims.push(
        animate(rippleOuterRef.current, {
          scale: [0.85, 1.48],
          opacity: [0.55, 0],
          duration: 950,
          delay: 190,
          ease: 'outCubic',
        })
      );
    }

    let rafId = 0;
    let resizeHandler: (() => void) | null = null;
    const canvas = canvasRef.current;

    if (canvas && !prefersReduced) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        let width = window.innerWidth;
        let height = window.innerHeight;
        let dpr = Math.min(window.devicePixelRatio || 1, 2);

        const syncCanvasSize = () => {
          width = window.innerWidth;
          height = window.innerHeight;
          dpr = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.max(1, Math.floor(width * dpr));
          canvas.height = Math.max(1, Math.floor(height * dpr));
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };

        syncCanvasSize();
        resizeHandler = syncCanvasSize;
        window.addEventListener('resize', syncCanvasSize);

        const pieces: ConfettiPiece[] = [];
        const isCompact = width < 640;
        const burstCountPerSide = isCompact ? 34 : 52;
        const topShowerCount = isCompact ? 26 : 44;

        const addPiece = (
          originX: number,
          originY: number,
          angleRad: number,
          speedMin: number,
          speedMax: number
        ) => {
          const speed = speedMin + Math.random() * (speedMax - speedMin);
          const shapeRoll = Math.random();
          const shape: ConfettiPiece['shape'] =
            shapeRoll < 0.58 ? 'ribbon' : shapeRoll < 0.84 ? 'circle' : 'spark';

          pieces.push({
            x: originX,
            y: originY,
            vx: Math.cos(angleRad) * speed,
            vy: Math.sin(angleRad) * speed,
            width: shape === 'ribbon' ? 6 + Math.random() * 5 : 5 + Math.random() * 4,
            height: shape === 'ribbon' ? 10 + Math.random() * 7 : 5 + Math.random() * 4,
            color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
            shape,
            rotation: Math.random() * Math.PI * 2,
            rotationSpeed: (Math.random() - 0.5) * 0.22,
            wobblePhase: Math.random() * Math.PI * 2,
            wobbleSpeed: 0.08 + Math.random() * 0.1,
            gravity: 0.22 + Math.random() * 0.12,
            drag: 0.985 - Math.random() * 0.008,
            opacity: 1,
            fadeRate: 0.0045 + Math.random() * 0.0035,
          });
        };

        // Left & right angled celebratory cannons
        const cannonY = Math.min(height * 0.68, height - 90);
        for (let i = 0; i < burstCountPerSide; i++) {
          const leftAngle = -Math.PI * (0.28 + Math.random() * 0.28);
          addPiece(width * 0.06, cannonY, leftAngle, isCompact ? 8.5 : 11, isCompact ? 15.5 : 21);

          const rightAngle = -Math.PI * (0.44 + Math.random() * 0.28);
          addPiece(width * 0.94, cannonY, rightAngle, isCompact ? 8.5 : 11, isCompact ? 15.5 : 21);
        }

        // Top-center crest cascade
        for (let i = 0; i < topShowerCount; i++) {
          const spreadAngle = Math.PI * (0.35 + Math.random() * 0.3);
          addPiece(
            width * (0.2 + Math.random() * 0.6),
            -12 - Math.random() * 30,
            spreadAngle,
            3.5,
            8.5
          );
        }

        let lastTime = performance.now();
        const startTime = lastTime;

        const renderFrame = (now: number) => {
          const dtScale = Math.min((now - lastTime) / 16.6667, 2.2);
          lastTime = now;
          const elapsed = now - startTime;

          ctx.clearRect(0, 0, width, height);

          let aliveCount = 0;
          for (let i = 0; i < pieces.length; i++) {
            const p = pieces[i];
            if (p.opacity <= 0.01 || p.y > height + 48) continue;

            p.vx *= Math.pow(p.drag, dtScale);
            p.vy = p.vy * Math.pow(p.drag, dtScale) + p.gravity * dtScale;
            p.wobblePhase += p.wobbleSpeed * dtScale;
            p.x += (p.vx + Math.sin(p.wobblePhase) * 0.65) * dtScale;
            p.y += p.vy * dtScale;
            p.rotation += p.rotationSpeed * dtScale;

            if (elapsed > 1800) {
              p.opacity = Math.max(0, p.opacity - p.fadeRate * dtScale * 1.6);
            } else if (p.y > height * 0.78) {
              p.opacity = Math.max(0, p.opacity - p.fadeRate * dtScale);
            }

            if (p.opacity <= 0.01) continue;
            aliveCount += 1;

            ctx.save();
            ctx.globalAlpha = p.opacity;
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rotation);
            ctx.fillStyle = p.color;

            if (p.shape === 'ribbon') {
              const flipScale = Math.cos(p.wobblePhase * 1.4);
              ctx.scale(1, Math.abs(flipScale) < 0.22 ? 0.22 : flipScale);
              if (typeof ctx.roundRect === 'function') {
                ctx.beginPath();
                ctx.roundRect(-p.width / 2, -p.height / 2, p.width, p.height, 2);
                ctx.fill();
              } else {
                ctx.fillRect(-p.width / 2, -p.height / 2, p.width, p.height);
              }
            } else if (p.shape === 'circle') {
              ctx.beginPath();
              ctx.arc(0, 0, p.width * 0.45, 0, Math.PI * 2);
              ctx.fill();
            } else {
              // 4-point celebratory sparkle
              const rOuter = p.width * 0.75;
              const rInner = rOuter * 0.34;
              ctx.beginPath();
              for (let k = 0; k < 8; k++) {
                const rad = k % 2 === 0 ? rOuter : rInner;
                const a = (k * Math.PI) / 4;
                if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
                else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
              }
              ctx.closePath();
              ctx.fill();
            }

            ctx.restore();
          }

          if (aliveCount > 0 && elapsed < 3600) {
            rafId = window.requestAnimationFrame(renderFrame);
          } else {
            ctx.clearRect(0, 0, width, height);
          }
        };

        rafId = window.requestAnimationFrame(renderFrame);
      }
    }

    const fadeOutTimer = window.setTimeout(() => {
      if (badgeRef.current && !prefersReduced) {
        animate(badgeRef.current, {
          translateY: [0, -14],
          scale: [1, 0.94],
          opacity: [1, 0],
          duration: 320,
          ease: 'inCubic',
        });
      }
    }, 3150);

    const completeTimer = window.setTimeout(() => {
      onCompleteRef.current(currentId);
    }, 3550);

    return () => {
      window.clearTimeout(fadeOutTimer);
      window.clearTimeout(completeTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (resizeHandler) window.removeEventListener('resize', resizeHandler);
      anims.forEach((a) => {
        try {
          a.cancel();
        } catch {
          // Ignore
        }
      });
    };
  }, [celebration]);

  if (!celebration) return null;

  return (
    <div
      aria-live="polite"
      className="fixed inset-0 z-[9998] pointer-events-none overflow-hidden"
    >
      {/* Full-viewport Confetti Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Smooth Haptic Feedback Streak Pill */}
      <div className="fixed top-4 sm:top-6 left-1/2 -translate-x-1/2 z-[9999] px-3 w-full max-w-[360px] sm:max-w-[400px] flex justify-center">
        <div
          ref={badgeRef}
          className="relative flex items-center gap-3 px-4 py-3 rounded-2xl apple-glass-frosted border border-amber-500/45 dark:border-amber-400/35 shadow-[0_18px_45px_-10px_rgba(234,88,12,0.38)] dark:shadow-[0_18px_45px_-10px_rgba(0,0,0,0.85)] will-change-transform"
        >
          {/* Concentric tactile pulse rings */}
          <span
            ref={rippleInnerRef}
            aria-hidden="true"
            className="absolute inset-0 rounded-2xl border-2 border-amber-500/65 dark:border-amber-400/55 opacity-0 pointer-events-none"
          />
          <span
            ref={rippleOuterRef}
            aria-hidden="true"
            className="absolute inset-0 rounded-2xl border border-orange-500/50 dark:border-orange-400/45 opacity-0 pointer-events-none"
          />

          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-md shadow-orange-500/30 shrink-0">
            <Flame className="w-5 h-5 fill-current" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-display font-extrabold text-sm text-[#2c241d] dark:text-[#fdf8f0] tracking-tight truncate">
                2-Minute Streak Unlocked!
              </span>
              <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            </div>
            <p className="text-xs font-semibold text-[#6b5d4d] dark:text-[#c4bbb0] truncate tabular-nums">
              {celebration.streakDays}{' '}
              {celebration.streakDays === 1 ? 'day' : 'days'} active streak locked in today
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
