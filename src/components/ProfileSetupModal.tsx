import React, { useState, useMemo, useEffect } from 'react';
import { User, Search, Plus, X, Check, Sparkles } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { MAX_READING_INTERESTS, UserProfile } from '../types';
import {
  AVATAR_PRESETS,
  getAvatarPreset,
  normalizeAvatarIconId,
  ProfileAvatarIcon,
} from './ProfileAvatarIcon';

const SUGGESTED_INTERESTS = [
  'Fiction & Literature',
  'Philosophy',
  'Classic Novels',
  'History',
  'Poetry',
  'Psychology',
  'Sci-Fi & Fantasy',
  'Self Growth',
  'Biography',
  'Mystery',
  'Essays',
  'Science',
] as const;

interface ProfileSetupModalProps {
  isOpen: boolean;
  existingProfile?: UserProfile;
  onComplete: (profile: UserProfile) => Promise<void> | void;
  onSkip: () => Promise<void> | void;
}

export const ProfileSetupModal: React.FC<ProfileSetupModalProps> = ({
  isOpen,
  existingProfile,
  onComplete,
  onSkip,
}) => {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(() =>
    normalizeAvatarIconId(existingProfile?.avatarIcon || 'owl')
  );
  const [avatarSearch, setAvatarSearch] = useState('');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [customInterest, setCustomInterest] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [interestNotice, setInterestNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const initialName =
        existingProfile?.name &&
        existingProfile.name !== 'Reader' &&
        existingProfile.name !== 'Abhishek'
          ? existingProfile.name
          : '';
      setName(initialName);
      setAvatar(normalizeAvatarIconId(existingProfile?.avatarIcon || 'owl'));
      setAvatarSearch('');
      setBio('');
      setInterests([]);
      setCustomInterest('');
      setNameError(null);
      setInterestNotice(null);
      setIsSubmitting(false);
    }
  }, [isOpen, existingProfile]);

  const filteredAvatars = useMemo(() => {
    const q = avatarSearch.trim().toLowerCase();
    if (!q) return AVATAR_PRESETS;
    return AVATAR_PRESETS.filter(
      (preset) => preset.label.toLowerCase().includes(q) || preset.id.toLowerCase().includes(q)
    );
  }, [avatarSearch]);

  const selectedPreset = useMemo(() => getAvatarPreset(avatar), [avatar]);
  const selectedPresetIndex = useMemo(() => {
    const idx = AVATAR_PRESETS.findIndex((p) => p.id === selectedPreset.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [selectedPreset.id]);

  const toggleSuggestedInterest = (label: string) => {
    setInterestNotice(null);
    const exists = interests.some((item) => item.toLowerCase() === label.toLowerCase());
    if (exists) {
      setInterests((prev) => prev.filter((item) => item.toLowerCase() !== label.toLowerCase()));
      return;
    }
    if (interests.length >= MAX_READING_INTERESTS) {
      setInterestNotice(`You can choose up to ${MAX_READING_INTERESTS} reading interests.`);
      return;
    }
    setInterests((prev) => [...prev, label]);
  };

  const handleAddCustomInterest = () => {
    const trimmed = customInterest.trim();
    if (!trimmed) return;
    setInterestNotice(null);
    if (interests.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setCustomInterest('');
      return;
    }
    if (interests.length >= MAX_READING_INTERESTS) {
      setInterestNotice(`Maximum of ${MAX_READING_INTERESTS} reading interests reached.`);
      return;
    }
    setInterests((prev) => [...prev, trimmed.slice(0, 40)]);
    setCustomInterest('');
  };

  const handleRemoveInterest = (label: string) => {
    setInterestNotice(null);
    setInterests((prev) => prev.filter((item) => item !== label));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim();
    if (!cleanedName) {
      setNameError('Please enter your reader name to personalize your library.');
      return;
    }

    setIsSubmitting(true);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const effectiveCreatedAt = existingProfile?.createdAt || nowIso;
      const parsedCreated = new Date(effectiveCreatedAt);
      const joinedLabel = (!Number.isNaN(parsedCreated.getTime()) ? parsedCreated : now).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      });

      await onComplete({
        profileId: existingProfile?.profileId,
        name: cleanedName,
        avatarIcon: avatar,
        bio:
          bio.trim() ||
          'Exploring timeless literature, personal notes, and quiet moments inside REVERIE.',
        favoriteGenres: interests.slice(0, MAX_READING_INTERESTS),
        joinedDate: joinedLabel,
        createdAt: effectiveCreatedAt,
        profileSetupCompleted: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onSkip}
      disableEscape={isSubmitting}
      closeOnBackdrop={false}
      ariaLabelledBy="profile-setup-modal-title"
      panelClassName="apple-glass-frosted rounded-3xl max-w-xl w-full p-5 sm:p-7 space-y-5 shadow-2xl border border-white/60 dark:border-white/10 text-[#2c241d] dark:text-[#f4efe8] my-auto max-h-[92dvh] overflow-y-auto custom-scrollbar"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/20">
            <User className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2
              id="profile-setup-modal-title"
              className="font-display font-bold text-lg sm:text-xl leading-tight"
            >
              Set Up Your Reader Profile
            </h2>
            <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
              Set up your Reader Profile so we can keep your books, notes, streaks, and reading progress saved safely.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Selected Avatar Preview + Reader Name */}
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 p-4 rounded-2xl surface-inset">
          <div className="w-20 h-20 rounded-2xl bg-amber-500/12 dark:bg-white/[0.07] border-2 border-amber-500/35 flex items-center justify-center p-2 shadow-sm shrink-0">
            <ProfileAvatarIcon iconKey={avatar} className="w-full h-full" />
          </div>

          <div className="flex-1 w-full min-w-0 space-y-1.5">
            <label
              htmlFor="setup-reader-name"
              className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b] block"
            >
              Reader Name <span className="text-amber-600 dark:text-amber-400">*</span>
            </label>
            <input
              id="setup-reader-name"
              type="text"
              maxLength={48}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder="Enter your name"
              className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-xl px-3.5 py-2.5 outline-none font-bold"
            />
            {nameError ? (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {nameError}
              </p>
            ) : (
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
                Companion: {selectedPreset.label} · Avatar {selectedPresetIndex} of {AVATAR_PRESETS.length}
              </p>
            )}
          </div>
        </div>

        {/* Avatar Picker (1 out of 54) */}
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b]">
              Choose Avatar ({AVATAR_PRESETS.length} companions)
            </span>

            <div className="relative w-full sm:w-48">
              <Search
                aria-hidden="true"
                className="w-3.5 h-3.5 text-[#7a6b5b] dark:text-[#9c9285] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="text"
                value={avatarSearch}
                onChange={(e) => setAvatarSearch(e.target.value)}
                placeholder="Search companion..."
                aria-label="Search 54 avatars"
                className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-xs rounded-xl pl-8 pr-7 py-2 sm:py-1.5 outline-none"
              />
              {avatarSearch && (
                <button
                  type="button"
                  onClick={() => setAvatarSearch('')}
                  aria-label="Clear avatar filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7a6b5b] hover:text-[#2c241d] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl surface-inset p-2.5 max-h-[192px] sm:max-h-[214px] overflow-y-auto custom-scrollbar">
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
              <div className="py-5 text-center space-y-1.5">
                <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b]">
                  No companion matching &ldquo;{avatarSearch}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setAvatarSearch('')}
                  className="text-xs font-bold text-[#b45309] dark:text-amber-400 hover:underline cursor-pointer"
                >
                  Show all {AVATAR_PRESETS.length} avatars
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Bio & Philosophy */}
        <div>
          <label
            htmlFor="setup-reader-bio"
            className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b] block mb-1.5"
          >
            Bio &amp; Philosophy
          </label>
          <textarea
            id="setup-reader-bio"
            rows={2}
            maxLength={240}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Share what draws you to books or your personal reading philosophy..."
            className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-xl p-3 outline-none leading-relaxed"
          />
        </div>

        {/* Reading Interests (max 7) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="setup-custom-interest"
              className="text-[11px] uppercase tracking-wider font-bold text-[#6b5d4d] dark:text-[#b3a99b]"
            >
              Reading Interests
            </label>
            <span className="text-[11px] font-bold text-[#92400e] dark:text-amber-300 tabular-nums">
              {interests.length} / {MAX_READING_INTERESTS} selected
            </span>
          </div>

          {interests.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {interests.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[#92400e] dark:text-amber-300 text-xs font-semibold"
                >
                  <span>{item}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveInterest(item)}
                    aria-label={`Remove ${item}`}
                    className="p-0.5 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Quick-pick suggestions */}
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_INTERESTS.map((topic) => {
              const selected = interests.some(
                (item) => item.toLowerCase() === topic.toLowerCase()
              );
              const atLimit = interests.length >= MAX_READING_INTERESTS && !selected;
              return (
                <button
                  key={topic}
                  type="button"
                  disabled={atLimit}
                  onClick={() => toggleSuggestedInterest(topic)}
                  aria-pressed={selected}
                  className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-semibold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1 ${
                    selected
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8]'
                  }`}
                >
                  {selected && <Check className="w-3 h-3 shrink-0" />}
                  <span>{topic}</span>
                </button>
              );
            })}
          </div>

          {/* Custom interest entry */}
          <div className="flex gap-2">
            <input
              id="setup-custom-interest"
              type="text"
              maxLength={40}
              disabled={interests.length >= MAX_READING_INTERESTS}
              value={customInterest}
              onChange={(e) => {
                setCustomInterest(e.target.value);
                if (interestNotice) setInterestNotice(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomInterest();
                }
              }}
              placeholder={
                interests.length >= MAX_READING_INTERESTS
                  ? `Limit of ${MAX_READING_INTERESTS} interests reached`
                  : 'Or type a custom interest...'
              }
              className="flex-1 apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-xl px-3 py-2 outline-none disabled:opacity-60"
            />
            <button
              type="button"
              disabled={interests.length >= MAX_READING_INTERESTS || !customInterest.trim()}
              onClick={handleAddCustomInterest}
              className="min-h-[42px] sm:min-h-[38px] px-3.5 py-2 rounded-xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
              <span>Add</span>
            </button>
          </div>

          {interestNotice && (
            <p className="text-[11px] font-semibold text-[#92400e] dark:text-amber-300">
              {interestNotice}
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-white/40 dark:border-white/10">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onSkip}
            className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8] transition-colors cursor-pointer disabled:opacity-50"
          >
            Set Up Later
          </button>

          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-[44px] sm:min-h-[40px] px-6 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{isSubmitting ? 'Saving Profile...' : 'Save & Continue'}</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
};
