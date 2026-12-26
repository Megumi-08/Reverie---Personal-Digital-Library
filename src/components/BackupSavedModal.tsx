import React from 'react';
import { ShieldCheck, CheckCircle2 } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { formatMiddleTruncate } from '../utils/formatFileName';

interface BackupSavedModalProps {
  isOpen: boolean;
  fileName?: string | null;
  destination?: 'browser-download' | 'android-saf';
  onClose: () => void;
}

export const BackupSavedModal: React.FC<BackupSavedModalProps> = ({
  isOpen,
  fileName,
  destination = 'browser-download',
  onClose,
}) => {
  const isAndroidFolder = destination === 'android-saf';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="backup-saved-modal-title"
      panelClassName="apple-glass-frosted rounded-3xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl border border-emerald-500/35 dark:border-emerald-400/25 text-[#2c241d] dark:text-[#f4efe8] my-auto"
    >
      <div className="flex items-start gap-3">
        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2
            id="backup-saved-modal-title"
            className="font-display font-bold text-lg leading-tight"
          >
            {isAndroidFolder ? 'Your Library Backup Is Safe' : 'Your REVERIE Data Is Safe'}
          </h2>
          {fileName && (
            <p
              title={fileName}
              className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300 mt-1 break-all sm:break-normal"
            >
              {formatMiddleTruncate(fileName, 36)}
            </p>
          )}
        </div>
      </div>

      <div className="p-3.5 rounded-2xl surface-inset space-y-2 text-xs leading-relaxed text-[#4f4438] dark:text-[#d6cfc5] font-medium">
        <p className="flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <span>
            {isAndroidFolder
              ? 'Your profile, books, reading progress, bookmarks, and notes have been safely backed up to your recovery folder.'
              : 'Your backup file has been downloaded and your REVERIE data is now safe.'}
          </span>
        </p>
        <p>
          Whenever you return after a long break or switch browsers/devices, open{' '}
          <strong className="text-[#2c241d] dark:text-[#f4efe8] font-bold">
            Settings
          </strong>{' '}
          and restore this file through the{' '}
          <strong className="text-[#92400e] dark:text-amber-300 font-bold">
            Local Recovery &amp; Reinstall Protection
          </strong>{' '}
          card.
        </p>
      </div>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] sm:min-h-[40px] px-5 py-2 rounded-2xl glass-button-primary text-white text-xs font-bold shadow-sm cursor-pointer whitespace-nowrap"
        >
          Got It
        </button>
      </div>
    </ModalShell>
  );
};
