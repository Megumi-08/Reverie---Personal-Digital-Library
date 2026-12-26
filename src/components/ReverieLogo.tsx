import React from 'react';

export interface ReverieLogoProps {
  size?: number | string;
  variant?: 'emblem' | 'icon' | 'horizontal' | 'monochrome' | 'appstore';
  className?: string;
  showSubtitle?: boolean;
}

/**
 * REVERIE Master Brand Logo & Icon Component
 * Designed according to Kaankiziltug logo-design-skill principles:
 * - Mathematical SVG geometry with pure circular arcs and golden proportions
 * - Timeless literary emblem: Antique open folio merging into a starry celestial galaxy
 * - Crescent moon arch, radiant starlight, fine drizzle/mist aura representing a rainy library
 * - Scalable from 16px favicon to 1024px App Store master asset
 */
export const ReverieLogo: React.FC<ReverieLogoProps> = ({
  size = 40,
  variant = 'icon',
  className = '',
  showSubtitle = true,
}) => {
  const numericSize = typeof size === 'number' ? size : 40;

  // The Pure SVG Vector Emblem
  const renderEmblem = (isMonochrome = false) => (
    <svg
      viewBox="0 0 120 120"
      width={variant === 'horizontal' ? 36 : numericSize}
      height={variant === 'horizontal' ? 36 : numericSize}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 transition-transform duration-300"
      aria-label="REVERIE Emblem"
    >
      <defs>
        {/* Deep Midnight Obsidian Background Gradient */}
        <linearGradient id="reverie-bg-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1e1814" />
          <stop offset="50%" stopColor="#120f0d" />
          <stop offset="100%" stopColor="#080706" />
        </linearGradient>

        {/* Master Warm Gold Foil Gradient */}
        <linearGradient id="reverie-gold-foil" x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="35%" stopColor="#fbbf24" />
          <stop offset="70%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>

        {/* Ethereal Glow Gradient */}
        <radialGradient id="reverie-cosmic-glow" cx="50%" cy="40%" r="50%">
          <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.28" />
          <stop offset="60%" stopColor="#d97706" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#d97706" stopOpacity="0" />
        </radialGradient>

        {/* Subtle Starlight Shimmer */}
        <linearGradient id="reverie-page-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#fef3c7" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>

        {/* Soft Drop Shadow for Emblem Elements */}
        <filter id="reverie-gold-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#d97706" floodOpacity="0.4" />
        </filter>
      </defs>

      {/* Outer Squircle Container for Icon/AppStore variants */}
      {(variant === 'icon' || variant === 'appstore') && (
        <>
          <rect
            x="2"
            y="2"
            width="116"
            height="116"
            rx="28"
            fill={isMonochrome ? 'currentColor' : 'url(#reverie-bg-grad)'}
            stroke={isMonochrome ? 'none' : 'rgba(245, 158, 11, 0.35)'}
            strokeWidth="1.5"
          />
          {/* Subtle Ambient Starlight Core */}
          {!isMonochrome && (
            <circle cx="60" cy="52" r="46" fill="url(#reverie-cosmic-glow)" />
          )}
        </>
      )}

      {/* Celestial Halo / Crescent Orbit Ring */}
      <g filter={isMonochrome ? undefined : 'url(#reverie-gold-shadow)'}>
        {/* Outer Fine Astronomical Ring */}
        <circle
          cx="60"
          cy="52"
          r="38"
          stroke={isMonochrome ? 'currentColor' : 'url(#reverie-gold-foil)'}
          strokeWidth="1"
          strokeDasharray="2 3"
          opacity={isMonochrome ? 0.4 : 0.65}
        />

        {/* Celestial Crescent Arc */}
        <path
          d="M38 32 C 48 24, 72 24, 82 32 C 74 27, 46 27, 38 32 Z"
          fill={isMonochrome ? 'currentColor' : 'url(#reverie-gold-foil)'}
          opacity={0.85}
        />

        {/* Open Book: Spine and Arching Folio Wings */}
        {/* Left Page Wing */}
        <path
          d="M60 76 C 52 72, 38 71, 25 76 C 24 76.5, 23 75.5, 23 74 L 23 48 C 36 43, 50 44, 60 49.5 Z"
          fill={isMonochrome ? 'currentColor' : 'url(#reverie-gold-foil)'}
          opacity={isMonochrome ? 0.9 : 0.95}
        />
        {/* Left Inner Page Layers */}
        <path
          d="M60 72 C 53 69, 41 68, 28 72 L 28 50 C 40 46, 52 47, 60 51 Z"
          fill={isMonochrome ? '#ffffff' : '#fef3c7'}
          opacity={isMonochrome ? 0.25 : 0.4}
        />

        {/* Right Page Wing */}
        <path
          d="M60 76 C 68 72, 82 71, 95 76 C 96 76.5, 97 75.5, 97 74 L 97 48 C 84 43, 70 44, 60 49.5 Z"
          fill={isMonochrome ? 'currentColor' : 'url(#reverie-gold-foil)'}
          opacity={isMonochrome ? 0.9 : 0.95}
        />
        {/* Right Inner Page Layers */}
        <path
          d="M60 72 C 67 69, 79 68, 92 72 L 92 50 C 80 46, 68 47, 60 51 Z"
          fill={isMonochrome ? '#ffffff' : '#fef3c7'}
          opacity={isMonochrome ? 0.25 : 0.4}
        />

        {/* Book Spine Center Accent */}
        <line
          x1="60"
          y1="48"
          x2="60"
          y2="78"
          stroke={isMonochrome ? 'currentColor' : '#fef08a'}
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Emerging Celestial Universe: Stars & Light Rays */}
        {/* North Polaris Star */}
        <path
          d="M60 21 L61.5 28 L68.5 29.5 L61.5 31 L60 38 L58.5 31 L51.5 29.5 L58.5 28 Z"
          fill={isMonochrome ? 'currentColor' : 'url(#reverie-gold-foil)'}
        />
        <circle cx="60" cy="29.5" r="1" fill="#ffffff" />

        {/* Constellation Secondary Stars */}
        <circle cx="43" cy="35" r="1.5" fill={isMonochrome ? 'currentColor' : '#fef08a'} />
        <circle cx="77" cy="35" r="1.5" fill={isMonochrome ? 'currentColor' : '#fef08a'} />
        <circle cx="34" cy="45" r="1.2" fill={isMonochrome ? 'currentColor' : '#fbbf24'} opacity={0.8} />
        <circle cx="86" cy="45" r="1.2" fill={isMonochrome ? 'currentColor' : '#fbbf24'} opacity={0.8} />

        {/* Cozy Rain / Atmosphere Particles (walking in an old library while raining) */}
        <line x1="38" y1="58" x2="36" y2="64" stroke={isMonochrome ? 'currentColor' : '#fde68a'} strokeWidth="0.8" opacity="0.4" strokeLinecap="round" />
        <line x1="82" y1="58" x2="84" y2="64" stroke={isMonochrome ? 'currentColor' : '#fde68a'} strokeWidth="0.8" opacity="0.4" strokeLinecap="round" />
        <line x1="50" y1="62" x2="49" y2="67" stroke={isMonochrome ? 'currentColor' : '#fde68a'} strokeWidth="0.8" opacity="0.3" strokeLinecap="round" />
        <line x1="70" y1="62" x2="71" y2="67" stroke={isMonochrome ? 'currentColor' : '#fde68a'} strokeWidth="0.8" opacity="0.3" strokeLinecap="round" />

        {/* Small Central Bookmark Ribbon Drop */}
        <path
          d="M58 77 L60 84 L62 77 Z"
          fill={isMonochrome ? 'currentColor' : '#f59e0b'}
        />
      </g>
    </svg>
  );

  if (variant === 'monochrome') {
    return <div className={`inline-flex items-center justify-center ${className}`}>{renderEmblem(true)}</div>;
  }

  if (variant === 'emblem') {
    return <div className={`inline-flex items-center justify-center ${className}`}>{renderEmblem(false)}</div>;
  }

  if (variant === 'horizontal') {
    return (
      <div className={`flex items-center gap-3 select-none ${className}`}>
        {/* Render emblem with squircle backdrop */}
        <div className="relative w-10 h-10 rounded-2xl overflow-hidden shadow-md shadow-amber-900/20 border border-amber-500/30 shrink-0 flex items-center justify-center bg-[#15110e]">
          <img
            src="/reverie-app-icon.jpg"
            alt="REVERIE Icon"
            className="w-full h-full object-cover"
            onError={(e) => {
              // Fallback to pure SVG if raster image fails to load
              e.currentTarget.style.display = 'none';
            }}
          />
          {/* Overlay Vector fallback if needed */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none -z-10">
            {renderEmblem(false)}
          </div>
        </div>

        <div>
          <span className="block font-display font-bold text-xl lg:text-2xl tracking-wider text-[#2D2A26] dark:text-[#F4EFE8] leading-none uppercase">
            Reverie
          </span>
          {showSubtitle && (
            <p className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold mt-1">
              Personal Digital Library
            </p>
          )}
        </div>
      </div>
    );
  }

  // Default 'icon' or 'appstore'
  return (
    <div
      style={{ width: numericSize, height: numericSize }}
      className={`relative rounded-[22%] overflow-hidden shadow-lg shadow-black/25 border border-amber-500/25 shrink-0 flex items-center justify-center bg-[#15110e] ${className}`}
    >
      <img
        src="/reverie-app-icon.jpg"
        alt="REVERIE Master Icon"
        className="w-full h-full object-cover"
        onError={(e) => {
          e.currentTarget.style.display = 'none';
        }}
      />
      {/* SVG Vector Fallback in case of image load delay */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none -z-10">
        {renderEmblem(false)}
      </div>
    </div>
  );
};
