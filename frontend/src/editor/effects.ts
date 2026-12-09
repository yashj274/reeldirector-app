// Clip effects like Instagram Edits (Effects → In & out, Motion). No React imports: tests
// run this in Node.
//
// Each effect is made of two building blocks the preview and the export already share:
// - zoom moves become motion keys, merged with the clip's own keyframes (motion.ts on
//   both sides, so the move is identical);
// - fades go to black at the clip's start or end (the export's FFmpeg `fade` filter; the
//   preview lowers opacity over the black stage, which is the same picture).
import { MAX_SCALE, motionAt, type MotionKey } from './motion.ts';
import { EFFECT_DATA } from './effectsData.ts';

export type EffectCategory = 'In & out' | 'Motion' | 'Styles';
type Curve = readonly (readonly number[])[];
export type EffectDef = {
  id: string; label: string; category: EffectCategory; icon: string;
  /** Where it acts: the clip's first or last moments, or the whole clip. */
  span: 'in' | 'out' | 'whole';
  /** Keys over the effect's span: [share 0 – 1, scale, x?, y?] (zoom) or [share, value]. */
  zoom?: Curve; blur?: Curve; bright?: Curve; gray?: Curve; rotate?: Curve;
  fade?: boolean;
  /** A per-pixel look for the whole clip, drawn by the GPU shader `style_<style>`. */
  style?: string;
};
export type ClipEffect = { id: string; duration?: number };

export const EFFECT_DEFAULT_SECONDS = 0.6;
export const EFFECT_MIN_SECONDS = 0.2;
export const EFFECT_MAX_SECONDS = 2;

/** From tools/effect_presets.py (the export reads the same data). */
export const EFFECTS = EFFECT_DATA as unknown as EffectDef[];
export const EFFECT_CATEGORIES: EffectCategory[] = ['In & out', 'Motion', 'Styles'];

