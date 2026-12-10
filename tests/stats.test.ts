import { describe, expect, it } from 'vitest';
import { addDays, dayKeyOf, diffDays, isDayKey, weekdayOf } from '../src/core/dates';
import { fmtDay, fmtDuration, fmtDurationShort, fmtInt, fmtPercent, frenchSpacing, toArabicDigits, versionLabel } from '../src/core/format';
import { buildInsights } from '../src/core/insights';
import type { DayAgg } from '../src/core/ledger';
import { computePlan } from '../src/core/plan';
import { arabicLetterCount, bestHours, estimatedPace, heatmap, lastDays, measuredPace, streakOf, summarize } from '../src/core/stats';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/core/settings';

const TODAY = '2026-12-04';

function days(entries: [string, number, number?, number?][]): Map<string, DayAgg> {
  return new Map(entries.map(([d, n, ms = 0, k = 0]) => [d, { n, ms, k }]));
}

/** Intl uses narrow no-break spaces in French: compare with plain spaces. */
const plain = (s: string) => s.replace(/[  ]/g, ' ');

describe('jours', () => {
  it('le jour peut commencer après minuit (nuit)', () => {
    const at = new Date(2026, 11, 5, 2, 30).getTime();
    expect(dayKeyOf(at)).toBe('2026-12-05');
    expect(dayKeyOf(at, 4)).toBe('2026-12-04');
  });

  it('calculs de dates sans décalage d’heure d’été', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-28', 1)).toBe('2027-03-29');
    expect(diffDays('2026-12-04', '2027-02-11')).toBe(69);
    expect(weekdayOf('2026-12-04')).toBe(4); // Friday
    expect(isDayKey('2026-02-30')).toBe(false);
    expect(isDayKey('2028-02-29')).toBe(true);
  });
});

describe('rythme', () => {
  it('mesure les tasbih par minute à partir des intervalles enregistrés', () => {
    const d = days([[TODAY, 100, 60_000 * 2, 90]]);
    expect(measuredPace(d, TODAY)).toBeCloseTo(45);
    expect(measuredPace(days([[TODAY, 10, 10_000, 9]]), TODAY)).toBeNull();
    // Older than the window: ignored.
    expect(measuredPace(days([[addDays(TODAY, -90), 100, 60_000, 90]]), TODAY)).toBeNull();
  });

  it('estime le rythme selon la longueur du dhikr', () => {
    expect(arabicLetterCount('سُبْحَانَ اللَّهِ')).toBe(9);
    expect(estimatedPace('سُبْحَانَ اللَّهِ')).toBeCloseTo(60);
    expect(estimatedPace('لَا إِلَٰهَ إِلَّا اللَّهُ')).toBeCloseTo(45);
    expect(estimatedPace('', 'Subhanallah')).toBeGreaterThan(30);
  });
});

describe('régularité', () => {
  it('série en cours (aujourd’hui ou jusqu’à hier) et meilleure série', () => {
    const d = days([
      ['2026-11-20', 5],
      ['2026-11-21', 5],
      ['2026-11-22', 5],
      ['2026-11-23', 5],
      [addDays(TODAY, -2), 3],
      [addDays(TODAY, -1), 3],
    ]);
    expect(streakOf(d, TODAY)).toEqual({ current: 2, best: 4, includesToday: false });
    d.set(TODAY, { n: 1, ms: 0, k: 0 });
    expect(streakOf(d, TODAY)).toEqual({ current: 3, best: 4, includesToday: true });
  });

  it('les 7 derniers jours, du plus ancien au plus récent', () => {
    const d = days([[TODAY, 10], [addDays(TODAY, -6), 4]]);
    const last = lastDays(d, TODAY, 7);
    expect(last).toHaveLength(7);
    expect(last[0]).toEqual({ day: addDays(TODAY, -6), n: 4 });
    expect(last[6]).toEqual({ day: TODAY, n: 10 });
  });

  it('carte de chaleur : colonnes lundi→dimanche, jours futurs marqués', () => {
    const d = days([[TODAY, 100], [addDays(TODAY, -1), 10]]);
    const cols = heatmap(d, TODAY, 4);
    expect(cols).toHaveLength(4);
    expect(cols.every((c) => c.length === 7)).toBe(true);
    const flat = cols.flat();
    expect(flat.find((c) => c.day === TODAY)?.level).toBe(4);
    expect(flat.find((c) => c.day === addDays(TODAY, 1))?.level).toBe(-1);
    expect(weekdayOf(cols[0]![0]!.day)).toBe(0);
  });

  it('meilleur créneau de 3 heures', () => {
    const hours = new Array<number>(24).fill(0);
    hours[5] = 60;
    hours[6] = 40;
    hours[21] = 20;
    expect(bestHours(hours)).toEqual({ from: 5, to: 8, share: 100 / 120 });
    expect(bestHours(new Array(24).fill(1))).toBeNull();
  });

  it('résumé', () => {
    const s = summarize(days([[TODAY, 10, 5000], ['2026-11-01', 30, 1000]]));
    expect(s).toEqual({ total: 40, activeDays: 2, activeMs: 6000, best: { day: '2026-11-01', n: 30 } });
  });
});

