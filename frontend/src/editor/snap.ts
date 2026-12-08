// Snapping to music beats and cuts while editing, and lining cuts up with the beat.
// No React imports: tests run this in Node.
import { reflowMain } from './editDoc.ts';
import type { VideoItem } from './types';

/** The nearest target within `tolerance` seconds, or the time unchanged. */
export function snapTime(time: number, targets: number[], tolerance: number) {
  let best: number | null = null;
  for (const target of targets) {
    if (Math.abs(target - time) <= tolerance && (best === null || Math.abs(target - time) < Math.abs(best - time))) best = target;
  }
  return best === null ? { time, snapped: false } : { time: best, snapped: true };
}

/** Where cuts sit on the timeline: the middle of each transition, or the plain joint. */
export function cutTimes(items: VideoItem[]) {
  return items.slice(1).map((item, index) => {
    const before = items[index];
    const overlap = Math.max(0, before.start + before.duration - item.start);
    return Math.round((item.start + overlap / 2) * 1000) / 1000;
  });
}

/**
 * Move each clip's end so the cut after it (the middle of its transition, if any) lands
 * on a beat. Each clip may change by at most 35% and never past its recording.
 * Returns the new out points by item id.
 */
export function beatAlignedOutPoints(items: VideoItem[], beats: number[]) {
  const sorted = beats.filter(Number.isFinite).sort((a, b) => a - b);
  let current = reflowMain(items);
  const result = new Map<string, number>();
  for (let index = 0; index < current.length - 1; index += 1) {
    const item = current[index];
    const next = current[index + 1];
    const overlap = Math.max(0, item.start + item.duration - next.start);
    const cut = item.start + item.duration - overlap / 2;
    const low = item.start + Math.max(0.5, item.duration * 0.65) - overlap / 2;
    const high = item.start + Math.min(item.duration * 1.35, (item.sourceDuration - item.inPoint) / item.speed) - overlap / 2;
    const beat = sorted.filter((value) => value >= low && value <= high)
      .reduce<number | null>((best, value) => (best === null || Math.abs(value - cut) < Math.abs(best - cut) ? value : best), null);
    if (beat === null) continue;
    const duration = beat + overlap / 2 - item.start;
    const outPoint = Math.round((item.inPoint + duration * item.speed) * 1000) / 1000;
    if (outPoint - item.inPoint < 0.3 || outPoint > item.sourceDuration + 1e-6) continue;
    result.set(item.id, outPoint);
    current = reflowMain(current.map((clip) => (clip.id === item.id ? { ...clip, outPoint } : clip)));
  }
  return result;
}