export function effectInfo(id: string | undefined) {
  return EFFECTS.find((effect) => effect.id === id);
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const round = (value: number) => Math.round(value * 10000) / 10000;

/** Seconds an in/out effect lasts on a clip of this length (at most half of it). */
export function effectSeconds(effect: ClipEffect | undefined, clipSeconds: number) {
  const wanted = clamp(Number(effect?.duration) || EFFECT_DEFAULT_SECONDS, EFFECT_MIN_SECONDS, EFFECT_MAX_SECONDS);
  return Math.min(wanted, Math.max(0.05, clipSeconds / 2));
}

/** The effect's zoom as motion keys over the whole clip (t = share of the clip). */
export function effectKeys(effect: ClipEffect | undefined, clipSeconds: number): MotionKey[] {
  const def = effectInfo(effect?.id);
  if (!def?.zoom || clipSeconds <= 0) return [];
  const length = def.span === 'whole' ? clipSeconds : effectSeconds(effect, clipSeconds);
  const start = def.span === 'out' ? clipSeconds - length : 0;
  return def.zoom.map(([share, scale, x = 0, y = 0]) => ({ t: round((start + share * length) / clipSeconds), scale, x, y }));
}

/**
 * The clip's keyframes with the effect's zoom on top (scales multiply). Used by the
 * preview and sent to the export, so both make the same move. At most 24 keys.
 */
export function effectMotion(motion: MotionKey[] | undefined, effect: ClipEffect | undefined, clipSeconds: number): MotionKey[] | undefined {
  const zoom = effectKeys(effect, clipSeconds);
  if (!zoom.length) return motion;
  const times = [...new Set([...(motion || []).map((key) => key.t), ...zoom.map((key) => key.t)])].sort((a, b) => a - b).slice(0, 24);
  return times.map((t) => {
    const base = motionAt(motion, t);
    const extra = motionAt(zoom, t);
    const scale = clamp(base.scale * extra.scale, 1, MAX_SCALE);
    // The clip's own pan plus the effect's (shake), limited so the zoomed frame stays filled.
    const limit = Math.max(0, (1 - 1 / scale) / 2);
    return { t: round(t), scale: round(scale), x: round(clamp(base.x + extra.x, -limit, limit)), y: round(clamp(base.y + extra.y, -limit, limit)) };
  });
}

/** Fade lengths in seconds (0 = none) at the clip's start and end. */
export function effectFades(effect: ClipEffect | undefined, clipSeconds: number) {
  const def = effectInfo(effect?.id);
  if (!def?.fade || clipSeconds <= 0) return { fadeIn: 0, fadeOut: 0 };
  const seconds = round(effectSeconds(effect, clipSeconds));
  return {
    fadeIn: def.span === 'in' || def.span === 'whole' ? seconds : 0,
    fadeOut: def.span === 'out' || def.span === 'whole' ? seconds : 0,
  };
}

/** Brightness share (0 = black, 1 = full) at `local` seconds into the clip; matches FFmpeg fade. */
export function fadeGain(fades: { fadeIn: number; fadeOut: number } | undefined, local: number, clipSeconds: number) {
  if (!fades) return 1;
  let gain = 1;
  if (fades.fadeIn > 0) gain = Math.min(gain, clamp(local / fades.fadeIn, 0, 1));
  if (fades.fadeOut > 0) gain = Math.min(gain, clamp((clipSeconds - local) / fades.fadeOut, 0, 1));
  return gain;
}


/** A tile's look at `progress` (0 – 1) of a looping 1.2 s stand-in clip. */
export function effectPreview(id: string, progress: number) {
  const seconds = 1.2;
  const effect = { id, duration: 0.5 };
  const local = progress * seconds;
  const zoom = effectKeys(effect, seconds);
  const move = zoom.length ? motionAt(zoom, progress) : { scale: 1, x: 0, y: 0 };
  return { ...move, gain: fadeGain(effectFades(effect, seconds), local, seconds), fx: fxAt(effect, local, seconds) };
}


// ---------------- per-frame looks: blur, flash, black & white, spin ----------------
// backend/render_effects.py mirrors fxAt() for the export.
export type FxState = { blur: number; bright: number; gray: number; rotate: number };
export const NO_FX: FxState = { blur: 0, bright: 1, gray: 0, rotate: 0 };

/** Smoothstep between [share, value] keys (the same easing as motion keys). */
export function curveAt(keys: Curve | undefined, u: number, rest: number) {
  if (!keys?.length) return rest;
  const t = clamp(u, 0, 1);
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1];
  const next = keys.findIndex((key) => key[0] >= t);
  const a = keys[next - 1];
  const b = keys[next];
  const k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
  return a[1] + (b[1] - a[1]) * k * k * (3 - 2 * k);
}

export function hasFx(effect: ClipEffect | undefined) {
  const def = effectInfo(effect?.id);
  return !!(def && (def.blur || def.bright || def.gray || def.rotate));
}

/** Blur (% of width), brightness, black & white and rotation at `local` seconds into the clip. */
export function fxAt(effect: ClipEffect | undefined, local: number, clipSeconds: number): FxState {
  const def = effectInfo(effect?.id);
  if (!def || !hasFx(effect) || clipSeconds <= 0) return NO_FX;
  const length = def.span === 'whole' ? clipSeconds : effectSeconds(effect, clipSeconds);
  const start = def.span === 'out' ? clipSeconds - length : 0;
  const u = (local - start) / Math.max(1e-6, length);
  // Outside its span an in/out effect rests at its end (in) or start (out) value.
  return {
    blur: Math.max(0, curveAt(def.blur, u, 0)),
    bright: clamp(curveAt(def.bright, u, 1), 0, 4),
    gray: clamp(curveAt(def.gray, u, 0), 0, 1),
    rotate: curveAt(def.rotate, u, 0),
  };
}

/** The preview's CSS for an fx state on a frame `width` px wide. */
export function fxCss(state: FxState, width: number) {
  const filter = [
    state.gray > 0.001 ? `grayscale(${round(state.gray)})` : '',
    Math.abs(state.bright - 1) > 0.001 ? `brightness(${round(state.bright)})` : '',
    state.blur > 0.001 ? `blur(${round((state.blur / 100) * width)}px)` : '',
  ].filter(Boolean).join(' ');
  return { filter, transform: Math.abs(state.rotate) > 0.01 ? `rotate(${round(state.rotate)}deg)` : '' };
}
