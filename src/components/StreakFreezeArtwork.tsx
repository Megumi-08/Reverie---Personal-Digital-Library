import React, { useId } from 'react';

interface IconProps {
  className?: string;
}

/**
 * Custom inline SVG replacing ✨🎁 for Weekend Spin triggers (zero raw emojis).
 */
export const WeekendGiftSparkleIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  const boxGradId = `gift-box-${uid}`;
  const lidGradId = `gift-lid-${uid}`;
  const ribbonGradId = `gift-ribbon-${uid}`;
  const sparkleGradId = `gift-sparkle-${uid}`;

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={boxGradId} x1="7" y1="16" x2="31" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FB7185" />
          <stop offset="55%" stopColor="#E11D48" />
          <stop offset="100%" stopColor="#9F1239" />
        </linearGradient>
        <linearGradient id={lidGradId} x1="5" y1="12" x2="33" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDA4AF" />
          <stop offset="100%" stopColor="#E11D48" />
        </linearGradient>
        <linearGradient id={ribbonGradId} x1="16" y1="7" x2="22" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
        <linearGradient id={sparkleGradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>

      {/* Gift Body */}
      <rect x="8" y="18" width="22" height="17" rx="3.5" fill={`url(#${boxGradId})`} />
      {/* Vertical Ribbon on Body */}
      <rect x="16.5" y="18" width="5" height="17" fill={`url(#${ribbonGradId})`} />

      {/* Gift Lid */}
      <rect x="6" y="13.5" width="26" height="5.5" rx="2.2" fill={`url(#${lidGradId})`} />
      <rect x="16.5" y="13.5" width="5" height="5.5" fill={`url(#${ribbonGradId})`} />

      {/* Ribbon Bow Loops */}
      <path
        d="M19 13.5C15.8 13.5 12.2 11.9 12.2 9.4C12.2 7.5 14.3 6.8 16.1 7.9C17.6 8.8 18.6 11.4 19 13.5Z"
        fill={`url(#${ribbonGradId})`}
        stroke="#FEF3C7"
        strokeWidth="0.8"
      />
      <path
        d="M19 13.5C22.2 13.5 25.8 11.9 25.8 9.4C25.8 7.5 23.7 6.8 21.9 7.9C20.4 8.8 19.4 11.4 19 13.5Z"
        fill={`url(#${ribbonGradId})`}
        stroke="#FEF3C7"
        strokeWidth="0.8"
      />
      <circle cx="19" cy="13.2" r="2.1" fill="#FBBF24" stroke="#FEF3C7" strokeWidth="0.8" />

      {/* Top-Right Four-Point Sparkle */}
      <path
        d="M32.5 3.5L33.7 6.8L37 8L33.7 9.2L32.5 12.5L31.3 9.2L28 8L31.3 6.8L32.5 3.5Z"
        fill={`url(#${sparkleGradId})`}
      />
      {/* Top-Left Mini Sparkle */}
      <path
        d="M6.5 4.5L7.3 6.7L9.5 7.5L7.3 8.3L6.5 10.5L5.7 8.3L3.5 7.5L5.7 6.7L6.5 4.5Z"
        fill={`url(#${sparkleGradId})`}
      />
      {/* Subtle Bottom-Right Star */}
      <circle cx="34.5" cy="16.5" r="1.4" fill="#FDE047" />
    </svg>
  );
};

/**
 * Geometric 6-point crystal snowflake SVG for Frozen Days & Calendar indicators.
 */
export const StreakSnowflakeIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M12 2V22M3.34 7L20.66 17M20.66 7L3.34 17"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path
      d="M9.5 4.5L12 7L14.5 4.5M9.5 19.5L12 17L14.5 19.5M4.5 10.5L7.6 9.5L6.6 6.4M19.5 13.5L16.4 14.5L17.4 17.6M17.4 6.4L16.4 9.5L19.5 10.5M6.6 17.6L7.6 14.5L4.5 13.5"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="12" r="2.2" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.4" />
  </svg>
);

interface FreezeCardArtworkProps {
  tier: 'single' | 'double' | 'triple' | 'jackpot';
  className?: string;
}

/**
 * Custom icy Freeze Card artwork for the 6 Streak Faded Wheel tiles.
 */
