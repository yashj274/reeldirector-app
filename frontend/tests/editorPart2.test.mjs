import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clipStateAt, clipTransitions, jointHalf, sideState, transitionKeyframes, transitionPayload,
} from '../src/editor/transitions.ts';
import { animationSpans, textFrameAt } from '../src/editor/textAnim.ts';
import { effectMetrics, textEffect } from '../src/editor/textEffects.ts';
import { presetCss, scaleCss } from '../src/editor/looks.ts';
import { beatMarks, fadeSpans, gainAt } from '../src/editor/audioMix.ts';
import { formatRemaining, initialEstimate, remainingSeconds } from '../src/editor/exportEstimate.ts';
import { reflowMain, setAllTransitions, setTransition, toExportPayload } from '../src/editor/editDoc.ts';

const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: ${actual} ≠ ${expected}`);

// ---------------------------------------------------------------- transitions

test('a joint shares one half between both clips, limited by the shorter clip', () => {
  assert.equal(jointHalf(1, 2, 0.6), 0.3);
  const plan = clipTransitions([
    { duration: 2 }, { duration: 0.6, transitionIn: { type: 'fade', duration: 1 } },
    { duration: 3, transitionIn: { type: 'slide', duration: 0.5 } }, { duration: 1, transitionIn: { type: 'none' } },
  ]);
  assert.deepEqual(plan, [
    { in: null, out: { type: 'fade', half: 0.3 } },
    { in: { type: 'fade', half: 0.3 }, out: { type: 'slide', half: 0.25 } },
    { in: { type: 'slide', half: 0.25 }, out: null },
    { in: null, out: null },
  ]);
});

test('transition curves match the export formulas', () => {
  // backend/render_transitions.py: fade linear, slide (1-p)^2 / -p^2 of the width, zoom 1 + 0.4 p^2.
  close(sideState('fade', 'in', 0.25).opacity, 0.25, 'fade in');
  close(sideState('fade', 'out', 0.25).opacity, 0.75, 'fade out');
  close(sideState('slide', 'in', 0.5).dx, 0.25, 'slide in');
  close(sideState('slide', 'out', 0.5).dx, -0.25, 'slide out');
  close(sideState('zoom', 'out', 0.5).scale, 1.1, 'zoom out');
  close(sideState('zoom', 'in', 0).scale, 1.4, 'zoom in starts at 1.4');
  assert.equal(sideState('whip', 'in', 0.5).blur, 0.012);
  assert.equal(sideState('slide', 'in', 0.5).blur, 0);
});

test('a clip is untouched outside its transition windows', () => {
  const items = [{ duration: 2 }, { duration: 2, transitionIn: { type: 'fade', duration: 1 } }];
  const plan = clipTransitions(items);
  assert.deepEqual(clipStateAt(plan, [2, 2], 0, 1), { opacity: 1, dx: 0, scale: 1, blur: 0 });
  close(clipStateAt(plan, [2, 2], 0, 1.75).opacity, 0.5, 'out half way');
  close(clipStateAt(plan, [2, 2], 1, 0.25).opacity, 0.5, 'in half way');
});

test('keyframes rise monotonically, cut sharply at the joint and match the curves', () => {
  const items = reflowMain([
    { id: 'a', type: 'video', src: 'a', inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2 },
    { id: 'b', type: 'video', src: 'b', inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2, transitionIn: { type: 'slide', duration: 0.6 } },
  ]);
  const frames = transitionKeyframes(items);
  for (let index = 1; index < frames.input.length; index += 1) assert.ok(frames.input[index] > frames.input[index - 1]);
  const at = (time) => {
    const index = frames.input.findIndex((value) => value >= time);
    return frames.dx[index];
  };
  close(at(2), 1, 'incoming clip starts a full width to the right');
  assert.ok(at(1.9999) < -0.95, 'outgoing clip has left the frame just before the cut');
  assert.equal(at(1.5), 0);
  assert.equal(transitionKeyframes([{ start: 0, duration: 2 }]), null);
});

test('setting transitions and the export payload', () => {
  let doc = { version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', meta: { lookIntensity: 0.5 }, tracks: [{ id: 'main', kind: 'main', items: reflowMain([
    { id: 'a', type: 'video', src: 'u/p/a.mp4', shotIndex: 0, inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2, filter: { presetId: 'warm', intensity: 0.4 } },
    { id: 'b', type: 'video', src: 'u/p/b.mp4', shotIndex: 1, inPoint: 0, outPoint: 2, speed: 1, volume: 1, sourceDuration: 2 },
    { id: 'c', type: 'video', src: 'u/p/a.mp4', shotIndex: 0, inPoint: 0, outPoint: 1, speed: 1, volume: 1, sourceDuration: 2 },
  ]) }] };
  assert.equal(setTransition(doc, 'a', { type: 'fade', duration: 0.5 }), doc, 'the first clip has no joint before it');
  doc = setTransition(doc, 'b', { type: 'whip', duration: 0.3 });
  const payload = toExportPayload(doc, { clips: [] }, {});
  assert.deepEqual(payload.segments.map((segment) => segment.transition_in), [null, { type: 'whip', duration: 0.3 }, null]);
  assert.equal(payload.segments[0].filter_intensity, 0.4);
  assert.equal(payload.look_intensity, 0.5);
  doc = setAllTransitions(doc, { type: 'zoom', duration: 0.5 });
  assert.deepEqual(doc.tracks[0].items.map((item) => item.transitionIn?.type), [undefined, 'zoom', 'zoom']);
  assert.equal(transitionPayload({ type: 'slide-left', duration: 0.5 }), null, 'old, unsupported types are dropped');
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

test('export time estimate uses measured progress once there is enough', () => {
  const start = 0;
  assert.equal(initialEstimate(20, 4, '1080p'), 72);
  assert.equal(remainingSeconds([], start, 10_000, 72), 62);
  const samples = [{ at: 4000, progress: 5 }, { at: 14_000, progress: 25 }];
  assert.equal(remainingSeconds(samples, start, 14_000, 72), 38, '2 % a second, 75 % left');
  assert.equal(formatRemaining(38), 'about 40 s left');
  assert.equal(formatRemaining(130), 'about 2 min left');
});
