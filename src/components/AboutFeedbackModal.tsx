import React, { useState, useEffect } from 'react';
import {
  X,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  WifiOff,
  BookOpen,
  Compass,
  UserCheck,
  Sprout,
  MessageSquareHeart,
  Copy,
  Check,
  Trash2,
  ShieldCheck,
} from 'lucide-react';
import { ModalShell } from './ModalShell';
import { diagnosticsService, type DiagnosticEntry } from '../services/diagnosticsService';
import { APP_VERSION } from '../services/localProfile';

interface AboutFeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast?: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

const FORMSPREE_ENDPOINT = 'https://formspree.io/f/mzerjerr';

interface FormValues {
  name: string;
  email: string;
  message: string;
}

interface FormErrors {
  name?: string;
  email?: string;
  message?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const INITIAL_VALUES: FormValues = {
  name: '',
  email: '',
  message: '',
};

export const AboutFeedbackModal: React.FC<AboutFeedbackModalProps> = ({
  isOpen,
  onClose,
  onShowToast,
}) => {
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<FormErrors>({});
  const [touched, setTouched] = useState<Partial<Record<keyof FormValues, boolean>>>({});
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [submitState, setSubmitState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [submitErrorMessage, setSubmitErrorMessage] = useState<string>('');
  const [diagnosticLogs, setDiagnosticLogs] = useState<DiagnosticEntry[]>(() =>
    diagnosticsService.getLogs()
  );
  const [copiedReport, setCopiedReport] = useState(false);
  const [includeDiagnostics, setIncludeDiagnostics] = useState(false);

  useEffect(() => {
    setDiagnosticLogs(diagnosticsService.getLogs());
    return diagnosticsService.subscribe(setDiagnosticLogs);
  }, [isOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    setIsOnline(navigator.onLine);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const validateField = (field: keyof FormValues, val: string): string | undefined => {
    const trimmed = val.trim();
    switch (field) {
      case 'name':
        if (!trimmed) return 'Please enter your name.';
        if (trimmed.length < 2) return 'Name must be at least 2 characters.';
        return undefined;
      case 'email':
        if (!trimmed) return 'Please enter your email address.';
        if (!EMAIL_PATTERN.test(trimmed)) return 'Please enter a valid email address.';
        return undefined;
      case 'message':
        if (!trimmed) return 'Please write your feedback message.';
        if (trimmed.length < 5) return 'Please include at least 5 characters in your message.';
        return undefined;
      default:
        return undefined;
    }
  };

  const validateAll = (current: FormValues): FormErrors => {
    const next: FormErrors = {};
    (Object.keys(current) as Array<keyof FormValues>).forEach((key) => {
      const err = validateField(key, current[key]);
      if (err) next[key] = err;
    });
    return next;
  };

  const handleFieldChange = (field: keyof FormValues, nextValue: string) => {
    const updated = { ...values, [field]: nextValue };
    setValues(updated);
    if (touched[field]) {
      setErrors((prev) => ({
        ...prev,
        [field]: validateField(field, nextValue),
      }));
    }
    if (submitState === 'error') {
      setSubmitState('idle');
      setSubmitErrorMessage('');
    }
  };

  const handleBlur = (field: keyof FormValues) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setErrors((prev) => ({
      ...prev,
      [field]: validateField(field, values[field]),
    }));
  };

  const handleResetAfterSuccess = () => {
    setValues(INITIAL_VALUES);
    setErrors({});
    setTouched({});
    setIncludeDiagnostics(false);
    setSubmitState('idle');
    setSubmitErrorMessage('');
  };

  const handleCopyDiagnosticReport = async () => {
    const ok = await diagnosticsService.copyReportToClipboard();
    if (ok) {
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2200);
      onShowToast?.(
        'success',
        'Error Report Copied',
        'Redacted local diagnostic report copied to clipboard.'
      );
    } else {
      onShowToast?.(
        'error',
        'Clipboard Unavailable',
        'Your browser blocked clipboard access. You can review the entries right here.'
      );
    }
  };

  const handleClearDiagnostics = () => {
    diagnosticsService.clearLogs();
    onShowToast?.('info', 'Diagnostic Logs Cleared', 'All local diagnostic entries were removed.');
  };

  const handleClose = () => {
    if (submitState === 'loading') return;
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    setTouched({ name: true, email: true, message: true });
    const validationErrors = validateAll(values);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setIsOnline(false);
      setSubmitState('error');
      setSubmitErrorMessage(
        'You are offline right now. Please connect to the internet and try sending again.'
      );
      return;
    }

    setSubmitState('loading');
    setSubmitErrorMessage('');

    try {
      const formData = new FormData();
      formData.append('name', values.name.trim());
      formData.append('email', values.email.trim());
      formData.append('_replyto', values.email.trim());
      formData.append('_subject', `REVERIE Feedback from ${values.name.trim()}`);
      formData.append('message', values.message.trim());
      if (includeDiagnostics) {
        formData.append('diagnostics_report', diagnosticsService.formatErrorReport(5));
      }

      const response = await fetch(FORMSPREE_ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
        },
        body: formData,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const apiError =
          data && Array.isArray(data.errors) && data.errors.length > 0
            ? data.errors.map((item: { message?: string }) => item.message).filter(Boolean).join(' ')
            : 'Could not send feedback right now. Please check your entries and try again.';
        throw new Error(apiError);
      }

      setSubmitState('success');
      setValues(INITIAL_VALUES);
      setErrors({});
      setTouched({});
      setIncludeDiagnostics(false);
      onShowToast?.(
        'success',
        'Feedback Sent',
        'Thank you for sharing your thoughts with the developer of REVERIE.'
      );
    } catch (err) {
      setSubmitState('error');
      const fallback =
        err instanceof Error && err.message && err.message !== 'Failed to fetch'
          ? err.message
          : 'Unable to reach the feedback server right now. Please check your internet connection and try again.';
      setSubmitErrorMessage(fallback);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={handleClose}
      disableEscape={submitState === 'loading'}
      ariaLabelledBy="about-reverie-heading"
      panelClassName="w-full max-w-2xl max-h-[90svh] flex flex-col overflow-hidden rounded-3xl bg-[#fcf9f2] dark:bg-[#0d0d11] border border-black/10 dark:border-white/10 shadow-[0_28px_70px_-14px_rgba(30,22,12,0.32)] dark:shadow-[0_28px_70px_-14px_rgba(0,0,0,0.9)] text-[#2c241d] dark:text-[#f4efe8]"
    >
      {/* Fixed Dialog Top Header */}
      <div className="flex items-start justify-between gap-4 px-5 sm:px-7 pt-5 pb-4 border-b border-black/8 dark:border-white/10 shrink-0 bg-[#fcf9f2]/95 dark:bg-[#0d0d11]/95 backdrop-blur-md">
        <div className="min-w-0">
          <h2
            id="about-reverie-heading"
            className="font-display font-bold text-xl sm:text-2xl text-[#1f1914] dark:text-[#f8f5ef] leading-snug text-balance"
          >
            About the Developer &amp; Reverie
          </h2>
          <p className="font-serif-book italic text-sm text-[#92400e] dark:text-amber-300 mt-1">
            Every book deserves a place to call home.
          </p>
        </div>

        <button
          type="button"
          onClick={handleClose}
          disabled={submitState === 'loading'}
          aria-label="Close About and Feedback dialog"
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 glass-pill text-[#5a4e41] dark:text-[#c7bdb0] hover:text-[#1f1914] dark:hover:text-white disabled:opacity-50 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body: 4 Distinct Editorial Sections -> Simplified Feedback Form */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-6">
        {/* Section 1: The Story Behind Reverie */}
        <section
          aria-labelledby="about-sec-1"
          className="rounded-2xl p-5 sm:p-6 bg-[#f7f2e8] dark:bg-[#131318] border border-black/7 dark:border-white/8 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#92400e] dark:text-amber-300 tabular-nums">
              01 · Origin
            </span>
            <BookOpen className="w-4 h-4 text-[#b45309] dark:text-amber-400" aria-hidden="true" />
          </div>
          <h3
            id="about-sec-1"
            className="font-display font-bold text-lg text-[#1f1914] dark:text-[#f8f5ef]"
          >
            The Story Behind Reverie
          </h3>
          <div className="space-y-3 text-sm leading-relaxed text-[#463b30] dark:text-[#d6cfc5]">
            <p>
              Reverie started with a simple problem I personally experienced. I had several PDFs and
              EPUBs of books I wanted to read, but most of them ended up forgotten in my phone&apos;s
              file manager. Finding them again, remembering my progress, and staying connected with
              my reading collection wasn&apos;t easy.
            </p>
            <p className="font-medium text-[#2c241d] dark:text-[#f4efe8]">
              I wanted to change that.
            </p>
          </div>
        </section>

        {/* Section 2: Why and What is Reverie? */}
        <section
          aria-labelledby="about-sec-2"
          className="rounded-2xl p-5 sm:p-6 bg-[#fcfaf5] dark:bg-[#101015] border border-black/8 dark:border-white/10 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#92400e] dark:text-amber-300 tabular-nums">
              02 · Purpose &amp; Experience
            </span>
            <Compass className="w-4 h-4 text-[#b45309] dark:text-amber-400" aria-hidden="true" />
          </div>
          <h3
            id="about-sec-2"
            className="font-display font-bold text-lg text-[#1f1914] dark:text-[#f8f5ef]"
          >
            Why and What is Reverie?
          </h3>
          <div className="space-y-3 text-sm leading-relaxed text-[#463b30] dark:text-[#d6cfc5]">
            <p>
              <strong className="font-semibold text-[#1f1914] dark:text-[#f8f5ef]">
                Reverie is a personal digital library designed to give your books a home.
              </strong>{' '}
              It brings your digital collection together with customizable library spaces, beautiful
              book covers, immersive reading rooms, bookmarks, and reading progress tracking.
            </p>
            <p>
              It&apos;s more than a place to store books. It&apos;s a space designed to make reading
              feel personal, organized, and enjoyable.
            </p>
          </div>
        </section>

        {/* Section 3: Meet the Developer */}
        <section
          aria-labelledby="about-sec-3"
          className="rounded-2xl p-5 sm:p-6 bg-amber-500/[0.06] dark:bg-amber-400/[0.05] border border-amber-700/15 dark:border-amber-300/15 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#92400e] dark:text-amber-300 tabular-nums">
              03 · Creator
            </span>
            <UserCheck className="w-4 h-4 text-[#b45309] dark:text-amber-400" aria-hidden="true" />
          </div>
          <h3
            id="about-sec-3"
            className="font-display font-bold text-lg text-[#1f1914] dark:text-[#f8f5ef]"
          >
            Meet the Developer
          </h3>
          <div className="space-y-3 text-sm leading-relaxed text-[#463b30] dark:text-[#d6cfc5]">
            <p>
              Hello! I&apos;m Abhishek, a student pursuing Bachelor of Computer Applications,
              passionate about technology, creativity, and building things that solve everyday
              problems.
            </p>
            <p>
              I created Reverie from my own experience as a reader, turning a small personal
              inconvenience into a project I genuinely wanted to bring to life.
            </p>
            <p>
              Building it has been a journey of learning, experimenting, and turning imagination
              into something real.
            </p>
          </div>
        </section>

        {/* Section 4: A Space That Grows With Its Readers */}
        <section
          aria-labelledby="about-sec-4"
          className="rounded-2xl p-5 sm:p-6 bg-[#f7f2e8] dark:bg-[#131318] border border-black/7 dark:border-white/8 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#92400e] dark:text-amber-300 tabular-nums">
              04 · Together
            </span>
            <Sprout className="w-4 h-4 text-[#b45309] dark:text-amber-400" aria-hidden="true" />
          </div>
          <h3
            id="about-sec-4"
            className="font-display font-bold text-lg text-[#1f1914] dark:text-[#f8f5ef]"
          >
            A Space That Grows With Its Readers
          </h3>
          <div className="space-y-3 text-sm leading-relaxed text-[#463b30] dark:text-[#d6cfc5]">
            <p>
              Reverie is still growing, and I&apos;d love to make that journey together with its
              readers.
            </p>
            <p>
              Have a suggestion, found a bug, or simply want to share your experience? I&apos;d
              genuinely love to hear from you. Your feedback helps shape what Reverie can become.
            </p>
            <div className="pt-2 border-t border-black/8 dark:border-white/10 space-y-1">
              <p className="font-semibold text-[#1f1914] dark:text-[#f8f5ef]">
                Thank you for giving your books a home in Reverie.
              </p>
              <p className="italic text-[#6b5d4d] dark:text-[#b8afa3]">
                Happy reading. Keep discovering, keep imagining.
              </p>
              <p className="text-xs font-medium text-[#92400e] dark:text-amber-300 pt-0.5">
                — The Developer of Reverie
              </p>
            </div>
          </div>
        </section>

        {/* Local Diagnostics & Error Reports (Privacy-First, Never Auto-Sent) */}
        <section
          aria-labelledby="about-diagnostics-heading"
          className="rounded-2xl p-5 sm:p-6 bg-[#fcfaf5] dark:bg-[#101015] border border-black/8 dark:border-white/10 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#92400e] dark:text-amber-300 tabular-nums">
                  Diagnostics · v{APP_VERSION}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    diagnosticLogs.length > 0
                      ? 'bg-amber-500/12 text-[#92400e] dark:text-amber-300 border-amber-500/30'
                      : 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border-emerald-500/25'
                  }`}
                >
                  {diagnosticLogs.length === 0
                    ? 'Healthy · 0 Logs'
                    : `${diagnosticLogs.length} Local Log${diagnosticLogs.length === 1 ? '' : 's'}`}
                </span>
              </div>
              <h3
                id="about-diagnostics-heading"
                className="font-display font-bold text-base sm:text-lg text-[#1f1914] dark:text-[#f8f5ef] mt-1"
              >
                Local Diagnostics &amp; Error Reports
              </h3>
              <p className="text-xs text-[#5e5143] dark:text-[#b3a99b] mt-0.5 leading-relaxed">
                Stored on-device only and never transmitted automatically. Book contents, personal notes,
                reading history, passwords, and private file paths are stripped automatically.
              </p>
            </div>
            <ShieldCheck
              className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
          </div>

          {diagnosticLogs.length === 0 ? (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>No local error events recorded. Storage, reader, and backup modules look healthy.</span>
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {diagnosticLogs.slice(0, 5).map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl bg-[#f4efe5]/80 dark:bg-[#16161d] border border-black/8 dark:border-white/10 space-y-1 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <code className="px-1.5 py-0.5 rounded bg-black/8 dark:bg-white/10 font-mono text-[11px] font-bold text-[#92400e] dark:text-amber-300">
                        {entry.code}
                      </code>
                      <span className="font-bold text-[#1f1914] dark:text-[#f8f5ef]">
                        {entry.module}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-[#7a6b5b] dark:text-[#9c9285]">
                      {new Date(entry.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-[#463b30] dark:text-[#d6cfc5]">
                    {entry.operation}
                  </p>
                  <p className="text-[11px] font-mono text-[#6b5d4d] dark:text-[#b3a99b] break-words">
                    {entry.technicalSummary}
                  </p>
                </div>
              ))}
              {diagnosticLogs.length > 5 && (
                <p className="text-[11px] text-[#7a6b5b] dark:text-[#9c9285] italic text-center pt-0.5">
                  Showing newest 5 of {diagnosticLogs.length} capped local diagnostic entries.
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleCopyDiagnosticReport}
              className="px-3.5 py-2 rounded-xl text-xs font-bold glass-pill text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 flex items-center gap-1.5 cursor-pointer"
            >
              {copiedReport ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Report Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                  <span>Copy Error Report</span>
                </>
              )}
            </button>

            {diagnosticLogs.length > 0 && (
              <button
                type="button"
                onClick={handleClearDiagnostics}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/25 text-rose-800 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Logs</span>
              </button>
            )}
          </div>
        </section>

        {/* Simplified Feedback Form */}
        <section
          aria-labelledby="feedback-form-heading"
          className="rounded-2xl p-5 sm:p-6 bg-[#f4efe5]/90 dark:bg-[#14141a] border border-black/10 dark:border-white/10 space-y-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3
                id="feedback-form-heading"
                className="font-display font-bold text-lg sm:text-xl text-[#1f1914] dark:text-[#f8f5ef]"
              >
                We&apos;d love to hear from you.
              </h3>
              <p className="text-xs sm:text-sm text-[#5e5143] dark:text-[#b3a99b] mt-1">
                Every suggestion, experience, and detail helps make Reverie better.
              </p>
            </div>
            <MessageSquareHeart
              className="w-5 h-5 text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
          </div>

          {/* Shown ONLY when device is offline */}
          {!isOnline && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-amber-500/12 border border-amber-500/30 text-[#78350f] dark:text-amber-200 text-xs sm:text-[13px] flex items-start gap-2.5"
            >
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-[#b45309] dark:text-amber-300" />
              <div>
                <p className="font-bold">Connect to the internet to send feedback</p>
                <p className="mt-0.5 opacity-90">
                  Reverie runs offline-first on your device. Turn on your internet connection to send
                  your message directly to the creator.
                </p>
              </div>
            </div>
          )}

          {submitState === 'success' ? (
            <div
              role="status"
              className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-center space-y-3"
            >
              <div className="w-11 h-11 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="font-display font-bold text-base sm:text-lg text-[#1f1914] dark:text-[#f8f5ef]">
                  Feedback Sent Successfully
                </h4>
                <p className="text-xs sm:text-sm text-[#5e5143] dark:text-[#b3a99b] max-w-md mx-auto">
                  Thank you for writing in. Your message has been sent directly to Abhishek.
                </p>
              </div>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleResetAfterSuccess}
                  className="px-4 py-2 rounded-xl text-xs font-semibold glass-pill text-[#2c241d] dark:text-[#f4efe8] cursor-pointer"
                >
                  Send Another Message
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-5 py-2 rounded-xl text-xs font-bold glass-button-primary text-white cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {submitState === 'error' && submitErrorMessage && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs sm:text-[13px] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <span>{submitErrorMessage}</span>
                </div>
              )}

              {/* Name & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="reverie-feedback-name"
                    className="block text-xs sm:text-[13px] font-semibold text-[#2c241d] dark:text-[#f4efe8]"
                  >
                    Your name <span className="text-[#b45309] dark:text-amber-400">*</span>
                  </label>
                  <input
                    id="reverie-feedback-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    maxLength={80}
                    value={values.name}
                    onChange={(e) => handleFieldChange('name', e.target.value)}
                    onBlur={() => handleBlur('name')}
                    placeholder="Enter your name"
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={errors.name ? 'reverie-feedback-name-error' : undefined}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm text-[#1f1914] dark:text-[#f8f5ef] placeholder:text-[#8b7d6d] dark:placeholder:text-[#7f766a] apple-glass-input focus:outline-none ${
                      errors.name ? '!border-rose-500/70 focus:!border-rose-500' : ''
                    }`}
                  />
                  {errors.name && (
                    <p
                      id="reverie-feedback-name-error"
                      className="text-[11px] font-medium text-rose-700 dark:text-rose-300"
                    >
                      {errors.name}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="reverie-feedback-email"
                    className="block text-xs sm:text-[13px] font-semibold text-[#2c241d] dark:text-[#f4efe8]"
                  >
                    Your email address <span className="text-[#b45309] dark:text-amber-400">*</span>
                  </label>
                  <input
                    id="reverie-feedback-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    maxLength={120}
                    value={values.email}
                    onChange={(e) => handleFieldChange('email', e.target.value)}
                    onBlur={() => handleBlur('email')}
                    placeholder="you@example.com"
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={errors.email ? 'reverie-feedback-email-error' : undefined}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm text-[#1f1914] dark:text-[#f8f5ef] placeholder:text-[#8b7d6d] dark:placeholder:text-[#7f766a] apple-glass-input focus:outline-none ${
                      errors.email ? '!border-rose-500/70 focus:!border-rose-500' : ''
                    }`}
                  />
                  {errors.email && (
                    <p
                      id="reverie-feedback-email-error"
                      className="text-[11px] font-medium text-rose-700 dark:text-rose-300"
                    >
                      {errors.email}
                    </p>
                  )}
                </div>
              </div>

              {/* Message */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="reverie-feedback-message"
                    className="block text-xs sm:text-[13px] font-semibold text-[#2c241d] dark:text-[#f4efe8]"
                  >
                    Your message <span className="text-[#b45309] dark:text-amber-400">*</span>
                  </label>
                  <span className="text-[11px] text-[#7a6b5b] dark:text-[#9c9285] tabular-nums">
                    {values.message.length}/2000
                  </span>
                </div>
                <textarea
                  id="reverie-feedback-message"
                  name="message"
                  rows={4}
                  maxLength={2000}
                  value={values.message}
                  onChange={(e) => handleFieldChange('message', e.target.value)}
                  onBlur={() => handleBlur('message')}
                  placeholder="Share your experience, suggestions, bugs, or ideas..."
                  aria-invalid={Boolean(errors.message)}
                  aria-describedby={errors.message ? 'reverie-feedback-message-error' : undefined}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm text-[#1f1914] dark:text-[#f8f5ef] placeholder:text-[#8b7d6d] dark:placeholder:text-[#7f766a] apple-glass-input focus:outline-none resize-y min-h-[112px] ${
                    errors.message ? '!border-rose-500/70 focus:!border-rose-500' : ''
                  }`}
                />
                {errors.message && (
                  <p
                    id="reverie-feedback-message-error"
                    className="text-[11px] font-medium text-rose-700 dark:text-rose-300"
                  >
                    {errors.message}
                  </p>
                )}
              </div>

              <div className="p-3 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/8 dark:border-white/10 space-y-1.5">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeDiagnostics}
                    onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-black/25 dark:border-white/25 accent-[#b45309] cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-semibold text-[#2c241d] dark:text-[#f4efe8]">
                    Attach redacted diagnostic summary ({diagnosticLogs.length} local log
                    {diagnosticLogs.length === 1 ? '' : 's'})
                  </span>
                </label>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#9c9285] pl-6">
                  Optional and off by default. Reports never auto-send and exclude book text,
                  notes, reading history, passwords, and private paths.
                </p>
              </div>

              <p className="text-[11px] text-[#6b5d4d] dark:text-[#9c9285]">
                Your feedback will be sent directly to the Reverie developer. Your email address is
                only used to reply if needed.
              </p>

              {/* Form Footer Actions: Cancel & Send Feedback */}
              <div className="pt-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={submitState === 'loading'}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold glass-pill text-[#2c241d] dark:text-[#f4efe8] disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitState === 'loading' || !isOnline}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold glass-button-primary text-white flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submitState === 'loading' ? (
                    <>
                      <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>Send Feedback</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </ModalShell>
  );
};
