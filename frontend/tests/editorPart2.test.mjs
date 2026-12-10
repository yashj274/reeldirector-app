import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ease, jointOverlap, layerCss, maskCss, normalizeTransition, TRANSITION_LIBRARY, transitionFrame, transitionPayload,
} from '../src/editor/transitions.ts';
import { animationSpans, textFrameAt } from '../src/editor/textAnim.ts';
import { effectMetrics, textEffect } from '../src/editor/textEffects.ts';
import { adjustCss, curveAt, curveValues, presetCss, scaleCss } from '../src/editor/looks.ts';
import { beatMarks, fadeSpans, gainAt } from '../src/editor/audioMix.ts';
import { etaLabel, formatRemaining, initialEstimate, nextEta, rawRemainingSeconds } from '../src/editor/exportEstimate.ts';
import { addFreezeFrame, copyStyle, docDuration, overlapBefore, pasteStyle, reflowMain, setAllTransitions, setTransition, toExportPayload } from '../src/editor/editDoc.ts';

const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: ${actual} ≠ ${expected}`);

// ---------------------------------------------------------------- transitions

const clipA = { id: 'a', type: 'video', src: 'a', inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2 };
const clipB = { id: 'b', type: 'video', src: 'b', inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2 };

test('a transition overlaps the clips and shortens the reel, like CapCut and Edits', () => {
  const items = reflowMain([clipA, { ...clipB, transitionIn: { type: 'dissolve', duration: 0.6 } }, { ...clipA, id: 'c' }]);
  assert.deepEqual(items.map((item) => item.start), [0, 1.4, 3.4]);
  assert.equal(overlapBefore(items, 1), 0.6);
  assert.equal(overlapBefore(items, 2), 0);
  close(docDuration({ tracks: [{ kind: 'main', items }] }), 5.4, 'two seconds a clip, minus the overlap');
  // Never more than half of either clip.
  assert.equal(jointOverlap(1.5, 2, 0.8), 0.4);
  const short = reflowMain([clipA, { ...clipB, outPoint: 0.8, transitionIn: { type: 'push_left', duration: 1.5 } }]);
  assert.equal(short[1].start, 1.6);
});

test('old transition names open as the closest new one', () => {
  assert.deepEqual(normalizeTransition({ type: 'fade', duration: 0.5 }), { type: 'dissolve', duration: 0.5 });
  assert.equal(normalizeTransition({ type: 'whip', duration: 0.3 }).type, 'whip_left');
  assert.equal(normalizeTransition({ type: 'none' }), null);
  assert.equal(normalizeTransition({ type: 'slide-left', duration: 0.5 }), null);
  assert.equal(normalizeTransition({ type: 'zoom', duration: 9 }).duration, 1.5, 'clamped to the longest length');
});

test('every transition starts on clip A and ends on clip B', () => {
  assert.equal(TRANSITION_LIBRARY.length, 52);
  assert.equal(new Set(TRANSITION_LIBRARY.map((item) => item.id)).size, 52, 'ids are unique');
  for (const { id } of TRANSITION_LIBRARY.filter((item) => item.engine !== 'gl')) {
    const start = transitionFrame(id, 0);
    const end = transitionFrame(id, 1);
    // At p = 0 the picture is clip A, unchanged.
    const aShows = start.a.opacity === 1 && start.a.x === 0 && start.a.y === 0 && start.a.sx === 1 && start.a.sy === 1 && start.a.rot === 0;
    const bHidden = start.b.opacity === 0 || Math.abs(start.b.x) >= 1 || Math.abs(start.b.y) >= 1
      || (start.mask.kind !== 'none' && start.mask.amount === 0) || (start.b.sx >= 1.4 && start.b.opacity === 0);
    assert.ok(aShows, `${id}: clip A is untouched at the start`);
    assert.ok(bHidden, `${id}: clip B is hidden at the start`);
    assert.ok(!start.wash || start.wash.alpha === 0, `${id}: no wash at the start`);
    // At p = 1 the picture is clip B, unchanged.
    const b = end.b;
    assert.ok(b.opacity === 1 && b.x === 0 && b.y === 0 && b.sx === 1 && b.sy === 1 && b.rot === 0 && b.blur === 0 && b.bright === 1, `${id}: clip B is untouched at the end`);
    assert.ok(end.mask.kind === 'none' || end.mask.amount === 1, `${id}: mask fully open at the end`);
    assert.ok(!end.wash || end.wash.alpha === 0, `${id}: no wash at the end`);
  }
});

test('pro transitions: every one has a shader, and glitches repeat exactly', async () => {
  const { GL_TYPES, fragmentShader, glitchBands, seeded } = await import('../src/editor/glTransitions.ts');
  const pro = TRANSITION_LIBRARY.filter((item) => item.engine === 'gl').map((item) => item.id);
  assert.deepEqual([...pro].sort(), [...GL_TYPES].sort());
  for (const id of GL_TYPES) assert.match(fragmentShader(id), /gl_FragColor/);
  const random = seeded(42);
  assert.deepEqual([random(), random()].map((v) => v.toFixed(6)), ['0.601104', '0.448291']);
  assert.deepEqual(glitchBands(0.5), glitchBands(0.5));
  assert.equal(glitchBands(0).showB.reduce((a, b) => a + b, 0), 0);
  assert.equal(glitchBands(1).showB.reduce((a, b) => a + b, 0), 20);
});

test('transition curves', () => {
  close(ease(0.5), 0.5, 'ease is symmetric');
  close(transitionFrame('dissolve', 0.5).b.opacity, 0.5, 'dissolve half way');
  close(transitionFrame('push_left', 0.5).a.x, -0.5, 'push moves A left');
  close(transitionFrame('push_left', 0.5).b.x, 0.5, 'and B in from the right');
  assert.equal(transitionFrame('black', 0.5).wash.alpha, 1, 'black at the middle');
  assert.ok(transitionFrame('whip_right', 0.5).a.blur > 0.03, 'whips blur hard in the middle');
  assert.deepEqual(transitionFrame('circle', 0.5).mask, { kind: 'circle', amount: 0.5 });
});

test('transition CSS for the preview', () => {
  const css = layerCss({ opacity: 0.5, x: 0.5, y: 0, sx: 2, sy: 2, rot: 90, blur: 0.01, bright: 1.5 }, 400, 800, 'saturate(1.2)');
  assert.equal(css.transform, 'translate(200.00px, 0.00px) rotate(90.00deg) scale(2.0000, 2.0000)');
  assert.equal(css.filter, 'saturate(1.2) blur(4.00px) brightness(1.500)');
  assert.equal(css.opacity, '0.5');
  assert.equal(maskCss({ kind: 'wipe', from: 'left', amount: 0.25 }, 400, 800), 'inset(0 75.00% 0 0)');
  assert.equal(maskCss({ kind: 'none' }, 400, 800), 'none');
});

test('setting transitions and the export payload', () => {
  let doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', meta: { lookIntensity: 0.5 }, tracks: [{ id: 'main', kind: 'main', items: reflowMain([
    { id: 'a', type: 'video', src: 'u/p/a.mp4', shotIndex: 0, inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2, filter: { presetId: 'warm', intensity: 0.4 } },
    { id: 'b', type: 'video', src: 'u/p/b.mp4', shotIndex: 1, inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2 },
    { id: 'c', type: 'video', src: 'u/p/a.mp4', shotIndex: 0, inPoint: 0, outPoint: 1, speed: 1, volume: 1, sourceDuration: 2 },
  ]) }] };
  assert.equal(docDuration(setTransition(doc, 'a', { type: 'dissolve', duration: 0.5 })), docDuration(doc), 'an intro from black adds no overlap');
  doc = setTransition(doc, 'b', { type: 'whip', duration: 0.3 });
  const payload = toExportPayload(doc, { clips: [] }, {});
  assert.deepEqual(payload.segments.map((segment) => segment.transition_in), [null, { type: 'whip_left', duration: 0.3 }, null]);
  assert.equal(doc.tracks[0].items[1].start, 1.7, 'the clip moved back by the overlap');
  assert.equal(payload.segments[0].filter_intensity, 0.4);
  assert.equal(payload.look_intensity, 0.5);
  doc = setAllTransitions(doc, { type: 'spin', duration: 0.5 });
  assert.deepEqual(doc.tracks[0].items.map((item) => item.transitionIn?.type), [undefined, 'spin', 'spin']);
  assert.equal(transitionPayload({ type: 'slide-left', duration: 0.5 }), null, 'unknown types are dropped');
  doc = setTransition(doc, 'b', { type: 'none' });
  assert.equal(doc.tracks[0].items[1].start, 2, 'removing it puts the clip back');
});

// ---------------------------------------------------------------- text

const text = (extra) => ({ start: 1, duration: 2, text: 'Hello big world', ...extra });

test('in and out animations follow the export timing', () => {
  assert.deepEqual(animationSpans(text({ animationIn: 'fade', animationOut: 'pop' })), { in: 0.45, out: 0.45 });
  assert.deepEqual(animationSpans(text({ duration: 0.5, animationIn: 'fade', animationOut: 'pop' })), { in: 0.25, out: 0.25 });
  close(textFrameAt(text({ animationIn: 'fade' }), 1.225).opacity, 0.5, 'fade in half way');
  const pop = textFrameAt(text({ animationIn: 'pop' }), 1.05);
  close(pop.opacity, 0.5, 'pop fades over 0.1 s');
  close(pop.scale, 0.65 + 0.35 * (0.05 / 0.45), 'pop scale');
  close(textFrameAt(text({ animationIn: 'slide-up' }), 1).dy, 0.032, 'rise starts below');
  close(textFrameAt(text({ animationOut: 'slide-down' }), 2.775).dy, 0.016, 'drop out half way');
  close(textFrameAt(text({ animationOut: 'fade' }), 2.775).opacity, 0.5, 'fade out half way');
  assert.equal(textFrameAt(text({ animationIn: 'word-by-word' }), 1.16).text, 'Hello big');
  assert.equal(textFrameAt(text({ animationIn: 'typewriter' }), 1).text, 'H');
  assert.equal(textFrameAt(text({}), 3).visible, false);
  assert.equal(textFrameAt(text({ animationOut: 'typewriter' }), 2.9).opacity, 1, 'unsupported out animations are ignored');
});

test('text styles: legacy defaults and sizes relative to the font', () => {
  assert.equal(textEffect({ role: 'caption' }), 'box');
  assert.equal(textEffect({ role: 'title' }), 'soft');
  assert.equal(textEffect({ role: 'title', effect: 'outline' }), 'outline');
  const box = effectMetrics({ effect: 'box', color: '#FFFFFF' }, 40, 1080).box;
  assert.equal(box.color, 'rgba(0,0,0,0.62)');
  close(box.padding, 9.72, 'box padding is 0.9% of the frame width');
  assert.equal(effectMetrics({ effect: 'soft', color: '#101114' }, 40, 1080).box.color, 'rgba(255,255,255,0.75)');
  close(effectMetrics({ effect: 'outline', color: '#FFFFFF' }, 40, 1080).outline.width, 2.8, 'outline width');
  const shadow = effectMetrics({ effect: 'shadow', color: '#FFFFFF' }, 40, 1080).shadow;
  close(shadow.offset, 2, 'shadow offset');
  close(shadow.blur, 4.8, 'shadow blur');
  const payload = toExportPayload({ version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [
    { id: 'main', kind: 'main', items: reflowMain([{ id: 'a', type: 'video', src: 'a', shotIndex: 0, inPoint: 0, outPoint: 4, speed: 1, volume: 1, sourceDuration: 4 }]) },
    { id: 'text', kind: 'text', items: [{ id: 't', type: 'text', role: 'title', text: 'Hi', start: 0, duration: 2, fontId: 'inter', weight: 700, size: 5.8, color: '#FFFFFF', align: 'center', x: 50, y: 50, maxWidth: 90, animationIn: 'pop', animationOut: 'slide-up', effect: 'shadow' }] },
  ] }, { clips: [] }, { white: '#FFFFFF' });
  assert.deepEqual([payload.text_items[0].animation, payload.text_items[0].animation_out, payload.text_items[0].effect], ['pop', 'slide-up', 'shadow']);
});

test('a new, still-empty text item is never exported as the placeholder text', async () => {
  const { TEXT_PLACEHOLDER } = await import('../src/editor/editDoc.ts');
  assert.equal(TEXT_PLACEHOLDER, 'Your text');
  const payload = toExportPayload({ version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [
    { id: 'main', kind: 'main', items: reflowMain([{ id: 'a', type: 'video', src: 'a', shotIndex: 0, inPoint: 0, outPoint: 4, speed: 1, volume: 1, sourceDuration: 4 }]) },
    { id: 'text', kind: 'text', items: [{ id: 't', type: 'text', role: 'title', text: '', start: 0, duration: 2, fontId: 'inter', weight: 700, size: 5.8, color: '#FFFFFF', align: 'center', x: 50, y: 50, maxWidth: 90 }] },
  ] }, { clips: [] }, { white: '#FFFFFF' });
  assert.equal(payload.text_items.length, 0);
});

// ---------------------------------------------------------------- filters

test('filter strength scales each operation towards neutral, like the export', () => {
  assert.equal(scaleCss('hue-rotate(9deg) saturate(1.06)', 0.5), 'hue-rotate(4.5deg) saturate(1.03)');
  assert.equal(scaleCss('sepia(0.24) contrast(0.92)', 0.25), 'sepia(0.06) contrast(0.98)');
  assert.equal(presetCss('mono', 1), 'grayscale(1) contrast(1.04)');
  assert.equal(presetCss('mono', 0), '');
  assert.equal(presetCss('original', 1), '');
});

// ---------------------------------------------------------------- music

test('music level follows volume and linear fades inside its audible span', () => {
  const music = { start: 1, duration: 10, inPoint: 0, volume: 0.5, fadeIn: 1, fadeOut: 4 };
  assert.deepEqual(fadeSpans(music, 4), { fadeIn: 1, fadeOut: 1.5, end: 4 }, 'the reel ends at 4 s: fades fit in 3 s');
  assert.equal(gainAt(music, 0.5, 4), 0);
  close(gainAt(music, 1.5, 4), 0.25, 'half way through the fade in');
  close(gainAt(music, 2.2, 4), 0.5, 'full level');
  close(gainAt(music, 3.25, 4), 0.25, 'half way through the fade out');
  assert.equal(gainAt(music, 4, 4), 0);
  assert.deepEqual(beatMarks({ start: 1, duration: 10, inPoint: 2, beats: [1, 2.5, 3, 4.5, 9] }, 4), [1.5, 2, 3.5]);
});

// ---------------------------------------------------------------- export estimate

test('export time estimate says Estimating until there is enough data', () => {
  assert.equal(initialEstimate(20, 4, '1080p'), 72);
  assert.equal(rawRemainingSeconds([], 10_000), null);
  assert.equal(rawRemainingSeconds([{ at: 0, progress: 0 }, { at: 2000, progress: 10 }], 3000), null, 'under 5 s');
  assert.equal(rawRemainingSeconds([{ at: 0, progress: 0 }, { at: 8000, progress: 1 }], 8000), null, 'under 3 %');
  assert.equal(etaLabel(nextEta(null, [{ at: 0, progress: 0 }], 1000)), 'Estimating…');
});

test('export time estimate uses the average rate since the first progress report', () => {
  const samples = [{ at: 0, progress: 0 }, { at: 10_000, progress: 20 }];
  assert.equal(rawRemainingSeconds(samples, 10_000), 40, '2 % a second, 80 % left');
  // A stall makes the estimate grow gradually instead of freezing.
  assert.equal(rawRemainingSeconds(samples, 20_000), 80);
  assert.equal(formatRemaining(38), 'about 40 s left');
  assert.equal(formatRemaining(130), 'about 2 min left');
  assert.equal(formatRemaining(3), 'almost done');
});

test('export time estimate is smoothed and never jumps like 60 s → 15 s → 5 min', () => {
  // The QA run: uneven progress steps (a quick early jump, then a slow stretch).
  const reports = [[0, 0], [6000, 30], [12_000, 32], [18_000, 34], [24_000, 60], [30_000, 62], [36_000, 80], [42_000, 95]];
  const samples = [];
  let eta = null;
  const shown = [];
  for (let t = 0; t <= 42_000; t += 1000) {
    while (reports.length && reports[0][0] <= t) { const [at, progress] = reports.shift(); samples.push({ at, progress }); }
    eta = nextEta(eta, samples, t);
    if (eta) shown.push(eta.seconds);
  }
  assert.ok(shown.length > 0);
  for (let i = 1; i < shown.length; i += 1) {
    // One second later the shown value may count down by ~1 s, or move a bounded amount toward a new measurement.
    assert.ok(Math.abs(shown[i] - shown[i - 1]) <= Math.max(6, shown[i - 1] * 0.35),
      `jump from ${shown[i - 1].toFixed(1)} to ${shown[i].toFixed(1)}`);
  }
  assert.ok(Math.max(...shown) < 120, 'no 5-minute spike');
});

test('keyframed motion: presets, easing, limits and keys at the playhead', async () => {
  const { motionAt, setKeyAt, removeKeyAt, cleanMotion, panLimit, presetFor, MOTION_PRESETS, motionCss } = await import('../src/editor/motion.ts');
  const zoom = MOTION_PRESETS.find((preset) => preset.id === 'zoom_in').keys;
  assert.deepEqual(motionAt(zoom, 0), { scale: 1, x: 0, y: 0 });
  assert.equal(motionAt(zoom, 0.5).scale, 1.125, 'eased half way');
  assert.equal(motionAt(zoom, 2).scale, 1.25, 'held after the last key');
  assert.equal(presetFor(zoom), 'zoom_in');
  // The view can never move past the edge of the zoomed frame.
  const keys = setKeyAt(undefined, 0.5, { scale: 1.2, x: 0.9 });
  assert.equal(keys.length, 2, 'a first custom key also pins the start');
  assert.equal(keys[1].x, Math.round(panLimit(1.2) * 10000) / 10000);
  assert.equal(presetFor(keys), 'custom');
  assert.equal(setKeyAt(keys, 0.51, { scale: 2 }).length, 2, 'nearby keys merge');
  assert.equal(removeKeyAt(keys, 0.5), undefined, 'only the identity key left: no motion');
  assert.equal(cleanMotion([{ t: 0, scale: 1, x: 0, y: 0 }]), undefined);
  assert.equal(motionCss({ scale: 1, x: 0, y: 0 }, 100, 200), '');
  assert.equal(motionCss({ scale: 2, x: 0.1, y: 0 }, 100, 200), ' scale(2.0000) translate(-10.00px, 0.00px)');
});

test('snapping: nearest target within tolerance; cuts land on beats, transition middles included', async () => {
  const { snapTime, cutTimes, beatAlignedOutPoints } = await import('../src/editor/snap.ts');
  assert.deepEqual(snapTime(1.04, [0, 1, 2], 0.05), { time: 1, snapped: true });
  assert.deepEqual(snapTime(1.2, [0, 1, 2], 0.05), { time: 1.2, snapped: false });
  const clip = (id, out, extra = {}) => ({ id, type: 'video', src: id, inPoint: 0, outPoint: out, speed: 1, volume: 1, sourceDuration: 6, ...extra });
  const items = reflowMain([clip('a', 2), clip('b', 2, { transitionIn: { type: 'dissolve', duration: 0.4 } }), clip('c', 2)]);
  assert.deepEqual(cutTimes(items), [1.8, 3.6]);
  const ends = beatAlignedOutPoints(items, [2.5, 4.5]);
  // The middle of the dissolve moves to 2.5 s: clip a ends at 2.7 s (overlap 0.4 → middle 0.2 earlier).
  assert.equal(ends.get('a'), 2.7);
  const moved = reflowMain(items.map((item) => (ends.has(item.id) ? { ...item, outPoint: ends.get(item.id) } : item)));
  assert.deepEqual(cutTimes(moved), [2.5, 4.5]);
});

test('sound effects: added at the playhead, whooshes per transition, sent to the export', async () => {
  const { addSoundEffect, whooshEveryTransition, SOUND_EFFECTS } = await import('../src/editor/sfx.ts');
  assert.equal(SOUND_EFFECTS.length, 10);
  const base = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', meta: { cleanVoice: true }, tracks: [{ id: 'main', kind: 'main', items: reflowMain([
    { id: 'a', type: 'video', src: 'u/p/a.mp4', shotIndex: 0, inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2 },
    { id: 'b', type: 'video', src: 'u/p/b.mp4', shotIndex: 1, inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2 },
  ]) }, { id: 'audio', kind: 'audio', items: [] }] };
  const added = addSoundEffect(base, 'impact', 1.5, 4);
  let doc = whooshEveryTransition(added.doc, [2, 3], 4);
  doc = whooshEveryTransition(doc, [2], 4); // replaces the automatic ones, keeps the impact
  const sounds = doc.tracks.find((track) => track.kind === 'audio').items;
  assert.deepEqual(sounds.map((item) => item.src), ['impact', 'whoosh']);
  assert.equal(sounds[1].start, 1.685, 'peaks just before the cut');
  const payload = toExportPayload(doc, { clips: [] }, {});
  assert.deepEqual(payload.audio_items.map((item) => [item.role, item.sfx]), [['sfx', 'impact'], ['sfx', 'whoosh']]);
  assert.equal(payload.clean_voice, true);
});

test('Adjust sliders make the same filter text as the export (render_filters.adjust_css)', () => {
  assert.equal(adjustCss({}), '');
  assert.equal(adjustCss({ contrast: 50, saturation: -40, warmth: 60, fade: 30 }),
    'contrast(1.25) saturate(0.6) sepia(0.21) contrast(0.895) brightness(1.024)');
  assert.equal(adjustCss({ warmth: -50 }), 'hue-rotate(7deg)');
  assert.equal(adjustCss({ contrast: 900, fade: -5, saturation: 'x' }), 'contrast(1.5)');
});

test('clip effects: zoom becomes motion keys on top of the clip keyframes, fades match FFmpeg', async () => {
  const { effectKeys, effectMotion, effectFades, fadeGain, effectSeconds } = await import('../src/editor/effects.ts');
  assert.deepEqual(effectKeys({ id: 'zoom_in' }, 4), [{ t: 0, scale: 1.35, x: 0, y: 0 }, { t: 0.15, scale: 1, x: 0, y: 0 }]);
  assert.deepEqual(effectKeys({ id: 'zoom_out', duration: 1 }, 4).map((k) => k.t), [0.75, 1]);
  assert.equal(effectSeconds({ id: 'zoom_in', duration: 5 }, 2), 1, 'at most half the clip');
  const merged = effectMotion([{ t: 0, scale: 1.2, x: 0.05, y: 0 }, { t: 1, scale: 1.2, x: 0.05, y: 0 }], { id: 'zoom_in' }, 4);
  assert.deepEqual(merged.map((k) => k.scale), [1.62, 1.2, 1.2], 'scales multiply');
  assert.equal(merged[0].x, 0.05);
  assert.equal(effectMotion(undefined, undefined, 4), undefined);
  assert.deepEqual(effectFades({ id: 'fade_in_out', duration: 0.5 }, 3), { fadeIn: 0.5, fadeOut: 0.5 });
  assert.deepEqual(effectFades({ id: 'zoom_in' }, 3), { fadeIn: 0, fadeOut: 0 });
  assert.equal(fadeGain({ fadeIn: 0.5, fadeOut: 0 }, 0.25, 3), 0.5);
  assert.equal(fadeGain({ fadeIn: 0, fadeOut: 1 }, 2.5, 3), 0.5);
});

test('effect looks per frame: same numbers as the export (render_effects.fx_at)', async () => {
  const { fxAt, fxCss, effectMotion } = await import('../src/editor/effects.ts');
  close(fxAt({ id: 'flash_in', duration: 0.5 }, 0.25, 3).bright, 2.5);
  close(fxAt({ id: 'blur_out', duration: 1 }, 2.5, 3).blur, 1.5);
  close(fxAt({ id: 'spin_in', duration: 0.6 }, 0.15, 3).rotate, -30 + 30 * 0.15625);
  assert.equal(fxAt({ id: 'bw_pulse' }, 0.6, 3).gray, 1);
  assert.deepEqual(fxAt({ id: 'zoom_in' }, 0.1, 3), { blur: 0, bright: 1, gray: 0, rotate: 0 });
  assert.deepEqual(fxCss({ blur: 1.5, bright: 2, gray: 1, rotate: -10 }, 400), { filter: 'grayscale(1) brightness(2) blur(6px)', transform: 'rotate(-10deg)' });
  const shake = effectMotion(undefined, { id: 'super_shake', duration: 0.6 }, 3);
  assert.ok(shake.some((key) => key.x !== 0), 'shake moves the frame');
});

test('curves: values and the Catmull-Rom curve match the export twin', () => {
  assert.equal(curveValues({}), null);
  const v = curveValues({ rgb: [-60, 0, 60] });
  assert.equal(v.length, 12);
  // render_filters.curve_at gives 0, 0.026, 0.1, 0.5, 0.9, 0.974, 1 for these x.
  const got = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map((x) => Math.round(curveAt(x, v[0], v[1], v[2]) * 1000) / 1000);
  assert.deepEqual(got, [0, 0.026, 0.1, 0.5, 0.9, 0.974, 1]);
});

test('copy / paste style moves the look between clips (or texts), and text opacity is exported', () => {
  const clip = (id, extra = {}) => ({ id, type: 'video', src: id, shotIndex: 0, inPoint: 0, outPoint: 4, speed: 1, volume: 1, sourceDuration: 4, ...extra });
  const text = { id: 't', type: 'text', role: 'title', text: 'Hi', start: 0, duration: 2, fontId: 'anton', weight: 700, size: 7, color: '#FF0000', align: 'center', x: 50, y: 50, maxWidth: 90, opacity: 0.5 };
  const doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [
    { id: 'main', kind: 'main', items: reflowMain([clip('a', { filter: { presetId: 'teal', intensity: 0.8 }, adjust: { contrast: 20 }, opacity: 0.7 }), clip('b')]) },
    { id: 'text', kind: 'text', items: [text] },
  ] };
  const style = copyStyle(doc.tracks[0].items[0]);
  const pasted = pasteStyle(doc, 'b', style);
  const b = pasted.tracks[0].items.find((item) => item.id === 'b');
  assert.deepEqual([b.filter, b.adjust, b.opacity, b.src], [{ presetId: 'teal', intensity: 0.8 }, { contrast: 20 }, 0.7, 'b']);
  assert.equal(pasteStyle(doc, 't', style), null, 'a clip style does not paste onto text');
  const payload = toExportPayload(doc, { clips: [] }, { white: '#FFFFFF' });
  assert.equal(payload.text_items[0].opacity, 0.5);
});

test('freeze frame: splits at the playhead, holds 2 s, and exports as a freeze segment', async () => {
  const { trimPatch, splitItem } = await import('../src/editor/editDoc.ts');
  const clip = { id: 'a', type: 'video', src: 'a', shotIndex: 0, inPoint: 1, outPoint: 5, speed: 1, volume: 1, sourceDuration: 6 };
  const doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [{ id: 'main', kind: 'main', items: reflowMain([clip]) }] };
  const { doc: next, id } = addFreezeFrame(doc, 'a', 1.5);
  const main = next.tracks[0].items;
  assert.equal(main.length, 3);
  assert.equal(main[1].id, id);
  assert.deepEqual([main[0].outPoint, main[1].inPoint, main[1].freeze, main[1].duration, main[1].volume, main[2].inPoint], [2.5, 2.5, 2, 2, 0, 2.5]);
  assert.equal(docDuration(next), 6, 'the reel gets 2 s longer');
  assert.equal(splitItem(next, id, main[1].start + 1), null, 'a still is not split');
  assert.deepEqual(trimPatch(main[1], 'end', 1.5), { freeze: 3.5 });
  const payload = toExportPayload(next, { clips: [] }, {});
  assert.equal(payload.segments[1].freeze, 2);
});

test('crop: a fixed zoom/position under the clip motion, exported as motion keys', async () => {
  const { withCrop } = await import('../src/editor/motion.ts');
  assert.equal(withCrop(undefined, undefined), undefined);
  assert.equal(withCrop(undefined, { scale: 1, x: 0, y: 0 }), undefined);
  assert.deepEqual(withCrop(undefined, { scale: 1.5, x: 0.1, y: -0.05 }), [{ t: 0, scale: 1.5, x: 0.1, y: -0.05 }]);
  const keys = withCrop([{ t: 0, scale: 1, x: 0, y: 0 }, { t: 1, scale: 1.2, x: 0.05, y: 0 }], { scale: 1.5, x: 0.1, y: 0 });
  assert.deepEqual(keys, [{ t: 0, scale: 1.5, x: 0.1, y: 0 }, { t: 1, scale: 1.8, x: 0.15, y: 0 }]);
  const clip = { id: 'a', type: 'video', src: 'a', shotIndex: 0, inPoint: 0, outPoint: 4, speed: 1, volume: 1, sourceDuration: 4, crop: { scale: 2, x: 0.2, y: 0 } };
  const payload = toExportPayload({ version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [{ id: 'main', kind: 'main', items: reflowMain([clip]) }] }, { clips: [] }, {});
  assert.deepEqual(payload.segments[0].motion, [{ t: 0, scale: 2, x: 0.2, y: 0 }]);
});

test('reverse: split, trim and freeze follow the backwards clip; exported as reverse', async () => {
  const { splitItem, trimPatch } = await import('../src/editor/editDoc.ts');
  const clip = { id: 'a', type: 'video', src: 'a', shotIndex: 0, inPoint: 1, outPoint: 5, speed: 1, volume: 1, sourceDuration: 6, reverse: true };
  const doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [{ id: 'main', kind: 'main', items: reflowMain([clip]) }] };
  const split = splitItem(doc, 'a', 1);
  const [first, second] = split.doc.tracks[0].items;
  assert.deepEqual([first.inPoint, first.outPoint, second.inPoint, second.outPoint], [4, 5, 1, 4]);
  assert.deepEqual(trimPatch(clip, 'start', 0.5), { outPoint: 4.5 });
  assert.deepEqual(trimPatch(clip, 'end', -1), { inPoint: 2 });
  const frozen = addFreezeFrame(doc, 'a', 1).doc.tracks[0].items[1];
  assert.deepEqual([frozen.inPoint, frozen.reverse], [4, undefined]);
  const payload = toExportPayload(doc, { clips: [] }, {});
  assert.equal(payload.segments[0].reverse, true);
});

test('extract audio: the clip goes silent and its sound becomes an audio item in the same place', async () => {
  const { extractAudio } = await import('../src/editor/editDoc.ts');
  const clip = { id: 'a', type: 'video', src: 'u/p/a.mp4', shotIndex: 0, inPoint: 0.5, outPoint: 3, speed: 1, volume: 0.8, sourceDuration: 4 };
  const doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [
    { id: 'main', kind: 'main', items: reflowMain([clip]) }, { id: 'audio', kind: 'audio', items: [] },
  ] };
  const { doc: next, id } = extractAudio(doc, 'a');
  const sound = next.tracks.find((t) => t.kind === 'audio').items[0];
  assert.equal(sound.id, id);
  assert.deepEqual([sound.role, sound.shotIndex, sound.start, sound.duration, sound.inPoint, sound.volume], ['clip', 0, 0, 2.5, 0.5, 0.8]);
  assert.equal(next.tracks[0].items[0].volume, 0);
  assert.equal(extractAudio(next, 'a'), null, 'already silent');
  assert.equal(extractAudio({ ...doc, tracks: [{ id: 'main', kind: 'main', items: reflowMain([{ ...clip, speed: 2 }]) }] }, 'a'), null, 'only at normal speed');
  const payload = toExportPayload(next, { clips: [] }, {});
  const item = payload.audio_items.find((entry) => entry.role === 'clip');
  assert.deepEqual([item.shot_index, item.start, item.duration, item.in_point, item.volume], [0, 0, 2.5, 0.5, 0.8]);
});

test('track icons: muted clip sound / audio and hidden text leave the export; hidden tracks leave the preview', async () => {
  const { toggleTrack, visibleDoc } = await import('../src/editor/editDoc.ts');
  const clip = { id: 'a', type: 'video', src: 'a', shotIndex: 0, inPoint: 0, outPoint: 3, speed: 1, volume: 1, sourceDuration: 3 };
  const text = { id: 't', type: 'text', role: 'title', text: 'Hi', start: 0, duration: 2, fontId: 'inter', weight: 700, size: 6, color: '#FFFFFF', align: 'center', x: 50, y: 50, maxWidth: 90 };
  const sfx = { id: 's', type: 'audio', role: 'sfx', src: 'whoosh', start: 1, duration: 0.5, inPoint: 0, sourceDuration: 0.5, volume: 1 };
  let doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [
    { id: 'main', kind: 'main', items: reflowMain([clip]) }, { id: 'overlay', kind: 'overlay', items: [] },
    { id: 'text', kind: 'text', items: [text] }, { id: 'audio', kind: 'audio', items: [sfx] },
  ] };
  for (const kind of ['main', 'text', 'audio']) doc = toggleTrack(doc, kind);
  const payload = toExportPayload(doc, { clips: [] }, { white: '#FFFFFF' });
  assert.deepEqual([payload.segments[0].volume, payload.text_items.length, payload.audio_items.length], [0, 0, 0]);
  assert.equal(visibleDoc(doc).tracks.find((track) => track.kind === 'text').items.length, 0);
  doc = toggleTrack(doc, 'text');
  assert.equal(doc.tracks.find((track) => track.kind === 'text').hidden, undefined, 'tap again to show');
});

test('intro transition: the first clip can come in from black without changing the reel length', async () => {
  const { setTransition, introSeconds, splitItem } = await import('../src/editor/editDoc.ts');
  const clip = (id) => ({ id, type: 'video', src: id, shotIndex: 0, inPoint: 0, outPoint: 3, speed: 1, volume: 1, sourceDuration: 3 });
  let doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [{ id: 'main', kind: 'main', items: reflowMain([clip('a'), clip('b')]) }] };
  doc = setTransition(doc, 'a', { type: 'dissolve', duration: 0.8 });
  const main = doc.tracks[0].items;
  assert.equal(main[0].transitionIn.type, 'dissolve');
  assert.deepEqual([main[0].start, main[1].start, docDuration(doc)], [0, 3, 6], 'no overlap: same length');
  assert.equal(introSeconds(main), 0.8);
  assert.equal(toExportPayload(doc, { clips: [] }, {}).segments[0].transition_in.type, 'dissolve');
  // A split makes a new cut that takes a transition like any other.
  const split = splitItem(doc, 'b', 4.5);
  const withCut = setTransition(split.doc, split.id, { type: 'dissolve', duration: 0.4 });
  const pieces = withCut.tracks[0].items;
  assert.equal(pieces.length, 3);
  assert.equal(pieces[2].transitionIn.type, 'dissolve');
});

test('apply to all clips: filters + adjustments, or the effect, go onto every clip', async () => {
  const { applyToAllClips } = await import('../src/editor/editDoc.ts');
  const clip = (id, extra = {}) => ({ id, type: 'video', src: id, shotIndex: 0, inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2, ...extra });
  const doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', tracks: [{ id: 'main', kind: 'main', items: reflowMain([
    clip('a', { filter: { presetId: 'teal', intensity: 0.7 }, adjust: { contrast: 15 }, effect: { id: 'zoom_in' } }),
    clip('b', { filter: { presetId: 'mono', intensity: 1 }, brightness: 0.2 }),
    clip('c'),
  ]) }] };
  const looks = applyToAllClips(doc, 'a', ['filter', 'brightness', 'adjust']).tracks[0].items;
  assert.deepEqual(looks.map((item) => [item.filter?.presetId, item.adjust?.contrast, item.brightness, item.effect?.id]),
    [['teal', 15, undefined, 'zoom_in'], ['teal', 15, undefined, undefined], ['teal', 15, undefined, undefined]]);
  const effects = applyToAllClips(doc, 'a', ['effect']).tracks[0].items;
  assert.deepEqual(effects.map((item) => [item.effect?.id, item.filter?.presetId]), [['zoom_in', 'teal'], ['zoom_in', 'mono'], ['zoom_in', undefined]]);
  const none = applyToAllClips(doc, 'c', ['effect']).tracks[0].items;
  assert.deepEqual(none.map((item) => item.effect), [undefined, undefined, undefined], 'no effect on the source clears them');
});
