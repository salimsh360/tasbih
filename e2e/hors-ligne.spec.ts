import { readFileSync } from 'node:fs';
import { expect, isPhone, isWebKit, seed, seededLedger, test, totalLine } from './helpers';

test('sans réseau : l’app s’ouvre quand même (service worker) et garde les comptes', async ({ page, context }) => {
  // Playwright's WebKit refuses every load once "offline" is simulated, even the ones the
  // service worker answers from its cache ("WebKit encountered an internal error"): a limit
  // of the test tool, not of Safari. Checked in Chromium (iPhone and PC sizes).
  test.skip(isWebKit(test.info()), 'hors-ligne simulé non pris en charge par WebKit dans Playwright');
  await seed(page, seededLedger({ adj: 41 }), { guardMs: 0 });
  await page.goto('/');
  // Wait until the service worker controls the page (all files are then cached).
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null;
  });
  if (isPhone(test.info())) await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
  else await page.keyboard.press('Space');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(42));

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#goal-text')).toHaveText(totalLine(42));
  await expect(page.locator('.ar')).toHaveCSS('font-family', /Amiri Tasbih/);
  // The Arabic font really comes from the cache (not a fallback).
  expect(await page.evaluate(() => document.fonts.check('32px "Amiri Tasbih"', 'سبحان'))).toBe(true);
  await context.setOffline(false);
});

test('un fichier ouvert directement (calendrier) n’est pas remplacé par l’app hors ligne', async ({ page }) => {
  // Playwright's WebKit does not report this kind of download; the service worker is the same code.
  test.skip(isWebKit(test.info()), 'téléchargement non signalé par WebKit dans Playwright');
  await seed(page, seededLedger({}), { guardMs: 0 });
  await page.goto('/');
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null;
  });
  const download = page.waitForEvent('download', { timeout: 5000 });
  await page.goto('/essai-rappel.ics').catch(() => undefined);
  const file = await download;
  expect(file.suggestedFilename()).toBe('essai-rappel.ics');
  const text = readFileSync(await file.path(), 'utf8');
  expect(text).toContain('RRULE:FREQ=DAILY');
  expect(text).toContain('BEGIN:VALARM');
});

test('le fichier de calendrier n’est pas gardé hors ligne pour rien (il s’ouvre par le réseau)', async ({ request }) => {
  const sw = await (await request.get('/sw.js')).text();
  expect(sw).toContain('index.html');
  expect(sw).not.toContain('essai-rappel.ics');
});
