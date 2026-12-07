// Whole-reel looks and per-clip filters. The ids match the export renderer.

export const LOOKS: [string, string][] = [
  ['original', 'Original'], ['cinematic', 'Cinematic'], ['warm', 'Warm'], ['cool', 'Cool'], ['mono', 'B&W'],
  ['vivid', 'Vivid'], ['vintage', 'Vintage'], ['soft', 'Soft'], ['luxury', 'Luxury'], ['editorial', 'Editorial'],
  ['action', 'Action'], ['fast_pace', 'Fast'], ['minimal', 'Minimal'],
];

export const CLIP_FILTERS: [string, string][] = [
  ['original', 'Original'], ['warm', 'Warm'], ['cool', 'Cool'], ['mono', 'B&W'],
  ['vivid', 'Vivid'], ['vintage', 'Vintage'], ['soft', 'Soft'], ['film', 'Film'],
];

/** CSS filters for the web preview. backend/render_filters.py turns the same strings into FFmpeg filters. */
export const CSS_FILTERS: Record<string, string> = {
  warm: 'sepia(0.16) saturate(1.12)', cool: 'hue-rotate(9deg) saturate(1.06)',
  mono: 'grayscale(1) contrast(1.04)', vivid: 'saturate(1.22) contrast(1.08)',
  vintage: 'sepia(0.24) saturate(0.8) contrast(0.92)', soft: 'saturate(0.92) contrast(0.92)',
  film: 'sepia(0.12) saturate(0.88) contrast(0.96)',
  cinematic: 'contrast(1.08) saturate(0.9)', luxury: 'contrast(1.08) saturate(0.94)',
  editorial: 'contrast(1.06) saturate(0.86)', action: 'contrast(1.12) saturate(1.12)',
  fast_pace: 'contrast(1.08) saturate(1.12)', minimal: 'saturate(0.85)',
};

// The value of each operation that leaves the picture unchanged.
const NEUTRAL: Record<string, number> = { saturate: 1, contrast: 1, brightness: 1, sepia: 0, grayscale: 0, 'hue-rotate': 0 };

const clamp01 = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 1));

/**
 * A CSS filter at `intensity` (0 – 1): each operation moves that far from neutral
 * towards its full value. backend/render_filters.scaled_css does the same.
 */
export function scaleCss(css: string, intensity: number) {
  const k = clamp01(intensity);
  if (k >= 1) return css;
  return css.replace(/([a-z-]+)\(([0-9.]+)(deg)?\)/g, (_match, name: string, value: string, unit = '') => {
    const neutral = NEUTRAL[name] ?? 0;
    const scaled = neutral + (Number(value) - neutral) * k;
    return `${name}(${Number(scaled.toFixed(4))}${unit})`;
  });
}

/** The CSS filter of a preset at an intensity, or '' for none. */
export function presetCss(presetId: string | undefined, intensity = 1) {
  const css = presetId ? CSS_FILTERS[presetId] : '';
  return css && intensity > 0 ? scaleCss(css, intensity) : '';
}
