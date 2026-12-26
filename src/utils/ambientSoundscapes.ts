import { AmbientSoundscapeId } from '../types';

export interface SoundscapePreset {
  id: Exclude<AmbientSoundscapeId, 'off'>;
  name: string;
  shortLabel: string;
  description: string;
}

export const SOUNDSCAPE_PRESETS: SoundscapePreset[] = [
  {
    id: 'rain',
    name: 'Rain on Window',
    shortLabel: 'Rain',
    description: 'Soft pattering rainfall against quiet study glass',
  },
  {
    id: 'cafe',
    name: 'Cafe Ambience',
    shortLabel: 'Cafe',
    description: 'Warm distant room murmur and cozy acoustic hum',
  },
  {
    id: 'fireplace',
    name: 'Crackling Hearth',
    shortLabel: 'Hearth',
    description: 'Low ember warmth with gentle timber crackles',
  },
  {
    id: 'library',
    name: 'Quiet Study',
    shortLabel: 'Study',
    description: 'Whisper-soft late-night room stillness and breeze',
  },
];

// Cache generated object URLs per soundscape ID so each preset synthesizes once per session
const wavUrlCache = new Map<Exclude<AmbientSoundscapeId, 'off'>, string>();

// Deterministic PRNG for consistent, pleasant sound texture
function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates a seamlessly loopable 16-bit mono PCM WAV Blob URL for the given preset.
 * Uses equal-power tail crossfading so HTML5 Audio `.loop = true` plays with zero seam clicks.
 */
function getOrCreateSoundscapeUrl(id: Exclude<AmbientSoundscapeId, 'off'>): string {
  const cached = wavUrlCache.get(id);
  if (cached) return cached;

  const sampleRate = 22050;
  const loopSeconds = 8;
  const crossfadeSeconds = 0.6;
  const loopSamples = sampleRate * loopSeconds;
  const fadeSamples = Math.floor(sampleRate * crossfadeSeconds);
  const totalGenSamples = loopSamples + fadeSamples;

  const raw = new Float32Array(totalGenSamples);
  const seedMap: Record<Exclude<AmbientSoundscapeId, 'off'>, number> = {
    rain: 104729,
    cafe: 224737,
    fireplace: 350377,
    library: 479909,
  };
  const rng = createRng(seedMap[id]);

  if (id === 'rain') {
    // Pink-ish noise + soft low-passed rainfall wash + gentle sparse water drops
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let lp = 0;
    let dropEnv = 0;
    let dropPhase = 0;
    let dropFreq = 900;

    for (let i = 0; i < totalGenSamples; i++) {
      const white = rng() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      const pink = b0 + b1 + b2 + white * 0.015;
      lp = lp * 0.72 + pink * 0.28;

      // Subtle slow rain intensity swell
      const swell = 0.85 + 0.15 * Math.sin((2 * Math.PI * i) / loopSamples);

      // Gentle occasional raindrop plink
      if (rng() < 0.00045 && dropEnv < 0.02) {
        dropEnv = 0.12 + rng() * 0.08;
        dropFreq = 680 + rng() * 720;
        dropPhase = 0;
      }
      dropPhase += (2 * Math.PI * dropFreq) / sampleRate;
      const drop = Math.sin(dropPhase) * dropEnv;
      dropEnv *= 0.996;

      raw[i] = (lp * 0.62 * swell + drop * 0.18) * 0.85;
    }
  } else if (id === 'cafe') {
    // Warm muffled crowd/room murmur (band-limited brown/pink blend with organic amplitude modulation)
    let lp1 = 0;
    let lp2 = 0;
    let hpPrev = 0;
    let hpOut = 0;
    let chimeEnv = 0;
    let chimePhase = 0;
    let chimeFreq = 1400;

    for (let i = 0; i < totalGenSamples; i++) {
      const white = rng() * 2 - 1;
      lp1 = lp1 * 0.94 + white * 0.06;
      lp2 = lp2 * 0.84 + lp1 * 0.16;

      // Remove sub-rumble mud while keeping cozy mid warmth
      hpOut = 0.992 * (hpOut + lp2 - hpPrev);
      hpPrev = lp2;

      // Gentle conversational cadence modulation (multi-sine LFO locked to loop period)
      const t = (2 * Math.PI * i) / loopSamples;
      const cadence =
        0.72 +
        0.18 * Math.sin(t * 3 + 0.4) +
        0.1 * Math.sin(t * 7 + 1.9);

      // Very subtle distant ceramic clink
      if (rng() < 0.00018 && chimeEnv < 0.01) {
        chimeEnv = 0.045;
        chimeFreq = 1650 + rng() * 850;
        chimePhase = 0;
      }
      chimePhase += (2 * Math.PI * chimeFreq) / sampleRate;
      const chime = Math.sin(chimePhase) * chimeEnv;
      chimeEnv *= 0.9985;

      raw[i] = (hpOut * 2.1 * cadence + chime) * 0.72;
    }
  } else if (id === 'fireplace') {
    // Deep warm hearth rumble + soft intermittent timber crackles
    let rumble = 0;
    let crackleEnv = 0;
    let crackleSample = 0;

    for (let i = 0; i < totalGenSamples; i++) {
      const white = rng() * 2 - 1;
      rumble = rumble * 0.985 + white * 0.032;

      // Soft warm wood crackle / pop
      if (rng() < 0.00065) {
        crackleEnv = 0.18 + rng() * 0.24;
      }
      crackleSample = crackleSample * 0.65 + (rng() * 2 - 1) * crackleEnv;
      crackleEnv *= 0.965;

      const breath = 0.88 + 0.12 * Math.sin((2 * Math.PI * 2 * i) / loopSamples);
      raw[i] = (rumble * 1.45 * breath + crackleSample * 0.45) * 0.8;
    }
  } else {
    // 'library' — Whisper-soft brown room tone + gentle breathing air
    let brown = 0;
    let smooth = 0;
    for (let i = 0; i < totalGenSamples; i++) {
      const white = rng() * 2 - 1;
      brown = brown * 0.991 + white * 0.022;
      smooth = smooth * 0.88 + brown * 0.12;
      const airSwell = 0.86 + 0.14 * Math.sin((2 * Math.PI * i) / loopSamples);
      raw[i] = smooth * 1.15 * airSwell;
    }
  }

  // Equal-power crossfade tail into head for a click-free loop
  const looped = new Float32Array(loopSamples);
  for (let i = 0; i < loopSamples; i++) {
    if (i < fadeSamples) {
      const progress = i / fadeSamples;
      const fadeIn = Math.sin(progress * Math.PI * 0.5);
      const fadeOut = Math.cos(progress * Math.PI * 0.5);
      looped[i] = raw[i] * fadeIn + raw[loopSamples + i] * fadeOut;
    } else {
      looped[i] = raw[i];
    }
  }

  // Normalize gently so volume slider feels consistent across presets
  let peak = 0;
  for (let i = 0; i < loopSamples; i++) {
    const abs = Math.abs(looped[i]);
    if (abs > peak) peak = abs;
  }
  const targetPeak = 0.62;
  const gain = peak > 0.001 ? targetPeak / peak : 1;

  // Encode 16-bit mono WAV
  const dataSize = loopSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < loopSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, looped[i] * gain));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const objectUrl = URL.createObjectURL(blob);
  wavUrlCache.set(id, objectUrl);
  return objectUrl;
}

