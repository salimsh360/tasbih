import type { Page, TestInfo } from '@playwright/test';
import { expect, isPhone, ready, seed, seededLedger, state, test } from './helpers';

const FAST = { guardMs: 0 };
/** The dhikr shown before the series: the app comes back to it at the end. */
const MAIN = { id: 'salawat', ar: 'اللَّهُمَّ صَلِّ عَلَىٰ مُحَمَّدٍ', tr: 'Allāhumma ṣalli ʿalā Muḥammad', fr: 'Ô Allah, prie sur Muhammad', cycle: 100, goal: 1000, adj: 500 };

/** One tasbih the way each device does it: a touch on the iPhone, the Space bar on the PC. */
async function count(page: Page, info: TestInfo, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    if (isPhone(info)) await page.locator('#tap').tap({ position: { x: 200, y: 640 } });
    else await page.keyboard.press('Space');
  }
}

/** Opens « Mes dhikr » and starts this series from its « Séries » section. */
async function start(page: Page, key: 'apres-priere' | 'avant-dormir'): Promise<void> {
  await ready(page);
  await page.locator('#dhikr-btn').click();
  await page.locator(`#series-${key}`).click();
  await expect(page.locator('dialog.sheet')).not.toBeVisible();
}

/** Total of each live dhikr, by transliteration. */
async function totals(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const app = (globalThis as unknown as { tasbih: { dhikrs(): { id: string; tr: string }[]; totalOf(id: string): number } }).tasbih;
    return Object.fromEntries(app.dhikrs().map((d) => [d.tr, app.totalOf(d.id)]));
  });
}

async function series(page: Page): Promise<unknown> {
  return ((await state(page)) as unknown as { series: unknown }).series;
}

const pill = (page: Page) => page.locator('#dhikr-btn');
const words = (page: Page) => page.locator('#tap .ar');

async function open(page: Page, ledger: unknown = seededLedger(MAIN), settings: Record<string, unknown> = FAST): Promise<void> {
  await seed(page, ledger, settings);
  await page.goto('/');
  await ready(page);
}

test('après la prière : 33, 33, 33 puis 1, chaque tasbih dans son dhikr, puis retour au dhikr d’avant', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await expect(pill(page)).toContainText('1/4 · Après la prière');
  await expect(page.locator('#count')).toHaveText('0');
  await expect(words(page)).toHaveText('سُبْحَانَ اللَّهِ');
  await expect(page.locator('#tap .series-steps .is-now')).toHaveCount(1);

  await count(page, info, 33);
  await expect(pill(page)).toContainText('2/4 · Après la prière');
  await expect(words(page)).toHaveText('الْحَمْدُ لِلَّهِ');
  await expect(page.locator('#count')).toHaveText('0');
  await expect(page.locator('#tap .series-steps .is-done')).toHaveCount(1);

  await count(page, info, 33);
  await expect(pill(page)).toContainText('3/4 · Après la prière');
  await expect(words(page)).toHaveText('اللَّهُ أَكْبَرُ');

  await count(page, info, 33);
  await expect(pill(page)).toContainText('4/4 · Après la prière');
  await expect(words(page)).toContainText('لَا إِلَٰهَ إِلَّا اللَّهُ وَحْدَهُ');

  await count(page, info, 1);
  await expect(page.locator('.toast')).toContainText('Série terminée');
  await expect(pill(page)).toContainText('Allāhumma ṣalli ʿalā Muḥammad');
  await expect.poll(async () => (await state(page)).active).toBe('salawat');
  expect(await series(page)).toBeNull();
  await expect(page.locator('#tap .series-steps')).toBeHidden();

  // « Mes dhikr »: every tasbih went to its own dhikr.
  await page.locator('#dhikr-btn').click();
  const item = (tr: string) => page.locator('dialog.sheet .dhikr-main').filter({ has: page.locator('.dhikr-tr').getByText(tr, { exact: true }) }).locator('.dhikr-meta b');
  await expect(item('Subḥāna-llāh')).toHaveText('33');
  await expect(item('Al-ḥamdu li-llāh')).toHaveText('33');
  await expect(item('Allāhu akbar')).toHaveText('33');
  await expect(item('Lā ilāha illā-llāhu waḥdahu lā sharīka lah, lahu-l-mulku wa lahu-l-ḥamd, wa huwa ʿalā kulli shayʾin qadīr')).toHaveText('1');
  await expect(item('Allāhumma ṣalli ʿalā Muḥammad')).toHaveText('500');
});

