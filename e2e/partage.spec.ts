import { expect, isPhone, seed, seededLedger, test } from './helpers';

const SITE = 'https://salimsh360.github.io/tasbih/';

interface Recorded {
  shared?: ShareData;
  copied?: string;
}

test('partager l’app : feuille de partage sur téléphone, lien copié sur PC, jamais les compteurs', async ({ page }) => {
  // Recorded instead of opening the system's sheet or writing to the real clipboard.
  await page.addInitScript(() => {
    const w = window as unknown as Recorded;
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: ShareData) => void (w.shared = d) });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    if (navigator.clipboard) navigator.clipboard.writeText = async (t: string) => void (w.copied = t);
  });
  await seed(page, seededLedger({ adj: 1234 }));
  await page.goto('/');
  await page.locator('#settings-btn').click();
  // The link is also shown, for copying it by hand.
  await expect(page.locator('#share-url')).toHaveText(SITE);
  await page.locator('#share-app').click();

  const recorded = () =>
    page.evaluate((): Recorded => {
      const w = window as unknown as Recorded;
      return { shared: w.shared, copied: w.copied };
    });
  if (isPhone(test.info())) {
    await expect.poll(async () => (await recorded()).shared?.url).toBe(SITE);
    const { shared } = await recorded();
    expect(shared?.title).toBe('Tasbih');
    expect(shared?.text).toMatch(/compteur de dhikr/);
    expect(JSON.stringify(shared)).not.toMatch(/1\s?234|TASBIH1/);
  } else {
    await expect(page.locator('.toast')).toContainText('Lien copié');
    expect((await recorded()).copied).toBe(SITE);
  }
});
