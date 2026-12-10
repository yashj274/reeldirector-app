// Transitions between clips on the main track. No React imports: tests run this in Node.
//
// Like CapCut and Instagram Edits, a transition OVERLAPS the two clips: the next clip
// starts `d` seconds before the previous one ends, both are on screen while the
// transition plays, and the reel gets `d` seconds shorter.
//
// Each transition is a pure function of progress p (0 → 1 across the overlap) that
// says how to draw the outgoing layer A (underneath) and the incoming layer B (on
// top), plus an optional colour wash over both. The preview applies these values
// with CSS; the export (backend/render_transitions.py) draws exactly the same maths
// with OpenCV. Keep the two files identical: a test compares them value by value.

import type { Transition, TransitionType } from './types';

/** How one layer is drawn. Positions are fractions of the frame (x of the width, y of the height). */
export type LayerFx = {
  opacity: number;
  x: number; y: number;
  sx: number; sy: number;
  rot: number;       // degrees, clockwise
  blur: number;      // gaussian standard deviation as a fraction of the frame width
  bright: number;    // brightness multiplier (1 = unchanged)
};
export type Mask =
  | { kind: 'none' }
  | { kind: 'wipe'; from: 'left' | 'right' | 'up' | 'down'; amount: number } // share of the frame B covers
  | { kind: 'circle'; amount: number }                                         // radius as a share of half the diagonal
  | { kind: 'oval'; amount: number }                                           // frame-shaped ellipse; 1 covers the corners
  | { kind: 'oval_out'; amount: number };                                      // B shows outside an ellipse of size 1 - amount
export type TransitionFrame = { a: LayerFx; b: LayerFx; mask: Mask; wash: { color: 'black' | 'white'; alpha: number } | null };

export type TransitionInfo = {
  id: TransitionType; label: string; category: TransitionCategory; seconds: number; icon: string;
  /** 'gl': drawn per pixel (WebGL preview, OpenCV export); otherwise moved layers (CSS preview). */
  engine?: 'gl';
};
export type TransitionCategory = 'Basic' | 'Camera' | 'Blur' | 'Light' | 'Glitch' | 'Distort' | '3D' | 'Slide' | 'Shape';

