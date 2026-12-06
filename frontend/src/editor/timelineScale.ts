// One seconds-to-pixels scale for everything drawn on the timeline: the ruler,
// clip widths, item positions and drag distances all go through these functions.

export const BASE_PX_PER_SECOND = 48;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 6;

export function clampZoom(zoom: number) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number.isFinite(zoom) ? zoom : 1));
}
export function pxPerSecond(zoom: number) {
  return BASE_PX_PER_SECOND * clampZoom(zoom);
}
export function secondsToPx(seconds: number, pps: number) {
  return seconds * pps;
}
export function pxToSeconds(px: number, pps: number) {
  return px / pps;
}

const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120];

/** Ruler marks: a labelled mark every `step` seconds (at least `minLabelPx` apart) and minor marks between. */
export function rulerTicks(duration: number, pps: number, minLabelPx = 56) {
  const step = STEPS.find((value) => value * pps >= minLabelPx) ?? STEPS[STEPS.length - 1];
  const minor = step / (step * pps >= 120 ? 4 : 2);
  const end = Math.max(0, duration);
  const ticks: { time: number; x: number; major: boolean }[] = [];
  const count = Math.floor(end / minor + 1e-6);
  for (let index = 0; index <= count; index += 1) {
    const time = Math.round(index * minor * 1000) / 1000;
    ticks.push({ time, x: secondsToPx(time, pps), major: Math.abs(time / step - Math.round(time / step)) < 1e-6 });
  }
  return { step, ticks };
}

/** Ruler label: 0:05, 1:30, or 2.5s for sub-second steps. */
export function rulerLabel(time: number, step: number) {
  if (step < 1) return `${Number(time.toFixed(2))}s`;
  const seconds = Math.round(time);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Timecode for the transport bar: 0:04.2 */
export function timecode(time: number) {
  const safe = Math.max(0, Number.isFinite(time) ? time : 0);
  const minutes = Math.floor(safe / 60);
  const seconds = safe - minutes * 60;
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
}
