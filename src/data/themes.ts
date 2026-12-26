import { LibraryTheme } from '../types';

export const LIBRARY_THEMES: Record<string, LibraryTheme> = {
  'british-library': {
    id: 'british-library',
    name: 'British Reading Room',
    description: 'Mahogany desk, green lampshade #4 glow, crimson leather & classic brass',
    bgClass: 'bg-[#F9F7F2] dark:bg-[#09090b]',
    cardBg: 'bg-white dark:bg-[#111114] border-[#E5E1D8] dark:border-white/[0.08] shadow-[0_10px_40px_-15px_rgba(0,0,0,0.05)]',
    shelfClass: 'wooden-shelf',
    textClass: 'text-[#2D2A26] dark:text-[#F4F4F5]',
    accentColor: '#d97706',
    roomBgClass: 'bg-[#12100e] text-[#f4efe8]',
  },
  'aurora': {
    id: 'aurora',
    name: 'Aurora Cabin',
    description: 'Turquoise Northern Lights view over snowy fjords & cozy glass cabin',
    bgClass: 'bg-[#0f172a] dark:bg-[#070a12]',
    cardBg: 'bg-[#1e293b]/90 border-[#334155] shadow-[0_10px_30px_-10px_rgba(56,189,248,0.1)]',
    shelfClass: 'dark-shelf',
    textClass: 'text-[#f1f5f9]',
    accentColor: '#38bdf8',
    roomBgClass: 'bg-[#070a12] text-[#e2e8f0]',
  },
  'medieval': {
    id: 'medieval',
    name: 'Medieval Cathedral',
    description: 'Gothic stone arches, stained glass window, flickering candles & ancient oak',
    bgClass: 'bg-[#F2EDE4] dark:bg-[#0a0a0d]',
    cardBg: 'bg-white dark:bg-[#121216] border-[#E0D8CC] dark:border-white/[0.08]',
    shelfClass: 'wooden-shelf',
    textClass: 'text-[#2D2A26] dark:text-[#F4F4F5]',
    accentColor: '#8C8475',
    roomBgClass: 'bg-[#12100e] text-[#f5eedf]',
  },
  'fireplace-study': {
    id: 'fireplace-study',
    name: 'Cosy Hearth Study',
    description: 'Dark mahogany bookcases, glowing fireplace hearth, tea table & warm floor lamps',
    bgClass: 'bg-[#1c1612] dark:bg-[#120e0b]',
    cardBg: 'bg-[#2b221c] border-[#42352b] text-[#f5eedf] shadow-lg',
    shelfClass: 'dark-shelf',
    textClass: 'text-[#f5eedf]',
    accentColor: '#f59e0b',
    roomBgClass: 'bg-[#17110d] text-[#f5eedf]',
  },
};


