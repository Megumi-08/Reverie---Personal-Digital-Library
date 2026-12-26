import React, { useState } from 'react';
import { Download, Smartphone, Share, PlusSquare, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { ModalShell } from './ModalShell';

interface PWAInstallButtonProps {
  compact?: boolean;
  onInstalled?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  onInstalled,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Installed as App
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={async () => {
          const accepted = await install();
          if (accepted) onInstalled?.();
        }}
        className={`inline-flex items-center gap-2 rounded-xl glass-button-primary text-white font-bold shadow-sm transition-all active:scale-95 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-[11px]' : 'px-4 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install REVERIE App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-2 rounded-xl glass-pill text-[#2c241d] dark:text-[#f4efe8] hover:border-amber-500/40 font-bold transition-all active:scale-95 cursor-pointer ${
            compact ? 'px-3 py-1.5 text-[11px]' : 'px-4 py-2 text-xs'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400" />
          <span>Install on iOS</span>
        </button>

        <ModalShell
          isOpen={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          ariaLabelledBy="ios-pwa-guide-title"
          panelClassName="apple-glass-frosted rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-white/60 dark:border-white/10 text-[#2c241d] dark:text-[#f4efe8]"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/20 text-[#b45309] dark:text-amber-400 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 id="ios-pwa-guide-title" className="font-display font-bold text-base">
                Install REVERIE on iPhone / iPad
              </h3>
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                Add to your Home Screen for offline reading
              </p>
            </div>
          </div>

          <ol className="space-y-2.5 text-xs text-[#2c241d] dark:text-[#f4efe8] bg-black/5 dark:bg-white/5 p-3.5 rounded-2xl">
            <li className="flex items-start gap-2.5">
              <Share className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Tap the <strong>Share</strong> icon in your Safari toolbar.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <PlusSquare className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Scroll down and select <strong>Add to Home Screen</strong>.
              </span>
            </li>
          </ol>

          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="w-full py-2.5 rounded-xl glass-button-primary text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            Got it
          </button>
        </ModalShell>
      </>
    );
  }

  return null;
};
