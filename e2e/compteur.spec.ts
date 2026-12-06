import type { Page, TestInfo } from '@playwright/test';
import { expect, isPhone, ready, seed, seededLedger, state, test, totalLine } from './helpers';

const FAST = { guardMs: 0 };

/** One tasbih the way each device does it: a touch on the iPhone, the Space bar on the PC. */
async function count(page: Page, info: TestInfo, n = 1, gapMs = 0): Promise<void> {
  await ready(page);
  for (let i = 0; i < n; i++) {
    if (isPhone(info)) await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
    else await page.keyboard.press('Space');
    if (gapMs) await page.waitForTimeout(gapMs);
  }
}

test('premier lancement : choisir son dhikr et son objectif, puis compter', async ({ page }, info) => {
  await page.clock.install({ time: new Date('2026-12-04T09:00:00+01:00') });
  await page.goto('/');
  const sheet = page.locator('dialog.sheet');
  await expect(sheet.locator('.sheet-title')).toHaveText('Bienvenue');
  // Proposed by default: Subḥāna-llāh, 70 000 in 70 days.
  await expect(sheet.locator('.preset[aria-checked="true"], .preset[aria-pressed="true"]')).toContainText('Subḥāna-llāh');
  await expect(sheet.locator('#plan-hint')).toContainText(/1\s000 par jour pendant 70\sjours/);
  await page.locator('#start-btn').click();
  await expect(sheet).not.toBeVisible();

  await expect(page.locator('#dhikr-btn')).toContainText('Subḥāna-llāh');
  await expect(page.locator('#goal-text')).toHaveText(/^0 \/ 70\s000/);
  await expect(page.locator('#today-text')).toContainText(/Aujourd’hui 0 \/ 1\s000/);

  await count(page, info, 3, 200);
  await expect(page.locator('#count')).toHaveText('3');
  await expect(page.locator('#round')).toHaveText('tour 1 · 3/33');
  await expect(page.locator('#today-text')).toContainText(/Aujourd’hui 3 \/ 1\s000 · encore 997/);
});

test('fermer l’accueil sans rien choisir : un dhikr par défaut est prêt', async ({ page }) => {
  await page.goto('/');
  await page.locator('dialog.sheet button[aria-label="Fermer"]').click();
  await expect(page.locator('#dhikr-btn')).toContainText('Subḥāna-llāh');
  await expect(page.locator('#count')).toHaveText('0');
});

test('deux touches trop rapprochées (doigt qui rebondit) comptent pour une', async ({ page }) => {
  test.skip(!isPhone(test.info()), 'geste tactile');
  await seed(page, seededLedger(), { guardMs: 150 });
  await page.goto('/');
  await ready(page);
  // The finger bounces: two touches 30 ms apart, sent from the page itself (two taps from
  // Playwright can arrive more than 150 ms apart in a slow browser, and would rightly count twice).
  await page.evaluate(async () => {
    const zone = document.getElementById('tap')!;
    const touch = () => zone.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true }));
    touch();
    await new Promise((r) => setTimeout(r, 30));
    touch();
  });
  await expect(page.locator('#count')).toHaveText('1');
  await page.waitForTimeout(220);
  await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
  await expect(page.locator('#count')).toHaveText('2');
});

test('page occupée un instant : deux vraies touches comptent pour deux, même traitées ensemble', async ({ page }) => {
  await seed(page, seededLedger(), { guardMs: 150 });
  await page.goto('/');
  await expect(page.locator('#count')).toHaveText('0');
  const gaps = await page.evaluate(async () => {
    const zone = document.getElementById('tap')!;
    const touch = () => new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true });
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // Two real taps 220 ms apart, handled one right after the other (the page was busy).
    const a = touch();
    await pause(220);
    const b = touch();
    zone.dispatchEvent(a);
    zone.dispatchEvent(b);
    // A finger that bounces: two touches 30 ms apart.
    await pause(400);
    const c = touch();
    await pause(30);
    const d = touch();
    zone.dispatchEvent(c);
    zone.dispatchEvent(d);
    return [b.timeStamp - a.timeStamp, d.timeStamp - c.timeStamp];
  });
  expect(gaps[0]).toBeGreaterThanOrEqual(200);
  expect(gaps[1]).toBeLessThan(150);
  await expect(page.locator('#count')).toHaveText('3');
});

