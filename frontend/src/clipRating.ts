// On-device clip rating. Runs right after a shot on a few small greyscale frames
// sampled from the clip, so the creator sees a score within a second, before the
// AI review (composition, framing, shot match) arrives.
//
// Pure functions only: the screen does the frame decoding (see camera/clipFrames.ts).

import { sharpness, type ScanThumb } from './scanFrames.ts';

export type { ScanThumb };

/** Width of the greyscale thumbnail used for sharpness and exposure. */
export const RATING_THUMB_WIDTH = 240;
/** Seconds between a sampled frame and its companion, used to measure shake. */
export const COMPANION_GAP_SECONDS = 0.1;
/** Longest side of the JPEG frames sent to the AI review. */
export const REVIEW_FRAME_MAX_SIDE = 640;

export type RatedFrame = {
  time: number;
  thumb: ScanThumb;
  /** A frame COMPANION_GAP_SECONDS later (or earlier near the end), for shake. */
  companion?: { time: number; thumb: ScanThumb } | null;
};

export type IssueCode =
  | 'blurry' | 'soft_focus' | 'too_dark' | 'too_bright' | 'blown_highlights'
  | 'crushed_shadows' | 'flat_light' | 'shaky' | 'slightly_shaky';

export type LocalRating = {
  sharpness_score: number;
  exposure_score: number;
  stability_score: number;
  overall_score: number;
  recommendation: Recommendation;
  issues: IssueCode[];
  /** Raw measurements, sent to the AI review and kept for tuning the thresholds. */
  metrics: {
    laplacian_variance: number;
    mean_luma: number;
    highlight_clip: number;
    shadow_crush: number;
    contrast_range: number;
    motion: number;
    frames: number;
  };
};

export type Recommendation = 'keep' | 'retake_optional' | 'retake_required';

const clamp = (value: number, low = 0, high = 100) => Math.max(low, Math.min(high, value));
const round = (value: number) => Math.round(clamp(value));

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** How many frames to sample for a clip of this length (4–6). */
export function sampleCount(durationSeconds: number): number {
  if (durationSeconds < 2) return 4;
  if (durationSeconds < 6) return 5;
  return 6;
}

/** Evenly spread sample times, each with a companion time for the shake check. */
export function sampleTimes(durationSeconds: number, count = sampleCount(durationSeconds)): { time: number; companion: number }[] {
  const duration = Math.max(0.2, durationSeconds);
  const last = Math.max(0, duration - 0.15);
  const times: { time: number; companion: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const time = Math.min(last, Math.max(0.05, ((i + 0.5) / count) * duration));
    const after = time + COMPANION_GAP_SECONDS;
    const companion = after <= duration - 0.02 ? after : Math.max(0, time - COMPANION_GAP_SECONDS);
    times.push({ time: Number(time.toFixed(3)), companion: Number(companion.toFixed(3)) });
  }
  return times;
}

// ---------- Sharpness ----------

// Laplacian variance on a 240px-wide thumbnail. Below LOW the clip is visibly soft;
// above HIGH it is as crisp as a phone clip gets. Scored on a log scale between them.
const SHARPNESS_LOW = 15;
const SHARPNESS_HIGH = 350;

export function sharpnessScore(variance: number): number {
  if (variance <= SHARPNESS_LOW) return 0;
  return round(((Math.log10(variance) - Math.log10(SHARPNESS_LOW)) / (Math.log10(SHARPNESS_HIGH) - Math.log10(SHARPNESS_LOW))) * 100);
}

// ---------- Exposure ----------

export type ExposureStats = { mean: number; highlightClip: number; shadowCrush: number; range: number };

