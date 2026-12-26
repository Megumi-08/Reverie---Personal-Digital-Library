import React, { useState } from 'react';

interface AboutButtonTriggerProps {
  onClick: () => void;
}

export const AboutButtonTrigger: React.FC<AboutButtonTriggerProps> = ({ onClick }) => {
  const [plateError, setPlateError] = useState(false);
  const [catError, setCatError] = useState(false);

  return (
    <div className="mt-6 sm:mt-7 flex items-center justify-start">
      <button
        type="button"
        onClick={onClick}
        aria-label="About the developer and REVERIE, and send feedback"
        className="group relative inline-flex items-center justify-center w-[118px] sm:w-[128px] aspect-[359/146] min-h-[46px] cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 rounded-xl transition-transform duration-150 ease-out hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.97]"
      >
        {/* Whimsical peeking cat perched cleanly on the top-right corner behind the crystal tip */}
        {!catError && (
          <img
            src="/assets/peeking-cat.png"
            alt=""
            aria-hidden="true"
            loading="eager"
            decoding="sync"
            referrerPolicy="no-referrer"
            onError={() => setCatError(true)}
            className="pointer-events-none select-none absolute right-[13%] bottom-[88%] w-[44px] sm:w-[48px] h-auto z-0 drop-shadow-[0_2px_5px_rgba(24,14,32,0.2)] dark:drop-shadow-[0_3px_8px_rgba(0,0,0,0.65)] transition-transform duration-150 ease-out group-hover:-translate-y-0.5"
          />
        )}

        {/* Silver-violet beveled crystal plaque background */}
        {!plateError ? (
          <img
            src="/assets/about-button-plate.png"
            alt=""
            aria-hidden="true"
            loading="eager"
            decoding="sync"
            referrerPolicy="no-referrer"
            onError={() => setPlateError(true)}
            className="pointer-events-none select-none absolute inset-0 z-10 w-full h-full object-contain drop-shadow-[0_6px_14px_rgba(74,40,118,0.22)] dark:drop-shadow-[0_8px_18px_rgba(0,0,0,0.72)] transition-[filter] duration-150 group-hover:brightness-105"
          />
        ) : (
          <span
            aria-hidden="true"
            className="absolute inset-0.5 z-10 rounded-lg bg-gradient-to-br from-[#ede7dc] via-purple-200 to-purple-400 dark:from-[#26222c] dark:via-purple-900 dark:to-purple-700 border border-purple-300/70 shadow-sm"
          />
        )}

        {/* Button Label aligned inside the open left-center of the plate */}
        <span className="relative z-20 pr-5 sm:pr-6 font-display font-bold text-[13px] sm:text-sm tracking-wide text-white drop-shadow-[0_1px_3px_rgba(28,12,48,0.9)] whitespace-nowrap">
          About
        </span>
      </button>
    </div>
  );
};