test('annuler au début d’une étape revient à l’étape précédente', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 33);
  await expect(pill(page)).toContainText('2/4');
  await page.locator('#undo-btn').click();
  await expect(pill(page)).toContainText('1/4 · Après la prière');
  await expect(page.locator('#count')).toHaveText('32');
  await expect(words(page)).toHaveText('سُبْحَانَ اللَّهِ');
  expect((await totals(page))['Subḥāna-llāh']).toBe(32);
});

test('annuler juste après la fin reprend la dernière étape, sans toucher au dhikr d’avant', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 100);
  await expect(page.locator('.toast')).toContainText('Série terminée');
  await page.locator('#undo-btn').click();
  await expect(pill(page)).toContainText('4/4 · Après la prière');
  await expect(page.locator('#count')).toHaveText('0');
  const t = await totals(page);
  expect(t['Lā ilāha illā-llāhu waḥdahu lā sharīka lah, lahu-l-mulku wa lahu-l-ḥamd, wa huwa ʿalā kulli shayʾin qadīr']).toBe(0);
  expect(t['Allāhumma ṣalli ʿalā Muḥammad']).toBe(500);
});

test('↺ recommence la série, les tasbih déjà faits restent dans les totaux', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 40);
  await expect(pill(page)).toContainText('2/4');
  await expect(page.locator('#count')).toHaveText('7');
  await page.locator('#seance-btn').click();
  await expect(pill(page)).toContainText('1/4 · Après la prière');
  await expect(page.locator('#count')).toHaveText('0');
  await expect(page.locator('.toast')).toContainText('Série recommencée');
  const t = await totals(page);
  expect(t['Subḥāna-llāh']).toBe(33);
  expect(t['Al-ḥamdu li-llāh']).toBe(7);
});

test('choisir un autre dhikr arrête la série', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 3);
  await page.locator('#dhikr-btn').click();
  await page.locator('dialog.sheet .dhikr-main', { hasText: 'Astaghfiru-llāh' }).click();
  await expect(pill(page)).toContainText('Astaghfiru-llāh');
  expect(await series(page)).toBeNull();
  await expect(page.locator('#tap .series-steps')).toBeHidden();
});

test('la série reprend après un rechargement, à la même étape', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 35);
  await expect(page.locator('#count')).toHaveText('2');
  await page.reload();
  await ready(page);
  await expect(pill(page)).toContainText('2/4 · Après la prière');
  await expect(page.locator('#count')).toHaveText('2');
  await expect(words(page)).toHaveText('الْحَمْدُ لِلَّهِ');
});

test('avant de dormir : 33, 33 puis 34', async ({ page }, info) => {
  await open(page);
  await start(page, 'avant-dormir');
  await count(page, info, 99);
  await expect(pill(page)).toContainText('3/3 · Avant de dormir');
  await expect(page.locator('#count')).toHaveText('33');
  await count(page, info, 1);
  await expect(page.locator('.toast')).toContainText('Série terminée');
  await expect.poll(async () => (await state(page)).active).toBe('salawat');
  expect((await totals(page))['Allāhu akbar']).toBe(34);
});

