import React, { useState, useRef, useLayoutEffect, useCallback } from 'react';
import {
  useScroll,
  useTransform,
  useMotionValue,
  useSpring,
  useReducedMotion,
} from 'motion/react';
import { Plus, ArrowRight, Layers, Trash2, UploadCloud } from 'lucide-react';
import { Book, Library, ReadingProgress, DailyGoal, GlassStyle, HomeBannerSettings, UserProfile } from '../types';
import { Bookshelf } from '../components/Bookshelf';
import { DailyGoalRing } from '../components/DailyGoalRing';
import { Header } from '../components/Header';
import { LibraryShowcase } from '../components/LibraryShowcase';
import { UploadConfirmationModal } from '../components/UploadConfirmationModal';

interface HomeViewProps {
  books: Book[];
  libraries: Library[];
  progressMap: Record<string, ReadingProgress>;
  bookmarkCounts: Record<string, number>;
  dailyGoal?: DailyGoal;
  todayMinutes?: number;
  todayPages?: number;
  currentStreak?: number;
  celebrateGoalTrigger?: number;
  isRefreshing?: boolean;
  isDarkMode?: boolean;
  onRefreshLibrary?: () => void;
  onToggleDarkMode?: (event?: React.MouseEvent<HTMLElement>) => void;
  glassStyle?: GlassStyle;
  homeBanner?: HomeBannerSettings;
  profile?: UserProfile;
  showProfileDot?: boolean;
  onNavigateToProfile?: () => void;
  onOpenBook: (book: Book) => void;
  onEditCover: (book: Book) => void;
  onRename: (book: Book) => void;
  onMoveLibrary: (book: Book) => void;
  onViewDetails: (book: Book) => void;
  onRemove: (book: Book) => void;
  onCreateLibrary: () => void;
  onNavigateToLibrary: (libId?: string) => void;
  onNavigateToSettings?: () => void;
  onNavigateToBackupRecovery?: () => void;
  hasSampleBooks?: boolean;
  onClearSampleBooks?: () => void;
  recentlySlidBookId?: string | null;
  onImportFiles?: (
    files: File[],
    options?: {
      title?: string;
      author?: string;
      libraryId?: string;
      coverUrl?: string;
    },
    onProgress?: (progressPercent: number, currentFileName: string, step: string) => void
  ) => Promise<{ count: number; lastBook?: Book }>;
}

