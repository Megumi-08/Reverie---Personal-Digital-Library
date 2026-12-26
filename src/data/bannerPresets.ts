import hearthStudyImg from '../assets/images/banner_hearth_study_1795256775966.jpg';
import rainConservatoryImg from '../assets/images/banner_rain_conservatory_1795256775530.jpg';
import amberAthenaeumImg from '../assets/images/banner_amber_athenaeum_1795256775394.jpg';
import { HomeBannerPresetId, HomeBannerSettings } from '../types';

export interface HomeBannerPreset {
  id: HomeBannerPresetId;
  name: string;
  subtitle: string;
  imageUrl: string;
  fallbackGradient: string;
}

export const HOME_BANNER_PRESETS: HomeBannerPreset[] = [
  {
    id: 'hearth-study',
    name: 'Candlelit Study Hearth',
    subtitle: 'Warm brass lantern beside walnut shelves and stoneware tea',
    imageUrl: hearthStudyImg,
    fallbackGradient:
      'radial-gradient(circle at 72% 38%, rgba(217,119,6,0.34), transparent 55%), linear-gradient(135deg, #1b1410 0%, #2a1c12 52%, #0e0c0a 100%)',
  },
  {
    id: 'rain-conservatory',
    name: 'Moonlit Rain Conservatory',
    subtitle: 'Misty iron-framed glass window, evergreens, and golden lamp',
    imageUrl: rainConservatoryImg,
    fallbackGradient:
      'radial-gradient(circle at 75% 42%, rgba(245,158,11,0.28), transparent 52%), linear-gradient(135deg, #131c24 0%, #1b2830 48%, #0a0f14 100%)',
  },
  {
    id: 'amber-athenaeum',
    name: 'Golden Hour Athenaeum',
    subtitle: 'Late-afternoon sunbeams across classical oak reading tables',
    imageUrl: amberAthenaeumImg,
    fallbackGradient:
      'radial-gradient(circle at 68% 30%, rgba(217,119,6,0.36), transparent 58%), linear-gradient(135deg, #241a12 0%, #3a2617 48%, #100c09 100%)',
  },
];

export const DEFAULT_HOME_BANNER: HomeBannerSettings = {
  mode: 'preset',
  presetId: 'hearth-study',
};

export function resolveHomeBannerAsset(homeBanner?: HomeBannerSettings): {
  imageUrl: string;
  fallbackGradient: string;
  alt: string;
} {
  const effective = homeBanner || DEFAULT_HOME_BANNER;
  const preset =
    HOME_BANNER_PRESETS.find((p) => p.id === effective.presetId) || HOME_BANNER_PRESETS[0];

  if (effective.mode === 'custom' && effective.customUrl && effective.customUrl.startsWith('data:image/')) {
    return {
      imageUrl: effective.customUrl,
      fallbackGradient: preset.fallbackGradient,
      alt: 'Custom Home greeting backdrop',
    };
  }

  return {
    imageUrl: preset.imageUrl,
    fallbackGradient: preset.fallbackGradient,
    alt: preset.name,
  };
}
