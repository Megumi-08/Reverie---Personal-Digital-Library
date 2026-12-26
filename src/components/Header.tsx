import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion, type MotionValue } from 'motion/react';
import { RefreshCw, Sun, Moon } from 'lucide-react';
import { GlassStyle, HomeBannerSettings, UserProfile } from '../types';
import { resolveHomeBannerAsset } from '../data/bannerPresets';
import { ProfileAvatarIcon } from './ProfileAvatarIcon';

interface HeaderProps {
  bookCount?: number;
  onRefreshLibrary?: () => void;
  isRefreshing?: boolean;
  isDarkMode?: boolean;
  onToggleDarkMode?: (event?: React.MouseEvent<HTMLElement>) => void;
  glassStyle?: GlassStyle;
  homeBanner?: HomeBannerSettings;
  profile?: UserProfile;
  showProfileDot?: boolean;
  onNavigateToProfile?: () => void;
  headerRef?: React.RefObject<HTMLElement | null>;
  greetingRowRef?: React.RefObject<HTMLDivElement | null>;
  greetingTitleRef?: React.RefObject<HTMLHeadingElement | null>;
  hasGoalCard?: boolean;
  subtitleOpacity?: MotionValue<number>;
  bgScale?: MotionValue<number>;
  bgX?: MotionValue<number>;
  bgY?: MotionValue<number>;
  sheenX?: MotionValue<number>;
  sheenY?: MotionValue<number>;
  greetingX?: MotionValue<number>;
  greetingY?: MotionValue<number>;
}

