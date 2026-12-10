// Keyframed zoom and position for a clip (Ken Burns, pans, punch-ins, custom keyframes).
// No React imports: tests run this in Node. backend/render_motion.py mirrors motionAt().
//
// A key's `t` is a share of the clip's length on the timeline (0 = its first frame,
// 1 = its last), so trimming or changing speed keeps the move's shape. `scale` ≥ 1 zooms
// in; `x`/`y` move the view across the frame (shares of the frame, limited so the frame
// always stays filled).

export type MotionKey = { t: number; scale: number; x: number; y: number };
export type MotionState = { scale: number; x: number; y: number };

export const MAX_SCALE = 3;
export const IDENTITY: MotionState = { scale: 1, x: 0, y: 0 };

const round = (value: number) => Math.round(value * 10000) / 10000;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const smooth = (u: number) => u * u * (3 - 2 * u);

/** The furthest the view can move at a zoom without showing an edge. */
export function panLimit(scale: number) {
  return Math.max(0, (1 - 1 / Math.max(1, scale)) / 2);
}

export function cleanKey(key: Partial<MotionKey>): MotionKey {
  const scale = clamp(Number(key.scale) || 1, 1, MAX_SCALE);
  const limit = panLimit(scale);
  return {
    t: round(clamp(Number(key.t) || 0, 0, 1)), scale: round(scale),
    x: round(clamp(Number(key.x) || 0, -limit, limit)), y: round(clamp(Number(key.y) || 0, -limit, limit)),
  };
}

export function cleanMotion(keys: unknown): MotionKey[] | undefined {
  if (!Array.isArray(keys) || !keys.length) return undefined;
  const clean = keys.slice(0, 24).map((key) => cleanKey(key as Partial<MotionKey>)).sort((a, b) => a.t - b.t);
  const unique = clean.filter((key, index) => index === 0 || key.t - clean[index - 1].t > 1e-3);
  return unique.some((key) => key.scale !== 1 || key.x !== 0 || key.y !== 0) ? unique : undefined;
}

/** View at share u (0..1) of the clip: eased between keys, held before the first and after the last. */
export function motionAt(keys: MotionKey[] | undefined, u: number): MotionState {
  if (!keys?.length) return IDENTITY;
  const t = clamp(u, 0, 1);
  if (t <= keys[0].t) return { scale: keys[0].scale, x: keys[0].x, y: keys[0].y };
  const last = keys[keys.length - 1];
  if (t >= last.t) return { scale: last.scale, x: last.x, y: last.y };
  const next = keys.findIndex((key) => key.t >= t);
  const a = keys[next - 1];
  const b = keys[next];
  const k = smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
  return { scale: a.scale + (b.scale - a.scale) * k, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/**
 * Crop (like Edits): a fixed zoom and position under the clip's own moves. Returns the
 * keys the preview and the export play: the crop alone, or each key on top of the crop.
 */
export function withCrop(keys: MotionKey[] | undefined, crop: MotionState | undefined): MotionKey[] | undefined {
  if (!crop) return keys;
  const base = cleanKey({ t: 0, ...crop });
  if (base.scale === 1 && base.x === 0 && base.y === 0) return keys;
  if (!keys?.length) return [base];
  return keys.map((key) => {
    const scale = clamp(base.scale * key.scale, 1, MAX_SCALE);
    const limit = panLimit(scale);
    return { t: key.t, scale: round(scale), x: round(clamp(base.x + key.x, -limit, limit)), y: round(clamp(base.y + key.y, -limit, limit)) };
  });
}

export type MotionPreset = { id: string; label: string; icon: string; keys: MotionKey[] };
export const MOTION_PRESETS: MotionPreset[] = [
  { id: 'zoom_in', label: 'Zoom in', icon: 'add-circle-outline', keys: [{ t: 0, scale: 1, x: 0, y: 0 }, { t: 1, scale: 1.25, x: 0, y: 0 }] },
  { id: 'zoom_out', label: 'Zoom out', icon: 'remove-circle-outline', keys: [{ t: 0, scale: 1.25, x: 0, y: 0 }, { t: 1, scale: 1, x: 0, y: 0 }] },
  { id: 'punch_in', label: 'Punch in', icon: 'flash-outline', keys: [{ t: 0, scale: 1, x: 0, y: 0 }, { t: 0.12, scale: 1.35, x: 0, y: 0 }, { t: 1, scale: 1.4, x: 0, y: 0 }] },
  { id: 'pan_left', label: 'Pan left', icon: 'arrow-back-outline', keys: [{ t: 0, scale: 1.2, x: 0.08, y: 0 }, { t: 1, scale: 1.2, x: -0.08, y: 0 }] },
  { id: 'pan_right', label: 'Pan right', icon: 'arrow-forward-outline', keys: [{ t: 0, scale: 1.2, x: -0.08, y: 0 }, { t: 1, scale: 1.2, x: 0.08, y: 0 }] },
  { id: 'pan_up', label: 'Rise', icon: 'arrow-up-outline', keys: [{ t: 0, scale: 1.2, x: 0, y: 0.08 }, { t: 1, scale: 1.2, x: 0, y: -0.08 }] },
  { id: 'pan_down', label: 'Drop', icon: 'arrow-down-outline', keys: [{ t: 0, scale: 1.2, x: 0, y: -0.08 }, { t: 1, scale: 1.2, x: 0, y: 0.08 }] },
  { id: 'drift', label: 'Drift', icon: 'navigate-outline', keys: [{ t: 0, scale: 1.12, x: -0.04, y: 0.03 }, { t: 1, scale: 1.22, x: 0.04, y: -0.03 }] },
];

export function presetFor(keys: MotionKey[] | undefined) {
  if (!keys?.length) return 'none';
  const found = MOTION_PRESETS.find((preset) => JSON.stringify(preset.keys) === JSON.stringify(keys));
  return found ? found.id : 'custom';
}

/** Add or update the key at share u (keys within 2% of the clip merge). */
export function setKeyAt(keys: MotionKey[] | undefined, u: number, state: Partial<MotionState>): MotionKey[] {
  const current = motionAt(keys, u);
  const key = cleanKey({ t: u, ...current, ...state });
  const others = (keys || []).filter((item) => Math.abs(item.t - key.t) > 0.02);
  // A first custom key also pins the start, so the move goes somewhere instead of holding.
  const base = others.length || key.t < 0.02 ? others : [cleanKey({ t: 0, ...IDENTITY })];
  return [...base, key].sort((a, b) => a.t - b.t);
}

export function removeKeyAt(keys: MotionKey[] | undefined, u: number) {
  return cleanMotion((keys || []).filter((item) => Math.abs(item.t - u) > 0.02));
}

/** CSS transform for the clip layer (preview): zoom about the centre, then move the view. */
export function motionCss(state: MotionState, width: number, height: number) {
  if (state.scale === 1 && state.x === 0 && state.y === 0) return '';
  return ` scale(${state.scale.toFixed(4)}) translate(${(-state.x * width).toFixed(2)}px, ${(-state.y * height).toFixed(2)}px)`;
}
