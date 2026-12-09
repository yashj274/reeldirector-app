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
