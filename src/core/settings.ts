/** Preferences of this device only (never synchronised). */
export type Theme = 'auto' | 'dark' | 'light';
export type Digits = 'latin' | 'arabic';

export interface Settings {
  theme: Theme;
  haptics: boolean;
  sound: boolean;
  /** 0…1 */
  volume: number;
  /** Stronger signal at the end of each round and every 1 000. */
  milestones: boolean;
  keepAwake: boolean;
  /** Taps closer than this are ignored (accidental double touch). */
  guardMs: number;
  /** The day starts at this hour (0…6), for those who make dhikr late at night. */
  dayStartHour: number;
  digits: Digits;
  activeId: string | null;
  focus: boolean;
  onboarded: boolean;
}

export const GUARD_CHOICES: readonly number[] = [0, 100, 150, 250, 400];
export const DAY_START_CHOICES: readonly number[] = [0, 2, 3, 4, 5];

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  theme: 'auto',
  haptics: true,
  sound: false,
  volume: 0.6,
  milestones: true,
  keepAwake: true,
  guardMs: 150,
  dayStartHour: 0,
  digits: 'latin',
  activeId: null,
  focus: false,
  onboarded: false,
});

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function oneOf<T>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

export function sanitizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (typeof raw !== 'object' || raw === null) return { ...d };
  const r = raw as Record<string, unknown>;
  const volume = typeof r.volume === 'number' && Number.isFinite(r.volume) ? Math.min(1, Math.max(0, r.volume)) : d.volume;
  const guard = typeof r.guardMs === 'number' && Number.isFinite(r.guardMs) ? Math.min(1000, Math.max(0, Math.round(r.guardMs))) : d.guardMs;
  return {
    theme: oneOf(r.theme, ['auto', 'dark', 'light'] as const, d.theme),
    haptics: bool(r.haptics, d.haptics),
    sound: bool(r.sound, d.sound),
    volume,
    milestones: bool(r.milestones, d.milestones),
    keepAwake: bool(r.keepAwake, d.keepAwake),
    guardMs: guard,
    dayStartHour: oneOf(r.dayStartHour, DAY_START_CHOICES, d.dayStartHour),
    digits: oneOf(r.digits, ['latin', 'arabic'] as const, d.digits),
    activeId: typeof r.activeId === 'string' && /^[0-9a-z-]{1,40}$/.test(r.activeId) ? r.activeId : null,
    focus: bool(r.focus, d.focus),
    onboarded: bool(r.onboarded, d.onboarded),
  };
}
