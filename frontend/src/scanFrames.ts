// Frame selection for the environment scan. The screen decodes a small thumbnail of
// each captured photo; these helpers decide whether that view is sharp enough and
// different enough from the last kept view to be worth sending to the AI.

export const MAX_SCAN_FRAMES = 8;
export const MIN_SCAN_FRAMES = 6;
// Frames go to the AI with their longest side at this size, which keeps the cost
// of a full 8-frame scan to a few thousand input tokens.
export const SCAN_FRAME_MAX_SIDE = 768;
// Width of the thumbnail used for the sharpness and similarity checks.
export const SCAN_THUMB_WIDTH = 96;

// Below this Laplacian variance a thumbnail is treated as blurry, whatever else was seen.
const MIN_SHARPNESS = 25;
// A view much softer than the sharpest one seen so far is probably motion blur.
const RELATIVE_SHARPNESS = 0.35;
// Mean per-pixel difference (0–255) below which two views count as the same angle.
const MIN_DIFFERENCE = 12;
// After this many rejections in a row, keep the next distinct view anyway, so a
// plain or dim room can still finish the scan.
export const MAX_CONSECUTIVE_REJECTIONS = 4;

export type ScanThumb = { gray: Uint8Array; width: number; height: number };
export type FrameVerdict = 'keep' | 'blurry' | 'duplicate';

export function toGrayscale(rgba: Uint8Array, width: number, height: number): ScanThumb {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return { gray, width, height };
}

/** Variance of the Laplacian: high for crisp edges, low for blurred or flat images. */
export function sharpness({ gray, width, height }: ScanThumb): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const lap = gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * gray[i];
      sum += lap;
      sumSq += lap * lap;
      count += 1;
    }
  }
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

/** Mean absolute difference per pixel (0–255). Different-sized thumbnails count as different. */
export function frameDifference(a: ScanThumb, b: ScanThumb): number {
  if (a.width !== b.width || a.height !== b.height) return 255;
  let total = 0;
  for (let i = 0; i < a.gray.length; i += 1) total += Math.abs(a.gray[i] - b.gray[i]);
  return total / a.gray.length;
}

export function judgeScanFrame(
  thumb: ScanThumb,
  previous: ScanThumb | null,
  bestSharpness: number,
  consecutiveRejections: number,
): { verdict: FrameVerdict; sharpness: number } {
  const value = sharpness(thumb);
  if (previous && frameDifference(thumb, previous) < MIN_DIFFERENCE) {
    return { verdict: 'duplicate', sharpness: value };
  }
  const blurry = value < MIN_SHARPNESS || value < bestSharpness * RELATIVE_SHARPNESS;
  if (blurry && consecutiveRejections < MAX_CONSECUTIVE_REJECTIONS) {
    return { verdict: 'blurry', sharpness: value };
  }
  return { verdict: 'keep', sharpness: value };
}

/** The resize that brings a photo's longest side down to `maxSide` (no upscaling). */
export function fitWithin(width: number, height: number, maxSide = SCAN_FRAME_MAX_SIDE): { width: number } | { height: number } | null {
  if (!width || !height || Math.max(width, height) <= maxSide) return null;
  return width >= height ? { width: maxSide } : { height: maxSide };
}
