/**
 * In-memory imitation of the few GitHub REST endpoints the gist sync uses
 * (GET /user, GET/POST /gists, GET/PATCH /gists/:id). Shared by the unit tests
 * (through `fetch`) and the end-to-end tests (through Playwright's routing).
 * It is a test double: the real API is only reached by the app itself.
 */

export interface FakeFile {
  filename: string;
  content: string;
}

export interface FakeGist {
  id: string;
  owner: string;
  description: string;
  public: boolean;
  created_at: string;
  files: Record<string, FakeFile>;
}

/** A forced answer: a status, with headers if needed (Retry-After, rate-limit…). */
export interface FakeFailure {
  status: number;
  headers?: Record<string, string>;
  message?: string;
}

export interface FakeResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface Call {
  method: string;
  path: string;
  body: string | null;
}

export class FakeGitHub {
  readonly gists = new Map<string, FakeGist>();
  readonly calls: Call[] = [];
  /** Answers the next calls with this status (then back to normal). */
  failWith: (number | FakeFailure)[] = [];
  /** Simulates a network failure (fetch rejects). */
  offline = false;
  private nextId = 1;
  /** Creation times go up by one second per gist, like on GitHub. */
  private clock = Date.UTC(2026, 0, 1);
  private readonly tokens = new Map<string, { login: string; scopes: string | null }>();

  addToken(token: string, login: string, scopes: string | null = 'gist'): this {
    this.tokens.set(token, { login, scopes });
    return this;
  }

  /** A gist made directly (as another device, or by hand on github.com, would). */
  createGist(owner: string, description: string, files: Record<string, string>): FakeGist {
    const id = `g${this.nextId++}`;
    this.clock += 1_000;
    const gist: FakeGist = { id, owner, description, public: false, created_at: new Date(this.clock).toISOString(), files: {} };
    for (const [name, content] of Object.entries(files)) gist.files[name] = { filename: name, content };
    this.gists.set(id, gist);
    return gist;
  }

  gistsOf(login: string): FakeGist[] {
    return [...this.gists.values()].filter((g) => g.owner === login);
  }

  /** File contents of a gist, parsed. */
  deviceFiles(gistId: string): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [name, f] of Object.entries(this.gists.get(gistId)?.files ?? {})) {
      if (name.endsWith('.json')) out[name] = JSON.parse(f.content);
    }
    return out;
  }

  handle(method: string, url: string, headers: Record<string, string>, body: string | null): FakeResponse {
    const u = new URL(url);
    const path = u.pathname;
    this.calls.push({ method, path: path + u.search, body });
    const forced = this.failWith.shift();
    if (forced !== undefined) {
      const f = typeof forced === 'number' ? { status: forced } : forced;
      return json(f.status, { message: f.message ?? 'forced' }, f.headers ?? {});
    }

    const auth = Object.entries(headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1] ?? '';
    const user = this.tokens.get(auth.replace(/^Bearer\s+/i, ''));
    if (!user) return json(401, { message: 'Bad credentials' });
    const scopeHeader: Record<string, string> = user.scopes === null ? {} : { 'x-oauth-scopes': user.scopes };

    if (method === 'GET' && path === '/user') return json(200, { login: user.login }, scopeHeader);

    if (method === 'GET' && path === '/gists') {
      const perPage = Number(u.searchParams.get('per_page') ?? 30);
      const page = Number(u.searchParams.get('page') ?? 1);
      const list = this.gistsOf(user.login)
        .slice((page - 1) * perPage, page * perPage)
        .map((g) => ({ ...this.view(g, false) }));
      return json(200, list);
    }

    if (method === 'POST' && path === '/gists') {
      const req = JSON.parse(body ?? '{}') as { description?: string; public?: boolean; files?: Record<string, { content: string }> };
      const files: Record<string, string> = {};
      for (const [name, f] of Object.entries(req.files ?? {})) files[name] = f.content;
      const gist = this.createGist(user.login, req.description ?? '', files);
      gist.public = !!req.public;
      return json(201, this.view(gist, true));
    }

    const m = /^\/gists\/([^/]+)$/.exec(path);
    if (m) {
      const gist = this.gists.get(m[1]!);
      if (!gist || gist.owner !== user.login) return json(404, { message: 'Not Found' });
      if (method === 'GET') return json(200, this.view(gist, true));
      if (method === 'PATCH') {
        const req = JSON.parse(body ?? '{}') as { files?: Record<string, { content: string } | null> };
        for (const [name, f] of Object.entries(req.files ?? {})) {
          if (f === null) delete gist.files[name];
          else gist.files[name] = { filename: name, content: f.content };
        }
        return json(200, this.view(gist, true));
      }
    }
    return json(404, { message: 'Not Found' });
  }

  /** A `fetch` for unit tests. */
  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (this.offline) throw new TypeError('Failed to fetch');
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const r = this.handle(init?.method ?? 'GET', url, headers, typeof init?.body === 'string' ? init.body : null);
    return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: r.headers });
  };

  private view(g: FakeGist, withContent: boolean) {
    const files: Record<string, unknown> = {};
    for (const [name, f] of Object.entries(g.files)) {
      files[name] = withContent
        ? { filename: name, size: f.content.length, truncated: false, content: f.content, raw_url: `https://gist.githubusercontent.com/${g.owner}/${g.id}/raw/${name}` }
        : { filename: name, size: f.content.length, raw_url: `https://gist.githubusercontent.com/${g.owner}/${g.id}/raw/${name}` };
    }
    return { id: g.id, description: g.description, public: g.public, created_at: g.created_at, files };
  }
}

function json(status: number, data: unknown, headers: Record<string, string> = {}): FakeResponse {
  return { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers }, body: JSON.stringify(data) };
}
