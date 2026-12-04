import { expect, seed, seededLedger, test } from './helpers';

const VERSION_KEY = 'tasbih.v1.version';

test('numéro de version : affiché dans Réglages, et annoncé au premier lancement d’une nouvelle version', async ({ page }) => {
  await seed(page, seededLedger({ adj: 5 }));
  await page.goto('/');
  await expect(page.locator('#goal-text')).toBeVisible();
  const version = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null') as string, VERSION_KEY);
  expect(version).toMatch(/^1\.\d+$/);

  // As if this device had last opened an older version: the update is announced, with its number.
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify('1.0-ancienne')), VERSION_KEY);
  await page.reload();
  await expect(page.locator('.toast')).toHaveText(new RegExp(`^Tasbih est à jour\\s: version ${version.replace('.', '\\.')}\\.$`));

  await page.locator('#settings-btn').click();
  await expect(page.locator('#app-version')).toHaveText(new RegExp(`^Version ${version.replace('.', '\\.')} du \\d{1,2} \\S+ \\d{4} \\([0-9a-f]{7}\\)$`));

  // The service worker knows which version it holds: an update arriving while the app is
  // open is announced with its number (« Nouvelle version 1.13 installée »).
  const held = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return new Promise<string>((resolve) => {
      navigator.serviceWorker.addEventListener('message', (e) => resolve((e.data as { app: string }).app), { once: true });
      reg.active!.postMessage('version');
    });
  });
  expect(held).toBe(version);

  // Opened again: same version, nothing said.
  await page.reload();
  await expect(page.locator('#goal-text')).toBeVisible();
  await page.waitForTimeout(600);
  await expect(page.locator('.toast')).not.toContainText('est à jour');
});
