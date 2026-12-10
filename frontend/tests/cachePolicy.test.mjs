import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Expo can keep the entry bundle's filename while its contents change between
// deploys, so app JavaScript must never be cached as immutable: browsers would
// keep an old entry that points at lazy chunks that no longer exist.
const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

function cacheControlFor(path) {
  let value = null;
  for (const rule of config.headers ?? []) {
    const pattern = new RegExp(`^${rule.source.replace(/\(\.\*\)/g, '.*')}$`);
    if (!pattern.test(path)) continue;
    for (const header of rule.headers) {
      if (header.key.toLowerCase() === 'cache-control') value = header.value;
    }
  }
  return value;
}

test('app JavaScript bundles are revalidated, not cached as immutable', () => {
  for (const file of ['entry-abc.js', '__common-abc.js', '__expo-metro-runtime-abc.js', 'EditorScreen-abc.js']) {
    const value = cacheControlFor(`/_expo/static/js/web/${file}`);
    assert.ok(value, `missing Cache-Control for ${file}`);
    assert.doesNotMatch(value, /immutable/, `${file} must not be immutable`);
  }
});

test('hashed static assets stay cached long-term', () => {
  assert.match(cacheControlFor('/assets/fonts/Inter.abc123.ttf') ?? '', /immutable/);
});

test('missing build files are a 404, not the app page (so an old open tab reloads instead of crashing)', () => {
  const rewrite = config.rewrites.find((rule) => rule.destination === '/index.html');
  const source = new RegExp(`^${rewrite.source.replace(/^\/\(/, '/(')}$`);
  assert.match('/project/abc/export', source, 'app routes still open the app');
  assert.match('/dashboard', source);
  assert.doesNotMatch('/_expo/static/js/web/EditorScreen-oldhash.js', source);
  assert.doesNotMatch('/assets/fonts/Inter.ttf', source);
});
