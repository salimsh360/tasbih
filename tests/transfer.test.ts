import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDhikr, emptyLedger, recordTap, totalOf, type Ledger } from '../src/core/ledger';
import { browserKV, KEYS, LocalStore, memoryKV, type KV } from '../src/platform/storage';
import { decodeAny, encodeCode, toExportFile } from '../src/platform/transfer';

const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);

function sample(n = 250): { l: Ledger; id: string } {
  const l = emptyLedger();
  const def = createDhikr(l, 'iphone1', { ar: 'الْحَمْدُ لِلَّهِ', tr: 'Al-ḥamdu li-llāh', cycle: 33, goal: 70_000 }, T0, 'hamd', 'ep1');
  for (let i = 0; i < n; i++) recordTap(l, 'iphone1', def.id, T0 + i * 1_000, '2026-12-04', 9, 1_000);
  return { l, id: def.id };
}

describe('Code de transfert et fichier de sauvegarde', () => {
  it('code compressé (TASBIH1) : aller-retour exact', async () => {
    const { l, id } = sample();
    const code = await encodeCode(l);
    expect(code.startsWith('TASBIH1.')).toBe(true);
    expect(code).toMatch(/^TASBIH1\.[A-Za-z0-9_-]+$/);
    const back = await decodeAny(code);
    expect(back).not.toBeNull();
    expect(totalOf(back!, id)).toBe(250);
    expect(back!.dhikrs[id]?.ar).toBe('الْحَمْدُ لِلَّهِ');
  });

  it('code collé avec des espaces et retours à la ligne (Notes, mail) : accepté', async () => {
    const { l, id } = sample(40);
    const code = await encodeCode(l);
    const messy = `  ${code.slice(0, 30)}\n${code.slice(30, 61)} \n ${code.slice(61)}\n`;
    expect(totalOf((await decodeAny(messy))!, id)).toBe(40);
  });

  it('fichier de sauvegarde et grand livre brut : acceptés', async () => {
    const { l, id } = sample(12);
    expect(totalOf((await decodeAny(toExportFile(l, T0)))!, id)).toBe(12);
    expect(totalOf((await decodeAny(JSON.stringify(l)))!, id)).toBe(12);
  });

  it('texte quelconque, code tronqué ou JSON étranger : refusés sans erreur', async () => {
    const { l } = sample(5);
    const code = await encodeCode(l);
    for (const bad of ['', 'bonjour', '{"a":1}', '[]', 'TASBIH1.', code.slice(0, code.length - 12), 'TASBIH1.!!!!']) {
      expect(await decodeAny(bad)).toBeNull();
    }
  });
});

/** A storage over a map the test can inspect. */
function mapKV(): KV & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { persistent: true, map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
}

/** A storage whose writes fail (full, or refused by the browser). */
function failingKV(): KV {
  const inner = memoryKV();
  return {
    persistent: true,
    get: (k) => inner.get(k),
    set: () => {
      throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
    },
    remove: (k) => inner.remove(k),
  };
}

describe('Stockage local', () => {
  it('copie principale abîmée : reprise sur la copie de secours, la copie abîmée est mise de côté', () => {
    const kv = mapKV();
    const store = new LocalStore(kv);
    const { l, id } = sample(30);
    store.saveBackup(l, T0);
    kv.set(KEYS.ledger, '{"v":1,"dhikrs":{'); // interrupted write
    const loaded = store.loadLedger();
    expect(loaded.source).toBe('backup');
    expect(totalOf(loaded.ledger, id)).toBe(30);
    const kept = [...kv.map.entries()].filter(([k]) => k.startsWith(`${KEYS.ledger}.unreadable.`));
    expect(kept.map(([, v]) => v)).toEqual(['{"v":1,"dhikrs":{']);
  });

  it('aucune donnée lisible : nouveau départ vide (jamais d’erreur)', () => {
    const kv = memoryKV();
    kv.set(KEYS.ledger, 'n’importe quoi');
    kv.set(KEYS.backup, '42');
    const loaded = new LocalStore(kv).loadLedger();
    expect(loaded.source).toBe('new');
    expect(Object.keys(loaded.ledger.dhikrs)).toHaveLength(0);
  });

  it('identifiant d’appareil stable', () => {
    const kv = memoryKV();
    const a = new LocalStore(kv).replicaId();
    const b = new LocalStore(kv).replicaId();
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-z]{10}$/);
  });

  it('stockage plein : l’app continue, l’erreur est signalée', () => {
    const store = new LocalStore(failingKV());
    const { l } = sample(3);
    expect(store.saveLedger(l)).toBe(false);
    expect(store.lastWriteError).toBe('QuotaExceededError');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('sans localStorage (bac à sable) : stockage en mémoire, non persistant', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(browserKV().persistent).toBe(false);
  });

  it('localStorage qui refuse l’écriture (navigation privée) : stockage en mémoire', () => {
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('SecurityError'); }, getItem: () => null, removeItem: () => undefined });
    expect(browserKV().persistent).toBe(false);
  });
});
