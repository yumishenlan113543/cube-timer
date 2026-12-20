'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('root index.html is up to date with the sources in src/', async () => {
  const { renderIndexHtml } = await import('../scripts/build.mjs');
  const [expected, actual] = await Promise.all([
    renderIndexHtml({ rootDir: ROOT }),
    readFile(path.join(ROOT, 'index.html'), 'utf8'),
  ]);

  assert.equal(actual, expected, 'index.html is stale; run `npm run build`.');
});

test('root index.html is self-contained and needs no sibling assets', async () => {
  const html = await readFile(path.join(ROOT, 'index.html'), 'utf8');

  assert.match(html, /<style>[\s\S]*\.timer__display[\s\S]*<\/style>/);
  assert.match(html, /<script>[\s\S]*TimerEngine[\s\S]*<\/script>/);
  assert.match(html, /<script>[\s\S]*CubeTimer\.formatElapsed[\s\S]*<\/script>/);

  // External stylesheets, scripts, and non-data images would break single-file previews.
  assert.doesNotMatch(html, /<link\b[^>]*\brel=["']stylesheet["']/i);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=/i);
  assert.doesNotMatch(html, /<img\b[^>]*\bsrc=["'](?!data:)/i);
  assert.doesNotMatch(html, /<!--\s*inject:(?:styles|scripts)\s*-->/);
});
