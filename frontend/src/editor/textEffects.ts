// Text styles: outline, shadow and background boxes. No React imports: tests run this in Node.
// backend/render_text.py draws the same styles in the export; keep the numbers identical.
import type { TextEffect, TextItem } from './types';

export const TEXT_EFFECTS: [TextEffect, string][] = [
  ['none', 'Plain'], ['outline', 'Outline'], ['shadow', 'Shadow'], ['box', 'Box'], ['soft', 'Soft box'],
];

/** Fractions of the font size. */
export const OUTLINE_WIDTH = 0.07;
export const SHADOW_OFFSET = 0.05;
export const SHADOW_BLUR = 0.12;
export const SHADOW_OPACITY = 0.65;
/** Box padding, as a fraction of the frame width (box is the old caption look, soft the old title look). */
export const BOX_PADDING = { box: 0.009, soft: 0.012 } as const;
export const BOX_OPACITY = { box: 0.62, soft: 0.28, light: 0.75 } as const;

const DARK_TEXT = '#101114';

export function textEffect(item: Pick<TextItem, 'effect' | 'role'>): TextEffect {
  if (item.effect && TEXT_EFFECTS.some(([id]) => id === item.effect)) return item.effect;
  return item.role === 'caption' ? 'box' : 'soft';
}

/** Dark text gets light outlines and boxes. Same rule as render_text.is_dark_hex in the export. */
export function isDarkText(color: string) {
  const text = String(color);
  if (text.toLowerCase() === DARK_TEXT.toLowerCase()) return true;
  if (!/^#[0-9a-f]{6}$/i.test(text)) return false;
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(text.slice(index, index + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.3;
}

/**
 * Everything needed to draw a text item's style, in pixels for a frame
 * `frameWidth` wide with a font `fontSize` pixels tall.
 */
export function effectMetrics(item: Pick<TextItem, 'effect' | 'role' | 'color'>, fontSize: number, frameWidth: number) {
  const effect = textEffect(item);
  const dark = isDarkText(item.color);
  const contrast = dark ? '255,255,255' : '0,0,0';
  if (effect === 'box' || effect === 'soft') {
    const opacity = dark ? BOX_OPACITY.light : BOX_OPACITY[effect];
    return { effect, box: { color: `rgba(${contrast},${opacity})`, padding: Math.max(2, frameWidth * BOX_PADDING[effect]) } } as const;
  }
  if (effect === 'outline') {
    return { effect, outline: { color: `rgb(${contrast})`, width: Math.max(1, fontSize * OUTLINE_WIDTH) } } as const;
  }
  if (effect === 'shadow') {
    return {
      effect,
      shadow: { color: `rgba(${contrast},${SHADOW_OPACITY})`, offset: Math.max(1, fontSize * SHADOW_OFFSET), blur: Math.max(1, fontSize * SHADOW_BLUR) },
    } as const;
  }
  return { effect } as const;
}