/** Brightness histogram of all frames together. */
export function exposureStats(thumbs: ScanThumb[]): ExposureStats {
  const histogram = new Array<number>(256).fill(0);
  let total = 0;
  for (const { gray } of thumbs) {
    for (let i = 0; i < gray.length; i += 1) histogram[gray[i]] += 1;
    total += gray.length;
  }
  if (!total) return { mean: 0, highlightClip: 0, shadowCrush: 0, range: 0 };
  let sum = 0;
  let highlights = 0;
  let shadows = 0;
  for (let value = 0; value < 256; value += 1) {
    sum += value * histogram[value];
    if (value >= 250) highlights += histogram[value];
    if (value <= 6) shadows += histogram[value];
  }
  const percentile = (fraction: number) => {
    const target = fraction * total;
    let seen = 0;
    for (let value = 0; value < 256; value += 1) {
      seen += histogram[value];
      if (seen >= target) return value;
    }
    return 255;
  };
  return {
    mean: sum / total,
    highlightClip: highlights / total,
    shadowCrush: shadows / total,
    range: percentile(0.95) - percentile(0.05),
  };
}

export function exposureScore(stats: ExposureStats): { score: number; issues: IssueCode[] } {
  const issues: IssueCode[] = [];
  let penalty = 0;
  if (stats.mean < 70) {
    penalty += (70 - stats.mean) * 1.2;
    if (stats.mean < 55) issues.push('too_dark');
  } else if (stats.mean > 185) {
    penalty += (stats.mean - 185) * 1.2;
    if (stats.mean > 200) issues.push('too_bright');
  }
  if (stats.highlightClip > 0.02) {
    penalty += (stats.highlightClip - 0.02) * 400;
    if (stats.highlightClip > 0.06) issues.push('blown_highlights');
  }
  if (stats.shadowCrush > 0.06) {
    penalty += (stats.shadowCrush - 0.06) * 250;
    if (stats.shadowCrush > 0.15) issues.push('crushed_shadows');
  }
  if (stats.range < 60) {
    penalty += (60 - stats.range) * 0.6;
    if (stats.range < 40) issues.push('flat_light');
  }
  return { score: round(100 - penalty), issues };
}

// ---------- Shake ----------

/** Halve a thumbnail's size by averaging 2×2 blocks (keeps shift search fast). */
export function halfSize({ gray, width, height }: ScanThumb): ScanThumb {
  const w = width >> 1;
  const h = height >> 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * 2) * width + x * 2;
      out[y * w + x] = (gray[i] + gray[i + 1] + gray[i + width] + gray[i + width + 1]) >> 2;
    }
  }
  return { gray: out, width: w, height: h };
}

/**
 * The whole-frame shift (in pixels) that best lines `b` up with `a`, found by
 * comparing every shift up to `maxShift` and refining the best one to sub-pixel.
 */
export function estimateShift(a: ScanThumb, b: ScanThumb, maxShift = 6): { dx: number; dy: number } {
  if (a.width !== b.width || a.height !== b.height) return { dx: 0, dy: 0 };
  const { width, height } = a;
  const margin = maxShift;
  const size = 2 * maxShift + 1;
  const cost = new Float64Array(size * size);
  let best = Infinity;
  let bestX = 0;
  let bestY = 0;
  for (let sy = -maxShift; sy <= maxShift; sy += 1) {
    for (let sx = -maxShift; sx <= maxShift; sx += 1) {
      let total = 0;
      let count = 0;
      for (let y = margin; y < height - margin; y += 1) {
        const rowA = y * width;
        const rowB = (y + sy) * width + sx;
        for (let x = margin; x < width - margin; x += 1) {
          total += Math.abs(a.gray[rowA + x] - b.gray[rowB + x]);
          count += 1;
        }
      }
      const value = count ? total / count : 0;
      cost[(sy + maxShift) * size + (sx + maxShift)] = value;
      if (value < best) { best = value; bestX = sx; bestY = sy; }
    }
  }
  // Fit a parabola through the best cost and its neighbours for sub-pixel precision.
  const at = (sx: number, sy: number) => cost[(sy + maxShift) * size + (sx + maxShift)];
  const refine = (minus: number, centre: number, plus: number) => {
    const denominator = minus - 2 * centre + plus;
    return denominator > 0 ? clamp((minus - plus) / (2 * denominator), -0.5, 0.5) : 0;
  };
  const dx = Math.abs(bestX) < maxShift ? bestX + refine(at(bestX - 1, bestY), best, at(bestX + 1, bestY)) : bestX;
  const dy = Math.abs(bestY) < maxShift ? bestY + refine(at(bestX, bestY - 1), best, at(bestX, bestY + 1)) : bestY;
  return { dx, dy };
}