test('un dhikr supprimé de la liste est recréé par la série', async ({ page }, info) => {
  const ledger = seededLedger(MAIN);
  (ledger.dhikrs as Record<string, unknown>).allahuakbar = {
    id: 'allahuakbar', ar: 'اللَّهُ أَكْبَرُ', tr: 'Allāhu akbar', fr: 'Allah est le plus grand', cycle: 33, goal: 0, deadline: null, daily: 0,
    order: 1001, epoch: 'debut', past: [], deleted: true, ts: 1_700_000_000_000, by: 'autreappareil',
  };
  await open(page, ledger);
  expect(Object.keys(await totals(page))).not.toContain('Allāhu akbar');
  await start(page, 'apres-priere');
  await count(page, info, 66);
  await expect(pill(page)).toContainText('3/4 · Après la prière');
  await expect(words(page)).toHaveText('اللَّهُ أَكْبَرُ');
  await count(page, info, 1);
  expect((await totals(page))['Allāhu akbar']).toBe(1);
});

test('objectif atteint au passage à l’étape suivante : la fête est pour le bon dhikr', async ({ page }, info) => {
  const ledger = seededLedger(MAIN);
  (ledger.dhikrs as Record<string, unknown>).subhanallah = {
    id: 'subhanallah', ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', fr: 'Gloire à Allah', cycle: 33, goal: 33, deadline: null, daily: 0,
    order: 1, epoch: 'debut', past: [], deleted: false, ts: 1_700_000_000_000, by: 'autreappareil',
  };
  await open(page, ledger);
  await start(page, 'apres-priere');
  await count(page, info, 33);
  const sheet = page.locator('dialog.sheet');
  await expect(sheet.locator('.sheet-title')).toHaveText('Objectif atteint');
  await expect(sheet.locator('.celebrate-num')).toHaveText('33');
  await sheet.getByRole('button', { name: 'Nouvel objectif' }).click();
  await expect(page.locator('#f-tr')).toHaveValue('Subḥāna-llāh');
});

test('iPhone sans son : un conseil, une seule fois, pour entendre le passage au dhikr suivant', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  const hint = page.locator('.toast', { hasText: 'Son des perles' });
  if (isPhone(info)) await expect(hint).toBeVisible();
  else await expect(page.locator('.toast')).not.toContainText('Son des perles');
  await page.locator('#dhikr-btn').click();
  await page.locator('#series-stop').click();
  await page.locator('dialog.sheet .sheet-close, dialog.sheet [aria-label="Fermer"]').first().click();
  await start(page, 'avant-dormir');
  await expect(page.locator('.toast')).toContainText('Série commencée');
  await expect(page.locator('.toast')).not.toContainText('Son des perles');
});

type App = {
  tap(stamp: number): boolean;
  startSeries(key: string): void;
  replicaId: string;
  ledger: { replicas: Record<string, { counters: Record<string, { days: Record<string, number[]> }> }> };
};

/** Deletes a dhikr the way the user does: « Mes dhikr » › Modifier › Supprimer ce dhikr. */
async function deleteDhikr(page: Page, tr: string): Promise<void> {
  await page.locator('#dhikr-btn').click();
  await page.getByRole('button', { name: `Modifier ${tr}` }).click();
  await page.locator('#delete-btn').click();
  await page.locator('#confirm-btn').click();
  await expect(page.locator('dialog.sheet')).not.toBeVisible();
}

test('« Arrêter » dans Mes dhikr arrête la série, sur le dhikr en cours', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 3);
  await page.locator('#dhikr-btn').click();
  await page.locator('#series-stop').click();
  expect(await series(page)).toBeNull();
  await expect(page.locator('dialog.sheet .series-item.is-running')).toHaveCount(0);
  await page.locator('dialog.sheet [aria-label="Fermer"]').first().click();
  await expect(pill(page)).toContainText('Subḥāna-llāh');
  await expect(page.locator('#tap .series-steps')).toBeHidden();
});

test('« Recommencer » dans Mes dhikr reprend la série à sa première étape', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 40);
  await page.locator('#dhikr-btn').click();
  await page.getByRole('button', { name: 'Recommencer la série Après la prière' }).click();
  await expect(page.locator('dialog.sheet')).not.toBeVisible();
  await expect(pill(page)).toContainText('1/4 · Après la prière');
  await expect(page.locator('#count')).toHaveText('0');
});

