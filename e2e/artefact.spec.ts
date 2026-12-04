import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './helpers';

/**
 * The claude.ai version is one HTML file shown in a sandboxed frame (scripts allowed,
 * no storage of its own). It must work there: count, and say where the data lives.
 */
// Chromium's notices when a cross-origin frame opens a dialog at load (no user gesture yet): expected, harmless.
const SANDBOX_NOTICES = [/^Blocked autofocusing on a <dialog> element in a cross-origin subframe\.$/, /^Permissions policy violation: focus-without-user-activation/];

test('version artefact (fichier unique) : fonctionne dans un cadre isolé sans stockage', async ({ page, consoleErrors }) => {
  const html = readFileSync(join(import.meta.dirname, '..', 'dist-artifact', 'index.html'), 'utf8');
  await page.setContent('<!doctype html><title>hôte</title><body style="margin:0"></body>');
  await page.evaluate((srcdoc) => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.style.cssText = 'border:0;width:100vw;height:100vh;display:block';
    f.srcdoc = srcdoc;
    document.body.append(f);
  }, html);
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
  // Only the expected sandbox notices, nothing else.
  const unexpected = consoleErrors.filter((e) => !SANDBOX_NOTICES.some((re) => re.test(e)));
  consoleErrors.length = 0;
  expect(unexpected).toEqual([]);
});
