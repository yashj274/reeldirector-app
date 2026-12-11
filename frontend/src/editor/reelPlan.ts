// What the native (Skia) preview draws at timeline time t: the same choices the web engine makes in
// useWebReel.render (which clips are on screen, transition progress, the intro from black, pro shader vs
// moved layers, clip styles and Adjust), turned into shader uniforms. Pure, so it runs in tests.
import { cssFilterMatrix, IDENTITY_MATRIX, multiply, shaderMatrix, type ColorMatrix } from './colorMatrix.ts';
import { effectInfo, fadeGain, fxAt } from './effects.ts';
import { isGlType, glitchBands, type GlTransitionType } from './glTransitions.ts';
import { motionAt, type MotionKey, type MotionState } from './motion.ts';
import { MASK_KIND, WIPE_FROM, layerUniforms, type LayerUniforms } from './skiaLayers.ts';
import { NONE, transitionFrame, transitionInfo, type LayerFx, type Mask } from './transitions.ts';
import type { TransitionType } from './types';

/** The fields of a main-track clip the plan needs (a subset of useWebReel's WebPlayItem). */
export type PlanItem = {
  id: string;
  uri: string | null;
  inPoint: number;
  speed: number;
  start: number;
  duration: number;
  volume: number;
  freeze?: boolean;
  overlap: number;
  transition: TransitionType | null;
  intro?: { type: TransitionType; seconds: number } | null;
  look: string;
  stab: { fps: number; zoom: number; path: [number, number][] } | null;
  motion?: MotionKey[];
  opacity?: number;
  fades?: { fadeIn: number; fadeOut: number };
  effect?: { id: string; duration?: number };
  grade?: number[];
  hsl?: number[] | null;
  wheels?: number[] | null;
  curves?: number[] | null;
};

/** A decoded frame's raw size and how far it must turn to stand upright. */
export type FrameInfo = { width: number; height: number; rotation: 0 | 90 | 180 | 270 };

export type Draw =
  | { kind: 'empty' }
  | { kind: 'layers'; a: number; b: number | null; uniforms: Record<string, number | number[]> }
  | {
    kind: 'shader'; type: GlTransitionType; a: number | 'black'; b: number;
    uniforms: Record<string, number | number[]>; colour: ColorMatrix; opacity: number;
  };

export type Plan = {
  t: number;
  visible: number[];  // clips on screen now (two during a transition)
  active: number;     // the clip the editor treats as current (switches half-way through a transition)
  draw: Draw;
  /** Sound share per visible clip (crossfades through transitions; the intro fades in). */
  sound: { index: number; share: number }[];
};

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const HSL_NONE = new Array(24).fill(0);
const WHEELS_NONE = new Array(6).fill(0);
const CURVES_NONE = new Array(12).fill(0);

export function fitScale(sourceWidth: number, sourceHeight: number, width: number, height: number, fit: 'cover' | 'contain'): [number, number] {
  if (!sourceWidth || !sourceHeight) return [1, 1];
  const frame = width / height;
  const media = sourceWidth / sourceHeight;
  return fit === 'cover'
    ? [Math.min(1, frame / media), Math.min(1, media / frame)]
    : [Math.max(1, frame / media), Math.max(1, media / frame)];
}

export function sourceTimeAt(item: PlanItem, t: number) {
  return item.freeze ? item.inPoint : Math.max(0, item.inPoint + clamp(t - item.start, 0, item.duration) * (item.speed || 1));
}

const quarterTurns = (rotation: number) => ((Math.round(rotation / 90) % 4) + 4) % 4;
const upright = (frame: FrameInfo): [number, number] => (quarterTurns(frame.rotation) % 2 ? [frame.height, frame.width] : [frame.width, frame.height]);

/** Keyframed move plus the measured shake to remove, as the shaders' (zoom - 1, x, y). */
function moveFor(item: PlanItem, t: number, frame: FrameInfo, size: [number, number], fit: 'cover' | 'contain'): [number, number, number] {
  const move: MotionState = motionAt(item.motion, (t - item.start) / Math.max(0.01, item.duration));
  let zoom = move.scale;
  let x = move.x;
  let y = move.y;
  const stab = item.stab;
  if (stab?.path.length) {
    const [vw, vh] = upright(frame);
    const index = clamp(Math.round(sourceTimeAt(item, t) * stab.fps), 0, stab.path.length - 1);
    const [dx, dy] = stab.path[index];
    // The web moves the picture by dx of its own width (object-fit size); here that is a share of the stage.
    const cssFit = (fit === 'cover' ? Math.max : Math.min)(size[0] / vw, size[1] / vh);
    zoom *= stab.zoom;
    x -= (dx * vw * cssFit) / size[0] / zoom;
    y -= (dy * vh * cssFit) / size[1] / zoom;
  }
  return [zoom - 1, x, y];
}

