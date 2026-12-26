import React, { useEffect, useRef, useState } from 'react';
import {
  RotateCcw,
  Upload,
  FolderSearch,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  BookOpen,
  Layers,
  Bookmark,
  StickyNote,
  Flame,
  Fingerprint,
  X,
  RefreshCw,
} from 'lucide-react';
import { ModalShell } from './ModalShell';
import { StreakSnowflakeIcon } from './StreakFreezeArtwork';
import { isNativeAndroidRuntime } from '../native/reverieRecovery';
import {
  AndroidFolderRestoreLookup,
  BackupValidationResult,
  executeValidatedRestore,
  loadAndroidRecoveryBackupForPreview,
  RestoreMode,
  validateAndPreviewBackupJson,
} from '../services/restoreService';
import { storageManager } from '../services/storageManager';
import { formatProfileIdShort } from '../services/localProfile';

interface RestoreBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialLookup?: AndroidFolderRestoreLookup | null;
  onRestoreComplete: (summary: {
    restoredBooks: number;
    missingBinariesCount: number;
    restoredProfileId?: string | null;
  }) => Promise<void> | void;
  onShowToast?: (
    type: 'success' | 'error' | 'info' | 'warning',
    title: string,
    message?: string
  ) => void;
}

export const RestoreBackupModal: React.FC<RestoreBackupModalProps> = ({
  isOpen,
  onClose,
  initialLookup = null,
  onRestoreComplete,
  onShowToast,
}) => {
  const isAndroidNative = isNativeAndroidRuntime();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [sourceTreeUri, setSourceTreeUri] = useState<string | null>(null);
  const [sourceFolderLabel, setSourceFolderLabel] = useState<string | null>(null);
  const [validation, setValidation] = useState<BackupValidationResult | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialLookup?.found && initialLookup.validation) {
      setSourceLabel(`Reverie/Backups/${initialLookup.fileName || 'reverie-backup.json'}`);
      setSourceTreeUri(initialLookup.treeUri || null);
      setSourceFolderLabel(initialLookup.inspection?.folderLabel || null);
      setValidation(initialLookup.validation);
      setRestoreMode('merge');
      setReplaceConfirmed(false);
      setErrorMessage(
        initialLookup.validation.valid
          ? null
          : initialLookup.validation.errors[0] || 'Backup validation failed.'
      );
    }
  }, [isOpen, initialLookup]);

  const resetModalState = () => {
    setSourceLabel('');
    setSourceTreeUri(null);
    setSourceFolderLabel(null);
    setValidation(null);
    setRestoreMode('merge');
    setReplaceConfirmed(false);
    setIsValidating(false);
    setIsRestoring(false);
    setErrorMessage(null);
  };

  const handleClose = () => {
    if (isRestoring) return;
    resetModalState();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsValidating(true);
    setErrorMessage(null);
    setValidation(null);
    setReplaceConfirmed(false);
    setSourceTreeUri(null);
    setSourceFolderLabel(null);
    setSourceLabel(file.name);

    try {
      const text = await file.text();
      const result = await validateAndPreviewBackupJson(text);
      setValidation(result);
      if (!result.valid) {
        setErrorMessage(result.errors[0] || 'Backup file validation failed.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to read selected JSON file.');
    } finally {
      setIsValidating(false);
    }
  };

  const handleScanAndroidFolder = async (pickNew: boolean) => {
    setIsValidating(true);
    setErrorMessage(null);
    setValidation(null);
    setReplaceConfirmed(false);

    try {
      const lookup = await loadAndroidRecoveryBackupForPreview(pickNew);
      if (!lookup.ok || !lookup.found || !lookup.validation) {
        setErrorMessage(lookup.error || 'No valid REVERIE backup found in selected folder.');
        return;
      }

      setSourceLabel(`Reverie/Backups/${lookup.fileName || 'reverie-backup.json'}`);
      setSourceTreeUri(lookup.treeUri || null);
      setSourceFolderLabel(lookup.inspection?.folderLabel || null);
      setValidation(lookup.validation);
      if (!lookup.validation.valid) {
        setErrorMessage(lookup.validation.errors[0] || 'Backup validation failed.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed reading recovery folder.');
    } finally {
      setIsValidating(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!validation?.valid || !validation.normalizedData) return;
    if (restoreMode === 'replace' && !replaceConfirmed) {
      setErrorMessage('Please confirm that you want to replace your current library and settings.');
      return;
    }
    setIsRestoring(true);
    setErrorMessage(null);

    try {
      const outcome = await executeValidatedRestore(
        validation.normalizedData,
        restoreMode,
        restoreMode === 'replace' ? { confirmedReplace: true } : undefined
      );
      if (!outcome.ok) {
        setErrorMessage(outcome.error || 'Restore failed safely without altering your current library.');
        return;
      }

      if (sourceTreeUri) {
        storageManager.updateRecoveryState({
          recoveryFolderUri: sourceTreeUri,
          recoveryFolderLabel:
            sourceFolderLabel ||
            storageManager.getRecoveryState().recoveryFolderLabel ||
            'Selected Recovery Folder',
          recoveryConfigured: true,
          recoverySkipped: false,
        });
      }

      await onRestoreComplete({
        restoredBooks: outcome.restoredBooks,
        missingBinariesCount: outcome.missingBinariesCount,
        restoredProfileId: outcome.restoredProfileId,
      });

      onShowToast?.(
        'success',
        'REVERIE Library Restored',
        outcome.missingBinariesCount > 0
          ? `Restored ${outcome.restoredBooks} book records, notes, bookmarks & streaks. Local PDF/EPUB files can be re-linked anytime you open a book.`
          : `Restored ${outcome.restoredBooks} books, shelves, notes, bookmarks & reading streaks.`
      );

      resetModalState();
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unexpected restore error.');
    } finally {
      setIsRestoring(false);
    }
  };

  const preview = validation?.preview;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={handleClose}
      disableEscape={isRestoring}
      closeOnBackdrop={!isRestoring}
      ariaLabelledBy="restore-backup-modal-title"
      panelClassName="apple-glass-frosted rounded-3xl max-w-lg w-full p-5 sm:p-7 space-y-5 shadow-2xl border border-white/60 dark:border-white/10 text-[#2c241d] dark:text-[#f4efe8] my-auto max-h-[90dvh] overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div>
            <h2 id="restore-backup-modal-title" className="font-display font-bold text-lg sm:text-xl leading-tight">
              Restore REVERIE Library
            </h2>
            <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
              Inspect and validate a profile backup before restoring books, covers, notes, and streaks.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isRestoring}
          onClick={handleClose}
          aria-label="Close restore modal"
          className="p-2 rounded-xl glass-pill text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8] transition-colors cursor-pointer disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Step 1: Choose Backup Source */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json,text/plain,application/octet-stream"
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Choose REVERIE backup JSON file"
      />

      <div className={`grid gap-2.5 ${isAndroidNative ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
        <button
          type="button"
          disabled={isValidating || isRestoring}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[46px] px-4 py-3 rounded-2xl glass-pill hover:border-amber-500/45 text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-60 cursor-pointer"
        >
          {isValidating ? (
            <RefreshCw className="w-4 h-4 animate-spin text-[#b45309] dark:text-amber-400" />
          ) : (
            <Upload className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
          )}
          <span>Import Backup File (.json)</span>
        </button>

        {isAndroidNative && (
          <button
            type="button"
            disabled={isValidating || isRestoring}
            onClick={() => handleScanAndroidFolder(true)}
            className="min-h-[46px] px-4 py-3 rounded-2xl glass-button-primary text-white text-xs font-bold shadow-sm flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-60 cursor-pointer"
          >
            <FolderSearch className="w-4 h-4" />
            <span>Select Reverie Recovery Folder</span>
          </button>
        )}
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs font-semibold flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Step 2: Validation Preview & Confirmation */}
      {validation?.valid && preview && (
        <div className="space-y-4 animate-in fade-in duration-200">
          <div className="p-4 rounded-2xl surface-inset space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{sourceLabel || 'REVERIE Backup'}</p>
                <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                  {preview.exportedAt
                    ? `Exported ${new Date(preview.exportedAt).toLocaleString()}`
                    : 'Export timestamp unavailable'}
                </p>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 ${
                  preview.checksumValid
                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Backup v{preview.backupVersion}
                {preview.appVersion ? ` • App v${preview.appVersion}` : ''}
                {preview.checksumVerified ? (preview.checksumValid ? ' • Verified' : ' • Modified') : ''}
              </span>
            </div>

            {/* Associated Recovery Profile ID */}
            <div className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="flex items-center gap-1.5 font-semibold text-[#6b5d4d] dark:text-[#b3a99b]">
                <Fingerprint className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                <span>Profile ID:</span>
                <code className="font-mono font-bold text-[#2c241d] dark:text-[#f4efe8]">
                  {preview.profileId ? formatProfileIdShort(preview.profileId) : 'Legacy (none)'}
                </code>
              </span>
              {preview.matchesCurrentProfile !== null && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    preview.matchesCurrentProfile
                      ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-[#92400e] dark:text-amber-300'
                  }`}
                >
                  {preview.matchesCurrentProfile ? 'Matches This Device' : 'Different Profile ID'}
                </span>
              )}
            </div>

            {/* Record Counts Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs pt-1">
              <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-center gap-2">
                <BookOpen className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                <div>
                  <div className="font-bold tabular-nums">{preview.booksCount} Books</div>
                  <div className="text-[10px] text-[#6b5d4d] dark:text-[#b3a99b]">
                    {preview.customCoversCount} custom covers
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-center gap-2">
                <Layers className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                <div>
                  <div className="font-bold tabular-nums">{preview.librariesCount} Spaces</div>
                  <div className="text-[10px] text-[#6b5d4d] dark:text-[#b3a99b]">Themes saved</div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-center gap-2">
                <Bookmark className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                <div>
                  <div className="font-bold tabular-nums">{preview.bookmarksCount} Bookmarks</div>
                  <div className="text-[10px] text-[#6b5d4d] dark:text-[#b3a99b]">With stickers</div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-center gap-2">
                <StickyNote className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                <div>
                  <div className="font-bold tabular-nums">{preview.notesCount} Notes</div>
                  <div className="text-[10px] text-[#6b5d4d] dark:text-[#b3a99b]">
                    {preview.progressCount} progress logs
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-center gap-2">
                <Flame className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold tabular-nums">
                    {preview.streakDaysCount} Streak Days
                  </div>
                  <div className="text-[10px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    {preview.sessionsCount} sessions • {preview.darkMode === null ? 'Theme' : preview.darkMode ? 'Dark' : 'Light'}
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-center gap-2">
                <StreakSnowflakeIcon className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold tabular-nums">
                    {preview.streakFreezeTokensCount}{' '}
                    {preview.streakFreezeTokensCount === 1 ? 'Freeze Card' : 'Freeze Cards'}
                  </div>
                  <div className="text-[10px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    {preview.frozenDatesCount}{' '}
                    {preview.frozenDatesCount === 1 ? 'frozen day' : 'frozen days'} saved
                  </div>
                </div>
              </div>
            </div>
          </div>

          {preview.isOlderThanLocalData && (
            <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-[#92400e] dark:text-amber-200 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#b45309] dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-bold">Older Backup Detected</p>
                <p className="text-[11px] leading-relaxed">
                  Backup exported{' '}
                  <strong>
                    {preview.exportedAt
                      ? new Date(preview.exportedAt).toLocaleString()
                      : 'at an earlier time'}
                  </strong>
                  , which is older than recent changes in this library.{' '}
                  <strong>Merge</strong> protects your newer local records;{' '}
                  <strong>Replace</strong> will overwrite them with this backup.
                </p>
              </div>
            </div>
          )}

          {validation.warnings
            .filter((w) => !w.startsWith('Older Backup Detected:'))
            .map((w, idx) => (
              <div
                key={idx}
                className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[#92400e] dark:text-amber-300 text-[11px] font-medium flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{w}</span>
              </div>
            ))}

          {preview.missingBinariesCount > 0 && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[#92400e] dark:text-amber-300 text-[11px] font-medium flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>{preview.missingBinariesCount}</strong> restored book record(s) do not have PDF/EPUB binaries cached in this installation yet. Metadata, covers, progress, bookmarks &amp; notes restore immediately—re-select the file on your device whenever you open one of those books.
              </span>
            </div>
          )}

          {/* Explicit Restore Mode Choice */}
          <div className="space-y-2">
            <label className="text-xs font-bold block">Restore Mode:</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                aria-pressed={restoreMode === 'merge'}
                onClick={() => {
                  setRestoreMode('merge');
                  setReplaceConfirmed(false);
                }}
                className={`p-3.5 rounded-2xl text-left border-2 transition-all cursor-pointer flex items-start justify-between gap-2.5 ${
                  restoreMode === 'merge'
                    ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-2 ring-amber-500/35 shadow-md'
                    : 'border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] opacity-75 hover:opacity-100 hover:border-amber-500/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-display font-bold text-xs flex items-center gap-1.5">
                    <span>Merge with Current</span>
                  </div>
                  <div className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
                    Protects newer local books, spaces, notes &amp; settings; imports only newer or missing records.
                  </div>
                </div>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border transition-colors ${
                    restoreMode === 'merge'
                      ? 'bg-amber-500 border-amber-500 text-white'
                      : 'border-black/25 dark:border-white/25 bg-transparent'
                  }`}
                >
                  {restoreMode === 'merge' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={restoreMode === 'replace'}
                onClick={() => {
                  setRestoreMode('replace');
                  setReplaceConfirmed(false);
                }}
                className={`p-3.5 rounded-2xl text-left border-2 transition-all cursor-pointer flex items-start justify-between gap-2.5 ${
                  restoreMode === 'replace'
                    ? '!border-amber-500 !bg-amber-500/15 dark:!bg-amber-500/20 ring-2 ring-amber-500/35 shadow-md'
                    : 'border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] opacity-75 hover:opacity-100 hover:border-amber-500/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-display font-bold text-xs flex items-center gap-1.5">
                    <span>Replace Library &amp; Profile</span>
                  </div>
                  <div className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
                    Overwrites current metadata &amp; profile with this backup while keeping cached PDF/EPUB files intact.
                  </div>
                </div>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border transition-colors ${
                    restoreMode === 'replace'
                      ? 'bg-amber-500 border-amber-500 text-white'
                      : 'border-black/25 dark:border-white/25 bg-transparent'
                  }`}
                >
                  {restoreMode === 'replace' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </span>
              </button>
            </div>
          </div>

          {restoreMode === 'replace' && (
            <label className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/35 text-xs flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={replaceConfirmed}
                onChange={(e) => setReplaceConfirmed(e.target.checked)}
                disabled={isRestoring}
                className="mt-0.5 rounded border-red-500/50 text-red-600 focus:ring-red-500 shrink-0"
              />
              <span className="text-[#7f1d1d] dark:text-red-200 leading-relaxed">
                <strong>Explicit Confirmation Required:</strong> I understand replacing will overwrite my current library metadata, notes, bookmarks, settings, and profile with this backup
                {preview.exportedAt
                  ? ` (exported ${new Date(preview.exportedAt).toLocaleString()})`
                  : ''}
                . Cached PDF/EPUB binaries remain intact.
              </span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/40 dark:border-white/10">
            <button
              type="button"
              disabled={isRestoring}
              onClick={handleClose}
              className="px-4 py-2 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isRestoring || (restoreMode === 'replace' && !replaceConfirmed)}
              onClick={handleConfirmRestore}
              className="px-5 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold shadow-md flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isRestoring ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
              <span>
                {isRestoring
                  ? 'Restoring...'
                  : restoreMode === 'replace'
                  ? 'Confirm & Replace'
                  : 'Confirm & Restore'}
              </span>
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  );
};
