/**
 * What the user feels and hears on each tasbih.
 *
 * Vibration: `navigator.vibrate` works on Android (Chrome, Edge…). Safari on iPhone
 * offers no official vibration API; the counting zone holds an invisible iOS
 * "switch" toggled by the user's own touch, which makes iOS play its haptic on the
 * versions that allow it (17.4 → 26.4 according to public reports). If iOS ignores
 * it, nothing breaks: the visual and sound feedback remain.
 */

export type HapticMode = 'vibrate' | 'ios-switch' | 'none';

export function detectHapticMode(nav: Navigator = navigator): HapticMode {
  if (typeof nav.vibrate === 'function' && !isAppleTouch(nav)) return 'vibrate';
  if (isAppleTouch(nav)) return 'ios-switch';
  return 'none';
}

export function isAppleTouch(nav: Navigator = navigator): boolean {
  const ua = nav.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1);
}

export class Haptics {
  readonly mode: HapticMode;
  enabled = true;

  constructor(
    private readonly iosSwitch: HTMLInputElement | null,
    nav: Navigator = navigator,
  ) {
    this.mode = detectHapticMode(nav);
  }

  /** Must be called whenever `enabled` changes: a disabled switch is never toggled by touches. */
  sync(): void {
    if (this.iosSwitch) this.iosSwitch.disabled = !(this.enabled && this.mode === 'ios-switch');
  }

  tick(): void {
    if (this.enabled && this.mode === 'vibrate') safeVibrate(12);
  }

  milestone(): void {
    if (this.enabled && this.mode === 'vibrate') safeVibrate([30, 70, 30]);
  }

  goal(): void {
    if (this.enabled && this.mode === 'vibrate') safeVibrate([40, 80, 40, 80, 120]);
  }
}

function safeVibrate(pattern: number | number[]): void {
  try {
    navigator.vibrate(pattern);
  } catch {
    /* refused (e.g. inside a frame): ignore */
  }
}

type AudioCtor = typeof AudioContext;

/** Sound of a wooden bead, synthesised once and replayed (no audio file, no network). */
export class Sounds {
  enabled = false;
  volume = 0.6;
  private ctx: AudioContext | null = null;
  private tickBuffer: AudioBuffer | null = null;
  private gain: GainNode | null = null;

  /** Call from a user gesture (tap, key): browsers only allow audio after one. */
  unlock(): void {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const Ctor = (globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext) as
          | AudioCtor
          | undefined;
        if (!Ctor) return;
        // On iPhone, "ambient" respects the silent mode and mixes with other audio (a recitation…).
        const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'ambient';
        this.ctx = new Ctor();
        this.gain = this.ctx.createGain();
        this.gain.connect(this.ctx.destination);
        this.tickBuffer = this.makeTick(this.ctx);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  tick(): void {
    if (!this.enabled || !this.ctx || !this.gain || !this.tickBuffer || this.ctx.state !== 'running') return;
    this.gain.gain.value = this.volume;
    const src = this.ctx.createBufferSource();
    src.buffer = this.tickBuffer;
    src.connect(this.gain);
    src.start();
  }

  /** End of a round (33, 100…): two soft tones. */
  chime(): void {
    this.tones([
      [659.25, 0],
      [987.77, 0.09],
    ], 0.9);
  }

  /** Goal reached: three rising tones. */
  goal(): void {
    this.tones([
      [523.25, 0],
      [659.25, 0.14],
      [783.99, 0.28],
      [1046.5, 0.42],
    ], 1.6);
  }

  private tones(notes: [number, number][], length: number): void {
    if (!this.enabled || !this.ctx || !this.gain || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.gain.gain.value = this.volume;
    for (const [freq, delay] of notes) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      env.gain.setValueAtTime(0.0001, now + delay);
      env.gain.exponentialRampToValueAtTime(0.35, now + delay + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + delay + length);
      osc.connect(env);
      env.connect(this.gain);
      osc.start(now + delay);
      osc.stop(now + delay + length + 0.05);
    }
  }

  private makeTick(ctx: AudioContext): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * 0.045);
    const buffer = ctx.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    let seed = 7;
    const noise = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 2 - 1;
    };
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const body = 0.55 * Math.sin(2 * Math.PI * 2350 * t) + 0.3 * Math.sin(2 * Math.PI * 3900 * t);
      data[i] = body * Math.exp(-t / 0.007) + 0.35 * noise() * Math.exp(-t / 0.0015);
    }
    return buffer;
  }
}

/** Keeps the screen on while counting, and lets it sleep after a few minutes without a tap. */
export class ScreenAwake {
  enabled = true;
  private sentinel: WakeLockSentinel | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private wanted = false;

  constructor(private readonly idleMs = 3 * 60_000) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.wanted) void this.acquire();
    });
  }

  get supported(): boolean {
    return 'wakeLock' in navigator;
  }

  get active(): boolean {
    return this.sentinel !== null && !this.sentinel.released;
  }

  /** Call on each tasbih. */
  poke(): void {
    if (!this.enabled || !this.supported) return;
    this.wanted = true;
    if (!this.active) void this.acquire();
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.release(), this.idleMs);
  }

  release(): void {
    this.wanted = false;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    const s = this.sentinel;
    this.sentinel = null;
    if (s && !s.released) void s.release().catch(() => undefined);
  }

  private async acquire(): Promise<void> {
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
    } catch {
      this.sentinel = null;
    }
  }
}
