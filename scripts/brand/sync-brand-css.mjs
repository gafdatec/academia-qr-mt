#!/usr/bin/env node
// B26 · rewrites the brand color defaults of apps/web/src/app/globals.css from the color in
// packages/shared/src/brand.ts, so an academy branch (academia/<INSTANCE_ID>) passes the palette
// and contrast specs of the CI (and Railway "Wait for CI" deploys it).
//   pnpm --filter @alq/shared build && node scripts/brand/sync-brand-css.mjs [--check]
// --check: changes nothing; exit 1 when globals.css does not match the configured brand.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(import.meta.dirname, '../..');
const CSS = resolve(ROOT, 'apps/web/src/app/globals.css');
const SHARED = resolve(ROOT, 'packages/shared/dist/index.js');
const check = process.argv.includes('--check');

let shared;
try {
  shared = await import(pathToFileURL(SHARED).href);
} catch {
  process.stderr.write('error: build @alq/shared first: pnpm --filter @alq/shared build\n');
  process.exit(1);
}
const { BRAND, brandPalette } = shared;
const palette = brandPalette(BRAND.primaryColor);

/** Same blocks the specs read (apps/web/src/lib/theme/contrast.ts `cssBlock`). */
const BLOCKS = [
  ['@theme {', { ...palette.scale, ...palette.light }],
  [':root[data-theme="dark"] {', palette.dark],
  ['@utility theme-light {', palette.light],
];

let css = readFileSync(CSS, 'utf8');
const changed = [];
for (const [selector, tokens] of BLOCKS) {
  const start = css.indexOf(selector);
  if (start < 0) {
    process.stderr.write(`error: block not found in globals.css: ${selector}\n`);
    process.exit(1);
  }
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  let block = css.slice(open + 1, close);
  for (const [name, value] of Object.entries(tokens)) {
    // Only tokens the block already declares (theme-light keeps a subset); comments are kept.
    const re = new RegExp(`(--color-${name}:\\s*)(#[0-9a-fA-F]{3,8})(;)`);
    const match = re.exec(block);
    if (!match || match[2].toLowerCase() === value.toLowerCase()) continue;
    block = block.replace(re, `$1${value}$3`);
    changed.push(`${selector.replace(' {', '')} --color-${name}: ${match[2]} -> ${value}`);
  }
  css = css.slice(0, open + 1) + block + css.slice(close);
}

if (changed.length === 0) {
  process.stdout.write(`globals.css already matches ${BRAND.name} (${BRAND.primaryColor})\n`);
  process.exit(0);
}
process.stdout.write(`${changed.join('\n')}\n`);
if (check) {
  process.stdout.write(`globals.css does not match ${BRAND.name}: run without --check\n`);
  process.exit(1);
}
writeFileSync(CSS, css);
process.stdout.write(`globals.css updated for ${BRAND.name} (${BRAND.primaryColor})\n`);
