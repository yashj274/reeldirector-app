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

/** CSS filters for the web preview, close to what the renderer applies. */
export const CSS_FILTERS: Record<string, string> = {
  warm: 'sepia(0.16) saturate(1.12)', cool: 'hue-rotate(9deg) saturate(1.06)',
  mono: 'grayscale(1) contrast(1.04)', vivid: 'saturate(1.22) contrast(1.08)',
  vintage: 'sepia(0.24) saturate(0.8) contrast(0.92)', soft: 'saturate(0.92) contrast(0.92)',
  film: 'sepia(0.12) saturate(0.88) contrast(0.96)',
  cinematic: 'contrast(1.08) saturate(0.9)', luxury: 'contrast(1.08) saturate(0.94)',
  editorial: 'contrast(1.06) saturate(0.86)', action: 'contrast(1.12) saturate(1.12)',
  fast_pace: 'contrast(1.08) saturate(1.12)', minimal: 'saturate(0.85)',
};

export const TEXT_ANIMATIONS: [string, string][] = [
  ['none', 'None'], ['fade', 'Fade'], ['pop', 'Pop'], ['slide-up', 'Slide up'], ['typewriter', 'Typewriter'], ['word-by-word', 'Word by word'],
];