test('chaque bouton de série porte le nom de sa série (lecteur d’écran)', async ({ page }) => {
  await open(page);
  await page.locator('#dhikr-btn').click();
  await expect(page.getByRole('button', { name: 'Commencer la série Après la prière' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Commencer la série Avant de dormir' })).toBeVisible();
});

test('PC : choisir un dhikr au clavier pendant une série dit que la série s’arrête', async ({ page }, info) => {
  test.skip(isPhone(info), 'touches 1…9 : sur PC');
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 3);
  await page.keyboard.press('4');
  await expect(page.locator('.toast')).toContainText('Série arrêtée');
  await expect(page.locator('.toast')).toContainText('Astaghfiru-llāh');
  await expect(pill(page)).toContainText('Astaghfiru-llāh');
});

test('un dhikr de la série supprimé : elle s’arrête, l’app revient au dhikr d’avant et le dit', async ({ page }, info) => {
  await open(page);
  await page.locator('#dhikr-btn').click();
  await page.locator('dialog.sheet .dhikr-main', { hasText: 'Astaghfiru-llāh' }).click();
  await expect(pill(page)).toContainText('Astaghfiru-llāh');
  await start(page, 'apres-priere');
  await count(page, info, 3);
  await deleteDhikr(page, 'Subḥāna-llāh');
  await expect(page.locator('.toast')).toContainText('Série arrêtée');
  await expect(pill(page)).toContainText('Astaghfiru-llāh');
  expect(await series(page)).toBeNull();
});

test('annuler juste après la fin, même si un dhikr de la série a disparu : jamais un tasbih du dhikr d’avant', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await count(page, info, 100);
  await expect(page.locator('.toast')).toContainText('Série terminée');
  await deleteDhikr(page, 'Al-ḥamdu li-llāh');
  await page.locator('#undo-btn').click();
  const t = await totals(page);
  expect(t['Allāhumma ṣalli ʿalā Muḥammad']).toBe(500);
  expect(t['Lā ilāha illā-llāhu waḥdahu lā sharīka lah, lahu-l-mulku wa lahu-l-ḥamd, wa huwa ʿalā kulli shayʾin qadīr']).toBe(0);
});

test('un rebond du doigt juste après le passage à l’étape suivante ne compte pas', async ({ page }) => {
  await open(page, seededLedger(MAIN), { guardMs: 150 });
  await start(page, 'apres-priere');
  const counted = await page.evaluate(() => {
    const app = (globalThis as unknown as { tasbih: App }).tasbih;
    const out: boolean[] = [];
    for (let i = 0; i < 33; i++) out.push(app.tap(100_000 + i * 300));
    out.push(app.tap(100_000 + 32 * 300 + 50));
    return out;
  });
  expect(counted.slice(0, 33).every(Boolean)).toBe(true);
  expect(counted[33]).toBe(false);
  await expect(pill(page)).toContainText('2/4 · Après la prière');
  await expect(page.locator('#count')).toHaveText('0');
});

test('commencer une série : le temps passé avant ne compte pas dans le rythme', async ({ page }) => {
  await open(page);
  const activeMs = await page.evaluate(() => {
    const app = (globalThis as unknown as { tasbih: App }).tasbih;
    app.tap(100_000);
    app.startSeries('apres-priere');
    app.tap(108_000);
    return Object.values(app.ledger.replicas[app.replicaId]!.counters['subhanallah@debut']!.days).map((d) => d[1]);
  });
  expect(activeMs).toEqual([0]);
});

test('les points d’étapes avancent sur place, en douceur (opacité et taille seulement)', async ({ page }, info) => {
  await open(page);
  await start(page, 'apres-priere');
  await page.evaluate(() => {
    (document.querySelector('#tap .series-steps span:nth-child(2)') as HTMLElement).dataset.probe = 'same';
  });
  await count(page, info, 33);
  const second = page.locator('#tap .series-steps span:nth-child(2)');
  await expect(second).toHaveClass(/is-now/);
  await expect(second).toHaveAttribute('data-probe', 'same');
  await expect(second).toHaveCSS('transition-property', 'opacity, transform');
});