const MOVING_SHOTS = new Set(['pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'dolly_in', 'dolly_out', 'tracking', 'orbit', 'reveal']);

export function normaliseMovement(movement?: string | null): string {
  return String(movement || 'static').toLowerCase().trim().replace(/[\s-]+/g, '_');
}

/**
 * Camera motion between each frame and its companion, as a share of the frame
 * width per second. A static shot should barely move at all; for a planned pan or
 * dolly only the uneven part of the motion (jitter between samples) counts as shake.
 */
export function shakeMeasure(frames: RatedFrame[], movement?: string | null): number | null {
  const vectors: { vx: number; vy: number }[] = [];
  for (const frame of frames) {
    if (!frame.companion) continue;
    const gap = frame.companion.time - frame.time;
    if (Math.abs(gap) < 0.01) continue;
    const a = halfSize(frame.thumb);
    const b = halfSize(frame.companion.thumb);
    const { dx, dy } = estimateShift(a, b);
    vectors.push({ vx: dx / a.width / gap, vy: dy / a.width / gap });
  }
  if (!vectors.length) return null;
  if (!MOVING_SHOTS.has(normaliseMovement(movement))) {
    return median(vectors.map(({ vx, vy }) => Math.hypot(vx, vy)));
  }
  const meanX = vectors.reduce((sum, v) => sum + v.vx, 0) / vectors.length;
  const meanY = vectors.reduce((sum, v) => sum + v.vy, 0) / vectors.length;
  return median(vectors.map(({ vx, vy }) => Math.hypot(vx - meanX, vy - meanY)));
}

// Motion (share of frame width per second): below STEADY looks locked off;
// at SHAKY and above the clip is uncomfortable to watch.
const STEADY = 0.03;
const SHAKY = 0.3;

export function stabilityScore(motion: number, movement?: string | null): { score: number; issues: IssueCode[] } {
  // Handheld shots are meant to move a little.
  const looseness = normaliseMovement(movement) === 'handheld' ? 1.6 : 1;
  const steady = STEADY * looseness;
  const shaky = SHAKY * looseness;
  const score = motion <= steady ? 100 : round(100 - ((motion - steady) / (shaky - steady)) * 85);
  const issues: IssueCode[] = score < 45 ? ['shaky'] : score < 70 ? ['slightly_shaky'] : [];
  return { score, issues };
}

// ---------- Overall ----------

export function recommend(overall: number, scores: number[]): Recommendation {
  if (overall < 45 || scores.some((score) => score < 25)) return 'retake_required';
  if (overall < 70 || scores.some((score) => score < 50)) return 'retake_optional';
  return 'keep';
}

export function rateClipLocally(frames: RatedFrame[], movement?: string | null): LocalRating | null {
  if (!frames.length) return null;
  const variance = median(frames.map((frame) => sharpness(frame.thumb)));
  const sharp = sharpnessScore(variance);
  const sharpIssues: IssueCode[] = sharp < 35 ? ['blurry'] : sharp < 60 ? ['soft_focus'] : [];
  const stats = exposureStats(frames.map((frame) => frame.thumb));
  const exposure = exposureScore(stats);
  const motion = shakeMeasure(frames, movement);
  // Without companion frames we cannot measure shake; don't punish the clip for it.
  const stability = motion === null ? { score: 80, issues: [] as IssueCode[] } : stabilityScore(motion, movement);
  const overall = round(0.35 * sharp + 0.3 * exposure.score + 0.35 * stability.score);
  return {
    sharpness_score: sharp,
    exposure_score: exposure.score,
    stability_score: stability.score,
    overall_score: overall,
    recommendation: recommend(overall, [sharp, exposure.score, stability.score]),
    issues: [...sharpIssues, ...stability.issues, ...exposure.issues].slice(0, 3),
    metrics: {
      laplacian_variance: Math.round(variance),
      mean_luma: Math.round(stats.mean),
      highlight_clip: Number(stats.highlightClip.toFixed(3)),
      shadow_crush: Number(stats.shadowCrush.toFixed(3)),
      contrast_range: stats.range,
      motion: motion === null ? -1 : Number(motion.toFixed(3)),
      frames: frames.length,
    },
  };
}
