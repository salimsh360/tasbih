import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Ledger } from '../src/core/ledger';
import { totalOf } from '../src/core/ledger';
import { expect, seededLedger, test, totalLine } from './helpers';

/**
 * The claude.ai version is one HTML file shown in a sandboxed frame (scripts allowed,
 * no storage of its own). It must work there: count, and say where the data lives.
 */

const ARTIFACT = join(import.meta.dirname, '..', 'dist-artifact', 'index.html');

/** Shows the page the way claude.ai does: a sandboxed frame (scripts only, no storage of its own). */
async function openInFrame(page: Page, html: string): Promise<void> {
  await page.setContent('<!doctype html><title>hôte</title><body style="margin:0"></body>');
  await page.evaluate((srcdoc) => {
    document.querySelector('iframe')?.remove();
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.style.cssText = 'border:0;width:100vw;height:100vh;display:block';
    f.srcdoc = srcdoc;
    document.body.append(f);
  }, html);
}

/**
 * A stand-in for claude.ai's runtime (`claude.use`), following its contract: `user.id()`,
 * `db.collection(path).doc(id).set()` and `onSnapshot()`, `downloads.save()`. The frame reports
 * every write and saved file to the test page (postMessage), and starts from `docs`.
 */
function withClaudeRuntime(html: string, docs: Record<string, unknown>, answerMs = 50): string {
  const runtime = `<script>(() => {
    const docs = new Map(Object.entries(${JSON.stringify(docs).replace(/</g, '\\u003c')}));
    const listeners = new Set();
    const snap = (path) => ({
      docs: [...docs].filter(([k]) => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/'))
        .map(([k, v]) => ({ id: k.slice(path.length + 1), exists: true, data: () => v })),
      metadata: { fromCache: false, hasPendingWrites: false },
    });
    const db = { collection: (path) => ({
      doc: (id) => ({
        set: async (data) => {
          docs.set(path + '/' + id, JSON.parse(JSON.stringify(data)));
          parent.postMessage({ kind: 'db', path: path + '/' + id, data }, '*');
          for (const l of listeners) if (l.path === path) l.next(snap(path));
        },
        delete: async () => {},
      }),
      onSnapshot: (next) => {
        const l = { path, next };
        listeners.add(l);
        setTimeout(() => next(snap(path)), ${answerMs});
        return () => listeners.delete(l);
      },
    }) };
    const downloads = { save: async (r) => { parent.postMessage({ kind: 'download', filename: r.filename, data: r.data }, '*'); return { status: 'saved' }; } };
    const user = { id: async () => 'u1' };
    window.claude = { use: async (name) => ({ db, user, downloads })[name] ?? null };
  })();</script>`;
  return html.replace('<head>', `<head>${runtime}`);
}

interface FrameMessage {
  kind: 'db' | 'download';
  path?: string;
  data: unknown;
  filename?: string;
}

async function collectMessages(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { messages: unknown[] };
    w.messages = [];
    addEventListener('message', (e) => w.messages.push(e.data));
  });
}

const messages = (page: Page) => page.evaluate(() => (window as unknown as { messages: FrameMessage[] }).messages);

test('version artefact (fichier unique) : fonctionne dans un cadre isolé sans stockage', async ({ page }) => {
  const html = readFileSync(ARTIFACT, 'utf8');
  await openInFrame(page, html);
  const app = page.frameLocator('iframe');
  await expect(app.locator('dialog.sheet .sheet-title')).toHaveText('Bienvenue');
  await app.locator('#start-btn').click();
  for (let i = 0; i < 3; i++) {
    await app.locator('#tap').click({ position: { x: 150, y: 420 } });
    await page.waitForTimeout(200);
  }
  await expect(app.locator('#count')).toHaveText('3');
  // The Arabic font is embedded in the file.
  await expect(app.locator('.ar')).toHaveCSS('font-family', /Amiri Tasbih/);
  // No account here: the app says so instead of pretending to sync.
  await app.locator('#settings-btn').click();
  await app.locator('#open-sync').click();
  await expect(app.locator('dialog.sheet .notice')).toContainText('indisponible');
});

