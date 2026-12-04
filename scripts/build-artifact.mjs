#!/usr/bin/env node
/**
 * Builds the claude.ai artifact version from dist/: ONE self-contained HTML file
 * (CSS, JS and the Arabic font inlined), without what a sandboxed frame cannot
 * use (service worker, manifest, install icons, the site's own CSP).
 * Output: dist-artifact/index.html
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist');
const outDir = join(root, 'dist-artifact');

function fail(message) {
  console.error(`build-artifact : ${message}`);
  process.exit(1);
}

let html = readFileSync(join(dist, 'index.html'), 'utf8');

const scriptRe = /<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>\s*/;
const cssRe = /<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">\s*/;
const script = scriptRe.exec(html);
const css = cssRe.exec(html);
if (!script || !css) fail('script ou feuille de style introuvable dans dist/index.html');

// CSS with the font as a data URL.
let style = readFileSync(join(dist, css[1]), 'utf8');
style = style.replace(/url\(\.?\/?([^)'"]+\.woff2)\)/g, (_m, file) => {
  const bytes = readFileSync(join(dist, 'assets', file.replace(/^assets\//, '')));
  return `url(data:font/woff2;base64,${bytes.toString('base64')})`;
});
if (/url\((?!data:|#)/.test(style)) fail('une ressource externe reste dans la feuille de style');

const js = readFileSync(join(dist, script[1]), 'utf8')
  // Never let the code close the <script> element early.
  .replace(/<\/script/gi, '<\\/script')
  .replace(/<!--/g, '<\\!--');

const removals = [
  /\s*<meta http-equiv="Content-Security-Policy"[^>]*>/,
  /\s*<link rel="manifest"[^>]*>/,
  /\s*<link rel="icon"[^>]*>/g,
  /\s*<link rel="apple-touch-icon"[^>]*>/,
  /\s*<!-- iPhone 16\/17 Pro Max[^>]*-->/,
  /\s*<link rel="apple-touch-startup-image"[^>]*>/g,
  /\s*<link rel="preload"[^>]*>/g,
  /\s*<meta name="(apple-mobile-web-app-capable|mobile-web-app-capable|apple-mobile-web-app-title)"[^>]*>/g,
];
for (const re of removals) html = html.replace(re, '');

html = html.replace(scriptRe, '').replace(cssRe, '');
// The page itself (before inlining the code) must not point to any file of the site.
for (const leftover of ['sw.js', 'manifest.webmanifest', './assets/', './icons/', 'Content-Security-Policy']) {
  if (html.includes(leftover)) fail(`reste « ${leftover} » dans la version artefact`);
}

html = html
  .replace('</head>', `  <style>\n${style}\n</style>\n  </head>`)
  .replace(
    '</body>',
    `  <script>globalThis.TASBIH_TARGET = 'artifact';</script>\n    <script type="module">\n${js}\n</script>\n  </body>`,
  );

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'index.html'), html);
console.log(`dist-artifact/index.html : ${(Buffer.byteLength(html) / 1024).toFixed(0)} Ko`);
