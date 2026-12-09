export type TextAnimation = 'none' | 'fade' | 'pop' | 'slide-up' | 'typewriter' | 'word-by-word';

export const TEXT_STYLES: {
  id: string; label: string; font: string; size: string; color: string;
  position: string; animation: TextAnimation;
}[] = [
  { id: 'clean', label: 'Clean', font: 'inter', size: 'medium', color: 'white', position: 'bottom', animation: 'fade' },
  { id: 'cinematic', label: 'Cinematic', font: 'playfair', size: 'large', color: 'gold', position: 'center', animation: 'fade' },
  { id: 'bold', label: 'Bold', font: 'anton', size: 'large', color: 'white', position: 'center', animation: 'pop' },
  { id: 'modern', label: 'Modern', font: 'montserrat', size: 'medium', color: 'pink', position: 'bottom', animation: 'slide-up' },
  { id: 'editorial', label: 'Editorial', font: 'dm-serif', size: 'large', color: 'white', position: 'top', animation: 'fade' },
  { id: 'handwritten', label: 'Handwritten', font: 'caveat', size: 'large', color: 'gold', position: 'center', animation: 'word-by-word' },
  { id: 'retro', label: 'Retro', font: 'bebas', size: 'large', color: 'pink', position: 'top', animation: 'typewriter' },
  { id: 'tech', label: 'Tech', font: 'space-grotesk', size: 'medium', color: 'white', position: 'center', animation: 'slide-up' },
  { id: 'soft', label: 'Soft', font: 'fraunces', size: 'medium', color: 'gold', position: 'bottom', animation: 'fade' },
  { id: 'marker', label: 'Marker', font: 'marker', size: 'large', color: 'white', position: 'center', animation: 'pop' },
];


/** One-tap text looks (Text → Styles), like Edits' style presets: font, colour and finish. */
export const TEXT_LOOKS: { id: string; label: string; fontId: string; color: string; effect: 'none' | 'outline' | 'shadow' | 'box' | 'soft' }[] = [
  { id: 'headline', label: 'Headline', fontId: 'anton', color: '#FFFFFF', effect: 'outline' },
  { id: 'sunday', label: 'Sunday', fontId: 'pacifico', color: '#FFFFFF', effect: 'shadow' },
  { id: 'neon', label: 'Neon', fontId: 'monoton', color: '#FF4FD8', effect: 'shadow' },
  { id: 'retro_pop', label: 'Retro pop', fontId: 'shrikhand', color: '#FFB000', effect: 'shadow' },
  { id: 'minimal', label: 'Minimal', fontId: 'outfit', color: '#FFFFFF', effect: 'none' },
  { id: 'boxed', label: 'Boxed', fontId: 'dm-sans', color: '#FFFFFF', effect: 'box' },
  { id: 'classic', label: 'Classic', fontId: 'cormorant', color: '#FFFFFF', effect: 'shadow' },
  { id: 'bubble', label: 'Bubble', fontId: 'fredoka', color: '#FFE14D', effect: 'outline' },
  { id: 'script', label: 'Script', fontId: 'dancing', color: '#FFFFFF', effect: 'shadow' },
  { id: 'loud', label: 'Loud', fontId: 'bungee', color: '#FF3B30', effect: 'outline' },
  { id: 'magazine', label: 'Magazine', fontId: 'abril', color: '#FFFFFF', effect: 'none' },
  { id: 'note', label: 'Note', fontId: 'comfortaa', color: '#111111', effect: 'soft' },
];

/** Title + subtitle layouts (Text → Titles), like Edits' Titles tab. Sizes: % of the shorter edge. */
export type TitlePart = { text: string; fontId: string; size: number; color: string; effect: 'none' | 'outline' | 'shadow' | 'box' | 'soft'; y: number };
export const TITLE_LAYOUTS: { id: string; label: string; parts: [TitlePart, TitlePart] }[] = [
  { id: 'big_small', label: 'Big & small', parts: [
    { text: 'BIG TITLE', fontId: 'anton', size: 12, color: '#FFFFFF', effect: 'outline', y: 45 },
    { text: 'a small subtitle', fontId: 'outfit', size: 4.4, color: '#FFFFFF', effect: 'shadow', y: 55 }] },
  { id: 'classic', label: 'Classic', parts: [
    { text: 'The Title', fontId: 'cormorant', size: 10, color: '#FFFFFF', effect: 'shadow', y: 45 },
    { text: 'A SHORT SUBTITLE', fontId: 'dm-sans', size: 3.6, color: '#FFFFFF', effect: 'shadow', y: 54 }] },
  { id: 'location', label: 'Location', parts: [
    { text: 'PLACE NAME', fontId: 'bebas', size: 11, color: '#FFFFFF', effect: 'shadow', y: 78 },
    { text: 'City, Country', fontId: 'outfit', size: 4.2, color: '#FFFFFF', effect: 'shadow', y: 86 }] },
  { id: 'script', label: 'Script', parts: [
    { text: 'Sunday', fontId: 'pacifico', size: 11, color: '#FFFFFF', effect: 'shadow', y: 44 },
    { text: 'morning routine', fontId: 'poppins', size: 4.2, color: '#FFFFFF', effect: 'shadow', y: 55 }] },
  { id: 'headline', label: 'Headline', parts: [
    { text: 'HEADLINE', fontId: 'dm-sans', size: 7, color: '#FFFFFF', effect: 'box', y: 18 },
    { text: 'the story in one line', fontId: 'outfit', size: 4, color: '#111111', effect: 'soft', y: 26 }] },
  { id: 'magazine', label: 'Magazine', parts: [
    { text: 'Issue', fontId: 'abril', size: 13, color: '#FFFFFF', effect: 'none', y: 22 },
    { text: 'STYLE · TRAVEL · FOOD', fontId: 'manrope', size: 3.4, color: '#FFFFFF', effect: 'shadow', y: 32 }] },
  { id: 'retro', label: 'Retro', parts: [
    { text: 'Groovy', fontId: 'shrikhand', size: 11, color: '#FFB000', effect: 'shadow', y: 44 },
    { text: 'EST. 2026', fontId: 'righteous', size: 4.4, color: '#FFFFFF', effect: 'shadow', y: 55 }] },
  { id: 'neon', label: 'Neon', parts: [
    { text: 'NIGHT', fontId: 'monoton', size: 11, color: '#FF4FD8', effect: 'shadow', y: 42 },
    { text: 'out in the city', fontId: 'syne', size: 4.2, color: '#FFFFFF', effect: 'shadow', y: 54 }] },
];
