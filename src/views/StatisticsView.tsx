import React, { useState, useMemo, useEffect, useRef } from 'react';
import { animate } from 'animejs';
import { motion, AnimatePresence } from 'motion/react';
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  TrendingUp,
  Clock,
  BookOpen,
  CheckCircle2,
  Calendar,
  Flame,
  BarChart3,
  Layers,
  ChevronRight,
  Trash2,
  Sun,
  CloudSun,
  Sunset,
  Moon,
  Star,
} from 'lucide-react';
import { Book, Library, ReadingProgress, ReadingSession, DailyGoal, StreakFreezeState } from '../types';
import { StreakCalendarModal } from '../components/StreakCalendarModal';
import { StreakSpinWheelModal } from '../components/StreakSpinWheelModal';
import { WeekendGiftSparkleIcon } from '../components/StreakFreezeArtwork';
import { AppBackButton } from '../components/AppBackButton';
import {
  STREAK_MIN_SECONDS,
  DEFAULT_STREAK_FREEZE_STATE,
  toLocalDateKey,
  shiftDateKey,
  buildDailyActivityMap,
  computeActiveStreak,
  formatActiveDuration,
} from '../utils/streakTracker';

interface StatisticsViewProps {
  books: Book[];
  libraries: Library[];
  progressMap: Record<string, ReadingProgress>;
  sessions: ReadingSession[];
  dailyGoal?: DailyGoal;
  dailyActivitySeconds?: Record<string, number>;
  activeStreak?: number;
  streakFreezeState?: StreakFreezeState;
  isWeekendSpinDay?: boolean;
  canSpinWeekendToday?: boolean;
  isSpinModalOpen?: boolean;
  onOpenSpinModal?: () => void;
  onCloseSpinModal?: () => void;
  onWinFreezeTokens?: (tokens: number, slotLabel: string) => void;
  onUseStreakFreeze?: (dateKey: string) => void;
  onGrantFreezeTokens?: (tokens: number) => void;
  onOpenBook: (book: Book) => void;
  onDeleteSession?: (id: string) => void;
  onNavigateToArchive?: () => void;
  activeSubView?: 'overview' | 'pages' | 'hours';
  onChangeSubView?: (view: 'overview' | 'pages' | 'hours') => void;
}

