/**
 * Automatic synchronisation between devices.
 *
 * Every device writes ONLY its own document (one file per device in a private
 * GitHub gist, or one document per device in claude.ai's storage) holding its full
 * ledger. Reading = merging every document. Since nobody ever overwrites another
 * device's document, a write can be sent at any time (even while the app is being
 * closed) without risking to erase someone else's tasbih.
 */
import { cloneLedger, ledgerEquals, mergeLedgers, sanitizeLedger, type Ledger } from '../core/ledger';

export type SyncPhase = 'off' | 'connecting' | 'syncing' | 'ok' | 'offline' | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  message: string;
  lastSync: number | null;
}

export interface SyncHost {
  getLedger(): Ledger;
  /** Replace the live ledger by a merged one (called synchronously after a merge). */
  setLedger(merged: Ledger): void;
  onStatus(status: SyncStatus): void;
  now(): number;
}

export interface SyncEngine {
  readonly kind: 'gist' | 'claude';
  readonly status: SyncStatus;
  syncNow(): Promise<void>;
  /** A local change happened: schedule a write (throttled). */
  notifyChange(): void;
  /** The app is being hidden or closed: send what is pending right away. */
  flush(): void;
  stop(): void;
}

/** Merge remote documents into the live ledger. Returns the merged ledger (which is also set live if it changed). */
export function absorb(host: SyncHost, remotes: unknown[]): Ledger {
  const local = host.getLedger();
  let merged = local;
  for (const raw of remotes) {
    const l = sanitizeLedger(raw);
    if (l) merged = mergeLedgers(merged, l);
  }
  if (merged !== local && !ledgerEquals(merged, local)) host.setLedger(merged);
  return merged === local ? cloneLedger(local) : merged;
}

// ---------------------------------------------------------------------------
// GitHub gist
// ---------------------------------------------------------------------------

export const GITHUB_API = 'https://api.github.com';
export const GIST_DESCRIPTION = 'Tasbih — synchronisation (ne pas supprimer)';
export const GIST_README = 'tasbih-lisez-moi.md';
const README_TEXT =
  '# Tasbih — synchronisation\n\nCe gist secret est écrit par l’application Tasbih : un fichier par appareil.\nNe le supprime pas tant que tu utilises la synchronisation.\n';

export interface GistConfig {
  token: string;
  gistId: string | null;
  login: string | null;
  lastSync: number | null;
}

export interface GistDeps {
  fetch: typeof fetch;
  replicaId: string;
  config: GistConfig;
  saveConfig(config: GistConfig | null): void;
  host: SyncHost;
  /** Minimum delay between two writes while the user is counting. */
  throttleMs?: number;
}

export class GistError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface GistFile {
  filename?: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GistResponse {
  id: string;
  description: string | null;
  files: Record<string, GistFile | null>;
}

export function deviceFileName(replicaId: string): string {
  return `tasbih-${replicaId}.json`;
}

const DEVICE_FILE_RE = /^tasbih-[0-9a-z-]{1,40}\.json$/;

export class GistSync implements SyncEngine {
  readonly kind = 'gist' as const;
  status: SyncStatus;
  private config: GistConfig;
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private stopped = false;
  private lastPushed = 0;
  private readonly throttleMs: number;

  constructor(private readonly deps: GistDeps) {
    this.config = { ...deps.config };
    this.throttleMs = deps.throttleMs ?? 45_000;
    this.status = { phase: 'connecting', message: 'Connexion…', lastSync: this.config.lastSync };
  }

  get login(): string | null {
    return this.config.login;
  }

  get gistId(): string | null {
    return this.config.gistId;
  }

  /** Checks the token, finds (or creates) the sync gist, then synchronises. */
  async connect(): Promise<void> {
    this.setStatus('connecting', 'Vérification du jeton…');
    try {
      const res = await this.call('GET', '/user');
      const user = (await res.json()) as { login?: string };
      const scopes = res.headers.get('x-oauth-scopes');
      if (scopes !== null && !scopes.split(',').map((s) => s.trim()).includes('gist')) {
        throw new GistError(403, 'Ce jeton n’a pas le droit « gist ».');
      }
      this.config.login = typeof user.login === 'string' ? user.login : null;
      if (!this.config.gistId) this.config.gistId = await this.findGist();
      this.deps.saveConfig(this.config);
    } catch (e) {
      this.fail(e);
      throw e;
    }
    await this.syncNow();
  }

