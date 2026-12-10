import { diffDays, parseDayKey, type DayKey } from './dates';

const intFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const longDayYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekdayShort = new Intl.DateTimeFormat('fr-FR', { weekday: 'narrow', timeZone: 'UTC' });

const NBSP = ' ';
/** What Intl puts between groups of digits in French (1 000). */
const NARROW_NBSP = ' ';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function fmtInt(n: number): string {
  return intFormat.format(Math.round(n));
}

export function fmtPercent(ratio: number): string {
  const p = Math.max(0, ratio) * 100;
  if (p > 0 && p < 0.1) return `<${NBSP}0,1${NBSP}%`;
  if (p >= 99.95 && p < 100) return `99,9${NBSP}%`;
  return `${oneDecimal.format(p)}${NBSP}%`;
}

/** 0.4 → "moins d'1 min", 38 → "38 min", 125 → "2 h 05", 1600 → "26 h 40". */
export function fmtDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) return '—';
  if (minutes < 1) return `moins d’1${NBSP}min`;
  const total = Math.round(minutes);
  if (total < 60) return `${total}${NBSP}min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${fmtInt(h)}${NBSP}h` : `${fmtInt(h)}${NBSP}h${NBSP}${m < 10 ? `0${m}` : m}`;
}

/** Same, for a figure in a small card: 0.4 → "< 1 min". */
/**
 * French typography: never a line break right after « or right before », :, ;, ? or !
 * (a lone "»" or "?" at the start of a line), nor inside a number written « 1 000 », nor
 * between a number and « % ».
 * The spaces there become non-breaking.
 */
export function frenchSpacing(text: string): string {
  return text
    .replace(/« /g, `«${NBSP}`)
    .replace(/ ([»:;?!])/g, `${NBSP}$1`)
    .replace(/(\d) (?=\d{3}(?!\d))/g, `$1${NARROW_NBSP}`)
    .replace(/(\d) %/g, `$1${NARROW_NBSP}%`);
}

const versionDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** « Version 1.12 du 4 déc. 2026 (a1b2c3d) »: what Réglages › À propos shows. */
export function versionLabel(info: { version: string; date: string; commit: string }): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(info.date) ? versionDate.format(new Date(`${info.date}T00:00:00Z`)) : '';
  return `Version ${info.version}${day ? ` du ${day}` : ''}${info.commit ? ` (${info.commit})` : ''}`;
}

export function fmtDurationShort(minutes: number): string {
  return Number.isFinite(minutes) && minutes >= 0 && minutes < 1 ? `<${NBSP}1${NBSP}min` : fmtDuration(minutes);
}

/** Pace with a sensible precision: "42/min", "7,5/min". */
export function fmtPace(perMin: number): string {
  return `${perMin < 10 ? oneDecimal.format(perMin) : fmtInt(perMin)}/min`;
}

function utcDate(key: DayKey): Date {
  const { year, month, day } = parseDayKey(key);
  return new Date(Date.UTC(year, month - 1, day));
}

/** "aujourd'hui", "demain", "hier", "jeudi 4 décembre", "4 février 2027". */
export function fmtDay(key: DayKey, today: DayKey): string {
  const delta = diffDays(today, key);
  if (delta === 0) return 'aujourd’hui';
  if (delta === 1) return 'demain';
  if (delta === -1) return 'hier';
  const sameYear = parseDayKey(key).year === parseDayKey(today).year;
  if (sameYear || Math.abs(delta) < 180) return longDay.format(utcDate(key));
  return longDayYear.format(utcDate(key));
}

export function fmtShortDay(key: DayKey): string {
  return shortDay.format(utcDate(key));
}

export function fmtWeekdayLetter(key: DayKey): string {
  return weekdayShort.format(utcDate(key)).toUpperCase();
}

export function fmtHourRange(from: number, to: number): string {
  return `${from}${NBSP}h – ${to}${NBSP}h`;
}

export function toArabicDigits(text: string): string {
  return text.replace(/[0-9]/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

/** "1 jour", "3 jours". */
export function plural(n: number, one: string, many: string): string {
  return `${fmtInt(n)}${NBSP}${Math.abs(n) >= 2 ? many : one}`;
}
