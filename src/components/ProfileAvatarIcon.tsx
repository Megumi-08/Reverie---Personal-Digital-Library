import React, { useState, useEffect } from 'react';
import { User } from 'lucide-react';

export interface AvatarPreset {
  id: string;
  label: string;
  src: string;
}

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { id: 'horse', label: 'Horse', src: '/assets/avatars/avatar-01.png' },
  { id: 'cow', label: 'Cow', src: '/assets/avatars/avatar-02.png' },
  { id: 'duck', label: 'Duckling', src: '/assets/avatars/avatar-03.png' },
  { id: 'chicken', label: 'Chicken', src: '/assets/avatars/avatar-04.png' },
  { id: 'hippo', label: 'Hippo', src: '/assets/avatars/avatar-05.png' },
  { id: 'teddy-bear', label: 'Bear', src: '/assets/avatars/avatar-06.png' },
  { id: 'fluffy-alpaca', label: 'Fluffy Alpaca', src: '/assets/avatars/avatar-07.png' },
  { id: 'frog', label: 'Frog', src: '/assets/avatars/avatar-08.png' },
  { id: 'lion', label: 'Lion', src: '/assets/avatars/avatar-09.png' },
  { id: 'chick', label: 'Yellow Chick', src: '/assets/avatars/avatar-10.png' },
  { id: 'fox', label: 'Red Fox', src: '/assets/avatars/avatar-11.png' },
  { id: 'raccoon', label: 'Raccoon', src: '/assets/avatars/avatar-12.png' },
  { id: 'sheep', label: 'Sheep', src: '/assets/avatars/avatar-13.png' },
  { id: 'zebra', label: 'Zebra', src: '/assets/avatars/avatar-14.png' },
  { id: 'brown-bear', label: 'Bear Cub', src: '/assets/avatars/avatar-15.png' },
  { id: 'pig', label: 'Piglet', src: '/assets/avatars/avatar-16.png' },
  { id: 'penguin', label: 'Penguin', src: '/assets/avatars/avatar-17.png' },
  { id: 'polar-bear', label: 'Polar Bear', src: '/assets/avatars/avatar-18.png' },
  { id: 'giraffe', label: 'Giraffe', src: '/assets/avatars/avatar-19.png' },
  { id: 'rhino', label: 'Rhino', src: '/assets/avatars/avatar-20.png' },
  { id: 'meerkat', label: 'Meerkat', src: '/assets/avatars/avatar-21.png' },
  { id: 'yak', label: 'Yak', src: '/assets/avatars/avatar-22.png' },
  { id: 'monkey', label: 'Monkey', src: '/assets/avatars/avatar-23.png' },
  { id: 'alpaca', label: 'Alpaca', src: '/assets/avatars/avatar-24.png' },
  { id: 'bat', label: 'Bat', src: '/assets/avatars/avatar-25.png' },
  { id: 'eagle', label: 'Eagle', src: '/assets/avatars/avatar-26.png' },
  { id: 'panda', label: 'Panda', src: '/assets/avatars/avatar-27.png' },
  { id: 'capybara', label: 'Capybara', src: '/assets/avatars/avatar-28.png' },
  { id: 'bison', label: 'Bison', src: '/assets/avatars/avatar-29.png' },
  { id: 'beaver', label: 'Beaver', src: '/assets/avatars/avatar-30.png' },
  { id: 'squirrel', label: 'Squirrel', src: '/assets/avatars/avatar-31.png' },
  { id: 'otter', label: 'Otter', src: '/assets/avatars/avatar-32.png' },
  { id: 'pastel-lion', label: 'Sunny Lion', src: '/assets/avatars/avatar-33.png' },
  { id: 'parrot', label: 'Parrot', src: '/assets/avatars/avatar-34.png' },
  { id: 'chipmunk', label: 'Chipmunk', src: '/assets/avatars/avatar-35.png' },
  { id: 'elephant', label: 'Elephant', src: '/assets/avatars/avatar-36.png' },
  { id: 'deer', label: 'Fawn', src: '/assets/avatars/avatar-37.png' },
  { id: 'moose', label: 'Moose', src: '/assets/avatars/avatar-38.png' },
  { id: 'koala', label: 'Koala', src: '/assets/avatars/avatar-39.png' },
  { id: 'fennec', label: 'Fennec Fox', src: '/assets/avatars/avatar-40.png' },
  { id: 'leopard', label: 'Leopard', src: '/assets/avatars/avatar-41.png' },
  { id: 'owl', label: 'Owl', src: '/assets/avatars/avatar-42.png' },
  { id: 'ocelot', label: 'Ocelot', src: '/assets/avatars/avatar-43.png' },
  { id: 'sloth', label: 'Sloth', src: '/assets/avatars/avatar-44.png' },
  { id: 'turkey', label: 'Turkey', src: '/assets/avatars/avatar-45.png' },
  { id: 'alligator', label: 'Alligator', src: '/assets/avatars/avatar-46.png' },
  { id: 'turtle', label: 'Turtle', src: '/assets/avatars/avatar-47.png' },
  { id: 'crocodile', label: 'Crocodile', src: '/assets/avatars/avatar-48.png' },
  { id: 'bunny', label: 'Bunny', src: '/assets/avatars/avatar-49.png' },
  { id: 'mouse', label: 'Mouse', src: '/assets/avatars/avatar-50.png' },
  { id: 'baboon', label: 'Baboon', src: '/assets/avatars/avatar-51.png' },
  { id: 'orangutan', label: 'Orangutan', src: '/assets/avatars/avatar-52.png' },
  { id: 'ostrich', label: 'Ostrich', src: '/assets/avatars/avatar-53.png' },
  { id: 'peacock', label: 'Peacock', src: '/assets/avatars/avatar-54.png' },
] as const;

