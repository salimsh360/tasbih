import { expect, isPhone, pastDays, ready, seed, seededLedger, test, totalLine } from './helpers';

// 20 days of history before Friday 4 December 2026, ~52 tasbih per minute.
const VALUES = [900, 1100, 1000, 0, 1300, 950, 1000, 1200, 800, 1000, 1050, 0, 1400, 1000, 990, 1100, 1000, 700, 1250, 1000];
const HISTORY = pastDays('2026-12-04', VALUES).map((d) => ({ ...d, minutes: d.n / 52 }));

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-04T20:30:00+01:00') });
  await seed(page, seededLedger({ goal: 70_000, deadline: '2027-01-22', days: HISTORY }));
});

test('part du jour calculée pour finir à la date choisie', async ({ page }) => {
  await page.goto('/');
  // 70 000 − 18 740 = 51 260 left, over 50 days (4 Dec → 22 Jan included) → 1 026 per day.
  await expect(page.locator('#goal-text')).toHaveText(/^18\s740 \/ 70\s000 · 26,8\s% · reste 51\s260$/);
  await expect(page.locator('#today-text')).toHaveText(/^Aujourd’hui 0 \/ 1\s026 · encore 1\s026 \(≈ 20\smin\)$/);
});

test('écran Progrès : assistant, 7 jours, régularité, appareils', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  // One tasbih on this device: the history then comes from two devices.
  if (!isPhone(test.info())) await page.keyboard.press('Space');
  else await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
  await expect(page.locator('#goal-text')).toHaveText(totalLine(18_741));
  if (!isPhone(test.info())) await page.keyboard.press('p');
  else await page.locator('#stats-btn').click();
  const sheet = page.locator('dialog.sheet');
  await expect(sheet.locator('.sheet-title')).toHaveText('Progrès');
  const insights = sheet.locator('.insight');
  // Measured pace: 18 722 timed intervals in 360,4 min = 51,95/min → 51 260 / 51,95 = 986,7 min.
  await expect(insights.first()).toContainText(/Il reste 51\s259, soit environ 16\sh\s27 de dhikr à ton rythme \(52\/min\)/);
  await expect(sheet).toContainText(/Pour finir le vendredi 22 janvier\s: 1\s026 aujourd’hui\. Encore 1\s025/);
  await expect(sheet).toContainText(/Avec ta moyenne récente \(964 par jour\), tu finirais mardi 26 janvier/);
  await expect(sheet).toContainText('Régularité : 9 jours d’affilée');
  await expect(sheet).toContainText(/6\sh – 9\sh/);
  await expect(sheet.locator('.week-col')).toHaveCount(7);
  await expect(sheet.locator('.heat-cell[data-level="4"]').first()).toBeVisible();
  await expect(sheet.locator('.devices li')).toHaveCount(2);
  await expect(sheet.locator('.devices li').first()).toContainText(/iPhone\s*18\s740/);
  await expect(sheet.locator('.devices li').nth(1)).toContainText(/\(cet appareil\)\s*1$/);
});

test('PC : le panneau de progrès reste affiché à côté du compteur', async ({ page }) => {
  test.skip(isPhone(test.info()), 'grand écran');
  await page.goto('/');
  const side = page.locator('#side');
  await expect(side).toBeVisible();
  await expect(side).toContainText(/Il reste 51\s260/);
  await ready(page);
  await page.keyboard.press('Space');
  await expect(side.locator('.stat-value').first()).toHaveText('1', { timeout: 3_000 });
});
