import test from 'node:test';
import assert from 'node:assert/strict';
import { watchWebCameraPermission } from '../src/camera/webCameraPermission.ts';

function fakeNavigator(state, { throws = false } = {}) {
  const status = { state, listeners: new Set(),
    addEventListener(_type, fn) { this.listeners.add(fn); },
    removeEventListener(_type, fn) { this.listeners.delete(fn); } };
  const queries = [];
  return {
    status, queries,
    nav: { permissions: { query: async (descriptor) => { queries.push(descriptor.name); if (throws) throw new TypeError('unsupported'); return status; } } },
  };
}

test('reports granted, prompt and denied as the browser gives them', async () => {
  for (const state of ['granted', 'prompt', 'denied']) {
    const { nav, queries } = fakeNavigator(state);
    assert.equal((await watchWebCameraPermission(undefined, nav)).state, state);
    assert.deepEqual(queries, ['camera']);
  }
});

test('unknown when the Permissions API is missing or does not support camera', async () => {
  assert.equal((await watchWebCameraPermission(undefined, {})).state, 'unknown');
  assert.equal((await watchWebCameraPermission(undefined, undefined)).state, 'unknown');
  assert.equal((await watchWebCameraPermission(undefined, fakeNavigator('granted', { throws: true }).nav)).state, 'unknown');
});

test('follows later changes until stopped', async () => {
  const { nav, status } = fakeNavigator('denied');
  const seen = [];
  const result = await watchWebCameraPermission((state) => seen.push(state), nav);
  status.state = 'granted';
  status.listeners.forEach((fn) => fn());
  result.stop();
  assert.equal(status.listeners.size, 0);
  assert.deepEqual(seen, ['granted']);
});
