import test from 'node:test';
import assert from 'node:assert/strict';
import { captureFrameRateFor, startVideoFrameLoop, supportsVideoFrameCallback } from '../src/camera/canvasRecording.ts';

function fakeScheduler() {
  let next = 1;
  const pending = new Map();
  return {
    pending,
    request: (cb) => { const id = next++; pending.set(id, cb); return id; },
    cancel: (id) => { pending.delete(id); },
    fire() { const entries = [...pending.entries()]; pending.clear(); entries.forEach(([, cb]) => cb(0, {})); },
  };
}

test('uses requestVideoFrameCallback when the video supports it: one draw per camera frame', () => {
  const vfc = fakeScheduler();
  const raf = fakeScheduler();
  const video = { requestVideoFrameCallback: vfc.request, cancelVideoFrameCallback: vfc.cancel };
  let draws = 0;
  const loop = startVideoFrameLoop(video, () => { draws += 1; }, raf);
  assert.equal(loop.usesVideoFrameCallback, true);
  assert.equal(draws, 1);
  vfc.fire(); vfc.fire(); vfc.fire();
  assert.equal(draws, 4);
  assert.equal(raf.pending.size, 0);
  loop.stop();
  assert.equal(vfc.pending.size, 0);
  vfc.fire();
  assert.equal(draws, 4);
});

test('falls back to requestAnimationFrame and stops cleanly', () => {
  const raf = fakeScheduler();
  let draws = 0;
  const loop = startVideoFrameLoop({}, () => { draws += 1; }, raf);
  assert.equal(loop.usesVideoFrameCallback, false);
  raf.fire(); raf.fire();
  assert.equal(draws, 3);
  loop.stop();
  assert.equal(raf.pending.size, 0);
  assert.equal(supportsVideoFrameCallback({ requestVideoFrameCallback() { return 1; } }), false);
});

test('capture frame rate follows the camera track settings', () => {
  assert.equal(captureFrameRateFor({ frameRate: 30 }), 30);
  assert.equal(captureFrameRateFor({ frameRate: 59.94 }), 59.94);
  assert.equal(captureFrameRateFor({ frameRate: 24.000001 }), 24);
  assert.equal(captureFrameRateFor({}), 30);
  assert.equal(captureFrameRateFor(undefined), 30);
  assert.equal(captureFrameRateFor({ frameRate: 0 }), 30);
});
