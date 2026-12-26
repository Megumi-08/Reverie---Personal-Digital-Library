import React from 'react';
import { motion } from 'motion/react';
import { Home, Library as LibraryIcon, Search, Settings, BarChart2, Sparkles, Layers, BookOpen } from 'lucide-react';
import { Book, Library, ReadingProgress } from '../types';
import { ReverieSidebarIcon } from './ReverieSidebarIcon';

interface NavigationProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  libraries?: Library[];
  selectedLibraryId?: string | null;
  onSelectLibrary?: (libraryId: string) => void;
  recentBook?: Book;
  recentProgress?: ReadingProgress;
  onOpenBook?: (book: Book) => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: (event?: React.MouseEvent<HTMLElement>) => void;
  hasStatsNotificationDot?: boolean;
}

const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'library', label: 'Library', icon: LibraryIcon },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'stats', label: 'Statistics', icon: BarChart2 },
  { id: 'settings', label: 'Settings', icon: Settings },
] as const;

export const Navigation: React.FC<NavigationProps> = React.memo(({
  currentTab,
  setCurrentTab,
  libraries = [],
  selectedLibraryId,
  onSelectLibrary,
  recentBook,
  recentProgress,
  onOpenBook,
  isDarkMode = false,
  hasStatsNotificationDot = false,
}) => {

  return (
    <>
      {/* Desktop & Tablet Sticky Left Sidebar with Apple Glassmorphic Acrylic */}
      <aside className="hidden md:flex flex-col w-60 lg:w-72 apple-glass-frosted dark:!bg-[#0a0a0d] border-r border-white/60 dark:border-white/[0.07] p-5 lg:p-8 shrink-0 h-dvh sticky top-0 self-start overflow-y-auto custom-scrollbar justify-between select-none font-sans-ui z-30">
        <div className="space-y-6">
          {/* REVERIE Brand Header */}
          <button
            type="button"
            className="w-full cursor-pointer group flex items-center gap-3.5 text-left"
            onClick={() => setCurrentTab('home')}
            title="REVERIE — Return to Home"
          >
            <ReverieSidebarIcon
              isDarkMode={isDarkMode}
              size={42}
              className="group-hover:scale-105 transition-transform shrink-0"
            />
            <div>
              <span className="block font-display font-bold text-xl lg:text-2xl tracking-wider text-[#2D2A26] dark:text-[#F4EFE8] uppercase leading-none">
                Reverie
              </span>
              <span className="block text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold mt-1">
                Personal Library
              </span>
            </div>
          </button>

          {/* Navigation Items with Animated Indicator Pill */}
          <nav className="space-y-2">
            <ul className="space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = currentTab === item.id;
                const showRedDot = hasStatsNotificationDot && item.id === 'stats';
                return (
                  <li key={item.id}>
                    <button
                      onClick={() => setCurrentTab(item.id)}
                      className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-semibold transition-colors group ${
                        isActive
                          ? 'text-[#b45309] dark:text-amber-400 font-bold'
                          : 'text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
                      }`}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="desktop-active-nav-pill"
                          className="absolute inset-0 bg-white/85 dark:bg-[#19191f] shadow-sm border border-white/80 dark:border-white/[0.09] rounded-2xl -z-0"
                          transition={{
                            type: 'spring',
                            stiffness: 420,
                            damping: 32,
                            mass: 0.8,
                          }}
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center justify-center">
                        <Icon
                          className={`w-4 h-4 transition-transform ${
                            isActive
                              ? 'text-[#b45309] dark:text-amber-400 stroke-[2.5] scale-105'
                              : 'text-[#6b5d4d] dark:text-[#b3a99b] group-hover:scale-105'
                          }`}
                        />
                        {showRedDot && (
                          <span
                            aria-label="Weekend reward spin available"
                            className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#0a0a0d] animate-pulse"
                          />
                        )}
                      </span>
                      <span className="text-[13px] relative z-10">{item.label}</span>
                      {showRedDot && !isActive && (
                        <span className="ml-auto px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[10px] font-bold relative z-10">
                          Spin
                        </span>
                      )}
                      {isActive && (
                        <motion.span
                          layoutId="desktop-active-dot"
                          className="ml-auto w-1.5 h-1.5 rounded-full bg-[#d97706] dark:bg-amber-400 shadow-xs relative z-10"
                          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                        />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Dynamic Library Spaces Section */}
            {libraries.length > 0 && (
              <div className="pt-4">
                <p className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] mb-2 px-1 font-bold">
                  Library Spaces
                </p>
                <ul className="space-y-1 max-h-40 overflow-y-auto pr-1">
                  {libraries.map((lib) => {
                    const isSpaceSelected = currentTab === 'library' && selectedLibraryId === lib.id;
                    return (
                      <li key={lib.id}>
                        <button
                          onClick={() => {
                            if (onSelectLibrary) {
                              onSelectLibrary(lib.id);
                            } else {
                              setCurrentTab('library');
                            }
                          }}
                          className={`text-xs flex items-center gap-2.5 px-3 py-2 rounded-xl transition-all w-full text-left cursor-pointer ${
                              isSpaceSelected
                                ? 'bg-white/75 dark:bg-[#19191f] text-[#b45309] dark:text-amber-400 font-bold shadow-2xs'
                                : 'text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8] hover:bg-white/40 dark:hover:bg-white/[0.04] font-medium'
                          }`}
                        >
                          <Layers className="w-3.5 h-3.5 shrink-0 text-[#b45309] dark:text-amber-400" />
                          <span className="truncate">{lib.name}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </nav>
        </div>

        {/* Sidebar Footer & Continue Reading Frosted Widget */}
        {recentBook && (
          <div className="pt-4 border-t border-white/60 dark:border-white/10">
            <div className="apple-glass rounded-2xl p-3 space-y-2 relative overflow-hidden group">
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] font-bold">
                <span className="text-[#b45309] dark:text-amber-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> In Progress
                </span>
                <span className="font-mono tabular-nums">{recentProgress ? `${recentProgress.percentage}%` : '0%'}</span>
              </div>
              <div className="flex gap-2.5 items-center">
                <div className="w-9 h-12 rounded-lg bg-amber-900/10 dark:bg-black/30 overflow-hidden shrink-0 border border-white/40 dark:border-white/10 shadow-xs">
                  {recentBook.coverUrl ? (
                    <img
                      src={recentBook.coverUrl}
                      alt={recentBook.displayTitle}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <BookOpen className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-xs font-bold text-[#2D2A26] dark:text-[#F4EFE8] truncate">
                    {recentBook.displayTitle}
                  </p>
                  <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate mt-0.5">
                    {recentBook.author}
                  </p>
                </div>
              </div>
              <button
                onClick={() => onOpenBook && onOpenBook(recentBook)}
                className="w-full py-1.5 px-3 glass-button-primary text-white text-xs font-bold rounded-xl transition-transform text-center block shadow-xs"
              >
                Resume
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Floating Apple Glass Bottom Dock for Mobile with Fast-Response iOS Spring Physics */}
      <nav
        aria-label="Mobile Navigation"
        style={{ bottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
        className="md:hidden fixed left-3 right-3 max-w-md mx-auto apple-glass-dock rounded-3xl p-1.5 z-40 grid grid-cols-5 items-center select-none shadow-2xl touch-manipulation transform-gpu"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          const showRedDot = hasStatsNotificationDot && item.id === 'stats';
          return (
            <motion.button
              key={item.id}
              onClick={() => setCurrentTab(item.id)}
              whileTap={{ scale: 0.90 }}
              className="relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-2xl min-h-[48px] focus:outline-hidden touch-manipulation cursor-pointer active:opacity-90"
              style={{ WebkitTapHighlightColor: 'transparent' }}
            >
              {/* Apple Fluid Gliding Glass Active Capsule */}
              {isActive && (
                <motion.div
                  layoutId="apple-dock-active-pill"
                  className="absolute inset-0 dock-active-pill rounded-2xl border border-white/90 dark:border-white/[0.1] -z-0 transform-gpu"
                  transition={{
                    type: 'spring',
                    stiffness: 640,
                    damping: 38,
                    mass: 0.32,
                  }}
                />
              )}

              {/* Animated Icon with High-Velocity Responsive Elevation */}
              <motion.div
                className="relative z-10 flex items-center justify-center transform-gpu"
                animate={{
                  scale: isActive ? 1.14 : 1,
                  y: isActive ? -1.5 : 0,
                }}
                transition={{
                  type: 'spring',
                  stiffness: 680,
                  damping: 30,
                  mass: 0.25,
                }}
              >
                <Icon
                  className={`w-4.5 h-4.5 transition-colors duration-150 ${
                    isActive
                      ? 'text-[#b45309] dark:text-amber-400 stroke-[2.4]'
                      : 'text-[#6b5d4d] dark:text-[#b3a99b] stroke-[1.8]'
                  }`}
                />
                {showRedDot && (
                  <span
                    aria-label="Weekend reward spin available"
                    className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#121216] animate-pulse"
                  />
                )}
              </motion.div>

              {/* Animated Label */}
              <motion.span
                className={`relative z-10 text-[11px] tracking-tight leading-none truncate max-w-[58px] transition-colors duration-150 ${
                  isActive
                    ? 'text-[#b45309] dark:text-amber-400 font-bold'
                    : 'text-[#6b5d4d] dark:text-[#b3a99b] font-medium'
                }`}
                animate={{
                  scale: isActive ? 1.02 : 0.95,
                }}
                transition={{ duration: 0.12 }}
              >
                {item.label}
              </motion.span>
            </motion.button>
          );
        })}
      </nav>
    </>
  );
});

Navigation.displayName = 'Navigation';


