import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toEditProject } from '../src/editor/project.ts';
import { getTrack, mainItems, migrateV1, reconcile, toExportPayload, SPEEDS } from '../src/editor/editDoc.ts';
import { AUTO_STYLES, buildAutoEdit, fallbackPlan, isPremiumStyle } from '../src/editor/autoStyles.ts';
import { TRANSITION_TYPES } from '../src/editor/transitions.ts';
import { EFFECTS } from '../src/editor/effects.ts';
import { CLIP_FILTERS } from '../src/editor/looks.ts';
import { REEL_FONTS } from '../src/editor/fonts.ts';
import { SOUND_EFFECTS } from '../src/editor/sfx.ts';

const PALETTE = { white: '#FFFFFF', gold: '#F5C869', pink: '#E0115F', black: '#101114' };
const project = {
  id: 'p1', title: 'Riya turns 30',
  clips: [
    { shot_index: 0, duration_seconds: 6, video_storage_path: 'u/p1/a.mp4' },
    { shot_index: 1, duration_seconds: 4, video_storage_path: 'u/p1/b.mp4' },
    { shot_index: 2, duration_seconds: 9, video_storage_path: 'u/p1/c.mp4' },
    { shot_index: 3, duration_seconds: 5, video_storage_path: 'u/p1/d.mp4' },
  ],
  storyboard: [],
  soundtrack: { storage_path: 'u/p1/music.m4a', duration_seconds: 60 },
};
const base = () => reconcile(migrateV1(toEditProject(project, {}), {}), project);
const plan = {
  category: 'party', music_mood: 'Happy', ai: true, order: [2, 0, 1, 3],
  clips: [
    { shot_index: 2, best_start: 2, best_end: 7, peak: 4, energy: 'high', caption: '' },
    { shot_index: 0, best_start: 0, best_end: 6, peak: 3, energy: 'mid', caption: 'Friends arrive' },
    { shot_index: 1, best_start: 0, best_end: 4, peak: 2, energy: 'high', caption: '' },
    { shot_index: 3, best_start: 1, best_end: 5, peak: 3, energy: 'low', caption: 'The cake' },
  ],
  titles: { clean: 'Riya turns 30', quick: '30 and thriving', story: 'A night to remember', cinematic: 'Thirty', hype: 'Party time', luxury: 'Thirty' },
  summary: 'A party reel.',
};

test('every style uses things that exist', () => {
  const effects = new Set(EFFECTS.map((effect) => effect.id));
  const filters = new Set(CLIP_FILTERS.map(([id]) => id));
  const sounds = new Set(SOUND_EFFECTS.map((sound) => sound.id));
  assert.equal(AUTO_STYLES.length, 6);
  assert.deepEqual(AUTO_STYLES.map((style) => style.premium), [false, false, false, true, true, true]);
  for (const style of AUTO_STYLES) {
    for (const type of [...style.transitions, ...(style.intro ? [style.intro] : [])]) assert.ok(TRANSITION_TYPES.includes(type), `${style.id}: ${type}`);
    for (const id of Object.values(style.effects)) assert.ok(effects.has(id), `${style.id}: ${id}`);
    if (style.filter) assert.ok(filters.has(style.filter.presetId), `${style.id}: ${style.filter.presetId}`);
    if (style.whoosh) assert.ok(sounds.has(style.whoosh));
    for (const text of [style.title, style.captions].filter(Boolean)) {
      const font = REEL_FONTS.find((entry) => entry.id === text.fontId);
      assert.ok(font, `${style.id}: font ${text.fontId}`);
      assert.ok(font.weights.includes(text.weight), `${style.id}: ${text.fontId} weight ${text.weight}`);
    }
  }
  assert.ok(isPremiumStyle('cinematic') && !isPremiumStyle('clean') && !isPremiumStyle(undefined));
});