  syncNow(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again && !this.stopped) {
        this.again = false;
        void this.syncNow();
      }
    });
    return this.running;
  }

  notifyChange(): void {
    this.dirty = true;
    if (this.timer || this.stopped) return;
    const wait = Math.max(2_000, this.throttleMs - (this.deps.host.now() - this.lastPushed));
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, wait);
  }

  flush(): void {
    if (!this.dirty || !this.config.gistId || this.stopped) return;
    // Our own file only: safe to send without reading first.
    const body = this.patchBody(this.deps.host.getLedger());
    this.dirty = false;
    const keepalive = body.length < 60_000;
    void this.deps
      .fetch(`${GITHUB_API}/gists/${this.config.gistId}`, {
        method: 'PATCH',
        headers: this.headers(),
        body,
        keepalive,
      })
      .then((res) => {
        if (!res.ok) this.dirty = true;
      })
      .catch(() => {
        this.dirty = true;
      });
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    if (!this.config.gistId) {
      try {
        this.config.gistId = await this.findGist();
        this.deps.saveConfig(this.config);
      } catch (e) {
        this.fail(e);
        return;
      }
    }
    this.setStatus('syncing', 'Synchronisation…');
    try {
      const gist = await this.readGist(this.config.gistId!);
      const remotes: unknown[] = [];
      let mine: Ledger | null = null;
      for (const [name, file] of Object.entries(gist.files)) {
        if (!file || !DEVICE_FILE_RE.test(name)) continue;
        const content = file.truncated && file.raw_url ? await this.fetchRaw(file.raw_url) : (file.content ?? '');
        const parsed = parsePayload(content);
        if (parsed === null) continue;
        remotes.push(parsed);
        if (name === deviceFileName(this.deps.replicaId)) mine = sanitizeLedger(parsed);
      }
      const merged = absorb(this.deps.host, remotes);
      // Our file is rewritten only when it does not already hold everything we know.
      if (!mine || !ledgerEquals(mine, merged)) {
        this.dirty = false;
        await this.call('PATCH', `/gists/${this.config.gistId}`, this.patchBody(this.deps.host.getLedger()));
        this.lastPushed = this.deps.host.now();
      }
      this.config.lastSync = this.deps.host.now();
      this.deps.saveConfig(this.config);
      this.setStatus('ok', 'Synchronisé');
    } catch (e) {
      if (e instanceof GistError && e.status === 404) {
        // The gist was deleted: a new one will be created on the next attempt.
        this.config.gistId = null;
        this.deps.saveConfig(this.config);
      }
      this.dirty = true;
      this.fail(e);
    }
  }

  private patchBody(ledger: Ledger): string {
    const payload = { app: 'tasbih', format: 1, device: this.deps.replicaId, updatedAt: new Date(this.deps.host.now()).toISOString(), ledger };
    return JSON.stringify({ files: { [deviceFileName(this.deps.replicaId)]: { content: JSON.stringify(payload) } } });
  }

  private async findGist(): Promise<string> {
    for (let page = 1; page <= 5; page++) {
      const res = await this.call('GET', `/gists?per_page=100&page=${page}`);
      const list = (await res.json()) as GistResponse[];
      const found = list.find((g) => g.description === GIST_DESCRIPTION && g.files && GIST_README in g.files);
      if (found) return found.id;
      if (list.length < 100) break;
    }
    const created = await this.call(
      'POST',
      '/gists',
      JSON.stringify({ description: GIST_DESCRIPTION, public: false, files: { [GIST_README]: { content: README_TEXT } } }),
    );
    return ((await created.json()) as GistResponse).id;
  }

  private async readGist(id: string): Promise<GistResponse> {
    const res = await this.call('GET', `/gists/${id}`);
    return (await res.json()) as GistResponse;
  }

  private async fetchRaw(url: string): Promise<string> {
    if (!url.startsWith('https://gist.githubusercontent.com/')) return '';
    const res = await this.deps.fetch(url, { cache: 'no-store' });
    return res.ok ? res.text() : '';
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.config.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    };
  }

  private async call(method: string, path: string, body?: string): Promise<Response> {
    let res: Response;
    try {
      res = await this.deps.fetch(`${GITHUB_API}${path}`, { method, headers: this.headers(), body, cache: 'no-store' });
    } catch {
      throw new GistError(0, 'Pas de connexion internet.');
    }
    if (res.ok) return res;
    if (res.status === 401) throw new GistError(401, 'Jeton refusé (expiré ou révoqué).');
    if (res.status === 403 || res.status === 429) {
      const limited = res.headers.get('x-ratelimit-remaining') === '0' || res.status === 429;
      throw new GistError(res.status, limited ? 'GitHub demande d’attendre un peu.' : 'Accès refusé par GitHub.');
    }
    if (res.status === 404) throw new GistError(404, 'Gist introuvable.');
    throw new GistError(res.status, `Erreur GitHub ${res.status}.`);
  }

  private fail(e: unknown): void {
    if (e instanceof GistError && e.status === 0) this.setStatus('offline', 'Hors ligne : la synchronisation reprendra seule.');
    else this.setStatus('error', e instanceof Error ? e.message : 'Erreur de synchronisation.');
  }

  private setStatus(phase: SyncPhase, message: string): void {
    this.status = { phase, message, lastSync: this.config.lastSync };
    this.deps.host.onStatus(this.status);
  }
}

function parsePayload(content: string): unknown {
  try {
    const data = JSON.parse(content) as { app?: unknown; ledger?: unknown };
    return data && data.app === 'tasbih' ? data.ledger : null;
  } catch {
    return null;
  }
}
