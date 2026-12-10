/**
 * Dhikr present from the start, next to the one chosen at the welcome: taḥmīd, takbīr
 * and istighfār (asked by the user). They have fixed ids, a fixed first cycle and the
 * lowest possible clock, so that:
 * - two devices adding them never make duplicates (same ids, same counters);
 * - any real change (goal, text, deletion) made on any device always wins over them;
 * - a default the user deleted is never added again (its deleted definition stays).
 */
import { FIRST_EPOCH, liveDhikrs, type DhikrDef, type Ledger } from './ledger';
import { PRESETS, type Preset } from './presets';

export const DEFAULT_KEYS = ['alhamdulillah', 'allahuakbar', 'istighfar'] as const;
const DEFAULT_ORDER = 1000;
const DEFAULT_AUTHOR = 'defaut';

const compact = (s: string) => s.replace(/\s+/g, '');

/** Same dhikr: same Arabic text (spaces aside) or same transliteration. */
export function sameDhikr(a: { ar: string; tr: string }, b: { ar: string; tr: string }): boolean {
  return (a.ar !== '' && compact(a.ar) === compact(b.ar)) || (a.tr !== '' && a.tr === b.tr);
}

/** Adds the default dhikr that are missing. Returns the ids added. */
export function ensureDefaults(ledger: Ledger): string[] {
  const live = liveDhikrs(ledger);
  const added: string[] = [];
  DEFAULT_KEYS.forEach((key, i) => {
    if (Object.prototype.hasOwnProperty.call(ledger.dhikrs, key)) return;
    const p = PRESETS.find((x) => x.key === key);
    if (!p) return;
    // The user already has this dhikr under another id (written by hand, or older version).
    if (live.some((d) => sameDhikr(d, p))) return;
    ledger.dhikrs[key] = implicitDef(p, DEFAULT_ORDER + i);
    added.push(key);
  });
  return added;
}

/**
 * The dhikr of a model that a series needs: the one already there (same text, any id), or
 * else added like the defaults (the model's id, the lowest clock): the same dhikr defined on
 * another device, with its goal, always wins over it. A model the user deleted keeps its
 * deleted id and comes back under the next free one (« allahuakbar-2 »…): the same on every
 * device, so two devices doing it get one dhikr, not two. Null only if none is free.
 */
export function ensurePresetDhikr(ledger: Ledger, preset: Preset, order: number): string | null {
  const existing = liveDhikrs(ledger).find((d) => sameDhikr(d, preset));
  if (existing) return existing.id;
  for (let n = 1; n <= 99; n++) {
    const id = n === 1 ? preset.key : `${preset.key}-${n}`;
    if (Object.prototype.hasOwnProperty.call(ledger.dhikrs, id)) continue;
    ledger.dhikrs[id] = implicitDef(preset, order, id);
    return id;
  }
  return null;
}

function implicitDef(p: Preset, order: number, id = p.key): DhikrDef {
  return {
    id,
    ar: p.ar,
    tr: p.tr,
    fr: p.fr,
    cycle: p.cycle,
    goal: 0,
    deadline: null,
    daily: 0,
    order,
    epoch: FIRST_EPOCH,
    since: 0,
    past: [],
    deleted: false,
    ts: 1,
    by: DEFAULT_AUTHOR,
  };
}
