import { describe, expect, it } from 'vitest';
import { afterCount, parseRun, runStillValid, SERIES, seriesDef, seriesTotal, stepBack, stepLabel, type SeriesRun } from '../src/core/series';

const prayer = (step: number): SeriesRun => ({ key: 'apres-priere', step, ids: ['subhanallah', 'alhamdulillah', 'allahuakbar', 'tahlil-complet'], back: 'salawat' });
const sleep = (step: number): SeriesRun => ({ key: 'avant-dormir', step, ids: ['subhanallah', 'alhamdulillah', 'allahuakbar'], back: null });

describe('séries', () => {
  it('après la prière : 33 Subḥāna-llāh, 33 Al-ḥamdu li-llāh, 33 Allāhu akbar, puis la formule complète, 100 en tout', () => {
    const def = seriesDef('apres-priere')!;
    expect(def.name).toBe('Après la prière');
    expect(def.steps).toEqual([
      { preset: 'subhanallah', count: 33 },
      { preset: 'alhamdulillah', count: 33 },
      { preset: 'allahuakbar', count: 33 },
      { preset: 'tahlil-complet', count: 1 },
    ]);
    expect(seriesTotal(def)).toBe(100);
  });

  it('avant de dormir : 33, 33 et 34, 100 en tout', () => {
    const def = seriesDef('avant-dormir')!;
    expect(def.name).toBe('Avant de dormir');
    expect(def.steps).toEqual([
      { preset: 'subhanallah', count: 33 },
      { preset: 'alhamdulillah', count: 33 },
      { preset: 'allahuakbar', count: 34 },
    ]);
    expect(seriesTotal(def)).toBe(100);
    expect(SERIES.map((s) => s.key)).toEqual(['apres-priere', 'avant-dormir']);
    expect(seriesDef('inconnue')).toBeNull();
  });

  it('une étape continue tant que son nombre n’est pas atteint, puis passe à la suivante', () => {
    expect(afterCount(prayer(0), 32)).toEqual({ kind: 'stay' });
    expect(afterCount(prayer(0), 33)).toEqual({ kind: 'next', run: prayer(1) });
    expect(afterCount(prayer(2), 33)).toEqual({ kind: 'next', run: prayer(3) });
  });

  it('la dernière étape atteinte termine la série', () => {
    expect(afterCount(prayer(3), 1)).toEqual({ kind: 'done' });
    expect(afterCount(sleep(2), 33)).toEqual({ kind: 'stay' });
    expect(afterCount(sleep(2), 34)).toEqual({ kind: 'done' });
  });

  it('annuler au tout début d’une étape revient à l’étape précédente, sinon rien ne change', () => {
    expect(stepBack(prayer(1), 0)).toEqual(prayer(0));
    expect(stepBack(prayer(0), 0)).toBeNull();
    expect(stepBack(prayer(1), 5)).toBeNull();
  });

  it('relit une série enregistrée seulement si elle est cohérente', () => {
    expect(parseRun(JSON.parse(JSON.stringify(prayer(2))))).toEqual(prayer(2));
    expect(parseRun(sleep(0))).toEqual(sleep(0));
    expect(parseRun({ ...prayer(0), key: 'inconnue' })).toBeNull();
    expect(parseRun({ ...prayer(0), ids: ['subhanallah', 'alhamdulillah', 'allahuakbar'] })).toBeNull();
    expect(parseRun({ ...prayer(0), step: 4 })).toBeNull();
    expect(parseRun({ ...prayer(0), step: -1 })).toBeNull();
    expect(parseRun({ ...prayer(0), step: 1.5 })).toBeNull();
    expect(parseRun({ ...prayer(0), ids: ['A B', 'alhamdulillah', 'allahuakbar', 'tahlil-complet'] })).toBeNull();
    expect(parseRun({ ...prayer(0), back: 'A B' })).toBeNull();
    expect(parseRun('apres-priere')).toBeNull();
    expect(parseRun(null)).toBeNull();
  });

  it('une série dont un dhikr a disparu n’est plus valable', () => {
    const run = prayer(1);
    expect(runStillValid(run, new Set(['subhanallah', 'alhamdulillah', 'allahuakbar', 'tahlil-complet', 'salawat']))).toBe(true);
    expect(runStillValid(run, new Set(['subhanallah', 'alhamdulillah', 'tahlil-complet']))).toBe(false);
  });

  it('nomme l’étape en cours', () => {
    expect(stepLabel(prayer(1))).toBe('Après la prière · 2/4');
    expect(stepLabel(sleep(2))).toBe('Avant de dormir · 3/3');
  });
});