test('version artefact avec le compte Claude : les tasbih sont enregistrés, retrouvés sur un autre appareil, et exportables', async ({ page }) => {
  test.setTimeout(45_000);
  const html = readFileSync(ARTIFACT, 'utf8');
  await openInFrame(page, withClaudeRuntime(html, {}));
  await collectMessages(page);
  const app = page.frameLocator('iframe');
  await app.locator('#start-btn').click();
  for (let i = 0; i < 4; i++) {
    await app.locator('#tap').click({ position: { x: 150, y: 420 } });
    await page.waitForTimeout(200);
  }
  await expect(app.locator('#count')).toHaveText('4');

  // Written in the viewer's private subtree, one document for this device (within the 5 s rhythm).
  const stored = (m: FrameMessage | undefined) => {
    if (!m) return -1;
    const ledger = JSON.parse((m.data as { ledger: string }).ledger) as Ledger;
    return totalOf(ledger, Object.keys(ledger.dhikrs)[0] ?? '');
  };
  await expect.poll(async () => stored((await messages(page)).filter((m) => m.kind === 'db').at(-1)), { timeout: 10_000 }).toBe(4);
  const writes = (await messages(page)).filter((m) => m.kind === 'db');
  const last = writes.at(-1)!;
  expect(last.path).toMatch(/^data\/users\/u1\/device-[0-9a-z]+$/);
  expect(new Set(writes.map((w) => w.path)).size).toBe(1);

  // Another device of the same account finds the counts (no welcome screen to fill in).
  await openInFrame(page, withClaudeRuntime(html, { [last.path!]: last.data }));
  await collectMessages(page);
  await expect(app.locator('#goal-text')).toHaveText(totalLine(4));
  await expect(app.locator('#dhikr-btn')).toContainText('Subḥāna-llāh');

  // Backup file through claude.ai's save (the page cannot download by itself there).
  await expect(app.locator('dialog.sheet')).toBeHidden();
  await app.locator('#settings-btn').click();
  await app.locator('#open-backup').click();
  await app.locator('#export-btn').click();
  await expect(app.locator('dialog.sheet .notice')).toContainText('Sauvegarde enregistrée');
  const saved = (await messages(page)).find((m) => m.kind === 'download')!;
  expect(saved.filename).toMatch(/^tasbih-sauvegarde-\d{4}-\d{2}-\d{2}\.json$/);
  expect(JSON.parse(saved.data as string)).toMatchObject({ app: 'tasbih', format: 1 });
});

test('artefact sur un nouvel appareil : l’accueil attend les compteurs du compte (pas de deuxième copie du dhikr)', async ({ page }) => {
  const html = readFileSync(ARTIFACT, 'utf8');
  const fromIphone = {
    app: 'tasbih',
    format: 1,
    device: 'iPhone',
    updatedAt: '2026-12-04T08:00:00.000Z',
    ledger: JSON.stringify(seededLedger({ adj: 120 })),
  };
  // claude.ai takes its time to answer (slow network).
  await openInFrame(page, withClaudeRuntime(html, { 'data/users/u1/device-autreappareil': fromIphone }, 2_500));
  const app = page.frameLocator('iframe');
  await expect(app.locator('.hint')).toHaveText('Chargement de tes compteurs depuis claude.ai…');
  await expect(app.locator('dialog.sheet')).toBeHidden();

  // The account's counts arrive: no welcome to fill in, the same dhikr and total, plus the defaults.
  await expect(app.locator('#goal-text')).toHaveText(totalLine(120));
  await expect(app.locator('#dhikr-btn')).toContainText('Subḥāna-llāh');
  await expect(app.locator('dialog.sheet')).toBeHidden();
  await app.locator('#dhikr-btn').click();
  await expect(app.locator('.dhikr-item')).toHaveCount(4);
});
