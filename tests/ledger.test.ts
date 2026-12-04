import { describe, expect, it } from 'vitest';
import {
  correctionOf,
  counterKey,
  createDhikr,
  dailyTotals,
  decrementTotal,
  deleteDhikr,
  emptyLedger,
  hoursTotals,
  ledgerCovers,
  ledgerEquals,
  liveDhikrs,
  mergeLedgers,
  nextClock,
  recordTap,
  resetDhikr,
  revertTap,
  sanitizeLedger,
  setTotal,
  totalOf,
  totalsByReplica,
  updateDhikr,
  type Ledger,
  type TapRecord,
} from '../src/core/ledger';

const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
const DAY = '2026-12-04';

function base(): { l: Ledger; id: string } {
  const l = emptyLedger();
  const def = createDhikr(l, 'iphone', { ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', fr: 'Gloire à Allah', cycle: 33, goal: 70_000 }, T0, 'dk1', 'e1');
  return { l, id: def.id };
}

function taps(l: Ledger, rid: string, id: string, n: number, at = T0, day = DAY): TapRecord[] {
  const out: TapRecord[] = [];
  for (let i = 0; i < n; i++) {
    const rec = recordTap(l, rid, id, at + i * 1000, day, 9, i === 0 ? null : 1000);
    if (rec) out.push(rec);
  }
  return out;
}

/** Deterministic PRNG for the property tests. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('comptage', () => {
  it('chaque tasbih ajoute 1 au total, au jour et à l’heure, et fait avancer la version de l’appareil', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 5);
    expect(totalOf(l, id)).toBe(5);
    const day = dailyTotals(l).get(DAY);
    expect(day).toEqual({ n: 5, ms: 4000, k: 4 });
    expect(hoursTotals(l)[9]).toBe(5);
    expect(l.replicas.iphone?.seq).toBe(5);
  });

  it('un intervalle plus long qu’une pause (15 s) ne compte pas dans le rythme', () => {
    const { l, id } = base();
    recordTap(l, 'iphone', id, T0, DAY, 9, null);
    recordTap(l, 'iphone', id, T0 + 60_000, DAY, 9, 60_000);
    expect(dailyTotals(l).get(DAY)).toEqual({ n: 2, ms: 0, k: 0 });
  });

  it('annuler retire exactement le dernier tasbih et nettoie le jour vide', () => {
    const { l, id } = base();
    const recs = taps(l, 'iphone', id, 2);
    expect(revertTap(l, 'iphone', recs[1]!, T0 + 5000)).toBe(true);
    expect(totalOf(l, id)).toBe(1);
    expect(dailyTotals(l).get(DAY)).toEqual({ n: 1, ms: 0, k: 0 });
    expect(revertTap(l, 'iphone', recs[0]!, T0 + 6000)).toBe(true);
    expect(totalOf(l, id)).toBe(0);
    expect(l.replicas.iphone?.counters[counterKey(id, 'e1')]?.days[DAY]).toBeUndefined();
    expect(hoursTotals(l)[9]).toBe(0);
  });

  it('annuler après une remise à zéro ne touche pas au nouveau compteur', () => {
    const { l, id } = base();
    const recs = taps(l, 'iphone', id, 3);
    resetDhikr(l, 'iphone', id, T0 + 10_000, 'e2');
    taps(l, 'iphone', id, 2, T0 + 20_000);
    expect(revertTap(l, 'iphone', recs[2]!, T0 + 30_000)).toBe(false);
    expect(totalOf(l, id)).toBe(2);
  });

  it('annuler sans historique (app rouverte) retire 1 sans jamais passer sous zéro', () => {
    const { l, id } = base();
    expect(decrementTotal(l, 'iphone', id, T0)).toBe(false);
    taps(l, 'pc', id, 1);
    expect(decrementTotal(l, 'iphone', id, T0 + 1)).toBe(true);
    expect(totalOf(l, id)).toBe(0);
    expect(decrementTotal(l, 'iphone', id, T0 + 2)).toBe(false);
  });

  it('ajuster le total (« j’en ai déjà fait 12 000 ») tient compte des autres appareils', () => {
    const { l, id } = base();
    taps(l, 'pc', id, 10);
    expect(setTotal(l, 'iphone', id, 12_000, T0)).toBe(11_990);
    expect(totalOf(l, id)).toBe(12_000);
    // Manual adjustments are not activity: daily stats only show real taps.
    expect(dailyTotals(l).get(DAY)?.n).toBe(10);
    expect(setTotal(l, 'iphone', id, 500, T0 + 1)).toBe(-11_500);
    expect(totalOf(l, id)).toBe(500);
  });

  it('remettre à zéro garde l’ancien cycle dans l’historique', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 7);
    const def = resetDhikr(l, 'iphone', id, T0 + 1000, 'e2');
    expect(def?.epoch).toBe('e2');
    expect(def?.past[0]).toMatchObject({ epoch: 'e1', goal: 70_000 });
    expect(totalOf(l, id)).toBe(0);
    expect(totalOf(l, id, 'e1')).toBe(7);
    expect(dailyTotals(l, { currentEpochOnly: true }).get(DAY)).toBeUndefined();
    expect(dailyTotals(l).get(DAY)?.n).toBe(7);
  });

  it('un dhikr supprimé ne compte plus et disparaît de la liste', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 3);
    expect(deleteDhikr(l, 'iphone', id, T0 + 1)).toBe(true);
    expect(recordTap(l, 'iphone', id, T0 + 2, DAY, 9, null)).toBeNull();
    expect(liveDhikrs(l)).toHaveLength(0);
    expect(dailyTotals(l).size).toBe(0);
  });

  it('l’horloge des modifications ne recule jamais, même si l’heure de l’appareil est en retard', () => {
    const { l, id } = base();
    const late = T0 - 86_400_000;
    expect(nextClock(l, late)).toBe(T0 + 1);
    const def = updateDhikr(l, 'pc', id, { goal: 1000 }, late);
    expect(def?.ts).toBe(T0 + 1);
  });
});

describe('fusion entre appareils', () => {
  it('additionne les tasbih faits sur l’iPhone et sur le PC, sans doublon', () => {
    const { l, id } = base();
    const phone = mergeLedgers(l, emptyLedger());
    const pc = mergeLedgers(l, emptyLedger());
    taps(phone, 'iphone', id, 40);
    taps(pc, 'pc', id, 25);
    const m1 = mergeLedgers(phone, pc);
    expect(totalOf(m1, id)).toBe(65);
    // Merging the same data again changes nothing (idempotent).
    const m2 = mergeLedgers(m1, pc);
    expect(totalOf(m2, id)).toBe(65);
    expect(ledgerEquals(m1, m2)).toBe(true);
    expect(totalsByReplica(m1, id).map((r) => [r.replicaId, r.total])).toEqual([
      ['iphone', 40],
      ['pc', 25],
    ]);
  });

  it('garde la version la plus récente du journal de chaque appareil', () => {
    const { l, id } = base();
    const old = mergeLedgers(l, emptyLedger());
    taps(old, 'iphone', id, 3);
    const newer = mergeLedgers(old, emptyLedger());
    taps(newer, 'iphone', id, 4);
    expect(totalOf(mergeLedgers(old, newer), id)).toBe(7);
    expect(totalOf(mergeLedgers(newer, old), id)).toBe(7);
  });

  it('la modification la plus récente d’un dhikr gagne', () => {
    const { l, id } = base();
    const a = mergeLedgers(l, emptyLedger());
    const b = mergeLedgers(l, emptyLedger());
    updateDhikr(a, 'iphone', id, { goal: 1000 }, T0 + 10);
    updateDhikr(b, 'pc', id, { goal: 5000 }, T0 + 20);
    expect(mergeLedgers(a, b).dhikrs[id]?.goal).toBe(5000);
    expect(mergeLedgers(b, a).dhikrs[id]?.goal).toBe(5000);
  });

  it('une remise à zéro faite sur un appareil s’applique partout ; les tasbih faits avant restent dans l’historique', () => {
    const { l, id } = base();
    const phone = mergeLedgers(l, emptyLedger());
    const pc = mergeLedgers(l, emptyLedger());
    taps(pc, 'pc', id, 10);
    resetDhikr(phone, 'iphone', id, T0 + 100, 'e2');
    taps(phone, 'iphone', id, 2, T0 + 200);
    const merged = mergeLedgers(pc, phone);
    expect(totalOf(merged, id)).toBe(2);
    expect(totalOf(merged, id, 'e1')).toBe(10);
  });

  it('une modification faite ailleurs n’annule pas une remise à zéro : le nouveau cycle et ses tasbih restent', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 1000);
    const phone = mergeLedgers(l, emptyLedger());
    const pc = mergeLedgers(l, emptyLedger());
    // The iPhone starts over and counts 500; meanwhile the PC (not synced) edits the goal, later.
    resetDhikr(phone, 'iphone', id, T0 + 100_000);
    taps(phone, 'iphone', id, 500, T0 + 200_000);
    updateDhikr(pc, 'pc', id, { goal: 100_000 }, T0 + 300_000);
    for (const merged of [mergeLedgers(phone, pc), mergeLedgers(pc, phone)]) {
      const def = merged.dhikrs[id]!;
      expect(def.goal).toBe(100_000);
      expect(def.epoch).toBe(phone.dhikrs[id]!.epoch);
      expect(totalOf(merged, id)).toBe(500);
      expect(def.past.map((p) => [p.epoch, totalOf(merged, id, p.epoch)])).toEqual([['e1', 1000]]);
    }
  });

  it('remise à zéro sur deux appareils avant de se synchroniser : un seul nouveau cycle, les tasbih s’additionnent', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 70);
    const phone = mergeLedgers(l, emptyLedger());
    const pc = mergeLedgers(l, emptyLedger());
    resetDhikr(phone, 'iphone', id, T0 + 100_000);
    resetDhikr(pc, 'pc', id, T0 + 150_000);
    taps(phone, 'iphone', id, 12, T0 + 200_000);
    taps(pc, 'pc', id, 8, T0 + 200_000);
    const merged = mergeLedgers(phone, pc);
    expect(merged.dhikrs[id]!.epoch).toBe(phone.dhikrs[id]!.epoch);
    expect(totalOf(merged, id)).toBe(20);
    expect(merged.dhikrs[id]!.past.map((p) => p.epoch)).toEqual(['e1']);
    // The PC then starts over once more: its later cycle becomes the current one everywhere.
    resetDhikr(pc, 'pc', id, T0 + 300_000);
    taps(pc, 'pc', id, 3, T0 + 400_000);
    const later = mergeLedgers(phone, pc);
    expect(totalOf(later, id)).toBe(3);
    expect(later.dhikrs[id]!.past.map((p) => totalOf(later, id, p.epoch))).toEqual([20, 70]);
  });

  it('deux corrections du total faites sur deux appareils ne s’additionnent pas', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 1000);
    const phone = mergeLedgers(l, emptyLedger());
    const pc = mergeLedgers(l, emptyLedger());
    // "I counted 500 more on my beads": typed on the iPhone, then again on the PC (still showing 1 000).
    setTotal(phone, 'iphone', id, 1500, T0 + 10_000);
    setTotal(pc, 'pc', id, 1500, T0 + 20_000);
    expect(totalOf(mergeLedgers(phone, pc), id)).toBe(1500);
    expect(totalOf(mergeLedgers(pc, phone), id)).toBe(1500);
    // Both set 12 000: the result is 12 000, not 24 000.
    setTotal(phone, 'iphone', id, 12_000, T0 + 30_000);
    setTotal(pc, 'pc', id, 12_000, T0 + 40_000);
    expect(totalOf(mergeLedgers(phone, pc), id)).toBe(12_000);
  });

  it('après une correction, ce qui est compté (ici ou sur un appareil pas encore synchronisé) s’ajoute', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 1000);
    const phone = mergeLedgers(l, emptyLedger());
    const pc = mergeLedgers(l, emptyLedger());
    // Both devices set the total to 0 (the old bug made the sum −1 000 and hid the next taps).
    setTotal(phone, 'iphone', id, 0, T0 + 10_000);
    setTotal(pc, 'pc', id, 0, T0 + 20_000);
    taps(phone, 'iphone', id, 300, T0 + 30_000);
    expect(totalOf(phone, id)).toBe(300);
    const merged = mergeLedgers(phone, pc);
    expect(totalOf(merged, id)).toBe(300);
    expect(correctionOf(merged, id)).toBe(-1000);
    // The PC counted 40 while the iPhone's correction to 5 000 was not synced yet: they add.
    const pc2 = mergeLedgers(merged, emptyLedger());
    taps(pc2, 'pc', id, 40, T0 + 50_000);
    setTotal(merged, 'iphone', id, 5000, T0 + 60_000);
    expect(totalOf(mergeLedgers(merged, pc2), id)).toBe(5040);
  });

  it('renvoie un nouvel objet : modifier le résultat ne modifie pas les entrées', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 1);
    const copy = mergeLedgers(l, emptyLedger());
    taps(copy, 'iphone', id, 1);
    expect(totalOf(l, id)).toBe(1);
    expect(totalOf(copy, id)).toBe(2);
  });

  it('propriétés avec remises à zéro, modifications et corrections : même résultat dans tout ordre, aucun tasbih perdu (400 scénarios)', () => {
    const canon = (l: Ledger) => JSON.stringify(sanitizeLedger(JSON.parse(JSON.stringify(l))), (_k, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
    );
    for (let seed = 1; seed <= 400; seed++) {
      const rnd = mulberry32(seed * 7919);
      const { l, id } = base();
      const devices = ['iphone', 'pc', 'ipad'];
      const replicas = devices.map(() => mergeLedgers(l, emptyLedger()));
      let net = 0;
      for (let step = 0; step < 80; step++) {
        const d = Math.floor(rnd() * devices.length);
        const rid = devices[d]!;
        const at = T0 + step * 1000 + Math.floor(rnd() * 5000);
        const op = rnd();
        if (op < 0.6) {
          if (recordTap(replicas[d]!, rid, id, at, DAY, 10, 800)) net += 1;
        } else if (op < 0.68) {
          // Half of the resets as older versions did them (a random new cycle).
          resetDhikr(replicas[d]!, rid, id, at, rnd() < 0.5 ? undefined : `x${seed}-${step}`);
        } else if (op < 0.74) {
          updateDhikr(replicas[d]!, rid, id, { goal: Math.floor(rnd() * 5) * 1000 }, at);
        } else if (op < 0.8) {
          setTotal(replicas[d]!, rid, id, Math.floor(rnd() * 3000), at);
        } else {
          replicas[d] = mergeLedgers(replicas[d]!, replicas[Math.floor(rnd() * devices.length)]!);
        }
      }
      const [a, b, c] = replicas as [Ledger, Ledger, Ledger];
      const abc = mergeLedgers(mergeLedgers(a, b), c);
      expect(canon(mergeLedgers(a, b))).toBe(canon(mergeLedgers(b, a)));
      expect(canon(abc)).toBe(canon(mergeLedgers(a, mergeLedgers(b, c))));
      expect(canon(abc)).toBe(canon(mergeLedgers(mergeLedgers(c, a), b)));
      expect(canon(mergeLedgers(abc, abc))).toBe(canon(abc));
      expect(canon(mergeLedgers(abc, a))).toBe(canon(abc));
      // Every tasbih is somewhere: in the current cycle or in an older one.
      expect(dailyTotals(abc).get(DAY)?.n ?? 0).toBe(net);
      // The current cycle is one nobody ended, and it is never listed among the old ones.
      const def = abc.dhikrs[id]!;
      expect(def.past.some((p) => p.epoch === def.epoch)).toBe(false);
    }
  });

  it('propriétés : commutative, associative, idempotente ; converge vers le vrai total (500 scénarios)', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const rnd = mulberry32(seed);
      const { l, id } = base();
      const devices = ['iphone', 'pc', 'ipad'];
      const replicas = devices.map(() => mergeLedgers(l, emptyLedger()));
      const undo: TapRecord[][] = devices.map(() => []);
      let expected = 0;
      for (let step = 0; step < 60; step++) {
        const d = Math.floor(rnd() * devices.length);
        const r = replicas[d]!;
        const rid = devices[d]!;
        const at = T0 + step * 1000;
        const op = rnd();
        if (op < 0.7) {
          const rec = recordTap(r, rid, id, at, DAY, 10, 800);
          if (rec) {
            undo[d]!.push(rec);
            expected += 1;
          }
        } else if (op < 0.85) {
          const rec = undo[d]!.pop();
          if (rec && revertTap(r, rid, rec, at)) expected -= 1;
        } else {
          const other = Math.floor(rnd() * devices.length);
          replicas[d] = mergeLedgers(r, replicas[other]!);
        }
      }
      const [a, b, c] = replicas as [Ledger, Ledger, Ledger];
      const ab = mergeLedgers(a, b);
      expect(ledgerEquals(ab, mergeLedgers(b, a))).toBe(true);
      const abc1 = mergeLedgers(ab, c);
      const abc2 = mergeLedgers(a, mergeLedgers(b, c));
      expect(ledgerEquals(abc1, abc2)).toBe(true);
      expect(ledgerEquals(mergeLedgers(abc1, abc1), abc1)).toBe(true);
      expect(totalOf(abc1, id)).toBe(expected);
      expect(ledgerCovers(abc1, a) && ledgerCovers(abc1, b) && ledgerCovers(abc1, c)).toBe(true);
    }
  });
});

describe('données venant de l’extérieur (fichier, synchronisation)', () => {
  it('relit à l’identique un registre valide passé en JSON', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 3);
    resetDhikr(l, 'iphone', id, T0 + 10, 'e2');
    setTotal(l, 'pc', id, 40, T0 + 20);
    const back = sanitizeLedger(JSON.parse(JSON.stringify(l)));
    expect(back).toEqual(l);
  });

  it('refuse ce qui n’est pas un registre', () => {
    expect(sanitizeLedger(null)).toBeNull();
    expect(sanitizeLedger('texte')).toBeNull();
    expect(sanitizeLedger({ v: 2, dhikrs: {}, replicas: {} })).toBeNull();
    expect(sanitizeLedger({ v: 1, dhikrs: [], replicas: {} })).toBeNull();
  });

  it('écarte les entrées invalides ou dangereuses et borne les nombres', () => {
    const raw = JSON.parse(
      JSON.stringify({
        v: 1,
        dhikrs: {
          ok: { ar: 'x', tr: 'y', fr: 'z', cycle: 5000, goal: -3, deadline: '2026-02-30', daily: 'abc', order: 1, epoch: 'e1', past: [{ epoch: 'BAD!' }], deleted: 'yes', ts: 5, by: 'pc' },
          'BAD ID': { epoch: 'e1', by: 'pc' },
        },
        replicas: {
          pc: {
            seq: 3,
            ts: 1,
            label: 'PC',
            hours: [1, -5, 'x'],
            counters: {
              'ok@e1': { adj: 2, days: { '2026-12-04': [3, 100, 1], 'pas-une-date': [1, 1, 1], '2026-12-05': [1] } },
              'mauvaise-clé': { adj: 1, days: {} },
            },
          },
          'Bad Replica': { seq: 1 },
        },
      }).replace('"BAD ID"', '"__proto__"'),
    );
    const l = sanitizeLedger(raw);
    expect(l).not.toBeNull();
    expect(Object.keys(l!.dhikrs)).toEqual(['ok']);
    const def = l!.dhikrs.ok!;
    expect(def).toMatchObject({ cycle: 1000, goal: 0, deadline: null, daily: 0, past: [], deleted: false });
    expect(Object.keys(l!.replicas)).toEqual(['pc']);
    const rep = l!.replicas.pc!;
    expect(rep.hours.slice(0, 3)).toEqual([1, 0, 0]);
    expect(Object.keys(rep.counters)).toEqual(['ok@e1']);
    expect(rep.counters['ok@e1']!.days).toEqual({ '2026-12-04': [3, 100, 1] });
    expect(totalOf(l!, 'ok')).toBe(5);
    // The "__proto__" entry is dropped and pollutes nothing; maps have no prototype at all.
    expect(Object.getPrototypeOf(l!.dhikrs)).toBeNull();
    expect(({} as Record<string, unknown>).epoch).toBeUndefined();
  });

  it('un identifiant « constructor » (code ou fichier fabriqué) est une clé comme une autre', () => {
    const { l, id } = base();
    taps(l, 'iphone', id, 2);
    const raw = JSON.parse(JSON.stringify(l)) as { dhikrs: Record<string, unknown>; replicas: Record<string, { counters: Record<string, unknown> }> };
    const name: string = 'constructor';
    raw.dhikrs[name] = { ...(raw.dhikrs[id] as object), id: name };
    raw.replicas[name] = { ...raw.replicas.iphone!, counters: { 'constructor@e1': { adj: 0, days: { [DAY]: [5, 0, 0] } } } };
    const crafted = sanitizeLedger(raw);
    expect(crafted).not.toBeNull();
    // Only one side has the key: the merge must not read the built-in Object.prototype.constructor.
    const merged = mergeLedgers(base().l, crafted!);
    expect(totalOf(merged, 'constructor')).toBe(5);
    expect(totalOf(merged, id)).toBe(2);
    expect(totalOf(mergeLedgers(crafted!, emptyLedger()), 'constructor')).toBe(5);
    expect(totalOf(emptyLedger(), 'constructor')).toBe(0);
  });
});
