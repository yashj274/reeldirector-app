import test from 'node:test';
import assert from 'node:assert/strict';
import { fitAspect } from '../src/layoutFit.ts';

test('fits 9:16 inside a 560px web column, centred in the column (not the window)', () => {
  const box = fitAspect(560, 800, 9 / 16);
  assert.equal(box.width, 450);
  assert.equal(box.height, 800);
  assert.equal(box.left, 55);
  assert.equal(box.top, 0);
});

test('fits by width on a narrow phone', () => {
  const box = fitAspect(390, 844, 9 / 16);
  assert.equal(box.width, 390);
  assert.ok(Math.abs(box.height - 693.33) < 0.01);
  assert.ok(box.top > 0);
});

test('returns an empty box before layout', () => {
  assert.deepEqual(fitAspect(0, 0, 9 / 16), { width: 0, height: 0, left: 0, top: 0 });
});
