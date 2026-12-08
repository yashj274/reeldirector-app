// The built-in sound effects (synthesized on the server by backend/make_sfx.py).
// No React imports: tests run this in Node.
import { addItem, getTrack, newId } from './editDoc.ts';
import type { AudioItem, EditProject } from './types';

export type SoundEffect = { id: string; label: string; icon: string; seconds: number };

export const SOUND_EFFECTS: SoundEffect[] = [
  { id: 'whoosh', label: 'Whoosh', icon: 'swap-horizontal-outline', seconds: 0.7 },
  { id: 'swish', label: 'Swish', icon: 'flash-outline', seconds: 0.35 },
  { id: 'impact', label: 'Impact', icon: 'radio-button-on-outline', seconds: 1.2 },
  { id: 'riser', label: 'Riser', icon: 'trending-up-outline', seconds: 2 },
  { id: 'bass_drop', label: 'Bass drop', icon: 'trending-down-outline', seconds: 1.5 },
  { id: 'pop', label: 'Pop', icon: 'ellipse-outline', seconds: 0.18 },
  { id: 'click', label: 'Click', icon: 'finger-print-outline', seconds: 0.06 },
  { id: 'shutter', label: 'Shutter', icon: 'camera-outline', seconds: 0.25 },
  { id: 'ding', label: 'Ding', icon: 'notifications-outline', seconds: 1.6 },
  { id: 'glitch', label: 'Glitch', icon: 'barcode-outline', seconds: 0.5 },
];

export function soundEffect(id: string) {
  return SOUND_EFFECTS.find((item) => item.id === id);
}

/** Add a sound effect starting at `start` (seconds on the timeline). */
export function addSoundEffect(doc: EditProject, id: string, start: number, reelDuration: number) {
  const effect = soundEffect(id);
  if (!effect) return { doc, id: null as string | null };
  const begin = Math.max(0, Math.min(Math.max(0, reelDuration - 0.1), start));
  const item: AudioItem = {
    id: newId('audio'), type: 'audio', role: 'sfx', src: effect.id, sourceDuration: effect.seconds, inPoint: 0,
    volume: 0.8, start: Math.round(begin * 1000) / 1000, duration: effect.seconds,
  };
  return { doc: addItem(doc, 'audio', item), id: item.id };
}

/** A whoosh just before every cut that has a transition (replaces earlier automatic ones). */
export function whooshEveryTransition(doc: EditProject, cuts: number[], reelDuration: number, sound = 'whoosh') {
  const effect = soundEffect(sound) || SOUND_EFFECTS[0];
  const audio = getTrack(doc, 'audio').items as AudioItem[];
  const kept = audio.filter((item) => !(item.role === 'sfx' && item.auto));
  let next: EditProject = { ...doc, tracks: doc.tracks.map((track) => (track.kind === 'audio' ? { ...track, items: kept } : track)) };
  for (const cut of cuts) {
    const result = addSoundEffect(next, effect.id, cut - effect.seconds * 0.45, reelDuration);
    next = result.doc;
    next = { ...next, tracks: next.tracks.map((track) => (track.kind === 'audio'
      ? { ...track, items: track.items.map((item) => (item.id === result.id ? { ...item, auto: true } as AudioItem : item)) } : track)) };
  }
  return next;
}
