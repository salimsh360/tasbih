/**
 * In-memory claude.ai `db`, following the runtime contract the page relies on:
 * collections of documents, `set` (whole document), and `onSnapshot` on a
 * collection (a first view, then one view per change; `fromCache` until the
 * store has answered). Every device of a test shares one instance (same account).
 */
import type { ClaudeDb } from '../../src/platform/claude-db';

interface Snap {
  docs: { id: string; exists: boolean; data(): Record<string, unknown> | undefined }[];
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}

interface Listener {
  path: string;
  next: (snap: Snap) => void;
  error?: (e: { code: string; message: string }) => void;
}

export class FakeClaudeDb {
  readonly docs = new Map<string, Record<string, unknown>>();
  readonly writes: string[] = [];
  readonly listeners = new Set<Listener>();
  subscriptions = 0;
  /** Codes the next writes reject with (one per write). */
  failWrites: string[] = [];
  /** The store never answers (listeners hear nothing). */
  silent = false;
  /** Deliver a cached copy before the confirmed view. */
  cachedCopy: Map<string, Record<string, unknown>> | null = null;

  view(): ClaudeDb {
    return {
      collection: (path: string) => ({
        doc: (id: string) => ({
          set: async (data: Record<string, unknown>) => {
            await Promise.resolve();
            const code = this.failWrites.shift();
            if (code) throw { code, message: code };
            const full = `${path}/${id}`;
            this.docs.set(full, structuredClone(data));
            this.writes.push(full);
            this.emit(path);
          },
          delete: async () => {
            this.docs.delete(`${path}/${id}`);
            this.emit(path);
          },
        }),
        onSnapshot: (next: Listener['next'], error?: Listener['error']) => {
          const l: Listener = { path, next, error };
          this.listeners.add(l);
          this.subscriptions++;
          queueMicrotask(() => {
            if (!this.listeners.has(l)) return;
            if (this.cachedCopy) l.next(this.snapshot(path, true, this.cachedCopy));
            if (!this.silent) l.next(this.snapshot(path, false));
          });
          return () => {
            this.listeners.delete(l);
          };
        },
      }),
    };
  }

  /** The store answers again: every listener gets the confirmed view. */
  wake(): void {
    this.silent = false;
    for (const path of new Set([...this.listeners].map((l) => l.path))) this.emit(path);
  }

  /** The store stops answering this page: every listener dies with this code. */
  kill(code: string): void {
    for (const l of [...this.listeners]) {
      this.listeners.delete(l);
      l.error?.({ code, message: code });
    }
  }

  ledgerOf(path: string): unknown {
    const doc = this.docs.get(path);
    return doc ? JSON.parse(doc.ledger as string) : undefined;
  }

  private emit(path: string): void {
    if (this.silent) return;
    for (const l of [...this.listeners]) if (l.path === path) l.next(this.snapshot(path, false));
  }

  private snapshot(path: string, fromCache: boolean, source: Map<string, Record<string, unknown>> = this.docs): Snap {
    const docs = [...source]
      .filter(([k]) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/'))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({ id: k.slice(path.length + 1), exists: true, data: () => v }));
    return { docs, metadata: { fromCache, hasPendingWrites: false } };
  }
}