describe('textes', () => {
  it('nombres, pourcentages et durées en français', () => {
    expect(plain(fmtInt(70000))).toBe('70 000');
    expect(plain(fmtPercent(0.17636))).toBe('17,6 %');
    expect(plain(fmtPercent(0.9999))).toBe('99,9 %');
    expect(plain(fmtDuration(38.2))).toBe('38 min');
    expect(plain(fmtDuration(125))).toBe('2 h 05');
    expect(plain(fmtDuration(1555.6))).toBe('25 h 56');
    expect(plain(fmtDuration(0.2))).toBe('moins d’1 min');
    // In a small card (Progrès), the short form keeps the figure inside the card.
    expect(plain(fmtDurationShort(0.2))).toBe('< 1 min');
    expect(plain(fmtDurationShort(125))).toBe('2 h 05');
    expect(fmtDay(TODAY, TODAY)).toBe('aujourd’hui');
    expect(fmtDay('2026-12-05', TODAY)).toBe('demain');
    expect(fmtDay('2026-12-10', TODAY)).toBe('jeudi 10 décembre');
    expect(toArabicDigits('12 345')).toBe('١٢ ٣٤٥');
  });

  it('les conseils reprennent les vrais chiffres du plan', () => {
    const plan = computePlan({
      goal: 70_000,
      total: 1000,
      today: TODAY,
      deadline: addDays(TODAY, 68),
      daily: 0,
      doneToday: 0,
      history: new Map([[addDays(TODAY, -1), 1000]]),
      pacePerMin: 45,
    });
    const texts = buildInsights({
      today: TODAY,
      plan,
      pace: 45,
      paceMeasured: true,
      streak: { current: 3, best: 3, includesToday: false },
      bestHours: { from: 5, to: 8, share: 0.5 },
    }).map((i) => plain(i.text));
    expect(texts[0]).toBe('Il reste 69 000, soit environ 25 h 33 de dhikr à ton rythme (45/min).');
    expect(texts[1]).toContain('1 000 aujourd’hui');
    expect(texts.some((t) => t.startsWith('Avec ta moyenne récente (1 000 par jour)'))).toBe(true);
    expect(texts.some((t) => t.startsWith('Régularité : 3 jours'))).toBe(true);
    expect(texts.some((t) => t.includes('5 h – 8 h'))).toBe(true);
  });
});

describe('réglages', () => {
  it('valeurs par défaut et nettoyage', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({ theme: 'rose', guardMs: 99999, volume: 3, dayStartHour: 4, activeId: 'x y', sound: true });
    expect(s.theme).toBe('auto');
    expect(s.guardMs).toBe(1000);
    expect(s.volume).toBe(1);
    expect(s.dayStartHour).toBe(4);
    expect(s.activeId).toBeNull();
    expect(s.sound).toBe(true);
  });
});

describe('typographie française', () => {
  const NB = '\u00a0';
  it('« » : ; ? ! jamais seuls en début de ligne (espaces insécables)', () => {
    expect(frenchSpacing('prêts dans « Mes dhikr ».')).toBe(`prêts dans «${NB}Mes dhikr${NB}».`);
    expect(frenchSpacing('Recommencer à zéro ?')).toBe(`Recommencer à zéro${NB}?`);
    expect(frenchSpacing('Pour finir le jeudi 11 février : 1 000 aujourd’hui ; bravo !')).toBe(`Pour finir le jeudi 11 février${NB}: 1\u202f000 aujourd’hui${NB}; bravo${NB}!`);
  });
  it('un nombre écrit « 1 000 » ne se coupe pas', () => {
    expect(frenchSpacing('Signal à chaque tour et tous les 1 000')).toBe('Signal à chaque tour et tous les 1\u202f000');
    expect(frenchSpacing('70 000 tasbih en 100 jours')).toBe('70\u202f000 tasbih en 100 jours');
    expect(frenchSpacing('tour 1 · 21/33 · 12 345 678')).toBe('tour 1 · 21/33 · 12\u202f345\u202f678');
  });
  it('« 44 % » ne se coupe pas entre le nombre et le signe %', () => {
    expect(frenchSpacing('Ton moment le plus régulier : 5 h – 8 h (44 % de tes tasbih).')).toBe(`Ton moment le plus régulier${NB}: 5 h – 8 h (44\u202f% de tes tasbih).`);
    expect(frenchSpacing('46,2 %')).toBe('46,2\u202f%');
  });
  it('ne touche à rien d’autre, et une deuxième fois ne change rien', () => {
    expect(frenchSpacing('https://salimsh360.github.io/tasbih/ · 12/33')).toBe('https://salimsh360.github.io/tasbih/ · 12/33');
    const once = frenchSpacing('« A » : B ?');
    expect(frenchSpacing(once)).toBe(once);
  });
});

describe('numéro de version', () => {
  it('numéro, date et référence du commit', () => {
    expect(versionLabel({ version: '1.12', date: '2026-12-04', commit: 'a1b2c3d' })).toBe('Version 1.12 du 4 déc. 2026 (a1b2c3d)');
  });
  it('sans git (copie des fichiers) : le numéro seul', () => {
    expect(versionLabel({ version: '1.0', date: '', commit: '' })).toBe('Version 1.0');
  });
});
