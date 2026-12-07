/** Pure helpers for camera zoom: buttons, pinch, trackpad pinch and digital crop. */

export const MIN_ZOOM_FACTOR = 1;
export const MAX_DIGITAL_ZOOM_FACTOR = 3;

export function clampZoomFactor(factor: number, min = MIN_ZOOM_FACTOR, max = MAX_DIGITAL_ZOOM_FACTOR) {
  if (!Number.isFinite(factor)) return min;
  return Math.min(max, Math.max(min, factor));
}

type Touch = { pageX: number; pageY: number };

export function touchDistance(touches: ArrayLike<Touch>): number | null {
  if (!touches || touches.length < 2) return null;
  const a = touches[0];
  const b = touches[1];
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
}

/** Zoom after a two-finger pinch: spreading the fingers to twice the distance doubles the zoom. */
export function pinchZoomFactor(startFactor: number, startDistance: number, distance: number, min = MIN_ZOOM_FACTOR, max = MAX_DIGITAL_ZOOM_FACTOR) {
  if (!(startDistance > 0) || !(distance > 0)) return clampZoomFactor(startFactor, min, max);
  return clampZoomFactor(startFactor * (distance / startDistance), min, max);
}

/** Trackpad pinch in desktop browsers arrives as wheel events with ctrlKey set; negative deltaY zooms in. */
export function wheelZoomFactor(current: number, deltaY: number, min = MIN_ZOOM_FACTOR, max = MAX_DIGITAL_ZOOM_FACTOR) {
  return clampZoomFactor(current * Math.exp(-deltaY / 100), min, max);
}

/** expo-camera's `zoom` prop is 0–1. The app's Android buttons use 2x → 0.25 and 3x → 0.5, so keep that scale. */
export function nativeZoomForFactor(factor: number) {
  return Math.min(1, Math.max(0, (factor - 1) / 4));
}

/** Label for the zoom pill: the preset button it matches, or the exact value while pinching. */
export function zoomLabelFor(factor: number, presets: { label: string; factor: number }[]) {
  const match = presets.find((preset) => Math.abs(preset.factor - factor) < 0.05);
  if (match) return match.label;
  return `${(Math.round(factor * 10) / 10).toFixed(1)}x`;
}

/** Source rectangle for a centred digital crop of a `width` × `height` frame. */
export function digitalCropRect(width: number, height: number, factor: number) {
  const f = Math.max(1, factor);
  const sw = width / f;
  const sh = height / f;
  return { sx: (width - sw) / 2, sy: (height - sh) / 2, sw, sh };
}
