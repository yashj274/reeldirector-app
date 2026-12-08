import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toEditProject } from '../src/editor/project.ts';
import {
  docDuration, duplicateItem, getTrack, locate, mainItems, migrateV1, moveMainItem, reconcile, removeEmptyText, removeItem,
  setSpeed, splitItem, toExportPayload, toLegacySettings, trimPatch,
} from '../src/editor/editDoc.ts';

const PALETTE = { white: '#FFFFFF', gold: '#F5C869', pink: '#E0115F', black: '#101114' };
const project = {
  id: 'p1',
  clips: [
    { shot_index: 0, duration_seconds: 6, video_storage_path: 'u/p1/a.mp4' },
    { shot_index: 1, duration_seconds: 4, video_storage_path: 'u/p1/b.mp4' },
  ],
  storyboard: [{ on_screen_text: 'Hello' }, { on_screen_text: '' }],
  soundtrack: { storage_path: 'u/p1/music.m4a', duration_seconds: 30 },
};
const settings = {
  clip_order: [0, 1],
  clip_edits: [
    { shot_index: 0, included: true, trim_start_seconds: 1, trim_end_seconds: 5, playback_rate: 1 },
    { shot_index: 1, included: true, trim_start_seconds: 0, trim_end_seconds: 4, playback_rate: 2 },
  ],
  clip_splits: { 0: [3] },
  title_text: 'Title', title_position: 'top', music_volume: 30, original_volume: 70,
};

function migrated() {
  return reconcile(migrateV1(toEditProject(project, settings), settings), project);
}

test('migration keeps trims, speed and split points as separate clips', () => {
  const doc = migrated();
  const main = mainItems(doc);
  assert.deepEqual(main.map((item) => [item.shotIndex, item.inPoint, item.outPoint, item.start, item.duration]), [
    [0, 1, 3, 0, 2], [0, 3, 5, 2, 2], [1, 0, 4, 4, 2],
  ]);
  assert.equal(docDuration(doc), 6);
  assert.equal(doc.version, 2);
  assert.equal(doc.meta.clipVolume, 0.7);
  assert.deepEqual(doc.meta.knownShots, [0, 1]);
  assert.equal(getTrack(doc, 'audio').items[0].role, 'music');
});

test('split, duplicate, delete and reorder keep the main track gap-free', () => {
  let doc = migrated();
  const first = mainItems(doc)[0];
  const split = splitItem(doc, first.id, 1);
  assert.ok(split);
  doc = split.doc;
  assert.deepEqual(mainItems(doc).slice(0, 2).map((item) => [item.inPoint, item.outPoint]), [[1, 2], [2, 3]]);
  assert.equal(splitItem(doc, first.id, 0.1), null, 'cuts too close to an edge are refused');
  const dup = duplicateItem(doc, mainItems(doc)[3].id);
  doc = dup.doc;
  assert.equal(mainItems(doc).length, 5);
  assert.equal(docDuration(doc), 8);
  doc = removeItem(doc, mainItems(doc)[0].id);
  doc = moveMainItem(doc, mainItems(doc)[3].id, 0);
  const main = mainItems(doc);
  main.forEach((item, index) => {
    const expected = index ? main[index - 1].start + main[index - 1].duration : 0;
    assert.ok(Math.abs(item.start - expected) < 1e-6);
  });
  assert.equal(main[0].shotIndex, 1);
});

test('speed changes the clip length on the timeline, not its source range', () => {
  let doc = migrated();
  const item = mainItems(doc)[0];
  doc = setSpeed(doc, item.id, 0.5);
  assert.deepEqual([mainItems(doc)[0].duration, mainItems(doc)[0].inPoint, mainItems(doc)[0].outPoint], [4, 1, 3]);
  assert.equal(setSpeed(doc, item.id, 3), doc, 'unsupported speeds are ignored');
});

