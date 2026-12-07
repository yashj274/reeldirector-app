// Music and voiceover levels over time. No React imports: tests run this in Node.
// The export applies the same linear fades (backend `_audio_timing_filter`).
import type { AudioItem } from './types';

export const MAX_FADE = 5;

/** Where an audio item stops on the timeline: its own end or the end of the reel, whichever is first. */
export function audioEnd(item: Pick<AudioItem, 'start' | 'duration'>, reelEnd: number) {
  return Math.min(item.start + item.duration, reelEnd);
}

/** Fade lengths that fit inside the item's audible span. */
export function fadeSpans(item: Pick<AudioItem, 'start' | 'duration' | 'fadeIn' | 'fadeOut'>, reelEnd: number) {
  const span = Math.max(0, audioEnd(item, reelEnd) - item.start);
  const fadeIn = Math.max(0, Math.min(MAX_FADE, item.fadeIn || 0, span / 2));
  const fadeOut = Math.max(0, Math.min(MAX_FADE, item.fadeOut || 0, span / 2));
  return { fadeIn, fadeOut, end: item.start + span };
}

/** The item's level (0 – 1) at timeline time `time`, fades included. */
export function gainAt(item: Pick<AudioItem, 'start' | 'duration' | 'fadeIn' | 'fadeOut' | 'volume'>, time: number, reelEnd: number) {
  const { fadeIn, fadeOut, end } = fadeSpans(item, reelEnd);
  if (time < item.start || time >= end) return 0;
  let level = Math.max(0, Math.min(1, item.volume));
  if (fadeIn > 0) level *= Math.min(1, (time - item.start) / fadeIn);
  if (fadeOut > 0) level *= Math.min(1, (end - time) / fadeOut);
  return level;
}

/** Beat marks to draw on the timeline, as timeline times inside the item. */
export function beatMarks(item: Pick<AudioItem, 'start' | 'duration' | 'inPoint' | 'beats'>, reelEnd: number, limit = 1500) {
  const end = audioEnd(item, reelEnd);
  const marks: number[] = [];
  for (const beat of item.beats || []) {
    const time = beat - item.inPoint + item.start;
    if (time < item.start || time > end) continue;
    marks.push(Math.round(time * 1000) / 1000);
    if (marks.length >= limit) break;
  }
  return marks;
}