class AmbientSoundscapeController {
  private audioEl: HTMLAudioElement | null = null;
  private activeId: AmbientSoundscapeId = 'off';
  private volume = 0.45;
  private isPlaying = false;
  private listeners = new Set<() => void>();

  private notify() {
    this.listeners.forEach((cb) => cb());
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  getState() {
    return {
      activeId: this.activeId,
      volume: this.volume,
      isPlaying: this.isPlaying,
    };
  }

  setVolume(vol: number) {
    const clamped = Math.max(0, Math.min(1, vol));
    this.volume = clamped;
    if (this.audioEl) {
      // Exponential curve feels more natural for subtle ambient background listening
      this.audioEl.volume = clamped * clamped * 0.65;
    }
    this.notify();
  }

  async play(id: AmbientSoundscapeId, vol?: number): Promise<boolean> {
    if (typeof vol === 'number') {
      this.volume = Math.max(0, Math.min(1, vol));
    }

    if (id === 'off') {
      this.stop();
      return false;
    }

    try {
      const url = getOrCreateSoundscapeUrl(id);

      if (!this.audioEl) {
        this.audioEl = new Audio();
        this.audioEl.loop = true;
        this.audioEl.preload = 'auto';
      }

      if (this.activeId !== id || this.audioEl.src !== url) {
        this.audioEl.pause();
        this.audioEl.src = url;
        this.audioEl.currentTime = 0;
      }

      this.activeId = id;
      this.audioEl.loop = true;
      this.audioEl.volume = this.volume * this.volume * 0.65;

      await this.audioEl.play();
      this.isPlaying = true;
      this.notify();
      return true;
    } catch {
      // Browser autoplay restriction or unavailable audio device
      this.isPlaying = false;
      this.notify();
      return false;
    }
  }

  pause() {
    if (this.audioEl) {
      this.audioEl.pause();
    }
    this.isPlaying = false;
    this.notify();
  }

  stop() {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    }
    this.activeId = 'off';
    this.isPlaying = false;
    this.notify();
  }
}

export const ambientSoundscape = new AmbientSoundscapeController();
