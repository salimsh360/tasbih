import { addDays, diffDays, weekdayOf, type DayKey } from './dates';
import type { DayAgg } from './ledger';

export const PACE_WINDOW_DAYS = 60;
export const PACE_MIN_SAMPLES = 30;

/** Measured tasbih per minute over the recent days, or null if too few samples. */
export function measuredPace(
  days: ReadonlyMap<DayKey, DayAgg>,
  today: DayKey,
  windowDays = PACE_WINDOW_DAYS,
  minSamples = PACE_MIN_SAMPLES,
): number | null {
  let ms = 0;
  let k = 0;
  for (const [day, agg] of days) {
    const age = diffDays(day, today);
    if (age < 0 || age >= windowDays) continue;
    ms += agg.ms;
    k += agg.k;
  }
  if (k < minSamples || ms <= 0) return null;
  return k / (ms / 60_000);
}

/** Arabic letters only (no diacritics, no spaces): a proxy for how long a dhikr takes to say. */
export function arabicLetterCount(text: string): number {
  const m = text.match(/[ء-غف-يٱ-ۓ]/g);
  return m ? m.length : 0;
}

/**
 * Pace estimated from the length of the text, used until enough taps are measured.
 * Calibration: سبحان الله (9 letters) ≈ 60/min, لا إله إلا الله (12) ≈ 45/min.
 */
export function estimatedPace(arabic: string, latinFallback = ''): number {
  let letters = arabicLetterCount(arabic);
  if (letters === 0) letters = Math.round(latinFallback.replace(/[^a-zA-Z]/g, '').length * 0.8);
  if (letters <= 0) letters = 10;
  return Math.min(90, Math.max(3, 540 / letters));
}

export interface Streak {
  current: number;
  best: number;
  /** True if today already counts in `current`. */
  includesToday: boolean;
}

export function streakOf(days: ReadonlyMap<DayKey, DayAgg>, today: DayKey): Streak {
  const active = (d: DayKey) => (days.get(d)?.n ?? 0) > 0;
  const includesToday = active(today);
  let current = 0;
  let cursor = includesToday ? today : addDays(today, -1);
  while (active(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  const sorted = [...days.entries()].filter(([, a]) => a.n > 0).map(([d]) => d).sort();
  let best = 0;
  let run = 0;
  let prev: DayKey | null = null;
  for (const d of sorted) {
    run = prev !== null && diffDays(prev, d) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return { current, best: Math.max(best, current), includesToday };
}

export function lastDays(days: ReadonlyMap<DayKey, DayAgg>, today: DayKey, count: number): { day: DayKey; n: number }[] {
  const out: { day: DayKey; n: number }[] = [];
  for (let k = count - 1; k >= 0; k--) {
    const day = addDays(today, -k);
    out.push({ day, n: Math.max(0, days.get(day)?.n ?? 0) });
  }
  return out;
}

export interface HeatCell {
  day: DayKey;
  n: number;
  /** 0 = nothing, 1…4 = intensity, -1 = in the future. */
  level: number;
}

/** Weeks (Monday→Sunday columns) ending with the current week, oldest first. */
export function heatmap(days: ReadonlyMap<DayKey, DayAgg>, today: DayKey, weeks: number): HeatCell[][] {
  const monday = addDays(today, -weekdayOf(today));
  const start = addDays(monday, -7 * (weeks - 1));
  const values: number[] = [];
  for (let k = 0; k < weeks * 7; k++) {
    const n = days.get(addDays(start, k))?.n ?? 0;
    if (n > 0) values.push(n);
  }
  const ranked = [...new Set(values)].sort((a, b) => a - b);
  // Level from the rank among the active days: robust to one exceptional day,
  // and the best day is always the darkest.
  const levelOf = (n: number): number => {
    if (ranked.length <= 1) return 4;
    const rank = ranked.indexOf(n) / (ranked.length - 1);
    return 1 + Math.round(rank * 3);
  };
  const cols: HeatCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: HeatCell[] = [];
    for (let d = 0; d < 7; d++) {
      const day = addDays(start, w * 7 + d);
      const n = Math.max(0, days.get(day)?.n ?? 0);
      let level = 0;
      if (day > today) level = -1;
      else if (n > 0) level = levelOf(n);
      col.push({ day, n, level });
    }
    cols.push(col);
  }
  return cols;
}

/** The 3-hour window (wrapping around midnight) with the most taps. */
export function bestHours(hours: readonly number[], minTotal = 100): { from: number; to: number; share: number } | null {
  const total = hours.reduce((s, v) => s + v, 0);
  if (total < minTotal) return null;
  let best = -1;
  let from = 0;
  for (let h = 0; h < 24; h++) {
    const sum = (hours[h] ?? 0) + (hours[(h + 1) % 24] ?? 0) + (hours[(h + 2) % 24] ?? 0);
    // On a tie, prefer the window that starts with activity (5 h–8 h rather than 4 h–7 h).
    if (sum > best || (sum === best && (hours[h] ?? 0) > (hours[from] ?? 0))) {
      best = sum;
      from = h;
    }
  }
  return { from, to: (from + 3) % 24, share: best / total };
}

export interface Summary {
  total: number;
  activeDays: number;
  activeMs: number;
  best: { day: DayKey; n: number } | null;
}

export function summarize(days: ReadonlyMap<DayKey, DayAgg>): Summary {
  let total = 0;
  let activeDays = 0;
  let activeMs = 0;
  let best: { day: DayKey; n: number } | null = null;
  for (const [day, agg] of days) {
    total += agg.n;
    activeMs += agg.ms;
    if (agg.n > 0) {
      activeDays += 1;
      if (!best || agg.n > best.n) best = { day, n: agg.n };
    }
  }
  return { total: Math.max(0, total), activeDays, activeMs, best };
}
