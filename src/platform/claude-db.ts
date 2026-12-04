/**
 * Synchronisation through claude.ai (when the app runs as a Claude artifact):
 * each device writes one private document under the viewer's own subtree
 * `data/users/<id>/`, readable by nobody else (not even the artifact's owner
 * from another account). Same per-device principle as the gist sync.
 */
import { ledgerEquals, sanitizeLedger, type Ledger } from '../core/ledger';
import { absorb, type SyncEngine, type SyncHost, type SyncStatus } from './sync';

interface DbSnapshot {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}
interface DbQuerySnapshot {
  docs: DbSnapshot[];
  metadata: { fromCache: boolean };
}
interface DbDocRef {
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
}
interface DbCollection {
  doc(id: string): DbDocRef;
  onSnapshot(next: (snap: DbQuerySnapshot) => void, error?: (e: { code: string; message: string }) => void): () => void;
}
export interface ClaudeDb {
  collection(path: string): DbCollection;
}
export interface ClaudeUser {
  id(): Promise<string | null>;
}
interface ClaudeRuntime {
  use(name: string): Promise<unknown>;
}

const DOC_PREFIX = 'device-';
/** claude.ai refuses a document over 256 KiB (serialized, UTF-8): keep a margin. */
const MAX_DOC_BYTES = 250_000;
/** Codes after which this page load can no longer use the store. */
const TERMINAL = new Set(['revoked', 'not_granted', 'capability_disabled', 'capability_removed']);

export function claudeRuntime(): ClaudeRuntime | null {
  const c = (globalThis as unknown as { claude?: { use?: unknown } }).claude;
  return c && typeof c.use === 'function' ? (c as ClaudeRuntime) : null;
}

