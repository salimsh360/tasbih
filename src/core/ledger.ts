/**
 * The ledger is the whole replicated state of the app, designed to be merged
 * between devices (iPhone, PC…) without ever losing or double-counting a tasbih.
 *
 * - Each device ("replica") only ever writes its own `ReplicaLog` and bumps its `seq`.
 *   Merging two ledgers keeps, for every replica, the log with the highest `seq`.
 *   Totals are the sum over replicas: a classic grow-only counter (CRDT), with
 *   undo stored as a decrement in the device's own log.
 * - Dhikr definitions (text, goal, rounds…) are last-writer-wins registers.
 * - "Recommencer à zéro" switches the dhikr to a new cycle (`epoch`): counters are keyed
 *   by dhikr AND cycle, so a reset on one device propagates without erasing history.
 *   Cycles are NOT last-writer-wins: every cycle any device has seen is kept, and the
 *   current one is the latest cycle nobody ended. An edit made elsewhere can then never
 *   bring back a cycle that was ended. The next cycle's id is derived from the previous
 *   one, so two devices that start over at the same point share the new cycle.
 * - "Corriger le total" stores the wanted total with each device's own count at that
 *   moment: what any device counts afterwards adds to it, and of two corrections the
 *   latest wins (they never add up).
 * - Every map has no prototype: an id coming from outside, even "constructor", is a key.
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
/** First cycle of a dhikr created from a model: the same on every device. */
export const FIRST_EPOCH = 'debut';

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
  /** Current cycle. */
  epoch: string;
  /** When the current cycle started (creation, or the last "Recommencer à zéro"). */
  since: number;
  /** Ended cycles, most recent first. */
  past: PastEpoch[];
  deleted: boolean;
  /** Last-writer-wins clock (ms) and writer. */
  ts: number;
  by: string;
}

/** [net taps, active milliseconds, taps with a measured interval]. */
export type DayCell = [number, number, number];

/**
 * "Corriger le total" made on this device: the cycle's total was set to `v` at `at`,
 * when each device's own count was `base[replicaId]`.
 */
export interface TotalFix {
  v: number;
  at: number;
  base: Record<string, number>;
}

