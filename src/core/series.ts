/**
 * Series: several adhkar said one after the other, the app moving to the next one by itself
 * (the tasbīḥ after the prayer, before sleeping). Each tasbih still goes to its own dhikr.
 * A running series belongs to this device only: it is never synchronised.
 */
import { isSafeId } from './ids';

export type SeriesKey = 'apres-priere' | 'avant-dormir';

export interface SeriesStep {
  /** Key of the model in PRESETS. */
  preset: string;
  count: number;
}

export interface SeriesDef {
  key: SeriesKey;
  name: string;
  steps: readonly SeriesStep[];
}

export const SERIES: readonly SeriesDef[] = [
  {
    key: 'apres-priere',
    name: 'Après la prière',
    steps: [
      { preset: 'subhanallah', count: 33 },
      { preset: 'alhamdulillah', count: 33 },
      { preset: 'allahuakbar', count: 33 },
      { preset: 'tahlil-complet', count: 1 },
    ],
  },
  {
    key: 'avant-dormir',
    name: 'Avant de dormir',
    steps: [
      { preset: 'subhanallah', count: 33 },
      { preset: 'alhamdulillah', count: 33 },
      { preset: 'allahuakbar', count: 34 },
    ],
  },
];

/** A series in progress on this device. */
export interface SeriesRun {
  key: SeriesKey;
  /** Index of the current step. */
  step: number;
  /** The dhikr of each step, in order. */
  ids: string[];
  /** The dhikr shown before the series started (the app goes back to it at the end). */
  back: string | null;
}

export type CountOutcome = { kind: 'stay' } | { kind: 'next'; run: SeriesRun } | { kind: 'done' };

export function seriesDef(key: string): SeriesDef | null {
  return SERIES.find((s) => s.key === key) ?? null;
}

export function seriesTotal(def: SeriesDef): number {
  return def.steps.reduce((sum, s) => sum + s.count, 0);
}

/** A series read back from storage, or null if it does not make sense (any more). */
export function parseRun(raw: unknown): SeriesRun | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const def = typeof r.key === 'string' ? seriesDef(r.key) : null;
  if (!def) return null;
  const ids = r.ids;
  if (!Array.isArray(ids) || ids.length !== def.steps.length || !ids.every(isSafeId)) return null;
  const step = r.step;
  if (typeof step !== 'number' || !Number.isInteger(step) || step < 0 || step >= def.steps.length) return null;
  const back = r.back ?? null;
  if (back !== null && !isSafeId(back)) return null;
  return { key: def.key, step, ids: [...ids], back };
}

/** After a tasbih on the current step, which now counts `stepCount`. */
export function afterCount(run: SeriesRun, stepCount: number): CountOutcome {
  const def = seriesDef(run.key);
  const step = def?.steps[run.step];
  if (!def || !step || stepCount < step.count) return { kind: 'stay' };
  if (run.step >= def.steps.length - 1) return { kind: 'done' };
  return { kind: 'next', run: { ...run, step: run.step + 1 } };
}

/** Undo at the very start of a step goes back to the previous one; otherwise null (no change). */
export function stepBack(run: SeriesRun, stepCount: number): SeriesRun | null {
  return stepCount === 0 && run.step > 0 ? { ...run, step: run.step - 1 } : null;
}

/** Every dhikr of the series still exists. */
export function runStillValid(run: SeriesRun, alive: ReadonlySet<string>): boolean {
  return run.ids.every((id) => alive.has(id));
}

/** « 2/4 · Après la prière » (the step first: a narrow screen cuts the end of the label). */
export function stepLabel(run: SeriesRun): string {
  const def = seriesDef(run.key);
  return def ? `${run.step + 1}/${def.steps.length} · ${def.name}` : '';
}
