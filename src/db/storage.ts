import { openDB, IDBPDatabase } from 'idb';
import { Book, Library, Bookmark, BookNote, ReadingProgress, UserSettings, ReadingSession } from '../types';
import {
  safeStorageGet,
  safeStorageSet,
  safeStorageRemove,
  isQuotaExceededError,
  getReadableErrorMessage,
} from '../utils/safeBrowser';
import { autoSaveEngine, NonRecoverableStorageError } from '../services/autoSaveEngine';
import { recordDiagnosticError } from '../services/diagnosticsService';
import {
  isValidProfileUuid,
  resolveOrCreateLocalProfileId,
  setStoredLocalProfileId,
} from '../services/localProfile';

export const DB_NAME = 'reverie_library_db';
export const DB_VERSION = 4;

export type StorageMutationScope =
  | 'books'
  | 'files'
  | 'libraries'
  | 'bookmarks'
  | 'notes'
  | 'progress'
  | 'sessions'
  | 'settings'
  | 'reset'
  | 'restore';

export interface StorageMutationMeta {
  operation?: string;
  important?: boolean;
}

type StorageMutationListener = (scope: StorageMutationScope, meta?: StorageMutationMeta) => void;
const mutationListeners = new Set<StorageMutationListener>();

export function onStorageMutation(listener: StorageMutationListener): () => void {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
}

function emitStorageMutation(scope: StorageMutationScope, meta?: StorageMutationMeta): void {
  mutationListeners.forEach((listener) => {
    try {
      listener(scope, meta);
    } catch {
      // Listener errors must never interrupt primary IndexedDB persistence
    }
  });
}

let dbPromise: Promise<IDBPDatabase> | null = null;
let activeDbInstance: IDBPDatabase | null = null;

export function resetDBConnection(): void {
  const closingInstance = activeDbInstance;
  activeDbInstance = null;
  dbPromise = null;
  if (closingInstance) {
    try {
      closingInstance.close();
    } catch {
      // Ignore close errors during reconnect
    }
  }
}

autoSaveEngine.setConnectionResetHandler(resetDBConnection);

export function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await openDB(DB_NAME, DB_VERSION, {
        upgrade(db, _oldVersion, _newVersion, tx) {
          const ensureStore = (
            name: string,
            options?: IDBObjectStoreParameters,
            indexes: Array<{ name: string; keyPath: string | string[]; options?: IDBIndexParameters }> = []
          ) => {
            const store = db.objectStoreNames.contains(name)
              ? tx.objectStore(name)
              : db.createObjectStore(name, options);

            for (const idx of indexes) {
              if (!store.indexNames.contains(idx.name)) {
                store.createIndex(idx.name, idx.keyPath, idx.options);
              }
            }
          };

          ensureStore('books', { keyPath: 'id' }, [
            { name: 'by_libraryId', keyPath: 'libraryId', options: { unique: false } },
            { name: 'by_addedAt', keyPath: 'addedAt', options: { unique: false } },
          ]);
          ensureStore('files'); // out-of-line key: bookId, value: ArrayBuffer | Blob
          ensureStore('libraries', { keyPath: 'id' });
          ensureStore('bookmarks', { keyPath: 'id' }, [
            { name: 'by_bookId', keyPath: 'bookId', options: { unique: false } },
            { name: 'by_createdAt', keyPath: 'createdAt', options: { unique: false } },
          ]);
          ensureStore('progress', { keyPath: 'bookId' }, [
            { name: 'by_updatedAt', keyPath: 'updatedAt', options: { unique: false } },
          ]);
          ensureStore('settings'); // out-of-line key: 'user_settings'
          ensureStore('sessions', { keyPath: 'id' }, [
            { name: 'by_bookId', keyPath: 'bookId', options: { unique: false } },
            { name: 'by_date', keyPath: 'date', options: { unique: false } },
          ]);
          ensureStore('notes', { keyPath: 'id' }, [
            { name: 'by_bookId', keyPath: 'bookId', options: { unique: false } },
            { name: 'by_createdAt', keyPath: 'createdAt', options: { unique: false } },
          ]);
        },
        blocked() {
          console.warn('REVERIE database upgrade blocked by another open tab.');
        },
        blocking() {
          console.warn('REVERIE database connection is closing for an upgrade.');
          resetDBConnection();
        },
        terminated() {
          console.warn('REVERIE database connection was unexpectedly terminated; will reconnect.');
          resetDBConnection();
        },
      });
      activeDbInstance = db;
      return db;
    })().catch((err) => {
      activeDbInstance = null;
      dbPromise = null;
      recordDiagnosticError({
        code: 'REV-IDB-001',
        module: 'IndexedDB',
        operation: 'Open IndexedDB library database',
        error: err,
      });
      throw err;
    });
  }
  return dbPromise;
}

/**
 * Executes an IndexedDB readwrite transaction and awaits `tx.done` BEFORE resolving,
 * ensuring the commit has actually completed on storage before reporting saved state.
 */
async function commitWrite<T>(
  stores: string | string[],
  executor: (tx: ReturnType<IDBPDatabase['transaction']>) => Promise<T>
): Promise<T> {
  const db = await getDB();
  const tx = db.transaction(stores, 'readwrite');
  // Prevent unhandledrejection if executor throws before `await tx.done` is reached
  tx.done.catch(() => {});
  try {
    const result = await executor(tx);
    await tx.done;
    return result;
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // Transaction may already be finished/aborted
    }
    throw err;
  }
}

export const DEFAULT_SEED_TIMESTAMP = '2026-01-01T00:00:00.000Z';