export interface CounterLog {
  /** Undos that are not tied to a day (and corrections made by older versions). */
  adj: number;
  days: Record<DayKey, DayCell>;
  fix?: TotalFix;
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

/** A map keyed by ids that may come from outside: no prototype, so no key is special. */
export function dict<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

function own<T>(map: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}

export function emptyLedger(): Ledger {
  return { v: LEDGER_VERSION, dhikrs: dict(), replicas: dict() };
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
  let rep = own(ledger.replicas, replicaId);
  if (!rep) {
    rep = { seq: 0, ts: 0, label: '', hours: emptyHours(), counters: dict() };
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
    since: Math.floor(at),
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
  const cur = own(ledger.dhikrs, id);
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
  const cur = own(ledger.dhikrs, id);
  if (!cur || cur.deleted) return false;
  ledger.dhikrs[id] = { ...cur, deleted: true, ts: nextClock(ledger, at), by: replicaId };
  return true;
}

/** 53-bit string hash (cyrb53, public domain), written in base 36. */
function hash36(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * The cycle that follows `epoch`. The same on every device: if the iPhone and the PC
 * both start over from the same cycle before syncing, their new tasbih share one cycle.
 */
export function nextEpoch(dhikrId: string, epoch: string): string {
  return hash36(`${dhikrId}/${epoch}`);
}

/** Start the dhikr again from zero. The previous cycle stays in the history. */
export function resetDhikr(ledger: Ledger, replicaId: string, id: string, at: number, newEpoch?: string): DhikrDef | null {
  const cur = own(ledger.dhikrs, id);
  if (!cur || cur.deleted) return null;
  let epoch = newEpoch ?? nextEpoch(id, cur.epoch);
  if (epoch === cur.epoch || cur.past.some((p) => p.epoch === epoch)) epoch = randomId(8);
  const when = Math.floor(at);
  const past = sortPast([{ epoch: cur.epoch, endedAt: when, goal: cur.goal }, ...cur.past]);
  const next: DhikrDef = { ...cur, epoch, since: when, past, ts: nextClock(ledger, at), by: replicaId };
  ledger.dhikrs[id] = next;
  return next;
}

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

function counterOf(rep: ReplicaLog, key: string): CounterLog {
  let c = own(rep.counters, key);
  if (!c) {
    c = { adj: 0, days: dict() };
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
  const def = own(ledger.dhikrs, dhikrId);
  if (!def || def.deleted) return null;
  const rep = ensureReplica(ledger, replicaId);
  const counter = counterOf(rep, counterKey(dhikrId, def.epoch));
  let cell = own(counter.days, day);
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
  const def = own(ledger.dhikrs, rec.dhikrId);
  if (!def || def.deleted || def.epoch !== rec.epoch) return false;
  const rep = ensureReplica(ledger, replicaId);
  const key = counterKey(rec.dhikrId, rec.epoch);
  const counter = counterOf(rep, key);
  const cell = own(counter.days, rec.day);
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
  const def = own(ledger.dhikrs, dhikrId);
  if (!def || def.deleted || totalOf(ledger, dhikrId) <= 0) return false;
  const rep = ensureReplica(ledger, replicaId);
  counterOf(rep, counterKey(dhikrId, def.epoch)).adj -= 1;
  touch(rep, at);
  return true;
}

/**
 * "J'en ai déjà fait 12 000": sets the total of the current cycle. Returns the change.
 * What is counted afterwards (or meanwhile on a device not synced yet) adds to it, and
 * a correction made on another device does not add up with this one: the latest wins.
 */
export function setTotal(ledger: Ledger, replicaId: string, dhikrId: string, target: number, at: number): number {
  const def = own(ledger.dhikrs, dhikrId);
  if (!def || def.deleted) return 0;
  const wanted = cleanInt(target, 0, MAX_COUNT);
  const before = totalOf(ledger, dhikrId);
  if (wanted === before) return 0;
  const key = counterKey(dhikrId, def.epoch);
  const rep = ensureReplica(ledger, replicaId);
  const counter = counterOf(rep, key);
  const base = dict<number>();
  let latest = 0;
  for (const rid in ledger.replicas) {
    const c = own(ledger.replicas[rid]!.counters, key);
    if (!c) continue;
    base[rid] = counterTotal(c);
    if (c.fix) latest = Math.max(latest, c.fix.at);
  }
  // Its clock never goes backwards: a new correction always wins over the ones it saw.
  counter.fix = { v: wanted, at: Math.max(Math.floor(at), latest + 1), base };
  touch(rep, at);
  return wanted - before;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function counterTotal(c: CounterLog): number {
  let sum = c.adj;
  for (const day in c.days) sum += c.days[day]![0];
  return sum;
}

/** The correction in force for a cycle: the latest one, whichever device made it. */
function fixOf(ledger: Ledger, key: string): TotalFix | null {
  let fix: TotalFix | null = null;
  let by = '';
  for (const rid in ledger.replicas) {
    const f = own(ledger.replicas[rid]!.counters, key)?.fix;
    if (f && (!fix || f.at > fix.at || (f.at === fix.at && rid > by))) {
      fix = f;
      by = rid;
    }
  }
  return fix;
}

/** Total of a dhikr for its current cycle (or the given one), all devices together. */
export function totalOf(ledger: Ledger, dhikrId: string, epoch?: string): number {
  const ep = epoch ?? own(ledger.dhikrs, dhikrId)?.epoch;
  if (!ep) return 0;
  const key = counterKey(dhikrId, ep);
  const fix = fixOf(ledger, key);
  let sum = fix ? fix.v : 0;
  for (const rid in ledger.replicas) {
    const c = own(ledger.replicas[rid]!.counters, key);
    if (!c) continue;
    // After a correction, each device adds what it counted since (or never sent before).
    sum += counterTotal(c) - (fix ? (own(fix.base, rid) ?? 0) : 0);
  }
  return Math.max(0, sum);
}

/** Tasbih of the current cycle per device, for "iPhone 40 000 · PC 12 000". */
export function totalsByReplica(ledger: Ledger, dhikrId: string): { replicaId: string; label: string; total: number }[] {
  const def = own(ledger.dhikrs, dhikrId);
  if (!def) return [];
  const key = counterKey(dhikrId, def.epoch);
  const out: { replicaId: string; label: string; total: number }[] = [];
  for (const rid in ledger.replicas) {
    const rep = ledger.replicas[rid]!;
    const c = own(rep.counters, key);
    if (c) out.push({ replicaId: rid, label: rep.label, total: counterTotal(c) });
  }
  return out.sort((a, b) => b.total - a.total);
}

/** How much "Corriger le total" adds to (or removes from) the devices' tasbih in the current cycle. */
export function correctionOf(ledger: Ledger, dhikrId: string): number {
  const counted = totalsByReplica(ledger, dhikrId).reduce((sum, r) => sum + r.total, 0);
  return totalOf(ledger, dhikrId) - counted;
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
      const def = own(ledger.dhikrs, parts.dhikrId);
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

/** JSON with sorted keys: a total order for the rare exact ties. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Last-writer-wins for the content of a definition (text, goal, order, deletion). */
function defWins(a: DhikrDef, b: DhikrDef): boolean {
  if (a.ts !== b.ts) return a.ts > b.ts;
  if (a.by !== b.by) return a.by > b.by;
  return canonical(a) > canonical(b);
}

function sortPast(past: PastEpoch[]): PastEpoch[] {
  return past.sort((p, q) => q.endedAt - p.endedAt || (p.epoch < q.epoch ? -1 : p.epoch > q.epoch ? 1 : 0)).slice(0, MAX_PAST);
}

/**
 * Merges two versions of a definition. The content is last-writer-wins; the cycles are
 * not: each cycle seen on either side is kept with its latest date, a cycle that any
 * device ended stays ended, and the current cycle is the latest one nobody ended.
 */
function mergeDefs(x: DhikrDef, y: DhikrDef): DhikrDef {
  const base = defWins(y, x) ? y : x;
  const seen = new Map<string, { at: number; goal: number; ended: boolean }>();
  const note = (epoch: string, at: number, goal: number, ended: boolean) => {
    const cur = seen.get(epoch);
    if (!cur) seen.set(epoch, { at, goal, ended });
    else {
      if (at > cur.at || (at === cur.at && goal > cur.goal)) {
        cur.at = at;
        cur.goal = goal;
      }
      if (ended) cur.ended = true;
    }
  };
  for (const d of [x, y]) {
    // A current cycle brings no goal: the goal kept for a cycle is the one it had when it ended.
    note(d.epoch, d.since, 0, false);
    for (const p of d.past) note(p.epoch, p.endedAt, p.goal, true);
  }
  let epoch = '';
  let since = -1;
  for (const [e, s] of seen) {
    if (!s.ended && (s.at > since || (s.at === since && e > epoch))) {
      epoch = e;
      since = s.at;
    }
  }
  if (!epoch) {
    // Every cycle ended (damaged data): keep the one of the latest definition.
    epoch = base.epoch;
    since = seen.get(epoch)!.at;
  }
  const past = sortPast([...seen].filter(([e]) => e !== epoch).map(([e, s]) => ({ epoch: e, endedAt: s.at, goal: s.goal })));
  return { ...base, epoch, since, past };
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
  if (a.label !== b.label) return a.label > b.label;
  return canonical(a) > canonical(b);
}

function cloneDef(d: DhikrDef): DhikrDef {
  return { ...d, past: d.past.map((p) => ({ ...p })) };
}

function cloneFix(f: TotalFix): TotalFix {
  const base = dict<number>();
  for (const rid in f.base) base[rid] = f.base[rid]!;
  return { v: f.v, at: f.at, base };
}

function cloneReplica(r: ReplicaLog): ReplicaLog {
  const counters = dict<CounterLog>();
  for (const key in r.counters) {
    const c = r.counters[key]!;
    const days = dict<DayCell>();
    for (const day in c.days) {
      const cell = c.days[day]!;
      days[day] = [cell[0], cell[1], cell[2]];
    }
    counters[key] = c.fix ? { adj: c.adj, days, fix: cloneFix(c.fix) } : { adj: c.adj, days };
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
    const x = own(a.dhikrs, id);
    const y = own(b.dhikrs, id);
    const first = x ?? y;
    if (first) out.dhikrs[id] = cloneDef(mergeDefs(first, y ?? first));
  }
  const rids = new Set([...Object.keys(a.replicas), ...Object.keys(b.replicas)]);
  for (const rid of [...rids].sort()) {
    const x = own(a.replicas, rid);
    const y = own(b.replicas, rid);
    const winner = !x ? y : !y ? x : replicaWins(y, x) ? y : x;
    if (winner) out.replicas[rid] = cloneReplica(winner);
  }
  return out;
}

function defSignature(d: DhikrDef): string {
  return `${d.ts}|${d.by}|${d.epoch}|${d.since}|${d.past.map((p) => `${p.epoch}:${p.endedAt}:${p.goal}`).join(',')}`;
}

/** True when both ledgers hold the same versions of everything (cheap: no deep compare). */
export function ledgerEquals(a: Ledger, b: Ledger): boolean {
  const da = Object.keys(a.dhikrs);
  const ra = Object.keys(a.replicas);
  if (da.length !== Object.keys(b.dhikrs).length || ra.length !== Object.keys(b.replicas).length) return false;
  for (const id of da) {
    const y = own(b.dhikrs, id);
    if (!y || defSignature(a.dhikrs[id]!) !== defSignature(y)) return false;
  }
  for (const rid of ra) {
    const x = a.replicas[rid]!;
    const y = own(b.replicas, rid);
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
  // Written by an older version: the current cycle started at the last reset (or is the first one).
  const since = typeof raw.since === 'number' ? cleanInt(raw.since, 0, Number.MAX_SAFE_INTEGER) : past.reduce((m, p) => Math.max(m, p.endedAt), 0);
  const def: DhikrDef = {
    id,
    ...clean,
    order: cleanInt(raw.order, 0, 100_000),
    epoch: raw.epoch,
    since,
    past,
    deleted: raw.deleted === true,
    ts: cleanInt(raw.ts, 0, Number.MAX_SAFE_INTEGER),
    by: raw.by,
  };
  // Same form as a merge result: one entry per cycle, most recent first.
  return mergeDefs(def, def);
}

function sanitizeFix(raw: unknown): TotalFix | null {
  if (!isObject(raw)) return null;
  const base = dict<number>();
  if (isObject(raw.base)) {
    for (const rid of Object.keys(raw.base).slice(0, 1000)) {
      if (isSafeId(rid)) base[rid] = cleanInt(raw.base[rid], -MAX_COUNT, MAX_COUNT);
    }
  }
  return { v: cleanInt(raw.v, 0, MAX_COUNT), at: cleanInt(raw.at, 0, Number.MAX_SAFE_INTEGER), base };
}

const COUNTER_KEY_RE = /^[0-9a-z-]{1,40}@[0-9a-z-]{1,40}$/;

function sanitizeReplica(raw: unknown): ReplicaLog | null {
  if (!isObject(raw)) return null;
  const hours = emptyHours();
  if (Array.isArray(raw.hours)) {
    for (let h = 0; h < 24; h++) hours[h] = cleanInt(raw.hours[h], 0, MAX_COUNT);
  }
  const counters = dict<CounterLog>();
  if (isObject(raw.counters)) {
    for (const key of Object.keys(raw.counters)) {
      const c = raw.counters[key];
      if (!COUNTER_KEY_RE.test(key) || !isObject(c)) continue;
      const days = dict<DayCell>();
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
      const adj = cleanInt(c.adj, -MAX_COUNT, MAX_COUNT);
      const fix = sanitizeFix(c.fix);
      counters[key] = fix ? { adj, days, fix } : { adj, days };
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
