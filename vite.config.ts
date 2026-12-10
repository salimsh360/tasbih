import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

const root = import.meta.dirname;

/**
 * The version shown in the app: 1.<VERSION_BASE + number of commits> (it goes up with every
 * update), the date and short id of the commit. Read from git, so the same commit always gives
 * the same version. Without git (a copy of the files): 1.0.
 */
// The history was gathered into one commit after version 1.20: the numbering goes on from there.
const VERSION_BASE = 20;
function buildInfo(): { version: string; date: string; commit: string } {
  const git = (...args: string[]) => {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return '';
    }
  };
  const count = git('rev-list', '--count', 'HEAD');
  return { version: /^\d+$/.test(count) ? `1.${VERSION_BASE + Number(count)}` : '1.0', date: git('log', '-1', '--format=%cs'), commit: git('rev-parse', '--short=7', 'HEAD') };
}

const BUILD = buildInfo();

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

/**
 * Emits sw.js with the exact list of files to keep offline and a version derived
 * from their content: any change produces a new service worker, hence an update.
 */
function serviceWorker(): Plugin {
  return {
    name: 'tasbih-service-worker',
    apply: 'build',
    // After Vite's own plugins, so that index.html is in the bundle (and in the version hash).
    enforce: 'post',
    generateBundle(_options, bundle) {
      const hash = createHash('sha256');
      const assets = new Set<string>(['./']);
      for (const [fileName, item] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
        if (fileName.endsWith('.map')) continue;
        assets.add(`./${fileName}`);
        hash.update(fileName);
        hash.update(item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source));
      }
      const publicDir = join(root, 'public');
      for (const file of listFiles(publicDir).sort()) {
        const rel = relative(publicDir, file).split(sep).join('/');
        // Icons, launch images and the install dialog's screenshots are read by the system when the
        // app is installed, not by the page.
        if (rel === 'sw.js' || rel.endsWith('.txt') || rel.endsWith('.ics') || rel.startsWith('screenshots/') || (rel.endsWith('.png') && rel !== 'icons/icon-192.png')) continue;
        assets.add(`./${rel}`);
        hash.update(rel);
        hash.update(readFileSync(file));
      }
      const version = hash.digest('hex').slice(0, 12);
      const template = readFileSync(join(root, 'src/sw-template.js'), 'utf8');
      const source = template
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace("'__APP_VERSION__'", JSON.stringify(BUILD.version))
        .replace('__ASSETS__', JSON.stringify([...assets].sort(), null, 2));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/**
 * Strict Content-Security-Policy for the hosted app: only its own files, and
 * GitHub for the optional sync (the API, and the raw address GitHub gives for a
 * file over 1 MB). No inline code, no other domain.
 */
export const CSP = [
  "default-src 'none'",
  // 'report-sample': a refusal event carries the start of the refused code (no report is sent anywhere).
  "script-src 'self' 'report-sample'",
  "style-src 'self' 'report-sample'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self' https://api.github.com https://gist.githubusercontent.com",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types tasbih-sw",
].join('; ');

/** Adds the CSP and preloads the Arabic font (no flash of fallback text at launch). */
function htmlHardening(): Plugin {
  return {
    name: 'tasbih-html',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const charset = '<meta charset="utf-8" />';
        if (!html.includes(charset)) throw new Error('index.html: balise charset introuvable');
        let out = html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
        const font = Object.keys(ctx.bundle ?? {}).find((f) => f.endsWith('.woff2'));
        if (!font) throw new Error('police arabe absente du build');
        out = out.replace('</head>', `  <link rel="preload" href="./${font}" as="font" type="font/woff2" crossorigin />\n  </head>`);
        return out;
      },
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(BUILD.version),
    __APP_DATE__: JSON.stringify(BUILD.date),
    __APP_COMMIT__: JSON.stringify(BUILD.commit),
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    sourcemap: false,
    modulePreload: false,
  },
  plugins: [htmlHardening(), serviceWorker()],
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
