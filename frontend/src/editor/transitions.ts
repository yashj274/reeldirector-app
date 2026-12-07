// Transitions between clips on the main track. No React imports: tests run this in Node.
//
// A transition with duration d at the joint between clips A and B plays over the
// last d/2 of A and the first d/2 of B. Clips never overlap, so adding one does not
// change the reel's length or move text, B-roll or music. The export renderer
// (backend/render_transitions.py) applies the same curves to each clip, so keep the
// constants and formulas in this file and that one identical.
import type { Transition, TransitionType } from './types';

export const TRANSITIONS: [TransitionType | 'none', string][] = [
  ['none', 'Cut'], ['fade', 'Fade'], ['slide', 'Slide'], ['zoom', 'Zoom'], ['whip', 'Whip'],
];
export const TRANSITION_TYPES: TransitionType[] = ['fade', 'slide', 'zoom', 'whip'];
export const DEFAULT_TRANSITION_SECONDS: Record<TransitionType, number> = { fade: 0.6, slide: 0.5, zoom: 0.5, whip: 0.3 };
export const MIN_TRANSITION = 0.2;
export const MAX_TRANSITION = 1.2;
/** Zoom: the frame is scaled up by this much at the cut. */
export const ZOOM_AMOUNT = 0.4;
/** Whip: gaussian blur (standard deviation) while the transition runs, as a fraction of the frame width. */
export const WHIP_BLUR = 0.012;

export type Side = { type: TransitionType; half: number };
export type ClipTransition = { in: Side | null; out: Side | null };
export type FrameState = { opacity: number; dx: number; scale: number; blur: number };
export const IDENTITY: FrameState = { opacity: 1, dx: 0, scale: 1, blur: 0 };

const round = (value: number) => Math.round(value * 1000) / 1000;
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

export function isTransition(value: Transition | undefined): value is { type: TransitionType; duration: number } {
  return !!value && value.type !== 'none' && TRANSITION_TYPES.includes(value.type as TransitionType)
    && Number.isFinite((value as any).duration) && (value as any).duration > 0;
}

/** Half of a joint's transition, limited so it never takes more than half of either clip. */
export function jointHalf(duration: number, before: number, after: number) {
  return round(Math.max(0, Math.min(duration / 2, before / 2, after / 2)));
}

/** For each clip: the transition it starts with and the one it ends with. */
export function clipTransitions(items: { duration: number; transitionIn?: Transition }[]): ClipTransition[] {
  const result: ClipTransition[] = items.map(() => ({ in: null, out: null }));
  items.forEach((item, index) => {
    const joint = item.transitionIn;
    if (!index || !isTransition(joint)) return;
    const half = jointHalf(joint.duration, items[index - 1].duration, item.duration);
    if (half < 0.02) return;
    result[index].in = { type: joint.type, half };
    result[index - 1].out = { type: joint.type, half };
  });
  return result;
}

/**
 * How a clip looks part-way through one side of a transition. `progress` runs
 * 0 → 1: for 'in' from the clip's first frame to the end of the transition, for
 * 'out' from the start of the transition to the clip's last frame.
 * dx is a fraction of the frame width (content moves left as dx goes negative).
 */
export function sideState(type: TransitionType, side: 'in' | 'out', progress: number): FrameState {
  const p = clamp01(progress);
  if (type === 'fade') return { ...IDENTITY, opacity: side === 'in' ? p : 1 - p };
  if (type === 'zoom') return { ...IDENTITY, scale: 1 + ZOOM_AMOUNT * (side === 'in' ? (1 - p) ** 2 : p ** 2) };
  // slide and whip: the outgoing clip accelerates off to the left, the incoming one decelerates in from the right.
  const dx = side === 'in' ? (1 - p) ** 2 : -(p ** 2);
  return { ...IDENTITY, dx, blur: type === 'whip' ? WHIP_BLUR : 0 };
}

/** The state of clip `index` at `local` seconds into it. */
export function clipStateAt(transitions: ClipTransition[], durations: number[], index: number, local: number): FrameState {
  const own = transitions[index];
  const duration = durations[index];
  if (!own) return IDENTITY;
  if (own.in && local < own.in.half) return sideState(own.in.type, 'in', local / own.in.half);
  if (own.out && local >= duration - own.out.half) return sideState(own.out.type, 'out', (local - (duration - own.out.half)) / own.out.half);
  return IDENTITY;
}

/**
 * Keyframes over the whole timeline, for driving the preview from the playhead
 * position with linear interpolation. Every transition window is sampled finely
 * enough that the eased curves look smooth.
 */
export function transitionKeyframes(items: { start: number; duration: number; transitionIn?: Transition }[], samples = 10) {
  const transitions = clipTransitions(items);
  const durations = items.map((item) => item.duration);
  const frames: { t: number; state: FrameState }[] = [];
  const EPS = 1e-4;
  const add = (t: number, state: FrameState) => {
    const last = frames[frames.length - 1];
    if (last && t <= last.t) t = last.t + EPS / 10;
    frames.push({ t, state });
  };
  items.forEach((item, index) => {
    const own = transitions[index];
    if (own.in) {
      add(item.start, sideState(own.in.type, 'in', 0));
      for (let step = 1; step <= samples; step += 1) {
        const local = own.in.half * step / samples;
        add(item.start + local, clipStateAt(transitions, durations, index, Math.min(local, own.in.half - EPS / 2)));
      }
      add(item.start + own.in.half, IDENTITY);
    }
    if (own.out) {
      const from = item.duration - own.out.half;
      add(item.start + from, IDENTITY);
      add(item.start + from + EPS, sideState(own.out.type, 'out', EPS / own.out.half));
      for (let step = 1; step <= samples; step += 1) {
        const local = from + own.out.half * step / samples - (step === samples ? EPS : 0);
        add(item.start + local, sideState(own.out.type, 'out', (local - from) / own.out.half));
      }
    }
  });
  if (!frames.length) return null;
  if (frames[0].t > 0) frames.unshift({ t: 0, state: IDENTITY });
  frames.push({ t: frames[frames.length - 1].t + 1, state: IDENTITY });
  return {
    input: frames.map((frame) => frame.t),
    opacity: frames.map((frame) => frame.state.opacity),
    dx: frames.map((frame) => frame.state.dx),
    scale: frames.map((frame) => frame.state.scale),
    blur: frames.map((frame) => frame.state.blur),
  };
}

/** The export request's description of a clip's incoming transition. */
export function transitionPayload(value: Transition | undefined) {
  return isTransition(value) ? { type: value.type, duration: round(value.duration) } : null;
}
