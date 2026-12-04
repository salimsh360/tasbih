import { readFileSync } from 'node:fs';
import { expect, isPhone, isWebKit, newDevice, seed, seededLedger, state, test, totalLine } from './helpers';

test('code de transfert : copier sur un appareil, fusionner sur un autre (deux fois sans doublon)', async ({ browser, page, context, consoleErrors }) => {
  const webkit = isWebKit(test.info());
  if (webkit) {
    // WebKit without a screen cannot grant the clipboard: record what the app puts in it.
    await page.addInitScript(() => {
      navigator.clipboard.write = async (items: ClipboardItem[]) => {
        const text = await (await items[0]!.getType('text/plain')).text();
        (window as unknown as { copied?: string }).copied = text;
      };
    });
  } else {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  await seed(page, seededLedger({ adj: 2_500 }));
  await page.goto('/');
  await page.locator('#settings-btn').click();
  await page.locator('#open-backup').click();
  await page.locator('#copy-code').click();
  await expect(page.locator('dialog.sheet .notice')).toContainText('Code copié');
  const code = webkit
    ? await page.evaluate(() => (window as unknown as { copied?: string }).copied ?? '')
    : await page.evaluate(() => navigator.clipboard.readText());
  expect(code).toMatch(/^TASBIH1\.[A-Za-z0-9_-]+$/);

  // A new device, from its welcome screen.
  const other = await newDevice(browser, test.info(), consoleErrors);
  const p2 = await other.newPage();
  await p2.goto('/');
  await p2.locator('dialog.sheet').getByRole('button', { name: 'Importer' }).click();
  await p2.locator('#paste-code').fill(code);
  await p2.locator('#merge-code').click();
  await expect(p2.locator('dialog.sheet .notice')).toContainText('Fusion faite');
  await p2.locator('#paste-code').fill(code);
  await p2.locator('#merge-code').click();
  await expect(p2.locator('dialog.sheet .notice')).toContainText('Déjà à jour');
  await p2.locator('dialog.sheet button[aria-label="Fermer"]').click();
  await expect(p2.locator('#goal-text')).toHaveText(totalLine(2_500));
  await expect(p2.locator('#dhikr-btn')).toContainText('Subḥāna-llāh');
  await other.close();
});

test('sauvegarde en fichier : exporter puis réimporter', async ({ page, consoleErrors }) => {
  test.skip(isPhone(test.info()), 'téléchargement de fichier sur PC');
  await seed(page, seededLedger({ adj: 777 }));
  await page.goto('/');
  await page.locator('#settings-btn').click();
  await page.locator('#open-backup').click();
  const download = page.waitForEvent('download');
  await page.locator('#export-btn').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^tasbih-sauvegarde-\d{4}-\d{2}-\d{2}\.json$/);
  const content = readFileSync(await file.path(), 'utf8');
  expect(JSON.parse(content)).toMatchObject({ app: 'tasbih', format: 1 });

  // Importing it on a fresh device.
  const context = await newDevice(page.context().browser()!, test.info(), consoleErrors);
  const p2 = await context.newPage();
  await p2.goto('/');
  await p2.locator('dialog.sheet').getByRole('button', { name: 'Importer' }).click();
  await p2.locator('#import-file').setInputFiles({ name: 'sauvegarde.json', mimeType: 'application/json', buffer: Buffer.from(content) });
  await expect(p2.locator('dialog.sheet .notice')).toContainText('Fusion faite');
  expect((await state(p2)).total).toBe(777);
  await context.close();
});
