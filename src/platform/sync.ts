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
  /** The first answer arrived (data, or a failure): what the page starts from is known. */
  onLoaded?(): void;
  now(): number;
}

export interface SyncEngine {
  readonly kind: 'gist' | 'claude';
  readonly status: SyncStatus;
  /** Asked by the person (button, connection): synchronise now, even after an error. */
  syncNow(): Promise<void>;
  /**
   * Something suggests a synchronisation (app shown again, network back): done unless
   * the service asked to wait, or refused the key (then only the person can retry).
   */
  wake(): Promise<void>;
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
    /** When GitHub said when to come back (Retry-After, rate-limit reset): that time, in ms. */
    readonly retryAt: number | null = null,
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
  created_at?: string;
  files: Record<string, GistFile | null>;
}

export function deviceFileName(replicaId: string): string {
  return `tasbih-${replicaId}.json`;
}

const DEVICE_FILE_RE = /^tasbih-[0-9a-z-]{1,40}\.json$/;

/** Waiting times after a failure (GitHub's advice: at least a minute after a limit, growing). */
export const RETRY = {
  firstMs: 30_000,
  maxMs: 15 * 60_000,
  limitMs: 60_000,
  /** Never wait longer than this, whatever a header says (a wrong clock must not stop syncing for days). */
  ceilingMs: 60 * 60_000,
  offlineMs: 60_000,
} as const;

/**
 * Two devices connected for the first time at the same moment can each create a gist.
 * Everyone then uses the oldest one (then the smallest id): the same choice on every device.
 */
