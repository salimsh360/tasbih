import type { Page, TestInfo } from '@playwright/test';
import { expect, isPhone, ready, seed, seededLedger, state, test, totalLine } from './helpers';

const FAST = { guardMs: 0 };

/** One tasbih the way each device does it: a touch on the iPhone, the Space bar on the PC. */
async function count(page: Page, info: TestInfo, n = 1): Promise<void> {
  await ready(page);
  for (let i = 0; i < n; i++) {
    if (isPhone(info)) await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
    else await page.keyboard.press('Space');
  }
}

test('istighfar, takbir et taḥmīd sont là d’office, une seule fois, sans toucher au dhikr en cours', async ({ page }) => {
  await seed(page, seededLedger({ adj: 41 }), FAST);
  await page.goto('/');
  await expect(page.locator('.toast')).toContainText('Istighfar, takbir et taḥmīd sont prêts dans « Mes dhikr ».');
  // The message uses the screen's width (not half of it), and « » stays with its word
  // (checked on the layout, whatever the font: CI's is much wider).
  const layout = await page.locator('.toast').evaluate((el) => {
    const text = el.firstChild as Text;
    const top = (i: number) => {
      const r = document.createRange();
      r.setStart(text, i);
      r.setEnd(text, i + 1);
      return Math.round(r.getBoundingClientRect().top);
    };
    const close = text.data.lastIndexOf('»');
    return { width: el.getBoundingClientRect().width, sameLine: top(close) === top(close - 2) };
  });
  expect(layout.sameLine).toBe(true);
  if (isPhone(test.info())) expect(layout.width).toBeGreaterThan(page.viewportSize()!.width * 0.6);
  await expect(page.locator('#dhikr-btn')).toContainText('Subḥāna-llāh');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(41));

  await page.locator('#dhikr-btn').click();
  const items = page.locator('.dhikr-item');
  await expect(items).toHaveCount(4);
  await expect(items.nth(0)).toContainText('Subḥāna-llāh');
  await expect(items.nth(1)).toContainText('Al-ḥamdu li-llāh');
  await expect(items.nth(2)).toContainText('Allāhu akbar');
  await expect(items.nth(3)).toContainText('Astaghfiru-llāh');

  // Opened again: nothing added twice, no message again.
  await page.reload();
  await expect(page.locator('#goal-text')).toHaveText(totalLine(41));
  await page.locator('#dhikr-btn').click();
  await expect(page.locator('.dhikr-item')).toHaveCount(4);
  await expect(page.locator('.toast')).not.toContainText('sont prêts');
});

test('ajouter un modèle déjà dans la liste : pas de doublon, il est choisi', async ({ page }) => {
  await seed(page, seededLedger({ adj: 41 }), FAST);
  await page.goto('/');
  await page.locator('#dhikr-btn').click();
  await page.locator('#add-dhikr').click();
  const sheet = page.locator('dialog.sheet');
  const takbir = sheet.locator('.preset').filter({ has: page.locator('.preset-tr').getByText('Allāhu akbar', { exact: true }) });
  await expect(takbir).toContainText('Déjà dans ta liste');
  await takbir.click();
  await expect(sheet).not.toBeVisible();
  await expect(page.locator('#dhikr-btn')).toContainText('Allāhu akbar');
  await expect(page.locator('#count')).toHaveText('0');
  await page.locator('#dhikr-btn').click();
  await expect(page.locator('.dhikr-item')).toHaveCount(4);
});

test('bouton ↺ : le grand chiffre revient à 0, le total continue', async ({ page }, info) => {
  await seed(page, seededLedger({ adj: 41 }), FAST);
  await page.goto('/');
  const resetBtn = page.locator('#seance-btn');
  // The big number counts this séance (and says so); the total (41, from before) is in the card.
  await expect(page.locator('#count-label')).toHaveText('Séance');
  await expect(page.locator('#count')).toHaveText('0');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(41));
  await expect(resetBtn).toBeDisabled();

  await count(page, info, 3);
  await expect(page.locator('#count')).toHaveText('3');
  await expect(page.locator('#round')).toHaveText('tour 1 · 3/33');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(44));
  await expect(resetBtn).toBeEnabled();

  await resetBtn.click();
  await expect(page.locator('.toast')).toContainText('Compteur remis à 0 (il était à 3). Total : 44, il continue.');
  await expect(page.locator('#count')).toHaveText('0');
  await expect(page.locator('#round')).toHaveText('tour 1 · 0/33');
  await expect(page.locator('.ring .b.on')).toHaveCount(0);
  await expect(page.locator('#goal-text')).toHaveText(totalLine(44));
  await expect(resetBtn).toBeDisabled();

  await count(page, info, 1);
  await expect(page.locator('#count')).toHaveText('1');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(45));

  // The counter belongs to this device and survives a reopening; the total is unchanged.
  await page.reload();
  await expect(page.locator('#count')).toHaveText('1');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(45));
  expect((await state(page)).total).toBe(45);
});

test('PC : touche N (compteur à 0) et touches 1…9 (choisir un dhikr)', async ({ page }) => {
  test.skip(isPhone(test.info()), 'clavier');
  await seed(page, seededLedger({ adj: 41 }), FAST);
  await page.goto('/');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(41));
  await ready(page);
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await expect(page.locator('#count')).toHaveText('2');
  await page.keyboard.press('n');
  await expect(page.locator('#count')).toHaveText('0');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(43));

  await page.keyboard.press('2');
  await expect(page.locator('#dhikr-btn')).toContainText('Al-ḥamdu li-llāh');
  await page.keyboard.press('Space');
  await expect(page.locator('#count')).toHaveText('1');
  await page.keyboard.press('4');
  await expect(page.locator('#dhikr-btn')).toContainText('Astaghfiru-llāh');
  await page.keyboard.press('1');
  await expect(page.locator('#dhikr-btn')).toContainText('Subḥāna-llāh');
  await expect(page.locator('#count')).toHaveText('0');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(43));
});
