#!/usr/bin/env node
/**
 * Draws the app icon (a ring of 33 beads with its imam bead) and renders the PNG
 * files the platforms need, with the Chromium that Playwright already uses.
 * Run once after changing the drawing: `npm run icons` (the files are committed).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const OUT = join(import.meta.dirname, '..', 'public', 'icons');
const BEADS = 33;
const IMAM_SLOTS = 1.8;

/** Icon drawing on a 512 × 512 canvas. `rounded`: transparent corners (desktop); otherwise full bleed (iOS, maskable). */
export function iconSvg({ rounded = false, background = true } = {}) {
  const cx = 256;
  const cy = 272;
  const R = 148;
  const step = (2 * Math.PI) / (BEADS + IMAM_SLOTS);
  const r = 12.6;
  const beads = [];
  for (let i = 0; i < BEADS; i++) {
    const a = -Math.PI / 2 + (IMAM_SLOTS / 2 + 0.5 + i) * step;
    beads.push(`<circle cx="${(cx + R * Math.cos(a)).toFixed(2)}" cy="${(cy + R * Math.sin(a)).toFixed(2)}" r="${r}" fill="url(#bead)"/>`);
  }
  const top = cy - R;
  const bg = !background
    ? ''
    : rounded
      ? '<rect x="16" y="16" width="480" height="480" rx="108" fill="url(#bg)"/>'
      : '<rect width="512" height="512" fill="url(#bg)"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.45" r="0.75">
      <stop offset="0" stop-color="#0f1d1a"/>
      <stop offset="1" stop-color="#000"/>
    </radialGradient>
    <radialGradient id="bead" cx="0.36" cy="0.32" r="0.75">
      <stop offset="0" stop-color="#c3fff3"/>
      <stop offset="0.55" stop-color="#35c4ad"/>
      <stop offset="1" stop-color="#127566"/>
    </radialGradient>
    <radialGradient id="imam" cx="0.36" cy="0.32" r="0.8">
      <stop offset="0" stop-color="#fff1c7"/>
      <stop offset="0.55" stop-color="#d6b064"/>
      <stop offset="1" stop-color="#86622a"/>
    </radialGradient>
  </defs>
  ${bg}
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#2c3b36" stroke-width="2"/>
  ${beads.join('\n  ')}
  <path d="M${cx} ${top - 18} L${cx - 11} ${top - 50} M${cx} ${top - 18} L${cx - 4} ${top - 54} M${cx} ${top - 18} L${cx + 4} ${top - 54} M${cx} ${top - 18} L${cx + 11} ${top - 50}" stroke="#d6b064" stroke-width="3.5" stroke-linecap="round" fill="none"/>
  <ellipse cx="${cx}" cy="${top}" rx="13" ry="20" fill="url(#imam)"/>
</svg>
`;
}

function splashHtml(color, ink) {
  // The ring in the middle of the launch screen, the size it roughly has in the app.
  const svg = iconSvg({ background: false });
  return `<!doctype html><html><body style="margin:0;width:1320px;height:2868px;background:${color};display:grid;place-items:center">
  <div style="width:900px;height:900px;color:${ink}">${svg.replace('width="512" height="512"', 'width="900" height="900"')}</div></body></html>`;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'icon.svg'), iconSvg({ rounded: true }));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    const shots = [
      { file: 'icon-192.png', size: 192, rounded: true },
      { file: 'icon-512.png', size: 512, rounded: true },
      { file: 'maskable-512.png', size: 512, rounded: false },
      { file: 'apple-touch-icon.png', size: 180, rounded: false },
    ];
    for (const s of shots) {
      const svg = iconSvg({ rounded: s.rounded }).replace('width="512" height="512"', `width="${s.size}" height="${s.size}"`);
      await page.setViewportSize({ width: s.size, height: s.size });
      await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
      await page.screenshot({ path: join(OUT, s.file), omitBackground: true });
      console.log('écrit', s.file);
    }
    for (const [name, color] of [
      ['dark', '#000000'],
      ['light', '#f3f6f4'],
    ]) {
      await page.setViewportSize({ width: 1320, height: 2868 });
      await page.setContent(splashHtml(color, '#000'));
      const file = `splash-1320x2868-${name}.png`;
      await page.screenshot({ path: join(OUT, file) });
      console.log('écrit', file);
    }
  } finally {
    await browser.close();
  }
}

await main();
