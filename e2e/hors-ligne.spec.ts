import { expect, isPhone, seed, seededLedger, test } from './helpers';

test('sans réseau : l’app s’ouvre quand même (service worker) et garde les comptes', async ({ page, context }) => {
  await seed(page, seededLedger({ adj: 41 }), { guardMs: 0 });
  await page.goto('/');
  // Wait until the service worker controls the page (all files are then cached).
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null;
  });
  if (isPhone(test.info())) await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
  else await page.keyboard.press('Space');
  await expect(page.locator('#count')).toHaveText('42');

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#count')).toHaveText('42');
  await expect(page.locator('.ar')).toHaveCSS('font-family', /Amiri Tasbih/);
  // The Arabic font really comes from the cache (not a fallback).
  expect(await page.evaluate(() => document.fonts.check('32px "Amiri Tasbih"', 'سبحان'))).toBe(true);
  await context.setOffline(false);
});
