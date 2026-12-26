import React, { useState, useEffect, useMemo } from 'react';
import {
  User,
  Flame,
  HardDrive,
  Download,
  Edit3,
  Check,
  X,
  Plus,
  Search,
  ShieldCheck,
  ChevronRight,
  BookOpen,
  BookCheck,
  StickyNote,
  Fingerprint,
  Star,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { UserProfile, ReadingSession, Book, ReadingProgress, DailyGoal, BookNote, MAX_READING_INTERESTS } from '../types';
import { downloadReverieBackupV2 } from '../services/backupService';
import { formatMemberSince, formatProfileIdShort } from '../services/localProfile';
import { AppBackButton } from '../components/AppBackButton';
import {
  AVATAR_PRESETS,
  normalizeAvatarIconId,
  getAvatarPreset,
  ProfileAvatarIcon,
} from '../components/ProfileAvatarIcon';

interface ProfileViewProps {
  profile: UserProfile;
  books: Book[];
  sessions: ReadingSession[];
  progressMap: Record<string, ReadingProgress>;
  notes?: BookNote[];
  dailyGoal?: DailyGoal;
  bookmarkCount: number;
  activeStreak?: number;
  onUpdateProfile: (updatedProfile: UserProfile) => void;
  onNavigateToTab: (tab: string) => void;
  onNavigateBack?: () => void;
  onOpenBook?: (book: Book, targetPage?: number) => void;
  onRestartBook?: (book: Book) => void;
  onSaveBookReflection?: (bookId: string, note: string, rating: number) => void;
  highlightArchiveToken?: number | null;
  onConsumeHighlightArchive?: () => void;
  onBackupDownloaded?: (info: {
    fileName?: string;
    destination: 'browser-download' | 'android-saf';
  }) => void;
  onShowToast?: (
    type: 'success' | 'error' | 'info' | 'warning',
    title: string,
    message?: string
  ) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  books,
  sessions,
  progressMap,
  notes = [],
  bookmarkCount,
  activeStreak,
  onUpdateProfile,
  onNavigateToTab,
  onNavigateBack,
  onOpenBook,
  onRestartBook,
  onSaveBookReflection,
  highlightArchiveToken,
  onConsumeHighlightArchive,
  onBackupDownloaded,
  onShowToast,
}) => {
  const isProfileIncomplete = !profile.profileSetupCompleted;
  const [isEditing, setIsEditing] = useState(isProfileIncomplete);
  const [name, setName] = useState(profile.name || 'Reader');
  const [avatar, setAvatar] = useState(() => normalizeAvatarIconId(profile.avatarIcon));
  const [avatarSearch, setAvatarSearch] = useState('');
  const [bio, setBio] = useState(
    profile.bio || 'Exploring timeless literature, philosophy, and classical manuscripts.'
  );
  const [favoriteGenres, setFavoriteGenres] = useState<string[]>(
    (profile.favoriteGenres || ['Fiction & Literature', 'Philosophy', 'Dystopian', 'Self Growth']).slice(
      0,
      MAX_READING_INTERESTS
    )
  );
  const [newGenreInput, setNewGenreInput] = useState('');
  const [exportSuccess, setExportSuccess] = useState(false);

  // Sync local form state when profile prop updates outside edit mode
  useEffect(() => {
    if (!isEditing) {
      setName(profile.name || 'Reader');
      setAvatar(normalizeAvatarIconId(profile.avatarIcon));
      setAvatarSearch('');
      setBio(
        profile.bio || 'Exploring timeless literature, philosophy, and classical manuscripts.'
      );
      setFavoriteGenres(
        (profile.favoriteGenres || ['Fiction & Literature', 'Philosophy', 'Dystopian', 'Self Growth']).slice(
          0,
          MAX_READING_INTERESTS
        )
      );
    }
  }, [profile, isEditing]);

  const filteredAvatars = useMemo(() => {
    const q = avatarSearch.trim().toLowerCase();
    if (!q) return AVATAR_PRESETS;
    return AVATAR_PRESETS.filter(
      (preset) => preset.label.toLowerCase().includes(q) || preset.id.toLowerCase().includes(q)
    );
  }, [avatarSearch]);

  const selectedAvatarPreset = useMemo(() => getAvatarPreset(avatar), [avatar]);

  // Compute Reader Stats
  const totalSeconds = sessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0);
  const totalHours = (totalSeconds / 3600).toFixed(1);
  const totalPages = sessions.reduce((acc, s) => acc + (s.pagesRead || 0), 0);

  // Compute Streak (unified with 2m tracker & Streak Freeze when provided)
  const sessionDates = Array.from(
    new Set(sessions.map((s) => s.date || new Date(s.startTime).toISOString().split('T')[0]))
  );
  const streak =
    typeof activeStreak === 'number'
      ? activeStreak
      : sessionDates.length > 0
      ? Math.min(sessionDates.length, 7)
      : 0;

  // Lookup map for matching notes to books
  const bookMap = useMemo(() => {
    const map = new Map<string, Book>();
    books.forEach((b) => map.set(b.id, b));
    return map;
  }, [books]);

  // Finished & Ever-Completed Books (preserves Golden Star books even while actively re-reading!)
  const finishedBooks = useMemo(() => {
    return books
      .filter((b) => {
        const p = progressMap[b.id];
        return Boolean(
          p &&
            (p.percentage >= 100 ||
              p.isEverCompleted ||
              (p.completionCount || 0) > 0)
        );
      })
      .sort((a, b) => {
        const pA = progressMap[a.id];
        const pB = progressMap[b.id];
        const timeA = new Date(pA?.completedAt || pA?.updatedAt || a.addedAt).getTime();
        const timeB = new Date(pB?.completedAt || pB?.updatedAt || b.addedAt).getTime();
        return timeB - timeA;
      });
  }, [books, progressMap]);

  // Recent Quick Notes (most recent first, capped cleanly at 6)
  const recentNotes = useMemo(() => {
    return [...notes]
      .sort((a, b) => {
        const timeA = new Date(a.updatedAt || a.createdAt).getTime();
        const timeB = new Date(b.updatedAt || b.createdAt).getTime();
        return timeB - timeA;
      })
      .slice(0, 6);
  }, [notes]);

  const [archiveTab, setArchiveTab] = useState<'finished' | 'notes'>(() =>
    finishedBooks.length === 0 && notes.length > 0 ? 'notes' : 'finished'
  );
  const [editingReflectionBookId, setEditingReflectionBookId] = useState<string | null>(null);
  const [reflectionDraft, setReflectionDraft] = useState('');
  const [ratingDraft, setRatingDraft] = useState(5);
  const [archivePulsing, setArchivePulsing] = useState(false);

  // Scroll smoothly to Reading Archive & Reflections when routed from Statistics Completed card
  useEffect(() => {
    if (!highlightArchiveToken) return;
    setArchiveTab('finished');
    setArchivePulsing(true);
    const scrollTimer = window.setTimeout(() => {
      const el = document.getElementById('reading-archive-reflections');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 120);
    const clearTimer = window.setTimeout(() => {
      setArchivePulsing(false);
      onConsumeHighlightArchive?.();
    }, 2400);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightArchiveToken, onConsumeHighlightArchive]);

  const handleSaveProfile = () => {
    onUpdateProfile({
      profileId: profile.profileId,
      name: name.trim() || 'Reader',
      avatarIcon: avatar,
      bio: bio.trim(),
      favoriteGenres: favoriteGenres.slice(0, MAX_READING_INTERESTS),
      joinedDate: formatMemberSince(profile.createdAt, profile.joinedDate),
      createdAt: profile.createdAt || new Date().toISOString(),
      profileSetupCompleted: true,
    });
    setNewGenreInput('');
    setAvatarSearch('');
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setName(profile.name || 'Reader');
    setAvatar(normalizeAvatarIconId(profile.avatarIcon));
    setAvatarSearch('');
    setBio(
      profile.bio || 'Exploring timeless literature, philosophy, and classical manuscripts.'
    );
    setFavoriteGenres(
      (profile.favoriteGenres || ['Fiction & Literature', 'Philosophy', 'Dystopian', 'Self Growth']).slice(
        0,
        MAX_READING_INTERESTS
      )
    );
    setNewGenreInput('');
    setIsEditing(false);
  };

  const handleAddGenre = () => {
    const trimmed = newGenreInput.trim();
    if (!trimmed) return;
    if (favoriteGenres.length >= MAX_READING_INTERESTS) {
      onShowToast?.(
        'info',
        'Maximum Interests Reached',
        `You can select up to ${MAX_READING_INTERESTS} reading interests.`
      );
      return;
    }
    if (!favoriteGenres.some((g) => g.toLowerCase() === trimmed.toLowerCase())) {
      setFavoriteGenres([...favoriteGenres, trimmed]);
    }
    setNewGenreInput('');
  };

  const handleRemoveGenre = (genreToRemove: string) => {
    setFavoriteGenres(favoriteGenres.filter((g) => g !== genreToRemove));
  };

  const handleExportData = async () => {
    try {
      const result = await downloadReverieBackupV2();
      setExportSuccess(true);
      if (onBackupDownloaded) {
        onBackupDownloaded({
          fileName: result.fileName,
          destination: 'browser-download',
        });
      } else {
        onShowToast?.(
          'success',
          'Full Backup Exported',
          `Saved ${result.fileName} (${result.payload.summary.booksCount} books, ${result.payload.summary.streakDaysCount} streak days).`
        );
      }
      setTimeout(() => setExportSuccess(false), 3000);
    } catch (e) {
      console.error(e);
      onShowToast?.(
        'error',
        'Backup Export Failed',
        e instanceof Error ? e.message : 'Could not export full backup JSON.'
      );
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8 max-w-4xl mx-auto animate-in fade-in duration-300 font-sans-ui">
      {/* Native Top-Left Back Navigation + Page Header */}
      <div className="space-y-3 px-1">
        <div className="flex items-center">
          <AppBackButton
            label="Back"
            onClick={() => (onNavigateBack ? onNavigateBack() : onNavigateToTab('home'))}
          />
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-widest font-bold text-[#C2410C] dark:text-[#FB923C]">
            Personal Reverie
          </p>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#231A26] dark:text-[#F6F2FA] tracking-tight">
            Reader Profile
          </h1>
          <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] mt-0.5 font-medium">
            Your literary identity, Golden Star milestones, and personal reading archive.
          </p>
        </div>
      </div>

      {/* Incomplete Profile Setup Reminder */}
      {isProfileIncomplete && (
        <div className="rounded-2xl p-4 border border-rose-500/30 bg-rose-500/10 dark:bg-rose-500/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              className="mt-1.5 w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0 shadow-[0_0_8px_rgba(244,63,94,0.75)]"
            />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[#231A26] dark:text-[#F6F2FA]">
                Finish setting up your Reader Profile
              </p>
              <p className="text-[11px] sm:text-xs text-[#5E5163] dark:text-[#C5BAD1] mt-0.5 leading-relaxed">
                Pick your name, avatar, and reading interests below, then tap <strong>Save</strong> to clear this reminder dot.
              </p>
            </div>
          </div>
          {!isEditing && (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="px-4 py-2 rounded-xl glass-button-primary text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Complete Profile
            </button>
          )}
        </div>
      )}

      {/* SECTION 1: Dedicated Profile Card */}
      <section
        aria-label="Profile Card"
        className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm border border-white/60 dark:border-white/10 space-y-6"
      >
        {/* Profile Card Header Bar — Dedicated Non-Overlapping Row for Label & Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/60 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8] leading-tight">
                Profile Card
              </h2>
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium truncate">
                Member since {formatMemberSince(profile.createdAt, profile.joinedDate)}
              </p>
              {profile.profileId && (
                <p
                  className="text-[10px] text-[#7a6b5b] dark:text-[#9c9285] font-mono flex items-center gap-1 mt-0.5"
                  title={`Local device profile ID: ${profile.profileId}`}
                >
                  <Fingerprint className="w-3 h-3 text-[#b45309] dark:text-amber-400 shrink-0" />
                  <span>Local ID: {formatProfileIdShort(profile.profileId)}</span>
                </p>
              )}
            </div>
          </div>

          {/* Profile Card Action Controls (Separated from User Info) */}
          <div className="flex items-center gap-2 shrink-0">
            {isEditing ? (
              <>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] text-xs font-bold transition-all active:scale-95 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveProfile}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Changes</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-2xl glass-pill text-[#2c241d] dark:text-[#f4efe8] text-xs font-bold transition-all shadow-xs hover:border-amber-500/40 active:scale-95 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                <span>Edit Profile</span>
              </button>
            )}
          </div>
        </div>

        {/* User Information Area */}
        <div className="flex flex-col md:flex-row items-center md:items-start gap-6">
          {/* Avatar Portrait */}
          <div className="relative shrink-0">
            <div className="w-24 h-24 rounded-2xl bg-amber-500/12 dark:bg-white/[0.08] border-2 border-amber-500/35 flex items-center justify-center p-2.5 shadow-md select-none overflow-hidden">
              <ProfileAvatarIcon
                iconKey={avatar}
                className="w-full h-full drop-shadow-[0_3px_8px_rgba(32,24,16,0.18)] dark:drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]"
              />
            </div>
            {isEditing && (
              <div className="absolute -bottom-2 -right-2 bg-[#b45309] text-white p-1.5 rounded-full shadow-md">
                <Edit3 className="w-3 h-3" />
              </div>
            )}
          </div>

          {/* Identity Information / Edit Form */}
          <div className="flex-1 min-w-0 text-center md:text-left space-y-3 w-full">
            {isEditing ? (
              <div className="space-y-4 text-left">
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b]">
                        Choose Avatar
                      </span>
                      <span className="text-[11px] font-semibold text-[#92400e] dark:text-amber-300 truncate">
                        · {selectedAvatarPreset.label} ({AVATAR_PRESETS.length})
                      </span>
                    </div>

                    {/* Compact animal filter */}
                    <div className="relative w-full sm:w-48">
                      <Search
                        aria-hidden="true"
                        className="w-3.5 h-3.5 text-[#7a6b5b] dark:text-[#9c9285] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      />
                      <input
                        type="text"
                        value={avatarSearch}
                        onChange={(e) => setAvatarSearch(e.target.value)}
                        placeholder="Find animal..."
                        aria-label="Filter animal avatars"
                        className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-xs rounded-xl pl-8 pr-7 py-1.5 outline-none"
                      />
                      {avatarSearch && (
                        <button
                          type="button"
                          onClick={() => setAvatarSearch('')}
                          aria-label="Clear avatar search"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7a6b5b] hover:text-[#2c241d] dark:hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Responsive scrollable grid of all 54 animal companions */}
                  <div className="rounded-2xl surface-inset p-2.5 max-h-[218px] sm:max-h-[244px] overflow-y-auto custom-scrollbar">
                    {filteredAvatars.length > 0 ? (
                      <div className="grid grid-cols-5 xs:grid-cols-6 sm:grid-cols-9 gap-1.5 sm:gap-2">
                        {filteredAvatars.map((preset) => {
                          const isSelected = avatar === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setAvatar(preset.id)}
                              aria-label={preset.label}
                              aria-pressed={isSelected}
                              title={preset.label}
                              className={`relative aspect-square min-h-[44px] rounded-xl p-1.5 flex items-center justify-center transition-transform duration-150 cursor-pointer ${
                                isSelected
                                  ? 'bg-amber-500/20 dark:bg-amber-400/20 ring-2 ring-amber-500 dark:ring-amber-400 scale-[1.04] shadow-xs'
                                  : 'bg-white/55 dark:bg-white/[0.04] hover:bg-white/90 dark:hover:bg-white/[0.1] hover:scale-105'
                              }`}
                            >
                              <img
                                src={preset.src}
                                alt={preset.label}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-contain select-none pointer-events-none"
                              />
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-6 text-center space-y-1.5">
                        <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b]">
                          No animal matching &ldquo;{avatarSearch}&rdquo;.
                        </p>
                        <button
                          type="button"
                          onClick={() => setAvatarSearch('')}
                          className="text-xs font-bold text-[#b45309] dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          Show all 54 avatars
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label htmlFor="profile-reader-name" className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b] block mb-1">
                    Reader Name
                  </label>
                  <input
                    id="profile-reader-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-xl px-3 py-2.5 sm:py-2 outline-none font-bold"
                  />
                </div>

                <div>
                  <label htmlFor="profile-bio" className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b] block mb-1">
                    Bio & Philosophy
                  </label>
                  <textarea
                    id="profile-bio"
                    rows={2}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-xl p-3 outline-none leading-relaxed"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label htmlFor="profile-add-genre" className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b]">
                      Reading Interests
                    </label>
                    <span className="text-[11px] font-bold text-[#92400e] dark:text-amber-300 tabular-nums">
                      {favoriteGenres.length}/{MAX_READING_INTERESTS} max
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {favoriteGenres.map((g) => (
                      <span
                        key={g}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-xl surface-inset text-[#6b5d4d] dark:text-[#c4bbb0] text-xs sm:text-[11px] font-semibold"
                      >
                        <span>{g}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveGenre(g)}
                          aria-label={`Remove ${g}`}
                          className="relative inline-flex items-center justify-center p-1 -mr-1 text-[#6b5d4d] dark:text-[#b3a99b] hover:text-red-500 transition-colors cursor-pointer after:content-[''] after:absolute after:-inset-2"
                          title={`Remove ${g}`}
                        >
                          <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      id="profile-add-genre"
                      type="text"
                      value={newGenreInput}
                      disabled={favoriteGenres.length >= MAX_READING_INTERESTS}
                      onChange={(e) => setNewGenreInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddGenre();
                        }
                      }}
                      placeholder={
                        favoriteGenres.length >= MAX_READING_INTERESTS
                          ? `Limit of ${MAX_READING_INTERESTS} interests reached`
                          : 'Add interest (e.g. Poetry, History)'
                      }
                      className="flex-1 apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-xl px-3 py-2.5 sm:py-2 outline-none disabled:opacity-60"
                    />
                    <button
                      type="button"
                      disabled={favoriteGenres.length >= MAX_READING_INTERESTS || !newGenreInput.trim()}
                      onClick={handleAddGenre}
                      className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5">
                  <h3 className="font-display font-bold text-2xl text-[#2c241d] dark:text-[#f4efe8] break-words">
                    {name}
                  </h3>
                </div>

                <p className="text-xs sm:text-sm text-[#6b5d4d] dark:text-[#c4bbb0] max-w-2xl leading-relaxed font-medium mx-auto md:mx-0">
                  {bio}
                </p>

                {favoriteGenres.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 pt-1">
                    <span className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b] mr-0.5">
                      Interests:
                    </span>
                    {favoriteGenres.map((g) => (
                      <span
                        key={g}
                        className="px-2.5 py-1 rounded-xl surface-inset text-[#6b5d4d] dark:text-[#c4bbb0] text-[11px] font-semibold"
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* 4 Telemetry Highlights */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/60 dark:border-white/10">
          <div className="p-3.5 rounded-2xl surface-inset text-center">
            <span className="text-[11px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] font-bold block">
              Reading Hours
            </span>
            <span className="font-display font-bold text-xl text-[#2c241d] dark:text-[#f4efe8] mt-0.5 block tabular-nums">
              {totalHours}h
            </span>
          </div>

          <div className="p-3.5 rounded-2xl surface-inset text-center">
            <span className="text-[11px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] font-bold block">
              Pages Flipped
            </span>
            <span className="font-display font-bold text-xl text-[#2c241d] dark:text-[#f4efe8] mt-0.5 block tabular-nums">
              {totalPages}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl surface-inset text-center">
            <span className="text-[11px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] font-bold block">
              Books In Library
            </span>
            <span className="font-display font-bold text-xl text-[#2c241d] dark:text-[#f4efe8] mt-0.5 block tabular-nums">
              {books.length}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl surface-inset text-center">
            <span className="text-[11px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#b3a99b] font-bold block">
              Reading Streak
            </span>
            <span className="font-display font-bold text-xl text-[#c2410c] dark:text-orange-400 mt-0.5 flex items-center justify-center gap-1 tabular-nums">
              <Flame className="w-4 h-4 fill-current" /> {streak}d
            </span>
          </div>
        </div>
      </section>

      {/* SECTION 2: Reading Archive & Reflections (Golden Star + Re-Read Tracker) */}
      <section
        id="reading-archive-reflections"
        aria-label="Reading Archive and Reflections"
        className={`apple-glass rounded-3xl p-5 sm:p-7 shadow-sm border space-y-5 scroll-mt-24 transition-all duration-500 ${
          archivePulsing
            ? 'border-amber-400 ring-2 ring-amber-400/50 shadow-[0_0_28px_rgba(251,191,36,0.28)]'
            : 'border-white/60 dark:border-white/10'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 pb-4 border-b border-black/5 dark:border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-[#C2410C] dark:text-[#FB923C] flex items-center justify-center shrink-0">
              {archiveTab === 'finished' ? (
                <Star className="w-4.5 h-4.5 fill-amber-400 text-amber-500" />
              ) : (
                <StickyNote className="w-4.5 h-4.5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base text-[#231A26] dark:text-[#F6F2FA] leading-tight">
                Reading Archive & Reflections
              </h2>
              <p className="text-[11px] text-[#5E5163] dark:text-[#B5A9C4] font-medium mt-0.5">
                Golden Star finished books, re-read history, and personal reflections.
              </p>
            </div>
          </div>

          {/* Segmented Switcher */}
          <div className="flex items-center gap-1 p-1 bg-[#231A26]/6 dark:bg-white/10 rounded-2xl self-start sm:self-auto shrink-0">
            <button
              type="button"
              aria-pressed={archiveTab === 'finished'}
              onClick={() => setArchiveTab('finished')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all tabular-nums whitespace-nowrap cursor-pointer ${
                archiveTab === 'finished'
                  ? 'bg-white dark:bg-[#221C30] text-[#C2410C] dark:text-[#FB923C] shadow-sm'
                  : 'text-[#5E5163] dark:text-[#B5A9C4] hover:text-[#231A26] dark:hover:text-[#F6F2FA]'
              }`}
            >
              Finished ({finishedBooks.length})
            </button>
            <button
              type="button"
              aria-pressed={archiveTab === 'notes'}
              onClick={() => setArchiveTab('notes')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all tabular-nums whitespace-nowrap cursor-pointer ${
                archiveTab === 'notes'
                  ? 'bg-white dark:bg-[#221C30] text-[#C2410C] dark:text-[#FB923C] shadow-sm'
                  : 'text-[#5E5163] dark:text-[#B5A9C4] hover:text-[#231A26] dark:hover:text-[#F6F2FA]'
              }`}
            >
              Recent Notes ({notes.length})
            </button>
          </div>
        </div>

        {archiveTab === 'finished' ? (
          finishedBooks.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {finishedBooks.map((book) => {
                const prog = progressMap[book.id];
                const finishedIso = prog?.completedAt || prog?.updatedAt;
                const finishedDate = finishedIso
                  ? new Date(finishedIso).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })
                  : null;
                const totalBookPages = prog?.totalPages || book.pageCount;
                const completionCount = Math.max(1, prog?.completionCount || 1);
                const isRereading = Boolean(
                  prog?.isRereading || ((prog?.percentage || 0) > 0 && (prog?.percentage || 0) < 100)
                );
                const isEditingRefl = editingReflectionBookId === book.id;

                return (
                  <div
                    key={book.id}
                    className="p-4 rounded-2xl surface-inset border border-[#231A26]/8 dark:border-white/10 hover:border-amber-400/45 transition-all space-y-3"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenBook?.(book)}
                      className="w-full text-left flex items-center gap-3.5 group cursor-pointer"
                    >
                      <div className="relative w-13 h-20 rounded-xl bg-[#2D2A26] dark:bg-[#141418] overflow-hidden shrink-0 border border-black/10 dark:border-white/10 shadow-sm flex items-center justify-center">
                        {book.coverUrl ? (
                          <img
                            src={book.coverUrl}
                            alt={book.displayTitle}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <BookOpen className="w-5 h-5 text-amber-400" />
                        )}
                        {/* Golden Star Corner Badge */}
                        <span
                          title={completionCount > 1 ? `Finished ${completionCount} times` : 'Golden Star — Finished'}
                          className="absolute top-1 right-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-gradient-to-br from-amber-300 via-yellow-400 to-amber-500 text-[#2c1a04] text-[10px] font-extrabold shadow-md tabular-nums"
                        >
                          <Star className="w-2.5 h-2.5 fill-[#2c1a04] shrink-0" />
                          {completionCount > 1 && <span>×{completionCount}</span>}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h3 className="font-display font-bold text-sm text-[#231A26] dark:text-[#F6F2FA] truncate group-hover:text-[#C2410C] dark:group-hover:text-[#FB923C] transition-colors">
                            {book.displayTitle}
                          </h3>
                        </div>
                        <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] truncate font-medium">
                          {book.author || 'Unknown Author'}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold pt-0.5">
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                            <Sparkles className="w-3 h-3" />
                            {completionCount > 1 ? `Read ${completionCount}×` : 'Golden Star'}
                          </span>
                          {isRereading && (
                            <span className="text-[#6D28D9] dark:text-[#C084FC] tabular-nums">
                              · Re-reading ({prog?.percentage || 0}%)
                            </span>
                          )}
                          {totalBookPages && (
                            <span className="text-[#5E5163] dark:text-[#B5A9C4] tabular-nums">
                              · {totalBookPages}p
                            </span>
                          )}
                          {finishedDate && (
                            <span className="text-[#5E5163] dark:text-[#B5A9C4]">
                              · {finishedDate}
                            </span>
                          )}
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#5E5163] dark:text-[#B5A9C4] group-hover:translate-x-0.5 group-hover:text-[#C2410C] dark:group-hover:text-[#FB923C] transition-all shrink-0" />
                    </button>

                    {/* Existing reflection preview */}
                    {!isEditingRefl && (prog?.reflectionNote || prog?.reflectionRating) && (
                      <div className="p-2.5 rounded-xl bg-white/60 dark:bg-[#171321]/70 border border-[#231A26]/6 dark:border-white/8 space-y-1">
                        {prog.reflectionRating ? (
                          <div className="flex items-center gap-0.5">
                            {Array.from({ length: 5 }).map((_, i) => (
                              <Star
                                key={i}
                                className={`w-3 h-3 ${
                                  i < (prog.reflectionRating || 0)
                                    ? 'fill-amber-400 text-amber-500'
                                    : 'text-[#5E5163]/35 dark:text-[#B5A9C4]/25'
                                }`}
                              />
                            ))}
                          </div>
                        ) : null}
                        {prog.reflectionNote && (
                          <p className="editorial-quote text-xs font-serif text-[#231A26] dark:text-[#E5DCEB] leading-relaxed line-clamp-3">
                            &ldquo;{prog.reflectionNote}&rdquo;
                          </p>
                        )}
                      </div>
                    )}

                    {/* Inline reflection editor */}
                    {isEditingRefl && (
                      <div className="space-y-2.5 p-3 rounded-xl bg-white/85 dark:bg-[#171321] border border-amber-400/40">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-[#231A26] dark:text-[#F6F2FA]">
                            Your Rating
                          </span>
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((starVal) => (
                              <button
                                key={starVal}
                                type="button"
                                onClick={() => setRatingDraft(starVal)}
                                aria-label={`Rate ${starVal} stars`}
                                className="p-0.5 cursor-pointer"
                              >
                                <Star
                                  className={`w-4 h-4 transition-colors ${
                                    starVal <= ratingDraft
                                      ? 'fill-amber-400 text-amber-500'
                                      : 'text-[#5E5163]/35 dark:text-[#B5A9C4]/30'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                        <textarea
                          rows={2}
                          value={reflectionDraft}
                          onChange={(e) => setReflectionDraft(e.target.value)}
                          placeholder="What stayed with you from this book?"
                          className="w-full rounded-lg bg-[#FAF6F2] dark:bg-[#221C30] border border-[#231A26]/10 dark:border-white/10 p-2 text-xs text-[#231A26] dark:text-[#F6F2FA] outline-none focus:ring-2 focus:ring-[#C2410C]/40 dark:focus:ring-[#FB923C]/40"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingReflectionBookId(null)}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[#5E5163] dark:text-[#B5A9C4] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSaveBookReflection?.(book.id, reflectionDraft.trim(), ratingDraft);
                              setEditingReflectionBookId(null);
                            }}
                            className="px-3 py-1 rounded-lg text-xs font-bold bg-[#C2410C] dark:bg-[#FB923C] text-white dark:text-[#171321] cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Action strip: Reflection + Re-read */}
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#231A26]/8 dark:border-white/8">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingReflectionBookId(book.id);
                          setReflectionDraft(prog?.reflectionNote || '');
                          setRatingDraft(prog?.reflectionRating || 5);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-[#6D28D9] dark:text-[#C084FC] hover:bg-[#6D28D9]/10 dark:hover:bg-[#C084FC]/14 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>{prog?.reflectionNote ? 'Edit Reflection' : 'Add Reflection'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (onRestartBook) {
                            onRestartBook(book);
                          } else {
                            onOpenBook?.(book, 1);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#0F766E]/10 dark:hover:bg-[#2DD4BF]/14 transition-colors whitespace-nowrap cursor-pointer"
                        title="Start a fresh re-read from page 1 while keeping your Golden Star"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{isRereading ? 'Resume Re-read' : 'Read Again'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-8 px-4 rounded-2xl surface-inset text-center space-y-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/10 text-[#b45309] dark:text-amber-400 flex items-center justify-center mx-auto">
                <BookCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1 max-w-sm mx-auto">
                <h3 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                  No completed books yet
                </h3>
                <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed">
                  Books you finish reading to 100% will appear here with their page count and completion date.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateToTab('library')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-all cursor-pointer"
              >
                <span>Browse Library</span>
                <ChevronRight className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
              </button>
            </div>
          )
        ) : recentNotes.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {recentNotes.map((note) => {
              const sourceBook = bookMap.get(note.bookId);
              const noteDate = new Date(note.updatedAt || note.createdAt).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
              });

              return (
                <button
                  key={note.id}
                  type="button"
                  disabled={!sourceBook}
                  onClick={() => sourceBook && onOpenBook?.(sourceBook, note.pageNumber)}
                  className="w-full text-left p-4 rounded-2xl apple-glass-frosted border border-white/60 dark:border-white/10 hover:border-amber-500/40 disabled:opacity-75 disabled:cursor-default transition-all flex flex-col justify-between gap-2.5 group cursor-pointer active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-xs font-bold text-[#b45309] dark:text-amber-400 truncate">
                      {sourceBook?.displayTitle || 'Removed Book'}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg surface-inset text-[#6b5d4d] dark:text-[#b3a99b] tabular-nums shrink-0">
                      Page {note.pageNumber}
                    </span>
                  </div>

                  <p className="editorial-quote text-xs sm:text-[13px] font-serif text-[#2c241d] dark:text-[#f4efe8] line-clamp-3 leading-relaxed">
                    “{note.content}”
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] pt-1 border-t border-black/5 dark:border-white/10 w-full">
                    <span>Saved {noteDate}</span>
                    {sourceBook && (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#b45309] dark:text-amber-400 group-hover:translate-x-0.5 transition-transform">
                        Open page <ChevronRight className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="py-8 px-4 rounded-2xl surface-inset text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/10 text-[#b45309] dark:text-amber-400 flex items-center justify-center mx-auto">
              <StickyNote className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-sm mx-auto">
              <h3 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                No quick notes saved yet
              </h3>
              <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed">
                Open any book in the Reading Room and save a Quick Note on a page to revisit your reflections here.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToTab('library')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 transition-all cursor-pointer"
            >
              <span>Open a Book</span>
              <ChevronRight className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
            </button>
          </div>
        )}
      </section>

      {/* SECTION 4: On-Device Storage Architecture & Backup Section */}
      <section className="apple-glass rounded-3xl p-5 sm:p-7 shadow-sm border border-white/60 dark:border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            <h2 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8]">
              Offline-First Local Storage Engine
            </h2>
          </div>
          <span className="text-[11px] uppercase tracking-wider font-bold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 flex items-center gap-1 border border-emerald-500/20">
            <ShieldCheck className="w-3.5 h-3.5" /> 100% Local on Device
          </span>
        </div>

        <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed font-medium">
          REVERIE uses an isolated IndexedDB + local device storage architecture. Every book binary, page marker, reading timer log, and user profile data is securely stored inside your browser/device for lightning-fast loading with zero server latency.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-2xl surface-inset">
          <div>
            <span className="text-[11px] uppercase font-bold text-[#6b5d4d] dark:text-[#b3a99b]">Indexed Books</span>
            <p className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8] mt-0.5 tabular-nums">{books.length} Books</p>
          </div>
          <div>
            <span className="text-[11px] uppercase font-bold text-[#6b5d4d] dark:text-[#b3a99b]">Bookmarks & Markers</span>
            <p className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8] mt-0.5 tabular-nums">{bookmarkCount} Markers</p>
          </div>
          <div>
            <span className="text-[11px] uppercase font-bold text-[#6b5d4d] dark:text-[#b3a99b]">Telemetry Records</span>
            <p className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8] mt-0.5 tabular-nums">{sessions.length} Sessions Logged</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportData}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export Full Backup (JSON)</span>
            </button>
            {exportSuccess && (
              <span className="text-xs text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1">
                <Check className="w-4 h-4" /> Export downloaded
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigateToTab('stats')}
            className="text-xs font-bold text-[#b45309] dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
          >
            View Detailed Reading Analytics →
          </button>
        </div>
      </section>
    </div>
  );
};
