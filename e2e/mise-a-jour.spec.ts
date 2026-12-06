import { expect, isPhone, ready, seed, seededLedger, test } from './helpers';

/**
 * A new version handed over by the service worker (simulated: the update itself needs two
 * deployments). On iPhone an installed app stays in memory: the new version must start by
 * itself, without « fermer et rouvrir ».
 */
async function newVersionArrives(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => (globalThis as unknown as { tasbih: { onUpdateReady(v: string): void } }).tasbih.onUpdateReady('9.99'));
}

async function setVisibility(page: import('@playwright/test').Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

test('nouvelle version juste après l’ouverture, rien compté : elle démarre tout de suite', async ({ page }) => {
  await seed(page, seededLedger({ adj: 7 }), { guardMs: 0 });
  await page.goto('/');
  await ready(page);
  await page.evaluate(() => ((globalThis as unknown as { marker: number }).marker = 1));
  const reloaded = page.waitForEvent('load');
  await newVersionArrives(page);
  await reloaded;
  expect(await page.evaluate(() => (globalThis as unknown as { marker?: number }).marker)).toBeUndefined();
});

test('nouvelle version pendant le comptage : annoncée, puis elle démarre au retour dans l’app (sans perte)', async ({ page }) => {
  await seed(page, seededLedger({ adj: 7 }), { guardMs: 0 });
  await page.goto('/');
  await ready(page);
  if (isPhone(test.info())) await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
  else await page.keyboard.press('Space');
  await expect(page.locator('#count')).toHaveText('1');
  await page.evaluate(() => ((globalThis as unknown as { marker: number }).marker = 1));
  await newVersionArrives(page);
  await expect(page.locator('.toast')).toContainText('Nouvelle version 9.99 prête');
  // Still counting on the same page: nothing restarts under the finger.
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (globalThis as unknown as { marker?: number }).marker)).toBe(1);

  // The person leaves the app and comes back: the new version starts, the tasbih is kept.
  await setVisibility(page, 'hidden');
  const reloaded = page.waitForEvent('load');
  await setVisibility(page, 'visible');
  await reloaded;
  expect(await page.evaluate(() => (globalThis as unknown as { marker?: number }).marker)).toBeUndefined();
  await expect(page.locator('#count')).toHaveText('1');
});
