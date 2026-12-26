import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import gsap from 'gsap';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  CheckCircle2,
  Flame,
  FolderHeart,
  Maximize2,
  ShieldCheck,
  Sparkles,
  Star,
  Upload,
  X,
  FileText,
  Layers,
  Loader2,
} from 'lucide-react';
import type { VantaEffectInstance } from 'vanta/dist/vanta.fog.min';
import type { Book } from '../types';

export const ONBOARDING_TUTORIAL_STORAGE_KEY = 'reverie_onboarding_tutorial_v1_done';

interface OnboardingTutorialModalProps {
  isOpen: boolean;
  readerName?: string;
  isDarkMode: boolean;
  mainLibraryName?: string;
  onImportFirstBook?: (file: File) => Promise<{ count: number; lastBook?: Book }>;
  onOpenBook?: (book: Book) => void;
  onComplete: () => Promise<void> | void;
  onSkip: () => Promise<void> | void;
}

const TOTAL_STEPS = 5;
const FINAL_STEP_INDEX = TOTAL_STEPS - 1;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getCleanReaderName(rawName?: string): string | null {
  const trimmed = rawName?.trim();
  if (!trimmed) return null;
  const lowered = trimmed.toLowerCase();
  if (lowered === 'reader' || lowered === 'user' || lowered === 'guest') {
    return null;
  }
  return trimmed.split(/\s+/)[0];
}

const INTERACTIVE_FEATURES = [
  {
    id: 'flipbook',
    label: 'Flipbook',
    icon: BookOpen,
    tip: 'Turn pages in 3D just like a printed hardcover, or switch to Scroll & Text anytime.',
    accent: 'text-[#C2410C] dark:text-[#FB923C]',
  },
  {
    id: 'fullscreen',
    label: 'Full Screen',
    icon: Maximize2,
    tip: 'Tap the expand button inside the Reading Room to hide every bar and focus purely on the page.',
    accent: 'text-[#6D28D9] dark:text-[#C084FC]',
  },
  {
    id: 'bookmark',
    label: 'Bookmarks',
    icon: Bookmark,
    tip: 'Pin favorite quotes and jump right back to exact pages whenever you return.',
    accent: 'text-[#0F766E] dark:text-[#2DD4BF]',
  },
  {
    id: 'streak',
    label: '2m Streak',
    icon: Flame,
    tip: 'Just 2 quiet minutes a day keeps your streak glowing and unlocks weekend freeze spins.',
    accent: 'text-[#C2410C] dark:text-[#FB923C]',
  },
  {
    id: 'star',
    label: 'Golden Star',
    icon: Star,
    tip: 'Finish a book to earn a permanent Golden Star—even when you re-read it later.',
    accent: 'text-amber-600 dark:text-amber-300',
  },
] as const;

