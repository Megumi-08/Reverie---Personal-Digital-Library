export const GOAL_ACHIEVED_SOUND_URL = '/assets/sounds/Pristine__Goal_sound_for_Reverie__f146ac08.mp3';

type WindowWithWebkitAudio = Window & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

let audioCtx: AudioContext | null = null;
let decodedBuffer: AudioBuffer | null = null;
let trimmedStartOffsetSec = 0;
let rawArrayBufferPromise: Promise<ArrayBuffer | null> | null = null;
let decodePromise: Promise<AudioBuffer | null> | null = null;
let warmupFallbackAudio: HTMLAudioElement | null = null;
let unlockListenersAttached = false;
const activeFallbackElements = new Set<HTMLAudioElement>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx && audioCtx.state !== 'closed') return audioCtx;

  const win = window as WindowWithWebkitAudio;
  const Ctor = win.AudioContext || win.webkitAudioContext;
  if (!Ctor) return null;

  try {
    audioCtx = new Ctor({ latencyHint: 'interactive' });
  } catch {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

/**
 * Scans the decoded PCM buffer to skip any leading silence / MP3 encoder padding
 * so playback hits the chime transient instantaneously on tap.
 */
function computeLeadingSilenceOffset(buffer: AudioBuffer): number {
  const threshold = 0.004; // ~ -48 dBFS
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  let earliestSample = length;

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      if (Math.abs(data[i]) >= threshold) {
        if (i < earliestSample) {
          earliestSample = i;
        }
        break;
      }
    }
  }

  if (earliestSample >= length) return 0;
  // Step back 4ms so the attack transient is never clipped
  return Math.max(0, earliestSample / sampleRate - 0.004);
}

function fetchRawAudioBuffer(): Promise<ArrayBuffer | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }
  if (!rawArrayBufferPromise) {
    rawArrayBufferPromise = fetch(GOAL_ACHIEVED_SOUND_URL)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
  }
  return rawArrayBufferPromise;
}

function ensureDecodedBuffer(): Promise<AudioBuffer | null> {
  if (decodedBuffer) return Promise.resolve(decodedBuffer);
  if (decodePromise) return decodePromise;

  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(null);

  decodePromise = fetchRawAudioBuffer()
    .then((raw) => {
      if (!raw) return null;
      // Copy buffer because decodeAudioData detaches the passed ArrayBuffer
      return ctx.decodeAudioData(raw.slice(0));
    })
    .then((buffer) => {
      if (buffer) {
        decodedBuffer = buffer;
        trimmedStartOffsetSec = computeLeadingSilenceOffset(buffer);
      }
      return buffer;
    })
    .catch(() => {
      decodePromise = null;
      return null;
    });

  return decodePromise;
}

function attachGlobalAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockListenersAttached) return;
  unlockListenersAttached = true;

  const handleFirstGesture = () => {
    unlockGoalAchievedAudio();
  };

  window.addEventListener('pointerdown', handleFirstGesture, { once: true, passive: true, capture: true });
  window.addEventListener('touchstart', handleFirstGesture, { once: true, passive: true, capture: true });
  window.addEventListener('keydown', handleFirstGesture, { once: true, passive: true, capture: true });
}

/**
 * Resumes/unlocks the shared AudioContext during a pointer/touch gesture so that
 * the subsequent click triggers Web Audio hardware playback with <10ms latency.
 */
export function unlockGoalAchievedAudio(): void {
  if (typeof window === 'undefined') return;
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  void ensureDecodedBuffer();
}

/**
 * Lazily fetches and decodes the goal sound into an in-memory PCM AudioBuffer
 * so mobile and desktop taps play instantaneously with zero cold-start lag.
 */
export function preloadGoalAchievedSound(): void {
  if (typeof window === 'undefined') return;

  attachGlobalAudioUnlock();
  void ensureDecodedBuffer();

  // Warm a fallback HTMLAudio element in case Web Audio is still decoding on first tap
  if (!warmupFallbackAudio && typeof Audio !== 'undefined') {
    try {
      const audio = new Audio(GOAL_ACHIEVED_SOUND_URL);
      audio.preload = 'auto';
      audio.load();
      warmupFallbackAudio = audio;
    } catch {
      // Ignore environments without HTMLAudioElement support
    }
  }
}

function playFallbackHtmlAudio(volume: number): void {
  if (typeof Audio === 'undefined') return;
  try {
    const audio = new Audio(GOAL_ACHIEVED_SOUND_URL);
    audio.preload = 'auto';
    audio.volume = volume;
    activeFallbackElements.add(audio);

    const cleanup = () => {
      activeFallbackElements.delete(audio);
      audio.onended = null;
      audio.onerror = null;
    };
    audio.onended = cleanup;
    audio.onerror = cleanup;

    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(cleanup);
    }
  } catch {
    // Ignore restricted playback errors
  }
}

function triggerWebAudioBuffer(ctx: AudioContext, buffer: AudioBuffer, volume: number): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  const now = ctx.currentTime;

  if (trimmedStartOffsetSec > 0) {
    // Tiny 3ms ramp avoids any click when starting right at the chime onset
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.003);
  } else {
    gain.gain.setValueAtTime(volume, now);
  }

  source.connect(gain);
  gain.connect(ctx.destination);
  source.onended = () => {
    try {
      source.disconnect();
      gain.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  };

  source.start(0, trimmedStartOffsetSec);
}

/**
 * Plays the Goal achieved sound immediately using pre-decoded Web Audio PCM memory
 * (eliminating mobile decoder latency and leading MP3 silence), with seamless overlap
 * on rapid repeated taps and HTML5 Audio fallback if still initializing.
 */
export function playGoalAchievedSound(volume = 0.85): void {
  if (typeof window === 'undefined') return;
  const clampedVolume = Math.max(0, Math.min(1, volume));
  const ctx = getAudioContext();

  if (ctx && decodedBuffer) {
    if (ctx.state === 'running') {
      triggerWebAudioBuffer(ctx, decodedBuffer, clampedVolume);
      return;
    }
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (decodedBuffer && ctx.state === 'running') {
            triggerWebAudioBuffer(ctx, decodedBuffer, clampedVolume);
          } else {
            playFallbackHtmlAudio(clampedVolume);
          }
        })
        .catch(() => {
          playFallbackHtmlAudio(clampedVolume);
        });
      return;
    }
  }

  // If buffer is not decoded yet (e.g. instant tap immediately after page load),
  // trigger decode for subsequent taps and play immediately via HTMLAudio fallback.
  if (ctx) {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    void ensureDecodedBuffer();
  }
  playFallbackHtmlAudio(clampedVolume);
}
