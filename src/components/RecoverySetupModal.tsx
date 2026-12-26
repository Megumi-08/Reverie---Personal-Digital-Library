import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  FolderCheck,
  FolderPlus,
  HardDrive,
  CheckCircle2,
  Download,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  Unplug,
  RotateCcw,
  Fingerprint,
  X,
} from 'lucide-react';
import { ModalShell } from './ModalShell';
import { isNativeAndroidRuntime } from '../native/reverieRecovery';
import {
  disconnectAndroidRecoveryFolder,
  pickAndroidRecoveryFolder,
} from '../services/androidRecoveryBridge';
import {
  BrowserStorageReport,
  checkBrowserPersistence,
  formatStorageBytes,
  requestBrowserPersistence,
} from '../services/browserPersistence';
import {
  describeRecoveryFolderStructure,
  initializeRecoveryFolderStructure,
  inspectRecoveryFolder,
  RecoveryFolderInspection,
} from '../services/recoveryFolder';
import { RecoveryStorageState, storageManager } from '../services/storageManager';
import {
  downloadReverieBackupV2,
  writeBackupToAndroidRecoveryFolder,
} from '../services/backupService';
import {
  AndroidFolderRestoreLookup,
  inspectAndroidFolderBackupByUri,
} from '../services/restoreService';
import {
  evaluatePlatformStorageProtection,
  PlatformProtectionSnapshot,
} from '../services/platformStorageProtection';
import { APP_VERSION, formatProfileIdShort } from '../services/localProfile';

interface RecoverySetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenRestoreBackup?: (preloadedLookup?: AndroidFolderRestoreLookup) => void;
  initialDetectedBackup?: AndroidFolderRestoreLookup | null;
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

