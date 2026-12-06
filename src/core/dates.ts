/**
 * Calendar days are stored as local "YYYY-MM-DD" keys.
 * Arithmetic on keys is done in UTC so that daylight saving changes never shift a day.
 */
export type DayKey = string;

const DAY_MS = 86_400_000;
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function makeDayKey(year: number, month: number, day: number): DayKey {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Local day of a timestamp. `dayStartHour` lets the day begin later than midnight
 * (e.g. 4 → a dhikr done at 02:30 still counts for the previous day).
 */
export function dayKeyOf(timestamp: number, dayStartHour = 0): DayKey {
  const shifted = new Date(timestamp - dayStartHour * 3_600_000);
  return makeDayKey(shifted.getFullYear(), shifted.getMonth() + 1, shifted.getDate());
}

/** Local hour (0-23) of a timestamp, used for the "best moment" histogram. */
export function hourOf(timestamp: number): number {
  return new Date(timestamp).getHours();
}

export function isDayKey(value: unknown): value is DayKey {
  if (typeof value !== 'string') return false;
  const m = KEY_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2200 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const back = new Date(Date.UTC(y, mo - 1, d));
  return back.getUTCMonth() === mo - 1 && back.getUTCDate() === d;
}

function toUtcMs(key: DayKey): number {
  const m = KEY_RE.exec(key);
  if (!m) throw new Error(`Jour invalide : ${key}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function fromUtcMs(ms: number): DayKey {
  const d = new Date(ms);
  return makeDayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(key: DayKey, days: number): DayKey {
  return fromUtcMs(toUtcMs(key) + days * DAY_MS);
}

/** Number of days from `from` to `to` (positive when `to` is later). */
export function diffDays(from: DayKey, to: DayKey): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(key: DayKey): number {
  return (new Date(toUtcMs(key)).getUTCDay() + 6) % 7;
}

export function parseDayKey(key: DayKey): { year: number; month: number; day: number } {
  const d = new Date(toUtcMs(key));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}
