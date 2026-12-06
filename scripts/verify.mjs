#!/usr/bin/env node
/**
 * The definition of "done": types, unit tests, build (site + artifact) and
 * end-to-end tests on an emulated iPhone, Android phone and PC.
 *   node scripts/verify.mjs          everything
 *   node scripts/verify.mjs --fast   types + unit tests only
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const fast = process.argv.includes('--fast');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

const steps = [
  ['Types (TypeScript)', npx, ['tsc', '--noEmit', '-p', 'tsconfig.json']],
  ['Tests unitaires (Vitest)', npx, ['vitest', 'run']],
  ...(fast
    ? []
    : [
        ['Construction (site + artefact)', npx, ['vite', 'build']],
        ['Version artefact', process.execPath, ['scripts/build-artifact.mjs']],
        ['Tests de bout en bout (Playwright : iPhone, Android et PC)', npx, ['playwright', 'test', '--trace', 'off']],
      ]),
];

for (const [name, cmd, args] of steps) {
  const started = Date.now();
  console.log(`\n▶ ${name}`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (r.status !== 0) {
    console.error(`\n✗ ${name} : échec (${seconds} s)`);
    process.exit(r.status ?? 1);
  }
  console.log(`✓ ${name} (${seconds} s)`);
}
console.log(fast ? '\nVérification rapide : OK' : '\nVérification complète : OK');
