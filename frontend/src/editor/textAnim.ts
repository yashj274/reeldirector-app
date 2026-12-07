// Text in/out animations, as pure functions of time. No React imports: tests run this in Node.
// backend/render_text.py writes the same animations into the exported video's
// subtitle file with linear \fad, \move and \t tags, so keep the numbers here and
// there identical.
import type { TextAnimation, TextItem } from './types';

export const ANIMATION_SECONDS = 0.45;
/** slide-up / slide-down travel, as a fraction of the frame height. */
export const SLIDE_OFFSET = 0.032;
export const POP_SCALE = 0.65;
/** A pop fades over this long while it scales. */
export const POP_FADE = 0.1;

export const IN_ANIMATIONS: [TextAnimation, string][] = [
  ['none', 'None'], ['fade', 'Fade'], ['pop', 'Pop'], ['slide-up', 'Rise'], ['slide-down', 'Drop'],
  ['typewriter', 'Typewriter'], ['word-by-word', 'Word by word'],
];
export const OUT_ANIMATIONS: [TextAnimation, string][] = [
  ['none', 'None'], ['fade', 'Fade'], ['pop', 'Shrink'], ['slide-up', 'Rise'], ['slide-down', 'Drop'],
];
const OUT_IDS = OUT_ANIMATIONS.map(([id]) => id);

export type TextFrame = { visible: boolean; opacity: number; scale: number; dy: number; text: string };

export function animationIn(item: Pick<TextItem, 'animationIn'>): TextAnimation {
  return item.animationIn || 'none';
}
export function animationOut(item: Pick<TextItem, 'animationOut'>): TextAnimation {
  const value = item.animationOut || 'none';
  return OUT_IDS.includes(value) ? value : 'none';
}

/** Seconds the in and out animations take for this item (each at most half its time on screen). */
export function animationSpans(item: Pick<TextItem, 'duration' | 'animationIn' | 'animationOut'>) {
  const limit = Math.max(0, item.duration / 2);
  return {
    in: animationIn(item) === 'none' ? 0 : Math.min(ANIMATION_SECONDS, limit),
    out: animationOut(item) === 'none' ? 0 : Math.min(ANIMATION_SECONDS, limit),
  };
}

/** Pieces a typewriter or word-by-word reveal steps through, matching the renderer. */
export function revealParts(text: string, animation: TextAnimation) {
  return animation === 'typewriter' ? [...text] : text.split(' ');
}

/**
 * How a text item looks at timeline time `time`. `dy` is a fraction of the frame
 * height (positive moves down).
 */
export function textFrameAt(item: Pick<TextItem, 'start' | 'duration' | 'text' | 'animationIn' | 'animationOut'>, time: number): TextFrame {
  const local = time - item.start;
  const base: TextFrame = { visible: true, opacity: 1, scale: 1, dy: 0, text: item.text };
  if (local < 0 || local >= item.duration) return { ...base, visible: false, opacity: 0 };
  const spans = animationSpans(item);
  const entering = animationIn(item);
  const leaving = animationOut(item);
  if (spans.in > 0 && local < spans.in) {
    const p = local / spans.in;
    if (entering === 'fade') return { ...base, opacity: p };
    if (entering === 'pop') return { ...base, opacity: Math.min(1, local / Math.min(POP_FADE, spans.in)), scale: POP_SCALE + (1 - POP_SCALE) * p };
    if (entering === 'slide-up') return { ...base, opacity: p, dy: SLIDE_OFFSET * (1 - p) };
    if (entering === 'slide-down') return { ...base, opacity: p, dy: -SLIDE_OFFSET * (1 - p) };
    if (entering === 'typewriter' || entering === 'word-by-word') {
      const parts = revealParts(item.text, entering);
      const shown = Math.min(parts.length, Math.floor(local / (spans.in / parts.length)) + 1);
      return { ...base, text: parts.slice(0, shown).join(entering === 'typewriter' ? '' : ' ') };
    }
  }
  if (spans.out > 0 && local >= item.duration - spans.out) {
    const q = (local - (item.duration - spans.out)) / spans.out;
    if (leaving === 'fade') return { ...base, opacity: 1 - q };
    if (leaving === 'pop') return { ...base, opacity: Math.min(1, (item.duration - local) / Math.min(POP_FADE, spans.out)), scale: 1 - (1 - POP_SCALE) * q };
    if (leaving === 'slide-up') return { ...base, opacity: 1 - q, dy: -SLIDE_OFFSET * q };
    if (leaving === 'slide-down') return { ...base, opacity: 1 - q, dy: SLIDE_OFFSET * q };
  }
  return base;
}