export const HomeView: React.FC<HomeViewProps> = ({
  books,
  libraries,
  progressMap,
  bookmarkCounts,
  dailyGoal = { type: 'minutes', target: 30, enabled: true },
  todayMinutes = 0,
  todayPages = 0,
  currentStreak = 0,
  celebrateGoalTrigger = 0,
  isRefreshing = false,
  isDarkMode = false,
  onRefreshLibrary,
  onToggleDarkMode,
  glassStyle = 'frosted',
  homeBanner,
  profile,
  showProfileDot = false,
  onNavigateToProfile,
  onOpenBook,
  onEditCover,
  onRename,
  onMoveLibrary,
  onViewDetails,
  onRemove,
  onCreateLibrary,
  onNavigateToLibrary,
  onNavigateToSettings,
  hasSampleBooks = false,
  onClearSampleBooks,
  recentlySlidBookId,
  onImportFiles,
}) => {
  const [quickAddFiles, setQuickAddFiles] = useState<File[]>([]);
  const [quickAddLibraryId, setQuickAddLibraryId] = useState<string | undefined>(undefined);
  const [showUploadModal, setShowUploadModal] = useState<boolean>(false);

  const heroStageRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const greetingRowRef = useRef<HTMLDivElement | null>(null);
  const greetingTitleRef = useRef<HTMLHeadingElement | null>(null);
  const goalCardWrapperRef = useRef<HTMLDivElement | null>(null);
  const [stickyMetrics, setStickyMetrics] = useState<{
    heroHeight: number;
    initialOverlap: number;
    travelDistance: number;
    gapAfterGoal: number;
  }>({
    heroHeight: 410,
    initialOverlap: 140,
    travelDistance: 165,
    gapAfterGoal: 28,
  });

  const isGoalEnabled = Boolean(dailyGoal?.enabled);
  const shouldReduceMotion = useReducedMotion();

  // GPU-only scroll + pointer/touch depth parallax across the sticky hero stage (zero React re-renders per frame)
  const { scrollYProgress } = useScroll({
    target: heroStageRef,
    offset: ['start start', 'end start'],
  });

  const totalStageScroll = Math.max(1, stickyMetrics.heroHeight + stickyMetrics.travelDistance);
  const releaseFraction =
    isGoalEnabled && stickyMetrics.travelDistance > 0
      ? Math.min(0.65, stickyMetrics.travelDistance / totalStageScroll)
      : 0.35;

  const rawParallaxX = useMotionValue(0);
  const rawParallaxY = useMotionValue(0);
  const springParallaxX = useSpring(rawParallaxX, { stiffness: 120, damping: 24, mass: 0.65 });
  const springParallaxY = useSpring(rawParallaxY, { stiffness: 120, damping: 24, mass: 0.65 });
  const touchOriginRef = useRef<{ x: number; y: number } | null>(null);

  const subtitleOpacity = useTransform(
    scrollYProgress,
    [0, Math.max(0.05, releaseFraction * 0.25), Math.max(0.1, releaseFraction * 0.9)],
    [1, 0.85, 0]
  );

  // Deep background artwork layer (responds to scroll / touch scroll + mouse / touch pointer)
  const scrollBgScale = useTransform(
    scrollYProgress,
    [0, releaseFraction, 1],
    shouldReduceMotion ? [1, 1, 1] : [1.0, 1.04, 1.05]
  );
  const scrollBgY = useTransform(
    scrollYProgress,
    [0, releaseFraction, 1],
    shouldReduceMotion ? [0, 0, 0] : [0, -18, -28]
  );
  const pointerBgX = useTransform(
    springParallaxX,
    [-1, 1],
    shouldReduceMotion ? [0, 0] : [-14, 14]
  );
  const pointerBgY = useTransform(
    springParallaxY,
    [-1, 1],
    shouldReduceMotion ? [0, 0] : [-10, 10]
  );
  const bgY = useTransform([scrollBgY, pointerBgY], ([sy, py]) => Number(sy) + Number(py));

  // Mid-depth atmospheric light sheen layer
  const sheenX = useTransform(
    springParallaxX,
    [-1, 1],
    shouldReduceMotion ? [0, 0] : [10, -10]
  );
  const sheenY = useTransform(
    springParallaxY,
    [-1, 1],
    shouldReduceMotion ? [0, 0] : [6, -6]
  );

  // Foreground greeting micro counter-depth layer
  const greetingScrollY = useTransform(
    scrollYProgress,
    [0, releaseFraction, 1],
    shouldReduceMotion ? [0, 0, 0] : [0, 8, 12]
  );
  const greetingX = useTransform(
    springParallaxX,
    [-1, 1],
    shouldReduceMotion ? [0, 0] : [4, -4]
  );
  const greetingPointerY = useTransform(
    springParallaxY,
    [-1, 1],
    shouldReduceMotion ? [0, 0] : [3, -3]
  );
  const greetingY = useTransform(
    [greetingScrollY, greetingPointerY],
    ([sy, py]) => Number(sy) + Number(py)
  );

  const handleHeroPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (shouldReduceMotion || e.pointerType === 'touch') return;
      const el = heroStageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
      rawParallaxX.set(nx);
      rawParallaxY.set(ny);
    },
    [shouldReduceMotion, rawParallaxX, rawParallaxY]
  );

  const resetHeroParallax = useCallback(() => {
    touchOriginRef.current = null;
    rawParallaxX.set(0);
    rawParallaxY.set(0);
  }, [rawParallaxX, rawParallaxY]);

  const handleHeroTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (shouldReduceMotion || e.touches.length === 0) return;
      const touch = e.touches[0];
      touchOriginRef.current = { x: touch.clientX, y: touch.clientY };
    },
    [shouldReduceMotion]
  );

  const handleHeroTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (shouldReduceMotion || e.touches.length === 0 || !touchOriginRef.current) return;
      const touch = e.touches[0];
      const dx = touch.clientX - touchOriginRef.current.x;
      const dy = touch.clientY - touchOriginRef.current.y;
      const nx = Math.max(-1, Math.min(1, dx / 110));
      const ny = Math.max(-1, Math.min(1, dy / 110));
      rawParallaxX.set(nx * 0.85);
      rawParallaxY.set(ny * 0.85);
    },
    [shouldReduceMotion, rawParallaxX, rawParallaxY]
  );

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;

    const measureStickyHero = () => {
      const isSmallScreen = window.innerWidth < 640;
      const gapAfterGoal = isSmallScreen ? 20 : 28;

      if (!isGoalEnabled || !headerRef.current || !goalCardWrapperRef.current) {
        setStickyMetrics((prev) =>
          prev.initialOverlap === 0 &&
          prev.travelDistance === 0 &&
          prev.gapAfterGoal === gapAfterGoal
            ? prev
            : { heroHeight: 280, initialOverlap: 0, travelDistance: 0, gapAfterGoal }
        );
        return;
      }

      const heroRect = headerRef.current.getBoundingClientRect();
      const heroH = heroRect.height;
      const goalH = goalCardWrapperRef.current.getBoundingClientRect().height;
      if (heroH <= 0 || goalH <= 0) return;

      const greetingBottom = greetingRowRef.current
        ? Math.max(0, greetingRowRef.current.getBoundingClientRect().bottom - heroRect.top)
        : Math.round(heroH * 0.3);

      const titleBottom = greetingTitleRef.current
        ? Math.max(0, greetingTitleRef.current.getBoundingClientRect().bottom - heroRect.top)
        : Math.round(heroH * 0.2);

      // Stage 1: Hero background visibly reaches the bottom boundary of the Goal card,
      // while leaving open atmospheric hero artwork below the greeting subtitle.
      const minInitialClearance = isSmallScreen ? 12 : 20;
      const maxSafeOverlap = Math.max(0, heroH - (greetingBottom + minInitialClearance));
      const initialOverlap = Math.round(Math.min(goalH, maxSafeOverlap));

      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        setStickyMetrics((prev) =>
          prev.heroHeight === Math.round(heroH) &&
          prev.initialOverlap === initialOverlap &&
          prev.travelDistance === 0 &&
          prev.gapAfterGoal === gapAfterGoal
            ? prev
            : { heroHeight: Math.round(heroH), initialOverlap, travelDistance: 0, gapAfterGoal }
        );
        return;
      }

      // Stage 2 -> Stage 3 Release:
      // Goal card glides upward over the subtitle closer to the main greeting title
      // (~50% hero coverage point), then releases smoothly into normal scroll.
      const cardStartTop = heroH - initialOverlap;
      const minTopRightSafe = isSmallScreen ? 68 : 74;
      const releaseCardTop = Math.max(
        titleBottom + (isSmallScreen ? 8 : 12),
        minTopRightSafe,
        Math.round(heroH * 0.24)
      );

      const travelDistance = Math.max(0, Math.round(cardStartTop - releaseCardTop));

      setStickyMetrics((prev) =>
        prev.heroHeight === Math.round(heroH) &&
        prev.initialOverlap === initialOverlap &&
        prev.travelDistance === travelDistance &&
        prev.gapAfterGoal === gapAfterGoal
          ? prev
          : { heroHeight: Math.round(heroH), initialOverlap, travelDistance, gapAfterGoal }
      );
    };

    measureStickyHero();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        measureStickyHero();
      });
      if (headerRef.current) ro.observe(headerRef.current);
      if (greetingRowRef.current) ro.observe(greetingRowRef.current);
      if (greetingTitleRef.current) ro.observe(greetingTitleRef.current);
      if (goalCardWrapperRef.current) ro.observe(goalCardWrapperRef.current);
    }

    window.addEventListener('resize', measureStickyHero);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureStickyHero);
    };
  }, [isGoalEnabled, dailyGoal?.type, dailyGoal?.target, currentStreak, books.length]);

  const handleQuickAdd = (files: File[], targetLibraryId: string) => {
    setQuickAddFiles(files);
    setQuickAddLibraryId(targetLibraryId);
    setShowUploadModal(true);
  };
  // Find most recently opened or active book
  const continueReadingBook =
    [...books]
      .filter((b) => progressMap[b.id]?.percentage > 0)
      .sort((a, b) => {
        const timeA = new Date(progressMap[a.id]?.updatedAt || a.addedAt).getTime();
        const timeB = new Date(progressMap[b.id]?.updatedAt || b.addedAt).getTime();
        return timeB - timeA;
      })[0] || books[0];

  const continueProgress = continueReadingBook ? progressMap[continueReadingBook.id] : undefined;
  const percent = continueProgress?.percentage || 0;

  // Recently added books (sorted by addedAt)
  const recentlyAddedBooks = [...books]
    .sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime())
    .slice(0, 6);

  return (
    <div className="font-sans-ui">
      {/* Sticky Hero Composition Stage:
          Stage 1 (scroll=0): Hero extends smoothly down to the bottom edge of the Daily Goal card.
          Stage 2 (scroll 0 -> travelDistance): Header remains sticky while Daily Goal + Continue Reading glide upward over the lower hero toward the greeting.
          Stage 3 (scroll > travelDistance): Sticky releases naturally so hero + Goal card + feed scroll upward together. */}
      <div
        ref={heroStageRef}
        onPointerMove={handleHeroPointerMove}
        onPointerLeave={resetHeroParallax}
        onTouchStart={handleHeroTouchStart}
        onTouchMove={handleHeroTouchMove}
        onTouchEnd={resetHeroParallax}
        onTouchCancel={resetHeroParallax}
        className="relative"
        style={
          isGoalEnabled && stickyMetrics.travelDistance > 0
            ? { paddingBottom: `${stickyMetrics.travelDistance}px` }
            : undefined
        }
      >
        <div className={`${isGoalEnabled ? 'sticky top-0' : 'relative'} z-0`}>
          <Header
            headerRef={headerRef}
            greetingRowRef={greetingRowRef}
            greetingTitleRef={greetingTitleRef}
            hasGoalCard={isGoalEnabled}
            subtitleOpacity={isGoalEnabled && stickyMetrics.travelDistance > 0 ? subtitleOpacity : undefined}
            bgScale={scrollBgScale}
            bgX={pointerBgX}
            bgY={bgY}
            sheenX={sheenX}
            sheenY={sheenY}
            greetingX={greetingX}
            greetingY={greetingY}
            bookCount={books.length}
            onRefreshLibrary={onRefreshLibrary}
            isRefreshing={isRefreshing}
            isDarkMode={isDarkMode}
            onToggleDarkMode={onToggleDarkMode}
            glassStyle={glassStyle}
            homeBanner={homeBanner}
            profile={profile}
            showProfileDot={showProfileDot}
            onNavigateToProfile={onNavigateToProfile}
          />
        </div>

        {/* Daily Reading Goal Foreground Layer (glides up with the rising page canvas beneath it) */}
        {isGoalEnabled && (
          <div
            ref={goalCardWrapperRef}
            className="relative z-10"
            style={{ marginTop: `-${stickyMetrics.initialOverlap}px` }}
          >
            {/* Full-width page canvas starting right at the bottom edge of the Daily Goal card
                so the entire frosted card reflects the hero banner while Continue Reading stays crisp */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bg-[#f4efe8] dark:bg-[#070709]"
              style={{
                top: '100%',
                bottom: `-${stickyMetrics.travelDistance + stickyMetrics.gapAfterGoal + 8}px`,
              }}
            >
              <div
                className="absolute inset-x-0 -top-4 h-4"
                style={{
                  background: isDarkMode
                    ? 'linear-gradient(to top, var(--pal-bg, #070709) 0%, color-mix(in srgb, var(--pal-bg, #070709) 45%, transparent) 55%, transparent 100%)'
                    : 'linear-gradient(to top, var(--pal-bg, #f4efe8) 0%, color-mix(in srgb, var(--pal-bg, #f4efe8) 45%, transparent) 55%, transparent 100%)',
                }}
              />
            </div>

            <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-8 relative z-10">
              <section>
                <DailyGoalRing
                  goal={dailyGoal}
                  todayMinutes={todayMinutes}
                  todayPages={todayPages}
                  currentStreak={currentStreak}
                  celebrateTrigger={celebrateGoalTrigger}
                  onOpenSettings={onNavigateToSettings}
                  onStartReading={continueReadingBook ? () => onOpenBook(continueReadingBook) : undefined}
                  activeBookTitle={continueReadingBook?.displayTitle}
                />
              </section>
            </div>
          </div>
        )}
      </div>

      {/* Main Home Feed rising seamlessly beneath the Daily Goal card */}
      <div
        className="relative z-10 bg-[#f4efe8] dark:bg-[#070709]"
        style={{
          marginTop: isGoalEnabled
            ? `${stickyMetrics.gapAfterGoal - stickyMetrics.travelDistance}px`
            : `${stickyMetrics.gapAfterGoal}px`,
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-8 space-y-6 sm:space-y-8">

      {/* Sample Library Explore Notice — automatically clears on first real book upload */}
      {hasSampleBooks && (
        <section aria-label="Sample Books Notice">
          <div className="apple-glass rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 border border-[#6D28D9]/20 dark:border-[#C084FC]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="min-w-0">
              <p className="text-xs sm:text-[13px] font-bold text-[#231A26] dark:text-[#F6F2FA] leading-snug">
                Exploring with sample books
              </p>
              <p className="text-[11px] sm:text-xs text-[#5E5163] dark:text-[#C5BAD1] leading-snug font-medium mt-0.5">
                Look around freely — all sample books and demo data clear automatically when you upload your first real book.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {onClearSampleBooks && (
                <button
                  type="button"
                  onClick={onClearSampleBooks}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#5E5163] dark:text-[#C5BAD1] hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Clear samples</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateToLibrary()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl glass-button-primary text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <UploadCloud className="w-3.5 h-3.5 shrink-0" />
                <span>Add first book</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Continue Reading Section (Ultra Clear Glass Card) */}
      {continueReadingBook && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold">
              Continue Reading
            </h2>
            <span className="text-xs font-semibold text-[#b45309] dark:text-amber-400 tabular-nums">
              {percent}% completed
            </span>
          </div>

          <div className="apple-glass-frosted p-5 sm:p-7 md:p-8 rounded-3xl flex flex-col sm:flex-row gap-5 sm:gap-7 md:gap-8 items-center transition-all relative overflow-hidden group border border-white/60 dark:border-white/10">
            {/* Book Cover Container with 3D Float */}
            <button
              type="button"
              onClick={() => onOpenBook(continueReadingBook)}
              aria-label={`Resume reading ${continueReadingBook.displayTitle}`}
              className="w-28 sm:w-32 md:w-36 h-40 sm:h-48 md:h-52 bg-[#2D2A26] dark:bg-[#141418] rounded-2xl shadow-xl flex-shrink-0 flex items-center justify-center text-center p-1.5 cursor-pointer book-cover-3d overflow-hidden relative border border-white/60 dark:border-white/[0.08]"
            >
              {continueReadingBook.coverUrl ? (
                <img
                  src={continueReadingBook.coverUrl}
                  alt={continueReadingBook.displayTitle}
                  className="w-full h-full object-cover rounded-xl"
                />
              ) : (
                <p className="font-display italic text-white text-xs px-2">
                  {continueReadingBook.displayTitle}
                </p>
              )}
            </button>

            {/* Reading Details & Progress */}
            <div className="flex-1 min-w-0 space-y-3 w-full text-center sm:text-left relative z-10">
              <div>
                <span className="text-[11px] bg-amber-500/15 text-[#92400e] dark:text-amber-300 px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider inline-block border border-amber-500/20">
                  {continueReadingBook.format.toUpperCase()}
                </span>
                <h3 className="text-xl sm:text-2xl md:text-3xl font-display font-bold text-[#2D2A26] dark:text-[#F4EFE8] mt-1.5 leading-tight">
                  {continueReadingBook.displayTitle}
                </h3>
                <p className="text-xs sm:text-sm text-[#6b5d4d] dark:text-[#b3a99b] truncate font-medium">
                  {continueReadingBook.author || 'Unknown Author'}
                </p>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between text-xs text-[#2D2A26] dark:text-[#F4EFE8] tabular-nums">
                  <span className="font-bold text-[#b45309] dark:text-amber-400">{percent}% Read</span>
                  <span className="text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
                    {continueProgress?.currentPage
                      ? `Page ${continueProgress.currentPage} of ${
                          continueProgress.totalPages || continueReadingBook.pageCount || 100
                        }`
                      : `${continueReadingBook.pageCount || 100} pages`}
                  </span>
                </div>
                <div className="h-2 w-full bg-black/5 dark:bg-white/10 rounded-full overflow-hidden p-0.5">
                  <div
                    className="h-full bg-gradient-to-r from-amber-600 to-amber-400 rounded-full shadow-xs transition-all duration-500"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-center sm:justify-start gap-3">
                <button
                  onClick={() => onOpenBook(continueReadingBook)}
                  className="px-5 py-2.5 glass-button-primary rounded-2xl text-xs font-bold transition-all shadow-md flex items-center gap-2 active:scale-95 cursor-pointer"
                >
                  <span>Enter Reading Room</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 🏛️ Library Showcase: Highlights a Featured / Random Library Collection */}
      {libraries.length > 0 && (
        <LibraryShowcase
          libraries={libraries}
          books={books}
          progressMap={progressMap}
          onNavigateToLibrary={onNavigateToLibrary}
          onOpenBook={onOpenBook}
          onQuickAdd={handleQuickAdd}
        />
      )}

      {/* Your Library Spaces Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold">
            Curated Spaces
          </h2>

          <button
            onClick={onCreateLibrary}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl glass-pill text-[#2D2A26] dark:text-[#F4EFE8] text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" /> Create Space
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {libraries.map((lib) => {
            const libBooks = books.filter((b) => b.libraryId === lib.id);

            return (
              <button
                key={lib.id}
                type="button"
                onClick={() => onNavigateToLibrary(lib.id)}
                className="w-full text-left p-5 sm:p-6 rounded-3xl apple-glass hover:scale-[1.02] transition-all cursor-pointer space-y-3 group relative overflow-hidden border border-white/60 dark:border-white/10 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/12 text-[#b45309] dark:text-amber-400 flex items-center justify-center border border-amber-500/20 shrink-0">
                    <Layers className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-bold text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums whitespace-nowrap shrink-0">
                    {libBooks.length} {libBooks.length === 1 ? 'book' : 'books'}
                  </span>
                </div>

                <div className="w-full">
                  <h3 className="font-display text-lg font-bold text-[#2D2A26] dark:text-[#F4EFE8] group-hover:text-[#b45309] dark:group-hover:text-amber-400 transition-colors">
                    {lib.name}
                  </h3>
                  <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] line-clamp-2 mt-1 font-medium">
                    {lib.description || 'Curated space for reading collections.'}
                  </p>
                </div>

                <div className="flex items-center justify-between w-full pt-2 text-xs font-semibold text-[#b45309] dark:text-amber-400">
                  <span>Explore Shelf</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recently Added Books Shelf */}
      <section>
        <h2 className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] mb-4 font-semibold">
          Recently Added
        </h2>
        <Bookshelf
          title="Recently Added"
          books={recentlyAddedBooks}
          progressMap={progressMap}
          bookmarkCounts={bookmarkCounts}
          onOpenBook={onOpenBook}
          onEditCover={onEditCover}
          onRename={onRename}
          onMoveLibrary={onMoveLibrary}
          onViewDetails={onViewDetails}
          onRemove={onRemove}
          onImportToShelf={onNavigateToSettings}
          recentlySlidBookId={recentlySlidBookId}
        />
      </section>

      {/* Quick Add Upload Confirmation Modal for Library Showcase */}
      <UploadConfirmationModal
        isOpen={showUploadModal}
        onClose={() => {
          setShowUploadModal(false);
          setQuickAddFiles([]);
          setQuickAddLibraryId(undefined);
        }}
        files={quickAddFiles}
        libraries={libraries}
        existingBooks={books}
        defaultLibraryId={quickAddLibraryId}
        onConfirmUpload={async (filesToUpload, options) => {
          if (!onImportFiles) return { count: 0 };
          return await onImportFiles(filesToUpload, {
            ...options,
            libraryId: options?.libraryId || quickAddLibraryId,
          });
        }}
        onOpenBook={onOpenBook}
        onNavigateToLibrary={onNavigateToLibrary}
      />
        </div>
      </div>
    </div>
  );
};
