import type { Page } from '@playwright/test';
import { expect, isPhone, seed, seededLedger, test, totalLine } from './helpers';

const replicaOf = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { tasbih: { debugState(): { replicaId: string } } }).tasbih.debugState().replicaId);

test('deux fenêtres de l’app sur le même appareil : chacune son identifiant, aucun tasbih perdu', async ({ page, context }) => {
  test.skip(isPhone(test.info()), 'deux fenêtres côte à côte : PC');
  await seed(page, seededLedger({ adj: 10 }), { guardMs: 0 });
  await page.goto('/');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(10));
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.locator('#goal-text')).toHaveText(totalLine(10));

  // Same browser storage, but never the same device id at the same time (Web Locks).
  const [a, b] = [await replicaOf(page), await replicaOf(second)];
  expect(a).toMatch(/^[0-9a-z]+$/);
  expect(b).toMatch(/^[0-9a-z]+$/);
  expect(b).not.toBe(a);

  // Counting in both windows, one after the other: every tasbih counts once.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Space');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(13));
  for (let i = 0; i < 2; i++) await second.keyboard.press('Space');
  await expect(second.locator('#goal-text')).toHaveText(totalLine(15));
  await expect(page.locator('#goal-text')).toHaveText(totalLine(15));

  // Reopened later (one window): still 15, nothing counted twice.
  await second.close();
  await page.reload();
  await expect(page.locator('#goal-text')).toHaveText(totalLine(15));
});
