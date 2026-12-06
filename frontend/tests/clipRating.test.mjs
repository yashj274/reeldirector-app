import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateShift, exposureScore, exposureStats, rateClipLocally, recommend, sampleCount, sampleTimes,
  shakeMeasure, sharpnessScore, stabilityScore,
} from '../src/clipRating.ts';

const W = 120;
const H = 214;

function thumb(fn, width = W, height = H) {
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) gray[y * width + x] = fn(x, y);
  return { gray, width, height };
}
// A textured scene (smooth blobs plus fine detail) that can be shifted by whole pixels.
const scene = (ox = 0, oy = 0) => thumb((x, y) => {
  const X = x + ox;
  const Y = y + oy;
  const value = 128 + 60 * Math.sin(X / 7) * Math.cos(Y / 9) + ((((X >> 2) + (Y >> 2)) % 2) ? 30 : -30);
  return Math.max(0, Math.min(255, Math.round(value)));
});
const flat = (level) => thumb(() => level);

function frames(shifts, gap = 0.1) {
  return shifts.map(([dx, dy], i) => ({
    time: i, thumb: scene(i * 3, 0), companion: { time: i + gap, thumb: scene(i * 3 + dx, dy) },
  }));
}

test('samples 4–6 frames spread across the clip, each with a companion', () => {
  assert.equal(sampleCount(1), 4);
  assert.equal(sampleCount(4), 5);
  assert.equal(sampleCount(12), 6);
  const times = sampleTimes(5);
  assert.equal(times.length, 5);
  for (const { time, companion } of times) {
    assert.ok(time > 0 && time < 5);
    assert.ok(Math.abs(Math.abs(companion - time) - 0.1) < 1e-6);
    assert.ok(companion <= 5);
  }
  assert.ok(times[0].time < 1 && times.at(-1).time > 4);
});

test('sample and companion times stay inside a very short clip', () => {
  for (const duration of [0.2, 0.5, 1]) {
    for (const { time, companion } of sampleTimes(duration)) {
      assert.ok(time >= 0 && time <= duration);
      assert.ok(companion >= 0 && companion <= duration);
    }
  }
});

test('sharpness score rises with Laplacian variance', () => {
  assert.equal(sharpnessScore(5), 0);
  assert.ok(sharpnessScore(80) > 40 && sharpnessScore(80) < 80);
  assert.equal(sharpnessScore(5000), 100);
});

test('exposure flags dark, blown-out and flat frames', () => {
  assert.ok(exposureScore(exposureStats([scene()])).score >= 90);
  const dark = exposureScore(exposureStats([thumb((x) => 10 + (x % 30))]));
  assert.ok(dark.score < 40);
  assert.ok(dark.issues.includes('too_dark'));
  const blown = exposureScore(exposureStats([thumb((x) => (x < 60 ? 255 : 160))]));
  assert.ok(blown.issues.includes('blown_highlights'));
  assert.ok(exposureScore(exposureStats([flat(128)])).issues.includes('flat_light'));
});

test('shift estimate recovers a whole-frame move', () => {
  const { dx, dy } = estimateShift(scene(0, 0), scene(3, -2));
  assert.ok(Math.abs(dx + 3) < 0.3, `dx ${dx}`);
  assert.ok(Math.abs(dy - 2) < 0.3, `dy ${dy}`);
});

test('a locked-off static shot is stable, a jittery one is not', () => {
  const steady = shakeMeasure(frames([[0, 0], [0, 0], [0, 0], [0, 0]]), 'static');
  assert.equal(stabilityScore(steady, 'static').score, 100);
  const shaky = shakeMeasure(frames([[4, -4], [-4, 2], [4, 4], [-2, -4]]), 'static');
  const rated = stabilityScore(shaky, 'static');
  assert.ok(rated.score < 45, `score ${rated.score}`);
  assert.deepEqual(rated.issues, ['shaky']);
});

test('a smooth planned pan is not counted as shake', () => {
  const pan = frames([[4, 0], [4, 0], [4, 0], [4, 0]]);
  assert.ok(stabilityScore(shakeMeasure(pan, 'pan_right'), 'pan_right').score >= 95);
  // The same steady motion on a static shot is a problem.
  assert.ok(stabilityScore(shakeMeasure(pan, 'static'), 'static').score < 70);
});

test('recommendation follows the weakest score', () => {
  assert.equal(recommend(85, [90, 80, 85]), 'keep');
  assert.equal(recommend(75, [90, 45, 90]), 'retake_optional');
  assert.equal(recommend(60, [90, 20, 90]), 'retake_required');
});

test('local rating combines the three measurements', () => {
  const good = rateClipLocally(frames([[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]), 'static');
  assert.equal(good.recommendation, 'keep');
  assert.ok(good.overall_score >= 80, JSON.stringify(good));
  const bad = rateClipLocally([0, 1, 2, 3].map((i) => ({ time: i, thumb: flat(20), companion: { time: i + 0.1, thumb: flat(20) } })), 'static');
  assert.equal(bad.recommendation, 'retake_required');
  assert.ok(bad.issues.includes('blurry'));
  assert.equal(rateClipLocally([], 'static'), null);
});
