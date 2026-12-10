// Whole-reel looks and per-clip filters. The ids match the export renderer.

export const LOOKS: [string, string][] = [
  ['original', 'Original'], ['cinematic', 'Cinematic'], ['warm', 'Warm'], ['cool', 'Cool'], ['mono', 'B&W'],
  ['vivid', 'Vivid'], ['vintage', 'Vintage'], ['soft', 'Soft'], ['luxury', 'Luxury'], ['editorial', 'Editorial'],
  ['action', 'Action'], ['fast_pace', 'Fast'], ['minimal', 'Minimal'],
];

export const CLIP_FILTERS: [string, string][] = [
  ['original', 'Original'],
  ['warm', 'Warm'],
  ['cool', 'Cool'],
  ['mono', 'B&W'],
  ['vivid', 'Vivid'],
  ['vintage', 'Vintage'],
  ['soft', 'Soft'],
  ['film', 'Film'],
  ['saudade', 'Saudade'],
  ['cafune', 'Cafuné'],
  ['borogodo', 'Borogodó'],
  ['simple', 'Simple'],
  ['boost', 'Boost'],
  ['oslo', 'Oslo'],
  ['paris', 'Paris'],
  ['jakarta', 'Jakarta'],
  ['toasty', 'Toasty'],
  ['subtle', 'Subtle'],
  ['light', 'Light'],
  ['fresh', 'Fresh'],
  ['lively', 'Lively'],
  ['crisp', 'Crisp'],
  ['fade', 'Fade'],
  ['new_york', 'New York'],
  ['cinematic_teal', 'Cinematic'],
  ['shade', 'Shade'],
  ['summer', 'Summer'],
  ['latte', 'Latte'],
  ['spring', 'Spring'],
  ['antique', 'Antique'],
  ['wash', 'Wash'],
  ['euphoria', 'Euphoria'],
  ['autumn', 'Autumn'],
  ['disposable', 'Disposable'],
  ['lounge', 'Lounge'],
  ['simple_cool', 'Simple cool'],
  ['fade_cool', 'Fade cool'],
  ['boost_cool', 'Boost cool'],
  ['frosty', 'Frosty'],
  ['indigo', 'Indigo'],
  ['stargirl', 'Stargirl'],
  ['denim', 'Denim'],
  ['simple_warm', 'Simple warm'],
  ['boost_warm', 'Boost warm'],
  ['fade_warm', 'Fade warm'],
  ['los_angeles', 'Los Angeles'],
  ['abu_dhabi', 'Abu Dhabi'],
  ['vintage_warm', 'Vintage warm'],
  ['butter', 'Butter'],
  ['lemon', 'Lemon'],
  ['amber', 'Amber'],
  ['soft_light', 'Soft light'],
  ['buenos_aires', 'Buenos Aires'],
  ['cairo', 'Cairo'],
  ['jaipur', 'Jaipur'],
  ['melbourne', 'Melbourne'],
  ['lagos', 'Lagos'],
  ['overexposed', 'Overexposed'],
  ['glow', 'Glow'],
  ['midnight', 'Midnight'],
  ['dusk', 'Dusk'],
  ['honey', 'Honey'],
  ['blush', 'Blush'],
  ['sunset', 'Sunset'],
  ['dandelion', 'Dandelion'],
  ['blue_hour', 'BlueHour'],
  ['noir', 'Noir'],
  ['silver', 'Silver'],
];

