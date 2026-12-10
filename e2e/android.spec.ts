import type { Page } from '@playwright/test';
import { expect, ready, seed, seededLedger, test, totalLine } from './helpers';

/**
 * Android (Chrome), on an emulated Pixel 7: the app installed from Chrome is the Android
 * version. Chrome's install offer is simulated (it only comes on a real, served site).
 */

interface Recorded {
  prompted: number;
  vibes: unknown[];
}

/** Chrome says the app can be installed (beforeinstallprompt), with the person's answer. */
async function chromeOffersInstall(page: Page, outcome: 'accepted' | 'dismissed' = 'accepted'): Promise<void> {
  await page.evaluate((answer) => {
    const w = window as unknown as Recorded;
    w.prompted = 0;
    const offer = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt: () => Promise<void> };
    offer.prompt = async () => {
      w.prompted += 1;
    };
    Object.defineProperty(offer, 'userChoice', { value: Promise.resolve({ outcome: answer }) });
    window.dispatchEvent(offer);
  }, outcome);
}

const prompted = (page: Page) => page.evaluate(() => (window as unknown as Recorded).prompted);

test('compter au doigt : la séance, le total, et une vibration à chaque tasbih', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Recorded;
    w.vibes = [];
    navigator.vibrate = ((pattern: VibratePattern) => {
      w.vibes.push(pattern);
      return true;
    }) as Navigator['vibrate'];
  });
  await seed(page, seededLedger({ adj: 100 }), { guardMs: 0 });
  await page.goto('/');
  await ready(page);
  for (let i = 0; i < 3; i++) await page.locator('#tap').tap({ position: { x: 200, y: 560 } });
  await expect(page.locator('#count')).toHaveText('3');
  await expect(page.locator('#goal-text')).toHaveText(totalLine(103));
  expect(await page.evaluate(() => (window as unknown as Recorded).vibes.length)).toBe(3);
});

test('installer en un appui : la carte « Installer Tasbih », puis la fenêtre d’installation de Chrome', async ({ page }) => {
  await seed(page, seededLedger({ adj: 5 }));
  await page.goto('/');
  await ready(page);
  const card = page.locator('#install-promo');
  await expect(card).toBeHidden();
  await chromeOffersInstall(page, 'accepted');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Installer Tasbih');
  await page.locator('#promo-install').click();
  expect(await prompted(page)).toBe(1);
  await expect(card).toBeHidden();
  await expect(page.locator('.toast')).toContainText('Tasbih s’installe');
  // Chrome confirms the installation.
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(page.locator('.toast')).toContainText('Tasbih est installé');
});

test('« Plus tard » : la carte attend une semaine ; Réglages installe toujours en un appui', async ({ page }) => {
  await seed(page, seededLedger({ adj: 5 }));
  await page.goto('/');
  await ready(page);
  await chromeOffersInstall(page, 'accepted');
  await expect(page.locator('#install-promo')).toBeVisible();
  await page.locator('#promo-later').click();
  await expect(page.locator('#install-promo')).toBeHidden();

  // Opened again, Chrome offers again: the card stays away…
  await page.reload();
  await ready(page);
  await chromeOffersInstall(page, 'accepted');
  await page.waitForTimeout(300);
  await expect(page.locator('#install-promo')).toBeHidden();
  // …but Réglages installs in one tap.
  await page.locator('#settings-btn').click();
  await page.locator('#install-now').click();
  expect(await prompted(page)).toBe(1);
});

test('sans offre de Chrome : « Installer l’application » explique la marche à suivre sur Android', async ({ page }) => {
  await seed(page, seededLedger({ adj: 5 }));
  await page.goto('/');
  await page.locator('#settings-btn').click();
  await page.locator('#open-install').click();
  const sheet = page.locator('dialog.sheet');
  await expect(sheet).toContainText('Android (Chrome)');
  await expect(sheet).toContainText('Installer l’application');
  await expect(sheet).toContainText('Samsung Internet');
});

test('raccourcis de l’icône (appui long) : Progrès et Mes dhikr s’ouvrent directement', async ({ page }) => {
  await seed(page, seededLedger({ adj: 5 }));
  await page.goto('/?ouvrir=progres');
  await expect(page.locator('dialog.sheet .sheet-title')).toHaveText('Progrès');
  expect(new URL(page.url()).search).toBe('');
  await page.goto('/?ouvrir=dhikr');
  await expect(page.locator('dialog.sheet .sheet-title')).toHaveText('Mes dhikr');
});

test('le manifeste : icône adaptable, raccourcis, et captures pour la fenêtre d’installation', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = (await (await request.get(new URL(href!, page.url()).href)).json()) as {
    icons: { purpose?: string; sizes: string }[];
    shortcuts: { url: string }[];
    screenshots: { src: string; sizes: string; form_factor: string }[];
  };
  expect(manifest.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512')).toBe(true);
  expect(manifest.shortcuts.map((s) => s.url)).toEqual(['./?ouvrir=progres', './?ouvrir=dhikr']);
  expect(manifest.screenshots).toHaveLength(3);
  for (const shot of manifest.screenshots) {
    expect(shot).toMatchObject({ sizes: '1080x2160', form_factor: 'narrow' });
    const res = await request.get(new URL(shot.src, new URL(href!, page.url())).href);
    expect(res.status(), shot.src).toBe(200);
  }
});

test.describe('petit téléphone Android (360 px)', () => {
  test.use({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 3 });

  test('rien ne déborde, et le nom du dhikr tient en entier dans la barre du haut', async ({ page }) => {
    await seed(page, seededLedger({ adj: 5 }));
    await page.goto('/');
    await ready(page);
    const fit = await page.evaluate(() => {
      const name = document.querySelector<HTMLElement>('.pill-text')!;
      const dock = document.querySelector<HTMLElement>('.bar-actions')!.getBoundingClientRect();
      return {
        page: document.documentElement.scrollWidth <= innerWidth,
        name: name.scrollWidth <= name.clientWidth,
        dock: dock.right <= innerWidth,
      };
    });
    expect(fit).toEqual({ page: true, name: true, dock: true });
  });
});

test('série avant de dormir : vibration marquée à chaque étape, simple au 33ᵉ des 34 Allāhu akbar', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Recorded;
    w.vibes = [];
    navigator.vibrate = ((pattern: VibratePattern) => {
      w.vibes.push(pattern);
      return true;
    }) as Navigator['vibrate'];
  });
  await seed(page, seededLedger({ adj: 100 }), { guardMs: 0 });
  await page.goto('/');
  await ready(page);
  await page.locator('#dhikr-btn').click();
  await page.locator('#series-avant-dormir').click();
  await expect(page.locator('dialog.sheet')).not.toBeVisible();
  for (let i = 0; i < 100; i++) await page.locator('#tap').tap({ position: { x: 200, y: 560 } });
  await expect(page.locator('.toast')).toContainText('Série terminée');
  const vibes = await page.evaluate(() => (window as unknown as Recorded).vibes);
  const milestone = [30, 70, 30];
  expect(vibes).toHaveLength(100);
  expect(vibes[32]).toEqual(milestone);
  expect(vibes[65]).toEqual(milestone);
  expect(vibes[98]).toBe(12);
  expect(vibes[99]).toEqual([40, 80, 40, 80, 120]);
});