function layer(item: PlanItem, fx: LayerFx, t: number, frame: FrameInfo, size: [number, number], fit: 'cover' | 'contain'): LayerUniforms {
  const local = t - item.start;
  const look = cssFilterMatrix(item.look);
  const clipFx = fxAt(item.effect as never, local, item.duration);
  // CSS order on the web: look, blur, brightness (the transition layer), then the effect's grey / brightness / blur.
  let matrix: ColorMatrix = look.matrix;
  if (fx.bright !== 1) matrix = multiply(cssFilterMatrix(`brightness(${fx.bright})`).matrix, matrix);
  if (clipFx.gray > 0.001) matrix = multiply(cssFilterMatrix(`grayscale(${clipFx.gray})`).matrix, matrix);
  if (Math.abs(clipFx.bright - 1) > 0.001) matrix = multiply(cssFilterMatrix(`brightness(${clipFx.bright})`).matrix, matrix);
  const { m, o } = shaderMatrix(matrix);
  const [uw, uh] = upright(frame);
  return {
    img: [frame.width, frame.height],
    rot: quarterTurns(frame.rotation),
    fit: fitScale(uw, uh, size[0], size[1], fit),
    mot: moveFor(item, t, frame, size, fit),
    lay: [fx.x, fx.y, fx.sx, fx.sy],
    turn: ((fx.rot + clipFx.rotate) * Math.PI) / 180,
    opacity: clamp(fx.opacity, 0, 1) * clamp(item.opacity ?? 1, 0, 1) * fadeGain(item.fades, local, item.duration),
    blur: fx.blur * size[0] + (clipFx.blur / 100) * size[0] + look.blur,
    m, o,
  };
}

function maskUniform(mask: Mask) {
  if (mask.kind === 'wipe') return { kind: MASK_KIND.wipe, amount: mask.amount, side: WIPE_FROM[mask.from] };
  if (mask.kind === 'none') return { kind: MASK_KIND.none, amount: 0, side: 0 };
  return { kind: MASK_KIND[mask.kind], amount: mask.amount, side: 0 };
}

function shaderUniforms(
  progress: number, size: [number, number], fit: 'cover' | 'contain',
  a: { item: PlanItem; frame: FrameInfo } | null, b: { item: PlanItem; frame: FrameInfo }, t: number,
  type: string, grade?: number[], hsl?: number[] | null, wheels?: number[] | null, curves?: number[] | null,
) {
  const sideA = a || b;
  const [aw, ah] = a ? upright(a.frame) : [2, 2];
  const [bw, bh] = upright(b.frame);
  const glitch = type === 'glitch' ? glitchBands(progress) : null;
  return {
    uImgA: a ? [a.frame.width, a.frame.height] : [2, 2], uImgB: [b.frame.width, b.frame.height], uSize: size,
    uRotA: a ? quarterTurns(a.frame.rotation) : 0, uRotB: quarterTurns(b.frame.rotation),
    uFitA: fitScale(aw, ah, size[0], size[1], fit), uFitB: fitScale(bw, bh, size[0], size[1], fit),
    uMotA: a ? moveFor(sideA.item, t, sideA.frame, size, fit) : [0, 0, 0], uMotB: moveFor(b.item, t, b.frame, size, fit),
    p: progress, asp: size[0] / size[1], H: size[1],
    uOff: glitch ? glitch.offsets : new Array(20).fill(0), uShow: glitch ? glitch.showB : new Array(20).fill(0),
    uGrade: [grade?.[0] || 0, grade?.[1] || 0, grade?.[2] || 0, grade?.[3] || 0], uSharp: grade?.[4] || 0,
    uHsl: hsl?.length === 24 ? hsl : HSL_NONE, uWheels: wheels?.length === 6 ? wheels : WHEELS_NONE,
    uCurves: curves?.length === 12 ? curves : CURVES_NONE,
  };
}

/**
 * The frame at time t. `frames(i)` gives clip i's decoded frame size, or null while it is not ready
 * (that clip is then left out, like the web's readyState checks).
 */