export const RecoverySetupModal: React.FC<RecoverySetupModalProps> = ({
  isOpen,
  onClose,
  onOpenRestoreBackup,
  onBackupDownloaded,
  initialDetectedBackup = null,
  onShowToast,
}) => {
  const isAndroidNative = isNativeAndroidRuntime();
  const [recoveryState, setRecoveryState] = useState<RecoveryStorageState>(() =>
    storageManager.getRecoveryState()
  );
  const [browserReport, setBrowserReport] = useState<BrowserStorageReport | null>(null);
  const [protectionSnapshot, setProtectionSnapshot] = useState<PlatformProtectionSnapshot | null>(
    null
  );
  const [folderInspection, setFolderInspection] = useState<RecoveryFolderInspection | null>(null);
  const [detectedExistingBackup, setDetectedExistingBackup] = useState<{
    treeUri: string;
    folderName: string;
    lookup: AndroidFolderRestoreLookup;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStatusError(null);
    const current = storageManager.getRecoveryState();
    setRecoveryState(current);

    if (initialDetectedBackup?.inspection?.hasRecoverableData && current.recoveryFolderUri) {
      setDetectedExistingBackup({
        treeUri: current.recoveryFolderUri,
        folderName:
          initialDetectedBackup.inspection.folderLabel ||
          current.recoveryFolderLabel ||
          'Selected Folder',
        lookup: initialDetectedBackup,
      });
    } else {
      setDetectedExistingBackup(null);
    }

    const unsubscribe = storageManager.subscribe(() => {
      setRecoveryState(storageManager.getRecoveryState());
    });

    evaluatePlatformStorageProtection()
      .then((snap) => {
        setProtectionSnapshot(snap);
        setBrowserReport(snap.storageReport);
      })
      .catch(() => {
        checkBrowserPersistence()
          .then(setBrowserReport)
          .catch(() => {});
      });

    if (isAndroidNative && current.recoveryFolderUri) {
      inspectRecoveryFolder()
        .then(setFolderInspection)
        .catch(() => {});
    }

    return unsubscribe;
  }, [isOpen, isAndroidNative, initialDetectedBackup]);

  const folderLayout = describeRecoveryFolderStructure(recoveryState.recoveryFolderLabel);

  const finalizeFolderSetupWithWrite = async (treeUri: string, folderName?: string) => {
    storageManager.updateRecoveryState({
      recoveryFolderUri: treeUri,
      recoveryFolderLabel: folderName || 'Selected Recovery Folder',
      recoveryConfigured: true,
      recoverySkipped: false,
    });

    const initRes = await initializeRecoveryFolderStructure(treeUri);
    if (!initRes.ok) {
      setStatusError(initRes.error || 'Failed to prepare Reverie recovery folders.');
      return;
    }

    const writeRes = await writeBackupToAndroidRecoveryFolder({ treeUri, includeDatedCopy: true });
    const inspection = await inspectRecoveryFolder(treeUri);
    setFolderInspection(inspection);
    if (!writeRes.ok) {
      setStatusError(
        writeRes.error || 'Folder connected, but the initial backup could not be verified.'
      );
      return;
    }
    setDetectedExistingBackup(null);
    onShowToast?.(
      'success',
      'Recovery Folder Connected',
      `REVERIE recovery subfolders and backup are saved inside ${folderName || 'selected folder'}.`
    );
  };

  const handleChooseAndroidFolder = async () => {
    setIsBusy(true);
    setStatusError(null);
    const wasConfiguredBeforePick = recoveryState.recoveryConfigured;
    try {
      const picked = await pickAndroidRecoveryFolder({ deferConfigure: true });
      if (picked.cancelled) return;
      if (!picked.granted || !picked.treeUri) {
        setStatusError(picked.error || 'Could not obtain read & write access to the selected folder.');
        return;
      }

      // Inspect existing recovery data BEFORE marking configured or overwriting manifest/backup files
      const existingLookup = await inspectAndroidFolderBackupByUri(picked.treeUri);
      const currentProfileId = await storageManager.getLocalProfileId();
      const detectedProfileId =
        existingLookup.inspection?.manifest?.profileId ||
        existingLookup.validation?.preview?.profileId ||
        null;

      const hasExistingProfileData = Boolean(existingLookup.inspection?.hasRecoverableData);
      const isDifferentOrFresh =
        !wasConfiguredBeforePick ||
        (detectedProfileId !== null && detectedProfileId !== currentProfileId);

      if (hasExistingProfileData && isDifferentOrFresh) {
        setFolderInspection(existingLookup.inspection || null);
        setDetectedExistingBackup({
          treeUri: picked.treeUri,
          folderName: picked.folderName || 'Selected Folder',
          lookup: existingLookup,
        });
        return;
      }

      await finalizeFolderSetupWithWrite(picked.treeUri, picked.folderName);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to configure recovery folder.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmOverwriteFolderBackup = async () => {
    if (!detectedExistingBackup) return;
    setIsBusy(true);
    setStatusError(null);
    try {
      await finalizeFolderSetupWithWrite(
        detectedExistingBackup.treeUri,
        detectedExistingBackup.folderName
      );
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to initialize recovery folder.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisconnectAndroidFolder = async () => {
    setIsBusy(true);
    setStatusError(null);
    try {
      await disconnectAndroidRecoveryFolder();
      setFolderInspection(null);
      setDetectedExistingBackup(null);
      onShowToast?.('info', 'Recovery Folder Disconnected', 'Local backups remain untouched on disk.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleEnableBrowserPersistence = async () => {
    setIsBusy(true);
    setStatusError(null);
    try {
      const report = await requestBrowserPersistence();
      setBrowserReport(report);
      storageManager.updateRecoveryState({
        recoveryConfigured: report.isPersistent,
        recoverySkipped: !report.isPersistent ? recoveryState.recoverySkipped : false,
      });

      if (report.isPersistent) {
        onShowToast?.(
          'success',
          'Persistent Browser Storage Active',
          'Your browser granted durable storage protection for REVERIE.'
        );
      } else {
        onShowToast?.(
          'info',
          'Best-Effort Storage Mode',
          'This browser limits automatic persistence. Download periodic JSON backups to safeguard your library.'
        );
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleDownloadQuickBackup = async () => {
    setIsBusy(true);
    setStatusError(null);
    try {
      const result = await downloadReverieBackupV2();
      if (onBackupDownloaded) {
        onBackupDownloaded({
          fileName: result.fileName,
          destination: 'browser-download',
        });
      } else {
        onShowToast?.(
          'success',
          'Backup File Ready',
          `Saved ${result.fileName} (${result.payload.summary.booksCount} books, ${result.payload.summary.streakDaysCount} streak days).`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export REVERIE backup JSON.';
      setStatusError(msg);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSkip = () => {
    storageManager.updateRecoveryState({
      recoverySkipped: true,
    });
    onClose();
  };

  const detectedManifest = detectedExistingBackup?.lookup.inspection?.manifest;
  const detectedPreview = detectedExistingBackup?.lookup.validation?.preview;
  const detectedProfileId = detectedManifest?.profileId || detectedPreview?.profileId || null;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={handleSkip}
      ariaLabelledBy="recovery-setup-modal-title"
      panelClassName="apple-glass-frosted rounded-3xl max-w-lg w-full p-5 sm:p-7 space-y-5 shadow-2xl border border-white/60 dark:border-white/10 text-[#2c241d] dark:text-[#f4efe8] my-auto max-h-[90dvh] overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 id="recovery-setup-modal-title" className="font-display font-bold text-lg sm:text-xl leading-tight">
              Local Library Protection
            </h2>
            <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
              Keep covers, spaces, bookmarks, notes, reading progress, and streaks safe.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSkip}
          aria-label="Close recovery setup"
          className="p-2 rounded-xl glass-pill text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#2c241d] dark:hover:text-[#f4efe8] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Local Anonymous UUID Identity & Detected Environment Strip */}
      <div className="px-3.5 py-2.5 rounded-2xl surface-inset flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-[#6b5d4d] dark:text-[#b3a99b] flex items-center gap-1.5">
          <Fingerprint className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
          <span>Local Profile ID:</span>
          <code className="font-mono font-bold text-[#2c241d] dark:text-[#f4efe8]">
            {formatProfileIdShort(recoveryState.profileId)}
          </code>
        </span>
        <span className="text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
          {protectionSnapshot?.environmentLabel || 'Checking platform...'} • App v{APP_VERSION}
        </span>
      </div>

      {/* Platform Alerts (Capacity Warning, Storage Unavailable, or Revoked/Missing Android SAF) */}
      {protectionSnapshot?.warnings
        .filter((w) => w.severity === 'critical' || (w.severity === 'warning' && w.id !== 'browser-best-effort'))
        .map((warning) => (
          <div
            key={warning.id}
            className={`p-3 rounded-2xl border text-xs flex items-start gap-2 ${
              warning.severity === 'critical'
                ? 'bg-red-500/10 border-red-500/30 text-red-800 dark:text-red-200'
                : 'bg-amber-500/12 border-amber-500/35 text-[#92400e] dark:text-amber-200'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">{warning.title}</p>
              <p className="text-[11px] leading-relaxed">{warning.message}</p>
            </div>
          </div>
        ))}

      {/* Existing Profile Found Confirmation Panel (never auto-overwrites!) */}
      {isAndroidNative && detectedExistingBackup && (
        <div className="p-4 rounded-2xl bg-amber-500/12 border border-amber-500/35 space-y-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-display font-bold text-sm text-[#92400e] dark:text-amber-300">
                Existing Recovery Profile Detected
              </p>
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5">
                Found REVERIE recovery data in <strong>{detectedExistingBackup.folderName}</strong>. Nothing has been overwritten.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px] p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
            <div>
              <span className="text-[#6b5d4d] dark:text-[#b3a99b]">Profile ID: </span>
              <code className="font-mono font-bold">
                {detectedProfileId ? formatProfileIdShort(detectedProfileId) : 'Legacy backup'}
              </code>
            </div>
            <div>
              <span className="text-[#6b5d4d] dark:text-[#b3a99b]">Version: </span>
              <span className="font-bold">
                App v{detectedManifest?.appVersion || detectedPreview?.appVersion || '1.0.0'} • Backup v
                {detectedManifest?.backupVersion || detectedPreview?.backupVersion || 2}
              </span>
            </div>
            <div>
              <span className="text-[#6b5d4d] dark:text-[#b3a99b]">Snapshot: </span>
              <span className="font-bold">
                {detectedPreview
                  ? `${detectedPreview.booksCount} books, ${detectedPreview.notesCount} notes`
                  : detectedManifest
                  ? `${detectedManifest.counts.books} books, ${detectedManifest.counts.notes} notes`
                  : `${detectedExistingBackup.lookup.inspection?.backupFiles.length || 0} backup file(s)`}
              </span>
            </div>
            <div>
              <span className="text-[#6b5d4d] dark:text-[#b3a99b]">Saved: </span>
              <span className="font-bold">
                {detectedManifest?.timestamp || detectedPreview?.exportedAt
                  ? new Date(
                      (detectedManifest?.timestamp || detectedPreview?.exportedAt) as string
                    ).toLocaleDateString()
                  : 'Available'}
              </span>
            </div>
          </div>

          {detectedExistingBackup.lookup.inspection &&
            (detectedExistingBackup.lookup.inspection.manifestStatus === 'missing' ||
              detectedExistingBackup.lookup.inspection.manifestStatus === 'invalid') && (
              <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] flex items-start gap-2 text-[#92400e] dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {detectedExistingBackup.lookup.inspection.manifestIssues[0] ||
                    'Manifest was missing or invalid, but backup JSON files are still accessible for restoration.'}
                </span>
              </div>
            )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onOpenRestoreBackup && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  const preloaded = detectedExistingBackup.lookup;
                  onOpenRestoreBackup(preloaded);
                  onClose();
                }}
                className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl glass-button-primary text-white text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Existing Profile</span>
              </button>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={handleConfirmOverwriteFolderBackup}
              className="min-h-[40px] px-3.5 py-2 rounded-xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8] cursor-pointer disabled:opacity-60"
            >
              Use Current Library Here
            </button>
          </div>
        </div>
      )}

      {/* Platform-specific setup body */}
      {isAndroidNative ? (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl surface-inset space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-bold flex items-center gap-1.5">
                <FolderCheck className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                Android Recovery Folder
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  recoveryState.recoveryConfigured
                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                    : protectionSnapshot?.safHealth?.state === 'revoked' ||
                      protectionSnapshot?.safHealth?.state === 'missing-folder'
                    ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30'
                    : 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                }`}
              >
                {recoveryState.recoveryConfigured
                  ? 'Connected'
                  : protectionSnapshot?.safHealth?.state === 'revoked'
                  ? 'Permission Revoked'
                  : protectionSnapshot?.safHealth?.state === 'missing-folder'
                  ? 'Folder Missing'
                  : protectionSnapshot?.safHealth?.state === 'read-only'
                  ? 'Read-Only Folder'
                  : 'Not Connected'}
              </span>
            </div>

            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed">
              Grant access to a folder (for example <strong>Documents</strong>) so REVERIE can save lightweight recovery metadata inside <code className="font-mono">Reverie/</code>. If you ever reinstall REVERIE, re-select this folder to identify and restore your profile.
            </p>

            {recoveryState.recoveryFolderLabel && (
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-900 dark:text-emerald-200 text-[11px] font-semibold flex items-center justify-between gap-2">
                <span className="truncate">Active folder: {recoveryState.recoveryFolderLabel}</span>
                {folderInspection?.hasRecoverableData && (
                  <span className="shrink-0 text-[10px] uppercase tracking-wider font-bold">
                    {folderInspection.backupFiles.length} backup(s)
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-2xl surface-inset space-y-1.5 text-[11px]">
            <p className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Folder Layout Created:</p>
            {folderLayout.folders.map((entry) => (
              <div key={entry.path} className="flex flex-col">
                <code className="font-mono text-[#b45309] dark:text-amber-400">{entry.path}</code>
                <span className="text-[#6b5d4d] dark:text-[#b3a99b]">{entry.purpose}</span>
              </div>
            ))}
            <p className="pt-1 text-[#6b5d4d] dark:text-[#b3a99b] italic">{folderLayout.note}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleChooseAndroidFolder}
              className="flex-1 min-h-[42px] px-4 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold shadow-md flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              {isBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FolderPlus className="w-4 h-4" />}
              <span>
                {recoveryState.recoveryConfigured ? 'Change Recovery Folder' : 'Choose Recovery Folder'}
              </span>
            </button>

            {recoveryState.recoveryConfigured && !detectedExistingBackup && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={async () => {
                    setIsBusy(true);
                    setStatusError(null);
                    try {
                      const res = await writeBackupToAndroidRecoveryFolder({
                        treeUri: recoveryState.recoveryFolderUri,
                        includeDatedCopy: true,
                      });
                      if (!res.ok) {
                        setStatusError(res.error || 'Could not update backup folder.');
                      } else {
                        const inspection = await inspectRecoveryFolder(recoveryState.recoveryFolderUri);
                        setFolderInspection(inspection);
                        onShowToast?.('success', 'Backup Saved', 'Updated Reverie/Backups/ and manifest.');
                      }
                    } finally {
                      setIsBusy(false);
                    }
                  }}
                  className="min-h-[42px] px-3.5 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
                  <span>Back Up Now</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleDisconnectAndroidFolder}
                  className="min-h-[42px] px-3.5 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-red-600 dark:hover:text-red-400 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl surface-inset space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-bold flex items-center gap-1.5">
                <HardDrive className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                Browser & PWA Storage
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  browserReport?.isPersistent
                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-[#92400e] dark:text-amber-300 border border-amber-500/30'
                }`}
              >
                {browserReport?.isPersistent
                  ? 'Persistent Protection Active'
                  : 'Best-Effort Browser Storage'}
              </span>
            </div>

            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed">
              Your library stays 100% inside on-device IndexedDB. Enabling persistent storage prevents your browser from clearing book data under disk pressure, and downloading a backup JSON lets you restore your profile anytime.
            </p>

            {browserReport && browserReport.quotaBytes !== null && (
              <p className="text-[11px] font-semibold text-[#2c241d] dark:text-[#f4efe8]">
                Local storage in use: {formatStorageBytes(browserReport.usageBytes)} of{' '}
                {formatStorageBytes(browserReport.quotaBytes)}
                {browserReport.remainingBytes !== null
                  ? ` (${formatStorageBytes(browserReport.remainingBytes)} free)`
                  : ''}
              </p>
            )}

            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
              Offline shell:{' '}
              <strong className="text-[#2c241d] dark:text-[#f4efe8]">
                {protectionSnapshot?.serviceWorkerStatus === 'active'
                  ? 'Service Worker Ready'
                  : protectionSnapshot?.serviceWorkerStatus === 'installing' ||
                    protectionSnapshot?.serviceWorkerStatus === 'registered'
                  ? 'Service Worker Caching...'
                  : 'Reload online once if offline caching is not yet active'}
              </strong>{' '}
              • Browsers cannot write arbitrary folders or back up after closing tabs.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {browserReport?.canPersist && !browserReport.isPersistent ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleEnableBrowserPersistence}
                className="min-h-[42px] px-4 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold shadow-md flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                {isBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>Enable Persistent Storage</span>
              </button>
            ) : (
              <div className="min-h-[42px] px-4 py-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {browserReport?.isPersistent ? 'Persistent Mode Active' : 'Browser Storage Ready'}
                </span>
              </div>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={handleDownloadQuickBackup}
              className="min-h-[42px] px-4 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
              <span>Download Backup (.json)</span>
            </button>
          </div>
        </div>
      )}

      {protectionSnapshot && (
        <div className="p-3 rounded-2xl surface-inset space-y-1.5 text-[11px]">
          <p className="font-bold text-[#2c241d] dark:text-[#f4efe8]">
            {protectionSnapshot.recoveryGuide.title}
          </p>
          <ul className="space-y-1 text-[#6b5d4d] dark:text-[#b3a99b] list-disc pl-4">
            {protectionSnapshot.recoveryGuide.recoverySteps.slice(0, 3).map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ul>
        </div>
      )}

      {statusError && (
        <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs font-semibold flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{statusError}</span>
        </div>
      )}

      {onOpenRestoreBackup && !detectedExistingBackup && (
        <div className="p-3 rounded-2xl surface-inset flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
              Reinstalled or switching devices?
            </p>
            <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
              Restore books, covers, spaces, notes, and streaks from an existing profile backup.
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              onOpenRestoreBackup();
              onClose();
            }}
            className="self-start sm:self-center px-3.5 py-2 rounded-xl glass-pill text-xs font-bold text-[#b45309] dark:text-amber-400 hover:border-amber-500/45 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-60"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restore Backup</span>
          </button>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/40 dark:border-white/10">
        <span className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
          Original PDF & EPUB files are never copied or deleted.
        </span>

        {recoveryState.recoveryConfigured && !detectedExistingBackup ? (
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-2xl glass-button-primary text-white text-xs font-bold shadow-sm cursor-pointer shrink-0"
          >
            Done
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSkip}
            className="px-4 py-2 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8] transition-colors cursor-pointer shrink-0"
          >
            Skip for Now
          </button>
        )}
      </div>
    </ModalShell>
  );
};