test('locate maps timeline time to the source time of the right clip', () => {
  const doc = migrated();
  assert.deepEqual(pick(locate(doc, 2.5)), [1, 3.5]);
  assert.deepEqual(pick(locate(doc, 5)), [2, 2]);
  assert.deepEqual(pick(locate(doc, 99)), [2, 4]);
});
const pick = (value) => [value.index, value.sourceTime];

test('edge trims are clamped to the source and a minimum length', () => {
  const clip = { type: 'video', id: 'v', start: 0, duration: 2, inPoint: 1, outPoint: 3, speed: 1, sourceDuration: 6, volume: 1, src: 'x' };
  assert.deepEqual(trimPatch(clip, 'start', -5), { inPoint: 0 });
  assert.deepEqual(trimPatch(clip, 'start', 5), { inPoint: 2.75 });
  assert.deepEqual(trimPatch(clip, 'end', 10), { outPoint: 6 });
  const text = { type: 'text', id: 't', start: 2, duration: 3 };
  assert.deepEqual(trimPatch(text, 'start', -1), { start: 1, duration: 4 });
  assert.deepEqual(trimPatch(text, 'end', -10), { duration: 0.25 });
  const music = { type: 'audio', id: 'm', start: 1, duration: 5, inPoint: 2, sourceDuration: 8, volume: 1 };
  assert.deepEqual(trimPatch(music, 'start', 1), { start: 2, duration: 4, inPoint: 3 });
  assert.deepEqual(trimPatch(music, 'end', 10), { duration: 6 });
});

test('a retake resets the clip range and a new recording is appended once', () => {
  let doc = migrated();
  doc = removeItem(doc, mainItems(doc)[2].id); // the user deleted shot 1
  const later = {
    ...project,
    clips: [
      { shot_index: 0, duration_seconds: 9, video_storage_path: 'u/p1/a-retake.mp4' },
      project.clips[1],
      { shot_index: 2, duration_seconds: 3, video_storage_path: 'u/p1/c.mp4' },
    ],
    soundtrack: null,
  };
  const next = reconcile(doc, later);
  const main = mainItems(next);
  assert.deepEqual(main.map((item) => [item.shotIndex, item.src, item.inPoint, item.outPoint]), [
    [0, 'u/p1/a-retake.mp4', 0, 9], [0, 'u/p1/a-retake.mp4', 0, 9], [2, 'u/p1/c.mp4', 0, 3],
  ]);
  assert.equal(getTrack(next, 'audio').items.length, 0, 'removed music disappears from the audio track');
});

test('export payload carries the exact timeline and legacy settings', () => {
  let doc = migrated();
  doc = duplicateItem(doc, mainItems(doc)[2].id).doc;
  const payload = toExportPayload(doc, project, PALETTE);
  assert.equal(payload.segments.length, 4);
  assert.deepEqual(payload.segments[3], { shot_index: 1, trim_start_seconds: 0, trim_end_seconds: 4, playback_rate: 2, volume: 1, filter_preset: 'original', brightness: 0, filter_intensity: 1, transition_in: null });
  assert.equal(payload.text_items[0].text, 'Title');
  assert.equal(payload.text_items[0].kind, 'title');
  assert.equal(payload.audio_items[0].role, 'music');
  assert.equal(payload.audio_items[0].duration, 8, 'music is clipped to the reel length');
  const legacy = toLegacySettings(doc, project, PALETTE);
  assert.deepEqual(legacy.clip_order, [0, 1]);
  assert.deepEqual(legacy.clip_splits, { 0: [3] });
  assert.equal(legacy.title_position, 'top');
  assert.equal(legacy.music_volume, 30);
});

test('the ruler and the clips share one seconds-to-pixels scale', async () => {
  const { pxPerSecond, rulerTicks, secondsToPx, timecode } = await import('../src/editor/timelineScale.ts');
  for (const zoom of [0.25, 1, 3.7]) {
    const pps = pxPerSecond(zoom);
    const { step, ticks } = rulerTicks(12, pps);
    assert.ok(step * pps >= 56, 'labels never crowd');
    for (const tick of ticks) assert.equal(tick.x, secondsToPx(tick.time, pps));
    const doc = migrated();
    const last = mainItems(doc).at(-1);
    assert.equal(secondsToPx(last.start + last.duration, pps), secondsToPx(docDuration(doc), pps));
  }
  assert.equal(timecode(64.25), '1:04.3');
});