export function planFrame(
  items: PlanItem[], t: number, size: [number, number], fit: 'cover' | 'contain', frames: (index: number) => FrameInfo | null,
  /** Shaders this device could not compile: those frames fall back to moved layers. */
  canShade: (type: string) => boolean = () => true,
): Plan {
  const end = items.length ? items[items.length - 1].start + items[items.length - 1].duration : 0;
  const time = clamp(t, 0, end);
  if (!items.length) return { t: time, visible: [], active: 0, draw: { kind: 'empty' }, sound: [] };

  const visible: number[] = [];
  items.forEach((item, index) => {
    const inside = time >= item.start - 1e-4 && (time < item.start + item.duration - 1e-4 || (index === items.length - 1 && time <= end));
    if (inside) visible.push(index);
  });
  if (!visible.length) visible.push(items.length - 1);
  const aIndex = visible[0];
  const bIndex = visible.length > 1 ? visible[visible.length - 1] : -1;
  const first = items[0];
  const intro = bIndex < 0 && aIndex === 0 && first.intro && time < first.start + first.intro.seconds ? first.intro : null;
  const bItem = bIndex >= 0 ? items[bIndex] : null;
  const progress = intro ? clamp((time - first.start) / intro.seconds, 0, 1)
    : bItem && bItem.overlap > 0 ? clamp((time - bItem.start) / bItem.overlap, 0, 1) : 1;
  const active = bIndex >= 0 && progress >= 0.5 ? bIndex : aIndex;
  const sound = intro ? [{ index: 0, share: progress }]
    : bIndex >= 0 ? [{ index: aIndex, share: 1 - progress }, { index: bIndex, share: progress }]
      : [{ index: aIndex, share: 1 }];
  const base = { t: time, visible, active, sound };

  const aItem = items[aIndex];
  const aFrame = aItem?.uri ? frames(aIndex) : null;
  const bFrame = bItem?.uri ? frames(bIndex) : null;

  // Pro (per-pixel) transition between two clips.
  if (bItem?.transition && transitionInfo(bItem.transition)?.engine === 'gl' && isGlType(bItem.transition) && canShade(bItem.transition) && aFrame && bFrame) {
    const lookOf = progress < 0.5 ? aItem.look : bItem.look;
    return {
      ...base,
      draw: {
        kind: 'shader', type: bItem.transition, a: aIndex, b: bIndex, colour: cssFilterMatrix(lookOf).matrix, opacity: 1,
        uniforms: shaderUniforms(progress, size, fit, { item: aItem, frame: aFrame }, { item: bItem, frame: bFrame }, time, bItem.transition),
      },
    };
  }
  // Pro intro from black.
  if (intro && transitionInfo(intro.type)?.engine === 'gl' && isGlType(intro.type) && canShade(intro.type) && aFrame) {
    return {
      ...base,
      draw: {
        kind: 'shader', type: intro.type, a: 'black', b: 0, colour: cssFilterMatrix(first.look).matrix, opacity: 1,
        uniforms: shaderUniforms(progress, size, fit, null, { item: first, frame: aFrame }, time, intro.type),
      },
    };
  }
  // A clip style or the GPU Adjust tools on a single clip.
  const style = effectInfo(aItem?.effect?.id)?.style;
  const graded = !!aItem?.grade?.some((value) => value !== 0) || !!aItem?.hsl || !!aItem?.wheels || !!aItem?.curves;
  if (bIndex < 0 && !intro && aFrame && (style || graded)) {
    const type = `style_${style || 'none'}`;
    if (isGlType(type) && canShade(type)) {
      const local = time - aItem.start;
      const clip = { item: aItem, frame: aFrame };
      return {
        ...base,
        draw: {
          kind: 'shader', type, a: aIndex, b: aIndex, colour: cssFilterMatrix(aItem.look).matrix,
          opacity: clamp(aItem.opacity ?? 1, 0, 1) * fadeGain(aItem.fades, local, aItem.duration),
          uniforms: shaderUniforms(local, size, fit, clip, clip, time, type, aItem.grade, aItem.hsl, aItem.wheels, aItem.curves),
        },
      };
    }
  }

  // Moved layers: plain clips and the simpler transitions.
  const effect = intro ? transitionFrame(intro.type, progress) : bItem?.transition ? transitionFrame(bItem.transition, progress) : null;
  const wash: [number, number, number, number] = effect?.wash
    ? (effect.wash.color === 'white' ? [1, 1, 1, effect.wash.alpha] : [0, 0, 0, effect.wash.alpha]) : [0, 0, 0, 0];
  const mask = maskUniform(effect?.mask || { kind: 'none' });
  if (intro) {
    if (!aFrame) return { ...base, draw: { kind: 'empty' } };
    const only = layer(first, effect ? effect.b : NONE, time, aFrame, size, fit);
    const hidden = { ...only, opacity: 0 };
    return { ...base, draw: { kind: 'layers', a: 0, b: 0, uniforms: layerUniforms(size, hidden, only, mask, wash) } };
  }
  if (bItem && bFrame && aFrame) {
    const la = layer(aItem, effect ? effect.a : NONE, time, aFrame, size, fit);
    const lb = layer(bItem, effect ? effect.b : NONE, time, bFrame, size, fit);
    return { ...base, draw: { kind: 'layers', a: aIndex, b: bIndex, uniforms: layerUniforms(size, la, lb, mask, wash) } };
  }
  // One clip (or the second of a pair is not decoded yet: keep showing the first).
  const shownIndex = aFrame ? aIndex : bFrame ? bIndex : -1;
  if (shownIndex < 0) return { ...base, draw: { kind: 'empty' } };
  const shown = items[shownIndex];
  const only = layer(shown, NONE, time, (shownIndex === aIndex ? aFrame : bFrame) as FrameInfo, size, fit);
  return { ...base, draw: { kind: 'layers', a: shownIndex, b: null, uniforms: layerUniforms(size, only, null, mask, wash) } };
}

export { IDENTITY_MATRIX };