function canonicalGist(list: GistResponse[]): GistResponse | null {
  const time = (g: GistResponse) => {
    const t = g.created_at ? Date.parse(g.created_at) : NaN;
    return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
  };
  let best: GistResponse | null = null;
  for (const g of list) {
    if (!best || time(g) < time(best) || (time(g) === time(best) && g.id < best.id)) best = g;
  }
  return best;
}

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
  /** Failures in a row (the waiting time doubles with each one). */
  private failures = 0;
  /** No automatic attempt before this time (ms). */
  private notBefore = 0;
  /** The key was refused: only the person can try again (button, new key). */
  private keyRefused = false;
  /** Looked once for a duplicate sync gist since this engine started. */
  private checkedDuplicates = false;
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
      if (this.stopped) return;
      const scopes = res.headers.get('x-oauth-scopes');
      if (scopes !== null && !scopes.split(',').map((s) => s.trim()).includes('gist')) {
        throw new GistError(403, 'Ce jeton n’a pas le droit « gist ».');
      }
      this.config.login = typeof user.login === 'string' ? user.login : null;
      if (!this.config.gistId) {
        const id = await this.findGist();
        if (this.stopped) return;
        this.config.gistId = id;
        this.checkedDuplicates = true; // findGist just chose among all of them
      }
      this.save();
    } catch (e) {
      this.fail(e);
      throw e;
    }
    await this.syncNow();
  }

  syncNow(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    // The person asked: errors and waiting times are forgiven once.
    this.keyRefused = false;
    this.notBefore = 0;
    return this.start();
  }

  wake(): Promise<void> {
    if (this.stopped || this.keyRefused) return Promise.resolve();
    const wait = this.notBefore - this.deps.host.now();
    if (wait > 0) {
      if (this.dirty) this.schedule(wait);
      return Promise.resolve();
    }
    return this.start();
  }

  notifyChange(): void {
    this.dirty = true;
    if (this.timer || this.stopped || this.keyRefused) return;
    const now = this.deps.host.now();
    this.schedule(Math.max(2_000, this.throttleMs - (now - this.lastPushed), this.notBefore - now));
  }

  flush(): void {
    if (!this.dirty || !this.config.gistId || this.stopped || this.keyRefused) return;
    if (this.notBefore > this.deps.host.now()) return; // GitHub asked to wait: the tasbih stay here for now.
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

  private start(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again && !this.stopped) {
        this.again = false;
        void this.wake();
      }
    });
    return this.running;
  }

  private schedule(wait: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.wake();
    }, wait);
  }

  /** Never writes the settings once stopped: « Déconnecter » must not be undone by a late answer. */
  private save(): void {
    if (!this.stopped) this.deps.saveConfig(this.config);
  }

  private async run(): Promise<void> {
    try {
      if (!this.config.gistId) {
        const id = await this.findGist();
        if (this.stopped) return;
        this.config.gistId = id;
        this.checkedDuplicates = true;
        this.save();
      }
      this.setStatus('syncing', 'Synchronisation…');
      const remotes: unknown[] = [];
      if (!this.checkedDuplicates) {
        // Once per start: if another device made a second sync gist, everyone moves to the
        // oldest one; what was only in the other gist comes along.
        const canonical = canonicalGist(await this.listSyncGists());
        if (this.stopped) return;
        if (canonical && canonical.id !== this.config.gistId) {
          const left = await this.readDeviceFiles(this.config.gistId!).catch((e: unknown) => {
            if (e instanceof GistError && e.status === 404) return null;
            throw e;
          });
          if (this.stopped) return;
          if (left) remotes.push(...left.all);
          this.config.gistId = canonical.id;
          this.save();
        }
        this.checkedDuplicates = true;
      }
      const { all, mine } = await this.readDeviceFiles(this.config.gistId!);
      if (this.stopped) return;
      remotes.push(...all);
      const merged = absorb(this.deps.host, remotes);
      // Our file is rewritten only when it does not already hold everything we know.
      if (!mine || !ledgerEquals(mine, merged)) {
        this.dirty = false;
        await this.call('PATCH', `/gists/${this.config.gistId}`, this.patchBody(this.deps.host.getLedger()));
        if (this.stopped) return;
        this.lastPushed = this.deps.host.now();
      }
      this.failures = 0;
      this.notBefore = 0;
      this.config.lastSync = this.deps.host.now();
      this.save();
      this.setStatus('ok', 'Synchronisé');
    } catch (e) {
      if (this.stopped) return;
      if (e instanceof GistError && e.status === 404) {
        // The gist was deleted: a new one will be created on the next attempt.
        this.config.gistId = null;
        this.save();
      }
      this.dirty = true;
      this.backOff(e);
      this.fail(e);
    }
  }

  /** After a failure: when may the next automatic attempt happen? */
  private backOff(e: unknown): void {
    const now = this.deps.host.now();
    const status = e instanceof GistError ? e.status : -1;
    if (status === 401) {
      this.keyRefused = true;
      return;
    }
    if (status === 404) return; // nothing to wait for: the next attempt makes a new gist
    if (status === 0) {
      // No network: costs GitHub nothing. Retry later even if the browser never says « online ».
      this.schedule(RETRY.offlineMs);
      return;
    }
    this.failures += 1;
    let wait = Math.min(RETRY.firstMs * 2 ** (this.failures - 1), RETRY.maxMs);
    if (status === 403 || status === 429) wait = Math.max(wait, RETRY.limitMs);
    if (e instanceof GistError && e.retryAt !== null) wait = Math.max(wait, e.retryAt - now);
    wait = Math.min(wait, RETRY.ceilingMs);
    this.notBefore = now + wait;
    if (this.dirty) this.schedule(wait);
  }

  private patchBody(ledger: Ledger): string {
    const payload = { app: 'tasbih', format: 1, device: this.deps.replicaId, updatedAt: new Date(this.deps.host.now()).toISOString(), ledger };
    return JSON.stringify({ files: { [deviceFileName(this.deps.replicaId)]: { content: JSON.stringify(payload) } } });
  }

  /** Every sync gist of the account (normally one). */
  private async listSyncGists(): Promise<GistResponse[]> {
    const found: GistResponse[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await this.call('GET', `/gists?per_page=100&page=${page}`);
      const list = (await res.json()) as GistResponse[];
      if (!Array.isArray(list)) break;
      found.push(...list.filter((g) => g && typeof g.id === 'string' && g.description === GIST_DESCRIPTION && g.files && GIST_README in g.files));
      if (list.length < 100) break;
    }
    return found;
  }

  private async findGist(): Promise<string> {
    const existing = canonicalGist(await this.listSyncGists());
    if (existing) return existing.id;
    const created = await this.call(
      'POST',
      '/gists',
      JSON.stringify({ description: GIST_DESCRIPTION, public: false, files: { [GIST_README]: { content: README_TEXT } } }),
    );
    const id = ((await created.json()) as GistResponse).id;
    // Another device may have created one at the same moment: everyone keeps the oldest.
    return canonicalGist(await this.listSyncGists())?.id ?? id;
  }

  /** The device files of a gist (parsed), and ours among them. */
  private async readDeviceFiles(id: string): Promise<{ all: unknown[]; mine: Ledger | null }> {
    const res = await this.call('GET', `/gists/${id}`);
    const gist = (await res.json()) as GistResponse;
    const all: unknown[] = [];
    let mine: Ledger | null = null;
    for (const [name, file] of Object.entries(gist.files ?? {})) {
      if (!file || !DEVICE_FILE_RE.test(name)) continue;
      const content = file.truncated && file.raw_url ? await this.fetchRaw(file.raw_url) : (file.content ?? '');
      const parsed = parsePayload(content);
      if (parsed === null) continue;
      all.push(parsed);
      if (name === deviceFileName(this.deps.replicaId)) mine = sanitizeLedger(parsed);
    }
    return { all, mine };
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
    if (res.status === 401) throw new GistError(401, 'Jeton refusé (expiré ou révoqué). Touche « Synchroniser maintenant » ou reconnecte cet appareil avec un nouveau jeton.');
    if (res.status === 403 || res.status === 429) {
      const retryAt = this.retryAt(res);
      const text = await res.text().catch(() => '');
      const limited = res.status === 429 || retryAt !== null || /rate limit/i.test(text);
      if (!limited) throw new GistError(403, 'Accès refusé par GitHub.');
      const wait = Math.max(RETRY.limitMs, (retryAt ?? 0) - this.deps.host.now());
      const minutes = Math.ceil(Math.min(wait, RETRY.ceilingMs) / 60_000);
      throw new GistError(res.status, `GitHub demande d’attendre (environ ${minutes} min). Les tasbih restent sur l’appareil et partiront ensuite.`, retryAt);
    }
    if (res.status === 404) throw new GistError(404, 'Gist introuvable.');
    throw new GistError(res.status, `Erreur GitHub ${res.status}.`);
  }

  /** Retry-After (seconds or a date), or the reset of an exhausted rate limit. */
  private retryAt(res: Response): number | null {
    const now = this.deps.host.now();
    const after = res.headers.get('retry-after');
    if (after !== null) {
      const seconds = Number(after);
      if (Number.isFinite(seconds) && seconds >= 0) return now + seconds * 1000;
      const date = Date.parse(after);
      if (Number.isFinite(date)) return date;
    }
    if (res.headers.get('x-ratelimit-remaining') === '0') {
      const reset = Number(res.headers.get('x-ratelimit-reset'));
      if (Number.isFinite(reset) && reset > 0) return reset * 1000;
    }
    return null;
  }

  private fail(e: unknown): void {
    if (e instanceof GistError && e.status === 0) this.setStatus('offline', 'Hors ligne : la synchronisation reprendra seule.');
    else this.setStatus('error', e instanceof Error ? e.message : 'Erreur de synchronisation.');
  }

  private setStatus(phase: SyncPhase, message: string): void {
    if (this.stopped) return;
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
