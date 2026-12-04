/**
 * Synchronisation through claude.ai (when the app runs as a Claude artifact):
 * each device writes one private document under the viewer's own subtree
 * `data/users/<id>/`, readable by nobody else (not even the artifact's owner
 * from another account). Same per-device principle as the gist sync.
 */
import { emptyLedger, ledgerCovers, mergeLedgers, sanitizeLedger, type Ledger } from '../core/ledger';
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
/** Above this size, the status suggests the installed app (see README, « Limites »). */
const WARN_DOC_BYTES = 180_000;
/**
 * claude.ai keeps nothing on the device, so every visit is a new device with its own
 * document. A visit that has written deletes the documents of visits older than this
 * whose content its own document already holds (nothing is lost: see `compact`).
 */
const COMPACT_AFTER_MS = 24 * 3_600_000;
const COMPACT_MAX = 25;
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
  /** This page changed the ledger since its last successful write (a visit without tasbih writes nothing). */
  private localDirty = false;
  private changes = 0;
  /** Our document was written at least once during this visit. */
  private wrote = false;
  private loaded = false;
  private compacted = false;
  private lastBytes = 0;
  /** Other documents of the latest confirmed view: when they were written, and what they hold. */
  private others = new Map<string, { updatedAt: number; ledger: Ledger | null }>();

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
    this.loadTimer = setTimeout(() => {
      this.setStatus('offline', 'claude.ai ne répond pas encore : nouvel essai automatique.');
      this.markLoaded();
    }, 10_000);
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
    this.markLoaded();
  }

  private markLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.host.onLoaded?.();
  }

  private onSnapshot(snap: DbQuerySnapshot): void {
    const remotes: unknown[] = [];
    const others = new Map<string, { updatedAt: number; ledger: Ledger | null }>();
    let mineListed = false;
    for (const doc of snap.docs) {
      if (!doc.exists || !doc.id.startsWith(DOC_PREFIX)) continue;
      const isMine = doc.id === DOC_PREFIX + this.replicaId;
      if (isMine) mineListed = true;
      const data = doc.data();
      const raw = data?.ledger;
      let ledger: Ledger | null = null;
      if (typeof raw === 'string') {
        try {
          const parsed: unknown = JSON.parse(raw);
          remotes.push(parsed);
          ledger = sanitizeLedger(parsed);
          if (isMine) this.mine = ledger;
        } catch {
          /* ignore an unreadable document */
        }
      }
      const updatedAt = typeof data?.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN;
      if (!isMine) others.set(doc.id, { updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0, ledger });
    }
    // First confirmed view of this listener: does this page hold anything the account lacks?
    const first = !snap.metadata.fromCache && !this.caughtUp;
    let unsent = false;
    if (first) {
      let remote = emptyLedger();
      for (const raw of remotes) {
        const l = sanitizeLedger(raw);
        if (l) remote = mergeLedgers(remote, l);
      }
      unsent = !ledgerCovers(remote, this.host.getLedger());
    }
    absorb(this.host, remotes);
    if (!snap.metadata.fromCache) {
      this.others = others;
      this.clearLoadTimer();
      this.caughtUp = true;
      this.setStatus('ok', this.okMessage());
      // Our document vanished (another visit tidied up while this one was idle): write it again.
      if (this.wrote && !mineListed) {
        this.wrote = false;
        this.localDirty = true;
        this.schedule(0);
      }
      // Catch up once per listener with what only this page has (tasbih made while claude.ai
      // was out of reach). Otherwise nothing is written: other devices' data needs no rewrite
      // since every device reads every document (rewriting on each remote change would make
      // two open devices answer each other's writes endlessly), and a visit without tasbih
      // leaves no document behind.
      if (first && (this.localDirty || unsent)) {
        this.localDirty = true;
        this.schedule(0);
      }
      this.markLoaded();
    }
  }

  syncNow(): Promise<void> {
    if (this.localDirty) this.schedule(0);
    return this.writing ?? Promise.resolve();
  }

  /** claude.ai pushes every change to the page: being woken up only sends what is pending. */
  wake(): Promise<void> {
    return this.syncNow();
  }

  notifyChange(): void {
    this.localDirty = true;
    this.changes += 1;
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
    const bytes = new TextEncoder().encode(JSON.stringify(body)).length;
    if (bytes > MAX_DOC_BYTES) {
      this.setStatus('error', 'Historique trop volumineux pour la synchronisation claude.ai : utilise l’app installée (code de transfert) ou la sauvegarde.');
      return;
    }
    const version = this.changes;
    this.writing = this.collection
      .doc(DOC_PREFIX + this.replicaId)
      .set(body)
      .then(() => {
        this.mine = sanitizeLedger(JSON.parse(text));
        this.wrote = true;
        this.lastBytes = bytes;
        if (this.changes === version) this.localDirty = false;
        this.lastWrite = this.host.now();
        this.retryDelay = 0;
        this.status = { ...this.status, lastSync: this.lastWrite };
        this.setStatus('ok', this.okMessage());
        if (this.mine && this.caughtUp) this.compact(this.mine);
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

  private okMessage(): string {
    if (this.lastBytes < WARN_DOC_BYTES) return 'Synchronisé avec ton compte Claude';
    const pct = Math.min(100, Math.round((this.lastBytes / MAX_DOC_BYTES) * 100));
    return `Synchronisé avec ton compte Claude · espace utilisé : ${pct} % ; pour la suite, passe à l’app installée (code de transfert)`;
  }

  /**
   * Deletes, once per visit, the documents of old visits (written more than a day ago) that
   * our own document, just written, already holds entirely. Nothing can be lost: a visit
   * still open somewhere writes its whole ledger again at its next change, and also as
   * soon as it sees its document gone.
   */
  private compact(written: Ledger): void {
    if (this.compacted || this.dead || this.stopped) return;
    this.compacted = true;
    const now = this.host.now();
    let deleted = 0;
    for (const [id, other] of this.others) {
      if (deleted >= COMPACT_MAX) break;
      if (!other.ledger || other.updatedAt <= 0 || now - other.updatedAt < COMPACT_AFTER_MS) continue;
      if (!ledgerCovers(written, other.ledger)) continue;
      deleted += 1;
      this.collection
        .doc(id)
        .delete()
        .catch(() => undefined);
    }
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
