import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  RefreshCw,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import {
  diagnosticsService,
  ERROR_CODE_META,
  type DiagnosticEntry,
  type DiagnosticModule,
  type ReverieErrorCode,
} from '../services/diagnosticsService';
import { APP_VERSION } from '../services/localProfile';

interface FriendlyErrorCardProps {
  code: ReverieErrorCode;
  title?: string;
  explanation?: string;
  module?: DiagnosticModule;
  operation?: string;
  technicalSummary?: string;
  diagnosticEntry?: DiagnosticEntry | null;
  onRetry?: () => void;
  retryLabel?: string;
  onContinue?: () => void;
  continueLabel?: string;
  compact?: boolean;
  className?: string;
}

export const FriendlyErrorCard: React.FC<FriendlyErrorCardProps> = ({
  code,
  title,
  explanation,
  module,
  operation,
  technicalSummary,
  diagnosticEntry,
  onRetry,
  retryLabel = 'Retry',
  onContinue,
  continueLabel = 'Continue Using REVERIE',
  compact = false,
  className = '',
}) => {
  const [copied, setCopied] = useState(false);

  const meta = ERROR_CODE_META[code];
  const resolvedTitle = title || meta.title;
  const resolvedExplanation = explanation || meta.guidance;

  const handleCopyReport = async () => {
    const fallbackEntry: DiagnosticEntry = diagnosticEntry || {
      id: `report-${code}`,
      code,
      timestamp: new Date().toISOString(),
      appVersion: APP_VERSION,
      module: module || meta.module,
      operation: operation || resolvedTitle,
      technicalSummary: technicalSummary || resolvedExplanation,
      platform: 'browser-web',
      severity: 'error',
    };

    const ok = await diagnosticsService.copyReportToClipboard(fallbackEntry);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    }
  };

  if (compact) {
    return (
      <div
        role="alert"
        className={`apple-glass-frosted border border-rose-500/30 bg-rose-500/10 rounded-2xl p-3.5 sm:p-4 text-left space-y-2.5 shadow-sm text-[#2c241d] dark:text-[#f4efe8] ${className}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-xs text-rose-800 dark:text-rose-200">
                  {resolvedTitle}
                </span>
                <code className="px-1.5 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/25 text-[10px] font-mono font-bold text-rose-800 dark:text-rose-200">
                  {code}
                </code>
              </div>
              <p className="text-[11px] leading-relaxed text-[#5e5143] dark:text-[#d6cfc5]">
                {resolvedExplanation}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1.5 rounded-xl glass-button-primary text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{retryLabel}</span>
            </button>
          )}
          {onContinue && (
            <button
              type="button"
              onClick={onContinue}
              className="px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
            >
              <span>{continueLabel}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyReport}
            className="px-3 py-1.5 rounded-xl glass-pill text-[11px] font-bold text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-white flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
          >
            {copied ? (
              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span>{copied ? 'Report Copied' : 'Copy Error Report'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={`apple-glass-frosted max-w-md w-full p-6 sm:p-7 rounded-3xl border border-amber-500/30 dark:border-white/12 shadow-2xl flex flex-col items-center text-center space-y-4 text-[#2c241d] dark:text-[#f4f4f5] ${className}`}
    >
      <div className="w-14 h-14 rounded-2xl bg-amber-500/15 text-[#b45309] dark:text-amber-400 border border-amber-500/30 flex items-center justify-center shadow-sm">
        <AlertTriangle className="w-7 h-7" />
      </div>

      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/12 border border-rose-500/25 text-[11px] font-mono font-bold text-rose-700 dark:text-rose-300">
          <span>Error Code: {code}</span>
        </div>
        <h2 className="font-display font-bold text-lg sm:text-xl text-[#2c241d] dark:text-[#f8f5ef]">
          {resolvedTitle}
        </h2>
        <p className="text-xs sm:text-sm text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed">
          {resolvedExplanation}
        </p>
      </div>

      <div className="w-full p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center justify-center gap-1.5 font-medium">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>Your saved books, notes, and backups remain untouched on your device.</span>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full pt-1">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="flex-1 py-2.5 px-4 rounded-xl glass-button-primary text-white font-bold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-transform"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{retryLabel}</span>
          </button>
        )}
        {onContinue && (
          <button
            type="button"
            onClick={onContinue}
            className="flex-1 py-2.5 px-4 rounded-xl glass-pill font-bold text-xs sm:text-sm text-[#2c241d] dark:text-[#f4efe8] flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
          >
            <span>{continueLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={handleCopyReport}
        className="w-full py-2 px-3 rounded-xl border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-xs font-bold text-[#6b5d4d] dark:text-[#b3a99b] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
        <span>{copied ? 'Redacted Error Report Copied' : 'Copy Error Report'}</span>
      </button>
    </div>
  );
};