// Default Seed Data
export const DEFAULT_LIBRARIES: Library[] = [
  {
    id: 'lib-main',
    name: 'Main Library',
    themeId: 'british-library',
    description: 'General reading collection and default shelf for imported books',
    createdAt: DEFAULT_SEED_TIMESTAMP,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
  {
    id: 'lib-fiction',
    name: 'Fiction & Literature',
    themeId: 'british-library',
    description: 'Classic novels, modern stories, and literary journeys',
    createdAt: DEFAULT_SEED_TIMESTAMP,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
  {
    id: 'lib-existential',
    name: 'Existential Philosophy',
    themeId: 'medieval',
    description: 'Reflections on human consciousness, absurdism, and identity',
    createdAt: DEFAULT_SEED_TIMESTAMP,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
  {
    id: 'lib-growth',
    name: 'Self Growth & Systems',
    themeId: 'aurora',
    description: 'Habits, psychology, productivity, and life mastery',
    createdAt: DEFAULT_SEED_TIMESTAMP,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
];

function getCoverEmblemSvg(iconName: string): string {
  switch (iconName) {
    case 'document':
    case 'pdf':
    case '📄':
      return `<g transform="translate(132 242)" fill="none" stroke="rgba(255,255,255,0.9)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v28a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2V14z" transform="scale(1.1)"/>
        <polyline points="14 2 14 14 26 14" transform="scale(1.1)"/>
        <line x1="9" y1="20" x2="21" y2="20" transform="scale(1.1)"/>
        <line x1="9" y1="25" x2="17" y2="25" transform="scale(1.1)"/>
      </g>`;
    case 'moon':
    case 'dark':
    case '🌙':
      return `<g transform="translate(132 242)" fill="none" stroke="rgba(255,255,255,0.9)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M26 19.5A11 11 0 1 1 16.5 6a8.5 8.5 0 0 0 9.5 13.5z"/>
      </g>`;
    case 'sparkles':
    case 'gold':
    case '✨':
      return `<g transform="translate(132 242)" fill="none" stroke="rgba(255,255,255,0.92)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 4l2.8 8.2L29 15l-8.2 2.8L18 26l-2.8-8.2L7 15l8.2-2.8z"/>
        <path d="M28 24l1.2 3.3L32.5 28.5l-3.3 1.2L28 33l-1.2-3.3L23.5 28.5l3.3-1.2z"/>
      </g>`;
    case 'compass':
    case 'navy':
    case '🌊':
      return `<g transform="translate(132 242)" fill="none" stroke="rgba(255,255,255,0.9)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="18" cy="18" r="14"/>
        <polygon points="24 12 20 20 12 24 16 16 24 12"/>
      </g>`;
    case 'flame':
    case '⚡':
      return `<g transform="translate(132 242)" fill="none" stroke="rgba(255,255,255,0.92)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="19 3 7 20 18 20 17 33 29 16 18 16 19 3"/>
      </g>`;
    case 'eye':
    case '👁️':
      return `<g transform="translate(132 242)" fill="none" stroke="rgba(255,255,255,0.92)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 18s5.5-10 15-10 15 10 15 10-5.5 10-15 10S3 18 3 18z"/>
        <circle cx="18" cy="18" r="4.5"/>
      </g>`;
    case 'feather':
    case '🪲':
      return `<g transform="translate(132 242)" fill="none" stroke="rgba(255,255,255,0.92)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M29 18.4a8.5 8.5 0 0 0-12-12L7 16.3V29h12.7l9.3-10.6z"/>
        <line x1="24" y1="12" x2="4" y2="32"/>
        <line x1="25" y1="22" x2="14" y2="22"/>
      </g>`;
    case 'book':
    case 'epub':
    case 'classic':
    case '📖':
    default:
      return `<g transform="translate(132 242)" fill="none" stroke="rgba(255,255,255,0.92)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 6h9a5 5 0 0 1 5 5v20a3.5 3.5 0 0 0-3.5-3.5H4z"/>
        <path d="M32 6h-9a5 5 0 0 0-5 5v20a3.5 3.5 0 0 1 3.5-3.5H32z"/>
      </g>`;
  }
}

function escapeSvgXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Helper to generate SVG cover Data URLs
export function generateCoverSvg(title: string, author: string, bgGradient: [string, string], iconName: string): string {
  const emblemSvg = getCoverEmblemSvg(iconName);
  const safeRawTitle = (title || 'Untitled').trim();
  const safeTitle = escapeSvgXml(
    safeRawTitle.length > 20 ? safeRawTitle.substring(0, 18) + '...' : safeRawTitle
  );
  const safeAuthor = escapeSvgXml((author || 'Unknown Author').trim().toUpperCase());

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420" viewBox="0 0 300 420">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bgGradient[0]}"/>
        <stop offset="100%" stop-color="${bgGradient[1]}"/>
      </linearGradient>
      <linearGradient id="spine" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="rgba(0,0,0,0.4)"/>
        <stop offset="30%" stop-color="rgba(255,255,255,0.2)"/>
        <stop offset="100%" stop-color="rgba(0,0,0,0.1)"/>
      </linearGradient>
    </defs>
    <rect width="300" height="420" fill="url(#bg)" rx="6"/>
    <rect width="300" height="420" fill="none" stroke="rgba(255,255,255,0.25)" stroke-width="8" rx="6"/>
    <rect x="20" y="20" width="260" height="380" fill="none" stroke="rgba(255,255,255,0.3)" stroke-width="1" rx="4"/>
    
    <!-- Title & Author -->
    <text x="150" y="110" font-family="'Playfair Display', Georgia, serif" font-size="24" font-weight="700" fill="#ffffff" text-anchor="middle">
      ${safeTitle}
    </text>
    <line x1="80" y1="140" x2="220" y2="140" stroke="rgba(255,255,255,0.5)" stroke-width="1.5"/>
    <text x="150" y="170" font-family="'Plus Jakarta Sans', sans-serif" font-size="14" fill="rgba(255,255,255,0.85)" text-anchor="middle" letter-spacing="2">
      ${safeAuthor}
    </text>

    <!-- Center Emblem -->
    <circle cx="150" cy="260" r="45" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.3)" stroke-width="2"/>
    ${emblemSvg}

    <!-- Book Spine Highlight -->
    <rect x="0" y="0" width="12" height="420" fill="url(#spine)"/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// Sample initial books
export const DEFAULT_BOOKS: Book[] = [
  {
    id: 'book-metamorphosis',
    sourceUri: '/Books/Metamorphosis.epub',
    originalFileName: 'Metamorphosis_Franz_Kafka.epub',
    displayTitle: 'The Metamorphosis',
    author: 'Franz Kafka',
    format: 'epub',
    coverUrl: generateCoverSvg('The Metamorphosis', 'Franz Kafka', ['#2d1b36', '#140c19'], 'feather'),
    libraryId: 'lib-existential',
    addedAt: new Date(Date.now() - 86400000 * 5).toISOString(),
    lastOpenedAt: new Date(Date.now() - 3600000 * 2).toISOString(),
    updatedAt: DEFAULT_SEED_TIMESTAMP,
    isAvailable: true,
    fileSize: '1.2 MB',
    pageCount: 68,
    description: 'One morning, when Gregor Samsa woke from troubled dreams, he found himself transformed in his bed into a horrible vermin.',
  },
  {
    id: 'book-atomic-habits',
    sourceUri: '/Books/Atomic_Habits_Notes.pdf',
    originalFileName: 'Atomic_Habits_Notes.pdf',
    displayTitle: 'Atomic Habits',
    author: 'James Clear',
    format: 'pdf',
    coverUrl: generateCoverSvg('Atomic Habits', 'James Clear', ['#1e3a8a', '#0f172a'], 'flame'),
    libraryId: 'lib-growth',
    addedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    lastOpenedAt: new Date(Date.now() - 86400000 * 1).toISOString(),
    updatedAt: DEFAULT_SEED_TIMESTAMP,
    isAvailable: true,
    fileSize: '3.4 MB',
    pageCount: 42,
    description: 'An Easy & Proven Way to Build Good Habits & Break Bad Ones. Tiny changes, remarkable results.',
  },
  {
    id: 'book-1984',
    sourceUri: '/Books/1984.pdf',
    originalFileName: 'George_Orwell_1984.pdf',
    displayTitle: '1984',
    author: 'George Orwell',
    format: 'pdf',
    coverUrl: generateCoverSvg('1984', 'George Orwell', ['#7f1d1d', '#450a0a'], 'eye'),
    libraryId: 'lib-fiction',
    addedAt: new Date(Date.now() - 86400000 * 7).toISOString(),
    lastOpenedAt: new Date(Date.now() - 86400000 * 4).toISOString(),
    updatedAt: DEFAULT_SEED_TIMESTAMP,
    isAvailable: true,
    fileSize: '2.8 MB',
    pageCount: 180,
    description: 'Big Brother is watching you. A dystopian novel depicting a totalitarian surveillance state.',
  },
  {
    id: 'book-white-nights',
    sourceUri: '/Books/White_Nights_Dostoevsky.epub',
    originalFileName: 'White_Nights_Dostoevsky.epub',
    displayTitle: 'White Nights',
    author: 'Fyodor Dostoevsky',
    format: 'epub',
    coverUrl: generateCoverSvg('White Nights', 'Fyodor Dostoevsky', ['#1e1b4b', '#0f172a'], 'moon'),
    libraryId: 'lib-fiction',
    addedAt: new Date(Date.now() - 86400000 * 1).toISOString(),
    lastOpenedAt: new Date(Date.now() - 3600000 * 1).toISOString(),
    updatedAt: DEFAULT_SEED_TIMESTAMP,
    isAvailable: true,
    fileSize: '1.4 MB',
    pageCount: 64,
    description: 'A Sentimental Story from the Diary of a Dreamer. Four nights and a morning in St. Petersburg.',
  },
];

export const DEFAULT_SETTINGS: UserSettings = {
  allowedDirectories: [
    {
      id: 'dir-books',
      name: 'Books',
      path: '/Internal Storage/Books',
      bookCount: 4,
      active: true,
      addedAt: new Date().toISOString(),
    },
    {
      id: 'dir-documents',
      name: 'Documents',
      path: '/Internal Storage/Documents',
      bookCount: 0,
      active: false,
      addedAt: new Date().toISOString(),
    },
  ],
  defaultLighting: 'soft',
  timeOfDay: 'auto',
  fontSize: 18,
  fontFamily: 'Newsreader',
  pageTurnAnimation: true,
  dailyGoal: {
    type: 'minutes',
    target: 30,
    enabled: true,
  },
  profile: {
    name: 'Reader',
    avatarIcon: 'owl',
    bio: 'Exploring timeless literature, philosophy, and classical manuscripts.',
    favoriteGenres: ['Fiction & Literature', 'Philosophy', 'Dystopian', 'Self Growth'],
    joinedDate: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    createdAt: new Date().toISOString(),
  },
  glassStyle: 'clear',
  ambientSoundscape: 'off',
  ambientVolume: 0.45,
  homeBanner: {
    mode: 'preset',
    presetId: 'hearth-study',
  },
  notifications: {
    dailyReminderEnabled: false,
    dailyReminderTime: '20:00',
    eveningGoalNudgeEnabled: true,
    eveningGoalNudgeTime: '20:30',
    useBrowserNotifications: true,
    useInAppNotifications: true,
  },
};

export const DEFAULT_NOTIFICATION_SETTINGS = {
  dailyReminderEnabled: false,
  dailyReminderTime: '20:00',
  eveningGoalNudgeEnabled: true,
  eveningGoalNudgeTime: '20:30',
  useBrowserNotifications: true,
  useInAppNotifications: true,
} as const;

export const DEFAULT_SESSIONS: ReadingSession[] = [
  {
    id: 'sess-1',
    bookId: 'book-metamorphosis',
    bookTitle: 'The Metamorphosis',
    durationSeconds: 1680, // 28 mins
    pagesRead: 14,
    startTime: new Date(Date.now() - 86400000 * 3).toISOString(),
    endTime: new Date(Date.now() - 86400000 * 3 + 1680000).toISOString(),
    date: new Date(Date.now() - 86400000 * 3).toISOString().split('T')[0],
  },
  {
    id: 'sess-2',
    bookId: 'book-atomic-habits',
    bookTitle: 'Atomic Habits',
    durationSeconds: 2100, // 35 mins
    pagesRead: 18,
    startTime: new Date(Date.now() - 86400000 * 2).toISOString(),
    endTime: new Date(Date.now() - 86400000 * 2 + 2100000).toISOString(),
    date: new Date(Date.now() - 86400000 * 2).toISOString().split('T')[0],
  },
  {
    id: 'sess-3',
    bookId: 'book-1984',
    bookTitle: '1984',
    durationSeconds: 2700, // 45 mins
    pagesRead: 25,
    startTime: new Date(Date.now() - 86400000 * 1).toISOString(),
    endTime: new Date(Date.now() - 86400000 * 1 + 2700000).toISOString(),
    date: new Date(Date.now() - 86400000 * 1).toISOString().split('T')[0],
  },
  {
    id: 'sess-4',
    bookId: 'book-white-nights',
    bookTitle: 'White Nights',
    durationSeconds: 1500, // 25 mins
    pagesRead: 12,
    startTime: new Date().toISOString(),
    endTime: new Date(Date.now() + 1500000).toISOString(),
    date: new Date().toISOString().split('T')[0],
  },
];

export const DEFAULT_BOOKMARKS: Bookmark[] = [
  {
    id: 'bm-1',
    bookId: 'book-metamorphosis',
    location: 12,
    label: 'Gregor discovers his transformation',
    sticker: 'good-things',
    snippet: 'He lay on his armour-like back, and if he lifted his head a little he could see his brown belly...',
    createdAt: DEFAULT_SEED_TIMESTAMP,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
  {
    id: 'bm-2',
    bookId: 'book-metamorphosis',
    location: 25,
    label: 'Sister brings food',
    sticker: 'take-it-easy',
    snippet: 'To see how far his tastes had changed, she brought him a whole selection of food...',
    createdAt: DEFAULT_SEED_TIMESTAMP,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
  {
    id: 'bm-3',
    bookId: 'book-atomic-habits',
    location: 5,
    label: 'The 1% Rule of Habit Stacking',
    sticker: 'keep-going',
    snippet: 'Habits are the compound interest of self-improvement. Getting 1% better every day counts.',
    createdAt: DEFAULT_SEED_TIMESTAMP,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
];

export const DEFAULT_NOTES: BookNote[] = [
  {
    id: 'note-1',
    bookId: 'book-metamorphosis',
    pageNumber: 1,
    content: 'Classic absurdist opening. Gregor Samsa wakes up transformed into a monstrous insect, yet his first anxiety is missing his morning train.',
    chapterTitle: 'Chapter I',
    createdAt: DEFAULT_SEED_TIMESTAMP,
  },
  {
    id: 'note-2',
    bookId: 'book-atomic-habits',
    pageNumber: 5,
    content: '“You do not rise to the level of your goals. You fall to the level of your systems.” An essential principle for lifelong learning.',
    chapterTitle: 'The Fundamentals',
    createdAt: DEFAULT_SEED_TIMESTAMP,
  },
  {
    id: 'note-3',
    bookId: 'book-1984',
    pageNumber: 1,
    content: '“It was a bright cold day in April, and the clocks were striking thirteen.” Immediate tension establishing the authoritarian alternate reality.',
    chapterTitle: 'Part One',
    createdAt: DEFAULT_SEED_TIMESTAMP,
  },
];

export const DEFAULT_PROGRESS: Record<string, ReadingProgress> = {
  'book-metamorphosis': {
    bookId: 'book-metamorphosis',
    currentPage: 25,
    totalPages: 68,
    percentage: 37,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
  'book-atomic-habits': {
    bookId: 'book-atomic-habits',
    currentPage: 15,
    totalPages: 42,
    percentage: 35,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
  'book-1984': {
    bookId: 'book-1984',
    currentPage: 45,
    totalPages: 180,
    percentage: 25,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
  'book-alchemist': {
    bookId: 'book-alchemist',
    currentPage: 80,
    totalPages: 112,
    percentage: 71,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
  },
};

// Storage Functions
export async function initializeDatabase(): Promise<void> {
  const db = await getDB();

  // Check if database is truly uninitialized (avoid ever overwriting existing user_settings or books)
  const [countLibs, countBooks, preExistingSettings] = await Promise.all([
    db.count('libraries'),
    db.count('books'),
    db.get('settings', 'user_settings') as Promise<UserSettings | undefined>,
  ]);

  if (countLibs === 0 && countBooks === 0 && !preExistingSettings) {
    const { profileId } = resolveOrCreateLocalProfileId();
    const initialSettings: UserSettings = {
      ...DEFAULT_SETTINGS,
      updatedAt: DEFAULT_SEED_TIMESTAMP,
      profile: {
        ...DEFAULT_SETTINGS.profile,
        profileId,
      },
    };
    const tx = db.transaction(['libraries', 'books', 'settings', 'bookmarks', 'progress', 'sessions', 'notes'], 'readwrite');
    for (const lib of DEFAULT_LIBRARIES) {
      await tx.objectStore('libraries').put(lib);
    }
    for (const bk of DEFAULT_BOOKS) {
      await tx.objectStore('books').put(bk);
    }
    for (const bm of DEFAULT_BOOKMARKS) {
      await tx.objectStore('bookmarks').put(bm);
    }
    for (const n of DEFAULT_NOTES) {
      await tx.objectStore('notes').put(n);
    }
    for (const key of Object.keys(DEFAULT_PROGRESS)) {
      await tx.objectStore('progress').put(DEFAULT_PROGRESS[key]);
    }
    for (const sess of DEFAULT_SESSIONS) {
      await tx.objectStore('sessions').put(sess);
    }
    await tx.objectStore('settings').put(initialSettings, 'user_settings');
    await tx.done;
  } else {
    if (countLibs === 0) {
      const tx = db.transaction(['libraries'], 'readwrite');
      for (const lib of DEFAULT_LIBRARIES) {
        await tx.objectStore('libraries').put(lib);
      }
      await tx.done;
    }
    const existingSettingsForSeed = (await db.get('settings', 'user_settings')) as UserSettings | undefined;
    const sampleCleared =
      Boolean(existingSettingsForSeed?.sampleDataCleared) ||
      safeStorageGet('local', SAMPLE_DATA_CLEARED_KEY) === 'true';

    // Check if sessions store needs initial seed (only when sample data has not been cleared)
    if (!sampleCleared) {
      const sessCount = await db.count('sessions');
      if (sessCount === 0) {
        const tx = db.transaction(['sessions'], 'readwrite');
        for (const sess of DEFAULT_SESSIONS) {
          await tx.objectStore('sessions').put(sess);
        }
        await tx.done;
      }
      // Check if notes store needs initial seed
      const notesCount = await db.count('notes');
      if (notesCount === 0) {
        const tx = db.transaction(['notes'], 'readwrite');
        for (const n of DEFAULT_NOTES) {
          await tx.objectStore('notes').put(n);
        }
        await tx.done;
      }
    }

    // Preserve existing user profile & data while ensuring a local UUID profileId exists
    const existingSettings = (await db.get('settings', 'user_settings')) as UserSettings | undefined;
    if (!existingSettings || typeof existingSettings !== 'object') {
      const { profileId } = resolveOrCreateLocalProfileId();
      await commitWrite('settings', async (tx) => {
        await tx.objectStore('settings').put(
          {
            ...DEFAULT_SETTINGS,
            updatedAt: DEFAULT_SEED_TIMESTAMP,
            profile: {
              ...DEFAULT_SETTINGS.profile,
              profileId,
            },
          },
          'user_settings'
        );
      });
    } else if (!isValidProfileUuid(existingSettings.profile?.profileId)) {
      const { profileId } = resolveOrCreateLocalProfileId();
      const upgradedSettings: UserSettings = {
        ...DEFAULT_SETTINGS,
        ...existingSettings,
        profile: {
          ...DEFAULT_SETTINGS.profile,
          ...(existingSettings.profile || {}),
          profileId,
        },
      };
      await commitWrite('settings', async (tx) => {
        await tx.objectStore('settings').put(upgradedSettings, 'user_settings');
      });
    } else {
      setStoredLocalProfileId(existingSettings.profile.profileId);
    }
  }
}

export interface LocalDatabasePresence {
  hasExistingUserData: boolean;
  isFreshDefaultsOnly: boolean;
  booksCount: number;
  customBooksCount: number;
  customLibrariesCount: number;
  customNotesCount: number;
  customBookmarksCount: number;
  customSessionsCount: number;
  storedBinariesCount: number;
  hasCustomProfile: boolean;
}

export const SAMPLE_DATA_CLEARED_KEY = 'reverie_sample_data_cleared';
export const DEFAULT_BOOK_IDS = new Set(DEFAULT_BOOKS.map((b) => b.id));
const DEFAULT_SAMPLE_PROGRESS_IDS = new Set([
  ...DEFAULT_BOOKS.map((b) => b.id),
  ...Object.keys(DEFAULT_PROGRESS),
]);
const DEFAULT_LIBRARY_IDS = new Set(DEFAULT_LIBRARIES.map((l) => l.id));
const DEFAULT_BOOKMARK_IDS = new Set(DEFAULT_BOOKMARKS.map((b) => b.id));
const DEFAULT_NOTE_IDS = new Set(DEFAULT_NOTES.map((n) => n.id));
const DEFAULT_SESSION_IDS = new Set(DEFAULT_SESSIONS.map((s) => s.id));

export function isSampleBookId(bookId?: string | null): boolean {
  if (!bookId) return false;
  return DEFAULT_BOOK_IDS.has(bookId);
}

/**
 * Removes all bundled sample books and sample-only bookmarks/notes/progress/sessions
 * while keeping every custom user book, library space, profile, streak, and preference intact.
 */
export async function clearSampleDataFromDatabase(options?: {
  markFirstRealBookUploaded?: boolean;
}): Promise<{
  removedBooksCount: number;
  removedBookmarksCount: number;
  removedNotesCount: number;
  removedSessionsCount: number;
}> {
  let removedBooksCount = 0;
  let removedBookmarksCount = 0;
  let removedNotesCount = 0;
  let removedSessionsCount = 0;

  await autoSaveEngine.enqueue(
    'sample:clear',
    'books',
    async () => {
      await commitWrite(
        ['books', 'files', 'bookmarks', 'notes', 'progress', 'sessions', 'settings'],
        async (tx) => {
          const allBooks = (await tx.objectStore('books').getAll()) as Book[];
          for (const bk of allBooks) {
            if (DEFAULT_BOOK_IDS.has(bk.id)) {
              await tx.objectStore('books').delete(bk.id);
              await tx.objectStore('files').delete(bk.id);
              removedBooksCount += 1;
            }
          }

          const allProgress = (await tx.objectStore('progress').getAll()) as ReadingProgress[];
          for (const p of allProgress) {
            if (DEFAULT_SAMPLE_PROGRESS_IDS.has(p.bookId)) {
              await tx.objectStore('progress').delete(p.bookId);
            }
          }

          const allBookmarks = (await tx.objectStore('bookmarks').getAll()) as Bookmark[];
          for (const bm of allBookmarks) {
            if (DEFAULT_BOOKMARK_IDS.has(bm.id) || DEFAULT_BOOK_IDS.has(bm.bookId)) {
              await tx.objectStore('bookmarks').delete(bm.id);
              removedBookmarksCount += 1;
            }
          }

          const allNotes = (await tx.objectStore('notes').getAll()) as BookNote[];
          for (const n of allNotes) {
            if (DEFAULT_NOTE_IDS.has(n.id) || DEFAULT_BOOK_IDS.has(n.bookId)) {
              await tx.objectStore('notes').delete(n.id);
              removedNotesCount += 1;
            }
          }

          const allSessions = (await tx.objectStore('sessions').getAll()) as ReadingSession[];
          for (const s of allSessions) {
            if (DEFAULT_SESSION_IDS.has(s.id) || DEFAULT_BOOK_IDS.has(s.bookId)) {
              await tx.objectStore('sessions').delete(s.id);
              removedSessionsCount += 1;
            }
          }

          const existingSettings = (await tx
            .objectStore('settings')
            .get('user_settings')) as UserSettings | undefined;
          const nextSettings: UserSettings = {
            ...DEFAULT_SETTINGS,
            ...(existingSettings || {}),
            sampleDataCleared: true,
            hasUploadedFirstRealBook:
              options?.markFirstRealBookUploaded || Boolean(existingSettings?.hasUploadedFirstRealBook),
            updatedAt: new Date().toISOString(),
          };
          await tx.objectStore('settings').put(nextSettings, 'user_settings');
        }
      );

      safeStorageSet('local', SAMPLE_DATA_CLEARED_KEY, 'true');
      emitStorageMutation('books', { operation: 'clear-sample-data', important: true });
    },
    {
      exclusiveBarrier: true,
      invalidatePrefixes: ['book:', 'file:', 'progress:', 'bookmark:', 'note:', 'session:', 'settings:'],
    }
  );

  return {
    removedBooksCount,
    removedBookmarksCount,
    removedNotesCount,
    removedSessionsCount,
  };
}

export async function inspectLocalDatabasePresence(): Promise<LocalDatabasePresence> {
  const db = await getDB();
  const [books, libs, bms, notes, sessions, fileKeys, settings] = await Promise.all([
    db.getAll('books') as Promise<Book[]>,
    db.getAll('libraries') as Promise<Library[]>,
    db.getAll('bookmarks') as Promise<Bookmark[]>,
    db.getAll('notes') as Promise<BookNote[]>,
    db.getAll('sessions') as Promise<ReadingSession[]>,
    db.getAllKeys('files'),
    db.get('settings', 'user_settings') as Promise<UserSettings | undefined>,
  ]);

  const customBooksCount = books.filter((b) => !DEFAULT_BOOK_IDS.has(b.id)).length;
  const customLibrariesCount = libs.filter((l) => !DEFAULT_LIBRARY_IDS.has(l.id)).length;
  const customBookmarksCount = bms.filter((b) => !DEFAULT_BOOKMARK_IDS.has(b.id)).length;
  const customNotesCount = notes.filter((n) => !DEFAULT_NOTE_IDS.has(n.id)).length;
  const customSessionsCount = sessions.filter((s) => !DEFAULT_SESSION_IDS.has(s.id)).length;
  const storedBinariesCount = fileKeys.length;
  const hasCustomProfile = Boolean(
    settings?.profile &&
      (settings.profile.profileSetupCompleted ||
        settings.profile.tutorialCompleted ||
        settings.profile.name !== DEFAULT_SETTINGS.profile.name ||
        settings.profile.avatarIcon !== DEFAULT_SETTINGS.profile.avatarIcon ||
        settings.profile.bio !== DEFAULT_SETTINGS.profile.bio)
  );

  const hasExistingUserData =
    customBooksCount > 0 ||
    customLibrariesCount > 0 ||
    customBookmarksCount > 0 ||
    customNotesCount > 0 ||
    customSessionsCount > 0 ||
    storedBinariesCount > 0 ||
    hasCustomProfile ||
    books.length !== DEFAULT_BOOKS.length;

  return {
    hasExistingUserData,
    isFreshDefaultsOnly: !hasExistingUserData,
    booksCount: books.length,
    customBooksCount,
    customLibrariesCount,
    customNotesCount,
    customBookmarksCount,
    customSessionsCount,
    storedBinariesCount,
    hasCustomProfile,
  };
}

// Reading Sessions & Activity Logs
export async function recordReadingSession(session: ReadingSession): Promise<void> {
  const fingerprint = JSON.stringify({
    id: session.id,
    bookId: session.bookId,
    bookTitle: session.bookTitle,
    durationSeconds: session.durationSeconds,
    pagesRead: session.pagesRead,
    startTime: session.startTime,
    endTime: session.endTime,
    date: session.date,
  });

  await autoSaveEngine.enqueue(
    `session:${session.id}`,
    'sessions',
    async () => {
      await commitWrite('sessions', async (tx) => {
        await tx.objectStore('sessions').put(session);
      });
      emitStorageMutation('sessions');
    },
    { fingerprint, coalesce: true }
  );
}

export function parseValidTimestamp(value?: unknown): number {
  if (typeof value !== 'string') return 0;
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const ts = Date.parse(trimmed);
  return Number.isFinite(ts) && ts > 0 ? ts : 0;
}

function safeTimestamp(iso?: string): number {
  return parseValidTimestamp(iso);
}

/**
 * Resolves the updatedAt stamp for a local save operation.
 * Honors an explicitly passed new valid timestamp (used by tests or explicit callers),
 * otherwise stamps `new Date().toISOString()` whenever modifying an existing record or saving without one.
 */
function resolveNextUpdatedAt(incomingIso?: string, existingIso?: string): string {
  const incomingTs = parseValidTimestamp(incomingIso);
  const existingTs = parseValidTimestamp(existingIso);
  if (incomingTs > 0 && (!existingIso || (incomingIso !== existingIso && incomingTs !== existingTs))) {
    return incomingIso!;
  }
  return new Date().toISOString();
}

/**
 * Conservative newest-wins check for merge restores:
 * Returns true ONLY when both records have trustworthy timestamps and incoming is strictly newer.
 * Equal, older, or missing/invalid timestamps preserve local data.
 */
export function shouldIncomingOverwriteLocal(incomingIso?: unknown, localIso?: unknown): boolean {
  const incomingTs = parseValidTimestamp(incomingIso);
  const localTs = parseValidTimestamp(localIso);
  if (incomingTs <= 0 || localTs <= 0) {
    return false;
  }
  return incomingTs > localTs;
}

const DEFAULT_SEED_TS_MS = parseValidTimestamp(DEFAULT_SEED_TIMESTAMP);

export async function getLatestLocalModificationTimestamp(): Promise<{
  latestIso: string | null;
  latestMs: number;
}> {
  const db = await getDB();
  const [books, libs, bms, notes, progress, sessions, settings] = await Promise.all([
    db.getAll('books') as Promise<Book[]>,
    db.getAll('libraries') as Promise<Library[]>,
    db.getAll('bookmarks') as Promise<Bookmark[]>,
    db.getAll('notes') as Promise<BookNote[]>,
    db.getAll('progress') as Promise<ReadingProgress[]>,
    db.getAll('sessions') as Promise<ReadingSession[]>,
    db.get('settings', 'user_settings') as Promise<UserSettings | undefined>,
  ]);

  let latestMs = 0;
  const consider = (iso?: unknown, ignoreSeed = true) => {
    const ts = parseValidTimestamp(iso);
    if (ts <= 0) return;
    if (ignoreSeed && ts === DEFAULT_SEED_TS_MS) return;
    if (ts > latestMs) latestMs = ts;
  };

  for (const lib of libs) {
    consider(lib.updatedAt);
    if (!DEFAULT_LIBRARY_IDS.has(lib.id)) consider(lib.createdAt);
  }
  for (const bk of books) {
    consider(bk.updatedAt);
    if (!DEFAULT_BOOK_IDS.has(bk.id)) consider(bk.addedAt);
  }
  for (const bm of bms) {
    consider(bm.updatedAt);
    if (!DEFAULT_BOOKMARK_IDS.has(bm.id)) consider(bm.createdAt);
  }
  for (const n of notes) {
    consider(n.updatedAt);
    if (!DEFAULT_NOTE_IDS.has(n.id)) consider(n.createdAt);
  }
  for (const p of progress) {
    consider(p.updatedAt);
  }
  for (const s of sessions) {
    if (!DEFAULT_SESSION_IDS.has(s.id)) {
      consider(s.endTime);
      consider(s.startTime);
    }
  }
  consider(settings?.updatedAt);

  return {
    latestMs,
    latestIso: latestMs > 0 ? new Date(latestMs).toISOString() : null,
  };
}

export async function getAllReadingSessions(): Promise<ReadingSession[]> {
  const db = await getDB();
  const sessions: ReadingSession[] = await db.getAll('sessions');
  return sessions.sort((a, b) => safeTimestamp(b.startTime) - safeTimestamp(a.startTime));
}

export async function getSessionsByBook(bookId: string): Promise<ReadingSession[]> {
  const db = await getDB();
  const tx = db.transaction('sessions', 'readonly');
  const store = tx.objectStore('sessions');
  const sessions: ReadingSession[] = store.indexNames.contains('by_bookId')
    ? await store.index('by_bookId').getAll(bookId)
    : (await store.getAll()).filter((s: ReadingSession) => s.bookId === bookId);
  await tx.done;
  return sessions.sort((a, b) => safeTimestamp(b.startTime) - safeTimestamp(a.startTime));
}

export async function getSessionsByDate(dateKey: string): Promise<ReadingSession[]> {
  const db = await getDB();
  const tx = db.transaction('sessions', 'readonly');
  const store = tx.objectStore('sessions');
  const sessions: ReadingSession[] = store.indexNames.contains('by_date')
    ? await store.index('by_date').getAll(dateKey)
    : (await store.getAll()).filter((s: ReadingSession) => s.date === dateKey);
  await tx.done;
  return sessions.sort((a, b) => safeTimestamp(b.startTime) - safeTimestamp(a.startTime));
}

export async function deleteReadingSession(id: string): Promise<void> {
  await autoSaveEngine.enqueue(
    `session:${id}`,
    'sessions',
    async () => {
      await commitWrite('sessions', async (tx) => {
        await tx.objectStore('sessions').delete(id);
      });
      emitStorageMutation('sessions');
    },
    { coalesce: false, invalidatePrefixes: [`session:${id}`] }
  );
}

// Local Search History Helpers
const SEARCH_HISTORY_KEY = 'reverie_search_history';

export function getSearchHistory(): string[] {
  try {
    const stored = safeStorageGet('local', SEARCH_HISTORY_KEY);
    if (!stored) return ['Franz Kafka', 'Dostoevsky', 'Philosophy', 'Habits', '1984'];
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

export function addSearchHistory(term: string): string[] {
  const clean = term.trim();
  if (!clean) return getSearchHistory();
  try {
    const history = getSearchHistory().filter((t) => t.toLowerCase() !== clean.toLowerCase());
    const updated = [clean, ...history].slice(0, 5);
    safeStorageSet('local', SEARCH_HISTORY_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [clean];
  }
}

export function removeSearchHistory(term: string): string[] {
  try {
    const history = getSearchHistory().filter((t) => t.toLowerCase() !== term.toLowerCase());
    safeStorageSet('local', SEARCH_HISTORY_KEY, JSON.stringify(history));
    return history;
  } catch {
    return [];
  }
}

export function clearSearchHistory(): void {
  safeStorageRemove('local', SEARCH_HISTORY_KEY);
}

// Export All Local Data for Backup
export async function exportAllReverieData(): Promise<string> {
  const db = await getDB();
  const books = await db.getAll('books');
  const libraries = await db.getAll('libraries');
  const bookmarks = await db.getAll('bookmarks');
  const notes = await db.getAll('notes');
  const progress = await db.getAll('progress');
  const settings = await db.get('settings', 'user_settings');
  const sessions = await db.getAll('sessions');

  const exportObj = {
    version: 1,
    exportedAt: new Date().toISOString(),
    reverieReader: settings?.profile?.name || 'Reader',
    data: {
      books,
      libraries,
      bookmarks,
      notes,
      progress,
      settings,
      sessions,
      searchHistory: getSearchHistory(),
    },
  };

  return JSON.stringify(exportObj, null, 2);
}

// Book Operations
export async function getAllBooks(): Promise<Book[]> {
  const db = await getDB();
  return await db.getAll('books');
}

export async function getBooksByLibrary(libraryId: string): Promise<Book[]> {
  const db = await getDB();
  const tx = db.transaction('books', 'readonly');
  const store = tx.objectStore('books');
  const books: Book[] = store.indexNames.contains('by_libraryId')
    ? await store.index('by_libraryId').getAll(libraryId)
    : (await store.getAll()).filter((b: Book) => b.libraryId === libraryId);
  await tx.done;
  return books;
}

export async function getBookById(id: string): Promise<Book | undefined> {
  const db = await getDB();
  return await db.get('books', id);
}

export async function saveBook(book: Book, options?: { preserveTimestamp?: boolean }): Promise<void> {
  const fingerprint = JSON.stringify({
    id: book.id,
    sourceUri: book.sourceUri,
    originalFileName: book.originalFileName,
    displayTitle: book.displayTitle,
    author: book.author,
    format: book.format,
    coverUrl: book.coverUrl || '',
    libraryId: book.libraryId,
    addedAt: book.addedAt,
    lastOpenedAt: book.lastOpenedAt || '',
    isAvailable: book.isAvailable,
    fileSize: book.fileSize || '',
    pageCount: book.pageCount || 0,
    description: book.description || '',
  });

  await autoSaveEngine.enqueue(
    `book:${book.id}`,
    'books',
    async () => {
      await commitWrite('books', async (tx) => {
        const store = tx.objectStore('books');
        const existing = (await store.get(book.id)) as Book | undefined;
        const nextUpdatedAt = options?.preserveTimestamp
          ? book.updatedAt
          : resolveNextUpdatedAt(book.updatedAt, existing?.updatedAt);
        await store.put({
          ...book,
          ...(nextUpdatedAt ? { updatedAt: nextUpdatedAt } : {}),
        });
      });
      emitStorageMutation('books');
    },
    { fingerprint, coalesce: true }
  );
}

export async function deleteBook(id: string): Promise<void> {
  await autoSaveEngine.enqueue(
    `deleteBook:${id}`,
    'books',
    async () => {
      await commitWrite(['books', 'files', 'bookmarks', 'progress', 'notes'], async (tx) => {
        await tx.objectStore('books').delete(id);
        await tx.objectStore('files').delete(id);
        await tx.objectStore('progress').delete(id);

        const bmStore = tx.objectStore('bookmarks');
        const matchingBms: Bookmark[] = bmStore.indexNames.contains('by_bookId')
          ? await bmStore.index('by_bookId').getAll(id)
          : (await bmStore.getAll()).filter((bm: Bookmark) => bm.bookId === id);
        for (const bm of matchingBms) {
          await bmStore.delete(bm.id);
        }

        const notesStore = tx.objectStore('notes');
        const matchingNotes: BookNote[] = notesStore.indexNames.contains('by_bookId')
          ? await notesStore.index('by_bookId').getAll(id)
          : (await notesStore.getAll()).filter((n: BookNote) => n.bookId === id);
        for (const n of matchingNotes) {
          await notesStore.delete(n.id);
        }
      });
      emitStorageMutation('books', { operation: 'deleteBook', important: true });
    },
    {
      exclusiveBarrier: true,
      invalidatePrefixes: [`book:${id}`, `file:${id}`, `progress:${id}`, 'bookmark:', 'note:'],
    }
  );
}

export interface StoreBookFileResult {
  ok: boolean;
  isQuotaExceeded?: boolean;
  error?: string;
}

function normalizeBookBinaryForStorage(data: ArrayBuffer | Blob): Blob {
  if (data instanceof ArrayBuffer) {
    if (data.byteLength === 0) {
      throw new NonRecoverableStorageError('The file buffer is empty or detached.');
    }
    return new Blob([data.slice(0)]);
  }
  if (data instanceof Blob) {
    if (data.size === 0) {
      throw new NonRecoverableStorageError('The selected file is empty.');
    }
    return data;
  }
  throw new NonRecoverableStorageError('Unsupported book file payload.');
}

/**
 * Atomically persists an imported book's metadata, binary file, and initial reading progress
 * in a single IndexedDB readwrite transaction with confirmed commit (`tx.done`).
 */
export async function importBookAtomically(
  book: Book,
  data: ArrayBuffer | Blob,
  initialProgress: ReadingProgress
): Promise<StoreBookFileResult> {
  try {
    const fileToStore = normalizeBookBinaryForStorage(data);
    const bookToStore: Book = {
      ...book,
      updatedAt: parseValidTimestamp(book.updatedAt) > 0 ? book.updatedAt : new Date().toISOString(),
    };
    await autoSaveEngine.enqueue(
      `importBook:${book.id}`,
      'books',
      async () => {
        await commitWrite(['books', 'files', 'progress'], async (tx) => {
          await tx.objectStore('books').put(bookToStore);
          await tx.objectStore('files').put(fileToStore, book.id);
          await tx.objectStore('progress').put(initialProgress);
        });
        emitStorageMutation('books', { operation: 'importBook', important: true });
        emitStorageMutation('files', { operation: 'importBook' });
        emitStorageMutation('progress', { operation: 'importBook' });
      },
      {
        coalesce: false,
        invalidatePrefixes: [`book:${book.id}`, `file:${book.id}`, `progress:${book.id}`],
      }
    );
    return { ok: true };
  } catch (err) {
    console.error('Failed atomic book import in IndexedDB:', err);
    return {
      ok: false,
      isQuotaExceeded: isQuotaExceededError(err),
      error: getReadableErrorMessage(err, 'Failed to store book in local browser storage.'),
    };
  }
}

// Store raw file binary (ArrayBuffer / Blob) in IndexedDB
export async function storeBookFile(bookId: string, data: ArrayBuffer | Blob): Promise<StoreBookFileResult> {
  try {
    const fileToStore = normalizeBookBinaryForStorage(data);
    await autoSaveEngine.enqueue(
      `file:${bookId}`,
      'files',
      async () => {
        await commitWrite('files', async (tx) => {
          await tx.objectStore('files').put(fileToStore, bookId);
        });
        emitStorageMutation('files');
      },
      { coalesce: false, invalidatePrefixes: [`file:${bookId}`] }
    );
    return { ok: true };
  } catch (err) {
    console.error('Failed to store book file in IndexedDB:', err);
    return {
      ok: false,
      isQuotaExceeded: isQuotaExceededError(err),
      error: getReadableErrorMessage(err, 'Failed to store book binary in local browser storage.'),
    };
  }
}

export async function getBookFile(bookId: string): Promise<ArrayBuffer | Blob | undefined> {
  const db = await getDB();
  return await db.get('files', bookId);
}

export async function hasBookFile(bookId: string): Promise<boolean> {
  const db = await getDB();
  const key = await db.getKey('files', bookId);
  return key !== undefined;
}

export async function getStoredBookFileIds(): Promise<string[]> {
  const db = await getDB();
  const keys = await db.getAllKeys('files');
  return keys.filter((k): k is string => typeof k === 'string');
}

// Library Operations
export async function getAllLibraries(): Promise<Library[]> {
  const db = await getDB();
  const libs = await db.getAll('libraries');
  if (libs.length === 0) {
    await commitWrite('libraries', async (tx) => {
      for (const lib of DEFAULT_LIBRARIES) {
        await tx.objectStore('libraries').put(lib);
      }
    });
    return DEFAULT_LIBRARIES;
  }
  // Ensure Main Library exists as default space for general/unassigned books
  if (!libs.some((l) => l.id === 'lib-main')) {
    const mainLib: Library = {
      id: 'lib-main',
      name: 'Main Library',
      themeId: 'british-library',
      description: 'General reading collection and default shelf for imported books',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await commitWrite('libraries', async (tx) => {
      await tx.objectStore('libraries').put(mainLib);
    });
    libs.unshift(mainLib);
  }
  return libs;
}

export async function saveLibrary(library: Library, options?: { preserveTimestamp?: boolean }): Promise<void> {
  const fingerprint = JSON.stringify({
    id: library.id,
    name: library.name,
    themeId: library.themeId,
    description: library.description || '',
    createdAt: library.createdAt,
  });

  await autoSaveEngine.enqueue(
    `library:${library.id}`,
    'libraries',
    async () => {
      await commitWrite('libraries', async (tx) => {
        const store = tx.objectStore('libraries');
        const existing = (await store.get(library.id)) as Library | undefined;
        const nextUpdatedAt = options?.preserveTimestamp
          ? library.updatedAt
          : resolveNextUpdatedAt(library.updatedAt, existing?.updatedAt);
        await store.put({
          ...library,
          updatedAt: nextUpdatedAt,
        });
      });
      emitStorageMutation('libraries');
    },
    { fingerprint, coalesce: true }
  );
}

export async function deleteLibrary(id: string, fallbackLibraryId?: string): Promise<void> {
  await autoSaveEngine.enqueue(
    `deleteLibrary:${id}`,
    'libraries',
    async () => {
      await commitWrite(['libraries', 'books'], async (tx) => {
        await tx.objectStore('libraries').delete(id);

        // Reassign books in deleted library to selected fallback or Main Library
        const booksStore = tx.objectStore('books');
        const books: Book[] = booksStore.indexNames.contains('by_libraryId')
          ? await booksStore.index('by_libraryId').getAll(id)
          : (await booksStore.getAll()).filter((bk: Book) => bk.libraryId === id);
        const remainingLibs: Library[] = await tx.objectStore('libraries').getAll();
        const targetFallbackLibId =
          fallbackLibraryId ||
          remainingLibs.find((l) => l.id === 'lib-main')?.id ||
          remainingLibs[0]?.id ||
          'lib-main';

        for (const bk of books) {
          if (bk.libraryId === id) {
            bk.libraryId = targetFallbackLibId;
            bk.updatedAt = new Date().toISOString();
            await booksStore.put(bk);
          }
        }
      });
      emitStorageMutation('libraries', { operation: 'deleteLibrary', important: true });
    },
    {
      exclusiveBarrier: true,
      invalidatePrefixes: [`library:${id}`, 'book:'],
    }
  );
}

// Reading Progress
export async function getProgress(bookId: string): Promise<ReadingProgress | undefined> {
  const db = await getDB();
  return await db.get('progress', bookId);
}

export async function getAllProgress(): Promise<ReadingProgress[]> {
  const db = await getDB();
  return await db.getAll('progress');
}

export async function saveProgress(progress: ReadingProgress): Promise<void> {
  const fingerprint = JSON.stringify({
    bookId: progress.bookId,
    currentPage: progress.currentPage,
    totalPages: progress.totalPages,
    percentage: progress.percentage,
    cfi: progress.cfi || '',
    chapterName: progress.chapterName || '',
  });

  await autoSaveEngine.enqueue(
    `progress:${progress.bookId}`,
    'progress',
    async () => {
      await commitWrite('progress', async (tx) => {
        await tx.objectStore('progress').put(progress);
      });
      emitStorageMutation('progress');
    },
    { fingerprint, coalesce: true }
  );
}

// Bookmarks
export async function getBookmarksForBook(bookId: string): Promise<Bookmark[]> {
  const db = await getDB();
  const tx = db.transaction('bookmarks', 'readonly');
  const store = tx.objectStore('bookmarks');
  const matching: Bookmark[] = store.indexNames.contains('by_bookId')
    ? await store.index('by_bookId').getAll(bookId)
    : (await store.getAll()).filter((b: Bookmark) => b.bookId === bookId);
  await tx.done;
  return matching;
}

export async function getAllBookmarks(): Promise<Bookmark[]> {
  const db = await getDB();
  return await db.getAll('bookmarks');
}

export async function saveBookmark(bookmark: Bookmark, options?: { preserveTimestamp?: boolean }): Promise<void> {
  const fingerprint = JSON.stringify({
    id: bookmark.id,
    bookId: bookmark.bookId,
    location: bookmark.location,
    cfi: bookmark.cfi || '',
    label: bookmark.label,
    sticker: bookmark.sticker || '',
    snippet: bookmark.snippet || '',
  });

  await autoSaveEngine.enqueue(
    `bookmark:${bookmark.id}`,
    'bookmarks',
    async () => {
      await commitWrite('bookmarks', async (tx) => {
        const store = tx.objectStore('bookmarks');
        const existing = (await store.get(bookmark.id)) as Bookmark | undefined;
        const nextUpdatedAt = options?.preserveTimestamp
          ? bookmark.updatedAt
          : resolveNextUpdatedAt(bookmark.updatedAt, existing?.updatedAt || existing?.createdAt);
        await store.put({
          ...bookmark,
          ...(nextUpdatedAt ? { updatedAt: nextUpdatedAt } : {}),
        });
      });
      emitStorageMutation('bookmarks');
    },
    { fingerprint, coalesce: true }
  );
}

export async function deleteBookmark(id: string): Promise<void> {
  await autoSaveEngine.enqueue(
    `bookmark:${id}`,
    'bookmarks',
    async () => {
      await commitWrite('bookmarks', async (tx) => {
        await tx.objectStore('bookmarks').delete(id);
      });
      emitStorageMutation('bookmarks');
    },
    { coalesce: false, invalidatePrefixes: [`bookmark:${id}`] }
  );
}

// Book Notes (Quick Notes)
export async function getNotesForBook(bookId: string): Promise<BookNote[]> {
  const db = await getDB();
  const tx = db.transaction('notes', 'readonly');
  const store = tx.objectStore('notes');
  const matching: BookNote[] = store.indexNames.contains('by_bookId')
    ? await store.index('by_bookId').getAll(bookId)
    : (await store.getAll()).filter((n: BookNote) => n.bookId === bookId);
  await tx.done;
  return matching.sort(
    (a, b) => a.pageNumber - b.pageNumber || safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt)
  );
}

export async function getAllBookNotes(): Promise<BookNote[]> {
  const db = await getDB();
  const all: BookNote[] = await db.getAll('notes');
  return all.sort((a, b) => safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt));
}

export async function saveBookNote(note: BookNote, options?: { preserveTimestamp?: boolean }): Promise<void> {
  const fingerprint = JSON.stringify({
    id: note.id,
    bookId: note.bookId,
    pageNumber: note.pageNumber,
    content: note.content,
    chapterTitle: note.chapterTitle || '',
  });

  await autoSaveEngine.enqueue(
    `note:${note.id}`,
    'notes',
    async () => {
      await commitWrite('notes', async (tx) => {
        const store = tx.objectStore('notes');
        const existing = (await store.get(note.id)) as BookNote | undefined;
        const nextUpdatedAt = options?.preserveTimestamp
          ? note.updatedAt
          : resolveNextUpdatedAt(note.updatedAt, existing?.updatedAt || existing?.createdAt);
        await store.put({
          ...note,
          ...(nextUpdatedAt ? { updatedAt: nextUpdatedAt } : {}),
        });
      });
      emitStorageMutation('notes');
    },
    { fingerprint, coalesce: true }
  );
}

export async function deleteBookNote(id: string): Promise<void> {
  await autoSaveEngine.enqueue(
    `note:${id}`,
    'notes',
    async () => {
      await commitWrite('notes', async (tx) => {
        await tx.objectStore('notes').delete(id);
      });
      emitStorageMutation('notes');
    },
    { coalesce: false, invalidatePrefixes: [`note:${id}`] }
  );
}

// User Settings
export async function getUserSettings(): Promise<UserSettings> {
  const db = await getDB();
  const settings = await db.get('settings', 'user_settings');
  const { profileId } = resolveOrCreateLocalProfileId([settings?.profile?.profileId]);
  if (!settings || typeof settings !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      profile: {
        ...DEFAULT_SETTINGS.profile,
        profileId,
      },
    };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...settings,
    dailyGoal: {
      ...DEFAULT_SETTINGS.dailyGoal,
      ...(settings.dailyGoal || {}),
    },
    profile: {
      ...DEFAULT_SETTINGS.profile,
      ...(settings.profile || {}),
      profileId,
    },
    homeBanner: {
      ...DEFAULT_SETTINGS.homeBanner,
      ...(settings.homeBanner || {}),
    },
    notifications: {
      ...DEFAULT_NOTIFICATION_SETTINGS,
      ...(settings.notifications || {}),
    },
  };
}

export async function saveUserSettings(
  settings: UserSettings,
  options?: { preserveTimestamp?: boolean }
): Promise<void> {
  const { profileId } = resolveOrCreateLocalProfileId([settings.profile?.profileId]);
  const normalizedSettings: UserSettings = {
    ...settings,
    profile: {
      ...settings.profile,
      profileId,
    },
  };
  const { updatedAt: _ignoredUpdatedAt, ...fingerprintPayload } = normalizedSettings;
  const fingerprint = JSON.stringify(fingerprintPayload);

  await autoSaveEngine.enqueue(
    'settings:user_settings',
    'settings',
    async () => {
      await commitWrite('settings', async (tx) => {
        const store = tx.objectStore('settings');
        const existing = (await store.get('user_settings')) as UserSettings | undefined;
        const nextUpdatedAt = options?.preserveTimestamp
          ? normalizedSettings.updatedAt
          : resolveNextUpdatedAt(normalizedSettings.updatedAt, existing?.updatedAt);
        await store.put(
          {
            ...normalizedSettings,
            ...(nextUpdatedAt ? { updatedAt: nextUpdatedAt } : {}),
          },
          'user_settings'
        );
      });
      setStoredLocalProfileId(profileId);
      emitStorageMutation('settings');
    },
    { fingerprint, coalesce: true }
  );
}

const STREAK_FREEZE_SETTINGS_KEY = 'streak_freeze_state';
const DAILY_APP_USAGE_SETTINGS_KEY = 'daily_app_usage';

export async function getMirroredStreakFreezeState(): Promise<unknown | null> {
  try {
    const db = await getDB();
    const record = await db.get('settings', STREAK_FREEZE_SETTINGS_KEY);
    return record ?? null;
  } catch {
    return null;
  }
}

export async function saveMirroredStreakFreezeState(state: unknown): Promise<void> {
  const fingerprint = JSON.stringify(state ?? {});
  await autoSaveEngine.enqueue(
    'settings:streak_freeze_state',
    'settings',
    async () => {
      await commitWrite('settings', async (tx) => {
        await tx.objectStore('settings').put(state as UserSettings, STREAK_FREEZE_SETTINGS_KEY);
      });
    },
    { fingerprint, coalesce: true }
  );
}

export async function clearMirroredStreakFreezeState(): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction('settings', 'readwrite');
    await tx.objectStore('settings').delete(STREAK_FREEZE_SETTINGS_KEY);
    await tx.done;
  } catch {
    // Best-effort clear
  }
}

export async function getMirroredDailyAppUsage(): Promise<Record<string, number> | null> {
  try {
    const db = await getDB();
    const record = await db.get('settings', DAILY_APP_USAGE_SETTINGS_KEY);
    if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
    return record as unknown as Record<string, number>;
  } catch {
    return null;
  }
}

export async function saveMirroredDailyAppUsage(usage: Record<string, number>): Promise<void> {
  const fingerprint = JSON.stringify(usage ?? {});
  await autoSaveEngine.enqueue(
    'settings:daily_app_usage',
    'settings',
    async () => {
      await commitWrite('settings', async (tx) => {
        await tx.objectStore('settings').put(usage as unknown as UserSettings, DAILY_APP_USAGE_SETTINGS_KEY);
      });
    },
    { fingerprint, coalesce: true }
  );
}

export async function clearMirroredDailyAppUsage(): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction('settings', 'readwrite');
    await tx.objectStore('settings').delete(DAILY_APP_USAGE_SETTINGS_KEY);
    await tx.done;
  } catch {
    // Best-effort clear
  }
}

export async function resetDatabaseToDefaults(): Promise<void> {
  const { profileId } = resolveOrCreateLocalProfileId();
  const resetSettings: UserSettings = {
    ...DEFAULT_SETTINGS,
    updatedAt: DEFAULT_SEED_TIMESTAMP,
    profile: {
      ...DEFAULT_SETTINGS.profile,
      profileId,
    },
  };
  await autoSaveEngine.enqueue(
    'reset:all',
    'reset',
    async () => {
      await commitWrite(
        ['libraries', 'books', 'files', 'bookmarks', 'notes', 'progress', 'sessions', 'settings'],
        async (tx) => {
          await tx.objectStore('libraries').clear();
          await tx.objectStore('books').clear();
          await tx.objectStore('files').clear();
          await tx.objectStore('bookmarks').clear();
          await tx.objectStore('notes').clear();
          await tx.objectStore('progress').clear();
          await tx.objectStore('sessions').clear();
          await tx.objectStore('settings').clear();

          for (const lib of DEFAULT_LIBRARIES) {
            await tx.objectStore('libraries').put(lib);
          }
          for (const bk of DEFAULT_BOOKS) {
            await tx.objectStore('books').put(bk);
          }
          for (const bm of DEFAULT_BOOKMARKS) {
            await tx.objectStore('bookmarks').put(bm);
          }
          for (const n of DEFAULT_NOTES) {
            await tx.objectStore('notes').put(n);
          }
          for (const sess of DEFAULT_SESSIONS) {
            await tx.objectStore('sessions').put(sess);
          }
          for (const key of Object.keys(DEFAULT_PROGRESS)) {
            await tx.objectStore('progress').put(DEFAULT_PROGRESS[key]);
          }
          await tx.objectStore('settings').put(resetSettings, 'user_settings');
        }
      );
      safeStorageRemove('local', SAMPLE_DATA_CLEARED_KEY);
      emitStorageMutation('reset', { operation: 'reset', important: true });
    },
    {
      exclusiveBarrier: true,
      invalidatePrefixes: ['book:', 'file:', 'library:', 'progress:', 'bookmark:', 'note:', 'session:', 'settings:'],
    }
  );
}

export interface RestoreDatabasePayload {
  books: Book[];
  libraries: Library[];
  bookmarks: Bookmark[];
  notes: BookNote[];
  progress: ReadingProgress[];
  sessions: ReadingSession[];
  settings?: UserSettings;
}

export interface RestoreDatabaseResult {
  settingsApplied: boolean;
  appliedCounts: {
    libraries: number;
    books: number;
    bookmarks: number;
    notes: number;
    progress: number;
    sessions: number;
  };
  preservedCounts: {
    libraries: number;
    books: number;
    bookmarks: number;
    notes: number;
    progress: number;
    sessions: number;
    settingsPreserved: boolean;
  };
}

/**
 * Atomically restores validated REVERIE metadata into IndexedDB.
 * Preserves any raw PDF/EPUB binaries already stored in the `files` store.
 * In `merge` mode, compares each record individually using newest-wins and
 * handles equal or missing timestamps conservatively without deleting local records.
 */
export async function restoreDatabaseRecords(
  payload: RestoreDatabasePayload,
  mode: 'replace' | 'merge'
): Promise<RestoreDatabaseResult> {
  return await autoSaveEngine.enqueue(
    'restore:all',
    'restore',
    async () => {
      const result: RestoreDatabaseResult = {
        settingsApplied: false,
        appliedCounts: {
          libraries: 0,
          books: 0,
          bookmarks: 0,
          notes: 0,
          progress: 0,
          sessions: 0,
        },
        preservedCounts: {
          libraries: 0,
          books: 0,
          bookmarks: 0,
          notes: 0,
          progress: 0,
          sessions: 0,
          settingsPreserved: false,
        },
      };

      await commitWrite(
        ['libraries', 'books', 'bookmarks', 'notes', 'progress', 'sessions', 'settings'],
        async (tx) => {
          const libsStore = tx.objectStore('libraries');
          const booksStore = tx.objectStore('books');
          const bmStore = tx.objectStore('bookmarks');
          const notesStore = tx.objectStore('notes');
          const progStore = tx.objectStore('progress');
          const sessStore = tx.objectStore('sessions');
          const settingsStore = tx.objectStore('settings');

          if (mode === 'replace') {
            await libsStore.clear();
            await booksStore.clear();
            await bmStore.clear();
            await notesStore.clear();
            await progStore.clear();
            await sessStore.clear();
            await settingsStore.clear();
          }

          // Libraries: newest updatedAt wins in merge mode; never delete missing local shelves
          const libsToProcess =
            mode === 'replace'
              ? payload.libraries.length > 0
                ? payload.libraries
                : [DEFAULT_LIBRARIES[0]]
              : payload.libraries;
          for (const lib of libsToProcess) {
            if (mode === 'merge') {
              const existing = (await libsStore.get(lib.id)) as Library | undefined;
              if (existing && !shouldIncomingOverwriteLocal(lib.updatedAt, existing.updatedAt)) {
                result.preservedCounts.libraries++;
                continue;
              }
            }
            await libsStore.put(lib);
            result.appliedCounts.libraries++;
          }
          if (mode === 'replace' && !libsToProcess.some((l) => l.id === 'lib-main')) {
            await libsStore.put(DEFAULT_LIBRARIES[0]);
          } else if (mode === 'merge') {
            const hasMain = await libsStore.get('lib-main');
            const totalLibs = await libsStore.count();
            if (!hasMain && totalLibs === 0) {
              await libsStore.put(DEFAULT_LIBRARIES[0]);
            }
          }

          // Books: compare updatedAt individually in merge mode
          for (const bk of payload.books) {
            if (mode === 'merge') {
              const existing = (await booksStore.get(bk.id)) as Book | undefined;
              if (existing && !shouldIncomingOverwriteLocal(bk.updatedAt, existing.updatedAt)) {
                result.preservedCounts.books++;
                continue;
              }
            }
            await booksStore.put(bk);
            result.appliedCounts.books++;
          }

          // Bookmarks: compare updatedAt individually; never overwrite with legacy missing updatedAt
          for (const bm of payload.bookmarks) {
            if (mode === 'merge') {
              const existing = (await bmStore.get(bm.id)) as Bookmark | undefined;
              if (
                existing &&
                !shouldIncomingOverwriteLocal(
                  bm.updatedAt,
                  existing.updatedAt || existing.createdAt
                )
              ) {
                result.preservedCounts.bookmarks++;
                continue;
              }
            }
            await bmStore.put(bm);
            result.appliedCounts.bookmarks++;
          }

          // Notes: compare effective modification timestamp (updatedAt || createdAt) individually
          for (const note of payload.notes) {
            if (mode === 'merge') {
              const existing = (await notesStore.get(note.id)) as BookNote | undefined;
              if (existing) {
                const incomingMod = note.updatedAt || note.createdAt;
                const localMod = existing.updatedAt || existing.createdAt;
                if (!shouldIncomingOverwriteLocal(incomingMod, localMod)) {
                  result.preservedCounts.notes++;
                  continue;
                }
              }
            }
            await notesStore.put(note);
            result.appliedCounts.notes++;
          }

          // Reading Progress: preserve newer AND equal/missing timestamp local progress
          for (const prog of payload.progress) {
            if (mode === 'merge') {
              const existing = (await progStore.get(prog.bookId)) as ReadingProgress | undefined;
              if (existing && !shouldIncomingOverwriteLocal(prog.updatedAt, existing.updatedAt)) {
                result.preservedCounts.progress++;
                continue;
              }
            }
            await progStore.put(prog);
            result.appliedCounts.progress++;
          }

          // Reading Sessions: append new sessions; only update existing if endTime is strictly newer
          for (const sess of payload.sessions) {
            if (mode === 'merge') {
              const existing = (await sessStore.get(sess.id)) as ReadingSession | undefined;
              if (existing && !shouldIncomingOverwriteLocal(sess.endTime, existing.endTime)) {
                result.preservedCounts.sessions++;
                continue;
              }
            }
            await sessStore.put(sess);
            result.appliedCounts.sessions++;
          }

          // Settings: require explicit, trustworthy settings.updatedAt in merge mode
          if (payload.settings) {
            const existingSettings = (await settingsStore.get('user_settings')) as
              | UserSettings
              | undefined;
            const allowSettingsWrite =
              mode === 'replace' ||
              !existingSettings ||
              shouldIncomingOverwriteLocal(payload.settings.updatedAt, existingSettings.updatedAt);

            if (allowSettingsWrite) {
              const preservedProfileId =
                mode === 'merge' && existingSettings?.profile?.profileId
                  ? existingSettings.profile.profileId
                  : payload.settings.profile?.profileId;
              const { profileId } = resolveOrCreateLocalProfileId([preservedProfileId]);
              const incomingUpdatedAt =
                parseValidTimestamp(payload.settings.updatedAt) > 0
                  ? payload.settings.updatedAt
                  : undefined;

              const mergedSettings: UserSettings = {
                ...DEFAULT_SETTINGS,
                ...payload.settings,
                ...(incomingUpdatedAt ? { updatedAt: incomingUpdatedAt } : {}),
                dailyGoal: {
                  ...DEFAULT_SETTINGS.dailyGoal,
                  ...(payload.settings.dailyGoal || {}),
                },
                profile: {
                  ...DEFAULT_SETTINGS.profile,
                  ...(payload.settings.profile || {}),
                  profileId,
                },
                homeBanner: {
                  ...DEFAULT_SETTINGS.homeBanner,
                  ...(payload.settings.homeBanner || {}),
                },
                notifications: {
                  ...DEFAULT_NOTIFICATION_SETTINGS,
                  ...(payload.settings.notifications || {}),
                },
              };
              if (!incomingUpdatedAt) {
                delete mergedSettings.updatedAt;
              }
              await settingsStore.put(mergedSettings, 'user_settings');
              setStoredLocalProfileId(profileId);
              result.settingsApplied = true;
            } else {
              result.preservedCounts.settingsPreserved = true;
            }
          } else if (mode === 'replace') {
            const { profileId } = resolveOrCreateLocalProfileId();
            await settingsStore.put(
              {
                ...DEFAULT_SETTINGS,
                updatedAt: DEFAULT_SEED_TIMESTAMP,
                profile: {
                  ...DEFAULT_SETTINGS.profile,
                  profileId,
                },
              },
              'user_settings'
            );
            result.settingsApplied = true;
          }
        }
      );
      emitStorageMutation('restore', { operation: 'restore', important: true });
      return result;
    },
    {
      exclusiveBarrier: true,
      invalidatePrefixes: ['book:', 'file:', 'library:', 'progress:', 'bookmark:', 'note:', 'session:', 'settings:'],
    }
  );
}