export const Header: React.FC<HeaderProps> = ({
  bookCount = 0,
  onRefreshLibrary,
  isRefreshing = false,
  isDarkMode = false,
  onToggleDarkMode,
  homeBanner,
  profile,
  showProfileDot = false,
  onNavigateToProfile,
  headerRef,
  greetingRowRef,
  greetingTitleRef,
  hasGoalCard = true,
  subtitleOpacity,
  bgScale,
  bgX,
  bgY,
  sheenX,
  sheenY,
  greetingX,
  greetingY,
}) => {
  const [period, setPeriod] = useState<'morning' | 'afternoon' | 'evening'>('evening');
  const [imageStatus, setImageStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const imgRef = useRef<HTMLImageElement | null>(null);
  const shouldReduceMotion = useReducedMotion();

  const bannerAsset = resolveHomeBannerAsset(homeBanner);
  const [displayedPrevUrl, setDisplayedPrevUrl] = useState<string | null>(null);
  const lastLoadedUrlRef = useRef<string | null>(null);

  // Sync loading state when banner URL changes and keep last loaded banner visible behind it to prevent flash
  useLayoutEffect(() => {
    const imgEl = imgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      lastLoadedUrlRef.current = bannerAsset.imageUrl;
      setDisplayedPrevUrl(null);
      setImageStatus('loaded');
    } else if (imgEl && imgEl.complete && imgEl.naturalWidth === 0) {
      setImageStatus('error');
    } else {
      if (lastLoadedUrlRef.current && lastLoadedUrlRef.current !== bannerAsset.imageUrl) {
        setDisplayedPrevUrl(lastLoadedUrlRef.current);
      }
      setImageStatus('loading');
    }
  }, [bannerAsset.imageUrl]);

  useEffect(() => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) {
      setPeriod('morning');
    } else if (hour >= 12 && hour < 18) {
      setPeriod('afternoon');
    } else {
      setPeriod('evening');
    }
  }, []);

  const greetingLabel =
    period === 'morning'
      ? 'Good morning,'
      : period === 'afternoon'
      ? 'Good afternoon,'
      : 'Good evening,';

  const profileName = profile?.name?.trim() || 'Reader';

  return (
    <header
      ref={headerRef}
      aria-label="Home atmospheric greeting"
      className={`relative w-full overflow-hidden flex flex-col justify-between select-none ${
        hasGoalCard
          ? 'min-h-[360px] sm:min-h-[375px] md:min-h-[340px] lg:min-h-[410px] xl:min-h-[425px]'
          : 'min-h-[215px] sm:min-h-[245px] md:min-h-[275px] lg:min-h-[295px]'
      }`}
      style={{ background: bannerAsset.fallbackGradient }}
    >
      {/* Dynamic Atmospheric Loading State (Zero CLS: pinned strictly inside reserved hero bounds) */}
      <AnimatePresence>
        {imageStatus === 'loading' && (
          <motion.div
            key="hero-loading-shimmer"
            aria-hidden="true"
            initial={{ opacity: 0.9 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0.15 : 0.45, ease: 'easeOut' }}
            className="absolute inset-0 pointer-events-none overflow-hidden"
          >
            {/* Subtle warm ambient pulse matching the study palette */}
            <motion.div
              animate={shouldReduceMotion ? undefined : { opacity: [0.35, 0.65, 0.35] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 70% 36%, rgba(245, 158, 11, 0.22) 0%, rgba(217, 119, 6, 0.08) 38%, rgba(10, 9, 8, 0.25) 100%)',
              }}
            />
            {/* Gentle diagonal luminous shimmer sweep */}
            {!shouldReduceMotion && (
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '200%' }}
                transition={{ duration: 1.75, repeat: Infinity, ease: 'easeInOut', repeatDelay: 0.25 }}
                className="absolute inset-y-0 w-1/2 -skew-x-12"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(253,246,232,0.09) 50%, rgba(255,255,255,0) 100%)',
                }}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Deep Background Parallax Plane:
          - Mobile & Tablet (< lg): preserves true 16:9 horizontal framing (no ~50% side crop) with a blurred ambient mirror filling the lower frosted card zone.
          - Laptop & Desktop (lg+): untouched full-bleed framing. */}
      {imageStatus !== 'error' && (
        <motion.div
          style={{
            x: bgX ?? 0,
            y: bgY ?? 0,
            scale: bgScale ?? 1,
          }}
          className="absolute -inset-x-4 -top-4 -bottom-10 lg:-inset-x-6 lg:-top-6 lg:-bottom-12 pointer-events-none select-none will-change-transform"
        >
          {/* Ambient Blurred Atmospheric Extension (Mobile & Tablet only) */}
          <motion.img
            aria-hidden="true"
            src={bannerAsset.imageUrl}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            initial={{ opacity: 0 }}
            animate={{ opacity: imageStatus === 'loaded' ? 0.72 : 0 }}
            transition={{ duration: shouldReduceMotion ? 0.2 : 0.65, ease: [0.22, 1, 0.36, 1] }}
            className="lg:hidden absolute inset-0 w-full h-full object-cover object-center blur-2xl scale-110 pointer-events-none select-none"
          />

          {/* Previous Banner Buffer (prevents mid-swap flash while incoming image loads) */}
          {displayedPrevUrl && imageStatus !== 'loaded' && (
            <img
              aria-hidden="true"
              src={displayedPrevUrl}
              alt=""
              decoding="async"
              referrerPolicy="no-referrer"
              className="absolute inset-0 z-0 w-full aspect-video lg:aspect-auto lg:h-full object-cover object-center hero-art-mask-mobile pointer-events-none select-none"
            />
          )}

          {/* Crisp Focal 16:9 Hero Artwork */}
          <motion.img
            key={bannerAsset.imageUrl}
            ref={imgRef}
            src={bannerAsset.imageUrl}
            alt={bannerAsset.alt}
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onLoad={() => {
              lastLoadedUrlRef.current = bannerAsset.imageUrl;
              setDisplayedPrevUrl(null);
              setImageStatus('loaded');
            }}
            onError={() => setImageStatus('error')}
            initial={{
              opacity: 0,
              scale: shouldReduceMotion ? 1 : 1.03,
            }}
            animate={{
              opacity: imageStatus === 'loaded' ? 1 : 0,
              scale: imageStatus === 'loaded' ? 1 : shouldReduceMotion ? 1 : 1.03,
            }}
            transition={{
              opacity: { duration: shouldReduceMotion ? 0.2 : 0.65, ease: [0.22, 1, 0.36, 1] },
              scale: { duration: shouldReduceMotion ? 0 : 0.9, ease: [0.22, 1, 0.36, 1] },
            }}
            className="relative z-10 w-full aspect-video lg:aspect-auto lg:h-full object-cover object-center hero-art-mask-mobile pointer-events-none select-none will-change-transform"
          />
        </motion.div>
      )}

      {/* Mid-Depth Atmospheric Light Sheen Plane for Subtle Dimensional Separation */}
      <motion.div
        aria-hidden="true"
        style={{
          x: sheenX ?? 0,
          y: sheenY ?? 0,
        }}
        className="absolute -inset-6 pointer-events-none will-change-transform"
      >
        <div
          className="w-full h-full opacity-70"
          style={{
            background: isDarkMode
              ? 'radial-gradient(circle at 74% 34%, color-mix(in srgb, var(--pal-tertiary, #fbbf24) 16%, transparent) 0%, color-mix(in srgb, var(--pal-secondary, #d97706) 8%, transparent) 40%, rgba(0, 0, 0, 0) 70%)'
              : 'radial-gradient(circle at 74% 34%, color-mix(in srgb, var(--pal-tertiary, #fef3c7) 18%, transparent) 0%, color-mix(in srgb, var(--pal-secondary, #f59e0b) 7%, transparent) 40%, rgba(0, 0, 0, 0) 70%)',
          }}
        />
      </motion.div>

      {/* Soft Directional Scrims: protect greeting typography contrast without obscuring artwork */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isDarkMode
            ? 'linear-gradient(90deg, color-mix(in srgb, var(--pal-scrim, #070709) 68%, transparent) 0%, color-mix(in srgb, var(--pal-scrim, #070709) 30%, transparent) 40%, color-mix(in srgb, var(--pal-scrim, #070709) 10%, transparent) 78%, color-mix(in srgb, var(--pal-scrim, #070709) 4%, transparent) 100%)'
            : 'linear-gradient(90deg, color-mix(in srgb, var(--pal-scrim, #070709) 56%, transparent) 0%, color-mix(in srgb, var(--pal-scrim, #070709) 22%, transparent) 40%, color-mix(in srgb, var(--pal-scrim, #070709) 5%, transparent) 78%, color-mix(in srgb, var(--pal-scrim, #070709) 2%, transparent) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-20 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, rgba(7, 7, 9, 0.42) 0%, rgba(7, 7, 9, 0.28) 28%, rgba(7, 7, 9, 0.14) 56%, rgba(7, 7, 9, 0.04) 82%, rgba(7, 7, 9, 0) 100%)',
        }}
      />

      {/* Gradual Horizon Blend: eases lower hero artwork organically into Light (#f4efe8) or Dark (#070709) canvas */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-28 sm:h-32 md:h-36 pointer-events-none"
        style={{
          background: isDarkMode
            ? 'linear-gradient(to top, #070709 0%, rgba(7, 7, 9, 0.86) 10%, rgba(7, 7, 9, 0.5) 28%, rgba(7, 7, 9, 0.2) 55%, rgba(7, 7, 9, 0.05) 80%, rgba(7, 7, 9, 0) 100%)'
            : 'linear-gradient(to top, #f4efe8 0%, rgba(244, 239, 232, 0.88) 10%, rgba(244, 239, 232, 0.54) 28%, rgba(244, 239, 232, 0.22) 55%, rgba(244, 239, 232, 0.06) 80%, rgba(244, 239, 232, 0) 100%)',
        }}
      />

      {/* Top Row: Aligned inside main container width */}
      <div className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 md:px-8 pt-4 sm:pt-6 md:pt-7 pb-6 sm:pb-8 flex items-start justify-between gap-4">
        {/* Cardless Greeting Typography with Gentle Foreground Counter-Depth */}
        <motion.div
          ref={greetingRowRef}
          style={{
            x: greetingX ?? 0,
            y: greetingY ?? 0,
          }}
          className="min-w-0 pr-2 pt-1 sm:pt-2 will-change-transform"
        >
          <h1
            ref={greetingTitleRef}
            className="font-display font-bold text-2xl sm:text-3xl md:text-4xl text-[#FDFBF7] tracking-tight leading-tight drop-shadow-[0_2px_12px_rgba(0,0,0,0.55)]"
          >
            {greetingLabel}
          </h1>
          <motion.p
            style={subtitleOpacity ? { opacity: subtitleOpacity } : undefined}
            className="text-xs sm:text-sm text-[#F4EFE8]/90 mt-1.5 font-medium leading-snug drop-shadow-[0_1px_8px_rgba(0,0,0,0.6)] max-w-md"
          >
            {bookCount > 0 ? (
              <>
                Another chapter, another you —{' '}
                <span className="tabular-nums font-semibold text-amber-300">{bookCount}</span>{' '}
                {bookCount === 1 ? 'volume' : 'volumes'} waiting in REVERIE.
              </>
            ) : (
              'Another chapter, another quiet hour.'
            )}
          </motion.p>
        </motion.div>

        {/* Top-Right Cluster: Light/Dark Mode Toggle · Rescan & Refresh · Circular Profile Bubble */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={(e) => onToggleDarkMode?.(e)}
            title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="min-h-[42px] min-w-[42px] sm:min-h-[40px] sm:min-w-[40px] rounded-full bg-black/40 hover:bg-black/60 border border-white/20 backdrop-blur-md text-[#FDFBF7] flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer shadow-md"
          >
            {isDarkMode ? (
              <Sun className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-amber-300" />
            ) : (
              <Moon className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-amber-200" />
            )}
          </button>

          <button
            type="button"
            onClick={onRefreshLibrary}
            disabled={isRefreshing}
            title="Rescan & Refresh REVERIE"
            aria-label="Rescan and refresh library"
            className="min-h-[42px] min-w-[42px] sm:min-h-[40px] sm:min-w-[40px] rounded-full bg-black/40 hover:bg-black/60 border border-white/20 backdrop-blur-md text-[#FDFBF7] flex items-center justify-center transition-all active:scale-95 disabled:opacity-50 cursor-pointer shadow-md"
          >
            <RefreshCw
              className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${
                isRefreshing ? 'motion-safe:animate-spin text-amber-300' : 'text-[#F4EFE8]'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={onNavigateToProfile}
            title={
              showProfileDot
                ? `${profileName} — Complete your Reader Profile`
                : `${profileName} — Open Reader Profile`
            }
            aria-label={
              showProfileDot
                ? `Open profile for ${profileName} (profile setup pending)`
                : `Open profile for ${profileName}`
            }
            className="relative min-h-[42px] min-w-[42px] sm:min-h-[40px] sm:min-w-[40px] p-0.5 rounded-full bg-gradient-to-br from-amber-400/50 via-amber-500/30 to-black/50 hover:from-amber-400/75 hover:to-amber-600/50 border border-amber-300/65 hover:border-amber-200 backdrop-blur-md flex items-center justify-center transition-all active:scale-95 cursor-pointer shadow-lg group"
          >
            <span className="w-9 h-9 sm:w-[34px] sm:h-[34px] rounded-full bg-[#171310]/85 flex items-center justify-center p-0.5 overflow-hidden">
              <ProfileAvatarIcon iconKey={profile?.avatarIcon} className="w-7 h-7 sm:w-[27px] sm:h-[27px]" />
            </span>
            {showProfileDot && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-rose-500 border-2 border-[#171310] shadow-[0_0_8px_rgba(244,63,94,0.85)]"
              />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
