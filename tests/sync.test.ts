import { describe, expect, it } from 'vitest';
import { createDhikr, emptyLedger, recordTap, totalOf, type Ledger } from '../src/core/ledger';
import { deviceFileName, GIST_DESCRIPTION, GIST_README, GistSync, type GistConfig, type SyncStatus } from '../src/platform/sync';
import { FakeGitHub } from './support/fake-github';

const TOKEN = 'ghp_' + 'A'.repeat(36);
const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
const DAY = '2026-12-04';

/** One device: its own ledger, its own sync engine, all talking to the same fake GitHub. */
class Device {
  ledger: Ledger = emptyLedger();
  clock = T0;
  statuses: SyncStatus[] = [];
  saved: GistConfig | null = null;
  readonly engine: GistSync;

  constructor(
    readonly id: string,
    gh: FakeGitHub,
    token = TOKEN,
  ) {
    this.engine = new GistSync({
      fetch: gh.fetch,
      replicaId: id,
      config: { token, gistId: null, login: null, lastSync: null },
      saveConfig: (c) => (this.saved = c ? { ...c } : null),
      host: {
        getLedger: () => this.ledger,
        setLedger: (l) => (this.ledger = l),
        onStatus: (s) => this.statuses.push(s),
        now: () => this.clock,
      },
    });
  }

  get phase(): string | undefined {
    return this.statuses.at(-1)?.phase;
  }

  tap(dhikrId: string, n: number): void {
    for (let i = 0; i < n; i++) {
      this.clock += 1_000;
      recordTap(this.ledger, this.id, dhikrId, this.clock, DAY, 9, 1_000);
    }
  }
}

