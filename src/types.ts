export type BookFormat = 'pdf' | 'epub';

export type LightingMode = 'off' | 'soft' | 'warm';

export type TimeOfDay = 'auto' | 'morning' | 'afternoon' | 'evening' | 'night';

export interface LibraryTheme {
  id: 'british-library' | 'aurora' | 'medieval' | 'fireplace-study';
  name: string;
  description: string;
  bgClass: string;
  cardBg: string;
  shelfClass: string;
  textClass: string;
  accentColor: string;
  roomBgClass: string;
}

export interface Library {
  id: string;
  name: string;
  themeId: 'british-library' | 'aurora' | 'medieval' | 'fireplace-study';
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Book {
  id: string;
  sourceUri: string;
  originalFileName: string;
  displayTitle: string;
  author: string;
  format: BookFormat;
  coverUrl?: string; // base64 or object URL
  libraryId: string;
  addedAt: string;
  lastOpenedAt?: string;
  updatedAt?: string;
  isAvailable: boolean;
  fileSize?: string;
  pageCount?: number;
  description?: string;
}

export interface ReadingProgress {
  bookId: string;
  currentPage: number; // For PDF page index or EPUB location index
  totalPages: number;
  percentage: number;
  cfi?: string; // EPUB CFI string
  chapterName?: string;
  updatedAt: string;
  // Permanent Golden Star & Re-Read Archive fields
  isEverCompleted?: boolean;
  completionCount?: number;
  completedAt?: string;
  completionDates?: string[];
  isRereading?: boolean;
  reflectionNote?: string;
  reflectionRating?: number;
}

export interface Bookmark {
  id: string;
  bookId: string;
  location: number; // page number or chapter index
  cfi?: string;
  label: string;
  sticker?: string; // ribbon preset ID e.g. 'cute-vibes', 'take-it-easy', ...
  snippet?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface BookNote {
  id: string;
  bookId: string;
  pageNumber: number; // specific page the user is currently reading
  content: string; // text snippet typed by user
  chapterTitle?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AllowedDirectory {
  id: string;
  name: string;
  path: string;
  bookCount: number;
  active: boolean;
  addedAt: string;
}

export interface DailyGoal {
  type: 'minutes' | 'pages';
  target: number;
  enabled: boolean;
}

export const MAX_READING_INTERESTS = 7;

export interface UserProfile {
  profileId?: string;
  name: string;
  avatarIcon: string;
  title?: string;
  bio: string;
  favoriteGenres: string[];
  joinedDate: string;
  createdAt?: string;
  profileSetupCompleted?: boolean;
  tutorialCompleted?: boolean;
}

export interface ReadingSession {
  id: string;
  bookId: string;
  bookTitle: string;
  durationSeconds: number;
  pagesRead: number;
  startTime: string;
  endTime: string;
  date: string; // YYYY-MM-DD
}

export interface DailyReadingLog {
  date: string; // YYYY-MM-DD
  minutesRead: number;
  pagesRead: number;
  sessionsCount: number;
}

export type GlassStyle = 'frosted' | 'clear' | 'blur';

export type AmbientSoundscapeId = 'off' | 'rain' | 'cafe' | 'fireplace' | 'library';

export type HomeBannerPresetId = 'hearth-study' | 'rain-conservatory' | 'amber-athenaeum';

export interface HomeBannerSettings {
  mode: 'preset' | 'custom';
  presetId: HomeBannerPresetId;
  customUrl?: string;
}

export interface NotificationSettings {
  dailyReminderEnabled: boolean;
  dailyReminderTime: string; // 24h 'HH:MM', e.g. '20:00'
  eveningGoalNudgeEnabled: boolean;
  eveningGoalNudgeTime: string; // 24h 'HH:MM', e.g. '20:30'
  useBrowserNotifications: boolean;
  useInAppNotifications: boolean;
}

export interface UserSettings {
  allowedDirectories: AllowedDirectory[];
  defaultLighting: LightingMode;
  timeOfDay: TimeOfDay;
  fontSize: number; // for EPUBs
  fontFamily: string;
  pageTurnAnimation: boolean;
  dailyGoal: DailyGoal;
  profile: UserProfile;
  glassStyle?: GlassStyle;
  ambientSoundscape?: AmbientSoundscapeId;
  ambientVolume?: number;
  homeBanner?: HomeBannerSettings;
  notifications?: NotificationSettings;
  sampleDataCleared?: boolean;
  hasUploadedFirstRealBook?: boolean;
  updatedAt?: string;
}

export interface StreakFreezeSpinRecord {
  date: string; // YYYY-MM-DD
  rewardTokens: number;
  wonAt: string; // ISO timestamp
}

export interface StreakFreezeState {
  tokens: number;
  frozenDates: string[]; // sorted unique YYYY-MM-DD
  claimedSpinDates: string[]; // sorted unique YYYY-MM-DD (Saturday/Sunday)
  spinHistory: StreakFreezeSpinRecord[];
  updatedAt?: string;
}