export const DEFAULT_AVATAR_ID = 'owl';

// Seamless upgrade mapping for profiles created with legacy emblem icons or emojis
const LEGACY_AVATAR_MAP: Record<string, string> = {
  book: 'owl',
  coffee: 'sloth',
  feather: 'owl',
  compass: 'eagle',
  moon: 'bat',
  sun: 'pastel-lion',
  flame: 'fox',
  award: 'lion',
  library: 'panda',
  sparkles: 'bunny',
  '🦉': 'owl',
  '☕': 'sloth',
  '📚': 'panda',
  '📜': 'owl',
  '🏛️': 'panda',
  '🌙': 'bat',
  '⭐': 'lion',
  '🕯️': 'fox',
  '🪄': 'bunny',
  '🌸': 'pastel-lion',
};

export function normalizeAvatarIconId(iconKey?: string): string {
  if (!iconKey) return DEFAULT_AVATAR_ID;
  const mapped = LEGACY_AVATAR_MAP[iconKey] || iconKey;
  if (AVATAR_PRESETS.some((preset) => preset.id === mapped)) {
    return mapped;
  }
  return DEFAULT_AVATAR_ID;
}

export function getAvatarPreset(iconKey?: string): AvatarPreset {
  const normalized = normalizeAvatarIconId(iconKey);
  return (
    AVATAR_PRESETS.find((preset) => preset.id === normalized) ||
    AVATAR_PRESETS.find((preset) => preset.id === DEFAULT_AVATAR_ID) ||
    AVATAR_PRESETS[0]
  );
}

export const ProfileAvatarIcon: React.FC<{
  iconKey?: string;
  className?: string;
  alt?: string;
}> = ({ iconKey, className = 'w-6 h-6', alt }) => {
  const [imgError, setImgError] = useState(false);
  const matched = getAvatarPreset(iconKey);

  useEffect(() => {
    setImgError(false);
  }, [matched.src]);

  if (imgError) {
    return <User className={className} aria-hidden="true" />;
  }

  return (
    <img
      src={matched.src}
      alt={alt ?? matched.label}
      loading="eager"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`${className} object-contain select-none pointer-events-none`}
    />
  );
};