function setup() {
  const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test');
  const iphone = new Device('iphone1', gh);
  const def = createDhikr(iphone.ledger, 'iphone1', { ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', cycle: 33, goal: 70_000 }, T0, 'subhanallah', 'ep1');
  return { gh, iphone, id: def.id };
}

const patches = (gh: FakeGitHub) => gh.calls.filter((c) => c.method === 'PATCH');

describe('Synchronisation par gist GitHub', () => {
  it('premier appareil : crée un gist secret avec le fichier lisez-moi et son propre fichier', async () => {
    const { gh, iphone, id } = setup();
    iphone.tap(id, 5);
    await iphone.engine.connect();

    const gists = gh.gistsOf('utilisateur-test');
    expect(gists).toHaveLength(1);
    const gist = gists[0]!;
    expect(gist.public).toBe(false);
    expect(gist.description).toBe(GIST_DESCRIPTION);
    expect(Object.keys(gist.files).sort()).toEqual([GIST_README, deviceFileName('iphone1')].sort());
    const file = gh.deviceFiles(gist.id)[deviceFileName('iphone1')] as { ledger: Ledger };
    expect(totalOf(file.ledger, id)).toBe(5);
    expect(iphone.phase).toBe('ok');
    expect(iphone.saved).toMatchObject({ gistId: gist.id, login: 'utilisateur-test', token: TOKEN });
  });

  it('deuxième appareil (même compte) : retrouve le même gist et récupère les compteurs', async () => {
    const { gh, iphone, id } = setup();
    iphone.tap(id, 7);
    await iphone.engine.connect();

    const pc = new Device('pc1', gh);
    await pc.engine.connect();
    expect(gh.gistsOf('utilisateur-test')).toHaveLength(1);
    expect(totalOf(pc.ledger, id)).toBe(7);
    expect(pc.ledger.dhikrs[id]?.tr).toBe('Subḥāna-llāh');
    expect(Object.keys(gh.gists.get(pc.saved!.gistId!)!.files)).toContain(deviceFileName('pc1'));
  });

  it('tasbih faits en même temps sur deux appareils, sur plusieurs jours : aucun perdu, aucun compté deux fois', async () => {
    const { gh, iphone, id } = setup();
    iphone.tap(id, 10);
    await iphone.engine.connect();
    const pc = new Device('pc1', gh);
    await pc.engine.connect();

    let expected = 10;
    const rounds: [number, number][] = [[120, 45], [0, 33], [99, 0], [7, 300], [1, 1]];
    for (const [i, [onPhone, onPc]] of rounds.entries()) {
      // Each device counts with an out-of-date view of the other one…
      iphone.tap(id, onPhone);
      pc.tap(id, onPc);
      expected += onPhone + onPc;
      // …and they synchronise in a different order each time.
      if (i % 2 === 0) {
        await iphone.engine.syncNow();
        await pc.engine.syncNow();
      } else {
        await pc.engine.syncNow();
        await iphone.engine.syncNow();
      }
    }
    await iphone.engine.syncNow();
    await pc.engine.syncNow();
    expect(totalOf(iphone.ledger, id)).toBe(expected);
    expect(totalOf(pc.ledger, id)).toBe(expected);

    // What is stored on GitHub gives the same total, read by a third device.
    const tablet = new Device('ipad1', gh);
    await tablet.engine.connect();
    expect(totalOf(tablet.ledger, id)).toBe(expected);
  });

  it('rien de nouveau : le fichier de l’appareil n’est pas réécrit', async () => {
    const { gh, iphone, id } = setup();
    iphone.tap(id, 3);
    await iphone.engine.connect();
    const before = patches(gh).length;
    await iphone.engine.syncNow();
    await iphone.engine.syncNow();
    expect(patches(gh).length).toBe(before);
    iphone.tap(id, 1);
    await iphone.engine.syncNow();
    expect(patches(gh).length).toBe(before + 1);
  });

  it('jeton refusé (401) : message clair, rien enregistré', async () => {
    const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test');
    const dev = new Device('iphone1', gh, 'ghp_' + 'B'.repeat(36));
    await expect(dev.engine.connect()).rejects.toThrow(/Jeton refusé/);
    expect(dev.phase).toBe('error');
    expect(dev.saved).toBeNull();
    expect(gh.gists.size).toBe(0);
  });

  it('jeton sans le droit « gist » : refusé avant toute écriture', async () => {
    const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test', 'repo, read:user');
    const dev = new Device('iphone1', gh);
    await expect(dev.engine.connect()).rejects.toThrow(/gist/);
    expect(gh.gists.size).toBe(0);
  });

  it('jeton « fine-grained » (sans en-tête de droits) : accepté', async () => {
    const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test', null);
    const dev = new Device('iphone1', gh);
    await dev.engine.connect();
    expect(dev.phase).toBe('ok');
  });

  it('gist supprimé sur GitHub : un nouveau est créé à la synchronisation suivante, sans perte', async () => {
    const { gh, iphone, id } = setup();
    iphone.tap(id, 10);
    await iphone.engine.connect();
    const first = iphone.saved!.gistId!;
    gh.gists.delete(first);

    await iphone.engine.syncNow();
    expect(iphone.phase).toBe('error');
    expect(iphone.saved!.gistId).toBeNull();

    await iphone.engine.syncNow();
    expect(iphone.phase).toBe('ok');
    const second = iphone.saved!.gistId!;
    expect(second).not.toBe(first);
    const file = gh.deviceFiles(second)[deviceFileName('iphone1')] as { ledger: Ledger };
    expect(totalOf(file.ledger, id)).toBe(10);
  });

  it('hors ligne : statut « hors ligne », les compteurs restent sur l’appareil', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    gh.offline = true;
    iphone.tap(id, 4);
    await iphone.engine.syncNow();
    expect(iphone.phase).toBe('offline');
    expect(totalOf(iphone.ledger, id)).toBe(4);

    gh.offline = false;
    await iphone.engine.syncNow();
    expect(iphone.phase).toBe('ok');
    const file = gh.deviceFiles(iphone.saved!.gistId!)[deviceFileName('iphone1')] as { ledger: Ledger };
    expect(totalOf(file.ledger, id)).toBe(4);
  });

  it('limite de GitHub (403) : message « attendre », pas de perte', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    iphone.tap(id, 2);
    gh.failWith = [429];
    await iphone.engine.syncNow();
    expect(iphone.statuses.at(-1)?.message).toMatch(/attendre/);
    await iphone.engine.syncNow();
    expect(iphone.phase).toBe('ok');
  });

  it('à la fermeture : envoie seulement le fichier de cet appareil, sans relire', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    iphone.tap(id, 6);
    iphone.engine.notifyChange();
    gh.calls.length = 0;
    iphone.engine.flush();
    await new Promise((r) => setTimeout(r, 0));
    iphone.engine.stop();
    expect(gh.calls.map((c) => c.method)).toEqual(['PATCH']);
    const body = JSON.parse(gh.calls[0]!.body!) as { files: Record<string, unknown> };
    expect(Object.keys(body.files)).toEqual([deviceFileName('iphone1')]);
  });

  it('fichier abîmé ou étranger dans le gist : ignoré', async () => {
    const { gh, iphone, id } = setup();
    iphone.tap(id, 3);
    await iphone.engine.connect();
    const gist = gh.gists.get(iphone.saved!.gistId!)!;
    gist.files['tasbih-abime.json'] = { filename: 'tasbih-abime.json', content: '{pas du json' };
    gist.files['notes.txt'] = { filename: 'notes.txt', content: 'bonjour' };
    gist.files['tasbih-vide.json'] = { filename: 'tasbih-vide.json', content: '{"app":"tasbih","ledger":{"v":1,"dhikrs":7}}' };
    await iphone.engine.syncNow();
    expect(iphone.phase).toBe('ok');
    expect(totalOf(iphone.ledger, id)).toBe(3);
  });

  it('contenu piégé (__proto__) : ignoré, aucun objet pollué', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    const gist = gh.gists.get(iphone.saved!.gistId!)!;
    const evil = `{"app":"tasbih","ledger":{"v":1,"dhikrs":{"__proto__":{"polluted":true}},"replicas":{"__proto__":{"seq":1}}}}`;
    gist.files['tasbih-piege.json'] = { filename: 'tasbih-piege.json', content: evil };
    await iphone.engine.syncNow();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(iphone.ledger.dhikrs)).toEqual([id]);
  });
});
