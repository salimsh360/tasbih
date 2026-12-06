import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    gistId: string | null = null,
  ) {
    this.engine = new GistSync({
      fetch: gh.fetch,
      replicaId: id,
      config: { token, gistId, login: null, lastSync: null },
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

describe('Synchronisation par gist : déconnexion, erreurs de GitHub, gists en double', () => {
  beforeEach(() => {
    // Only the engine's own timers are simulated (planned retries); the fake GitHub answers at once.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const fileTotal = (gh: FakeGitHub, gistId: string, device: string, dhikrId: string) =>
    totalOf((gh.deviceFiles(gistId)[deviceFileName(device)] as { ledger: Ledger }).ledger, dhikrId);

  it('« Déconnecter » pendant une synchronisation : rien n’est réenregistré ni envoyé ensuite', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    iphone.tap(id, 3);
    const before = patches(gh).length;
    const running = iphone.engine.syncNow();
    // What the app does on « Déconnecter cet appareil »: stop the engine, then forget the settings.
    iphone.engine.stop();
    iphone.saved = null;
    const statuses = iphone.statuses.length;
    await running;
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(iphone.saved).toBeNull();
    expect(patches(gh).length).toBe(before);
    expect(iphone.statuses.length).toBe(statuses);
  });

  it('« Déconnecter » pendant la connexion : le jeton n’est pas enregistré, aucun gist créé', async () => {
    const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test');
    const dev = new Device('iphone1', gh);
    const connecting = dev.engine.connect();
    dev.engine.stop();
    await connecting;
    expect(dev.saved).toBeNull();
    expect(gh.gists.size).toBe(0);
  });

  it('jeton révoqué pendant l’usage (401) : plus aucun essai automatique, le bouton réessaie', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    iphone.tap(id, 2);
    gh.failWith = [401];
    await iphone.engine.syncNow();
    expect(iphone.phase).toBe('error');
    expect(iphone.statuses.at(-1)?.message).toMatch(/Jeton refusé/);

    const calls = gh.calls.length;
    iphone.clock += 3_600_000;
    await iphone.engine.wake(); // app shown again, network back…
    iphone.tap(id, 1);
    iphone.engine.notifyChange(); // …more tasbih…
    await vi.advanceTimersByTimeAsync(3_600_000);
    iphone.engine.flush(); // …app hidden
    expect(gh.calls.length).toBe(calls);

    // « Synchroniser maintenant » (or a new key): everything leaves, nothing lost.
    await iphone.engine.syncNow();
    expect(iphone.phase).toBe('ok');
    expect(fileTotal(gh, iphone.saved!.gistId!, 'iphone1', id)).toBe(3);
  });

  it('limite de GitHub avec « Retry-After » : aucun essai avant l’heure indiquée, puis tout part seul', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    iphone.tap(id, 2);
    gh.failWith = [{ status: 429, headers: { 'retry-after': '300' } }];
    await iphone.engine.syncNow();
    expect(iphone.statuses.at(-1)?.message).toMatch(/attendre \(environ 5 min\)/);

    const calls = gh.calls.length;
    iphone.clock += 120_000;
    await iphone.engine.wake(); // app shown again: too early
    iphone.engine.flush(); // app hidden: too early as well
    expect(gh.calls.length).toBe(calls);

    // Nobody touches the app: the planned retry sends the tasbih once the wait is over.
    iphone.clock += 181_000;
    await vi.advanceTimersByTimeAsync(301_000);
    expect(iphone.phase).toBe('ok');
    expect(fileTotal(gh, iphone.saved!.gistId!, 'iphone1', id)).toBe(2);
  });

  it('quota de GitHub épuisé (x-ratelimit-reset) : on attend la remise à zéro du quota', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    iphone.tap(id, 1);
    const reset = Math.floor(iphone.clock / 1000) + 600;
    gh.failWith = [{ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } }];
    await iphone.engine.syncNow();
    expect(iphone.statuses.at(-1)?.message).toMatch(/attendre \(environ 10 min\)/);

    const calls = gh.calls.length;
    iphone.clock += 590_000;
    await iphone.engine.wake();
    expect(gh.calls.length).toBe(calls);
    iphone.clock += 11_000;
    await iphone.engine.wake();
    expect(iphone.phase).toBe('ok');
  });

  it('erreurs de GitHub répétées (500) : l’attente double à chaque échec, puis tout repart', async () => {
    const { gh, iphone, id } = setup();
    await iphone.engine.connect();
    iphone.tap(id, 1);
    gh.failWith = [500, 500];
    await iphone.engine.syncNow(); // 1st failure: 30 s
    expect(iphone.statuses.at(-1)?.message).toMatch(/Erreur GitHub 500/);

    let calls = gh.calls.length;
    iphone.clock += 20_000;
    await iphone.engine.wake();
    expect(gh.calls.length).toBe(calls);
    iphone.clock += 11_000;
    await iphone.engine.wake(); // 2nd failure: 60 s
    expect(gh.calls.length).toBe(calls + 1);
    expect(iphone.phase).toBe('error');

    calls = gh.calls.length;
    iphone.clock += 45_000;
    await iphone.engine.wake();
    expect(gh.calls.length).toBe(calls);
    iphone.clock += 16_000;
    await iphone.engine.wake();
    expect(iphone.phase).toBe('ok');
    expect(fileTotal(gh, iphone.saved!.gistId!, 'iphone1', id)).toBe(1);
  });

  it('deux gists de synchronisation (créés au même moment) : tout le monde rejoint le plus ancien, sans perte', async () => {
    const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test');
    const older = gh.createGist('utilisateur-test', GIST_DESCRIPTION, { [GIST_README]: '# Tasbih' });
    const newer = gh.createGist('utilisateur-test', GIST_DESCRIPTION, { [GIST_README]: '# Tasbih' });
    const iphone = new Device('iphone1', gh, TOKEN, older.id);
    const pc = new Device('pc1', gh, TOKEN, newer.id);
    // A third device, not reopened since, whose file only exists in the newer gist.
    const ipad = new Device('ipad1', gh, TOKEN, newer.id);

    const a = createDhikr(iphone.ledger, 'iphone1', { ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', cycle: 33, goal: 70_000 }, T0, 'subhanallah', 'ep1');
    const b = createDhikr(pc.ledger, 'pc1', { ar: 'الْحَمْدُ لِلَّهِ', tr: 'Al-ḥamdu li-llāh', cycle: 33, goal: 0 }, T0, 'hamd-pc', 'ep2');
    const c = createDhikr(ipad.ledger, 'ipad1', { ar: 'أَسْتَغْفِرُ اللَّهَ', tr: 'Astaghfiru-llāh', cycle: 100, goal: 0 }, T0, 'istighfar-ipad', 'ep3');
    iphone.tap(a.id, 10);
    pc.tap(b.id, 5);
    ipad.tap(c.id, 7);
    newer.files[deviceFileName('ipad1')] = {
      filename: deviceFileName('ipad1'),
      content: JSON.stringify({ app: 'tasbih', format: 1, device: 'ipad1', ledger: ipad.ledger }),
    };

    await iphone.engine.syncNow();
    await pc.engine.syncNow(); // moves to the older gist and brings what was only in the newer one
    await iphone.engine.syncNow();

    expect(iphone.saved!.gistId).toBe(older.id);
    expect(pc.saved!.gistId).toBe(older.id);
    for (const dev of [iphone, pc]) {
      expect(totalOf(dev.ledger, a.id)).toBe(10);
      expect(totalOf(dev.ledger, b.id)).toBe(5);
      expect(totalOf(dev.ledger, c.id)).toBe(7);
    }
    // Nothing is deleted: the newer gist stays as it was (a device not reopened yet may still write there).
    expect(gh.gists.has(newer.id)).toBe(true);
  });

  it('deux appareils connectés au même instant : un seul gist au final pour les deux', async () => {
    const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test');
    const iphone = new Device('iphone1', gh);
    const pc = new Device('pc1', gh);
    const a = createDhikr(iphone.ledger, 'iphone1', { ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', cycle: 33, goal: 70_000 }, T0, 'subhanallah', 'ep1');
    iphone.tap(a.id, 4);

    await Promise.all([iphone.engine.connect(), pc.engine.connect()]);
    // Both saw no gist and made one each…
    expect(gh.gistsOf('utilisateur-test')).toHaveLength(2);
    // …but they kept the same one.
    expect(pc.saved!.gistId).toBe(iphone.saved!.gistId);
    await pc.engine.syncNow();
    expect(totalOf(pc.ledger, a.id)).toBe(4);
  });
});
