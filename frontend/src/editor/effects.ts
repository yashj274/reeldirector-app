// Clip effects like Instagram Edits (Effects → In & out, Motion). No React imports: tests
// run this in Node.
//
// Each effect is made of two building blocks the preview and the export already share:
// - zoom moves become motion keys, merged with the clip's own keyframes (motion.ts on
//   both sides, so the move is identical);
// - fades go to black at the clip's start or end (the export's FFmpeg `fade` filter; the
//   preview lowers opacity over the black stage, which is the same picture).
import { MAX_SCALE, motionAt, type MotionKey } from './motion.ts';

export type EffectCategory = 'In & out' | 'Motion';
export type EffectDef = {
  id: string; label: string; category: EffectCategory; icon: string;
  /** Where it acts: the clip's first or last moments, or the whole clip. */
  span: 'in' | 'out' | 'whole';
  /** Zoom keys over the effect's span: [share of the span 0 – 1, scale]. */
  zoom?: [number, number][];
  fade?: boolean;
};
export type ClipEffect = { id: string; duration?: number };

export const EFFECT_DEFAULT_SECONDS = 0.6;
export const EFFECT_MIN_SECONDS = 0.2;
export const EFFECT_MAX_SECONDS = 2;

export const EFFECTS: EffectDef[] = [
  { id: 'zoom_in', label: 'Zoom in', category: 'In & out', icon: 'add-circle-outline', span: 'in', zoom: [[0, 1.35], [1, 1]] },
  { id: 'fade_in', label: 'Fade in', category: 'In & out', icon: 'sunny-outline', span: 'in', fade: true },
  { id: 'zoom_fade_in', label: 'Zoom fade in', category: 'In & out', icon: 'contract-outline', span: 'in', zoom: [[0, 1.25], [1, 1]], fade: true },
  { id: 'punch_in', label: 'Punch in', category: 'In & out', icon: 'flash-outline', span: 'in', zoom: [[0, 1.6], [0.45, 1.04], [1, 1]] },
  { id: 'zoom_out', label: 'Zoom out', category: 'In & out', icon: 'remove-circle-outline', span: 'out', zoom: [[0, 1], [1, 1.35]] },
  { id: 'fade_out', label: 'Fade out', category: 'In & out', icon: 'moon-outline', span: 'out', fade: true },
  { id: 'zoom_fade_out', label: 'Zoom fade out', category: 'In & out', icon: 'expand-outline', span: 'out', zoom: [[0, 1], [1, 1.25]], fade: true },
  { id: 'fade_in_out', label: 'Fade in & out', category: 'In & out', icon: 'contrast-outline', span: 'whole', fade: true },
  { id: 'slow_zoom', label: 'Slow zoom', category: 'Motion', icon: 'scan-outline', span: 'whole', zoom: [[0, 1], [1, 1.15]] },
  { id: 'slow_zoom_out', label: 'Slow zoom out', category: 'Motion', icon: 'resize-outline', span: 'whole', zoom: [[0, 1.15], [1, 1]] },
  { id: 'pulse', label: 'Pulse zoom', category: 'Motion', icon: 'pulse-outline', span: 'whole', zoom: [[0, 1], [0.25, 1.12], [0.5, 1], [0.75, 1.12], [1, 1]] },
  { id: 'push_hold', label: 'Push & hold', category: 'Motion', icon: 'locate-outline', span: 'whole', zoom: [[0, 1], [0.35, 1.2], [1, 1.2]] },
];
export const EFFECT_CATEGORIES: EffectCategory[] = ['In & out', 'Motion'];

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
  return def.zoom.map(([share, scale]) => ({ t: round((start + share * length) / clipSeconds), scale, x: 0, y: 0 }));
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
    const extra = motionAt(zoom, t).scale;
    const scale = clamp(base.scale * extra, 1, MAX_SCALE);
    // Keep the clip's own pan, limited so the zoomed frame stays filled.
    const limit = Math.max(0, (1 - 1 / scale) / 2);
    return { t: round(t), scale: round(scale), x: round(clamp(base.x, -limit, limit)), y: round(clamp(base.y, -limit, limit)) };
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
  return {
    scale: zoom.length ? motionAt(zoom, progress).scale : 1,
    gain: fadeGain(effectFades(effect, seconds), local, seconds),
  };
}
