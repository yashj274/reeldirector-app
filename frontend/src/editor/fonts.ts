// Fonts available in the text tool.
// `expoFamily` is the name registered with useFonts from the bundled files.
// `renderFamily` is the Google Fonts family name the cloud renderer uses.
// Keep this list in sync with backend/render_text.py.

import type { FontWeight } from './types';

export interface ReelFont {
  id: string;
  label: string;
  renderFamily: string;
  weights: FontWeight[];
  // expo family name for each weight, e.g. 'Inter_700Bold'
  expoFamily: Partial<Record<FontWeight, string>>;
  category: 'sans' | 'display' | 'serif' | 'script';
  /** Font picker tab, like Edits: Simple, Bold, Retro, Playful, Elegant. */
  group: FontGroup;
  /** Loaded when the text tool opens or a project uses it (the first 11 load with the editor). */
  lazy?: boolean;
}

export type FontGroup = 'simple' | 'bold' | 'retro' | 'playful' | 'elegant';
export const FONT_GROUPS: [FontGroup, string][] = [
  ['simple', 'Simple'], ['bold', 'Bold'], ['retro', 'Retro'], ['playful', 'Playful'], ['elegant', 'Elegant'],
];

export const REEL_FONTS: ReelFont[] = [
  {
    id: 'inter', label: 'Clean', renderFamily: 'Inter', category: 'sans', group: 'simple',
    weights: [700], expoFamily: { 700: 'Inter_700Bold' },
  },
  {
    id: 'montserrat', label: 'Modern', renderFamily: 'Montserrat', category: 'sans', group: 'simple',
    weights: [700], expoFamily: { 700: 'Montserrat_700Bold' },
  },
  {
    id: 'space-grotesk', label: 'Tech', renderFamily: 'Space Grotesk', category: 'sans', group: 'simple',
    weights: [700], expoFamily: { 700: 'SpaceGrotesk_700Bold' },
  },
  {
    id: 'bebas', label: 'Title', renderFamily: 'Bebas Neue', category: 'display', group: 'bold',
    weights: [400], expoFamily: { 400: 'BebasNeue_400Regular' },
  },
  {
    id: 'anton', label: 'Bold', renderFamily: 'Anton', category: 'display', group: 'bold',
    weights: [400], expoFamily: { 400: 'Anton_400Regular' },
  },
  {
    id: 'archivo-black', label: 'Heavy', renderFamily: 'Archivo Black', category: 'display', group: 'bold',
    weights: [400], expoFamily: { 400: 'ArchivoBlack_400Regular' },
  },
  {
    id: 'fraunces', label: 'Soft serif', renderFamily: 'Fraunces', category: 'serif', group: 'elegant',
    weights: [400], expoFamily: { 400: 'Fraunces_400Regular' },
  },
  {
    id: 'playfair', label: 'Elegant', renderFamily: 'Playfair Display', category: 'serif', group: 'elegant',
    weights: [400], expoFamily: { 400: 'PlayfairDisplay_400Regular' },
  },
  {
    id: 'dm-serif', label: 'Editorial', renderFamily: 'DM Serif Display', category: 'serif', group: 'elegant',
    weights: [400], expoFamily: { 400: 'DMSerifDisplay_400Regular' },
  },
  {
    id: 'caveat', label: 'Handwritten', renderFamily: 'Caveat', category: 'script', group: 'playful',
    weights: [400], expoFamily: { 400: 'Caveat_400Regular' },
  },
  {
    id: 'marker', label: 'Marker', renderFamily: 'Permanent Marker', category: 'script', group: 'playful',
    weights: [400], expoFamily: { 400: 'PermanentMarker_400Regular' },
  },
  {
    id: 'poppins', label: 'Poppins', renderFamily: 'Poppins', category: 'sans', group: 'simple', lazy: true,
    weights: [700], expoFamily: { 700: 'Poppins_600SemiBold' },
  },
  {
    id: 'dm-sans', label: 'DM Sans', renderFamily: 'DM Sans', category: 'sans', group: 'simple', lazy: true,
    weights: [700], expoFamily: { 700: 'DMSans_700Bold' },
  },
  {
    id: 'outfit', label: 'Outfit', renderFamily: 'Outfit', category: 'sans', group: 'simple', lazy: true,
    weights: [700], expoFamily: { 700: 'Outfit_700Bold' },
  },
  {
    id: 'manrope', label: 'Manrope', renderFamily: 'Manrope', category: 'sans', group: 'simple', lazy: true,
    weights: [700], expoFamily: { 700: 'Manrope_800ExtraBold' },
  },
  {
    id: 'oswald', label: 'Oswald', renderFamily: 'Oswald', category: 'display', group: 'bold', lazy: true,
    weights: [700], expoFamily: { 700: 'Oswald_700Bold' },
  },
  {
    id: 'bricolage', label: 'Bricolage', renderFamily: 'Bricolage Grotesque', category: 'display', group: 'bold', lazy: true,
    weights: [700], expoFamily: { 700: 'BricolageGrotesque_800ExtraBold' },
  },
  {
    id: 'syne', label: 'Syne', renderFamily: 'Syne', category: 'display', group: 'bold', lazy: true,
    weights: [700], expoFamily: { 700: 'Syne_800ExtraBold' },
  },
  {
    id: 'unbounded', label: 'Unbounded', renderFamily: 'Unbounded', category: 'display', group: 'bold', lazy: true,
    weights: [700], expoFamily: { 700: 'Unbounded_700Bold' },
  },
  {
    id: 'rubik-mono', label: 'Rubik Mono', renderFamily: 'Rubik Mono One', category: 'display', group: 'bold', lazy: true,
    weights: [400], expoFamily: { 400: 'RubikMonoOne_400Regular' },
  },
  {
    id: 'righteous', label: 'Righteous', renderFamily: 'Righteous', category: 'display', group: 'retro', lazy: true,
    weights: [400], expoFamily: { 400: 'Righteous_400Regular' },
  },
  {
    id: 'monoton', label: 'Monoton', renderFamily: 'Monoton', category: 'display', group: 'retro', lazy: true,
    weights: [400], expoFamily: { 400: 'Monoton_400Regular' },
  },
  {
    id: 'shrikhand', label: 'Shrikhand', renderFamily: 'Shrikhand', category: 'display', group: 'retro', lazy: true,
    weights: [400], expoFamily: { 400: 'Shrikhand_400Regular' },
  },
  {
    id: 'abril', label: 'Abril', renderFamily: 'Abril Fatface', category: 'display', group: 'retro', lazy: true,
    weights: [400], expoFamily: { 400: 'AbrilFatface_400Regular' },
  },
  {
    id: 'bungee', label: 'Bungee', renderFamily: 'Bungee', category: 'display', group: 'retro', lazy: true,
    weights: [400], expoFamily: { 400: 'Bungee_400Regular' },
  },
  {
    id: 'pacifico', label: 'Pacifico', renderFamily: 'Pacifico', category: 'script', group: 'playful', lazy: true,
    weights: [400], expoFamily: { 400: 'Pacifico_400Regular' },
  },
  {
    id: 'lobster', label: 'Lobster', renderFamily: 'Lobster', category: 'script', group: 'playful', lazy: true,
    weights: [400], expoFamily: { 400: 'Lobster_400Regular' },
  },
  {
    id: 'fredoka', label: 'Fredoka', renderFamily: 'Fredoka', category: 'script', group: 'playful', lazy: true,
    weights: [700], expoFamily: { 700: 'Fredoka_700Bold' },
  },
  {
    id: 'baloo', label: 'Baloo', renderFamily: 'Baloo 2', category: 'script', group: 'playful', lazy: true,
    weights: [700], expoFamily: { 700: 'Baloo2_800ExtraBold' },
  },
  {
    id: 'comfortaa', label: 'Comfortaa', renderFamily: 'Comfortaa', category: 'script', group: 'playful', lazy: true,
    weights: [700], expoFamily: { 700: 'Comfortaa_700Bold' },
  },
  {
    id: 'dancing', label: 'Dancing', renderFamily: 'Dancing Script', category: 'script', group: 'playful', lazy: true,
    weights: [700], expoFamily: { 700: 'DancingScript_700Bold' },
  },
  {
    id: 'cormorant', label: 'Cormorant', renderFamily: 'Cormorant Garamond', category: 'serif', group: 'elegant', lazy: true,
    weights: [700], expoFamily: { 700: 'CormorantGaramond_700Bold' },
  },
  {
    id: 'baskerville', label: 'Baskerville', renderFamily: 'Libre Baskerville', category: 'serif', group: 'elegant', lazy: true,
    weights: [700], expoFamily: { 700: 'LibreBaskerville_700Bold' },
  },
  {
    id: 'instrument-serif', label: 'Instrument', renderFamily: 'Instrument Serif', category: 'serif', group: 'elegant', lazy: true,
    weights: [400], expoFamily: { 400: 'InstrumentSerif_400Regular' },
  },
  {
    id: 'bodoni', label: 'Bodoni', renderFamily: 'Bodoni Moda', category: 'serif', group: 'elegant', lazy: true,
    weights: [700], expoFamily: { 700: 'BodoniModa_700Bold' },
  },
  {
    id: 'great-vibes', label: 'Great Vibes', renderFamily: 'Great Vibes', category: 'script', group: 'elegant', lazy: true,
    weights: [400], expoFamily: { 400: 'GreatVibes_400Regular' },
  },
  {
    id: 'space-mono', label: 'Space Mono', renderFamily: 'Space Mono', category: 'sans', group: 'retro', lazy: true,
    weights: [700], expoFamily: { 700: 'SpaceMono_700Bold' },
  },
  {
    id: 'press-start', label: 'Pixel', renderFamily: 'Press Start 2P', category: 'display', group: 'retro', lazy: true,
    weights: [400], expoFamily: { 400: 'PressStart2P_400Regular' },
  },
  {
    id: 'barlow-condensed', label: 'Barlow Condensed', renderFamily: 'Barlow Condensed', category: 'sans', group: 'bold', lazy: true,
    weights: [800], expoFamily: { 800: 'BarlowCondensed_800ExtraBold' },
  },
  {
    id: 'bowlby', label: 'Bowlby', renderFamily: 'Bowlby One', category: 'display', group: 'bold', lazy: true,
    weights: [400], expoFamily: { 400: 'BowlbyOne_400Regular' },
  },
  {
    id: 'kanit', label: 'Kanit', renderFamily: 'Kanit', category: 'sans', group: 'bold', lazy: true,
    weights: [800], expoFamily: { 800: 'Kanit_800ExtraBold' },
  },
  {
    id: 'sora', label: 'Sora', renderFamily: 'Sora', category: 'sans', group: 'simple', lazy: true,
    weights: [700], expoFamily: { 700: 'Sora_700Bold' },
  },
  {
    id: 'kaushan', label: 'Kaushan', renderFamily: 'Kaushan Script', category: 'script', group: 'playful', lazy: true,
    weights: [400], expoFamily: { 400: 'KaushanScript_400Regular' },
  },
];


export function getFont(id: string): ReelFont {
  return REEL_FONTS.find((f) => f.id === id) ?? REEL_FONTS[0];
}

/** Closest weight the font actually has. */
export function resolveWeight(font: ReelFont, weight: FontWeight): FontWeight {
  return font.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), font.weights[0]);
}

/** Family name to put in a React Native <Text style={{ fontFamily }}>. */
export function expoFontFamily(fontId: string, weight: FontWeight): string {
  const font = getFont(fontId);
  return font.expoFamily[resolveWeight(font, weight)] ?? Object.values(font.expoFamily)[0]!;
}
