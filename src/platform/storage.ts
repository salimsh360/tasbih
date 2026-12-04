/**
 * Local persistence. The ledger is written after every change (throttled) and a
 * second copy is kept as a backup: a write interrupted by the system can never
 * leave the app without its count.
 */
import { emptyLedger, sanitizeLedger, type Ledger } from '../core/ledger';
import { randomId, isSafeId } from '../core/ids';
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
  sync: 'tasbih.v1.sync.gist',
  meta: 'tasbih.v1.meta',
} as const;

export type LoadSource = 'main' | 'backup' | 'new';

export interface Meta {
  backupAt: number;
  exportAt: number;
}

export class LocalStore {
  /** Last error while writing (quota exceeded…), shown in the settings. */
  lastWriteError: string | null = null;

  constructor(private readonly kv: KV) {}

  get persistent(): boolean {
    return this.kv.persistent;
  }

  replicaId(): string {
    const existing = this.read(KEYS.replica);
    if (isSafeId(existing)) return existing;
    const id = randomId(10);
    this.write(KEYS.replica, id);
    return id;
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