/** CSS filters for the web preview. backend/render_filters.py turns the same strings into FFmpeg filters. */
export const CSS_FILTERS: Record<string, string> = {
  warm: 'sepia(0.16) saturate(1.12)',
  cool: 'hue-rotate(9deg) saturate(1.06)',
  mono: 'grayscale(1) contrast(1.04)',
  vivid: 'saturate(1.22) contrast(1.08)',
  vintage: 'sepia(0.24) saturate(0.8) contrast(0.92)',
  soft: 'saturate(0.92) contrast(0.92)',
  film: 'sepia(0.12) saturate(0.88) contrast(0.96)',
  saudade: 'brightness(1.02) contrast(0.9) saturate(0.82) sepia(0.14)',
  cafune: 'brightness(1.03) contrast(0.94) saturate(0.9) sepia(0.2)',
  borogodo: 'contrast(1.06) saturate(1.15) sepia(0.1) hue-rotate(356deg)',
  simple: 'brightness(1.02) contrast(1.03) saturate(1.04)',
  boost: 'brightness(1.02) contrast(1.12) saturate(1.25)',
  oslo: 'brightness(1.04) contrast(0.95) saturate(0.82) hue-rotate(8deg)',
  paris: 'brightness(1.05) contrast(0.94) saturate(0.95) sepia(0.1) hue-rotate(354deg)',
  jakarta: 'contrast(1.05) saturate(1.12) sepia(0.18) hue-rotate(356deg)',
  toasty: 'contrast(1.04) saturate(1.05) sepia(0.3) hue-rotate(354deg)',
  subtle: 'brightness(1.01) contrast(0.98) saturate(0.96) sepia(0.04)',
  light: 'brightness(1.1) contrast(0.92) saturate(0.96)',
  fresh: 'brightness(1.05) contrast(1.02) saturate(1.12) hue-rotate(6deg)',
  lively: 'brightness(1.03) contrast(1.08) saturate(1.3) sepia(0.04)',
  crisp: 'brightness(1.02) contrast(1.15) saturate(1.06)',
  fade: 'brightness(1.06) contrast(0.82) saturate(0.85) sepia(0.05)',
  new_york: 'brightness(0.98) contrast(1.1) saturate(0.8) sepia(0.05) hue-rotate(4deg)',
  cinematic_teal: 'brightness(0.97) contrast(1.12) saturate(0.9) sepia(0.06) hue-rotate(10deg)',
  shade: 'brightness(0.9) contrast(1.06) saturate(0.92)',
  summer: 'brightness(1.06) contrast(1.02) saturate(1.15) sepia(0.18) hue-rotate(356deg)',
  latte: 'brightness(1.04) contrast(0.9) saturate(0.8) sepia(0.28)',
  spring: 'brightness(1.06) contrast(0.98) saturate(1.1) sepia(0.05) hue-rotate(10deg)',
  antique: 'contrast(0.9) saturate(0.7) sepia(0.4)',
  wash: 'brightness(1.08) contrast(0.8) saturate(0.75) sepia(0.08)',
  euphoria: 'brightness(1.02) contrast(1.05) saturate(1.25) hue-rotate(348deg)',
  autumn: 'brightness(0.98) contrast(1.05) saturate(1.08) sepia(0.32) hue-rotate(350deg)',
  disposable: 'brightness(1.04) contrast(1.1) saturate(1.08) sepia(0.16) hue-rotate(352deg)',
  lounge: 'brightness(0.96) contrast(0.96) saturate(0.9) sepia(0.2) hue-rotate(356deg)',
  simple_cool: 'brightness(1.02) contrast(1.02) hue-rotate(12deg)',
  fade_cool: 'brightness(1.06) contrast(0.84) saturate(0.82) hue-rotate(14deg)',
  boost_cool: 'brightness(1.02) contrast(1.12) saturate(1.2) hue-rotate(14deg)',
  frosty: 'brightness(1.1) contrast(0.9) saturate(0.7) hue-rotate(18deg)',
  indigo: 'brightness(0.96) contrast(1.05) saturate(1.1) hue-rotate(28deg)',
  stargirl: 'brightness(1.04) saturate(1.2) hue-rotate(40deg)',
  denim: 'brightness(0.98) contrast(1.02) saturate(0.85) hue-rotate(20deg)',
  simple_warm: 'brightness(1.02) contrast(1.02) saturate(1.04) sepia(0.14)',
  boost_warm: 'brightness(1.02) contrast(1.12) saturate(1.2) sepia(0.18)',
  fade_warm: 'brightness(1.06) contrast(0.84) saturate(0.85) sepia(0.2)',
  los_angeles: 'brightness(1.05) contrast(1.04) saturate(1.12) sepia(0.22) hue-rotate(354deg)',
  abu_dhabi: 'brightness(1.03) contrast(1.02) saturate(0.95) sepia(0.3) hue-rotate(358deg)',
  vintage_warm: 'contrast(0.9) saturate(0.85) sepia(0.38) hue-rotate(354deg)',
  butter: 'brightness(1.06) contrast(0.94) sepia(0.26) hue-rotate(350deg)',
  lemon: 'brightness(1.05) saturate(1.12) sepia(0.12) hue-rotate(346deg)',
  amber: 'contrast(1.06) saturate(1.1) sepia(0.42) hue-rotate(350deg)',
  soft_light: 'brightness(1.12) contrast(0.86) saturate(0.9) sepia(0.04)',
  buenos_aires: 'brightness(1.02) contrast(1.04) saturate(0.9) sepia(0.14) hue-rotate(6deg)',
  cairo: 'brightness(1.02) contrast(1.06) saturate(1.02) sepia(0.34) hue-rotate(356deg)',
  jaipur: 'brightness(1.02) contrast(1.08) saturate(1.2) sepia(0.24) hue-rotate(348deg)',
  melbourne: 'brightness(1.04) contrast(0.96) saturate(0.9) hue-rotate(10deg)',
  lagos: 'contrast(1.1) saturate(1.18) sepia(0.12) hue-rotate(354deg)',
  overexposed: 'brightness(1.22) contrast(0.88) saturate(0.9)',
  glow: 'brightness(1.1) contrast(0.9) saturate(1.08) sepia(0.1) hue-rotate(356deg)',
  midnight: 'brightness(0.85) contrast(1.12) saturate(0.85) hue-rotate(16deg)',
  dusk: 'brightness(0.92) contrast(1.02) saturate(0.95) sepia(0.18) hue-rotate(14deg)',
  honey: 'brightness(1.03) contrast(1.02) saturate(1.05) sepia(0.36) hue-rotate(352deg)',
  blush: 'brightness(1.05) contrast(0.96) sepia(0.1) hue-rotate(342deg)',
  sunset: 'contrast(1.06) saturate(1.15) sepia(0.3) hue-rotate(344deg)',
  dandelion: 'brightness(1.06) contrast(0.98) saturate(1.1) sepia(0.2) hue-rotate(342deg)',
  blue_hour: 'brightness(0.95) contrast(1.04) saturate(0.95) hue-rotate(24deg)',
  noir: 'brightness(0.95) contrast(1.25) grayscale(1)',
  silver: 'brightness(1.06) contrast(0.9) grayscale(1)',
  cinematic: 'contrast(1.08) saturate(0.9)',
  luxury: 'contrast(1.08) saturate(0.94)',
  editorial: 'contrast(1.06) saturate(0.86)',
  action: 'contrast(1.12) saturate(1.12)',
  fast_pace: 'contrast(1.08) saturate(1.12)',
  minimal: 'saturate(0.85)',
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


// ---------------- Adjust (backend/render_filters.py adjust_css is the twin) ----------------
const adjustNum = (value: number) => {
  const text = String(Number(value.toFixed(3)));
  return text === '-0' ? '0' : text;
};

/** CSS filter ops for the Adjust sliders, '' when neutral. Same maths as the export. */
export function adjustCss(adjust?: { contrast?: number; saturation?: number; warmth?: number; fade?: number }) {
  if (!adjust) return '';
  const value = (raw: unknown, low = -100) => {
    const number = Number(raw ?? 0);
    return Number.isFinite(number) ? Math.max(low, Math.min(100, number)) / 100 : 0;
  };
  const contrast = value(adjust.contrast);
  const saturation = value(adjust.saturation);
  const warmth = value(adjust.warmth);
  const fade = value(adjust.fade, 0);
  const ops: string[] = [];
  if (contrast) ops.push(`contrast(${adjustNum(1 + contrast * 0.5)})`);
  if (saturation) ops.push(`saturate(${adjustNum(1 + saturation)})`);
  if (warmth > 0) ops.push(`sepia(${adjustNum(warmth * 0.35)})`);
  else if (warmth < 0) ops.push(`hue-rotate(${adjustNum(-warmth * 14)}deg)`);
  if (fade) ops.push(`contrast(${adjustNum(1 - fade * 0.35)}) brightness(${adjustNum(1 + fade * 0.08)})`);
  return ops.join(' ');
}

/** Adjust sliders drawn on the GPU (tint, highlights, shadows, vignette, sharpen), as -1 – 1. */
export function gradeValues(adjust?: { tint?: number; highlights?: number; shadows?: number; vignette?: number; sharpen?: number }) {
  const v = (raw: unknown, low = -100) => {
    const n = Number(raw ?? 0);
    return Number.isFinite(n) ? Math.max(low, Math.min(100, n)) / 100 : 0;
  };
  return [v(adjust?.tint), v(adjust?.highlights), v(adjust?.shadows), v(adjust?.vignette, 0), v(adjust?.sharpen, 0)];
}
export const hasGrade = (adjust?: Parameters<typeof gradeValues>[0]) => gradeValues(adjust).some((value) => value !== 0);

/** Adjust → HSL colours, in the shader's order. */
export const HSL_COLORS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const;
export type HslColor = typeof HSL_COLORS[number];
export type HslAdjust = Partial<Record<HslColor, [number, number, number]>>; // hue, saturation, lightness, -100 – 100

/** 24 numbers (-1 – 1) for the shader / LUT, or null when nothing changes. */
export function hslValues(hsl?: HslAdjust) {
  const out: number[] = [];
  let any = false;
  for (const color of HSL_COLORS) {
    const entry = hsl?.[color] || [0, 0, 0];
    for (let k = 0; k < 3; k += 1) {
      const n = Number(entry[k] ?? 0);
      const value = Number.isFinite(n) ? Math.max(-100, Math.min(100, n)) / 100 : 0;
      if (value) any = true;
      out.push(value);
    }
  }
  return any ? out : null;
}

/** Adjust → curves: per channel, the points at 25 / 50 / 75 % moved by -100 – 100 (= ±0.25). */
export const CURVE_CHANNELS = ['rgb', 'red', 'green', 'blue'] as const;
export type CurveChannel = typeof CURVE_CHANNELS[number];
export type CurvesAdjust = Partial<Record<CurveChannel, [number, number, number]>>;
export function curveValues(curves?: CurvesAdjust) {
  const out: number[] = [];
  for (const name of CURVE_CHANNELS) {
    const entry = curves?.[name] || [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const n = Number(entry[k]);
      out.push(Number.isFinite(n) ? (Math.max(-100, Math.min(100, n)) / 100) * 0.25 : 0);
    }
  }
  return out.some(Boolean) ? out : null;
}
/** The curve's value at x (0 – 1); twin of curveAt() in glTransitions.ts and render_filters.curve_at. */
export function curveAt(x: number, d0: number, d1: number, d2: number) {
  const y = [0, 0.25 + d0, 0.5 + d1, 0.75 + d2, 1];
  const s = Math.max(0, Math.min(1, x)) * 4;
  const i = Math.min(Math.floor(s), 3);
  const t = s - i;
  const m = (k: number) => (k === 0 ? y[1] - y[0] : k === 4 ? y[4] - y[3] : (y[k + 1] - y[k - 1]) / 2);
  const t2 = t * t;
  const t3 = t2 * t;
  const v = (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * m(i) + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * m(i + 1);
  return Math.max(0, Math.min(1, v));
}

/** Adjust → colour wheels: shadows / midtones / highlights, each [hue 0 – 360, amount 0 – 100]. */
export const WHEELS = ['shadows', 'midtones', 'highlights'] as const;
export type WheelsAdjust = Partial<Record<typeof WHEELS[number], [number, number]>>;
export function wheelValues(wheels?: WheelsAdjust) {
  const out: number[] = [];
  let any = false;
  for (const name of WHEELS) {
    const [hue, amount] = wheels?.[name] || [0, 0];
    const h = Number.isFinite(Number(hue)) ? ((Number(hue) % 360) + 360) % 360 / 360 : 0;
    const a = Number.isFinite(Number(amount)) ? Math.max(0, Math.min(100, Number(amount))) / 100 : 0;
    if (a) any = true;
    out.push(h, a);
  }
  return any ? out : null;
}