export const TRANSITION_LIBRARY: TransitionInfo[] = [
  { id: 'dissolve', label: 'Dissolve', category: 'Basic', seconds: 0.6, icon: 'contrast-outline' },
  { id: 'black', label: 'Black fade', category: 'Basic', seconds: 0.7, icon: 'moon-outline' },
  { id: 'white', label: 'White fade', category: 'Basic', seconds: 0.6, icon: 'sunny-outline' },
  { id: 'flash', label: 'Flash', category: 'Light', seconds: 0.4, icon: 'flash-outline' },
  { id: 'blur', label: 'Blur', category: 'Blur', seconds: 0.6, icon: 'water-outline' },
  { id: 'pull_in', label: 'Pull in', category: 'Camera', seconds: 0.5, icon: 'enter-outline' },
  { id: 'pull_out', label: 'Pull out', category: 'Camera', seconds: 0.5, icon: 'exit-outline' },
  { id: 'spin', label: 'Spin', category: 'Camera', seconds: 0.5, icon: 'sync-outline' },
  { id: 'whip_left', label: 'Whip left', category: 'Camera', seconds: 0.35, icon: 'play-back-outline' },
  { id: 'whip_right', label: 'Whip right', category: 'Camera', seconds: 0.35, icon: 'play-forward-outline' },
  { id: 'shake', label: 'Shake', category: 'Camera', seconds: 0.5, icon: 'pulse-outline' },
  { id: 'push_left', label: 'Push left', category: 'Slide', seconds: 0.45, icon: 'arrow-back-outline' },
  { id: 'push_right', label: 'Push right', category: 'Slide', seconds: 0.45, icon: 'arrow-forward-outline' },
  { id: 'push_up', label: 'Push up', category: 'Slide', seconds: 0.45, icon: 'arrow-up-outline' },
  { id: 'push_down', label: 'Push down', category: 'Slide', seconds: 0.45, icon: 'arrow-down-outline' },
  { id: 'wipe_left', label: 'Wipe left', category: 'Slide', seconds: 0.5, icon: 'chevron-back-outline' },
  { id: 'wipe_right', label: 'Wipe right', category: 'Slide', seconds: 0.5, icon: 'chevron-forward-outline' },
  { id: 'circle', label: 'Circle', category: 'Shape', seconds: 0.6, icon: 'radio-button-on-outline' },
  { id: 'stretch_v', label: 'Vertical stretch', category: 'Distort', seconds: 0.45, icon: 'resize-outline' },
  { id: 'stretch_h', label: 'Horizontal stretch', category: 'Distort', seconds: 0.45, icon: 'swap-horizontal-outline' },
  { id: 'wipe_up', label: 'Wipe up', category: 'Slide', seconds: 0.5, icon: 'chevron-up-outline' },
  { id: 'oval', label: 'Oval', category: 'Shape', seconds: 0.6, icon: 'ellipse-outline' },
  { id: 'blink', label: 'Blink', category: 'Basic', seconds: 0.6, icon: 'eye-off-outline' },
  { id: 'flicker', label: 'Flicker', category: 'Light', seconds: 0.5, icon: 'flash-off-outline' },
  { id: 'zoom_bounce', label: 'Zoom bounce', category: 'Camera', seconds: 0.55, icon: 'scan-outline' },
  { id: 'slide_bounce', label: 'Slide bounce', category: 'Slide', seconds: 0.55, icon: 'return-down-back-outline' },
  { id: 'oval_out', label: 'Oval out', category: 'Shape', seconds: 0.6, icon: 'ellipse-outline' },
  { id: 'reveal', label: 'Reveal', category: 'Slide', seconds: 0.55, icon: 'arrow-up-outline' },
  { id: 'quick_pan', label: 'Quick pan', category: 'Camera', seconds: 0.3, icon: 'arrow-back-circle-outline' },
  { id: 'pan_around', label: 'Pan around', category: 'Camera', seconds: 0.6, icon: 'refresh-circle-outline' },
  { id: 'scanner', label: 'Scanner', category: 'Light', seconds: 0.6, icon: 'barcode-outline' },
  // Pro: drawn per pixel.
  { id: 'zoom_blur', label: 'Zoom blur', category: 'Camera', seconds: 0.5, icon: 'scan-outline', engine: 'gl' },
  { id: 'whip_blur', label: 'Whip pan', category: 'Camera', seconds: 0.4, icon: 'arrow-forward-circle-outline', engine: 'gl' },
  { id: 'spin_blur', label: 'Spin blur', category: 'Blur', seconds: 0.5, icon: 'refresh-outline', engine: 'gl' },
  { id: 'cube', label: 'Cube', category: '3D', seconds: 0.7, icon: 'cube-outline', engine: 'gl' },
  { id: 'flip', label: 'Flip', category: '3D', seconds: 0.6, icon: 'swap-vertical-outline', engine: 'gl' },
  { id: 'light_leak', label: 'Light leak', category: 'Light', seconds: 0.9, icon: 'sunny', engine: 'gl' },
  { id: 'film_burn', label: 'Film burn', category: 'Light', seconds: 0.9, icon: 'flame-outline', engine: 'gl' },
  { id: 'flare', label: 'Lens flare', category: 'Light', seconds: 0.7, icon: 'star-outline', engine: 'gl' },
  { id: 'rgb_split', label: 'RGB split', category: 'Glitch', seconds: 0.4, icon: 'color-filter-outline', engine: 'gl' },
  { id: 'glitch', label: 'Glitch', category: 'Glitch', seconds: 0.5, icon: 'barcode-outline', engine: 'gl' },
  { id: 'vhs', label: 'VHS', category: 'Glitch', seconds: 0.6, icon: 'tv-outline', engine: 'gl' },
  { id: 'ripple', label: 'Zoom ripple', category: 'Distort', seconds: 0.8, icon: 'radio-outline', engine: 'gl' },
  { id: 'swirl', label: 'Swirl', category: 'Distort', seconds: 0.8, icon: 'hourglass-outline', engine: 'gl' },
  { id: 'wave', label: 'Wave', category: 'Distort', seconds: 0.7, icon: 'pulse', engine: 'gl' },
  { id: 'fisheye', label: 'Fisheye', category: 'Distort', seconds: 0.6, icon: 'aperture-outline', engine: 'gl' },
  { id: 'split', label: 'Split', category: 'Slide', seconds: 0.7, icon: 'albums-outline', engine: 'gl' },
  { id: 'feather', label: 'Soft wipe', category: 'Shape', seconds: 0.7, icon: 'git-commit-outline', engine: 'gl' },
  { id: 'clock', label: 'Clock', category: 'Shape', seconds: 0.7, icon: 'time-outline', engine: 'gl' },
  { id: 'diamond', label: 'Diamond', category: 'Shape', seconds: 0.6, icon: 'diamond-outline', engine: 'gl' },
  { id: 'datamosh', label: 'Datamosh', category: 'Glitch', seconds: 0.7, icon: 'grid-outline', engine: 'gl' },
  { id: 'morph', label: 'Morph', category: 'Basic', seconds: 0.8, icon: 'color-wand-outline', engine: 'gl' },
];
export const TRANSITION_CATEGORIES: TransitionCategory[] = ['Basic', 'Camera', 'Blur', 'Light', 'Glitch', 'Distort', '3D', 'Slide', 'Shape'];
/** The first tab: the ones creators reach for most. */
export const TRENDING: TransitionType[] = ['zoom_blur', 'whip_blur', 'light_leak', 'glitch', 'cube', 'ripple', 'rgb_split', 'spin_blur', 'film_burn', 'flash', 'pull_in', 'dissolve'];
export const TRANSITION_TYPES: TransitionType[] = TRANSITION_LIBRARY.map((item) => item.id);
export const MIN_TRANSITION = 0.2;
export const MAX_TRANSITION = 1.5;