export const FreezeCardArtwork: React.FC<FreezeCardArtworkProps> = ({
  tier,
  className = 'w-12 h-12',
}) => {
  const uid = useId().replace(/:/g, '');
  const cardBackId = `fc-back-${uid}`;
  const cardFrontId = `fc-front-${uid}`;
  const glowId = `fc-glow-${uid}`;

  const isJackpot = tier === 'jackpot';
  const isTriple = tier === 'triple';
  const isDouble = tier === 'double';

  return (
    <svg
      viewBox="0 0 56 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={cardBackId} x1="16" y1="8" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={isJackpot ? '#FDE68A' : '#38BDF8'} />
          <stop offset="100%" stopColor={isJackpot ? '#F59E0B' : '#0284C7'} />
        </linearGradient>
        <linearGradient id={cardFrontId} x1="10" y1="10" x2="40" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#BAE6FD" />
          <stop offset="45%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <radialGradient id={glowId} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={isJackpot ? '#FDE047' : '#7DD3FC'} stopOpacity="0.45" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx="28" cy="28" r="24" fill={`url(#${glowId})`} />

      {/* Back stacked cards for multi-token rewards */}
      {(isDouble || isTriple || isJackpot) && (
        <rect
          x="19"
          y="9"
          width="24"
          height="32"
          rx="6"
          transform="rotate(9 31 25)"
          fill={`url(#${cardBackId})`}
          fillOpacity="0.88"
          stroke="#E0F2FE"
          strokeWidth="1.2"
        />
      )}
      {(isTriple || isJackpot) && (
        <rect
          x="8"
          y="10"
          width="24"
          height="32"
          rx="6"
          transform="rotate(-9 20 26)"
          fill="#0284C7"
          fillOpacity="0.72"
          stroke="#BAE6FD"
          strokeWidth="1.1"
        />
      )}

      {/* Main Front Freeze Card */}
      <rect
        x="14"
        y="11"
        width="26"
        height="34"
        rx="6.5"
        fill={`url(#${cardFrontId})`}
        stroke="#E0F2FE"
        strokeWidth="1.6"
      />
      <rect
        x="16.5"
        y="13.5"
        width="21"
        height="29"
        rx="4.5"
        stroke="white"
        strokeOpacity="0.35"
        strokeWidth="1"
      />

      {/* Inner Icy Flame Emblem */}
      <path
        d="M27.4 18.5C27.4 18.5 34 23.4 34 29.2C34 33 31 36.2 27 36.2C23 36.2 20 33 20 29.2C20 26.2 21.8 23.8 23.2 22.3C23.5 23.9 24.4 24.9 25.3 25.1C24.8 22.7 25.8 20.1 27.4 18.5Z"
        fill="#F0F9FF"
      />
      <path
        d="M27 25.5C27 25.5 30.2 27.9 30.2 30.7C30.2 32.6 28.8 34.1 27 34.1C25.2 34.1 23.8 32.6 23.8 30.7C23.8 28.6 25.4 26.9 27 25.5Z"
        fill={isJackpot ? '#F59E0B' : '#0EA5E9'}
      />

      {/* Sparkle Accent */}
      <path
        d="M44 10L44.9 12.4L47.3 13.3L44.9 14.2L44 16.6L43.1 14.2L40.7 13.3L43.1 12.4L44 10Z"
        fill={isJackpot ? '#FDE047' : '#BAE6FD'}
      />
    </svg>
  );
};

/**
 * Custom frozen flame + cracked ice shield SVG for Protect Your Streak sheet.
 */
export const ProtectStreakShieldArt: React.FC<IconProps> = ({ className = 'w-24 h-24' }) => {
  const uid = useId().replace(/:/g, '');
  const outerIceId = `ps-outer-${uid}`;
  const innerFlameId = `ps-inner-${uid}`;
  const coreId = `ps-core-${uid}`;

  return (
    <svg
      viewBox="0 0 112 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={outerIceId} x1="22" y1="10" x2="88" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="40%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id={innerFlameId} x1="36" y1="30" x2="76" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={coreId} x1="56" y1="48" x2="56" y2="80" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#BAE6FD" />
        </linearGradient>
      </defs>

      {/* Atmospheric icy halo */}
      <circle cx="56" cy="58" r="44" fill="#38BDF8" fillOpacity="0.16" />

      {/* Outer Faceted Ice Flame Block */}
      <path
        d="M57 12C64 25 78 33 84 48C89 60 88 76 76 86C67 93 52 96 40 90C28 84 22 71 24 56C25 46 31 37 37 31C37 40 42 46 47 47C44 36 47 22 57 12Z"
        fill={`url(#${outerIceId})`}
        stroke="#E0F2FE"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Facet Highlight & Frost Edges */}
      <path
        d="M57 12C51 24 53 38 61 46C69 54 78 58 84 48"
        stroke="white"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M27 68L34 62M79 74L86 78M44 92L41 99M71 91L73 98"
        stroke="#BAE6FD"
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* Inner Deep Frost Flame */}
      <path
        d="M56 32C62 42 71 49 72 62C73 73 65 82 55 82C45 82 38 74 39 63C40 55 45 48 50 44C50 49 52 53 55 54C53 46 53 39 56 32Z"
        fill={`url(#${innerFlameId})`}
      />

      {/* Bright Snow/Water Core Drop */}
      <path
        d="M55.5 52C59.5 57.5 64 62.5 64 67.5C64 72.2 60.2 76 55.5 76C50.8 76 47 72.2 47 67.5C47 62.5 51.5 57.5 55.5 52Z"
        fill={`url(#${coreId})`}
      />

      {/* Floating Ice Shards */}
      <rect x="19" y="54" width="6" height="6" rx="1.5" transform="rotate(-18 19 54)" fill="#F0F9FF" />
      <rect x="85" y="42" width="5" height="5" rx="1.2" transform="rotate(24 85 42)" fill="#E0F2FE" />
      <circle cx="88" cy="64" r="2.2" fill="#BAE6FD" />
    </svg>
  );
};