export const OnboardingTutorialModal: React.FC<OnboardingTutorialModalProps> = ({
  isOpen,
  readerName,
  isDarkMode,
  mainLibraryName = 'Main Library',
  onImportFirstBook,
  onOpenBook,
  onComplete,
  onSkip,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [isFinishing, setIsFinishing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedBook, setUploadedBook] = useState<Book | null>(null);
  const [activeFeatureId, setActiveFeatureId] = useState<string>('flipbook');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stepContainerRef = useRef<HTMLDivElement | null>(null);
  const finaleContentRef = useRef<HTMLDivElement | null>(null);
  const vantaContainerRef = useRef<HTMLDivElement | null>(null);
  const vantaEffectRef = useRef<VantaEffectInstance | null>(null);

  const isFinaleStep = stepIndex === FINAL_STEP_INDEX;
  const friendlyName = useMemo(() => getCleanReaderName(readerName), [readerName]);
  const selectedFeature = useMemo(
    () => INTERACTIVE_FEATURES.find((f) => f.id === activeFeatureId) || INTERACTIVE_FEATURES[0],
    [activeFeatureId]
  );

  // Reset cleanly on open
  useEffect(() => {
    if (isOpen) {
      setStepIndex(0);
      setIsFinishing(false);
      setIsUploading(false);
      setUploadError(null);
      setUploadedBook(null);
      setActiveFeatureId('flipbook');
    }
  }, [isOpen]);

  // Lock page scroll while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const handleFinish = useCallback(
    async (openUploadedAfter = false) => {
      if (isFinishing) return;
      setIsFinishing(true);
      try {
        await onComplete();
        if (openUploadedAfter && uploadedBook && onOpenBook) {
          onOpenBook(uploadedBook);
        }
      } finally {
        setIsFinishing(false);
      }
    },
    [isFinishing, onComplete, uploadedBook, onOpenBook]
  );

  const handleSkip = useCallback(async () => {
    if (isFinishing) return;
    setIsFinishing(true);
    try {
      await onSkip();
    } finally {
      setIsFinishing(false);
    }
  }, [isFinishing, onSkip]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.epub')) {
      setUploadError('Please pick a PDF or EPUB book file.');
      return;
    }

    if (!onImportFirstBook) {
      setStepIndex(2);
      return;
    }

    setUploadError(null);
    setIsUploading(true);
    try {
      const result = await onImportFirstBook(file);
      if (result.lastBook) {
        setUploadedBook(result.lastBook);
      }
      setStepIndex(2);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Could not add that file. Try another PDF or EPUB.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleSkip();
      } else if (e.key === 'ArrowRight' && stepIndex < FINAL_STEP_INDEX && !isUploading) {
        e.preventDefault();
        setStepIndex((p) => Math.min(FINAL_STEP_INDEX, p + 1));
      } else if (e.key === 'ArrowLeft' && stepIndex > 0 && !isUploading) {
        e.preventDefault();
        setStepIndex((p) => Math.max(0, p - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, stepIndex, isUploading, handleSkip]);

  // Vanta.js FOG WebGL backdrop strictly on Step 5 (Personal Finale)
  useEffect(() => {
    if (!isOpen || !isFinaleStep) {
      if (vantaEffectRef.current) {
        vantaEffectRef.current.destroy();
        vantaEffectRef.current = null;
      }
      return;
    }

    if (prefersReducedMotion()) return;
    const container = vantaContainerRef.current;
    if (!container) return;

    let cancelled = false;
    const mountVanta = async () => {
      try {
        const [THREE, fogModule] = await Promise.all([
          import('three'),
          import('vanta/dist/vanta.fog.min'),
        ]);
        if (cancelled || !vantaContainerRef.current) return;
        const fogFactory =
          typeof fogModule.default === 'function'
            ? fogModule.default
            : (fogModule as unknown as { default?: typeof fogModule.default }).default;
        if (typeof fogFactory !== 'function') return;

        if (vantaEffectRef.current) {
          vantaEffectRef.current.destroy();
          vantaEffectRef.current = null;
        }

        vantaEffectRef.current = fogFactory({
          el: vantaContainerRef.current,
          THREE,
          mouseControls: true,
          touchControls: true,
          gyroControls: false,
          minHeight: 200,
          minWidth: 200,
          highlightColor: isDarkMode ? 0xc2410c : 0xfdba74,
          midtoneColor: isDarkMode ? 0x4c1d95 : 0xddd6fe,
          lowlightColor: isDarkMode ? 0x221c30 : 0xf4ece6,
          baseColor: isDarkMode ? 0x171321 : 0xfaf6f2,
          blurFactor: isDarkMode ? 0.68 : 0.74,
          speed: 0.72,
          zoom: isDarkMode ? 1.15 : 1.08,
        });
      } catch {
        // Fallback CSS gradient remains visible if WebGL unavailable
      }
    };
    mountVanta();

    return () => {
      cancelled = true;
      if (vantaEffectRef.current) {
        vantaEffectRef.current.destroy();
        vantaEffectRef.current = null;
      }
    };
  }, [isOpen, isFinaleStep, isDarkMode]);

  // Smooth GSAP entrance for steps 1–4
  useEffect(() => {
    if (!isOpen || isFinaleStep) return;
    const el = stepContainerRef.current;
    if (!el || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.rev-tut-el',
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.48, stagger: 0.06, ease: 'power3.out', clearProps: 'transform' }
      );
    }, el);
    return () => ctx.revert();
  }, [isOpen, stepIndex, isFinaleStep]);

  // Smooth GSAP choreography for Step 5 finale
  useEffect(() => {
    if (!isOpen || !isFinaleStep) return;
    const el = finaleContentRef.current;
    if (!el || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.fromTo('.rev-finale-kicker', { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.55 })
        .fromTo('.rev-finale-title', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.78 }, '-=0.3')
        .fromTo('.rev-finale-line', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.72, stagger: 0.2 }, '-=0.4')
        .fromTo('.rev-finale-cta', { opacity: 0, y: 14, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.6, clearProps: 'transform' }, '-=0.25');
    }, el);
    return () => ctx.revert();
  }, [isOpen, isFinaleStep]);

  if (!isOpen) return null;

  const progressPct = ((stepIndex + 1) / TOTAL_STEPS) * 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={isFinaleStep ? 'rev-tut-finale-heading' : 'rev-tut-step-heading'}
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center overflow-hidden"
    >
      {/* Hidden accessible file input for Step 2 real book upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.epub,application/pdf,application/epub+zip"
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Choose your first PDF or EPUB book"
      />

      {isFinaleStep ? (
        /* ---------- STEP 5: PERSONAL FINALE (VANTA.JS + GSAP) ---------- */
        <div
          className="relative w-full h-full flex flex-col"
          style={{
            background: isDarkMode
              ? 'radial-gradient(ellipse at 25% 20%, rgba(194, 65, 12, 0.26) 0%, rgba(76, 29, 149, 0.34) 42%, rgba(23, 19, 33, 1) 88%)'
              : 'radial-gradient(ellipse at 25% 20%, rgba(253, 186, 116, 0.42) 0%, rgba(221, 214, 254, 0.48) 45%, rgba(250, 246, 242, 1) 90%)',
          }}
        >
          <div ref={vantaContainerRef} aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none" />
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background: isDarkMode
                ? 'radial-gradient(circle at 50% 48%, rgba(23, 19, 33, 0.3) 0%, rgba(23, 19, 33, 0.62) 68%, rgba(23, 19, 33, 0.82) 100%)'
                : 'radial-gradient(circle at 50% 48%, rgba(250, 246, 242, 0.35) 0%, rgba(250, 246, 242, 0.65) 70%, rgba(250, 246, 242, 0.84) 100%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between px-5 sm:px-8 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3">
            <button
              type="button"
              onClick={() => setStepIndex((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap text-[#231A26]/75 dark:text-[#F6F2FA]/80 bg-white/60 dark:bg-[#221C30]/60 backdrop-blur-md border border-[#231A26]/10 dark:border-white/12 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              Back
            </button>
            <span className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#231A26]/65 dark:text-[#F6F2FA]/65 tabular-nums">
              {TOTAL_STEPS} / {TOTAL_STEPS}
            </span>
            <button
              type="button"
              onClick={handleSkip}
              disabled={isFinishing}
              className="px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap text-[#231A26]/70 dark:text-[#F6F2FA]/75 bg-white/60 dark:bg-[#221C30]/60 backdrop-blur-md border border-[#231A26]/10 dark:border-white/12 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div
            ref={finaleContentRef}
            className="relative z-10 flex-1 overflow-y-auto px-6 sm:px-10 py-6 flex items-center justify-center"
          >
            <div className="w-full max-w-xl text-left">
              <p className="rev-finale-kicker inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#C2410C] dark:text-[#FB923C] mb-4">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                {uploadedBook ? 'Your First Book Is Ready' : 'You’re All Set'}
              </p>

              <h2
                id="rev-tut-finale-heading"
                className="rev-finale-title font-display text-3xl sm:text-4xl leading-[1.15] tracking-tight text-[#231A26] dark:text-[#F6F2FA] mb-5"
              >
                {friendlyName ? `Welcome home, ${friendlyName}.` : 'Built to keep you close to your books.'}
              </h2>

              <div className="space-y-4 text-[15px] sm:text-base leading-[1.7] text-[#3E303C] dark:text-[#E5DCEB]">
                <p className="rev-finale-line">
                  We built Reverie so reading feels calm again — private on your own device, free from
                  feeds, alerts, and noise.
                </p>
                <p className="rev-finale-line">
                  Even two quiet minutes a day builds a habit that stays with you. Every page you turn,
                  reflection you write, and Golden Star you earn lives safely in your hands.
                </p>
              </div>

              <div className="rev-finale-cta mt-8 flex flex-wrap items-center gap-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {uploadedBook && onOpenBook ? (
                  <button
                    type="button"
                    onClick={() => handleFinish(true)}
                    disabled={isFinishing}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-bold whitespace-nowrap text-white dark:text-[#171321] bg-[#C2410C] dark:bg-[#FB923C] hover:brightness-110 active:scale-[0.98] shadow-lg transition-all cursor-pointer disabled:opacity-60"
                  >
                    Open {uploadedBook.displayTitle.slice(0, 22)}
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => handleFinish(false)}
                  disabled={isFinishing}
                  className={`inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-bold whitespace-nowrap transition-all cursor-pointer disabled:opacity-60 ${
                    uploadedBook && onOpenBook
                      ? 'bg-white/70 dark:bg-[#221C30]/80 text-[#231A26] dark:text-[#F6F2FA] border border-[#231A26]/12 dark:border-white/15 hover:bg-white dark:hover:bg-[#2A223B]'
                      : 'text-white dark:text-[#171321] bg-[#C2410C] dark:bg-[#FB923C] hover:brightness-110 shadow-lg'
                  }`}
                >
                  {isFinishing ? 'Opening...' : 'Begin My Reverie'}
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ---------- STEPS 1–4: INTERACTIVE HANDS-ON FIRST-BOOK FLOW ---------- */
        <div className="relative w-full h-full flex items-center justify-center p-4 sm:p-6">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[#231A26]/58 dark:bg-[#0E0B14]/80 backdrop-blur-md"
          />

          <div className="relative z-10 w-full max-w-lg rounded-[28px] bg-[#FAF6F2] dark:bg-[#221C30] border border-[#231A26]/10 dark:border-white/12 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
            {/* Progress Track */}
            <div className="h-1.5 w-full bg-[#231A26]/8 dark:bg-white/8 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#C2410C] via-[#FB923C] to-[#0F766E] transition-[width] duration-500 ease-out"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-6 pt-5 pb-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#5E5163] dark:text-[#B5A9C4] tabular-nums">
                Step {stepIndex + 1} of {TOTAL_STEPS} · Quick Setup
              </span>
              <button
                type="button"
                onClick={handleSkip}
                disabled={isFinishing || isUploading}
                aria-label="Skip tutorial"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap text-[#5E5163] dark:text-[#B5A9C4] hover:text-[#231A26] dark:hover:text-[#F6F2FA] hover:bg-[#231A26]/6 dark:hover:bg-white/8 transition-colors cursor-pointer disabled:opacity-40"
              >
                Skip
                <X className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>

            {/* Step Body */}
            <div ref={stepContainerRef} className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {stepIndex === 0 && (
                <>
                  <div className="rev-tut-el w-12 h-12 rounded-2xl border text-[#C2410C] dark:text-[#FB923C] bg-[#C2410C]/10 dark:bg-[#FB923C]/14 border-[#C2410C]/20 dark:border-[#FB923C]/25 flex items-center justify-center">
                    <BookOpen className="w-6 h-6" strokeWidth={1.8} />
                  </div>
                  <div className="rev-tut-el space-y-2">
                    <h2 id="rev-tut-step-heading" className="font-display text-2xl sm:text-[28px] leading-tight text-[#231A26] dark:text-[#F6F2FA]">
                      Let’s add your first book to {mainLibraryName}
                    </h2>
                    <p className="text-sm leading-relaxed text-[#5E5163] dark:text-[#B5A9C4]">
                      Takes under a minute. Follow these quick hands-on steps and your private library will be ready to read offline.
                    </p>
                  </div>
                  <div className="rev-tut-el grid grid-cols-1 gap-2.5">
                    <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#231A26]/6 dark:border-white/8">
                      <ShieldCheck className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
                      <span className="text-xs font-semibold text-[#231A26] dark:text-[#F6F2FA]">
                        100% private on your device — works offline anytime
                      </span>
                    </div>
                    <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#231A26]/6 dark:border-white/8">
                      <Layers className="w-4 h-4 text-[#6D28D9] dark:text-[#C084FC] shrink-0" />
                      <span className="text-xs font-semibold text-[#231A26] dark:text-[#F6F2FA]">
                        Supports both PDF and EPUB books directly
                      </span>
                    </div>
                  </div>
                </>
              )}

              {stepIndex === 1 && (
                <>
                  <div className="rev-tut-el w-12 h-12 rounded-2xl border text-[#6D28D9] dark:text-[#C084FC] bg-[#6D28D9]/10 dark:bg-[#C084FC]/14 border-[#6D28D9]/20 dark:border-[#C084FC]/25 flex items-center justify-center">
                    <Upload className="w-6 h-6" strokeWidth={1.8} />
                  </div>
                  <div className="rev-tut-el space-y-2">
                    <h2 id="rev-tut-step-heading" className="font-display text-2xl sm:text-[28px] leading-tight text-[#231A26] dark:text-[#F6F2FA]">
                      Upload your first book
                    </h2>
                    <p className="text-sm leading-relaxed text-[#5E5163] dark:text-[#B5A9C4]">
                      Tap below to pick a PDF or EPUB from your phone or computer. Reverie places it straight onto your <strong className="text-[#231A26] dark:text-[#F6F2FA]">{mainLibraryName}</strong> shelf.
                    </p>
                  </div>

                  {/* Interactive Drop / Tap Zone */}
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="rev-tut-el w-full p-6 sm:p-7 rounded-3xl border-2 border-dashed border-[#C2410C]/45 dark:border-[#FB923C]/45 bg-[#C2410C]/6 dark:bg-[#FB923C]/8 hover:bg-[#C2410C]/10 dark:hover:bg-[#FB923C]/12 transition-all flex flex-col items-center justify-center gap-3 text-center cursor-pointer active:scale-[0.99] disabled:opacity-70"
                  >
                    <div className="w-12 h-12 rounded-full bg-[#C2410C] dark:bg-[#FB923C] text-white dark:text-[#171321] flex items-center justify-center shadow-md">
                      {isUploading ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <FileText className="w-5 h-5" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-[#231A26] dark:text-[#F6F2FA]">
                        {isUploading ? 'Adding your book to Main Library...' : 'Choose PDF or EPUB File'}
                      </p>
                      <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4]">
                        Saved locally in IndexedDB — never uploaded to any server
                      </p>
                    </div>
                  </button>

                  {uploadError && (
                    <p className="rev-tut-el text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
                      {uploadError}
                    </p>
                  )}
                </>
              )}

              {stepIndex === 2 && (
                <>
                  <div className="rev-tut-el w-12 h-12 rounded-2xl border text-[#0F766E] dark:text-[#2DD4BF] bg-[#0F766E]/10 dark:bg-[#2DD4BF]/14 border-[#0F766E]/20 dark:border-[#2DD4BF]/25 flex items-center justify-center">
                    {uploadedBook ? <CheckCircle2 className="w-6 h-6" strokeWidth={1.8} /> : <FolderHeart className="w-6 h-6" strokeWidth={1.8} />}
                  </div>
                  <div className="rev-tut-el space-y-2">
                    <h2 id="rev-tut-step-heading" className="font-display text-2xl sm:text-[28px] leading-tight text-[#231A26] dark:text-[#F6F2FA]">
                      {uploadedBook ? 'It’s on your shelf!' : `Where your books live`}
                    </h2>
                    <p className="text-sm leading-relaxed text-[#5E5163] dark:text-[#B5A9C4]">
                      {uploadedBook
                        ? `Nice work! Your book is now safely saved in ${mainLibraryName}. You can rename it, change its cover, or move it to new Spaces anytime.`
                        : `You can upload books anytime from the Library tab using the Upload Book button. Group favorites into custom Spaces by mood or topic.`}
                    </p>
                  </div>

                  {uploadedBook ? (
                    <div className="rev-tut-el p-4 rounded-2xl bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#0F766E]/30 dark:border-[#2DD4BF]/30 flex items-center gap-3.5">
                      <div className="w-14 h-20 rounded-xl bg-[#2D2A26] overflow-hidden shrink-0 shadow-md flex items-center justify-center">
                        {uploadedBook.coverUrl ? (
                          <img src={uploadedBook.coverUrl} alt={uploadedBook.displayTitle} className="w-full h-full object-cover" />
                        ) : (
                          <BookOpen className="w-5 h-5 text-amber-300" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#0F766E]/15 dark:bg-[#2DD4BF]/15 text-[#0F766E] dark:text-[#2DD4BF]">
                          {uploadedBook.format} · {mainLibraryName}
                        </span>
                        <h3 className="font-display font-bold text-sm text-[#231A26] dark:text-[#F6F2FA] truncate">
                          {uploadedBook.displayTitle}
                        </h3>
                        <p className="text-xs text-[#5E5163] dark:text-[#B5A9C4] truncate">
                          {uploadedBook.author || 'Unknown Author'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="rev-tut-el p-4 rounded-2xl bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#231A26]/8 dark:border-white/8 flex items-center gap-3">
                      <FolderHeart className="w-5 h-5 text-[#C2410C] dark:text-[#FB923C] shrink-0" />
                      <div className="text-xs text-[#5E5163] dark:text-[#B5A9C4] leading-relaxed">
                        <strong className="text-[#231A26] dark:text-[#F6F2FA]">Tip:</strong> You can also replay this guide anytime in <strong>Settings → Tutorial & First-Book Guide</strong>.
                      </div>
                    </div>
                  )}
                </>
              )}

              {stepIndex === 3 && (
                <>
                  <div className="rev-tut-el w-12 h-12 rounded-2xl border text-[#C2410C] dark:text-[#FB923C] bg-[#C2410C]/10 dark:bg-[#FB923C]/14 border-[#C2410C]/20 dark:border-[#FB923C]/25 flex items-center justify-center">
                    <Sparkles className="w-6 h-6" strokeWidth={1.8} />
                  </div>
                  <div className="rev-tut-el space-y-2">
                    <h2 id="rev-tut-step-heading" className="font-display text-2xl sm:text-[28px] leading-tight text-[#231A26] dark:text-[#F6F2FA]">
                      Tap a tool to see it in action
                    </h2>
                    <p className="text-sm leading-relaxed text-[#5E5163] dark:text-[#B5A9C4]">
                      Explore the key features you’ll use inside Reverie every day:
                    </p>
                  </div>

                  {/* Interactive Feature Switcher */}
                  <div className="rev-tut-el flex flex-wrap gap-2">
                    {INTERACTIVE_FEATURES.map((feat) => {
                      const Icon = feat.icon;
                      const active = feat.id === activeFeatureId;
                      return (
                        <button
                          key={feat.id}
                          type="button"
                          onClick={() => setActiveFeatureId(feat.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer border ${
                            active
                              ? 'bg-[#C2410C] dark:bg-[#FB923C] text-white dark:text-[#171321] border-transparent shadow-sm'
                              : 'bg-[#F4ECE6] dark:bg-[#2A223B] text-[#231A26] dark:text-[#F6F2FA] border-[#231A26]/8 dark:border-white/8 hover:border-[#C2410C]/35 dark:hover:border-[#FB923C]/35'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{feat.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="rev-tut-el p-4 rounded-2xl bg-[#F4ECE6] dark:bg-[#2A223B] border border-[#231A26]/8 dark:border-white/10 space-y-1.5">
                    <div className={`inline-flex items-center gap-1.5 text-xs font-bold ${selectedFeature.accent}`}>
                      <selectedFeature.icon className="w-4 h-4 shrink-0" />
                      <span>{selectedFeature.label}</span>
                    </div>
                    <p className="text-xs sm:text-sm leading-relaxed text-[#231A26] dark:text-[#E5DCEB]">
                      {selectedFeature.tip}
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Footer Controls */}
            <div className="px-6 pt-4 pb-5 border-t border-[#231A26]/8 dark:border-white/8 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5" aria-label={`Step ${stepIndex + 1} of ${TOTAL_STEPS}`}>
                {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={isUploading}
                    onClick={() => setStepIndex(idx)}
                    aria-label={`Go to step ${idx + 1}`}
                    className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                      idx === stepIndex
                        ? 'w-5 bg-[#C2410C] dark:bg-[#FB923C]'
                        : idx < stepIndex
                        ? 'w-2 bg-[#0F766E] dark:bg-[#2DD4BF]'
                        : 'w-2 bg-[#231A26]/18 dark:bg-white/20'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {stepIndex > 0 && (
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setStepIndex((p) => Math.max(0, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap text-[#5E5163] dark:text-[#B5A9C4] hover:bg-[#231A26]/6 dark:hover:bg-white/8 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <ArrowLeft className="w-4 h-4 shrink-0" />
                    Back
                  </button>
                )}

                {stepIndex === 1 ? (
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setStepIndex(2)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap text-[#5E5163] dark:text-[#B5A9C4] bg-[#F4ECE6] dark:bg-[#2A223B] hover:bg-[#EBDED5] dark:hover:bg-[#332948] transition-colors cursor-pointer disabled:opacity-40"
                  >
                    {uploadedBook ? 'Continue' : 'Skip for now'}
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setStepIndex((p) => Math.min(FINAL_STEP_INDEX, p + 1))}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap text-white dark:text-[#171321] bg-[#C2410C] dark:bg-[#FB923C] hover:brightness-110 active:scale-[0.98] shadow-md transition-all cursor-pointer"
                  >
                    {stepIndex === 0 ? 'Add My First Book' : stepIndex === FINAL_STEP_INDEX - 1 ? 'Finish Guide' : 'Next'}
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