/** Older projects used these names; they open as the closest new transition. */
const LEGACY: Record<string, TransitionType> = { fade: 'dissolve', slide: 'push_left', zoom: 'pull_in', whip: 'whip_left' };

export function transitionInfo(type: string | undefined): TransitionInfo | undefined {
  const id = (type && LEGACY[type]) || type;
  return TRANSITION_LIBRARY.find((item) => item.id === id);
}

const round = (value: number) => Math.round(value * 10000) / 10000;
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/** A usable transition (new or legacy name, positive length), normalised to the new names. */
export function normalizeTransition(value: Transition | undefined | null): { type: TransitionType; duration: number } | null {
  if (!value || value.type === 'none') return null;
  const info = transitionInfo(value.type);
  const duration = Number((value as any).duration);
  if (!info || !Number.isFinite(duration) || duration <= 0) return null;
  return { type: info.id, duration: Math.min(MAX_TRANSITION, Math.max(MIN_TRANSITION, duration)) };
}
export function isTransition(value: Transition | undefined): value is { type: TransitionType; duration: number } {
  return normalizeTransition(value) !== null;
}

/**
 * The overlap actually used at a joint: the requested length, but never more than
 * half of either clip, so a clip with transitions at both ends still shows itself.
 */
export function jointOverlap(duration: number, before: number, after: number) {
  return round(Math.max(0, Math.min(duration, before / 2, after / 2)));
}

// ------------------------------------------------------------------ easing

