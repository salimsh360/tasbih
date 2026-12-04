import { expect, isPhone, seed, seededLedger, test } from './helpers';
import type { Locator } from '@playwright/test';

/** Cards whose figure (its text, as drawn) goes past the card's inner edge. */
async function overflowingCards(cards: Locator): Promise<string[]> {
  return cards.evaluateAll((els) =>
    els
      .filter((card) => {
        const value = card.querySelector('.stat-value');
        if (!value) return false;
        const range = document.createRange();
        range.selectNodeContents(value);
        const text = range.getBoundingClientRect();
        const box = card.getBoundingClientRect();
        const pad = parseFloat(getComputedStyle(card).paddingRight) || 0;
        return text.right > box.right - pad + 0.5 || text.left < box.left - 0.5 || value.scrollWidth > value.clientWidth + 1;
      })
      .map((card) => card.textContent ?? ''),
  );
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-04T20:30:00+01:00') });
  // The case seen on PC: a first day of 82 tasbih, less than a minute of measured dhikr.
  await seed(page, seededLedger({ goal: 70_000, days: [{ day: '2026-12-04', n: 82, minutes: 0.3 }] }));
});

test('Progrès : chaque chiffre tient dans sa carte, même « < 1 min »', async ({ page }) => {
  await page.goto('/');
  await page.locator('#stats-btn').click();
  const sheet = page.locator('dialog.sheet');
  await expect(sheet.locator('.sheet-title')).toHaveText('Progrès');
  await expect(sheet.locator('.stat-value').filter({ hasText: /^<\s1\smin$/ })).toBeVisible();
  await expect(sheet.locator('.stat-value').filter({ hasText: /^82$/ }).first()).toBeVisible();
  expect(await overflowingCards(sheet.locator('.stat'))).toEqual([]);
});

test('PC : les cartes du panneau latéral ne débordent pas non plus', async ({ page }) => {
  test.skip(isPhone(test.info()), 'grand écran');
  await page.goto('/');
  const side = page.locator('#side');
  await expect(side.locator('.stat').first()).toBeVisible();
  expect(await overflowingCards(side.locator('.stat'))).toEqual([]);
});
