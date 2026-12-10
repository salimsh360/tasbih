/**
 * Local persistence. The ledger is written after every change (throttled) and a
 * second copy is kept as a backup: a write interrupted by the system can never
 * leave the app without its count.
 */
import { dict, emptyLedger, sanitizeLedger, type Ledger } from '../core/ledger';
import { randomId, isSafeId } from '../core/ids';
import { parseRun, type SeriesRun } from '../core/series';
import { sanitizeSettings, type Settings } from '../core/settings';

export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  /** False when the browser refuses storage (private mode, sandbox…): data then lives in memory only. */
  readonly persistent: boolean;
}

class MemoryKV implements KV {
  readonly persistent = false;
  private readonly map = new Map<string, string>();
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.map.set(key, value);
  }
  remove(key: string): void {
    this.map.delete(key);
  }
}

class LocalStorageKV implements KV {
  readonly persistent = true;
  constructor(private readonly ls: Storage) {}
  get(key: string): string | null {
    return this.ls.getItem(key);
  }
  set(key: string, value: string): void {
    this.ls.setItem(key, value);
  }
  remove(key: string): void {
    this.ls.removeItem(key);
  }
}

export function browserKV(): KV {
  try {
    const ls = globalThis.localStorage;
    const probe = '__tasbih_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return new LocalStorageKV(ls);
  } catch {
    return new MemoryKV();
  }
}

export function memoryKV(): KV {
  return new MemoryKV();
}

export const KEYS = {
  ledger: 'tasbih.v1.ledger',
  backup: 'tasbih.v1.ledger.backup',
  settings: 'tasbih.v1.settings',
  replica: 'tasbih.v1.replica',
  /** Device ids of the app's other windows open at the same time (see claimReplica). */
  replicaExtra: 'tasbih.v1.replica.extra',
  sync: 'tasbih.v1.sync.gist',
  meta: 'tasbih.v1.meta',
  /** Session counters of this device (never synchronised). */
  seance: 'tasbih.v1.seance',
  /** The series in progress on this device (never synchronised). */
  series: 'tasbih.v1.series',
  /** The « Son des perles » advice was given at the start of a series (once per device). */
  seriesHint: 'tasbih.v1.series.hint',
  /** The last version of the app opened on this device (to say « Tasbih est à jour »). */
  version: 'tasbih.v1.version',
  /** When « Plus tard » was chosen on the install card (it then waits a week). */
  installLater: 'tasbih.v1.install.later',
} as const;

/** The part of the Web Locks API used here. */
export interface LockManagerLike {
  request(name: string, options: { ifAvailable: boolean }, callback: (lock: unknown) => Promise<void> | void): Promise<unknown>;
}

const MAX_EXTRA_REPLICAS = 8;

/** Holds the lock for the life of the page when nobody holds it. */
function tryHold(locks: LockManagerLike, name: string): Promise<'held' | 'busy' | 'unusable'> {
  return new Promise((resolve) => {
    try {
      locks
        .request(name, { ifAvailable: true }, (lock) => {
          if (!lock) {
            resolve('busy');
            return;
          }
          resolve('held');
          return new Promise<void>(() => undefined);
        })
        .catch(() => resolve('unusable'));
    } catch {
      resolve('unusable');
    }
  });
}

export type LoadSource = 'main' | 'backup' | 'new';

export interface Meta {
  backupAt: number;
  exportAt: number;
}

export class LocalStore {
  /** Last error while writing (quota exceeded…), shown in the settings. */
  lastWriteError: string | null = null;
  private claimed: string | null = null;

  constructor(private readonly kv: KV) {}

  get persistent(): boolean {
    return this.kv.persistent;
  }

  /** This window's device id (see claimReplica). */
  replicaId(): string {
    return this.claimed ?? this.mainReplicaId();
  }

  /** True when this window counts under an id of its own because another window of the app is open. */
  get isExtraWindow(): boolean {
    return this.claimed !== null && this.claimed !== this.read(KEYS.replica);
  }

  private mainReplicaId(): string {
    const existing = this.read(KEYS.replica);
    if (isSafeId(existing)) return existing;
    const id = randomId(10);
    this.write(KEYS.replica, id);
    return id;
  }