export class ClaudeDbSync implements SyncEngine {
  readonly kind = 'claude' as const;
  status: SyncStatus = { phase: 'connecting', message: 'Connexion à claude.ai…', lastSync: null };
  private unsubscribe: (() => void) | null = null;
  private writing: Promise<void> | null = null;
  private pending = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  private mine: Ledger | null = null;
  private stopped = false;
  /** Access withdrawn or refused: nothing more is attempted during this visit. */
  private dead = false;
  private lastWrite = 0;
  private retryDelay = 0;
  /** The current listener already delivered a confirmed (not cached) view. */
  private caughtUp = false;
  private resubscribeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly db: ClaudeDb,
    private readonly uid: string,
    private readonly replicaId: string,
    private readonly label: string,
    private readonly host: SyncHost,
    private readonly throttleMs = 5_000,
  ) {}

  private get collection(): DbCollection {
    return this.db.collection(`data/users/${this.uid}`);
  }

  start(): void {
    this.subscribe();
  }

  /** One listener on our own subtree; a new one only after the previous died (host gone silent). */
  private subscribe(): void {
    this.resubscribeTimer = null;
    if (this.stopped || this.dead) return;
    this.caughtUp = false;
    this.loadTimer = setTimeout(() => this.setStatus('offline', 'claude.ai ne répond pas encore : nouvel essai automatique.'), 10_000);
    this.unsubscribe = this.collection.onSnapshot(
      (snap) => this.onSnapshot(snap),
      (e) => {
        this.clearLoadTimer();
        this.unsubscribe = null;
        const code = e?.code;
        if (TERMINAL.has(code)) return this.halt('Synchronisation claude.ai indisponible pour cette visite.');
        if (code === 'invalid_argument') return this.halt('Synchronisation refusée par claude.ai.');
        // "unavailable" (or an unknown code): the page's host stopped answering; only a new listener recovers.
        this.setStatus('offline', 'claude.ai ne répond plus : nouvel essai automatique.');
        if (!this.stopped) this.resubscribeTimer = setTimeout(() => this.subscribe(), code === 'resource_exhausted' ? 60_000 : 15_000);
      },
    );
  }

  private halt(message: string): void {
    this.dead = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.setStatus('error', message);
  }

  private onSnapshot(snap: DbQuerySnapshot): void {
    const remotes: unknown[] = [];
    for (const doc of snap.docs) {
      if (!doc.exists || !doc.id.startsWith(DOC_PREFIX)) continue;
      const raw = doc.data()?.ledger;
      if (typeof raw !== 'string') continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        remotes.push(parsed);
        if (doc.id === DOC_PREFIX + this.replicaId) this.mine = sanitizeLedger(parsed);
      } catch {
        /* ignore an unreadable document */
      }
    }
    const merged = absorb(this.host, remotes);
    if (!snap.metadata.fromCache) {
      this.clearLoadTimer();
      const first = !this.caughtUp;
      this.caughtUp = true;
      this.setStatus('ok', 'Synchronisé avec ton compte Claude');
      // Catch up once per listener, if our document is missing or behind this device
      // (taps made while claude.ai was out of reach). Afterwards, local taps go through
      // notifyChange's throttle, and other devices' data needs no rewrite: every device
      // reads every document. (Rewriting on each remote change would make two open
      // devices answer each other's writes endlessly.)
      if (first && (!this.mine || !ledgerEquals(this.mine, merged))) this.schedule(0);
    }
  }

  syncNow(): Promise<void> {
    this.schedule(0);
    return this.writing ?? Promise.resolve();
  }

  notifyChange(): void {
    this.schedule(Math.max(1_000, this.throttleMs - (this.host.now() - this.lastWrite)));
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
      void this.write();
    }
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.clearLoadTimer();
    if (this.timer) clearTimeout(this.timer);
    if (this.resubscribeTimer) clearTimeout(this.resubscribeTimer);
  }

  private schedule(delay: number): void {
    if (this.stopped || this.dead) return;
    if (this.timer) {
      if (delay > 0) return;
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.write();
    }, delay);
  }

  /** One write at a time to our document; a change during a write triggers another one after it. */
  private async write(): Promise<void> {
    if (this.writing) {
      this.pending = true;
      return this.writing;
    }
    if (this.dead || this.stopped) return;
    const ledger = this.host.getLedger();
    const text = JSON.stringify(ledger);
    const body = { app: 'tasbih', format: 1, device: this.label, updatedAt: new Date(this.host.now()).toISOString(), ledger: text };
    // Measured as stored: the ledger is a string inside the body (its quotes get escaped) and Arabic takes 2 bytes.
    if (new TextEncoder().encode(JSON.stringify(body)).length > MAX_DOC_BYTES) {
      this.setStatus('error', 'Historique trop volumineux pour la synchronisation claude.ai : utilise la sauvegarde ou GitHub.');
      return;
    }
    this.writing = this.collection
      .doc(DOC_PREFIX + this.replicaId)
      .set(body)
      .then(() => {
        this.mine = sanitizeLedger(JSON.parse(text));
        this.lastWrite = this.host.now();
        this.retryDelay = 0;
        this.status = { ...this.status, lastSync: this.lastWrite };
        this.setStatus('ok', 'Synchronisé avec ton compte Claude');
      })
      .catch((e: { code?: string }) => {
        const code = e?.code ?? 'unavailable';
        if (TERMINAL.has(code)) return this.halt('Synchronisation claude.ai indisponible pour cette visite.');
        if (code === 'invalid_argument') return this.halt('Ce compte ne peut pas enregistrer ici.');
        if (code === 'quota_exceeded') {
          // Not transient: the next local change tries again.
          this.setStatus('error', 'Espace de synchronisation claude.ai plein : utilise la sauvegarde ou GitHub.');
          return;
        }
        // Transient: retry after a short random delay, then less and less often.
        this.retryDelay = this.retryDelay ? Math.min(120_000, this.retryDelay * 2) : 3_000 + Math.random() * 3_000;
        this.setStatus('offline', 'Envoi impossible pour l’instant ; nouvel essai automatique.');
        this.schedule(code === 'resource_exhausted' ? Math.max(60_000, this.retryDelay) : this.retryDelay);
      })
      .finally(() => {
        this.writing = null;
        if (this.pending) {
          this.pending = false;
          this.schedule(this.throttleMs);
        }
      });
    return this.writing;
  }

  private clearLoadTimer(): void {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
  }

  private setStatus(phase: SyncStatus['phase'], message: string): void {
    this.status = { phase, message, lastSync: this.status.lastSync };
    this.host.onStatus(this.status);
  }
}

/** Resolves the claude.ai storage when the page runs as an artifact with `db` and `user` granted. */
export async function connectClaudeDb(): Promise<{ db: ClaudeDb; uid: string } | null> {
  const runtime = claudeRuntime();
  if (!runtime) return null;
  try {
    const [db, user] = (await Promise.all([runtime.use('db'), runtime.use('user')])) as [ClaudeDb | null, ClaudeUser | null];
    if (!db || !user) return null;
    const uid = await user.id();
    return uid ? { db, uid } : null;
  } catch {
    return null;
  }
}
