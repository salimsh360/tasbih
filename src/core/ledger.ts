/**
 * The ledger is the whole replicated state of the app, designed to be merged
 * between devices (iPhone, PC…) without ever losing or double-counting a tasbih.
 *
 * - Each device ("replica") only ever writes its own `ReplicaLog` and bumps its `seq`.
 *   Merging two ledgers keeps, for every replica, the log with the highest `seq`.
 *   Totals are the sum over replicas: a classic grow-only counter (CRDT), with
 *   undo stored as a decrement in the device's own log.
 * - Dhikr definitions (text, goal, rounds…) are last-writer-wins registers.
 * - "Recommencer à zéro" switches the dhikr to a new `epoch`: counters are keyed by
 *   dhikr AND epoch, so a reset on one device propagates without erasing history.
 *
 * Merge is commutative, associative and idempotent (see tests/ledger.test.ts).
 */
import { isDayKey, type DayKey } from './dates';
import { isSafeId, randomId } from './ids';

export const LEDGER_VERSION = 1 as const;
export const MAX_TEXT = 400;
export const MAX_PAST = 50;
export const MAX_COUNT = 1_000_000_000;
export const PAUSE_MS = 15_000;

export interface PastEpoch {
  epoch: string;
  endedAt: number;
  goal: number;
}

export interface DhikrDef {
  id: string;
  /** Arabic text. */
  ar: string;
  /** Transliteration. */
  tr: string;
  /** Meaning (French). */
  fr: string;
  /** Beads per round (33, 99, 100…). 0 = no round. */
  cycle: number;
  /** Target count for the current epoch. 0 = no goal. */
  goal: number;
  /** Finish before this day (inclusive). */
  deadline: DayKey | null;
  /** Daily target when there is no deadline. 0 = none. */
  daily: number;
  order: number;
  epoch: string;
  past: PastEpoch[];
  deleted: boolean;
  /** Last-writer-wins clock (ms) and writer. */
  ts: number;
  by: string;
}

/** [net taps, active milliseconds, taps with a measured interval]. */
export type DayCell = [number, number, number];

export interface CounterLog {
  /** Manual adjustments and undos that are not tied to a day. */
  adj: number;
  days: Record<DayKey, DayCell>;
}

export interface ReplicaLog {
  seq: number;
  ts: number;
  label: string;
  /** Taps per local hour of the day (all dhikr, all time). */
  hours: number[];
  /** Key: `${dhikrId}@${epoch}`. */
  counters: Record<string, CounterLog>;
}

export interface Ledger {
  v: typeof LEDGER_VERSION;
  dhikrs: Record<string, DhikrDef>;
  replicas: Record<string, ReplicaLog>;
}

/** What a tap changed, so that it can be undone exactly. */
export interface TapRecord {
  dhikrId: string;
  epoch: string;
  day: DayKey;
  hour: number;
  interval: number | null;
}

export interface DhikrInput {
  ar: string;
  tr: string;
  fr: string;
  cycle: number;
  goal: number;
  deadline: DayKey | null;
  daily: number;
}

export function emptyLedger(): Ledger {
  return { v: LEDGER_VERSION, dhikrs: {}, replicas: {} };
}

export function counterKey(dhikrId: string, epoch: string): string {
  return `${dhikrId}@${epoch}`;
}

export function splitCounterKey(key: string): { dhikrId: string; epoch: string } | null {
  const at = key.lastIndexOf('@');
  if (at <= 0 || at === key.length - 1) return null;
  return { dhikrId: key.slice(0, at), epoch: key.slice(at + 1) };
}

function emptyHours(): number[] {
  return new Array<number>(24).fill(0);
}

export function ensureReplica(ledger: Ledger, replicaId: string): ReplicaLog {
  let rep = ledger.replicas[replicaId];
  if (!rep) {
    rep = { seq: 0, ts: 0, label: '', hours: emptyHours(), counters: {} };
    ledger.replicas[replicaId] = rep;
  }
  return rep;
}

function touch(rep: ReplicaLog, at: number): void {
  rep.seq += 1;
  rep.ts = Math.max(rep.ts, at);
}

export function setReplicaLabel(ledger: Ledger, replicaId: string, label: string, at: number): void {
  const rep = ensureReplica(ledger, replicaId);
  const clean = cleanText(label, 40);
  if (rep.label === clean) return;
  rep.label = clean;
  touch(rep, at);
}