test('music deleted from the timeline stays deleted; a newly chosen file is added', () => {
  let doc = migrated();
  const music = getTrack(doc, 'audio').items[0];
  doc = removeItem(doc, music.id);
  assert.equal(getTrack(reconcile(doc, project), 'audio').items.length, 0);
  const replaced = reconcile(doc, { ...project, soundtrack: { storage_path: 'u/p1/new.m4a', duration_seconds: 12 } });
  assert.deepEqual(getTrack(replaced, 'audio').items.map((item) => [item.src, item.duration]), [['u/p1/new.m4a', 12]]);
});

test('music level defaults to the old editor default when none was saved', () => {
  const noLevel = { ...settings, music_volume: undefined };
  const doc = migrateV1(toEditProject(project, noLevel), noLevel);
  assert.equal(getTrack(doc, 'audio').items[0].volume, 0.25);
  const fraction = { ...settings, music_volume: 0.4 };
  assert.equal(getTrack(migrateV1(toEditProject(project, fraction), fraction), 'audio').items[0].volume, 0.4);
});

test('empty text items are removed unless they are the one being typed into', () => {
  const base = migrated();
  const text = getTrack(base, 'text');
  const filled = text.items[0];
  const blank = { ...filled, id: 'blank', text: '' };
  const spaces = { ...filled, id: 'spaces', text: '   ' };
  const doc = { ...base, tracks: base.tracks.map((track) => (track.kind === 'text' ? { ...track, items: [filled, blank, spaces] } : track)) };

  assert.deepEqual(getTrack(removeEmptyText(doc), 'text').items.map((item) => item.id), [filled.id]);
  assert.deepEqual(getTrack(removeEmptyText(doc, 'blank'), 'text').items.map((item) => item.id), [filled.id, 'blank']);
  const clean = removeEmptyText(doc);
  assert.equal(removeEmptyText(clean), clean, 'no change keeps the same document');
});

test('switching a take to its stabilized copy keeps the trims; a retake resets them', async () => {
  const { reconcile: sync } = await import('../src/editor/editDoc.ts');
  const take = { shot_index: 0, clip_id: 't1', duration_seconds: 4, video_storage_path: 'u/p/a.mp4' };
  const start = sync({ version: 2, id: 'd', aspect: '9:16', fps: 30, resolution: '1080p', meta: {}, tracks: [] }, { clips: [take] });
  const trimmed = { ...start, tracks: start.tracks.map((track) => track.kind === 'main'
    ? { ...track, items: track.items.map((item) => ({ ...item, inPoint: 1, outPoint: 3 })) } : track) };
  const steady = sync(trimmed, { clips: [{ ...take, video_storage_path: 'u/p/a-steady.mp4', original_storage_path: 'u/p/a.mp4', stabilized_storage_path: 'u/p/a-steady.mp4' }] });
  const item = steady.tracks.find((track) => track.kind === 'main').items[0];
  assert.equal(item.src, 'u/p/a-steady.mp4');
  assert.deepEqual([item.inPoint, item.outPoint], [1, 3]);
  const back = sync(steady, { clips: [{ ...take, original_storage_path: 'u/p/a.mp4', stabilized_storage_path: 'u/p/a-steady.mp4' }] });
  assert.deepEqual([back.tracks.find((track) => track.kind === 'main').items[0].inPoint], [1]);
  const retake = sync(steady, { clips: [{ ...take, clip_id: 't2', video_storage_path: 'u/p/b.mp4' }] });
  assert.equal(retake.tracks.find((track) => track.kind === 'main').items[0].inPoint, 0);
});
