#!/usr/bin/env node
/**
 * Pictures shown by Android (Chrome) in the install dialog, from the built site:
 *   npm run build && node scripts/screenshots.mjs
 * Three phone screenshots, 1080 × 2160, in public/screenshots/ (see the manifest), and one
 * PC screenshot for the README, 1280 × 800, in docs/images/pc.jpg.
 * Uses the browser installed for the end-to-end tests (Playwright).
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const root = join(import.meta.dirname, '..');
const PORT = 4330;
const URL = `http://localhost:${PORT}/`;
const OUT = join(root, 'public', 'screenshots');
const PC_OUT = join(root, 'docs', 'images');
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/** Seven days of dhikr and an ongoing goal of 70 000, as someone halfway through. */
function ledger() {
  const days = {};
  for (let i = 1; i <= 7; i++) {
    const d = new Date(Date.UTC(2026, 11, 4) - i * 86_400_000).toISOString().slice(0, 10);
    days[d] = [700 + ((i * 137) % 400), 15 * 60_000, 699];
  }
  days['2026-12-04'] = [21, 30_000, 20];
  return {
    v: 1,
    dhikrs: {
      subhanallah: { id: 'subhanallah', ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', fr: 'Gloire à Allah', cycle: 33, goal: 70_000, deadline: null, daily: 0, order: 0, epoch: 'debut', since: 0, past: [], deleted: false, ts: 1, by: 'x' },
    },
    replicas: { x: { seq: 3, ts: 1, label: 'Téléphone', hours: [0, 0, 0, 0, 0, 30, 60, 50, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 20, 40, 60, 30, 0], counters: { 'subhanallah@debut': { adj: 26_400, days } } } },
  };
}

const server = spawn(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(URL)).ok) break;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  const browser = await chromium.launch();
  const common = { locale: 'fr-FR', timezoneId: 'UTC', serviceWorkers: 'block', reducedMotion: 'reduce' };
  const phone = { viewport: { width: 360, height: 720 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: UA };
  const pc = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
  const shoot = async (scheme, name, after, desktop = false) => {
    const ctx = await browser.newContext({ ...common, ...(desktop ? pc : phone), colorScheme: scheme });
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date('2026-12-04T19:30:00+01:00') });
    await page.addInitScript(([l]) => {
      localStorage.setItem('tasbih.v1.ledger', l);
      localStorage.setItem('tasbih.v1.settings', JSON.stringify({ onboarded: true, guardMs: 0, activeId: 'subhanallah' }));
      localStorage.setItem('tasbih.v1.seance', JSON.stringify({ subhanallah: 21 }));
      localStorage.setItem('tasbih.v1.version', JSON.stringify('screenshots'));
      // The dhikr present from the start are already there (no welcome message on the picture).
    }, [JSON.stringify(ledger())]);
    await page.goto(URL);
    await page.waitForFunction(() => 'tasbih' in globalThis);
    await page.clock.runFor(6000);
    if (after) await after(page);
    await page.screenshot({ path: join(desktop ? PC_OUT : OUT, `${name}.jpg`), type: 'jpeg', quality: 82 });
    await ctx.close();
  };
  await shoot('light', 'compteur-clair');
  await shoot('dark', 'compteur-sombre');
  await shoot('light', 'progres', async (page) => {
    await page.locator('#stats-btn').click();
    await page.locator('dialog.sheet .stat').first().waitFor();
  });
  mkdirSync(PC_OUT, { recursive: true });
  await shoot('light', 'pc', null, true);
  await browser.close();
  console.log(`Captures écrites dans ${OUT} et ${PC_OUT}`);
} finally {
  server.kill();
}