test('each style builds a full, valid edit from one plan', () => {
  const doc = base();
  const beats = Array.from({ length: 120 }, (_, index) => index * 0.5);
  const lengths = {};
  for (const style of AUTO_STYLES) {
    const edit = buildAutoEdit(doc, plan, style, beats);
    const main = mainItems(edit);
    assert.deepEqual(main.map((item) => item.shotIndex), [2, 0, 1, 3], `${style.id}: hook first, every clip once`);
    for (const item of main) {
      assert.ok(item.inPoint >= 0 && item.outPoint <= item.sourceDuration + 1e-6 && item.outPoint > item.inPoint, `${style.id}: trim inside the clip`);
      assert.ok(SPEEDS.includes(item.speed));
      if (style.filter) assert.equal(item.filter.presetId, style.filter.presetId);
    }
    assert.equal(main[0].transitionIn?.type, style.intro, `${style.id}: intro`);
    assert.ok(main.slice(1).every((item) => item.transitionIn), `${style.id}: a transition at every cut`);
    const texts = getTrack(edit, 'text').items;
    assert.equal(texts.filter((item) => item.role === 'title').length, 1);
    assert.equal(texts.filter((item) => item.role === 'caption').length, 2, 'the AI captions');
    const music = getTrack(edit, 'audio').items.find((item) => item.role === 'music');
    assert.equal(music.volume, style.musicVolume);
    assert.equal(edit.meta.autoStyle, style.id);
    assert.equal(toExportPayload(edit, project, PALETTE).auto_style, style.id);
    lengths[style.id] = main[main.length - 1].start + main[main.length - 1].duration;
  }
  assert.ok(lengths.hype < lengths.clean && lengths.clean < lengths.luxury, `fast styles are shorter: ${JSON.stringify(lengths)}`);
});

test('premium styles add slow motion; switching styles does not mix them', () => {
  const doc = base();
  const cinematic = buildAutoEdit(doc, plan, AUTO_STYLES.find((style) => style.id === 'cinematic'));
  const slow = mainItems(cinematic).filter((item) => item.speed === 0.5);
  assert.equal(slow.length, 1);
  assert.equal(slow[0].shotIndex, 1, 'the liveliest clip after the hook');
  assert.equal(slow[0].smoothSlowMo, true);
  const clean = buildAutoEdit(cinematic, plan, AUTO_STYLES[0]);
  assert.ok(mainItems(clean).every((item) => !item.effect && !item.adjust && item.speed === 1 && !item.smoothSlowMo));
  assert.equal(getTrack(clean, 'audio').items.filter((item) => item.role === 'sfx').length, 0, 'auto whooshes removed');
});

test('repeats are left out and text keeps off the subject and the app buttons', () => {
  const doc = base();
  const withDrop = { ...plan, clips: plan.clips.map((clip) => (clip.shot_index === 1 ? { ...clip, drop: true } : clip.shot_index === 3 ? { ...clip, text_zone: 'top' } : clip)) };
  const edit = buildAutoEdit(doc, withDrop, AUTO_STYLES[0]);
  assert.deepEqual(mainItems(edit).map((item) => item.shotIndex), [2, 0, 3]);
  const captions = getTrack(edit, 'text').items.filter((item) => item.role === 'caption');
  assert.equal(captions.find((item) => item.shotIndex === 3).y, 22, 'top zone');
  assert.ok(captions.every((item) => item.y <= 74), 'above the Reels buttons');
  const allDropped = { ...plan, clips: plan.clips.map((clip) => ({ ...clip, drop: true })) };
  assert.equal(mainItems(buildAutoEdit(doc, allDropped, AUTO_STYLES[0])).length, 4, 'never an empty reel');
});

test('cuts move to a nearby quiet moment in the sound', () => {
  const doc = base();
  const quiet = { ...plan, clips: plan.clips.map((clip) => (clip.shot_index === 0 ? { ...clip, cut_points: [1.6, 4.3] } : clip)) };
  const plain = mainItems(buildAutoEdit(doc, plan, AUTO_STYLES[0])).find((item) => item.shotIndex === 0);
  const snapped = mainItems(buildAutoEdit(doc, quiet, AUTO_STYLES[0])).find((item) => item.shotIndex === 0);
  assert.ok(Math.abs(plain.inPoint - 1.72) < 0.01 && Math.abs(plain.outPoint - 4.92) < 0.01, `${plain.inPoint}-${plain.outPoint}`);
  assert.equal(snapped.inPoint, 1.6);
  assert.equal(snapped.outPoint, 4.92, 'no quiet moment near the end: unchanged');
});

test('works without AI and without music', () => {
  const noMusic = { ...project, soundtrack: null };
  const doc = reconcile(migrateV1(toEditProject(noMusic, {}), {}), noMusic);
  const fallback = fallbackPlan(doc, 'Riya turns 30 at home today');
  assert.deepEqual(fallback.order, [0, 1, 2, 3]);
  const edit = buildAutoEdit(doc, fallback, AUTO_STYLES[1]);
  assert.equal(mainItems(edit).length, 4);
  assert.equal(getTrack(edit, 'text').items[0].text, 'Riya turns 30 at home');
  assert.ok(edit.meta.clipVolume >= 0.8, 'clip sound stays up when there is no music');
});