// ---------------------------------------------------------------------------
// Dhikr definitions (last-writer-wins)
// ---------------------------------------------------------------------------

function maxClock(ledger: Ledger): number {
  let max = 0;
  for (const id in ledger.dhikrs) max = Math.max(max, ledger.dhikrs[id]!.ts);
  return max;
}

/** A clock that never goes backwards, even if this device's time is late. */
export function nextClock(ledger: Ledger, at: number): number {
  return Math.max(Math.floor(at), maxClock(ledger) + 1);
}

function cleanText(value: unknown, max = MAX_TEXT): string {
  if (typeof value !== 'string') return '';
  // Drop control characters except the Arabic/bidi marks that are legitimately typed.
  return value.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
}

function cleanInt(value: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function cleanInput(input: Partial<DhikrInput>): DhikrInput {
  return {
    ar: cleanText(input.ar),
    tr: cleanText(input.tr),
    fr: cleanText(input.fr),
    cycle: cleanInt(input.cycle, 0, 1000),
    goal: cleanInt(input.goal, 0, MAX_COUNT),
    deadline: isDayKey(input.deadline) ? input.deadline : null,
    daily: cleanInt(input.daily, 0, MAX_COUNT),
  };
}

export function liveDhikrs(ledger: Ledger): DhikrDef[] {
  return Object.values(ledger.dhikrs)
    .filter((d) => !d.deleted)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function createDhikr(
  ledger: Ledger,
  replicaId: string,
  input: Partial<DhikrInput>,
  at: number,
  id: string = randomId(10),
  epoch: string = randomId(6),
): DhikrDef {
  const clean = cleanInput(input);
  const order = liveDhikrs(ledger).reduce((m, d) => Math.max(m, d.order), -1) + 1;
  const def: DhikrDef = {
    id,
    ...clean,
    order,
    epoch,
    past: [],
    deleted: false,
    ts: nextClock(ledger, at),
    by: replicaId,
  };
  ledger.dhikrs[id] = def;
  return def;
}

export function updateDhikr(
  ledger: Ledger,
  replicaId: string,
  id: string,
  patch: Partial<DhikrInput> & { order?: number },
  at: number,
): DhikrDef | null {
  const cur = ledger.dhikrs[id];
  if (!cur || cur.deleted) return null;
  const merged = cleanInput({ ...cur, ...patch });
  const next: DhikrDef = {
    ...cur,
    ...merged,
    order: patch.order !== undefined ? cleanInt(patch.order, 0, 100_000) : cur.order,
    ts: nextClock(ledger, at),
    by: replicaId,
  };
  ledger.dhikrs[id] = next;
  return next;
}

export function deleteDhikr(ledger: Ledger, replicaId: string, id: string, at: number): boolean {
  const cur = ledger.dhikrs[id];
  if (!cur || cur.deleted) return false;
  ledger.dhikrs[id] = { ...cur, deleted: true, ts: nextClock(ledger, at), by: replicaId };
  return true;
}

/** Start the dhikr again from zero. The previous epoch stays in the history. */
export function resetDhikr(
  ledger: Ledger,
  replicaId: string,
  id: string,
  at: number,
  newEpoch: string = randomId(6),
): DhikrDef | null {
  const cur = ledger.dhikrs[id];
  if (!cur || cur.deleted) return null;
  const past = [{ epoch: cur.epoch, endedAt: Math.floor(at), goal: cur.goal }, ...cur.past].slice(0, MAX_PAST);
  const next: DhikrDef = { ...cur, epoch: newEpoch, past, ts: nextClock(ledger, at), by: replicaId };
  ledger.dhikrs[id] = next;
  return next;
}

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

function counterOf(rep: ReplicaLog, key: string): CounterLog {
  let c = rep.counters[key];
  if (!c) {
    c = { adj: 0, days: {} };
    rep.counters[key] = c;
  }
  return c;
}

/**
 * One tasbih. `interval` is the time since the previous tap when the user is in a
 * continuous session (null for the first tap of a session); it feeds the pace stats.
 */
export function recordTap(
  ledger: Ledger,
  replicaId: string,
  dhikrId: string,
  at: number,
  day: DayKey,
  hour: number,
  interval: number | null,
): TapRecord | null {
  const def = ledger.dhikrs[dhikrId];
  if (!def || def.deleted) return null;
  const rep = ensureReplica(ledger, replicaId);
  const counter = counterOf(rep, counterKey(dhikrId, def.epoch));
  let cell = counter.days[day];
  if (!cell) {
    cell = [0, 0, 0];
    counter.days[day] = cell;
  }
  cell[0] += 1;
  const paced = interval !== null && interval > 0 && interval <= PAUSE_MS ? Math.round(interval) : null;
  if (paced !== null) {
    cell[1] += paced;
    cell[2] += 1;
  }
  const h = hour >= 0 && hour < 24 ? hour : 0;
  rep.hours[h] = (rep.hours[h] ?? 0) + 1;
  touch(rep, at);
  return { dhikrId, epoch: def.epoch, day, hour: h, interval: paced };
}

/** Undo a tap recorded on this device. Returns false if the dhikr was reset since. */
export function revertTap(ledger: Ledger, replicaId: string, rec: TapRecord, at: number): boolean {
  const def = ledger.dhikrs[rec.dhikrId];
  if (!def || def.deleted || def.epoch !== rec.epoch) return false;
  const rep = ensureReplica(ledger, replicaId);
  const key = counterKey(rec.dhikrId, rec.epoch);
  const counter = counterOf(rep, key);
  const cell = counter.days[rec.day];
  if (cell && cell[0] > 0) {
    cell[0] -= 1;
    if (rec.interval !== null) {
      cell[1] = Math.max(0, cell[1] - rec.interval);
      cell[2] = Math.max(0, cell[2] - 1);
    }
    if (cell[0] === 0 && cell[1] === 0 && cell[2] === 0) delete counter.days[rec.day];
    rep.hours[rec.hour] = Math.max(0, (rep.hours[rec.hour] ?? 0) - 1);
  } else {
    counter.adj -= 1;
  }
  touch(rep, at);
  return true;
}

/** Undo when no tap record is available (e.g. after reopening the app). */
export function decrementTotal(ledger: Ledger, replicaId: string, dhikrId: string, at: number): boolean {
  const def = ledger.dhikrs[dhikrId];
  if (!def || def.deleted || totalOf(ledger, dhikrId) <= 0) return false;
  const rep = ensureReplica(ledger, replicaId);
  counterOf(rep, counterKey(dhikrId, def.epoch)).adj -= 1;
  touch(rep, at);
  return true;
}

/** "J'en ai déjà fait 12 000" : sets the total of the current epoch. Returns the delta. */
export function setTotal(ledger: Ledger, replicaId: string, dhikrId: string, target: number, at: number): number {
  const def = ledger.dhikrs[dhikrId];
  if (!def || def.deleted) return 0;
  const wanted = cleanInt(target, 0, MAX_COUNT);
  const delta = wanted - totalOf(ledger, dhikrId);
  if (delta === 0) return 0;
  const rep = ensureReplica(ledger, replicaId);
  counterOf(rep, counterKey(dhikrId, def.epoch)).adj += delta;
  touch(rep, at);
  return delta;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function counterTotal(c: CounterLog): number {
  let sum = c.adj;
  for (const day in c.days) sum += c.days[day]![0];
  return sum;
}

/** Total of a dhikr for its current epoch (or the given one), all devices together. */
export function totalOf(ledger: Ledger, dhikrId: string, epoch?: string): number {
  const def = ledger.dhikrs[dhikrId];
  const ep = epoch ?? def?.epoch;
  if (!ep) return 0;
  const key = counterKey(dhikrId, ep);
  let sum = 0;
  for (const rid in ledger.replicas) {
    const c = ledger.replicas[rid]!.counters[key];
    if (c) sum += counterTotal(c);
  }
  return Math.max(0, sum);
}

/** Total of the current epoch per device, for "iPhone 40 000 · PC 12 000". */
export function totalsByReplica(ledger: Ledger, dhikrId: string): { replicaId: string; label: string; total: number }[] {
  const def = ledger.dhikrs[dhikrId];
  if (!def) return [];
  const key = counterKey(dhikrId, def.epoch);
  const out: { replicaId: string; label: string; total: number }[] = [];
  for (const rid in ledger.replicas) {
    const rep = ledger.replicas[rid]!;
    const c = rep.counters[key];
    if (c) out.push({ replicaId: rid, label: rep.label, total: counterTotal(c) });
  }
  return out.sort((a, b) => b.total - a.total);
}

export interface DayAgg {
  n: number;
  ms: number;
  k: number;
}

/**
 * Activity per day, all devices together. Deleted dhikr are ignored.
 * `currentEpochOnly` keeps only what counts towards the current goal.
 */
export function dailyTotals(
  ledger: Ledger,
  opts: { dhikrId?: string; currentEpochOnly?: boolean } = {},
): Map<DayKey, DayAgg> {
  const out = new Map<DayKey, DayAgg>();
  for (const rid in ledger.replicas) {
    const rep = ledger.replicas[rid]!;
    for (const key in rep.counters) {
      const parts = splitCounterKey(key);
      if (!parts) continue;
      if (opts.dhikrId && parts.dhikrId !== opts.dhikrId) continue;
      const def = ledger.dhikrs[parts.dhikrId];
      if (!def || def.deleted) continue;
      if (opts.currentEpochOnly && parts.epoch !== def.epoch) continue;
      const days = rep.counters[key]!.days;
      for (const day in days) {
        const cell = days[day]!;
        const agg = out.get(day);
        if (agg) {
          agg.n += cell[0];
          agg.ms += cell[1];
          agg.k += cell[2];
        } else {
          out.set(day, { n: cell[0], ms: cell[1], k: cell[2] });
        }
      }
    }
  }
  return out;
}

export function hoursTotals(ledger: Ledger): number[] {
  const out = emptyHours();
  for (const rid in ledger.replicas) {
    const hours = ledger.replicas[rid]!.hours;
    for (let h = 0; h < 24; h++) out[h]! += Math.max(0, hours[h] ?? 0);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

function defWins(a: DhikrDef, b: DhikrDef): boolean {
  if (a.ts !== b.ts) return a.ts > b.ts;
  if (a.by !== b.by) return a.by > b.by;
  return JSON.stringify(a) > JSON.stringify(b);
}

function replicaWeight(r: ReplicaLog): number {
  let sum = 0;
  for (const key in r.counters) sum += Math.abs(counterTotal(r.counters[key]!));
  return sum;
}

function replicaWins(a: ReplicaLog, b: ReplicaLog): boolean {
  if (a.seq !== b.seq) return a.seq > b.seq;
  if (a.ts !== b.ts) return a.ts > b.ts;
  const wa = replicaWeight(a);
  const wb = replicaWeight(b);
  if (wa !== wb) return wa > wb;
  return a.label > b.label;
}

function cloneDef(d: DhikrDef): DhikrDef {
  return { ...d, past: d.past.map((p) => ({ ...p })) };
}

function cloneReplica(r: ReplicaLog): ReplicaLog {
  const counters: Record<string, CounterLog> = {};
  for (const key in r.counters) {
    const c = r.counters[key]!;
    const days: Record<DayKey, DayCell> = {};
    for (const day in c.days) {
      const cell = c.days[day]!;
      days[day] = [cell[0], cell[1], cell[2]];
    }
    counters[key] = { adj: c.adj, days };
  }
  return { seq: r.seq, ts: r.ts, label: r.label, hours: [...r.hours], counters };
}

export function cloneLedger(l: Ledger): Ledger {
  const out = emptyLedger();
  for (const id in l.dhikrs) out.dhikrs[id] = cloneDef(l.dhikrs[id]!);
  for (const rid in l.replicas) out.replicas[rid] = cloneReplica(l.replicas[rid]!);
  return out;
}

/** Returns a fresh ledger (no shared objects with the inputs). */
export function mergeLedgers(a: Ledger, b: Ledger): Ledger {
  const out = emptyLedger();
  const ids = new Set([...Object.keys(a.dhikrs), ...Object.keys(b.dhikrs)]);
  for (const id of [...ids].sort()) {
    const x = a.dhikrs[id];
    const y = b.dhikrs[id];
    const winner = !x ? y : !y ? x : defWins(y, x) ? y : x;
    if (winner) out.dhikrs[id] = cloneDef(winner);
  }
  const rids = new Set([...Object.keys(a.replicas), ...Object.keys(b.replicas)]);
  for (const rid of [...rids].sort()) {
    const x = a.replicas[rid];
    const y = b.replicas[rid];
    const winner = !x ? y : !y ? x : replicaWins(y, x) ? y : x;
    if (winner) out.replicas[rid] = cloneReplica(winner);
  }
  return out;
}

/** True when both ledgers hold the same versions of everything (cheap: no deep compare). */
export function ledgerEquals(a: Ledger, b: Ledger): boolean {
  const da = Object.keys(a.dhikrs);
  const ra = Object.keys(a.replicas);
  if (da.length !== Object.keys(b.dhikrs).length || ra.length !== Object.keys(b.replicas).length) return false;
  for (const id of da) {
    const x = a.dhikrs[id]!;
    const y = b.dhikrs[id];
    if (!y || x.ts !== y.ts || x.by !== y.by) return false;
  }
  for (const rid of ra) {
    const x = a.replicas[rid]!;
    const y = b.replicas[rid];
    if (!y || x.seq !== y.seq || x.ts !== y.ts) return false;
  }
  return true;
}

/** True when `a` already contains everything `b` has (merging b would change nothing). */
export function ledgerCovers(a: Ledger, b: Ledger): boolean {
  return ledgerEquals(mergeLedgers(a, b), a);
}

// ---------------------------------------------------------------------------
// Validation of data coming from outside (file, sync, other device)
// ---------------------------------------------------------------------------

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sanitizeDef(id: string, raw: unknown): DhikrDef | null {
  if (!isSafeId(id) || !isObject(raw)) return null;
  if (!isSafeId(raw.epoch) || !isSafeId(raw.by)) return null;
  const clean = cleanInput(raw as Partial<DhikrInput>);
  const past: PastEpoch[] = [];
  if (Array.isArray(raw.past)) {
    for (const p of raw.past.slice(0, MAX_PAST)) {
      if (isObject(p) && isSafeId(p.epoch)) {
        past.push({
          epoch: p.epoch,
          endedAt: cleanInt(p.endedAt, 0, Number.MAX_SAFE_INTEGER),
          goal: cleanInt(p.goal, 0, MAX_COUNT),
        });
      }
    }
  }
  return {
    id,
    ...clean,
    order: cleanInt(raw.order, 0, 100_000),
    epoch: raw.epoch,
    past,
    deleted: raw.deleted === true,
    ts: cleanInt(raw.ts, 0, Number.MAX_SAFE_INTEGER),
    by: raw.by,
  };
}

const COUNTER_KEY_RE = /^[0-9a-z-]{1,40}@[0-9a-z-]{1,40}$/;

function sanitizeReplica(raw: unknown): ReplicaLog | null {
  if (!isObject(raw)) return null;
  const hours = emptyHours();
  if (Array.isArray(raw.hours)) {
    for (let h = 0; h < 24; h++) hours[h] = cleanInt(raw.hours[h], 0, MAX_COUNT);
  }
  const counters: Record<string, CounterLog> = {};
  if (isObject(raw.counters)) {
    for (const key of Object.keys(raw.counters)) {
      const c = raw.counters[key];
      if (!COUNTER_KEY_RE.test(key) || !isObject(c)) continue;
      const days: Record<DayKey, DayCell> = {};
      if (isObject(c.days)) {
        for (const day of Object.keys(c.days)) {
          const cell = c.days[day];
          if (!isDayKey(day) || !Array.isArray(cell) || cell.length < 3) continue;
          days[day] = [
            cleanInt(cell[0], -MAX_COUNT, MAX_COUNT),
            cleanInt(cell[1], 0, 1e12),
            cleanInt(cell[2], 0, MAX_COUNT),
          ];
        }
      }
      counters[key] = { adj: cleanInt(c.adj, -MAX_COUNT, MAX_COUNT), days };
    }
  }
  return {
    seq: cleanInt(raw.seq, 0, Number.MAX_SAFE_INTEGER),
    ts: cleanInt(raw.ts, 0, Number.MAX_SAFE_INTEGER),
    label: cleanText(raw.label, 40),
    hours,
    counters,
  };
}

/** Parses untrusted data into a valid ledger, dropping anything malformed. */
export function sanitizeLedger(raw: unknown): Ledger | null {
  if (!isObject(raw) || raw.v !== LEDGER_VERSION || !isObject(raw.dhikrs) || !isObject(raw.replicas)) return null;
  const out = emptyLedger();
  for (const id of Object.keys(raw.dhikrs)) {
    const def = sanitizeDef(id, raw.dhikrs[id]);
    if (def) out.dhikrs[id] = def;
  }
  for (const rid of Object.keys(raw.replicas)) {
    if (!isSafeId(rid)) continue;
    const rep = sanitizeReplica(raw.replicas[rid]);
    if (rep) out.replicas[rid] = rep;
  }
  return out;
}
