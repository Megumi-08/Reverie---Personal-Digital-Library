export const NOTIFICATION_SOUND_URL = '/assets/sounds/Notification_sound_for_Reverie_d5cd7ba0.mp3';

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
let lastPlayedTimestampMs = 0;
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
 * so notification playback hits the chime transient instantaneously.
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
    rawArrayBufferPromise = fetch(NOTIFICATION_SOUND_URL)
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
    unlockNotificationAudio();
  };

  window.addEventListener('pointerdown', handleFirstGesture, { once: true, passive: true, capture: true });
  window.addEventListener('touchstart', handleFirstGesture, { once: true, passive: true, capture: true });
  window.addEventListener('keydown', handleFirstGesture, { once: true, passive: true, capture: true });
}

/**
 * Resumes/unlocks the shared AudioContext during user interaction so scheduled
 * reminders trigger Web Audio hardware playback with <10ms latency.
 */
export function unlockNotificationAudio(): void {
  if (typeof window === 'undefined') return;
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  void ensureDecodedBuffer();
}

/**
 * Pre-fetches and decodes the notification sound into an in-memory PCM AudioBuffer
 * so reminder popups trigger cleanly with zero cold-start delay.
 */
export function preloadNotificationSound(): void {
  if (typeof window === 'undefined') return;

  attachGlobalAudioUnlock();
  void ensureDecodedBuffer();

  if (!warmupFallbackAudio && typeof Audio !== 'undefined') {
    try {
      const audio = new Audio(NOTIFICATION_SOUND_URL);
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
    const audio = new Audio(NOTIFICATION_SOUND_URL);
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
    // Ignore autoplay-restricted errors silently
  }
}

function triggerWebAudioBuffer(ctx: AudioContext, buffer: AudioBuffer, volume: number): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  const now = ctx.currentTime;

  if (trimmedStartOffsetSec > 0) {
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
 * Plays the REVERIE notification sound tightly on trigger using pre-decoded
 * Web Audio PCM memory (zero leading MP3 silence), deduplicating bursts within 400ms.
 */
export function playNotificationSound(volume = 0.85): void {
  if (typeof window === 'undefined') return;

  const nowMs = Date.now();
  if (nowMs - lastPlayedTimestampMs < 400) {
    return;
  }
  lastPlayedTimestampMs = nowMs;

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

  if (ctx) {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    void ensureDecodedBuffer();
  }
  playFallbackHtmlAudio(clampedVolume);
}
