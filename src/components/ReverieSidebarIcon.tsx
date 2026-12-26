import React from 'react';

interface ReverieSidebarIconProps {
  isDarkMode?: boolean;
  size?: number;
  className?: string;
}

/**
 * REVERIE Sidebar Brand Icon
 * Mode-aware brand icon for the sidebar brand header.
 * - In Light mode (default): Renders the warm ivory/cream squircle with illuminated honey-gold pages,
 *   espresso book wings, and the floating golden diamond star with center cutout.
 * - In Dark mode: Renders the deep chocolate-obsidian squircle with radiant warm ivory outer book wings,
 *   glowing amber-gold illuminated pages, and the floating ivory diamond star.
 */
export const ReverieSidebarIcon: React.FC<ReverieSidebarIconProps> = ({
  isDarkMode = false,
  size = 42,
  className = '',
}) => {
  if (!isDarkMode) {
    // Light Mode (Default) Brand Icon
    return (
      <div
        style={{ width: size, height: size }}
        className={`relative rounded-[24%] overflow-hidden shadow-md shadow-amber-900/10 border border-amber-900/10 shrink-0 flex items-center justify-center bg-[#f8f1e7] transition-all duration-200 select-none ${className}`}
      >
        <img
          src="/reverie-sidebar-light.png"
          alt="REVERIE Light Mode Icon"
          className="w-full h-full object-cover"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />

        {/* Crisp Geometric SVG Fallback */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none -z-10">
          <svg
            viewBox="0 0 100 100"
            width={size}
            height={size}
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="light-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fbf5ee" />
                <stop offset="100%" stopColor="#ede3d5" />
              </linearGradient>
              <linearGradient id="book-gold" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#f7c27d" />
                <stop offset="100%" stopColor="#cf7e2f" />
              </linearGradient>
              <linearGradient id="page-glow" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f9d59b" />
                <stop offset="100%" stopColor="#e3913a" />
              </linearGradient>
            </defs>

            <rect width="100" height="100" rx="24" fill="url(#light-bg)" />

            {/* Floating Diamond Star with Center Cutout */}
            <g>
              <path
                d="M50 22 L54.5 32.5 L60 35 L54.5 37.5 L50 48 L45.5 37.5 L40 35 L45.5 32.5 Z"
                fill="url(#book-gold)"
              />
              <polygon points="50,31 52.5,35 50,39 47.5,35" fill="#f8f1e7" />
            </g>

            {/* Open Book Wings & Luminous Pages */}
            <g>
              <path
                d="M32 42 L50 64 L68 42 L68 62 L50 67 L32 62 Z"
                fill="#2b1b12"
              />
              <path
                d="M50 64 C 44 57, 36 50, 36 40 C 44 42, 48 50, 50 64 Z"
                fill="url(#page-glow)"
                opacity="0.88"
              />
              <path
                d="M50 63 C 45 57, 40 48, 41 38 C 47 41, 49 50, 50 63 Z"
                fill="#fde3be"
                opacity="0.6"
              />
              <path
                d="M50 64 C 56 57, 64 50, 64 40 C 56 42, 52 50, 50 64 Z"
                fill="url(#page-glow)"
                opacity="0.88"
              />
              <path
                d="M50 63 C 55 57, 60 48, 59 38 C 53 41, 51 50, 50 63 Z"
                fill="#fde3be"
                opacity="0.6"
              />
              <line
                x1="50"
                y1="40"
                x2="50"
                y2="66"
                stroke="#fff8ee"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </g>
          </svg>
        </div>
      </div>
    );
  }

  // Dark Mode Brand Icon (provided by user for dark theme)
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative rounded-[24%] overflow-hidden shadow-lg shadow-black/50 border border-amber-500/20 shrink-0 flex items-center justify-center bg-[#17110d] transition-all duration-200 select-none ${className}`}
    >
      <img
        src="/reverie-sidebar-dark.png"
        alt="REVERIE Dark Mode Icon"
        className="w-full h-full object-cover"
        onError={(e) => {
          e.currentTarget.style.display = 'none';
        }}
      />

      {/* Crisp Geometric SVG Fallback for Dark Mode */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none -z-10">
        <svg
          viewBox="0 0 100 100"
          width={size}
          height={size}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="dark-bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1e1611" />
              <stop offset="50%" stopColor="#15100c" />
              <stop offset="100%" stopColor="#0d0907" />
            </linearGradient>
            <radialGradient id="dark-amber-aura" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.22" />
              <stop offset="65%" stopColor="#b45309" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#120e0a" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="dark-pages" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#fed7aa" />
              <stop offset="40%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#9a3412" />
            </linearGradient>
            <linearGradient id="ivory-wing" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fef3c7" />
              <stop offset="100%" stopColor="#e2d2be" />
            </linearGradient>
          </defs>

          {/* Squircle base & warm ambient glow */}
          <rect width="100" height="100" rx="24" fill="url(#dark-bg)" />
          <circle cx="50" cy="50" r="42" fill="url(#dark-amber-aura)" />

          {/* Floating Warm Ivory Diamond Star */}
          <g>
            <path
              d="M50 22 L54.5 32.5 L60 35 L54.5 37.5 L50 48 L45.5 37.5 L40 35 L45.5 32.5 Z"
              fill="url(#ivory-wing)"
            />
            {/* Center amber dot/cutout */}
            <polygon points="50,31.5 52,35 50,38.5 48,35" fill="#f59e0b" opacity="0.9" />
          </g>

          {/* Open Book: Soft Ivory Outer Binding + Glowing Amber Pages */}
          <g>
            {/* Warm Ivory Outer Hardcover Wings */}
            <path
              d="M32 42 L50 64 L68 42 L68 62 L50 67 L32 62 Z"
              fill="url(#ivory-wing)"
            />

            {/* Glowing Inner Amber Folios */}
            <path
              d="M50 64 C 44 57, 36 50, 36 40 C 44 42, 48 50, 50 64 Z"
              fill="url(#dark-pages)"
            />
            <path
              d="M50 63 C 45 57, 40 48, 41 38 C 47 41, 49 50, 50 63 Z"
              fill="#fff7ed"
              opacity="0.5"
            />

            <path
              d="M50 64 C 56 57, 64 50, 64 40 C 56 42, 52 50, 50 64 Z"
              fill="url(#dark-pages)"
            />
            <path
              d="M50 63 C 55 57, 60 48, 59 38 C 53 41, 51 50, 50 63 Z"
              fill="#fff7ed"
              opacity="0.5"
            />

            {/* Core Luminescence */}
            <line
              x1="50"
              y1="40"
              x2="50"
              y2="66"
              stroke="#ffffff"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>
    </div>
  );
};
