// Pure operations on the timeline edit document (edit_json, version 2).
// No React or React Native imports here: tests run this file directly in Node.
import { animationIn, animationOut } from './textAnim.ts';
import { textEffect } from './textEffects.ts';
import { cleanMotion, withCrop } from './motion.ts';
import { effectFades, effectInfo, effectMotion, effectSeconds, hasFx } from './effects.ts';
import { jointOverlap, normalizeTransition, transitionPayload } from './transitions.ts';
import type {
  AudioItem, EditMeta, EditProject, ImageItem, TextItem, Track, TrackItem, TrackKind, Transition, VideoItem,
} from './types';

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
/** Shortest item the timeline allows, in timeline seconds. */
export const MIN_ITEM = 0.25;
/** Shown (greyed) where a new, still-empty text item sits. Never saved as the item's text. */
export const TEXT_PLACEHOLDER = 'Your text';
export const TRACK_ORDER: TrackKind[] = ['main', 'overlay', 'text', 'audio'];

export const DEFAULT_META: EditMeta = {
  look: 'cinematic', pacing: 'balanced', fitMode: 'fill', renderProvider: 'ffmpeg', clipVolume: 0.8, knownShots: [],
};

// Text sizes are stored as % of the frame's shorter edge. These are the three
// named sizes the export renderer understands, per text role.
export const TEXT_SIZES = {
  title: { small: 4.2, medium: 5.8, large: 7.4 },
  caption: { small: 3.4, medium: 4.6, large: 6.2 },
} as const;
export type SizeName = 'small' | 'medium' | 'large';