test('fin de tour : 33/33, l’annonce, puis le tour suivant', async ({ page }, info) => {
  await seed(page, seededLedger({ adj: 32 }), FAST);
  await page.goto('/');
  // The beads follow the counter of the séance (0 here), not the total (32).
  await expect(page.locator('#round')).toHaveText('tour 1 · 0/33');
  await count(page, info, 32);
  await expect(page.locator('#round')).toHaveText('tour 1 · 32/33');
  await count(page, info);
  await expect(page.locator('#round')).toHaveText('tour 1 · 33/33');
  await expect(page.locator('.sr-only[aria-live]')).toHaveText('Tour terminé : 33');
  await expect(page.locator('.ring .b.on')).toHaveCount(33);
  await count(page, info);
  await expect(page.locator('#round')).toHaveText('tour 2 · 1/33');
  await expect(page.locator('.ring .b.on')).toHaveCount(1);
  await expect(page.locator('#goal-text')).toHaveText(totalLine(66));
});

test('annuler le dernier tasbih (bouton, et clavier sur PC)', async ({ page }, info) => {
  await seed(page, seededLedger(), FAST);
  await page.goto('/');
  await count(page, info, 5);
  await expect(page.locator('#count')).toHaveText('5');
  await page.locator('#undo-btn').click();
  await expect(page.locator('#count')).toHaveText('4');
  if (!isPhone(info)) {
    await page.keyboard.press('Backspace');
    await expect(page.locator('#count')).toHaveText('3');
    await page.keyboard.press('Control+z');
    await expect(page.locator('#count')).toHaveText('2');
    // Space still counts after using the mouse on a header button.
    await page.keyboard.press('Space');
    await expect(page.locator('#count')).toHaveText('3');
  }
});

test('les tasbih restent après avoir fermé puis rouvert l’app', async ({ page }, info) => {
  await seed(page, seededLedger({ adj: 100 }), FAST);
  await page.goto('/');
  await count(page, info, 7);
  await expect(page.locator('#count')).toHaveText('7');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(107));
  await page.reload();
  await expect(page.locator('#count')).toHaveText('7');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(107));
  expect((await state(page)).total).toBe(107);
});

test('mode concentration : écran noir, on compte, on sort', async ({ page }, info) => {
  await seed(page, seededLedger(), FAST);
  await page.goto('/');
  const app = page.locator('.app');
  await ready(page);
  if (!isPhone(info)) await page.keyboard.press('f');
  else await page.locator('#focus-btn').click();
  await expect(app).toHaveAttribute('data-focus', 'true');
  await expect(page.locator('#dhikr-btn')).toBeHidden();
  await count(page, info, 2);
  await expect(page.locator('#count')).toHaveText('2');
  if (!isPhone(info)) await page.keyboard.press('Escape');
  else await page.locator('.focus-exit').click();
  await expect(app).toHaveAttribute('data-focus', 'false');
  await expect(page.locator('#dhikr-btn')).toBeVisible();
});

test('objectif atteint : écran de félicitations', async ({ page }, info) => {
  await seed(page, seededLedger({ goal: 100, adj: 99 }), FAST);
  await page.goto('/');
  await count(page, info);
  await expect(page.locator('dialog.sheet .sheet-title')).toHaveText('Objectif atteint');
  await expect(page.locator('#goal-text')).toHaveText(/Objectif atteint : 100 \/ 100/);
});

test('activation sans pointeur (lecteur d’écran, contrôle de sélection) : compte aussi', async ({ page }) => {
  await seed(page, seededLedger(), FAST);
  await page.goto('/');
  await page.waitForTimeout(800);
  await page.locator('#tap').dispatchEvent('click', { detail: 0 });
  await expect(page.locator('#count')).toHaveText('1');
});

test('appui long sur la zone : un seul tasbih (même avec l’interrupteur haptique de l’iPhone)', async ({ page }) => {
  await seed(page, seededLedger(), FAST);
  await page.goto('/');
  const box = (await page.locator('#tap').boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 640);
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(page.locator('#count')).toHaveText('1');
  if (isPhone(test.info())) {
    // On the iPhone the hidden switch is active (it is what produces the haptic), and was toggled.
    await expect(page.locator('.haptic input')).toBeEnabled();
  }
});

test('PC : Espace juste après avoir fermé un panneau compte (le focus est encore sur « Fermer »)', async ({ page }) => {
  test.skip(isPhone(test.info()), 'clavier');
  await seed(page, seededLedger(), FAST);
  await page.goto('/');
  await page.locator('#settings-btn').click();
  const closeBtn = page.locator('dialog.sheet button[aria-label="Fermer"]');
  await closeBtn.focus();
  // The sheet closes; the very next key comes while the focus is still on its button.
  await page.evaluate(() => {
    const btn = document.querySelector<HTMLButtonElement>('dialog.sheet button[aria-label="Fermer"]')!;
    btn.click();
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#count')).toHaveText('1');
});
