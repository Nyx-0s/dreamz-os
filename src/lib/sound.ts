'use client';

/**
 * Lightweight Web Audio sound effects for the passport UI.
 * Everything is synthesised in the browser (filtered noise), so no audio assets
 * are shipped and nothing is fetched from third parties.
 * - Preference is stored in localStorage ("dp_sound" = "on" | "off"); default on.
 * - Playback is silently skipped when audio is unavailable or blocked by the browser.
 */

const STORAGE_KEY = 'dp_sound';
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let cached: boolean | null = null;

export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  if (cached !== null) return cached;
  try {
    cached = window.localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    cached = true;
  }
  return cached;
}

export function setSoundEnabled(value: boolean): void {
  cached = value;
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? 'on' : 'off');
  } catch {
    /* storage can be unavailable (private mode) — preference simply won't persist */
  }
}

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const AC: typeof AudioContext | undefined = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function noiseBuffer(ac: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === ac.sampleRate) return noise;
  const length = Math.floor(ac.sampleRate * 0.8);
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  noise = buffer;
  return buffer;
}

type SwishOptions = {
  volume?: number;
  duration?: number;
  /** centre frequency the band-pass sweeps through at the start */
  openHz?: number;
  /** centre frequency at the end of the sweep */
  closeHz?: number;
  /** when to drop the soft "paper settles" thump, as a fraction of duration (0 disables) */
  land?: number;
  landHz?: number;
  landGain?: number;
};

/** One soft sheet sweep: band-passed noise with a rise, a flutter and a gentle settle. */
function swish(ac: AudioContext, o: SwishOptions): void {
  const vol = o.volume ?? 0.5;
  const dur = o.duration ?? 0.62;
  const t0 = ac.currentTime + 0.02;
  const openHz = o.openHz ?? 650;
  const closeHz = o.closeHz ?? 2600;

  try {
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(ac);
    src.playbackRate.value = 0.92 + Math.random() * 0.16;

    const band = ac.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.8;
    band.frequency.setValueAtTime(openHz, t0);
    band.frequency.exponentialRampToValueAtTime(closeHz, t0 + dur * 0.24);
    band.frequency.exponentialRampToValueAtTime(closeHz * 0.42, t0 + dur * 0.62);
    band.frequency.exponentialRampToValueAtTime(openHz * 0.75, t0 + dur * 0.9);

    const air = ac.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 4800;
    air.gain.value = 4;

    const gain = ac.createGain();
    const peak = 0.6 * vol;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.055);
    gain.gain.exponentialRampToValueAtTime(peak * 0.42, t0 + dur * 0.44);
    gain.gain.exponentialRampToValueAtTime(peak * 0.66, t0 + dur * 0.72); // second flutter
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(band).connect(air).connect(gain).connect(ac.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  } catch {
    /* ignore — never let sound break navigation */
  }

  const land = o.land ?? 0.78;
  if (land > 0) {
    try {
      const tl = t0 + dur * land;
      const src2 = ac.createBufferSource();
      src2.buffer = noiseBuffer(ac);
      const low = ac.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.setValueAtTime(o.landHz ?? 380, tl);
      const g2 = ac.createGain();
      const peak2 = 0.42 * vol * (o.landGain ?? 1);
      g2.gain.setValueAtTime(0.0001, tl);
      g2.gain.exponentialRampToValueAtTime(peak2, tl + 0.03);
      g2.gain.exponentialRampToValueAtTime(0.0001, tl + 0.22);
      src2.connect(low).connect(g2).connect(ac.destination);
      src2.start(tl);
      src2.stop(tl + 0.28);
    } catch {
      /* ignore */
    }
  }
}

/** Paper page-flip: a quick swish with a smaller flutter, then the sheet settles. */
export function playPageFlip(): void {
  if (!isSoundEnabled()) return;
  const ac = getContext();
  if (!ac) return;
  // Kept deliberately very soft — a barely-there paper rustle, no thump.
  swish(ac, { volume: 0.11, duration: 0.38, openHz: 900, closeHz: 2400, land: 0.8, landHz: 520, landGain: 0.25 });
}

/** Passport cover opening: a broader, leatherier sweep with a deeper settle. */
export function playCoverOpen(): void {
  if (!isSoundEnabled()) return;
  const ac = getContext();
  if (!ac) return;
  // Soft page-flip on the cover too: gentle sweep, no leather tap / background thump.
  swish(ac, { volume: 0.13, duration: 0.55, openHz: 620, closeHz: 1900, land: 0.84, landHz: 480, landGain: 0.2 });
}