const round = (value: number, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const finite = (value: unknown, fallback: number) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
let idCounter = 0;
export function newId(prefix: string) {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

// ---------------------------------------------------------------- reading

export function getTrack(doc: EditProject, kind: TrackKind): Track {
  return doc.tracks.find((track) => track.kind === kind) || { id: kind, kind, items: [] };
}
export function mainItems(doc: EditProject) {
  return getTrack(doc, 'main').items as VideoItem[];
}
export function findItem(doc: EditProject, id: string | null | undefined) {
  if (!id) return null;
  for (const track of doc.tracks) {
    const item = track.items.find((value) => value.id === id);
    if (item) return { track, item };
  }
  return null;
}
/** Length of the reel: the end of the main track. */
export function docDuration(doc: EditProject) {
  const items = mainItems(doc);
  const last = items[items.length - 1];
  return last ? round(last.start + last.duration) : 0;
}
/** The main-track item playing at a timeline time, and the matching time inside its source file. */
export function locate(doc: EditProject, time: number) {
  const items = mainItems(doc);
  if (!items.length) return null;
  const t = clamp(finite(time, 0), 0, docDuration(doc));
  let index = items.findIndex((item) => t < item.start + item.duration - 1e-6);
  if (index < 0) index = items.length - 1;
  const item = items[index];
  const local = clamp(t - item.start, 0, item.duration);
  return { index, item, sourceTime: round(item.inPoint + local * item.speed, 4) };
}
/** Items of a track visible at a timeline time. */
export function activeAt<T extends TrackItem>(items: T[], time: number) {
  return items.filter((item) => time >= item.start && time < item.start + item.duration);
}

// ---------------------------------------------------------------- writing

function withItems(doc: EditProject, kind: TrackKind, items: TrackItem[]): EditProject {
  const exists = doc.tracks.some((track) => track.kind === kind);
  const tracks = exists
    ? doc.tracks.map((track) => (track.kind === kind ? { ...track, items } : track))
    : [...doc.tracks, { id: kind, kind, items }];
  return { ...doc, tracks };
}

/**
 * The main track has no gaps: each clip starts where the previous one ends, or, when
 * a transition joins them, that many seconds earlier, so the two clips overlap while
 * the transition plays (as in CapCut and Instagram Edits).
 */
export function reflowMain(items: VideoItem[]): VideoItem[] {
  const durations = items.map((item) => {
    if (item.freeze) return round(clamp(item.freeze, MIN_ITEM, MAX_FREEZE));
    const speed = SPEEDS.includes(item.speed as any) ? item.speed : 1;
    return round(Math.max(0.05, (item.outPoint - item.inPoint) / speed));
  });
  let cursor = 0;
  return items.map((item, index) => {
    const speed = SPEEDS.includes(item.speed as any) ? item.speed : 1;
    // On the first clip the transition is an intro from black: it overlaps nothing.
    const transition = normalizeTransition(item.transitionIn);
    const overlap = transition && index ? jointOverlap(transition.duration, durations[index - 1], durations[index]) : 0;
    const start = round(Math.max(0, cursor - overlap));
    const next: VideoItem = { ...item, speed, start, duration: durations[index], transitionIn: transition ?? undefined };
    if (!transition) delete (next as any).transitionIn;
    cursor = start + durations[index];
    return next;
  });
}

/** The overlap (seconds) between clip `index` and the clip before it; 0 for a plain cut. */
/** Seconds of the first clip's intro from black (0 = none); half the clip at most, like a joint. */
export function introSeconds(items: VideoItem[]) {
  const transition = items[0] ? normalizeTransition(items[0].transitionIn) : null;
  return transition ? jointOverlap(transition.duration, items[0].duration, items[0].duration) : 0;
}

export function overlapBefore(items: VideoItem[], index: number) {
  if (index < 1 || !items[index] || !items[index - 1]) return 0;
  return round(Math.max(0, items[index - 1].start + items[index - 1].duration - items[index].start));
}

function setMain(doc: EditProject, items: VideoItem[]) {
  return withItems(doc, 'main', reflowMain(items));
}

export function updateItem(doc: EditProject, id: string, patch: Partial<TrackItem>): EditProject {
  const found = findItem(doc, id);
  if (!found) return doc;
  const items = found.track.items.map((item) => (item.id === id ? ({ ...item, ...patch } as TrackItem) : item));
  return found.track.kind === 'main' ? setMain(doc, items as VideoItem[]) : withItems(doc, found.track.kind, items);
}

export function removeItem(doc: EditProject, id: string): EditProject {
  const found = findItem(doc, id);
  if (!found) return doc;
  const items = found.track.items.filter((item) => item.id !== id);
  return found.track.kind === 'main' ? setMain(doc, items as VideoItem[]) : withItems(doc, found.track.kind, items);
}

/**
 * Drop text items with no visible text. `keepId` is the item being typed into right now:
 * it may be empty while its drawer is open. Returns the same doc when nothing changes.
 */
export function removeEmptyText(doc: EditProject, keepId: string | null = null): EditProject {
  const items = getTrack(doc, 'text').items as TextItem[];
  const kept = items.filter((item) => item.id === keepId || (item.text || '').trim().length > 0);
  return kept.length === items.length ? doc : withItems(doc, 'text', kept);
}

/** Copy an item. A clip copy goes right after the original; other items are placed just after it in time. */
export const MAX_FREEZE = 10;
export const FREEZE_SECONDS = 2;

/**
 * Freeze frame (like Edits): hold the frame under the playhead for 2 s. The clip is split
 * at the playhead and the still goes between the halves (at an edge: before or after it).
 */
export function addFreezeFrame(doc: EditProject, id: string, time: number): { doc: EditProject; id: string } | null {
  const found = findItem(doc, id);
  if (!found || found.item.type !== 'video' || found.item.freeze) return null;
  const item = found.item;
  const local = clamp(time - item.start, 0, item.duration);
  const at = item.reverse ? item.outPoint - local * item.speed : item.inPoint + local * item.speed;
  const frameAt = round(clamp(at, item.inPoint, Math.max(item.inPoint, item.outPoint - 0.05)), 4);
  const still: VideoItem = {
    ...item, id: newId('video'), inPoint: frameAt, outPoint: round(frameAt + 0.1, 4), speed: 1, volume: 0, freeze: FREEZE_SECONDS,
    motion: undefined, effect: undefined, transitionIn: undefined, smoothSlowMo: undefined,
  } as VideoItem;
  for (const key of ['motion', 'effect', 'transitionIn', 'smoothSlowMo', 'reverse'] as const) delete (still as any)[key];
  const split = splitItem(doc, id, time);
  let items = mainItems(split ? split.doc : doc);
  const anchor = split ? split.id : id;
  const index = items.findIndex((value) => value.id === anchor);
  const before = split ? true : local < item.duration / 2;
  items = [...items.slice(0, before ? index : index + 1), still, ...items.slice(before ? index : index + 1)];
  return { doc: setMain(split ? split.doc : doc, items), id: still.id };
}

/**
 * Extract audio (like Edits): the clip's sound becomes its own item on the audio track, in
 * the same place, and the clip goes silent. Only for clips at normal speed, forwards.
 */
export function extractAudio(doc: EditProject, id: string): { doc: EditProject; id: string } | null {
  const found = findItem(doc, id);
  if (!found || found.item.type !== 'video') return null;
  const item = found.item;
  if (item.freeze || item.reverse || item.speed !== 1 || item.shotIndex === undefined || (item.volume ?? 1) <= 0) return null;
  const sound: AudioItem = {
    id: newId('audio'), type: 'audio', role: 'clip', src: item.src, shotIndex: item.shotIndex, sourceDuration: item.sourceDuration,
    start: item.start, duration: item.duration, inPoint: item.inPoint, volume: item.volume ?? 1,
  };
  const silent = updateItem(doc, id, { volume: 0 } as Partial<VideoItem>);
  return { doc: withItems(silent, 'audio', [...getTrack(silent, 'audio').items, sound]), id: sound.id };
}

/** Speaker icon (main, audio) or eye icon (overlay, text) on a track, like Edits. */
export function toggleTrack(doc: EditProject, kind: TrackKind): EditProject {
  const flag = kind === 'main' || kind === 'audio' ? 'muted' : 'hidden';
  return { ...doc, tracks: doc.tracks.map((track) => (track.kind === kind ? { ...track, [flag]: !track[flag] || undefined } : track)) };
}
/** The doc as the preview draws it: hidden tracks have no items. */
export function visibleDoc(doc: EditProject): EditProject {
  return doc.tracks.some((track) => track.hidden) ? { ...doc, tracks: doc.tracks.map((track) => (track.hidden ? { ...track, items: [] } : track)) } : doc;
}

/** "Apply to all clips": copy these fields of one clip onto every clip on the main track. */
export function applyToAllClips(doc: EditProject, id: string, keys: readonly ('filter' | 'brightness' | 'adjust' | 'effect')[]): EditProject {
  const source = mainItems(doc).find((item) => item.id === id);
  if (!source) return doc;
  const items = mainItems(doc).map((item) => {
    if (item.id === id) return item;
    const next: VideoItem = { ...item };
    for (const key of keys) {
      const value = source[key];
      if (value === undefined) delete (next as any)[key];
      else (next as any)[key] = JSON.parse(JSON.stringify(value));
    }
    return next;
  });
  return setMain(doc, items);
}

/** The look of a clip or text, for Copy style / Paste style (like Edits). */
export type ItemStyle = { kind: 'video' | 'text'; patch: Record<string, unknown> };
const STYLE_KEYS = {
  video: ['filter', 'brightness', 'adjust', 'effect', 'opacity'],
  text: ['fontId', 'weight', 'italic', 'size', 'color', 'effect', 'animationIn', 'animationOut', 'opacity'],
} as const;
export function copyStyle(item: TrackItem): ItemStyle | null {
  if (item.type !== 'video' && item.type !== 'text') return null;
  const patch: Record<string, unknown> = {};
  for (const key of STYLE_KEYS[item.type]) patch[key] = (item as any)[key];
  return { kind: item.type, patch: JSON.parse(JSON.stringify(patch)) };
}
/** Applies a copied style to an item of the same kind; null when the kinds differ. */
export function pasteStyle(doc: EditProject, id: string, style: ItemStyle): EditProject | null {
  const found = findItem(doc, id);
  if (!found || found.item.type !== style.kind) return null;
  return updateItem(doc, id, JSON.parse(JSON.stringify(style.patch)) as Partial<TrackItem>);
}

export function duplicateItem(doc: EditProject, id: string): { doc: EditProject; id: string | null } {
  const found = findItem(doc, id);
  if (!found) return { doc, id: null };
  const copy = { ...found.item, id: newId(found.item.type) } as TrackItem;
  delete (copy as any).signed_url;
  const index = found.track.items.findIndex((item) => item.id === id);
  if (found.track.kind === 'main') {
    const items = [...found.track.items] as VideoItem[];
    items.splice(index + 1, 0, copy as VideoItem);
    return { doc: setMain(doc, items), id: copy.id };
  }
  copy.start = round(found.item.start + found.item.duration);
  if (found.item.type === 'image') (copy as ImageItem).signed_url = (found.item as ImageItem).signed_url;
  const items = [...found.track.items];
  items.splice(index + 1, 0, copy);
  return { doc: withItems(doc, found.track.kind, items), id: copy.id };
}

/** Cut an item in two at a timeline time. Returns null when the cut is too close to an edge. */
export function splitItem(doc: EditProject, id: string, time: number): { doc: EditProject; id: string } | null {
  const found = findItem(doc, id);
  if (!found) return null;
  const { item, track } = found;
  const local = time - item.start;
  if (local < MIN_ITEM - 1e-6 || item.duration - local < MIN_ITEM - 1e-6) return null;
  if (item.type === 'video' && item.freeze) return null; // a still: change its length instead
  const secondId = newId(item.type);
  let first: TrackItem;
  let second: TrackItem;
  if (item.type === 'video' && item.reverse) {
    // Backwards: the earlier part on the timeline is the later part of the source.
    const cut = round(item.outPoint - local * item.speed, 4);
    first = { ...item, inPoint: cut };
    second = { ...item, id: secondId, outPoint: cut };
  } else if (item.type === 'video') {
    const cut = round(item.inPoint + local * item.speed, 4);
    first = { ...item, outPoint: cut };
    second = { ...item, id: secondId, inPoint: cut };
  } else {
    first = { ...item, duration: round(local) };
    second = { ...item, id: secondId, start: round(time), duration: round(item.duration - local) } as TrackItem;
    if (item.type === 'audio') (second as AudioItem).inPoint = round(item.inPoint + local);
  }
  const items = track.items.flatMap((value) => (value.id === id ? [first, second] : [value]));
  return {
    doc: track.kind === 'main' ? setMain(doc, items as VideoItem[]) : withItems(doc, track.kind, items),
    id: secondId,
  };
}

/** Move a clip to a new position in the main track. */
export function moveMainItem(doc: EditProject, id: string, toIndex: number): EditProject {
  const items = [...mainItems(doc)];
  const from = items.findIndex((item) => item.id === id);
  if (from < 0) return doc;
  const [item] = items.splice(from, 1);
  items.splice(clamp(Math.round(toIndex), 0, items.length), 0, item);
  return setMain(doc, items);
}

export function setSpeed(doc: EditProject, id: string, speed: number) {
  return SPEEDS.includes(speed as any) ? updateItem(doc, id, { speed } as Partial<VideoItem>) : doc;
}

export function setVolume(doc: EditProject, id: string, volume: number) {
  return updateItem(doc, id, { volume: clamp(round(volume, 2), 0, 1) } as Partial<VideoItem>);
}

/**
 * New values for an item whose edge was dragged by `delta` timeline seconds,
 * starting from `base` (the item as it was when the drag began).
 */
export function trimPatch(base: TrackItem, edge: 'start' | 'end', delta: number, sourceDurationLimit?: number): Partial<TrackItem> {
  if (base.type === 'video' && base.freeze) {
    // A freeze frame: dragging either edge changes how long it holds.
    return { freeze: round(clamp(base.freeze + (edge === 'end' ? delta : -delta), MIN_ITEM, MAX_FREEZE)) } as Partial<VideoItem>;
  }
  if (base.type === 'video') {
    const sourceEnd = Math.max(base.outPoint, sourceDurationLimit || base.sourceDuration || base.outPoint);
    const minSource = MIN_ITEM * base.speed;
    if (base.reverse) {
      // Backwards: the timeline's start edge is the source's out point, its end edge the in point.
      if (edge === 'start') return { outPoint: round(clamp(base.outPoint - delta * base.speed, base.inPoint + minSource, sourceEnd), 4) } as Partial<VideoItem>;
      return { inPoint: round(clamp(base.inPoint - delta * base.speed, 0, base.outPoint - minSource), 4) } as Partial<VideoItem>;
    }
    if (edge === 'start') {
      return { inPoint: round(clamp(base.inPoint + delta * base.speed, 0, base.outPoint - minSource), 4) } as Partial<VideoItem>;
    }
    return { outPoint: round(clamp(base.outPoint + delta * base.speed, base.inPoint + minSource, sourceEnd), 4) } as Partial<VideoItem>;
  }
  const end = base.start + base.duration;
  if (edge === 'start') {
    let start = clamp(base.start + delta, 0, end - MIN_ITEM);
    if (base.type === 'audio') start = Math.max(start, base.start - base.inPoint);
    const patch: Partial<TrackItem> = { start: round(start), duration: round(end - start) };
    if (base.type === 'audio') (patch as Partial<AudioItem>).inPoint = round(base.inPoint + (start - base.start));
    return patch;
  }
  let duration = Math.max(MIN_ITEM, base.duration + delta);
  if (base.type === 'audio' && base.sourceDuration > 0) duration = Math.min(duration, base.sourceDuration - base.inPoint);
  return { duration: round(duration) };
}

/** Move a timed (non-main) item so it starts at `start`. */
export function moveTimedItem(doc: EditProject, id: string, start: number) {
  const found = findItem(doc, id);
  if (!found || found.track.kind === 'main') return doc;
  return updateItem(doc, id, { start: round(Math.max(0, start)) });
}

/** Point a clip at a different recorded shot, keeping its length where the new source allows. */
export function replaceSource(doc: EditProject, id: string, clip: { shotIndex: number; src: string; sourceDuration: number }) {
  const found = findItem(doc, id);
  if (!found || found.item.type !== 'video') return doc;
  const item = found.item;
  const sourceDuration = Math.max(MIN_ITEM, clip.sourceDuration || 5);
  const outPoint = Math.min(sourceDuration, item.outPoint - item.inPoint);
  return updateItem(doc, id, {
    src: clip.src, shotIndex: clip.shotIndex, sourceDuration, inPoint: 0, outPoint: Math.max(MIN_ITEM, outPoint),
  } as Partial<VideoItem>);
}

export function appendClip(doc: EditProject, clip: { shotIndex: number; src: string; sourceDuration: number }, volume = 1) {
  const item = makeVideoItem(clip, volume);
  return { doc: setMain(doc, [...mainItems(doc), item]), id: item.id };
}

function makeVideoItem(clip: { shotIndex: number; src: string; sourceDuration: number }, volume = 1): VideoItem {
  const sourceDuration = Math.max(MIN_ITEM, clip.sourceDuration || 5);
  return {
    id: newId('video'), type: 'video', src: clip.src, shotIndex: clip.shotIndex, sourceDuration,
    start: 0, duration: sourceDuration, inPoint: 0, outPoint: sourceDuration, speed: 1, volume,
  };
}

export function addItem(doc: EditProject, kind: Exclude<TrackKind, 'main'>, item: TrackItem) {
  return withItems(doc, kind, [...getTrack(doc, kind).items, item]);
}

/** Set the transition into clip `id` (from the clip before it). */
export function setTransition(doc: EditProject, id: string, transition: Transition): EditProject {
  const items = mainItems(doc);
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return doc;
  const next = normalizeTransition(transition) ?? undefined;
  return setMain(doc, items.map((item) => (item.id === id ? { ...item, transitionIn: next } : item)));
}

/** Use one transition at every joint. */
export function setAllTransitions(doc: EditProject, transition: Transition): EditProject {
  const items = mainItems(doc).map((item, index) => ({
    ...item, transitionIn: index ? normalizeTransition(transition) ?? undefined : item.transitionIn, // the intro keeps its own
  }));
  return setMain(doc, items);
}

export function setMeta(doc: EditProject, patch: Partial<EditMeta>): EditProject {
  return { ...doc, meta: { ...DEFAULT_META, ...doc.meta, ...patch } };
}

/** Replace the main track with one clip per shot, as the AI first cut or the old per-shot model describes it. */
export function mainFromShotEdits(doc: EditProject, order: number[], edits: { shot_index: number; trim_start_seconds: number; trim_end_seconds: number; playback_rate?: number }[]) {
  const byShot = new Map(mainItems(doc).filter((item) => item.shotIndex !== undefined).map((item) => [item.shotIndex!, item]));
  const editByShot = new Map(edits.map((edit) => [Number(edit.shot_index), edit]));
  const items: VideoItem[] = [];
  for (const shot of order) {
    const existing = byShot.get(shot);
    const edit = editByShot.get(shot);
    if (!existing || !edit) continue;
    const limit = existing.sourceDuration || existing.outPoint;
    const inPoint = clamp(finite(edit.trim_start_seconds, 0), 0, limit - MIN_ITEM);
    const outPoint = clamp(finite(edit.trim_end_seconds, limit), inPoint + MIN_ITEM, limit);
    const speed = SPEEDS.includes(Number(edit.playback_rate) as any) ? Number(edit.playback_rate) : existing.speed;
    items.push({ ...existing, id: newId('video'), inPoint, outPoint, speed });
  }
  return items.length ? setMain(doc, items) : doc;
}

// ---------------------------------------------------------------- migration and reconciliation

type ClipInfo = { shotIndex: number; src: string; sourceDuration: number };

function projectClips(project: any): ClipInfo[] {
  return (Array.isArray(project?.clips) ? project.clips : []).flatMap((clip: any, index: number) => {
    const shot = Number.isInteger(Number(clip?.shot_index)) ? Number(clip.shot_index) : index;
    return clip?.video_storage_path ? [{ shotIndex: shot, src: String(clip.video_storage_path), sourceDuration: Math.max(MIN_ITEM, finite(clip.duration_seconds, 5)) }] : [];
  });
}

/**
 * Turn a version-1 document (built from the old per-shot settings) into version 2:
 * mark each clip with its shot, apply saved split points, and carry the reel-wide
 * settings into `meta`.
 */
export function migrateV1(v1: EditProject, settings: Record<string, any>): EditProject {
  const splits: Record<string, number[]> = settings?.clip_splits || {};
  const main = (getTrack(v1, 'main').items as VideoItem[]).flatMap((item) => {
    const shot = item.shotIndex ?? Number(String(item.id).replace(/^shot-/, ''));
    const brightness = (settings?.clip_edits || []).find((edit: any) => Number(edit.shot_index) === shot)?.brightness;
    const base: VideoItem = { ...item, shotIndex: Number.isInteger(shot) ? shot : undefined, brightness: finite(brightness, 0) || undefined, volume: 1 };
    const points = (splits[String(shot)] || splits[shot as any] || []).map(Number)
      .filter((point: number) => point > base.inPoint + 0.05 && point < base.outPoint - 0.05).sort((a: number, b: number) => a - b);
    const cuts = [base.inPoint, ...points, base.outPoint];
    return cuts.slice(0, -1).map((inPoint, part) => ({ ...base, id: part ? `${base.id}-${part}` : base.id, inPoint, outPoint: cuts[part + 1] }));
  });
  const text = (getTrack(v1, 'text').items as TextItem[]).map((item) => ({
    ...item,
    role: item.role || (String(item.id).startsWith('caption-') ? 'caption' as const : 'title' as const),
    shotIndex: item.shotIndex ?? (String(item.id).startsWith('caption-') ? Number(String(item.id).slice(8)) : undefined),
  }));
  const meta: EditMeta = {
    look: String(settings?.editing_style || DEFAULT_META.look),
    pacing: ['relaxed', 'balanced', 'fast'].includes(settings?.pacing) ? settings.pacing : 'balanced',
    fitMode: settings?.fit_mode === 'fit' ? 'fit' : 'fill',
    renderProvider: settings?.render_provider === 'creatomate' ? 'creatomate' : 'ffmpeg',
    clipVolume: clamp(finite(settings?.original_volume, 80) > 1 ? finite(settings?.original_volume, 80) / 100 : finite(settings?.original_volume, 0.8), 0, 1),
    knownShots: [],
  };
  // Version 1 cut music to the reel length at save time; let it run to the end of
  // its file instead, so it still covers the reel when clips are added later.
  // Old settings stored levels as 0–100 (sometimes 0–1) and treated a missing level as the editor default.
  const level = (value: unknown, fallback: number) => {
    const number = Number(value);
    if (value === undefined || value === null || value === '' || !Number.isFinite(number)) return fallback;
    return clamp(number > 1 ? number / 100 : number, 0, 1);
  };
  const audio = (getTrack(v1, 'audio').items as AudioItem[]).map((item) => ({
    ...item,
    volume: item.role === 'music' ? level(settings?.music_volume, 0.25) : item.role === 'voiceover' ? level(settings?.voiceover_volume, 1) : item.volume,
    duration: round(item.sourceDuration > item.inPoint ? item.sourceDuration - item.inPoint : Math.max(item.duration, 600)),
  }));
  let doc: EditProject = { ...v1, version: 2, meta };
  doc = withItems(doc, 'main', reflowMain(main));
  doc = withItems(doc, 'text', text);
  doc = withItems(doc, 'audio', audio);
  return { ...doc, tracks: TRACK_ORDER.map((kind) => getTrack(doc, kind)) };
}

/**
 * Bring a saved document in line with the project as it is now: retakes change a
 * clip's file, newly recorded shots are appended once, and music or voiceover
 * added or removed elsewhere is reflected on the audio track.
 */
export function reconcile(doc: EditProject, project: any): EditProject {
  const clips = projectClips(project);
  const byShot = new Map(clips.map((clip) => [clip.shotIndex, clip]));
  const bySrc = new Map(clips.map((clip) => [clip.src, clip]));
  const meta = { ...DEFAULT_META, ...doc.meta };
  const known = new Set(meta.knownShots || []);

  const main = mainItems(doc).flatMap((item): VideoItem[] => {
    const clip = (item.shotIndex !== undefined ? byShot.get(item.shotIndex) : undefined) || bySrc.get(item.src);
    if (!clip) return [];
    known.add(clip.shotIndex);
    if (clip.src !== item.src) {
      // A retake replaced the recording: the old in/out points no longer apply.
      return [{ ...item, src: clip.src, shotIndex: clip.shotIndex, sourceDuration: clip.sourceDuration, inPoint: 0, outPoint: clip.sourceDuration }];
    }
    const outPoint = Math.min(item.outPoint, Math.max(clip.sourceDuration, item.inPoint + MIN_ITEM));
    return [{ ...item, shotIndex: clip.shotIndex, sourceDuration: clip.sourceDuration, outPoint }];
  });
  for (const clip of clips) {
    if (known.has(clip.shotIndex)) continue;
    main.push(makeVideoItem(clip));
    known.add(clip.shotIndex);
  }
  let next = withItems({ ...doc, version: 2, meta: { ...meta, knownShots: [...known].sort((a, b) => a - b) } }, 'main', reflowMain(main));

  const reel = docDuration(next);
  const knownAudio = new Set(meta.knownAudio || []);
  const audio = (getTrack(next, 'audio').items as AudioItem[]).filter((item) => item.role === 'sfx'
    || (item.role === 'clip' && clips.some((clip) => clip.src === item.src)) || !!audioSource(project, item.role));
  for (const role of ['music', 'voiceover'] as const) {
    const source = audioSource(project, role);
    if (!source) continue;
    const existing = audio.findIndex((item) => item.role === role);
    const sourceDuration = finite(source.duration_seconds, 0);
    if (existing < 0) {
      // Deleted from the timeline earlier: leave it out.
      if (knownAudio.has(source.storage_path)) continue;
      knownAudio.add(source.storage_path);
      audio.push({
        id: role, type: 'audio', role, src: source.storage_path, sourceDuration, start: 0, inPoint: 0,
        duration: round(sourceDuration > 0 ? sourceDuration : Math.max(reel, 600)), volume: role === 'music' ? 0.25 : 1,
      });
    } else if (audio[existing].src !== source.storage_path) {
      knownAudio.add(source.storage_path);
      audio[existing] = { ...audio[existing], src: source.storage_path, sourceDuration, inPoint: 0, duration: round(sourceDuration > 0 ? sourceDuration : Math.max(reel, 600)) };
    }
  }
  for (const item of audio) knownAudio.add(item.src);
  next = withItems({ ...next, meta: { ...next.meta!, knownAudio: [...knownAudio] } }, 'audio', audio);
  return { ...next, tracks: TRACK_ORDER.map((kind) => getTrack(next, kind)) };
}

function audioSource(project: any, role: string) {
  const value = role === 'music' ? project?.soundtrack : role === 'voiceover' ? project?.voiceover : null;
  return value?.storage_path ? value : null;
}

/** Remove temporary preview URLs before saving. */
export function forStorage(doc: EditProject): EditProject {
  return {
    ...doc,
    tracks: doc.tracks.map((track) => ({
      ...track,
      items: track.items.map((item) => {
        const { signed_url: _signed, ...rest } = item as any;
        return rest as TrackItem;
      }),
    })),
  };
}

// ---------------------------------------------------------------- export and the legacy settings

export function sizeName(item: TextItem): SizeName {
  const scale = TEXT_SIZES[item.role === 'caption' ? 'caption' : 'title'];
  return (Object.entries(scale) as [SizeName, number][])
    .reduce((best, entry) => (Math.abs(entry[1] - item.size) < Math.abs(best[1] - item.size) ? entry : best))[0];
}

export function colorName(hex: string, palette: Record<string, string>) {
  const match = Object.entries(palette).find(([, value]) => value.toLowerCase() === String(hex).toLowerCase());
  return match ? match[0] : 'white';
}

const LEGACY_FONT = (font: string) => font || 'inter';

/**
 * The per-shot settings the previous editor stored in `edit_settings`. Older app
 * builds read these, and the export request carries them for older servers.
 * Duplicated clips and per-clip volume cannot be expressed here; the export's
 * `segments` field carries the exact timeline.
 */
export function toLegacySettings(doc: EditProject, project: any, palette: Record<string, string>) {
  const meta = { ...DEFAULT_META, ...doc.meta };
  const main = mainItems(doc);
  const clips = projectClips(project);
  const order = [...new Set(main.map((item) => item.shotIndex).filter((shot): shot is number => shot !== undefined))];
  const clip_order = [...order, ...clips.map((clip) => clip.shotIndex).filter((shot) => !order.includes(shot))];
  const clip_splits: Record<number, number[]> = {};
  main.forEach((item, index) => {
    const previous = main[index - 1];
    if (previous && previous.shotIndex === item.shotIndex && item.shotIndex !== undefined && Math.abs(previous.outPoint - item.inPoint) < 0.001) {
      (clip_splits[item.shotIndex] ||= []).push(item.inPoint);
    }
  });
  const clip_edits = clips.map((clip) => {
    const items = main.filter((item) => item.shotIndex === clip.shotIndex);
    const first = items[0];
    return {
      shot_index: clip.shotIndex,
      included: items.length > 0,
      trim_start_seconds: items.length ? Math.min(...items.map((item) => item.inPoint)) : 0,
      trim_end_seconds: items.length ? Math.max(...items.map((item) => item.outPoint)) : clip.sourceDuration,
      filter_preset: first?.filter?.presetId || 'original',
      brightness: first?.brightness || 0,
      playback_rate: first?.speed || 1,
    };
  });
  const texts = getTrack(doc, 'text').items as TextItem[];
  const title = texts.find((item) => item.role !== 'caption');
  const captions = texts.filter((item) => item.role === 'caption' && item.shotIndex !== undefined);
  const caption_edits = captions.flatMap((item) => {
    const owner = main.find((clip) => clip.shotIndex === item.shotIndex);
    if (!owner) return [];
    const start = clamp(item.start - owner.start, 0, Math.max(0, owner.duration - 0.15));
    return [{
      shot_index: item.shotIndex!, start_seconds: round(start), end_seconds: round(clamp(start + item.duration, start + 0.15, owner.duration)),
      position_x: item.x, position_y: item.y, size: sizeName(item), font: LEGACY_FONT(item.fontId),
    }];
  });
  const audio = getTrack(doc, 'audio').items as AudioItem[];
  const music = audio.find((item) => item.role === 'music');
  const voice = audio.find((item) => item.role === 'voiceover');
  return {
    aspect_ratio: doc.aspect, resolution: doc.resolution, fps: doc.fps,
    fit_mode: meta.fitMode, render_provider: meta.renderProvider, editing_style: meta.look, pacing: meta.pacing,
    clip_order, clip_edits, clip_splits,
    title_text: title?.text || '', title_font: LEGACY_FONT(title?.fontId || 'inter'), title_style_id: 'custom',
    title_animation: title?.animationIn || 'fade',
    title_position: !title ? 'bottom' : title.y < 33 ? 'top' : title.y < 66 ? 'center' : 'bottom',
    title_color: title ? colorName(title.color, palette) : 'white', title_size: title ? sizeName(title) : 'medium',
    music_volume: Math.round((music?.volume ?? 0.25) * 100),
    voiceover_volume: Math.round((voice?.volume ?? 1) * 100),
    original_volume: Math.round(meta.clipVolume * 100),
    captions_enabled: caption_edits.length > 0, caption_edits,
  };
}

/** The export request: legacy fields plus the exact timeline (segments, text items, audio items). */
export function toExportPayload(doc: EditProject, project: any, palette: Record<string, string>) {
  const duration = docDuration(doc);
  const segments = mainItems(doc).filter((item) => item.shotIndex !== undefined).map((item, index) => ({
    shot_index: item.shotIndex!, trim_start_seconds: round(item.inPoint, 4), trim_end_seconds: round(item.outPoint, 4),
    ...(item.freeze ? { freeze: round(clamp(item.freeze, MIN_ITEM, MAX_FREEZE), 2) } : {}),
    ...(item.reverse && !item.freeze ? { reverse: true } : {}),
    playback_rate: item.speed, volume: getTrack(doc, 'main').muted ? 0 : clamp(item.volume ?? 1, 0, 1),
    filter_preset: item.filter?.presetId || 'original', brightness: clamp(item.brightness || 0, -0.5, 0.5),
    filter_intensity: round(clamp(item.filter?.intensity ?? 1, 0, 1), 2),
    transition_in: transitionPayload(item.transitionIn), // on the first clip: an intro from black
    // The clip's keyframes with its effect's zoom on top; the preview uses the same keys.
    ...(cleanMotion(effectMotion(withCrop(item.motion, item.crop), item.effect, item.duration)) ? { motion: cleanMotion(effectMotion(withCrop(item.motion, item.crop), item.effect, item.duration)) } : {}),
    ...(effectFades(item.effect, item.duration).fadeIn ? { fade_in: effectFades(item.effect, item.duration).fadeIn } : {}),
    ...(effectFades(item.effect, item.duration).fadeOut ? { fade_out: effectFades(item.effect, item.duration).fadeOut } : {}),
    ...(hasFx(item.effect) || effectInfo(item.effect?.id)?.style ? { effect: { id: item.effect!.id, duration: effectSeconds(item.effect, item.duration) } } : {}),
    ...(item.smoothSlowMo && item.speed < 1 ? { smooth_slow_motion: true } : {}),
    ...((item.opacity ?? 1) < 1 ? { opacity: round(clamp(item.opacity ?? 1, 0, 1), 2) } : {}),
    ...(item.adjust && Object.values(item.adjust).some(Boolean) ? { adjust: item.adjust } : {}),
  }));
  const text_items = (getTrack(doc, 'text').hidden ? [] : getTrack(doc, 'text').items as TextItem[])
    .filter((item) => item.text.trim() && item.start < duration)
    .map((item) => ({
      kind: item.role === 'caption' ? 'caption' : 'title', text: item.text.trim().slice(0, 180),
      start: round(item.start), duration: round(Math.min(item.duration, duration - item.start)),
      font: item.fontId, size: sizeName(item), color: colorName(item.color, palette),
      // Exact size and colour; the named ones stay for older servers.
      size_pct: round(item.size, 2), color_hex: /^#[0-9a-f]{6}$/i.test(item.color) ? item.color.toUpperCase() : undefined,
      x: round(clamp(item.x, 0, 100), 2), y: round(clamp(item.y, 0, 100), 2),
      animation: animationIn(item), animation_out: animationOut(item), effect: textEffect(item),
      ...((item.opacity ?? 1) < 1 ? { opacity: round(clamp(item.opacity ?? 1, 0, 1), 2) } : {}),
    }));
  const audioTrack = getTrack(doc, 'audio').muted ? [] : getTrack(doc, 'audio').items as AudioItem[];
  const sound_effects = audioTrack.filter((item) => item.role === 'sfx' && item.start < duration)
    .map((item) => ({ role: 'sfx', sfx: item.src, start: round(item.start), volume: clamp(item.volume, 0, 1) }));
  const clip_sounds = audioTrack.filter((item) => item.role === 'clip' && item.shotIndex !== undefined && item.start < duration)
    .map((item) => ({
      role: 'clip', shot_index: item.shotIndex, start: round(item.start), duration: round(Math.min(item.duration, duration - item.start)),
      in_point: round(item.inPoint, 4), volume: clamp(item.volume, 0, 1),
      fade_in: round(clamp(item.fadeIn || 0, 0, 5), 2), fade_out: round(clamp(item.fadeOut || 0, 0, 5), 2),
    }));
  const audio_items = audioTrack
    .filter((item) => item.role === 'music' || item.role === 'voiceover')
    .filter((item) => item.start < duration)
    .map((item) => ({
      role: item.role, start: round(item.start), duration: round(Math.min(item.duration, duration - item.start)),
      in_point: round(item.inPoint), volume: clamp(item.volume, 0, 1),
      fade_in: round(clamp(item.fadeIn || 0, 0, 5), 2), fade_out: round(clamp(item.fadeOut || 0, 0, 5), 2),
    }));
  const look_intensity = round(clamp(doc.meta?.lookIntensity ?? 1, 0, 1), 2);
  return {
    ...toLegacySettings(doc, project, palette), segments, text_items, audio_items: [...audio_items, ...sound_effects, ...clip_sounds], look_intensity,
    ...(doc.meta?.cleanVoice ? { clean_voice: true } : {}),
    ...(doc.meta?.autoStyle ? { auto_style: doc.meta.autoStyle } : {}),
  };
}
