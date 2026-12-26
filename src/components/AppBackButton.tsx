import React from 'react';
import { ChevronLeft } from 'lucide-react';

interface AppBackButtonProps {
  onClick: () => void;
  label?: string;
  className?: string;
}

export const AppBackButton: React.FC<AppBackButtonProps> = ({
  onClick,
  label = 'Back',
  className = '',
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Go back${label && label !== 'Back' ? ` to ${label}` : ''}`}
      className={`inline-flex items-center gap-1 min-h-9 px-3 py-1.5 rounded-full bg-white/80 dark:bg-[#221C30]/85 hover:bg-white dark:hover:bg-[#2E2640] border border-[#231A26]/10 dark:border-white/12 text-[#231A26] dark:text-[#F6F2FA] text-xs font-bold shadow-xs backdrop-blur-md transition-all active:scale-95 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C] dark:focus-visible:ring-[#FB923C] ${className}`}
    >
      <ChevronLeft className="w-4 h-4 -ml-0.5 text-[#C2410C] dark:text-[#FB923C] shrink-0" />
      <span>{label}</span>
    </button>
  );
};
