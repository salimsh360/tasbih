import type { Page } from '@playwright/test';
import { expect, isPhone, ready, seed, seededLedger, test, totalLine } from './helpers';

/** Animations running on an element (and its children: the digits of the counter, the beads). */
const running = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length);

async function count(page: Page, n: number): Promise<void> {
  await ready(page);
  for (let i = 0; i < n; i++) {
    if (isPhone(test.info())) await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
    else await page.keyboard.press('Space');
  }
}

test.describe('animations', () => {
  test('ouverture : le chapelet se forme perle après perle ; chaque tasbih fait rouler les chiffres', async ({ page }) => {
    await seed(page, seededLedger({ adj: 20 }), { guardMs: 0 });
    await page.goto('/');
    expect(await running(page, '.ring .beads')).toBeGreaterThan(0);
    await expect(page.locator('.ring .b')).toHaveCount(33);
    await count(page, 1);
    // The counter is still the plain number for screen readers and the page…
    await expect(page.locator('#count')).toHaveText('1');
    // …and its digit rolls into place.
    await expect(page.locator('#count .digit')).toHaveCount(1);
    expect(await running(page, '#count')).toBeGreaterThan(0);
    await count(page, 9);
    await expect(page.locator('#count')).toHaveText('10');
    await expect(page.locator('#count .digit')).toHaveCount(2);
  });

  test('ouverture d’un panneau et remise à 0 : animées, et l’état final est le bon', async ({ page }) => {
    await seed(page, seededLedger({ adj: 20 }), { guardMs: 0 });
    await page.goto('/');
    await page.locator('#settings-btn').click();
    // The sheet rises: an animation is running…
    expect(await running(page, 'dialog.sheet .sheet-inner')).toBeGreaterThan(0);
    // …and it lands fully visible, in place.
    await expect(page.locator('dialog.sheet .sheet-inner')).toHaveCSS('opacity', '1');
    await expect(page.locator('dialog.sheet .sheet-inner')).toHaveCSS('transform', 'none');
    await expect(page.locator('dialog.sheet .sheet-body > *').last()).toHaveCSS('opacity', '1');
    await page.locator('dialog.sheet button[aria-label="Fermer"]').click();

    await count(page, 5);
    await expect(page.locator('#count')).toHaveText('5');
    await page.locator('#seance-btn').click();
    // The final state is there at once (0, no bead lit); the animation only adds motion.
    await expect(page.locator('#count')).toHaveText('0');
    await expect(page.locator('.ring .b.on')).toHaveCount(0);
    expect(await running(page, '#count')).toBeGreaterThan(0);
    await expect(page.locator('#goal-text')).toHaveText(totalLine(25));
  });

  test.describe('avec « Réduire les animations »', () => {
    test.use({ reducedMotion: 'reduce' });
    test('rien ne bouge, tout est visible tout de suite', async ({ page }) => {
      await seed(page, seededLedger({ adj: 20 }), { guardMs: 0 });
      await page.goto('/');
      await page.locator('#settings-btn').click();
      await expect(page.locator('dialog.sheet .sheet-body > *').last()).toHaveCSS('opacity', '1');
      await page.locator('dialog.sheet button[aria-label="Fermer"]').click();
      expect(await running(page, '.ring .beads')).toBe(0);
      await count(page, 3);
      await expect(page.locator('#count')).toHaveText('3');
      await expect(page.locator('#count .digit')).toHaveCount(0);
      await page.locator('#seance-btn').click();
      await expect(page.locator('#count')).toHaveText('0');
      expect(await running(page, '#count')).toBe(0);
    });
  });
});
