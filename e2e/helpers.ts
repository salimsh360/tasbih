/**
 * Test helpers: a test fixture that fails on any console error (CSP, Trusted Types,
 * uncaught exception), and a way to start the app with a known history.
 */
import { expect, test as base, type Browser, type BrowserContext, type BrowserContextOptions, type Page, type TestInfo } from '@playwright/test';

export const KEYS = {
  ledger: 'tasbih.v1.ledger',
  settings: 'tasbih.v1.settings',
  replica: 'tasbih.v1.replica',
} as const;

/** Chromium logs refused GitHub calls (bad token, rate limit): expected in the sync tests, not an app error. */
function expectedNetworkError(text: string, url: string): boolean {
  return text.startsWith('Failed to load resource') && url.startsWith('https://api.github.com/');
}

/**
 * Chromium's notices when a page in a cross-origin frame (the claude.ai version) opens a
 * dialog without a user gesture yet: the browser just skips the focus. Expected, harmless.
 */
const FRAME_NOTICES = [
  /^Blocked autofocusing on a (<dialog> element|form control) in a cross-origin subframe\.$/,
  /^Permissions policy violation: focus-without-user-activation/,
];

/** Every CSP refusal also logs its details (directive, source, line, start of the content). */
async function reportCspDetails(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`CSP refus : ${e.effectiveDirective} · ${e.blockedURI || '-'} · ${e.sourceFile || '-'}:${e.lineNumber}:${e.columnNumber} · « ${e.sample} »`);
    });
  });
}

/**
 * WebKit, when the page restarts on a new version while the browser itself was checking the
 * service worker file: the check is cancelled (reported as an error). Harmless, and only sw.js.
 */
const CANCELLED_SW_CHECK = /^(exception : )?(Fetch API cannot load )?\S*\/sw\.js due to access control checks\.$/;

function expected(text: string, url: string): boolean {
  return expectedNetworkError(text, url) || FRAME_NOTICES.some((re) => re.test(text)) || CANCELLED_SW_CHECK.test(text);
}

export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      await reportCspDetails(page);
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error' && !expected(m.text(), m.location().url)) errors.push(m.text());
      });
      page.on('pageerror', (e) => {
        if (!expected(`exception : ${e.message}`, '')) errors.push(`exception : ${e.message}`);
      });
      await use(errors);
      expect(errors, 'erreurs dans la console').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/**
 * The app is built once this window holds its device id (Web Locks: a few milliseconds after
 * the page load). Locator actions wait by themselves; raw keyboard input does not, so the
 * keyboard tests wait for this first (a person cannot type that fast anyway).
 */
export async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'tasbih' in globalThis);
}

/** The phone projects (Chromium emulation, and WebKit — Safari's engine — in CI) are named "iphone…". */
export function isPhone(info: TestInfo): boolean {
  return info.project.name.startsWith('iphone');
}
export function isWebKit(info: TestInfo): boolean {
  return info.project.name.endsWith('-webkit');
}

export interface SeedDay {
  day: string;
  n: number;
  /** Active minutes that day (for the pace). */
  minutes?: number;
}

export interface SeedOptions {
  id?: string;
  ar?: string;
  tr?: string;
  fr?: string;
  cycle?: number;
  goal?: number;
  deadline?: string | null;
  daily?: number;
  days?: SeedDay[];
  /** Taps not tied to a day (manual correction). */
  adj?: number;
  /** Device that wrote the history. */
  replica?: string;
  label?: string;
}

/** A ledger in the stored format (v1), written by another device. */
export function seededLedger(o: SeedOptions = {}) {
  const id = o.id ?? 'subhanallah';
  const replica = o.replica ?? 'autreappareil';
  const days: Record<string, [number, number, number]> = {};
  const hours = Array<number>(24).fill(0);
  for (const d of o.days ?? []) {
    const minutes = d.minutes ?? d.n / 50;
    days[d.day] = [d.n, Math.round(minutes * 60_000), Math.max(0, d.n - 1)];
    hours[6] = (hours[6] ?? 0) + Math.round(d.n * 0.6);
    hours[21] = (hours[21] ?? 0) + d.n - Math.round(d.n * 0.6);
  }
  return {
    v: 1,
    dhikrs: {
      [id]: {
        id,
        ar: o.ar ?? 'سُبْحَانَ اللَّهِ',
        tr: o.tr ?? 'Subḥāna-llāh',
        fr: o.fr ?? 'Gloire à Allah',
        cycle: o.cycle ?? 33,
        goal: o.goal ?? 70_000,
        deadline: o.deadline ?? null,
        daily: o.daily ?? 0,
        order: 0,
        epoch: 'debut1',
        past: [],
        deleted: false,
        ts: 1_700_000_000_000,
        by: replica,
      },
    },
    replicas: {
      [replica]: {
        seq: 10,
        ts: 1_700_000_000_000,
        label: o.label ?? 'iPhone',
        hours,
        counters: { [`${id}@debut1`]: { adj: o.adj ?? 0, days } },
      },
    },
  };
}

/** Starts the app with this ledger (only on the first load: a reload keeps what the app saved). */
export async function seed(page: Page, ledger: unknown, settings: Record<string, unknown> = {}): Promise<void> {
  await page.addInitScript(
    ([keys, l, s]) => {
      if (localStorage.getItem(keys.ledger) === null) {
        localStorage.setItem(keys.ledger, l);
        localStorage.setItem(keys.settings, s);
      }
    },
    [KEYS, JSON.stringify(ledger), JSON.stringify({ onboarded: true, ...settings })] as const,
  );
}

/** Consecutive days ending the day before `today` (YYYY-MM-DD), oldest first. */
export function pastDays(today: string, values: number[]): SeedDay[] {
  const t = Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)));
  return values.map((n, i) => {
    const d = new Date(t - (values.length - i) * 86_400_000);
    return { day: d.toISOString().slice(0, 10), n };
  });
}

/**
 * The total as shown under the ring, in the goal line ("18 741 / 70 000 · …", "Objectif
 * atteint : 100 / 100" or "Total 120"). The big number is the séance counter (↺ resets it).
 */
export function totalLine(n: number): RegExp {
  const digits = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\\s');
  return new RegExp(`^(?:Total\\s|Objectif atteint\\s:\\s)?${digits}(?:\\s/|$)`);
}

/** Reads the app state exposed for tests. */
export async function state(page: Page): Promise<{ total: number; todayDone: number; active: string | null }> {
  return page.evaluate(() => (globalThis as unknown as { tasbih: { debugState(): { total: number; todayDone: number; active: string | null } } }).tasbih.debugState());
}

/** A second device of the same kind as the test's project (another phone, another PC). */
export async function newDevice(browser: Browser, info: TestInfo, errors: string[], extra: BrowserContextOptions = {}): Promise<BrowserContext> {
  const u = info.project.use;
  const context = await browser.newContext({
    baseURL: u.baseURL,
    viewport: u.viewport,
    deviceScaleFactor: u.deviceScaleFactor,
    isMobile: u.isMobile,
    hasTouch: u.hasTouch,
    userAgent: u.userAgent,
    locale: u.locale,
    timezoneId: u.timezoneId,
    ...extra,
  });
  await reportCspDetails(context);
  // Errors on the other device fail the test too.
  context.on('page', (p) => {
    p.on('console', (m) => {
      if (m.type() === 'error' && !expected(m.text(), m.location().url)) errors.push(`(autre appareil) ${m.text()}`);
    });
    p.on('pageerror', (e) => errors.push(`(autre appareil) exception : ${e.message}`));
  });
  return context;
}
