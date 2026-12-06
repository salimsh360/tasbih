import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDhikr, emptyLedger, recordTap, totalOf, type Ledger } from '../src/core/ledger';
import { ClaudeDbSync } from '../src/platform/claude-db';
import type { SyncStatus } from '../src/platform/sync';
import { FakeClaudeDb } from './support/fake-claude-db';

const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
const DAY = '2026-12-04';
const DOC = (device: string) => `data/users/u1/device-${device}`;

/** One device of the same Claude account: its own ledger and engine, one shared store. */
class Device {
  ledger: Ledger = emptyLedger();
  clock = T0;
  statuses: SyncStatus[] = [];
  loaded = 0;
  readonly engine: ClaudeDbSync;

  constructor(
    readonly id: string,
    db: FakeClaudeDb,
  ) {
    this.engine = new ClaudeDbSync(
      db.view(),
      'u1',
      id,
      `Appareil ${id}`,
      {
        getLedger: () => this.ledger,
        setLedger: (l) => (this.ledger = l),
        onStatus: (s) => this.statuses.push(s),
        onLoaded: () => (this.loaded += 1),
        now: () => this.clock,
      },
      5_000,
    );
  }

  get phase(): string | undefined {
    return this.statuses.at(-1)?.phase;
  }

  get message(): string {
    return this.statuses.at(-1)?.message ?? '';
  }

  /** n tasbih, then the app tells the engine (as the app does after each change). */
  tap(dhikrId: string, n: number): void {
    for (let i = 0; i < n; i++) {
      this.clock += 1_000;
      recordTap(this.ledger, this.id, dhikrId, this.clock, DAY, 9, 1_000);
    }
    this.engine.notifyChange();
  }
}

/** Lets `ms` of fake time pass, with every promise in between. */
async function wait(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
}

