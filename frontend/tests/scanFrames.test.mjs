import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fitWithin, frameDifference, judgeScanFrame, MAX_CONSECUTIVE_REJECTIONS, sharpness, toGrayscale,
} from '../src/scanFrames.ts';

const W = 32;
const H = 48;

function thumb(fn) {
  const gray = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) gray[y * W + x] = fn(x, y);
  return { gray, width: W, height: H };
}
// A crisp checkerboard, the same pattern shifted (a new angle), and a flat grey (blurred) frame.
const sharp = thumb((x, y) => (((x >> 2) + (y >> 2)) % 2 ? 230 : 20));
const shifted = thumb((x, y) => ((((x + 2) >> 2) + (y >> 2)) % 2 ? 230 : 20));
const flat = thumb((x, y) => 120 + ((x + y) % 2));

test('grayscale conversion weights green most', () => {
  const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
  const { gray } = toGrayscale(rgba, 2, 1);
  assert.ok(gray[1] > gray[0]);
});

test('sharp detail scores higher than a flat frame', () => {
  assert.ok(sharpness(sharp) > 1000);
  assert.ok(sharpness(flat) < 25);
});

test('the first sharp frame is kept', () => {
  assert.equal(judgeScanFrame(sharp, null, 0, 0).verdict, 'keep');
});

test('a nearly identical view is skipped as a duplicate', () => {
  const almost = thumb((x, y) => sharp.gray[y * W + x] + 2);
  assert.ok(frameDifference(sharp, almost) < 12);
  assert.equal(judgeScanFrame(almost, sharp, sharpness(sharp), 0).verdict, 'duplicate');
});

test('a new angle is kept and a blurred one is skipped', () => {
  const best = sharpness(sharp);
  assert.equal(judgeScanFrame(shifted, sharp, best, 0).verdict, 'keep');
  assert.equal(judgeScanFrame(flat, sharp, best, 0).verdict, 'blurry');
});

test('after repeated rejections a soft but distinct view is kept so the scan can finish', () => {
  assert.equal(judgeScanFrame(flat, sharp, sharpness(sharp), MAX_CONSECUTIVE_REJECTIONS).verdict, 'keep');
});

test('frames are resized so the longest side is 768px, never upscaled', () => {
  assert.deepEqual(fitWithin(1080, 1920), { height: 768 });
  assert.deepEqual(fitWithin(4032, 3024), { width: 768 });
  assert.equal(fitWithin(600, 400), null);
});
