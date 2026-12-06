import type { Page } from '@playwright/test';
import { expect, pastDays, seed, seededLedger, test, totalLine } from './helpers';

/** The model whose transliteration is exactly this (some models start the same way). */
function presetNamed(page: Page, tr: string) {
  return page.locator('dialog.sheet .preset').filter({ has: page.locator('.preset-tr').getByText(tr, { exact: true }) });
}

test('ajouter un dhikr depuis un modèle, avec son objectif, et le choisir', async ({ page }) => {
  await seed(page, seededLedger({ adj: 500 }));
  await page.goto('/');
  await page.locator('#dhikr-btn').click();
  await page.locator('#add-dhikr').click();
  const sheet = page.locator('dialog.sheet');
  await expect(sheet.locator('.sheet-title')).toHaveText('Nouveau dhikr');
  // (Astaghfiru-llāh, Al-ḥamdu li-llāh and Allāhu akbar are already there from the start.)
  await presetNamed(page, 'Lā ilāha illā-llāh').click();
  await expect(page.locator('#f-tr')).toHaveValue('Lā ilāha illā-llāh');
  await sheet.getByRole('button', { name: '1 000', exact: true }).click();
  await sheet.getByRole('button', { name: 'À mon rythme' }).click();
  await page.locator('#save-dhikr').click();
  await expect(sheet).not.toBeVisible();
  await expect(page.locator('#dhikr-btn')).toContainText('Lā ilāha illā-llāh');
  await expect(page.locator('#goal-text')).toHaveText(/^0 \/ 1\s000/);
  await expect(page.locator('#round')).toHaveText('tour 1 · 0/100');

  // Back to the first one: its total is intact.
  await page.locator('#dhikr-btn').click();
  await sheet.locator('.dhikr-main', { hasText: 'Subḥāna-llāh' }).click();
  await expect(page.locator('#goal-text')).toHaveText(totalLine(500));
});

test('modifier l’objectif : 100 000 avant une date', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-04T09:00:00+01:00') });
  await seed(page, seededLedger({ goal: 70_000, days: pastDays('2026-12-04', [1000, 1000]) }));
  await page.goto('/');
  await page.locator('#dhikr-btn').click();
  await page.getByRole('button', { name: 'Modifier Subḥāna-llāh' }).click();
  const sheet = page.locator('dialog.sheet');
  await sheet.getByRole('button', { name: '100 000', exact: true }).click();
  await sheet.getByRole('button', { name: 'Finir avant une date' }).click();
  await sheet.getByRole('button', { name: '100 jours' }).click();
  // 98 000 left over 100 days.
  await expect(page.locator('#plan-hint')).toContainText(/980 par jour pendant 100\sjours/);
  await page.locator('#save-dhikr').click();
  await expect(page.locator('#goal-text')).toHaveText(/^2\s000 \/ 100\s000/);
  await expect(page.locator('#today-text')).toContainText(/Aujourd’hui 0 \/ 980/);
});

test('corriger le total (tasbih déjà faits ailleurs)', async ({ page }) => {
  await seed(page, seededLedger({ adj: 10 }));
  await page.goto('/');
  await page.locator('#dhikr-btn').click();
  await page.getByRole('button', { name: 'Modifier Subḥāna-llāh' }).click();
  await page.locator('#fix-total-btn').click();
  await page.locator('#fix-total').fill('12345');
  await page.locator('dialog.sheet').getByRole('button', { name: 'Valider' }).click();
  await page.locator('dialog.sheet button[aria-label="Fermer"]').click();
  await expect(page.locator('#goal-text')).toHaveText(totalLine(12_345));
});

test('recommencer à zéro : le compteur repart, l’ancien total reste dans l’historique', async ({ page }) => {
  await seed(page, seededLedger({ adj: 4321, goal: 70_000 }));
  await page.goto('/');
  await page.locator('#dhikr-btn').click();
  await page.getByRole('button', { name: 'Modifier Subḥāna-llāh' }).click();
  await page.locator('#reset-btn').click();
  await expect(page.locator('dialog.sheet .sheet-title')).toHaveText('Recommencer à zéro ?');
  await page.locator('#confirm-btn').click();
  await expect(page.locator('#count')).toHaveText('0');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(0));
  await page.locator('#stats-btn').click();
  await expect(page.locator('dialog.sheet')).toContainText(/4\s321/);
});

test('supprimer un dhikr (avec confirmation)', async ({ page }) => {
  await seed(page, seededLedger());
  await page.goto('/');
  await page.locator('#dhikr-btn').click();
  // Subḥāna-llāh + the three dhikr present from the start.
  await expect(page.locator('.dhikr-item')).toHaveCount(4);
  await page.locator('#add-dhikr').click();
  await presetNamed(page, 'Ḥasbuna-llāhu wa niʿma-l-wakīl').click();
  await page.locator('#save-dhikr').click();
  await page.locator('#dhikr-btn').click();
  await expect(page.locator('.dhikr-item')).toHaveCount(5);
  await page.getByRole('button', { name: 'Modifier Ḥasbuna-llāhu wa niʿma-l-wakīl' }).click();
  await page.locator('#delete-btn').click();
  await page.locator('#confirm-btn').click();
  await page.locator('#dhikr-btn').click();
  await expect(page.locator('.dhikr-item')).toHaveCount(4);
  await expect(page.locator('dialog.sheet')).not.toContainText('Ḥasbuna-llāhu');
  await expect(page.locator('.dhikr-item').first()).toContainText('Subḥāna-llāh');
});
