import type { BrowserContext, Page } from '@playwright/test';
import { FakeGitHub } from '../tests/support/fake-github';
import { expect, isPhone, newDevice, ready, seed, seededLedger, test, totalLine } from './helpers';

const TOKEN = 'ghp_' + 'A'.repeat(36);

// Playwright's route() does not see the requests of a page controlled by a service worker in
// WebKit (they would reach the real api.github.com). The offline copy is tested elsewhere.
test.use({ serviceWorkers: 'block' });

/** The browser's requests to api.github.com are answered by the in-memory GitHub (CORS included). */
async function routeGitHub(ctx: BrowserContext, gh: FakeGitHub): Promise<void> {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'Authorization, Content-Type, Accept, X-GitHub-Api-Version',
    'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
    'access-control-expose-headers': 'x-oauth-scopes, x-ratelimit-remaining',
  };
  await ctx.route('https://api.github.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const headers = await req.allHeaders();
    const auth = (await req.headerValue('authorization')) ?? headers.authorization;
    if (!auth) console.log(`[route] ${req.method()} ${req.url()} sans en-tête Authorization ; en-têtes vus : ${Object.keys(headers).join(', ')}`);
    const r = gh.handle(req.method(), req.url(), auth ? { ...headers, authorization: auth } : headers, req.postData());
    return route.fulfill({ status: r.status, headers: { ...r.headers, ...cors }, body: r.body });
  });
}

/** A touch on the phone, the Enter key on the PC. */
async function count(page: Page, n: number, gapMs = 0): Promise<void> {
  await ready(page);
  for (let i = 0; i < n; i++) {
    if (isPhone(test.info())) await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
    else await page.keyboard.press('Enter');
    if (gapMs) await page.waitForTimeout(gapMs);
  }
}

async function connect(page: Page, token: string): Promise<void> {
  await page.locator('#gist-token').fill(token);
  await page.locator('#gist-connect').click();
}

test('synchronisation GitHub : deux appareils, un seul total, sans perte', async ({ page, context, browser, consoleErrors }) => {
  const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test');
  await routeGitHub(context, gh);
  await seed(page, seededLedger({ adj: 300 }), { guardMs: 0 });

  // First device: connect from the settings.
  await page.goto('/');
  await page.locator('#settings-btn').click();
  await page.locator('#open-sync').click();
  await connect(page, TOKEN);
  await expect(page.locator('dialog.sheet .notice[data-phase="ok"]')).toContainText('Synchronisé');
  await expect(page.locator('.sync-dot')).toHaveAttribute('data-phase', 'ok');
  expect(gh.gistsOf('utilisateur-test')).toHaveLength(1);

  // Second device, brand new: "Synchroniser" from the welcome screen finds the counts.
  const other = await newDevice(browser, test.info(), consoleErrors, { serviceWorkers: 'block' });
  await routeGitHub(other, gh);
  const p2 = await other.newPage();
  await p2.goto('/');
  await p2.locator('dialog.sheet').getByRole('button', { name: 'Synchroniser' }).click();
  await connect(p2, TOKEN);
  await expect(p2.locator('dialog.sheet .notice[data-phase="ok"]')).toContainText('Synchronisé');
  await p2.locator('dialog.sheet button[aria-label="Fermer"]').click();
  await expect(p2.locator('#goal-text')).toHaveText(totalLine(300));
  await expect(p2.locator('#dhikr-btn')).toContainText('Subḥāna-llāh');
  expect(gh.gistsOf('utilisateur-test')).toHaveLength(1);

  // Both count, then synchronise.
  // (The new device keeps the default protection against double touches: 150 ms.)
  await count(p2, 5, 200);
  await expect(p2.locator('#goal-text')).toHaveText(totalLine(305));
  await page.locator('dialog.sheet button[aria-label="Fermer"]').click();
  await count(page, 2);
  await expect(page.locator('#goal-text')).toHaveText(totalLine(302));

  for (const p of [p2, page, p2]) {
    await p.locator('#settings-btn').click();
    await p.locator('#open-sync').click();
    await p.locator('#sync-now').click();
    await expect(p.locator('dialog.sheet .notice[data-phase="ok"]')).toBeVisible();
    await p.locator('dialog.sheet button[aria-label="Fermer"]').click();
  }
  await expect(page.locator('#goal-text')).toHaveText(totalLine(307));
  await expect(p2.locator('#goal-text')).toHaveText(totalLine(307));
  const gist = gh.gistsOf('utilisateur-test')[0]!;
  expect(Object.keys(gist.files).filter((f) => /^tasbih-[0-9a-z]+\.json$/.test(f))).toHaveLength(2);
  await other.close();
});

test('jeton refusé : message clair, rien n’est enregistré', async ({ page, context }) => {
  const gh = new FakeGitHub().addToken(TOKEN, 'utilisateur-test');
  await routeGitHub(context, gh);
  await seed(page, seededLedger());
  await page.goto('/');
  await page.locator('#settings-btn').click();
  await page.locator('#open-sync').click();
  await connect(page, 'ghp_' + 'B'.repeat(36));
  await expect(page.locator('dialog.sheet [role="alert"]')).toContainText('Jeton refusé');
  expect(await page.evaluate(() => localStorage.getItem('tasbih.v1.sync.gist'))).toBeNull();
  expect(gh.gists.size).toBe(0);
});