export const StatisticsView: React.FC<StatisticsViewProps> = ({
  books,
  libraries,
  progressMap,
  sessions,
  dailyGoal = { type: 'minutes', target: 30, enabled: true },
  dailyActivitySeconds,
  activeStreak,
  streakFreezeState = DEFAULT_STREAK_FREEZE_STATE,
  isWeekendSpinDay = false,
  canSpinWeekendToday = false,
  isSpinModalOpen,
  onOpenSpinModal,
  onCloseSpinModal,
  onWinFreezeTokens,
  onUseStreakFreeze,
  onGrantFreezeTokens,
  onOpenBook,
  onDeleteSession,
  onNavigateToArchive,
  activeSubView,
  onChangeSubView,
}) => {
  const [timeframe, setTimeframe] = useState<'7d' | '30d' | 'all'>('7d');
  const [sessionWindow, setSessionWindow] = useState<'24h' | '3d' | '7d'>('7d');
  const [localSubView, setLocalSubView] = useState<'overview' | 'pages' | 'hours'>('overview');
  const [chartMetric, setChartMetric] = useState<'time' | 'pages'>('time');
  const [showStreakCalendar, setShowStreakCalendar] = useState(false);
  const [localSpinOpen, setLocalSpinOpen] = useState(false);
  const [activeShelfIndex, setActiveShelfIndex] = useState<number | null>(null);

  const subView = activeSubView ?? localSubView;
  const setSubView = (view: 'overview' | 'pages' | 'hours') => {
    if (onChangeSubView) onChangeSubView(view);
    else setLocalSubView(view);
  };
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  // Reactively sync Recharts colors when Light/Dark mode toggles
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const htmlEl = document.documentElement;
    const sync = () => setIsDarkTheme(htmlEl.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(htmlEl, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  // Headspace Dusk chart tokens
  const chartPalette = useMemo(
    () =>
      isDarkTheme
        ? {
            primary: '#FB923C',
            secondary: '#C084FC',
            tertiary: '#2DD4BF',
            quaternary: '#F472B6',
            ink: '#F6F2FA',
            muted: '#B5A9C4',
            axis: '#473B5E',
            tooltipBg: '#221C30',
            tooltipBorder: 'rgba(237, 230, 248, 0.16)',
            shelves: ['#FB923C', '#C084FC', '#2DD4BF', '#F472B6', '#FDBA74', '#818CF8'],
          }
        : {
            primary: '#C2410C',
            secondary: '#6D28D9',
            tertiary: '#0F766E',
            quaternary: '#BE185D',
            ink: '#231A26',
            muted: '#5E5163',
            axis: '#D5C5BB',
            tooltipBg: '#FFFFFF',
            tooltipBorder: 'rgba(35, 26, 38, 0.12)',
            shelves: ['#C2410C', '#6D28D9', '#0F766E', '#BE185D', '#EA580C', '#4F46E5'],
          },
    [isDarkTheme]
  );

  const effectiveSpinOpen = isSpinModalOpen ?? localSpinOpen;
  const handleOpenSpin = () => {
    if (onOpenSpinModal) onOpenSpinModal();
    else setLocalSpinOpen(true);
  };
  const handleCloseSpin = () => {
    if (onCloseSpinModal) onCloseSpinModal();
    else setLocalSpinOpen(false);
  };

  // Global Timeframe Cutoff (applies to ALL KPI cards, charts, habits & book breakdowns!)
  const timeframeCutoffMs = useMemo(() => {
    if (timeframe === 'all') return 0;
    const days = timeframe === '7d' ? 7 : 30;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1));
    return start.getTime();
  }, [timeframe]);

  const timeframeLabel =
    timeframe === '7d' ? 'Last 7 days' : timeframe === '30d' ? 'Last 30 days' : 'All time';

  const filteredSessions = useMemo(() => {
    if (timeframe === 'all') return sessions;
    return sessions.filter((s) => {
      const ts = new Date(s.startTime || s.date).getTime();
      return !Number.isNaN(ts) && ts >= timeframeCutoffMs;
    });
  }, [sessions, timeframe, timeframeCutoffMs]);

  // Compute Core Aggregations strictly scoped to selected timeframe
  const totalSeconds = useMemo(() => {
    return filteredSessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0);
  }, [filteredSessions]);

  const totalMinutes = Math.round(totalSeconds / 60);
  const totalHoursNum = totalSeconds / 3600;
  const totalHours = totalHoursNum.toFixed(1);

  const totalPagesRead = useMemo(() => {
    return filteredSessions.reduce((acc, s) => acc + (s.pagesRead || 0), 0);
  }, [filteredSessions]);

  const everCompletedBooks = useMemo(() => {
    return books.filter((b) => {
      const p = progressMap[b.id];
      return Boolean(p && (p.percentage >= 100 || p.isEverCompleted || (p.completionCount || 0) > 0));
    });
  }, [books, progressMap]);

  const finishedBooksCount = useMemo(() => {
    if (timeframe === 'all') return everCompletedBooks.length;
    return everCompletedBooks.filter((b) => {
      const p = progressMap[b.id];
      const ts = new Date(p?.completedAt || p?.updatedAt || '').getTime();
      return !Number.isNaN(ts) && ts >= timeframeCutoffMs;
    }).length;
  }, [everCompletedBooks, progressMap, timeframe, timeframeCutoffMs]);

  const inProgressBooksCount = useMemo(() => {
    return books.filter((b) => {
      const p = progressMap[b.id]?.percentage || 0;
      return p > 0 && p < 100;
    }).length;
  }, [books, progressMap]);

  // Per-book reading stats for interactive Pages Read & Total Reading sub-views
  const bookBreakdowns = useMemo(() => {
    const byBook = new Map<string, { pages: number; seconds: number; sessionCount: number; lastReadAt: string }>();
    filteredSessions.forEach((s) => {
      const existing = byBook.get(s.bookId) || { pages: 0, seconds: 0, sessionCount: 0, lastReadAt: '' };
      existing.pages += s.pagesRead || 0;
      existing.seconds += s.durationSeconds || 0;
      existing.sessionCount += 1;
      if (!existing.lastReadAt || (s.startTime && s.startTime > existing.lastReadAt)) {
        existing.lastReadAt = s.startTime || s.date || '';
      }
      byBook.set(s.bookId, existing);
    });

    return books
      .map((book) => {
        const stats = byBook.get(book.id);
        const prog = progressMap[book.id];
        return {
          book,
          progress: prog,
          pagesInRange: stats?.pages || 0,
          secondsInRange: stats?.seconds || 0,
          hoursInRange: (stats?.seconds || 0) / 3600,
          minutesInRange: Math.round((stats?.seconds || 0) / 60),
          sessionCount: stats?.sessionCount || 0,
          lastReadAt: stats?.lastReadAt || prog?.updatedAt || '',
        };
      })
      .filter((entry) => entry.pagesInRange > 0 || entry.secondsInRange > 0 || (timeframe === 'all' && (entry.progress?.percentage || 0) > 0));
  }, [books, filteredSessions, progressMap, timeframe]);

  const pagesBreakdownBooks = useMemo(() => {
    return [...bookBreakdowns]
      .sort((a, b) => (b.pagesInRange || b.progress?.currentPage || 0) - (a.pagesInRange || a.progress?.currentPage || 0));
  }, [bookBreakdowns]);

  const hoursBreakdownBooks = useMemo(() => {
    return [...bookBreakdowns].sort((a, b) => b.secondsInRange - a.secondsInRange);
  }, [bookBreakdowns]);

  // Recorded Reading Sessions window filter (24h / 3d / 7d)
  const recordedSessions = useMemo(() => {
    const windowHours = sessionWindow === '24h' ? 24 : sessionWindow === '3d' ? 72 : 168;
    const cutoff = Date.now() - windowHours * 60 * 60 * 1000;
    return [...sessions]
      .filter((s) => {
        const ts = new Date(s.startTime || s.date).getTime();
        return !Number.isNaN(ts) && ts >= cutoff;
      })
      .sort((a, b) => new Date(b.startTime || b.date).getTime() - new Date(a.startTime || a.date).getTime());
  }, [sessions, sessionWindow]);

  // Resolved daily active seconds (>= 2 min/day unlocks a streak day)
  const resolvedActivitySeconds = useMemo(() => {
    if (dailyActivitySeconds) return dailyActivitySeconds;
    return buildDailyActivityMap(sessions);
  }, [dailyActivitySeconds, sessions]);

  const todayKey = toLocalDateKey(new Date());

  // Compute unified Streak (>= 2 min app activity or frozen streak day)
  const currentStreak = useMemo(() => {
    if (typeof activeStreak === 'number') return activeStreak;
    return computeActiveStreak(
      resolvedActivitySeconds,
      todayKey,
      STREAK_MIN_SECONDS,
      streakFreezeState.frozenDates
    );
  }, [activeStreak, resolvedActivitySeconds, todayKey, streakFreezeState.frozenDates]);

  const frozenDateSet = useMemo(
    () => new Set(streakFreezeState.frozenDates),
    [streakFreezeState.frozenDates]
  );

  const todaySeconds = resolvedActivitySeconds[todayKey] || 0;
  const todayQualified = todaySeconds >= STREAK_MIN_SECONDS;

  // Compact Sun-Sat week preview shown inside Active Streak card
  const currentWeekMiniStrip = useMemo(() => {
    const now = new Date();
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
    const startKey = toLocalDateKey(startOfWeek);
    return Array.from({ length: 7 }, (_, i) => {
      const dateKey = shiftDateKey(startKey, i);
      const secs = resolvedActivitySeconds[dateKey] || 0;
      const qualified = secs >= STREAK_MIN_SECONDS;
      const frozen = !qualified && frozenDateSet.has(dateKey);
      const isToday = dateKey === todayKey;
      const isPast = dateKey < todayKey;
      return { dateKey, qualified, frozen, streakAble: qualified || frozen, isToday, isPast };
    });
  }, [resolvedActivitySeconds, frozenDateSet, todayKey]);

  // Daily Trend Chart Data based on timeframe
  const dailyTrendData = useMemo(() => {
    const daysCount = timeframe === '7d' ? 7 : timeframe === '30d' ? 30 : 60;
    const result = [];
    const now = new Date();

    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      const dateStr = d.toISOString().split('T')[0];
      const dayLabel = d.toLocaleDateString('en-US', {
        month: daysCount > 14 ? 'numeric' : 'short',
        day: 'numeric',
      });

      const daySessions = sessions.filter(
        (s) => (s.date || new Date(s.startTime).toISOString().split('T')[0]) === dateStr
      );

      const dayMinutes = Math.round(
        daySessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0) / 60
      );
      const dayPages = daySessions.reduce((acc, s) => acc + (s.pagesRead || 0), 0);

      result.push({
        date: dateStr,
        label: dayLabel,
        minutes: dayMinutes,
        pages: dayPages,
        goal:
          (dailyGoal?.type || 'minutes') === 'minutes'
            ? dailyGoal?.target || 30
            : Math.round((dailyGoal?.target || 20) * 1.5),
        sessions: daySessions.length,
      });
    }
    return result;
  }, [sessions, timeframe, dailyGoal]);

  // Monthly Activity Data (Books Finished & Reading Hours per month)
  const monthlyData = useMemo(() => {
    const monthsMap: Record<string, { month: string; minutes: number; pages: number; booksRead: number }> = {};
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    // Last 6 months
    const current = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(current.getFullYear(), current.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthsMap[key] = {
        month: monthNames[d.getMonth()],
        minutes: 0,
        pages: 0,
        booksRead: 0,
      };
    }

    sessions.forEach((s) => {
      const key = (s.date || s.startTime).slice(0, 7);
      if (monthsMap[key]) {
        monthsMap[key].minutes += Math.round((s.durationSeconds || 0) / 60);
        monthsMap[key].pages += s.pagesRead || 0;
      }
    });

    // Count finished books in those months
    books.forEach((b) => {
      const p = progressMap[b.id];
      if (p && p.percentage >= 100 && p.updatedAt) {
        const key = p.updatedAt.slice(0, 7);
        if (monthsMap[key]) {
          monthsMap[key].booksRead += 1;
        }
      }
    });

    return Object.values(monthsMap).map((m) => ({
      ...m,
      hours: parseFloat((m.minutes / 60).toFixed(1)),
    }));
  }, [sessions, books, progressMap]);

  // Genre / Library Shelf Distribution (Headspace Dusk multi-accent)
  const shelfDistributionData = useMemo(() => {
    const colors = chartPalette.shelves;
    return libraries
      .map((lib, idx) => {
        const count = books.filter((b) => b.libraryId === lib.id).length;
        return {
          name: lib.name,
          value: count,
          color: colors[idx % colors.length],
        };
      })
      .filter((d) => d.value > 0);
  }, [libraries, books, chartPalette.shelves]);

  const totalShelfBooks = useMemo(
    () => shelfDistributionData.reduce((acc, d) => acc + d.value, 0),
    [shelfDistributionData]
  );

  const activeShelf =
    activeShelfIndex !== null && shelfDistributionData[activeShelfIndex]
      ? shelfDistributionData[activeShelfIndex]
      : null;

  // Time of Day Reading Habits (harmonized with Headspace Dusk)
  const timeOfDayHabits = useMemo(() => {
    let morning = 0; // 5 - 12
    let afternoon = 0; // 12 - 18
    let evening = 0; // 18 - 22
    let night = 0; // 22 - 5

    filteredSessions.forEach((s) => {
      const hour = new Date(s.startTime).getHours();
      const mins = Math.round((s.durationSeconds || 0) / 60);
      if (hour >= 5 && hour < 12) morning += mins;
      else if (hour >= 12 && hour < 18) afternoon += mins;
      else if (hour >= 18 && hour < 22) evening += mins;
      else night += mins;
    });

    return [
      { name: 'Morning', minutes: morning, color: chartPalette.primary, Icon: Sun },
      { name: 'Afternoon', minutes: afternoon, color: chartPalette.tertiary, Icon: CloudSun },
      { name: 'Evening', minutes: evening, color: chartPalette.secondary, Icon: Sunset },
      { name: 'Night', minutes: night, color: chartPalette.quaternary, Icon: Moon },
    ];
  }, [filteredSessions, chartPalette]);

  // Luxurious Corbel-inspired eased KPI Count-Ups powered by anime.js v4
  const [animStreak, setAnimStreak] = useState(0);
  const [animPages, setAnimPages] = useState(0);
  const [animHours, setAnimHours] = useState('0.0');
  const [animFinished, setAnimFinished] = useState(0);
  const kpiValsRef = useRef({ streak: 0, pages: 0, hours: 0, finished: 0 });

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setAnimStreak(currentStreak);
      setAnimPages(totalPagesRead);
      setAnimHours(totalHours);
      setAnimFinished(finishedBooksCount);
      kpiValsRef.current = {
        streak: currentStreak,
        pages: totalPagesRead,
        hours: totalHoursNum,
        finished: finishedBooksCount,
      };
      return;
    }

    const anim = animate(kpiValsRef.current, {
      streak: currentStreak,
      pages: totalPagesRead,
      hours: totalHoursNum,
      finished: finishedBooksCount,
      duration: 1450,
      ease: 'outQuint',
      onUpdate: () => {
        setAnimStreak(Math.round(kpiValsRef.current.streak));
        setAnimPages(Math.round(kpiValsRef.current.pages));
        setAnimHours(kpiValsRef.current.hours.toFixed(1));
        setAnimFinished(Math.round(kpiValsRef.current.finished));
      },
    });

    return () => {
      anim.pause();
    };
  }, [currentStreak, totalPagesRead, totalHoursNum, totalHours, finishedBooksCount, timeframe]);

  // Average Session length (scoped to selected timeframe)
  const avgSessionMinutes = useMemo(() => {
    if (filteredSessions.length === 0) return 0;
    return Math.round(totalMinutes / filteredSessions.length);
  }, [filteredSessions, totalMinutes]);

  // Custom Headspace Dusk Chart Tooltip
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div
          className="p-3 rounded-xl shadow-xl border text-xs space-y-1 backdrop-blur-md"
          style={{
            backgroundColor: chartPalette.tooltipBg,
            borderColor: chartPalette.tooltipBorder,
            color: chartPalette.ink,
          }}
        >
          <p className="font-bold font-display" style={{ color: chartPalette.primary }}>
            {label}
          </p>
          {payload.map((entry: any, index: number) => (
            <p key={`item-${index}`} className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: entry.color }} />
              <span className="capitalize opacity-85">{entry.name}:</span>
              <span className="font-bold tabular-nums">{entry.value}</span>
            </p>
          ))}
        </div>
      );
    }
    return null;
  };

  return (
    <AnimatePresence mode="wait">
      {subView === 'pages' ? (
        <motion.div
          key="stats-pages-detail"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-6 font-sans-ui"
        >
          <div className="space-y-3 px-1">
            <AppBackButton label="Statistics" onClick={() => setSubView('overview')} />
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-widest font-bold text-[#0F766E] dark:text-[#2DD4BF]">
                  Pages Breakdown · {timeframeLabel}
                </p>
                <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#231A26] dark:text-[#F6F2FA]">
                  Pages Read by Book
                </h1>
              </div>
              <span className="px-3.5 py-1.5 rounded-2xl surface-inset text-xs font-bold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums">
                {totalPagesRead} pages total
              </span>
            </div>
          </div>

          {pagesBreakdownBooks.length === 0 ? (
            <div className="apple-glass rounded-3xl p-10 text-center space-y-2">
              <BookOpen className="w-8 h-8 mx-auto text-[#0F766E] dark:text-[#2DD4BF]" />
              <p className="font-display font-bold text-base text-[#231A26] dark:text-[#F6F2FA]">
                No pages recorded in {timeframeLabel.toLowerCase()}
              </p>
              <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4]">
                Switch to All Time or open a book in the Reading Room to log your pages.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pagesBreakdownBooks.map((entry, idx) => {
                const { book, progress, pagesInRange } = entry;
                const displayPages = pagesInRange > 0 ? pagesInRange : progress?.currentPage || 0;
                const bookTotalPages = progress?.totalPages || book.pageCount || 0;
                const pct = progress?.percentage || 0;
                const isEverDone = Boolean(progress?.isEverCompleted || pct >= 100);
                return (
                  <motion.button
                    key={book.id}
                    type="button"
                    onClick={() => onOpenBook(book)}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, delay: Math.min(idx * 0.06, 0.4), ease: [0.22, 1, 0.36, 1] }}
                    className="w-full text-left apple-glass rounded-3xl p-4 sm:p-5 border border-[#231A26]/8 dark:border-white/10 hover:border-[#0F766E]/45 dark:hover:border-[#2DD4BF]/45 transition-all flex gap-4 group cursor-pointer active:scale-[0.99]"
                  >
                    <div className="relative w-16 h-24 sm:w-20 sm:h-28 rounded-xl bg-[#2D2A26] dark:bg-[#141418] overflow-hidden shrink-0 shadow-md flex items-center justify-center">
                      {book.coverUrl ? (
                        <img src={book.coverUrl} alt={book.displayTitle} className="w-full h-full object-cover" />
                      ) : (
                        <BookOpen className="w-6 h-6 text-amber-300" />
                      )}
                      {isEverDone && (
                        <span className="absolute top-1 right-1 w-5 h-5 rounded-md bg-gradient-to-br from-amber-300 to-amber-500 flex items-center justify-center shadow-sm">
                          <Star className="w-3 h-3 fill-[#2c1a04] text-[#2c1a04]" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <h3 className="font-display font-bold text-sm sm:text-base text-[#231A26] dark:text-[#F6F2FA] truncate group-hover:text-[#0F766E] dark:group-hover:text-[#2DD4BF] transition-colors">
                          {book.displayTitle}
                        </h3>
                        <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] line-clamp-2 leading-relaxed">
                          {book.description || `By ${book.author || 'Unknown Author'}`}
                        </p>
                      </div>
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                          <span className="text-[#0F766E] dark:text-[#2DD4BF]">
                            {displayPages} pages read
                          </span>
                          <span className="text-[#5E5163] dark:text-[#B5A9C4]">
                            {bookTotalPages > 0 ? `of ${bookTotalPages}p · ${pct}%` : `${pct}%`}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#231A26]/8 dark:bg-white/10 overflow-hidden">
                          <motion.div
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{ duration: 0.9, delay: 0.1 + Math.min(idx * 0.06, 0.3), ease: [0.22, 1, 0.36, 1] }}
                            style={{ width: `${Math.max(4, Math.min(100, pct))}%`, transformOrigin: 'left' }}
                            className="h-full rounded-full bg-gradient-to-r from-[#0F766E] to-[#2DD4BF]"
                          />
                        </div>
                      </div>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          )}
        </motion.div>
      ) : subView === 'hours' ? (
        <motion.div
          key="stats-hours-detail"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-6 font-sans-ui"
        >
          <div className="space-y-3 px-1">
            <AppBackButton label="Statistics" onClick={() => setSubView('overview')} />
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-widest font-bold text-[#C2410C] dark:text-[#FB923C]">
                  Reading Time Breakdown · {timeframeLabel}
                </p>
                <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#231A26] dark:text-[#F6F2FA]">
                  Hours Spent per Book
                </h1>
              </div>
              <span className="px-3.5 py-1.5 rounded-2xl surface-inset text-xs font-bold text-[#C2410C] dark:text-[#FB923C] tabular-nums">
                {totalHours} hrs ({totalMinutes} mins)
              </span>
            </div>
          </div>

          {hoursBreakdownBooks.length === 0 ? (
            <div className="apple-glass rounded-3xl p-10 text-center space-y-2">
              <Clock className="w-8 h-8 mx-auto text-[#C2410C] dark:text-[#FB923C]" />
              <p className="font-display font-bold text-base text-[#231A26] dark:text-[#F6F2FA]">
                No reading hours logged in {timeframeLabel.toLowerCase()}
              </p>
              <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4]">
                Open any book in the Reading Room to start tracking your hours.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {hoursBreakdownBooks.map((entry, idx) => {
                const { book, secondsInRange, sessionCount } = entry;
                const hrs = (secondsInRange / 3600).toFixed(1);
                const mins = Math.round(secondsInRange / 60);
                const sharePct = totalSeconds > 0 ? Math.round((secondsInRange / totalSeconds) * 100) : 0;
                return (
                  <motion.button
                    key={book.id}
                    type="button"
                    onClick={() => onOpenBook(book)}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, delay: Math.min(idx * 0.06, 0.4), ease: [0.22, 1, 0.36, 1] }}
                    className="w-full text-left apple-glass rounded-3xl p-4 sm:p-5 border border-[#231A26]/8 dark:border-white/10 hover:border-[#C2410C]/45 dark:hover:border-[#FB923C]/45 transition-all flex gap-4 group cursor-pointer active:scale-[0.99]"
                  >
                    <div className="w-16 h-24 sm:w-20 sm:h-28 rounded-xl bg-[#2D2A26] dark:bg-[#141418] overflow-hidden shrink-0 shadow-md flex items-center justify-center">
                      {book.coverUrl ? (
                        <img src={book.coverUrl} alt={book.displayTitle} className="w-full h-full object-cover" />
                      ) : (
                        <BookOpen className="w-6 h-6 text-amber-300" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-sm sm:text-base text-[#231A26] dark:text-[#F6F2FA] truncate group-hover:text-[#C2410C] dark:group-hover:text-[#FB923C] transition-colors">
                          {book.displayTitle}
                        </h3>
                        <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] truncate mt-0.5">
                          {book.author || 'Unknown Author'}
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 tabular-nums">
                          <span className="font-display font-bold text-xl text-[#C2410C] dark:text-[#FB923C]">
                            {hrs} <span className="text-xs font-semibold text-[#5E5163] dark:text-[#B5A9C4]">hrs</span>
                          </span>
                          <span className="text-[11px] font-semibold text-[#5E5163] dark:text-[#B5A9C4]">
                            {mins}m · {sessionCount} {sessionCount === 1 ? 'session' : 'sessions'}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#231A26]/8 dark:bg-white/10 overflow-hidden">
                          <motion.div
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{ duration: 0.9, delay: 0.1 + Math.min(idx * 0.06, 0.3), ease: [0.22, 1, 0.36, 1] }}
                            style={{ width: `${Math.max(4, sharePct)}%`, transformOrigin: 'left' }}
                            className="h-full rounded-full bg-gradient-to-r from-[#C2410C] to-[#FB923C]"
                          />
                        </div>
                      </div>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          )}
        </motion.div>
      ) : (
        <motion.div
          key="stats-overview"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-8 font-sans-ui"
        >
      {/* Top Header & Overview */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 p-5 sm:p-6 rounded-3xl apple-glass shadow-sm">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#b45309] dark:text-amber-400 mb-1">
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>Reading Analytics & Insights</span>
          </div>
          <h1 className="font-display font-bold text-2xl md:text-3xl text-[#2c241d] dark:text-[#f4efe8]">
            REVERIE Statistics
          </h1>
          <p className="text-xs md:text-sm text-[#6b5d4d] dark:text-[#b3a99b] mt-1 font-medium">
            Reading habits, velocity, volume distribution, and logged session telemetry.
          </p>
        </div>

        {/* Header Right Actions: Gift SVG Spin Trigger (strictly active Sat & Sun) + Timeframe Selector */}
        <div className="flex items-center gap-2.5 flex-wrap self-start lg:self-auto max-w-full">
          <button
            type="button"
            onClick={handleOpenSpin}
            aria-label={
              isWeekendSpinDay
                ? 'Open Weekend Streak Faded Wheel'
                : 'Check Streak Faded Wheel (Weekends Only)'
            }
            className={`relative min-h-11 px-3 py-1.5 rounded-2xl flex items-center gap-2 border transition-all active:scale-95 cursor-pointer shadow-xs shrink-0 ${
              isWeekendSpinDay && canSpinWeekendToday
                ? 'bg-gradient-to-r from-amber-500/20 via-rose-500/15 to-amber-500/20 border-amber-500/45 hover:border-amber-500/70 text-[#7c2d12] dark:text-amber-200'
                : 'glass-pill border-black/8 dark:border-white/10 text-[#6b5d4d] dark:text-[#c4bbb0] hover:border-amber-500/35'
            }`}
          >
            <WeekendGiftSparkleIcon
              className={`w-6 h-6 shrink-0 ${
                isWeekendSpinDay && canSpinWeekendToday ? 'animate-bounce' : 'opacity-85'
              }`}
            />
            <div className="text-left leading-tight">
              <span className="block text-[11px] font-extrabold tracking-tight whitespace-nowrap">
                {isWeekendSpinDay && canSpinWeekendToday ? 'Weekend Spin' : 'Reward Wheel'}
              </span>
              <span className="block text-[10px] font-semibold opacity-80 tabular-nums whitespace-nowrap">
                {!isWeekendSpinDay
                  ? 'Sat & Sun Only'
                  : canSpinWeekendToday
                  ? '1 Free Spin'
                  : `${streakFreezeState.tokens} Freeze`}
              </span>
            </div>
            {isWeekendSpinDay && canSpinWeekendToday && (
              <span
                aria-hidden="true"
                className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#121216] animate-pulse"
              />
            )}
          </button>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-black/5 dark:bg-white/10 rounded-2xl max-w-full">
            {[
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'all', label: 'All Time' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTimeframe(t.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                  timeframe === t.id
                    ? 'bg-white dark:bg-[#1d1d22] text-[#b45309] dark:text-amber-400 shadow-sm'
                    : 'text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4 Stat Cards Key Metrics Row: Active Streak -> Pages Read -> Total Reading -> Completed */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* 1. Active Streak (Interactive Card opening Streak Calendar) */}
        <button
          type="button"
          onClick={() => setShowStreakCalendar(true)}
          aria-label={`Active Streak ${currentStreak} days. Open streak calendar`}
          className="text-left apple-glass p-4 sm:p-5 rounded-3xl space-y-2 relative overflow-hidden group cursor-pointer transition-all hover:scale-[1.015] hover:border-orange-500/40 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold">
              Active Streak
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-500/12 text-[#b45309] dark:text-orange-300 border border-orange-500/20 group-hover:bg-orange-500/20 transition-colors">
                <Calendar className="w-3 h-3" />
                <span className="hidden sm:inline">Calendar</span>
              </span>
              <div className="w-8 h-8 rounded-2xl bg-orange-500/15 text-[#9a3412] dark:text-orange-400 flex items-center justify-center border border-orange-500/20">
                <Flame className="w-4 h-4 fill-current" />
              </div>
            </div>
          </div>

          <div>
            <div className="font-display font-bold text-xl sm:text-2xl md:text-3xl text-[#2c241d] dark:text-[#f4efe8] tabular-nums">
              {animStreak}{' '}
              <span className="text-xs sm:text-sm font-normal text-[#6b5d4d] dark:text-[#b3a99b]">
                {currentStreak === 1 ? 'day' : 'days'}
              </span>
            </div>

            <div className="mt-1 flex flex-col xs:flex-row xs:items-center xs:justify-between gap-1.5">
              <p className="text-[11px] text-[#c2410c] dark:text-orange-400 font-bold truncate">
                {todayQualified
                  ? 'Today active · ≥2m'
                  : `${formatActiveDuration(todaySeconds)} / 2m today`}
              </p>

              {/* Compact Sun-Sat week connected strip */}
              <div
                aria-hidden="true"
                className="flex items-center shrink-0"
                title="This week streak preview"
              >
                {currentWeekMiniStrip.map((day, idx) => {
                  const prevActive = idx > 0 && currentWeekMiniStrip[idx - 1].streakAble;
                  const nextActive = idx < 6 && currentWeekMiniStrip[idx + 1].streakAble;
                  const connectL = day.streakAble && prevActive;
                  const connectR = day.streakAble && nextActive;
                  const roundClass = day.streakAble
                    ? connectL && connectR
                      ? 'rounded-none'
                      : !connectL && connectR
                      ? 'rounded-l-full'
                      : connectL && !connectR
                      ? 'rounded-r-full'
                      : 'rounded-full'
                    : 'rounded-full';

                  return (
                    <span
                      key={day.dateKey}
                      className={`h-2 transition-colors ${roundClass} ${
                        day.frozen
                          ? 'w-2.5 bg-gradient-to-b from-[#38bdf8] to-[#0284c7]'
                          : day.qualified
                          ? 'w-2.5 bg-gradient-to-b from-[#f97316] to-[#ea580c]'
                          : day.isToday
                          ? 'w-2 mx-[1px] border border-dashed border-amber-500 dark:border-amber-400'
                          : day.isPast
                          ? 'w-1.5 mx-[1.5px] bg-rose-500/45 dark:bg-rose-400/40'
                          : 'w-1.5 mx-[1.5px] bg-black/10 dark:bg-white/15'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </button>

        {/* 2. Pages Read (Interactive -> Opens Pages Breakdown sub-view) */}
        <button
          type="button"
          onClick={() => setSubView('pages')}
          aria-label={`Pages Read ${totalPagesRead}. View breakdown by book`}
          className="text-left apple-glass p-4 sm:p-5 rounded-3xl space-y-2 relative overflow-hidden group cursor-pointer transition-all hover:scale-[1.015] hover:border-[#0F766E]/45 dark:hover:border-[#2DD4BF]/45 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#2DD4BF]"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] uppercase tracking-widest text-[#5E5163] dark:text-[#B5A9C4] font-bold">
              Pages Read
            </span>
            <div className="w-8 h-8 rounded-2xl bg-[#0F766E]/12 dark:bg-[#2DD4BF]/14 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center border border-[#0F766E]/20 dark:border-[#2DD4BF]/25 shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="font-display font-bold text-xl sm:text-2xl md:text-3xl text-[#231A26] dark:text-[#F6F2FA] tabular-nums">
              {animPages} <span className="text-xs sm:text-sm font-normal text-[#5E5163] dark:text-[#B5A9C4]">pages</span>
            </div>
            <p className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] mt-0.5 font-bold truncate flex items-center gap-0.5">
              <span>{timeframeLabel}</span>
              <ChevronRight className="w-3 h-3 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </p>
          </div>
        </button>

        {/* 3. Total Reading (Interactive -> Opens Hours Breakdown sub-view) */}
        <button
          type="button"
          onClick={() => setSubView('hours')}
          aria-label={`Total Reading ${totalHours} hours. View time per book`}
          className="text-left apple-glass p-4 sm:p-5 rounded-3xl space-y-2 relative overflow-hidden group cursor-pointer transition-all hover:scale-[1.015] hover:border-[#C2410C]/45 dark:hover:border-[#FB923C]/45 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C] dark:focus-visible:ring-[#FB923C]"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] uppercase tracking-widest text-[#5E5163] dark:text-[#B5A9C4] font-bold">
              Total Reading
            </span>
            <div className="w-8 h-8 rounded-2xl bg-[#C2410C]/12 dark:bg-[#FB923C]/14 text-[#C2410C] dark:text-[#FB923C] flex items-center justify-center border border-[#C2410C]/20 dark:border-[#FB923C]/25 shrink-0">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="font-display font-bold text-xl sm:text-2xl md:text-3xl text-[#231A26] dark:text-[#F6F2FA] tabular-nums">
              {animHours} <span className="text-xs sm:text-sm font-normal text-[#5E5163] dark:text-[#B5A9C4]">hrs</span>
            </div>
            <p className="text-[11px] text-[#C2410C] dark:text-[#FB923C] mt-0.5 font-bold truncate tabular-nums flex items-center gap-0.5">
              <span>{totalMinutes} mins · {timeframeLabel}</span>
              <ChevronRight className="w-3 h-3 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </p>
          </div>
        </button>

        {/* 4. Completed Books (Interactive -> Navigates to Profile Reading Archive & Reflections) */}
        <button
          type="button"
          onClick={() => onNavigateToArchive?.()}
          aria-label={`Completed ${finishedBooksCount} books. Open Profile Reading Archive`}
          className="text-left apple-glass p-4 sm:p-5 rounded-3xl space-y-2 relative overflow-hidden group cursor-pointer transition-all hover:scale-[1.015] hover:border-amber-500/45 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] uppercase tracking-widest text-[#5E5163] dark:text-[#B5A9C4] font-bold">
              Completed
            </span>
            <div className="w-8 h-8 rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center border border-amber-500/25 shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="font-display font-bold text-xl sm:text-2xl md:text-3xl text-[#231A26] dark:text-[#F6F2FA] tabular-nums">
              {animFinished} <span className="text-xs sm:text-sm font-normal text-[#5E5163] dark:text-[#B5A9C4]">finished</span>
            </div>
            <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5 font-bold truncate tabular-nums flex items-center gap-0.5">
              <span>{everCompletedBooks.length} archive · {inProgressBooksCount} reading</span>
              <ChevronRight className="w-3 h-3 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </p>
          </div>
        </button>
      </div>

      <StreakCalendarModal
        isOpen={showStreakCalendar}
        onClose={() => setShowStreakCalendar(false)}
        currentStreak={currentStreak}
        dailyActivitySeconds={resolvedActivitySeconds}
        frozenDates={streakFreezeState.frozenDates}
        freezeTokens={streakFreezeState.tokens}
        isWeekendSpinAvailable={canSpinWeekendToday}
        onOpenWeekendSpin={handleOpenSpin}
        onUseStreakFreeze={onUseStreakFreeze}
        onGrantFreezeTokens={onGrantFreezeTokens}
      />

      <StreakSpinWheelModal
        isOpen={effectiveSpinOpen}
        onClose={handleCloseSpin}
        canSpinToday={canSpinWeekendToday}
        isWeekend={isWeekendSpinDay}
        freezeTokens={streakFreezeState.tokens}
        spinHistory={streakFreezeState.spinHistory}
        onWinTokens={(tokens, label) => {
          onWinFreezeTokens?.(tokens, label);
        }}
      />

      {/* Main Activity Chart: Daily / Weekly Reading Activity */}
      <div className="apple-glass-frosted p-5 sm:p-6 rounded-3xl shadow-sm space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-bold text-lg text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#b45309] dark:text-amber-400 shrink-0" />
              <span>Reading Activity &amp; Velocity</span>
            </h2>
            <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
              Daily reading {chartMetric === 'time' ? 'minutes' : 'pages'} with your daily goal target benchmark.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => setChartMetric('time')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                chartMetric === 'time'
                  ? 'glass-button-primary shadow-xs'
                  : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0]'
              }`}
            >
              Minutes Read
            </button>
            <button
              onClick={() => setChartMetric('pages')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                chartMetric === 'pages'
                  ? 'glass-button-primary shadow-xs'
                  : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0]'
              }`}
            >
              Pages Flipped
            </button>
          </div>
        </div>

        {/* Recharts Area / Velocity Chart harmonized with Headspace Dusk */}
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={dailyTrendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="revColorMinutes" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={chartPalette.primary} stopOpacity={0.38} />
                  <stop offset="65%" stopColor={chartPalette.primary} stopOpacity={0.09} />
                  <stop offset="100%" stopColor={chartPalette.primary} stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="revColorPages" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={chartPalette.secondary} stopOpacity={0.38} />
                  <stop offset="65%" stopColor={chartPalette.secondary} stopOpacity={0.09} />
                  <stop offset="100%" stopColor={chartPalette.secondary} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.axis} opacity={0.35} />
              <XAxis
                dataKey="label"
                stroke={chartPalette.muted}
                fontSize={11}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={20}
                axisLine={{ stroke: chartPalette.axis, opacity: 0.6 }}
              />
              <YAxis
                width={32}
                stroke={chartPalette.muted}
                fontSize={11}
                tickLine={false}
                axisLine={{ stroke: chartPalette.axis, opacity: 0.6 }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Area
                type="monotone"
                dataKey={chartMetric === 'time' ? 'minutes' : 'pages'}
                name={chartMetric === 'time' ? 'Minutes' : 'Pages'}
                stroke={chartMetric === 'time' ? chartPalette.primary : chartPalette.secondary}
                strokeWidth={3}
                fillOpacity={1}
                fill={chartMetric === 'time' ? 'url(#revColorMinutes)' : 'url(#revColorPages)'}
                animationDuration={680}
              />
              {dailyGoal.enabled && (
                <Line
                  type="monotone"
                  dataKey="goal"
                  name="Daily Target"
                  stroke={chartPalette.tertiary}
                  strokeDasharray="5 5"
                  strokeWidth={2}
                  dot={false}
                  animationDuration={720}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 2-Column Section: Monthly Overview + Shelf & Habit Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Books Read & Hours Per Month (Bar Chart) */}
        <div className="apple-glass p-6 rounded-3xl space-y-4">
          <div>
            <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
              Monthly Reading Hours & Volumes
            </h2>
            <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
              Reading hours dedicated per calendar month.
            </p>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revMonthlyBarGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={chartPalette.secondary} stopOpacity={0.95} />
                    <stop offset="100%" stopColor={chartPalette.primary} stopOpacity={0.85} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.axis} opacity={0.35} />
                <XAxis dataKey="month" stroke={chartPalette.muted} fontSize={11} tickLine={false} axisLine={{ stroke: chartPalette.axis, opacity: 0.6 }} />
                <YAxis width={32} stroke={chartPalette.muted} fontSize={11} tickLine={false} axisLine={{ stroke: chartPalette.axis, opacity: 0.6 }} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: chartPalette.secondary, opacity: 0.08 }} />
                <Bar
                  dataKey="hours"
                  name="Reading Hours"
                  fill="url(#revMonthlyBarGrad)"
                  radius={[8, 8, 2, 2]}
                  animationDuration={720}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Shelf Distribution & Time of Day */}
        <div className="apple-glass p-6 rounded-3xl space-y-5 flex flex-col justify-between">
          <div>
            <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
              Library Space Composition
            </h2>
            <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
              Book distribution across your curated shelves.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-center">
            <div className="h-48 w-full relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={shelfDistributionData}
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={74}
                    paddingAngle={4}
                    dataKey="value"
                    stroke="none"
                    animationDuration={700}
                    onMouseEnter={(_, idx) => setActiveShelfIndex(idx)}
                    onMouseLeave={() => setActiveShelfIndex(null)}
                    onClick={(_, idx) =>
                      setActiveShelfIndex((prev) => (prev === idx ? null : idx))
                    }
                  >
                    {shelfDistributionData.map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={entry.color}
                        opacity={activeShelfIndex === null || activeShelfIndex === index ? 1 : 0.4}
                        style={{
                          cursor: 'pointer',
                          transition: 'opacity 180ms ease, transform 180ms ease',
                        }}
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              {/* Live Interactive Center Readout */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                <span className="font-display font-bold text-xl text-[#231A26] dark:text-[#F6F2FA] tabular-nums leading-none">
                  {activeShelf ? activeShelf.value : totalShelfBooks}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#5E5163] dark:text-[#B5A9C4] truncate max-w-[92px] mt-1">
                  {activeShelf
                    ? `${Math.round((activeShelf.value / Math.max(1, totalShelfBooks)) * 100)}%`
                    : 'Total'}
                </span>
                {activeShelf && (
                  <span className="text-[10px] font-medium text-[#5E5163] dark:text-[#B5A9C4] truncate max-w-[88px]">
                    {activeShelf.name}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              {shelfDistributionData.map((shelf, idx) => {
                const isActive = activeShelfIndex === idx;
                const pct = Math.round((shelf.value / Math.max(1, totalShelfBooks)) * 100);
                return (
                  <button
                    key={shelf.name}
                    type="button"
                    onMouseEnter={() => setActiveShelfIndex(idx)}
                    onMouseLeave={() => setActiveShelfIndex(null)}
                    onClick={() => setActiveShelfIndex((prev) => (prev === idx ? null : idx))}
                    className={`w-full flex items-center justify-between text-xs font-semibold px-2.5 py-1.5 rounded-xl transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#F4ECE6] dark:bg-[#332948] ring-1 ring-[#6D28D9]/25 dark:ring-[#C084FC]/35'
                        : 'hover:bg-[#F4ECE6]/70 dark:hover:bg-[#2A223B]/70'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: shelf.color }}
                      />
                      <span className="text-[#231A26] dark:text-[#F6F2FA] truncate max-w-[130px]">
                        {shelf.name}
                      </span>
                    </div>
                    <span className="text-[#5E5163] dark:text-[#B5A9C4] tabular-nums shrink-0 whitespace-nowrap">
                      {shelf.value} · {pct}%
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time of day summary bar */}
          <div className="pt-2 border-t border-white/60 dark:border-white/10">
            <span className="text-[11px] uppercase tracking-widest text-[#6b5d4d] dark:text-[#b3a99b] font-bold block mb-2 tabular-nums">
              Time of Day Habits (Avg session: {avgSessionMinutes}m)
            </span>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {timeOfDayHabits.map((item) => {
                const HabitIcon = item.Icon;
                return (
                  <div key={item.name} className="p-2.5 rounded-2xl surface-inset text-center space-y-0.5">
                    <div className="flex items-center justify-center gap-1 text-[11px] font-bold text-[#231A26] dark:text-[#F6F2FA] truncate">
                      <HabitIcon className="w-3 h-3 shrink-0" style={{ color: item.color }} />
                      <span>{item.name}</span>
                    </div>
                    <span className="text-[11px] text-[#5E5163] dark:text-[#B5A9C4] font-semibold tabular-nums block">
                      {item.minutes}m
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Reading Sessions Table with Time Filter */}
      <div className="apple-glass rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#231A26] dark:text-[#F6F2FA] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#C2410C] dark:text-[#FB923C] shrink-0" />
              <span>Recorded Reading Sessions</span>
            </h2>
            <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] mt-0.5 font-medium">
              Filter live-tracked sessions from the Reading Room timer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 rounded-2xl bg-[#231A26]/6 dark:bg-white/10 border border-[#231A26]/8 dark:border-white/8">
              {[
                { id: '24h', label: 'Last 24h' },
                { id: '3d', label: 'Last 3d' },
                { id: '7d', label: 'Last 7d' },
              ].map((win) => (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => setSessionWindow(win.id as '24h' | '3d' | '7d')}
                  className={`px-2.5 sm:px-3 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                    sessionWindow === win.id
                      ? 'bg-white dark:bg-[#221C30] text-[#C2410C] dark:text-[#FB923C] shadow-xs'
                      : 'text-[#5E5163] dark:text-[#B5A9C4] hover:text-[#231A26] dark:hover:text-[#F6F2FA]'
                  }`}
                >
                  {win.label}
                </button>
              ))}
            </div>
            <span className="text-xs px-3 py-1 rounded-full surface-inset text-[#5E5163] dark:text-[#C5BAD1] font-bold tabular-nums whitespace-nowrap shrink-0">
              {recordedSessions.length} {recordedSessions.length === 1 ? 'session' : 'sessions'}
            </span>
          </div>
        </div>

        {recordedSessions.length === 0 ? (
          <div className="py-10 text-center text-[#5E5163] dark:text-[#B5A9C4] space-y-1">
            <p className="font-bold text-sm text-[#231A26] dark:text-[#F6F2FA]">
              No sessions in the {sessionWindow === '24h' ? 'last 24 hours' : sessionWindow === '3d' ? 'last 3 days' : 'last 7 days'}
            </p>
            <p className="text-xs">Try another time window or open any book in the Reading Room.</p>
          </div>
        ) : (
          <>
            {/* Mobile Card List View */}
            <div className="block sm:hidden space-y-2.5">
              {recordedSessions.slice(0, 12).map((s) => {
                const targetBook = books.find((b) => b.id === s.bookId);
                const durationMins = Math.max(1, Math.round(s.durationSeconds / 60));
                return (
                  <div
                    key={s.id}
                    className="p-3.5 rounded-2xl surface-inset flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-[#2c241d] dark:text-[#f4efe8] truncate">
                        <BookOpen className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                        <span className="truncate">{s.bookTitle || 'Unknown Book'}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
                        <span className="font-bold text-[#b45309] dark:text-amber-400">
                          {durationMins} {durationMins === 1 ? 'min' : 'mins'}
                        </span>
                        <span>•</span>
                        <span>{s.pagesRead > 0 ? `${s.pagesRead} pgs` : 'Session'}</span>
                        <span>•</span>
                        <span>
                          {new Date(s.startTime).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {targetBook && (
                        <button
                          onClick={() => onOpenBook(targetBook)}
                          className="min-h-10 sm:min-h-8 px-3 py-1.5 rounded-xl glass-button-primary text-white text-xs sm:text-[11px] font-bold transition-all shadow-xs"
                        >
                          Resume
                        </button>
                      )}
                      {onDeleteSession && (
                        <button
                          onClick={() => onDeleteSession(s.id)}
                          aria-label="Delete session log"
                          className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 flex items-center justify-center rounded-xl text-[#6b5d4d] dark:text-[#b3a99b] hover:text-red-600 active:bg-red-100 transition-colors"
                          title="Delete log"
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/60 dark:border-white/10 text-[#6b5d4d] dark:text-[#b3a99b] uppercase tracking-wider text-[11px]">
                    <th className="pb-3 font-bold">Book Title</th>
                    <th className="pb-3 font-bold">Duration</th>
                    <th className="pb-3 font-bold">Pages</th>
                    <th className="pb-3 font-bold">Date & Time</th>
                    <th className="pb-3 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/40 dark:divide-white/5">
                  {recordedSessions.slice(0, 12).map((s) => {
                    const targetBook = books.find((b) => b.id === s.bookId);
                    const durationMins = Math.max(1, Math.round(s.durationSeconds / 60));
                    return (
                      <tr key={s.id} className="hover:bg-white/30 dark:hover:bg-white/5 transition-colors">
                        <td className="py-3 font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-2">
                          <BookOpen className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                          <span className="truncate max-w-[200px]">{s.bookTitle || 'Unknown Book'}</span>
                        </td>
                        <td className="py-3 font-bold text-[#b45309] dark:text-amber-400 tabular-nums">
                          {durationMins} {durationMins === 1 ? 'min' : 'mins'}
                        </td>
                        <td className="py-3 text-[#6b5d4d] dark:text-[#c4bbb0] font-medium tabular-nums">
                          {s.pagesRead > 0 ? `${s.pagesRead} pages` : 'Reading session'}
                        </td>
                        <td className="py-3 text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums">
                          {new Date(s.startTime).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {targetBook && (
                              <button
                                onClick={() => onOpenBook(targetBook)}
                                className="px-2.5 py-1 rounded-xl glass-button-primary text-white text-[11px] font-bold transition-all shadow-xs"
                              >
                                Resume
                              </button>
                            )}
                            {onDeleteSession && (
                              <button
                                onClick={() => onDeleteSession(s.id)}
                                className="p-1.5 rounded-xl text-[#6b5d4d] dark:text-[#b3a99b] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                                title="Delete log"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