function setup() {
  const db = new FakeClaudeDb();
  const iphone = new Device('iphone1', db);
  const def = createDhikr(iphone.ledger, 'iphone1', { ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', cycle: 33, goal: 70_000 }, T0, 'subhanallah', 'ep1');
  return { db, iphone, id: def.id };
}

const totalIn = (db: FakeClaudeDb, path: string, id: string) => totalOf(db.ledgerOf(path) as Ledger, id);

/** The ledger another device would have stored: the same dhikr, n tasbih of its own. */
function otherDevice(replica: string, n: number): Ledger {
  const ledger = emptyLedger();
  createDhikr(ledger, replica, { tr: 'Subḥāna-llāh' }, T0, 'subhanallah', 'ep1');
  for (let i = 0; i < n; i++) recordTap(ledger, replica, 'subhanallah', T0 + i * 1_000, DAY, 9, 1_000);
  return ledger;
}

describe('Synchronisation par claude.ai (version artefact)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('premier lancement : écrit son propre document dès la réponse du serveur', async () => {
    const { db, iphone, id } = setup();
    iphone.tap(id, 4);
    iphone.engine.start();
    await wait();
    expect(db.writes).toEqual([DOC('iphone1')]);
    expect(totalIn(db, DOC('iphone1'), id)).toBe(4);
    expect(iphone.phase).toBe('ok');
  });

  it('deux appareils du même compte : un seul total, chacun n’écrit que son propre document', async () => {
    const { db, iphone, id } = setup();
    iphone.engine.start();
    iphone.tap(id, 5);
    await wait(6_000);

    const pc = new Device('pc1', db);
    pc.engine.start();
    await wait();
    expect(totalOf(pc.ledger, id)).toBe(5);

    iphone.tap(id, 3);
    pc.tap(id, 2);
    await wait(6_000);
    expect(totalOf(iphone.ledger, id)).toBe(10);
    expect(totalOf(pc.ledger, id)).toBe(10);
    expect(new Set(db.writes)).toEqual(new Set([DOC('iphone1'), DOC('pc1')]));
  });

  it('un appareil compte, l’autre est juste ouvert : il lit sans réécrire (pas d’échange d’écritures sans fin)', async () => {
    const { db, iphone, id } = setup();
    iphone.engine.start();
    await wait();
    const pc = new Device('pc1', db);
    pc.engine.start();
    await wait();
    const before = db.writes.length;

    // 30 s of dhikr on the iPhone, one tasbih per second.
    for (let i = 0; i < 30; i++) {
      iphone.tap(id, 1);
      await wait(1_000);
    }
    await wait(6_000);

    const after = db.writes.slice(before);
    expect(after.filter((p) => p === DOC('pc1'))).toHaveLength(0);
    // At most one write per 5 s from the counting device.
    expect(after.length).toBeGreaterThan(0);
    expect(after.length).toBeLessThanOrEqual(8);
    expect(totalOf(pc.ledger, id)).toBe(30);
    expect(totalIn(db, DOC('iphone1'), id)).toBe(30);
  });

  it('copie en cache : affichée tout de suite, mais rien n’est écrit avant la réponse confirmée', async () => {
    const { db, iphone, id } = setup();
    db.cachedCopy = new Map([[DOC('pc1'), { ledger: JSON.stringify(otherDevice('pc1', 9)) }]]);
    db.silent = true;

    iphone.engine.start();
    await wait();
    expect(totalOf(iphone.ledger, id)).toBe(9);
    expect(db.writes).toEqual([]);
    await wait(10_000);
    expect(iphone.phase).toBe('offline');

    db.wake();
    await wait();
    expect(iphone.phase).toBe('ok');
    expect(db.writes).toEqual([DOC('iphone1')]);
  });

  it('claude.ai cesse de répondre : nouvel abonnement automatique, puis rattrapage', async () => {
    const { db, iphone, id } = setup();
    iphone.engine.start();
    await wait();
    expect(db.subscriptions).toBe(1);

    db.kill('unavailable');
    expect(iphone.phase).toBe('offline');
    // Meanwhile another device wrote.
    db.docs.set(DOC('pc1'), { ledger: JSON.stringify(otherDevice('pc1', 6)) });

    await wait(15_000);
    expect(db.subscriptions).toBe(2);
    expect(iphone.phase).toBe('ok');
    expect(totalOf(iphone.ledger, id)).toBe(6);
  });

  it('accès retiré : message, et plus aucune tentative pendant la visite', async () => {
    const { db, iphone, id } = setup();
    iphone.engine.start();
    await wait();
    const writes = db.writes.length;

    db.kill('revoked');
    expect(iphone.phase).toBe('error');
    iphone.tap(id, 3);
    await wait(120_000);
    expect(db.writes.length).toBe(writes);
    expect(db.subscriptions).toBe(1);
  });

  it('envoi refusé un moment : nouvel essai automatique, sans rien perdre', async () => {
    const { db, iphone, id } = setup();
    iphone.engine.start();
    await wait();
    db.failWrites = ['unavailable'];
    iphone.tap(id, 2);
    await wait(5_000);
    expect(iphone.phase).toBe('offline');
    await wait(10_000);
    expect(iphone.phase).toBe('ok');
    expect(totalIn(db, DOC('iphone1'), id)).toBe(2);
  });

  it('espace plein : message clair, puis nouvel essai au prochain tasbih seulement', async () => {
    const { db, iphone, id } = setup();
    iphone.engine.start();
    await wait();
    db.failWrites = ['quota_exceeded'];
    iphone.tap(id, 1);
    await wait(5_000);
    expect(iphone.phase).toBe('error');
    expect(iphone.message).toContain('plein');
    const writes = db.writes.length;
    await wait(120_000);
    expect(db.writes.length).toBe(writes);

    iphone.tap(id, 1);
    await wait(5_000);
    expect(iphone.phase).toBe('ok');
    expect(totalIn(db, DOC('iphone1'), id)).toBe(2);
  });

  it('historique trop gros pour un document claude.ai : erreur claire, rien n’est envoyé', async () => {
    const { db, iphone, id } = setup();
    // ≈ 33 years of daily dhikr on one device: over 256 KiB once stored.
    for (let d = 0; d < 12_000; d++) {
      const day = new Date(Date.UTC(1990, 0, 1) + d * 86_400_000).toISOString().slice(0, 10);
      recordTap(iphone.ledger, 'iphone1', id, T0, day, 9, null);
    }
    iphone.engine.start();
    await wait();
    expect(iphone.phase).toBe('error');
    expect(iphone.message).toContain('trop volumineux');
    expect(db.writes).toEqual([]);
  });

  it('une visite sans tasbih n’écrit rien ; le premier tasbih crée son document', async () => {
    const db = new FakeClaudeDb();
    db.docs.set(DOC('pc1'), { ledger: JSON.stringify(otherDevice('pc1', 5)), updatedAt: new Date(T0).toISOString() });
    // claude.ai keeps nothing on the device: each visit starts empty, with a new id.
    const visit = new Device('visite2', db);
    visit.engine.start();
    await wait(60_000);
    expect(totalOf(visit.ledger, 'subhanallah')).toBe(5);
    expect(db.writes).toEqual([]);
    expect(visit.loaded).toBe(1);
    visit.tap('subhanallah', 1);
    await wait(6_000);
    expect(db.writes).toEqual([DOC('visite2')]);
    expect(totalIn(db, DOC('visite2'), 'subhanallah')).toBe(6);
  });

  it('données prêtes seulement à la réponse confirmée, ou après un refus définitif', async () => {
    const { db, iphone } = setup();
    db.cachedCopy = new Map([[DOC('pc1'), { ledger: JSON.stringify(otherDevice('pc1', 2)) }]]);
    db.silent = true;
    iphone.engine.start();
    await wait();
    expect(iphone.loaded).toBe(0);
    db.wake();
    await wait();
    expect(iphone.loaded).toBe(1);

    const other = new Device('pc2', new FakeClaudeDb());
    other.engine.start();
    await wait();
    const refused = new Device('pc3', db);
    refused.engine.start();
    db.kill('not_granted');
    await wait();
    expect(refused.loaded).toBe(1);
    expect(other.loaded).toBe(1);
  });

  it('range les documents des vieilles visites que son document contient déjà, et seulement ceux-là', async () => {
    const db = new FakeClaudeDb();
    const old = (rid: string, n: number, ageH: number) => ({ ledger: JSON.stringify(otherDevice(rid, n)), updatedAt: new Date(T0 - ageH * 3_600_000).toISOString() });
    db.docs.set(DOC('ancienne1'), old('ancienne1', 3, 48));
    db.docs.set(DOC('ancienne2'), old('ancienne2', 4, 30));
    db.docs.set(DOC('recente'), old('recente', 2, 2));
    const visit = new Device('visite9', db);
    visit.engine.start();
    await wait();
    expect(db.docs.size).toBe(3);
    visit.tap('subhanallah', 1);
    await wait(6_000);
    // Old visits' documents are gone, their tasbih are in ours; the recent one stays.
    expect([...db.docs.keys()].sort()).toEqual([DOC('recente'), DOC('visite9')]);
    expect(totalIn(db, DOC('visite9'), 'subhanallah')).toBe(10);
    expect(totalOf(visit.ledger, 'subhanallah')).toBe(10);
  });

  it('un document qu’une autre visite a rangé est réécrit par sa visite encore ouverte', async () => {
    const db = new FakeClaudeDb();
    const pc = new Device('pc1', db);
    createDhikr(pc.ledger, 'pc1', { tr: 'Subḥāna-llāh' }, T0, 'subhanallah', 'ep1');
    pc.engine.start();
    pc.tap('subhanallah', 3);
    await wait(6_000);
    expect(db.docs.has(DOC('pc1'))).toBe(true);
    // Another visit deletes it (the PC tab stayed idle a long time).
    await db.view().collection('data/users/u1').doc('device-pc1').delete();
    await wait();
    await wait(6_000);
    expect(totalIn(db, DOC('pc1'), 'subhanallah')).toBe(3);
  });

  it('documents illisibles ou étrangers : ignorés sans rien casser', async () => {
    const { db, iphone, id } = setup();
    iphone.tap(id, 1);
    db.docs.set(DOC('cassé'), { ledger: '{pas du json' });
    db.docs.set(DOC('vide'), { autre: 1 });
    db.docs.set('data/users/u1/notes', { ledger: JSON.stringify({ v: 1, dhikrs: {}, replicas: {} }) });
    iphone.engine.start();
    await wait();
    expect(iphone.phase).toBe('ok');
    expect(totalOf(iphone.ledger, id)).toBe(1);
  });
});
