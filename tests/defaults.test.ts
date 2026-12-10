import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS, ensureDefaults, ensurePresetDhikr } from '../src/core/defaults';
import { PRESETS } from '../src/core/presets';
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

describe('dhikr ajoutés par une série', () => {
  const preset = (key: string) => PRESETS.find((p) => p.key === key)!;

  it('n’écrasent jamais le même dhikr défini sur un autre appareil (objectif gardé)', () => {
    const pc = emptyLedger();
    createDhikr(pc, 'pc', { ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', cycle: 33, goal: 70_000 }, T0, 'subhanallah', 'debut');
    const phone = emptyLedger();
    expect(ensurePresetDhikr(phone, preset('subhanallah'), 1100)).toBe('subhanallah');
    for (const merged of [mergeLedgers(phone, pc), mergeLedgers(pc, phone)]) {
      expect(merged.dhikrs.subhanallah!.goal).toBe(70_000);
    }
  });

  it('reprennent le dhikr déjà là, même sous un autre identifiant', () => {
    const l = withMain();
    expect(ensurePresetDhikr(l, preset('subhanallah'), 1100)).toBe('main1');
    expect(liveDhikrs(l)).toHaveLength(1);
  });

  it('un modèle supprimé revient sous un identifiant prévisible : le même sur deux appareils, donc sans doublon', () => {
    const phone = withMain();
    ensureDefaults(phone);
    deleteDhikr(phone, 'iphone', 'allahuakbar', T0 + 1000);
    const pc = mergeLedgers(emptyLedger(), phone);
    expect(ensurePresetDhikr(phone, preset('allahuakbar'), 1100)).toBe('allahuakbar-2');
    expect(ensurePresetDhikr(pc, preset('allahuakbar'), 1100)).toBe('allahuakbar-2');
    const merged = mergeLedgers(phone, pc);
    expect(liveDhikrs(merged).filter((d) => d.tr === 'Allāhu akbar')).toHaveLength(1);
    expect(merged.dhikrs.allahuakbar!.deleted).toBe(true);
  });
});
