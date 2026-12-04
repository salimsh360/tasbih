import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS, ensureDefaults } from '../src/core/defaults';
import { createDhikr, deleteDhikr, emptyLedger, liveDhikrs, mergeLedgers, recordTap, totalOf, updateDhikr } from '../src/core/ledger';

const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
const DAY = '2026-12-04';

function withMain() {
  const l = emptyLedger();
  createDhikr(l, 'iphone', { ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', cycle: 33, goal: 70_000 }, T0, 'main1', 'e1');
  return l;
}

describe('dhikr présents d’office : taḥmīd, takbīr, istighfār', () => {
  it('sont ajoutés après le dhikr principal, une seule fois', () => {
    const l = withMain();
    expect(ensureDefaults(l)).toEqual([...DEFAULT_KEYS]);
    expect(liveDhikrs(l).map((d) => d.tr)).toEqual(['Subḥāna-llāh', 'Al-ḥamdu li-llāh', 'Allāhu akbar', 'Astaghfiru-llāh']);
    expect(ensureDefaults(l)).toEqual([]);
  });

  it('ajoutés sur deux appareils : pas de doublon, et les tasbih s’additionnent', () => {
    const phone = withMain();
    const pc = withMain();
    ensureDefaults(phone);
    ensureDefaults(pc);
    for (let i = 0; i < 4; i++) recordTap(phone, 'iphone', 'istighfar', T0 + i, DAY, 9, null);
    for (let i = 0; i < 3; i++) recordTap(pc, 'pc', 'istighfar', T0 + i, DAY, 9, null);
    const merged = mergeLedgers(phone, pc);
    expect(liveDhikrs(merged)).toHaveLength(4);
    expect(totalOf(merged, 'istighfar')).toBe(7);
  });

  it('une vraie modification gagne toujours, et un dhikr supprimé ne revient pas', () => {
    const phone = withMain();
    ensureDefaults(phone);
    updateDhikr(phone, 'iphone', 'istighfar', { goal: 1000 }, T0 + 10);
    deleteDhikr(phone, 'iphone', 'allahuakbar', T0 + 20);
    // A new device adds the defaults before it has synced.
    const fresh = withMain();
    ensureDefaults(fresh);
    const merged = mergeLedgers(fresh, phone);
    expect(merged.dhikrs.istighfar!.goal).toBe(1000);
    expect(merged.dhikrs.allahuakbar!.deleted).toBe(true);
    expect(ensureDefaults(merged)).toEqual([]);
  });

  it('pas ajouté si tu as déjà ce dhikr sous un autre nom', () => {
    const l = withMain();
    createDhikr(l, 'iphone', { ar: 'أَسْتَغْفِرُ اللَّهَ', tr: 'Astaghfirullah' }, T0, 'perso1', 'e1');
    expect(ensureDefaults(l)).toEqual(['alhamdulillah', 'allahuakbar']);
  });
});