/** easeInOutCubic: slow start, fast middle, slow end. */
export function ease(p: number) {
  const t = clamp01(p);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
/** 0 → 1 → 0 bump peaking in the middle. */
function bump(p: number) {
  return Math.sin(Math.PI * clamp01(p));
}
/** 0 before `from`, 1 after `to`, eased in between. */
function window01(p: number, from: number, to: number) {
  return ease((clamp01(p) - from) / (to - from));
}

export const NONE: LayerFx = { opacity: 1, x: 0, y: 0, sx: 1, sy: 1, rot: 0, blur: 0, bright: 1 };
const fx = (patch: Partial<LayerFx>): LayerFx => ({ ...NONE, ...patch });
const frame = (a: Partial<LayerFx>, b: Partial<LayerFx>, extra: Partial<TransitionFrame> = {}): TransitionFrame => ({
  a: fx(a), b: fx(b), mask: { kind: 'none' }, wash: null, ...extra,
});

/** How the two layers look at progress p (0 → 1) through a transition. */
/** Ease out with a small overshoot (easeOutBack); backend/render_transitions.py has the twin. */
export function backOut(t: number) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = clamp01(t) - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

export function transitionFrame(type: TransitionType, progress: number): TransitionFrame {
  const p = clamp01(progress);
  const e = ease(p);
  const late = p >= 0.5; // hard switch at the middle for effects that hide the cut
  switch (type) {
    case 'dissolve':
      return frame({}, { opacity: e });
    case 'black':
    case 'white':
      return frame({}, { opacity: late ? 1 : 0 }, { wash: { color: type, alpha: round(ease(1 - Math.abs(2 * p - 1))) } });
    case 'flash': {
      const glow = Math.pow(1 - Math.abs(2 * p - 1), 1.6);
      return frame({ bright: round(1 + 1.4 * glow) }, { opacity: late ? 1 : 0, bright: round(1 + 1.4 * glow) },
        { wash: { color: 'white', alpha: round(0.85 * glow) } });
    }
    case 'blur':
      return frame({ blur: round(0.035 * window01(p, 0, 0.6)) }, { opacity: window01(p, 0.25, 0.75), blur: round(0.035 * (1 - window01(p, 0.4, 1))) });
    case 'pull_in':
      return frame({ sx: round(1 + 0.6 * e), sy: round(1 + 0.6 * e), blur: round(0.03 * bump(p)) },
        { opacity: window01(p, 0.3, 0.7), sx: round(1.6 - 0.6 * e), sy: round(1.6 - 0.6 * e), blur: round(0.03 * bump(p)) });
    case 'pull_out':
      return frame({ sx: round(1 - 0.3 * e), sy: round(1 - 0.3 * e), blur: round(0.02 * bump(p)) },
        { opacity: window01(p, 0.3, 0.7), sx: round(1.45 - 0.45 * e), sy: round(1.45 - 0.45 * e), blur: round(0.02 * bump(p)) });
    case 'spin': {
      const zoom = round(1 + 0.35 * bump(p));
      return frame({ rot: round(180 * e), sx: zoom, sy: zoom, blur: round(0.025 * bump(p)) },
        { opacity: late ? 1 : 0, rot: round(-180 * (1 - e)), sx: zoom, sy: zoom, blur: round(0.025 * bump(p)) });
    }
    case 'whip_left':
    case 'whip_right': {
      const dir = type === 'whip_left' ? -1 : 1;
      return frame({ x: round(dir * e), blur: round(0.04 * bump(p)) }, { x: round(-dir * (1 - e)), blur: round(0.04 * bump(p)) });
    }
    case 'shake': {
      const amount = bump(p);
      const zoom = round(1 + 0.12 * amount);
      const jx = round(0.045 * amount * Math.sin(2 * Math.PI * 6 * p));
      const jy = round(0.03 * amount * Math.cos(2 * Math.PI * 4.5 * p));
      return frame({ x: jx, y: jy, sx: zoom, sy: zoom, blur: round(0.01 * amount) },
        { opacity: late ? 1 : 0, x: jx, y: jy, sx: zoom, sy: zoom, blur: round(0.01 * amount) });
    }
    case 'push_left': return frame({ x: round(-e) }, { x: round(1 - e) });
    case 'push_right': return frame({ x: round(e) }, { x: round(e - 1) });
    case 'push_up': return frame({ y: round(-e) }, { y: round(1 - e) });
    case 'push_down': return frame({ y: round(e) }, { y: round(e - 1) });
    case 'wipe_left': return frame({}, {}, { mask: { kind: 'wipe', from: 'right', amount: round(e) } });
    case 'wipe_right': return frame({}, {}, { mask: { kind: 'wipe', from: 'left', amount: round(e) } });
    case 'circle': return frame({}, {}, { mask: { kind: 'circle', amount: round(e) } });
    case 'oval': return frame({}, {}, { mask: { kind: 'oval', amount: round(e) } });
    case 'wipe_up': return frame({}, {}, { mask: { kind: 'wipe', from: 'down', amount: round(e) } });
    case 'blink': {
      // Two quick blinks to black; the cut happens inside the second.
      const alpha = Math.max(0, 1 - Math.abs(p - 0.3) / 0.08, 1 - Math.abs(p - 0.55) / 0.1);
      return frame({}, { opacity: p >= 0.55 ? 1 : 0 }, { wash: { color: 'black', alpha: round(Math.min(1, alpha)) } });
    }
    case 'flicker': {
      // Alternate between the clips a few times, a little overexposed, then settle on B.
      const on = p >= 0.8 || Math.floor(p * 8) % 2 === 1;
      const glow = round(1 + 0.3 * bump(p));
      return frame({ bright: glow }, { opacity: on ? 1 : 0, bright: glow });
    }
    case 'zoom_bounce': {
      const s = round(0.5 + 0.5 * backOut(p));
      return frame({ sx: round(1 + 0.15 * e), sy: round(1 + 0.15 * e) }, { opacity: window01(p, 0, 0.25), sx: s, sy: s });
    }
    case 'slide_bounce': return frame({ x: round(-0.25 * e) }, { x: round(1 - backOut(p)) });
    case 'oval_out': return frame({}, {}, { mask: { kind: 'oval_out', amount: round(e) } });
    // A slides up and away; B shows exactly where A has left (it looks like B was underneath).
    case 'reveal': return frame({ y: round(-e) }, {}, { mask: { kind: 'wipe', from: 'down', amount: round(e) } });
    // A fast, heavily blurred pan to the left; B settles from a slight zoom.
    case 'quick_pan': {
      const zoom = round(1.1 - 0.1 * e);
      return frame({ x: round(-e), blur: round(0.06 * bump(p)) }, { x: round(1 - e), sx: zoom, sy: zoom, blur: round(0.06 * bump(p)) });
    }
    // The camera swings right with a little roll; B swings in from the left and levels out.
    case 'pan_around':
      return frame({ x: round(e), rot: round(8 * e), blur: round(0.035 * bump(p)) },
        { x: round(e - 1), rot: round(-8 * (1 - e)), blur: round(0.035 * bump(p)) });
    // B scans in from the top behind a bright line (both layers glow while it passes).
    case 'scanner': {
      const glow = round(1 + 0.5 * bump(p));
      return frame({ bright: glow }, { bright: glow }, { mask: { kind: 'wipe', from: 'up', amount: round(e) } });
    }
    case 'stretch_v':
      return frame({ sy: round(1 + 2 * e), blur: round(0.015 * bump(p)) },
        { opacity: window01(p, 0.3, 0.7), sy: round(3 - 2 * e), blur: round(0.015 * bump(p)) });
    case 'stretch_h':
      return frame({ sx: round(1 + 2 * e), blur: round(0.015 * bump(p)) },
        { opacity: window01(p, 0.3, 0.7), sx: round(3 - 2 * e), blur: round(0.015 * bump(p)) });
    default:
      // Pro transitions are drawn per pixel; where that is unavailable (native) they cross-fade.
      return frame({}, { opacity: e });
  }
}

/** The export request's description of a clip's incoming transition (new names only). */
export function transitionPayload(value: Transition | undefined) {
  const clean = normalizeTransition(value);
  return clean ? { type: clean.type, duration: round(clean.duration) } : null;
}

// ------------------------------------------------------------------ CSS (web preview)

/** CSS for one layer. `look` is the clip's colour filter, applied before the transition's blur. */
export function layerCss(layer: LayerFx, width: number, height: number, look = '') {
  const transform = `translate(${(layer.x * width).toFixed(2)}px, ${(layer.y * height).toFixed(2)}px) rotate(${layer.rot.toFixed(2)}deg) scale(${layer.sx.toFixed(4)}, ${layer.sy.toFixed(4)})`;
  const filters = [look, layer.blur > 0 ? `blur(${(layer.blur * width).toFixed(2)}px)` : '', layer.bright !== 1 ? `brightness(${layer.bright.toFixed(3)})` : '']
    .filter(Boolean).join(' ');
  return { transform, filter: filters || 'none', opacity: String(Math.max(0, Math.min(1, layer.opacity))) };
}

export function maskCss(mask: Mask, width: number, height: number) {
  if (mask.kind === 'wipe') {
    const hidden = `${((1 - mask.amount) * 100).toFixed(2)}%`;
    if (mask.from === 'left') return `inset(0 ${hidden} 0 0)`;
    if (mask.from === 'right') return `inset(0 0 0 ${hidden})`;
    if (mask.from === 'up') return `inset(0 0 ${hidden} 0)`;
    return `inset(${hidden} 0 0 0)`;
  }
  if (mask.kind === 'circle') return `circle(${(mask.amount * Math.hypot(width, height) / 2).toFixed(2)}px at 50% 50%)`;
  if (mask.kind === 'oval_out') {
    // Everything except a shrinking ellipse (even-odd path: the frame minus the oval).
    const rx = (1 - mask.amount) * width * Math.SQRT1_2;
    const ry = (1 - mask.amount) * height * Math.SQRT1_2;
    const cx = width / 2;
    const cy = height / 2;
    const f = (n: number) => n.toFixed(2);
    return `path(evenodd, 'M0 0 H${f(width)} V${f(height)} H0 Z M${f(cx - rx)} ${f(cy)} a${f(rx)} ${f(ry)} 0 1 0 ${f(2 * rx)} 0 a${f(rx)} ${f(ry)} 0 1 0 ${f(-2 * rx)} 0 Z')`;
  }
  if (mask.kind === 'oval') return `ellipse(${(mask.amount * width * Math.SQRT1_2).toFixed(2)}px ${(mask.amount * height * Math.SQRT1_2).toFixed(2)}px at 50% 50%)`;
  return 'none';
}
