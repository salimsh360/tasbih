import { expect, isPhone, seed, seededLedger, test } from './helpers';

/**
 * iOS zooms the page on two quick taps wherever touch-action allows it, and when a text field
 * under 16 px gets the focus. Neither can be reproduced outside a real iPhone, so the rules
 * that prevent them are checked here.
 */
test('jamais de zoom par double-tap, ni en touchant un champ (iPhone)', async ({ page }) => {
  test.skip(!isPhone(test.info()), 'iPhone');
  await seed(page, seededLedger({ adj: 74 }));
  await page.goto('/');
  const touchAction = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).touchAction);
  // Counting zone: no gesture at all. Everything else (top bar, screen edges): no double-tap zoom.
  expect(await touchAction('html')).toBe('manipulation');
  expect(await touchAction('#tap')).toBe('none');
  // Sheets scroll on their own (their touch-action does not come from the page): same rule.
  await page.locator('#settings-btn').click();
  await page.locator('#open-backup').click();
  expect(await touchAction('dialog.sheet .sheet-body')).toBe('manipulation');
  // Text fields of at least 16 px: iOS does not zoom when they get the focus.
  const sizes = await page.locator('dialog.sheet').locator('input:not([type=range]):not([type=checkbox]):not([type=file]), textarea').evaluateAll((els) =>
    els.map((el) => parseFloat(getComputedStyle(el).fontSize)),
  );
  expect(sizes.length).toBeGreaterThan(0);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
});
