import { Platform } from 'react-native';

// Design tokens from design_guidelines.json ("Glass / Luxe", dark).
// Screens must take every colour, font and text size from here: no hex values
// or ad-hoc font sizes in components.

const palette = {
  surface: '#0A0B0E',
  onSurface: '#F2F3F7',
  surface2: '#14161C',
  onSurface2: '#9CA3AF',
  surface3: '#1F222B',
  onSurface3: '#8E96A4',
  surfaceInverse: '#F2F3F7',
  onSurfaceInverse: '#0A0B0E',
  brand: '#E0115F',
  brandDim: '#B30E4C',
  brandTint: '#3E0F21',
  onBrand: '#FFFFFF',
  onBrandTint: '#FFB3CD',
  success: '#10B981',
  warning: '#F59E0B',
  // Timeline layers, like Edits: text purple, overlays blue (effects use warning orange, audio success green).
  layerText: '#5B3FD9',
  layerTextEdge: '#8C74FF',
  layerOverlay: '#1E5BB8',
  layerOverlayEdge: '#4D8DFF',
  onWarning: '#1F2937',
  error: '#EF4444',
  border: '#272A35',
  borderStrong: '#373C4B',
  divider: '#1F222B',
  white: '#FFFFFF',
  black: '#000000',
};

export const theme = {
  color: {
    ...palette,
    // Translucent layers for glass panels and anything drawn over video.
    scrim: 'rgba(0,0,0,0.55)',
    scrimStrong: 'rgba(0,0,0,0.76)',
    scrimLight: 'rgba(0,0,0,0.35)',
    glass: 'rgba(20,22,28,0.88)',
    glassLight: 'rgba(255,255,255,0.08)',
    glassBorder: 'rgba(255,255,255,0.14)',
    onVideo: '#FFFFFF',
    onVideoMuted: 'rgba(255,255,255,0.72)',
    brandGlow: 'rgba(224,17,95,0.28)',
    successTint: 'rgba(16,185,129,0.16)',
    warningTint: 'rgba(245,158,11,0.16)',
    errorTint: 'rgba(239,68,68,0.16)',
    transparent: 'transparent',
    // Brighter glass fill for buttons, tracks, grid lines and outlines on video.
    glassStrong: 'rgba(255,255,255,0.22)',
    // Outline for errorTint boxes.
    errorBorder: 'rgba(239,68,68,0.32)',
    // Solid-ish error banner that stays readable over the live camera feed.
    errorGlass: 'rgba(179,14,76,0.88)',
  },
  // Colours a creator can pick for text burned into the video. These are
  // content values the export renderer also knows, not UI colours.
  reelText: {
    white: '#FFFFFF',
    gold: '#F5C869',
    pink: '#E0115F',
    black: '#101114',
  } as Record<string, string>,
  // Rough native stand-ins for the CSS filters used on web preview.
  // Adjust → HSL colour dots.
  hslSwatch: {
    red: '#E5484D', orange: '#F76B15', yellow: '#FFD60A', green: '#30A46C',
    aqua: '#12A594', blue: '#3E63DD', purple: '#8E4EC6', magenta: '#D6409F',
  } as Record<string, string>,
  filterTint: {
    warm: 'rgba(233,139,65,0.15)', cool: 'rgba(62,129,220,0.15)', vintage: 'rgba(185,139,78,0.17)',
    film: 'rgba(125,92,58,0.10)', soft: 'rgba(255,255,255,0.08)', luxury: 'rgba(38,24,13,0.15)',
    mono: 'rgba(255,255,255,0.14)', vivid: 'rgba(224,17,95,0.08)',
  } as Record<string, string>,
  radius: { sm: 6, md: 12, lg: 20, xl: 28, pill: 999 },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 },
  // The only five text sizes in the app (design_guidelines.json typography.scale).
  size: { sm: 12, base: 14, lg: 16, xl: 20, xxl: 24 },
  font: {
    display: Platform.select({ web: '"Fraunces-SemiBold", Georgia, serif', default: 'Fraunces-SemiBold' }),
    text: Platform.select({ web: '"Satoshi-Regular", system-ui, sans-serif', default: 'Satoshi-Regular' }),
    textMedium: Platform.select({ web: '"Satoshi-Medium", system-ui, sans-serif', default: 'Satoshi-Medium' }),
    textBold: Platform.select({ web: '"Satoshi-Bold", system-ui, sans-serif', default: 'Satoshi-Bold' }),
    mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' }),
  },
};

/**
 * Ready-made text styles. Pick one of these rather than setting fontSize and
 * fontFamily by hand, so the app keeps to one type scale.
 */
export const type = {
  display: { fontFamily: theme.font.display, fontSize: theme.size.xxl, color: palette.onSurface },
  title: { fontFamily: theme.font.display, fontSize: theme.size.xl, color: palette.onSurface },
  heading: { fontFamily: theme.font.textBold, fontSize: theme.size.lg, color: palette.onSurface },
  body: { fontFamily: theme.font.text, fontSize: theme.size.base, color: palette.onSurface },
  bodyStrong: { fontFamily: theme.font.textBold, fontSize: theme.size.base, color: palette.onSurface },
  label: { fontFamily: theme.font.textMedium, fontSize: theme.size.sm, color: palette.onSurface2 },
  labelStrong: { fontFamily: theme.font.textBold, fontSize: theme.size.sm, color: palette.onSurface },
  caps: { fontFamily: theme.font.textBold, fontSize: theme.size.sm, color: palette.onSurface3, letterSpacing: 0.8, textTransform: 'uppercase' as const },
  mono: { fontFamily: theme.font.mono, fontSize: theme.size.sm, color: palette.onSurface, fontVariant: ['tabular-nums' as const] },
};

export type Theme = typeof theme;
