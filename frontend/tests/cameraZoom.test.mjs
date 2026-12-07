import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampZoomFactor, digitalCropRect, nativeZoomForFactor, pinchZoomFactor, touchDistance, wheelZoomFactor, zoomLabelFor,
} from '../src/camera/zoom.ts';

test('pinch scales zoom with finger distance and stays in range', () => {
  assert.equal(pinchZoomFactor(1, 100, 200), 2);
  assert.equal(pinchZoomFactor(2, 100, 50), 1);
  assert.equal(pinchZoomFactor(2, 100, 400), 3);
  assert.equal(pinchZoomFactor(1.5, 0, 100), 1.5);
  assert.equal(touchDistance([{ pageX: 0, pageY: 0 }, { pageX: 3, pageY: 4 }]), 5);
  assert.equal(touchDistance([{ pageX: 0, pageY: 0 }]), null);
});

test('trackpad pinch zooms in on negative deltaY and clamps', () => {
  assert.ok(wheelZoomFactor(1, -20) > 1);
  assert.equal(wheelZoomFactor(1, 50), 1);
  assert.equal(wheelZoomFactor(2.9, -500), 3);
  assert.equal(clampZoomFactor(Number.NaN), 1);
});

test('native zoom keeps the existing 2x/3x button mapping', () => {
  assert.equal(nativeZoomForFactor(1), 0);
  assert.equal(nativeZoomForFactor(2), 0.25);
  assert.equal(nativeZoomForFactor(3), 0.5);
});

test('zoom label snaps to presets and shows one decimal otherwise', () => {
  const presets = [{ label: '1x', factor: 1 }, { label: '2x', factor: 2 }];
  assert.equal(zoomLabelFor(2.02, presets), '2x');
  assert.equal(zoomLabelFor(1.74, presets), '1.7x');
});

test('digital crop is centred', () => {
  assert.deepEqual(digitalCropRect(1920, 1080, 2), { sx: 480, sy: 270, sw: 960, sh: 540 });
  assert.deepEqual(digitalCropRect(100, 100, 0.5), { sx: 0, sy: 0, sw: 100, sh: 100 });
});