  /**
   * Two windows writing under the same device id would lose each other's tasbih (the merge
   * keeps the most advanced copy of each device). With Web Locks, only one window holds the
   * device id; another window open at the same time counts under an id of its own (kept and
   * reused for the next time two windows are open).
   */
  async claimReplica(locks: LockManagerLike | undefined): Promise<string> {
    const main = this.mainReplicaId();
    if (!locks || typeof locks.request !== 'function') return (this.claimed = main);
    if ((await tryHold(locks, `tasbih-appareil-${main}`)) !== 'busy') return (this.claimed = main);
    const extras = this.extraReplicaIds();
    for (const id of extras) {
      if ((await tryHold(locks, `tasbih-appareil-${id}`)) === 'held') return (this.claimed = id);
    }
    const id = randomId(10);
    if (extras.length < MAX_EXTRA_REPLICAS) this.write(KEYS.replicaExtra, JSON.stringify([...extras, id]));
    await tryHold(locks, `tasbih-appareil-${id}`);
    return (this.claimed = id);
  }

  /**
   * Restoring the backup copy brings back an older state of this device, maybe older than
   * what it already sent to another device: counting on under the same id would then be
   * hidden by that newer copy. A new id avoids it (the old one keeps its tasbih).
   */
  renewIfRestoring(): boolean {
    const main = this.read(KEYS.ledger);
    if (main && this.parseLedger(main)) return false;
    if (!this.parseLedger(this.read(KEYS.backup))) return false;
    this.write(KEYS.replica, randomId(10));
    return true;
  }

  private extraReplicaIds(): string[] {
    const raw = this.parse(this.read(KEYS.replicaExtra));
    return Array.isArray(raw) ? raw.filter(isSafeId).slice(0, MAX_EXTRA_REPLICAS) : [];
  }

  /** The ledger last saved by any window, without side effects (null if missing or unreadable). */
  peekLedger(): Ledger | null {
    return this.parseLedger(this.read(KEYS.ledger));
  }

  loadSeance(): Record<string, number> {
    const raw = this.parse(this.read(KEYS.seance));
    const out = dict<number>();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [id, n] of Object.entries(raw as Record<string, unknown>)) {
        if (isSafeId(id) && typeof n === 'number' && Number.isFinite(n) && n > 0) out[id] = Math.min(1e9, Math.floor(n));
      }
    }
    return out;
  }

  saveSeance(seance: Record<string, number>): void {
    this.write(KEYS.seance, JSON.stringify(seance));
  }

  loadSeries(): SeriesRun | null {
    return parseRun(this.parse(this.read(KEYS.series)));
  }

  saveSeries(run: SeriesRun | null): void {
    if (run) this.write(KEYS.series, JSON.stringify(run));
    else this.remove(KEYS.series);
  }

  loadLedger(): { ledger: Ledger; source: LoadSource } {
    const main = this.parseLedger(this.read(KEYS.ledger));
    if (main) return { ledger: main, source: 'main' };
    const raw = this.read(KEYS.ledger);
    if (raw) {
      // Keep the unreadable copy aside instead of overwriting it.
      this.write(`${KEYS.ledger}.unreadable.${Date.now()}`, raw);
    }
    const backup = this.parseLedger(this.read(KEYS.backup));
    if (backup) return { ledger: backup, source: 'backup' };
    return { ledger: emptyLedger(), source: 'new' };
  }

  saveLedger(ledger: Ledger): boolean {
    return this.write(KEYS.ledger, JSON.stringify(ledger));
  }

  saveBackup(ledger: Ledger, at: number): boolean {
    const ok = this.write(KEYS.backup, JSON.stringify(ledger));
    if (ok) this.saveMeta({ ...this.loadMeta(), backupAt: at });
    return ok;
  }

  loadSettings(): Settings {
    return sanitizeSettings(this.parse(this.read(KEYS.settings)));
  }

  saveSettings(settings: Settings): boolean {
    return this.write(KEYS.settings, JSON.stringify(settings));
  }

  loadMeta(): Meta {
    const raw = this.parse(this.read(KEYS.meta)) as Partial<Meta> | null;
    return {
      backupAt: typeof raw?.backupAt === 'number' ? raw.backupAt : 0,
      exportAt: typeof raw?.exportAt === 'number' ? raw.exportAt : 0,
    };
  }

  saveMeta(meta: Meta): void {
    this.write(KEYS.meta, JSON.stringify(meta));
  }

  readJSON(key: string): unknown {
    return this.parse(this.read(key));
  }

  writeJSON(key: string, value: unknown): boolean {
    return this.write(key, JSON.stringify(value));
  }

  remove(key: string): void {
    try {
      this.kv.remove(key);
    } catch {
      /* ignore */
    }
  }

  private parseLedger(raw: string | null): Ledger | null {
    return raw ? sanitizeLedger(this.parse(raw)) : null;
  }

  private parse(raw: string | null): unknown {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private read(key: string): string | null {
    try {
      return this.kv.get(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): boolean {
    try {
      this.kv.set(key, value);
      this.lastWriteError = null;
      return true;
    } catch (e) {
      this.lastWriteError = e instanceof Error ? e.name : 'Erreur';
      return false;
    }
  }
}
