// "Edit for me": six finished edits built from one AI plan of the clips.
// The AI is asked once (backend/edit_for_me.py). Every style here is a recipe that turns
// that plan into a full edit: order, trims, speed, transitions, colour, effects, text,
// music level, beat-synced cuts and sound effects. Switching style is instant and free.
// No React or React Native imports: tests run this file directly in Node.
import { getTrack, mainItems, newId, reflowMain, SPEEDS, MIN_ITEM, TEXT_SIZES } from './editDoc.ts';
import { beatAlignedOutPoints, cutTimes } from './snap.ts';
import { whooshEveryTransition } from './sfx.ts';
import type { Adjust, AudioItem, EditProject, TextAnimation, TextEffect, TextItem, TransitionType, VideoItem } from './types';

export type AutoPlanClip = {
  shot_index: number; best_start: number; best_end: number; peak: number;
  energy: 'low' | 'mid' | 'high'; caption: string;
  /** Where text will not cover the subject (from the AI). */
  text_zone?: 'top' | 'bottom';
  /** A weaker repeat of another clip, or unusable: left out of the edit. */
  drop?: boolean;
  /** Quiet moments (seconds) measured in the clip's sound: safe places to cut, not mid-word. */
  cut_points?: number[];
};
export type AutoPlan = {
  category: string; music_mood: string; ai: boolean; order: number[]; clips: AutoPlanClip[];
  titles: Record<string, string>; summary: string; premium_allowed?: boolean;
};

// Instagram and TikTok draw their buttons and caption over the bottom ~22 % and the
// right edge of a reel, and the account name at the top. Text stays between these.
export const SAFE_TOP = 18;
export const SAFE_BOTTOM = 74;

type TextStyle = { fontId: string; weight: 400 | 700 | 800 | 900; color: string; effect: TextEffect; size: number; y: number; animation: TextAnimation };

export type AutoStyle = {
  id: 'clean' | 'quick' | 'story' | 'cinematic' | 'hype' | 'luxury';
  label: string;
  blurb: string;
  icon: string;
  premium: boolean;
  /** Seconds of each clip kept (before speed): shortest and longest. */
  minClip: number; maxClip: number;
  pacing: 'relaxed' | 'balanced' | 'fast';
  intro?: TransitionType;
  /** Used in turn at the cuts. */
  transitions: TransitionType[];
  transitionSeconds: number;
  filter?: { presetId: string; intensity: number };
  adjust?: Adjust;
  /** Clip effects by role: the opening clip, then by how lively the clip is. */
  effects: Partial<Record<'hook' | 'high' | 'mid' | 'low', string>>;
  /** One standout moment in slow motion (the liveliest clip after the hook). */
  slowMo?: { speed: 0.5 | 0.75; smooth: boolean };
  /** Calm clips play faster. */
  lowSpeed?: 1.25 | 1.5;
  title: TextStyle;
  captions: TextStyle | null;
  whoosh?: string;
  beatSync: boolean;
  clipVolume: number; // clip sound when there is music
  musicVolume: number;
};

const white = '#FFFFFF';

export const AUTO_STYLES: AutoStyle[] = [
  {
    id: 'clean', label: 'Clean', blurb: 'Simple cuts, soft fades, natural colour', icon: 'leaf-outline', premium: false,
    minClip: 1.6, maxClip: 3.2, pacing: 'balanced', transitions: ['dissolve'], transitionSeconds: 0.35,
    filter: { presetId: 'subtle', intensity: 0.7 }, effects: {},
    title: { fontId: 'inter', weight: 700, color: white, effect: 'shadow', size: TEXT_SIZES.title.medium, y: 46, animation: 'fade' },
    captions: { fontId: 'inter', weight: 700, color: white, effect: 'box', size: TEXT_SIZES.caption.small, y: 74, animation: 'fade' },
    beatSync: false, clipVolume: 0.6, musicVolume: 0.5,
  },
  {
    id: 'quick', label: 'Quick', blurb: 'Fast cuts and swipes that keep people watching', icon: 'flash-outline', premium: false,
    minClip: 0.9, maxClip: 1.8, pacing: 'fast', transitions: ['push_left', 'whip_left', 'push_up'], transitionSeconds: 0.3,
    filter: { presetId: 'vivid', intensity: 0.6 }, effects: { hook: 'punch_in', high: 'punch_in' }, lowSpeed: 1.25,
    title: { fontId: 'anton', weight: 400, color: white, effect: 'outline', size: TEXT_SIZES.title.large, y: 44, animation: 'pop' },
    captions: { fontId: 'anton', weight: 400, color: white, effect: 'outline', size: TEXT_SIZES.caption.medium, y: 74, animation: 'pop' },
    whoosh: 'swish', beatSync: true, clipVolume: 0.35, musicVolume: 0.7,
  },
  {
    id: 'story', label: 'Story', blurb: 'Warm and personal, like a memory', icon: 'heart-outline', premium: false,
    minClip: 2, maxClip: 3.8, pacing: 'relaxed', intro: 'black', transitions: ['dissolve', 'black'], transitionSeconds: 0.6,
    filter: { presetId: 'warm', intensity: 0.65 }, effects: { low: 'slow_zoom', mid: 'slow_zoom' },
    title: { fontId: 'fraunces', weight: 400, color: white, effect: 'shadow', size: TEXT_SIZES.title.medium, y: 48, animation: 'fade' },
    captions: { fontId: 'fraunces', weight: 400, color: white, effect: 'shadow', size: TEXT_SIZES.caption.medium, y: 74, animation: 'fade' },
    beatSync: false, clipVolume: 0.7, musicVolume: 0.45,
  },
  {
    id: 'cinematic', label: 'Cinematic', blurb: 'Film grade, light leaks and a slow-motion moment', icon: 'film-outline', premium: true,
    minClip: 1.8, maxClip: 3.4, pacing: 'balanced', intro: 'black', transitions: ['light_leak', 'zoom_blur', 'film_burn', 'dissolve'],
    transitionSeconds: 0.6, filter: { presetId: 'cinematic_teal', intensity: 0.55 },
    adjust: { contrast: 14, fade: 6, vignette: 28, sharpen: 10, wheels: { shadows: [195, 18], highlights: [35, 14] }, curves: { rgb: [-8, 0, 6] } },
    effects: { hook: 'slow_zoom', mid: 'slow_zoom', low: 'drift_up' }, slowMo: { speed: 0.5, smooth: true },
    title: { fontId: 'cormorant', weight: 700, color: white, effect: 'shadow', size: TEXT_SIZES.title.large, y: 47, animation: 'fade' },
    captions: { fontId: 'cormorant', weight: 700, color: white, effect: 'shadow', size: TEXT_SIZES.caption.medium, y: 74, animation: 'fade' },
    whoosh: 'whoosh', beatSync: true, clipVolume: 0.35, musicVolume: 0.75,
  },
  {
    id: 'hype', label: 'Beat drop', blurb: 'Cuts on the beat, glitches, slams and flashes', icon: 'pulse-outline', premium: true,
    minClip: 0.7, maxClip: 1.5, pacing: 'fast', intro: 'flash', transitions: ['zoom_blur', 'whip_blur', 'glitch', 'rgb_split', 'spin_blur'],
    transitionSeconds: 0.3, filter: { presetId: 'boost', intensity: 0.7 }, adjust: { contrast: 18, saturation: 12, sharpen: 15 },
    effects: { hook: 'slam_in', high: 'zoom_shake', mid: 'flash_in', low: 'scale_bump_in' }, lowSpeed: 1.5,
    title: { fontId: 'bungee', weight: 400, color: white, effect: 'outline', size: TEXT_SIZES.title.large, y: 45, animation: 'pop' },
    captions: { fontId: 'anton', weight: 400, color: '#FFE14D', effect: 'outline', size: TEXT_SIZES.caption.large, y: 74, animation: 'pop' },
    whoosh: 'whoosh', beatSync: true, clipVolume: 0.2, musicVolume: 0.85,
  },
  {
    id: 'luxury', label: 'Luxury', blurb: 'Elegant pace, soft glow and premium type', icon: 'diamond-outline', premium: true,
    minClip: 2.2, maxClip: 3.6, pacing: 'relaxed', intro: 'black', transitions: ['feather', 'dissolve', 'light_leak'], transitionSeconds: 0.8,
    filter: { presetId: 'film', intensity: 0.5 }, adjust: { contrast: 8, fade: 10, warmth: 8, highlights: -10, vignette: 18 },
    effects: { hook: 'slow_zoom', mid: 'slow_zoom', high: 'slow_zoom_out', low: 'drift_down' }, slowMo: { speed: 0.75, smooth: true },
    title: { fontId: 'abril', weight: 400, color: white, effect: 'none', size: TEXT_SIZES.title.large, y: 47, animation: 'fade' },
    captions: { fontId: 'playfair', weight: 400, color: white, effect: 'shadow', size: TEXT_SIZES.caption.small, y: 74, animation: 'fade' },
    beatSync: false, clipVolume: 0.3, musicVolume: 0.6,
  },
];

export function autoStyle(id: string | undefined | null) {
  return AUTO_STYLES.find((style) => style.id === id);
}
export const isPremiumStyle = (id: string | undefined | null) => !!autoStyle(id)?.premium;

const round = (value: number) => Math.round(value * 1000) / 1000;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const SNAP_WITHIN = 0.35;
function snapTo(time: number, points: number[]) {
  const best = points.reduce((nearest, point) => (Math.abs(point - time) < Math.abs(nearest - time) ? point : nearest), points[0]);
  return Math.abs(best - time) <= SNAP_WITHIN ? best : time;
}
const nearestSpeed = (value: number) => SPEEDS.reduce((best, speed) => (Math.abs(speed - value) < Math.abs(best - value) ? speed : best), 1 as number);

/** A plan without AI: the clips in order, whole, no captions (used when the AI is unreachable). */
export function fallbackPlan(doc: EditProject, title = ''): AutoPlan {
  const items = mainItems(doc).filter((item) => item.shotIndex !== undefined);
  const seen = new Set<number>();
  const clips: AutoPlanClip[] = [];
  for (const item of items) {
    if (seen.has(item.shotIndex!)) continue;
    seen.add(item.shotIndex!);
    clips.push({ shot_index: item.shotIndex!, best_start: 0, best_end: item.sourceDuration, peak: item.sourceDuration / 2, energy: 'mid', caption: '' });
  }
  const hook = title.split(/\s+/).slice(0, 5).join(' ');
  return {
    category: 'other', music_mood: 'Upbeat', ai: false, order: clips.map((clip) => clip.shot_index), clips,
    titles: Object.fromEntries(AUTO_STYLES.map((style) => [style.id, hook])), summary: 'Six edits made from your clips.',
  };
}

function setTrackItems(doc: EditProject, kind: 'main' | 'text' | 'audio', items: any[]): EditProject {
  const has = doc.tracks.some((track) => track.kind === kind);
  const tracks = has
    ? doc.tracks.map((track) => (track.kind === kind ? { ...track, items } : track))
    : [...doc.tracks, { id: kind, kind, items }];
  return { ...doc, tracks };
}

/**
 * Build one finished edit. `base` is the editor's document before "Edit for me" (its
 * clips, music, voiceover and overlays are kept; its text is replaced). `beats` are
 * beat times in the music file, if they have been measured.
 */
export function buildAutoEdit(base: EditProject, plan: AutoPlan, style: AutoStyle, beats: number[] = []): EditProject {
  const byShot = new Map<number, VideoItem>();
  for (const item of mainItems(base)) if (item.shotIndex !== undefined && !byShot.has(item.shotIndex)) byShot.set(item.shotIndex, item);
  const planByShot = new Map(plan.clips.map((clip) => [clip.shot_index, clip]));
  const all = [...plan.order, ...[...byShot.keys()].filter((shot) => !plan.order.includes(shot))].filter((shot) => byShot.has(shot));
  // Repeats and unusable takes the AI marked are left out (never all of them).
  const kept = all.filter((shot) => !planByShot.get(shot)?.drop);
  const order = kept.length ? kept : all;
  if (!order.length) return base;

  // The standout moment for slow motion: the liveliest clip after the opening one.
  const energyRank = { high: 2, mid: 1, low: 0 } as const;
  let slowShot: number | null = null;
  if (style.slowMo && order.length > 2) {
    const candidates = order.slice(1).map((shot) => ({ shot, rank: energyRank[planByShot.get(shot)?.energy ?? 'mid'] }));
    candidates.sort((a, b) => b.rank - a.rank);
    slowShot = candidates[0]?.shot ?? null;
  }

  const items: VideoItem[] = order.map((shot, index) => {
    const source = byShot.get(shot)!;
    const part = planByShot.get(shot);
    const limit = source.sourceDuration || source.outPoint;
    const bestStart = clamp(part?.best_start ?? 0, 0, limit);
    const bestEnd = clamp(part?.best_end ?? limit, bestStart, limit);
    const energy = part?.energy ?? 'mid';
    let speed = 1;
    let smooth = false;
    if (shot === slowShot && style.slowMo) { speed = style.slowMo.speed; smooth = style.slowMo.smooth; }
    else if (index > 0 && energy === 'low' && style.lowSpeed) speed = style.lowSpeed;
    speed = nearestSpeed(speed);
    // How much source to keep: the style's range on screen, converted to source seconds.
    const wanted = clamp(bestEnd - bestStart, style.minClip, style.maxClip) * speed;
    const length = Math.max(Math.min(MIN_ITEM * 2, limit), Math.min(wanted, limit));
    const peak = clamp(part?.peak ?? (bestStart + bestEnd) / 2, 0, limit);
    // The peak sits a little before the middle, so the clip builds up to it.
    let inPoint = clamp(peak - length * 0.4, bestStart, Math.max(bestStart, bestEnd - length));
    if (inPoint + length > limit) inPoint = Math.max(0, limit - length);
    let outPoint = Math.min(limit, inPoint + length);
    // Cut in a quiet moment when one is close, so a cut does not land mid-word or mid-cheer.
    const quiet = (part?.cut_points || []).filter((point) => Number.isFinite(point) && point >= 0 && point <= limit);
    if (quiet.length) {
      const snapIn = snapTo(inPoint, quiet);
      const snapOut = snapTo(outPoint, quiet);
      if (snapOut - snapIn >= Math.min(length, Math.max(0.8, length * 0.75))) { inPoint = snapIn; outPoint = snapOut; }
    }
    const role = index === 0 ? 'hook' : energy;
    const effectId = style.effects[role as keyof AutoStyle['effects']];
    const transitionType = index === 0 ? style.intro : style.transitions[(index - 1) % style.transitions.length];
    const next: VideoItem = {
      ...source, id: newId('video'), inPoint: round(inPoint), outPoint: round(outPoint), speed,
      filter: style.filter ? { ...style.filter } : undefined,
      adjust: style.adjust ? JSON.parse(JSON.stringify(style.adjust)) : undefined,
      effect: effectId ? { id: effectId } : undefined,
      transitionIn: transitionType ? { type: transitionType, duration: index === 0 ? Math.max(0.4, style.transitionSeconds) : style.transitionSeconds } : undefined,
      smoothSlowMo: smooth || undefined,
    };
    // Things the style does not set are cleared, so styles do not mix when you switch.
    for (const key of ['filter', 'adjust', 'effect', 'transitionIn', 'smoothSlowMo', 'motion', 'crop', 'reverse', 'freeze'] as const) {
      if ((next as any)[key] === undefined) delete (next as any)[key];
    }
    return next;
  });
  let main = reflowMain(items);

  // Music: the style's level, fading out at the end.
  const audio = (getTrack(base, 'audio').items as AudioItem[]).filter((item) => !(item.role === 'sfx' && item.auto));
  const music = audio.find((item) => item.role === 'music');

  // Cuts on the beat (each cut's middle lands on a beat), when the music's beats are known.
  if (style.beatSync && music && beats.length) {
    const timeline = beats.map((beat) => beat - music.inPoint + music.start).filter((beat) => beat >= 0);
    const ends = beatAlignedOutPoints(main, timeline);
    if (ends.size) main = reflowMain(main.map((item) => (ends.has(item.id) ? { ...item, outPoint: ends.get(item.id)! } : item)));
  }
  const reel = main.length ? round(main[main.length - 1].start + main[main.length - 1].duration) : 0;

  let doc = setTrackItems(base, 'main', main);
  doc = setTrackItems(doc, 'audio', audio.map((item) => (item.role === 'music'
    ? { ...item, volume: style.musicVolume, fadeIn: item.fadeIn ?? 0, fadeOut: Math.max(item.fadeOut ?? 0, 1.2) } : item)));

  // Text: an opening title and the AI's captions. Earlier text is replaced.
  const texts: TextItem[] = [];
  const title = (plan.titles?.[style.id] || '').trim();
  const titleLength = main[0] ? round(Math.max(MIN_ITEM, Math.min(2.6, main[0].duration - 0.1))) : 0;
  if (title && main[0]) {
    const t = style.title;
    texts.push({
      id: newId('text'), type: 'text', role: 'title', text: style.id === 'hype' ? title.toUpperCase() : title,
      start: 0, duration: titleLength, fontId: t.fontId, weight: t.weight, size: t.size, color: t.color, effect: t.effect,
      align: 'center', x: 50, maxWidth: 86,
      // Over the middle, moved off the subject when the AI says where it is.
      y: planByShot.get(main[0].shotIndex!)?.text_zone === 'top' ? 30 : planByShot.get(main[0].shotIndex!)?.text_zone === 'bottom' ? 62 : t.y, animationIn: t.animation, animationOut: 'fade',
    });
  }
  if (style.captions) {
    const c = style.captions;
    main.forEach((item, index) => {
      const caption = (planByShot.get(item.shotIndex!)?.caption || '').trim();
      if (!caption || (index === 0 && title)) return;
      const start = round(item.start + (index ? Math.min(0.2, item.duration / 4) : 0));
      const end = index < main.length - 1 ? Math.min(item.start + item.duration, main[index + 1].start + 0.05) : item.start + item.duration;
      const duration = round(Math.max(MIN_ITEM, end - start - 0.05));
      texts.push({
        id: newId('caption'), type: 'text', role: 'caption', shotIndex: item.shotIndex, text: caption, start, duration,
        fontId: c.fontId, weight: c.weight, size: c.size, color: c.color, effect: c.effect,
        align: 'center', x: 50, y: planByShot.get(item.shotIndex!)?.text_zone === 'top' ? SAFE_TOP + 4 : Math.min(c.y, SAFE_BOTTOM),
        maxWidth: 84, animationIn: c.animation,
      });
    });
  }
  doc = setTrackItems(doc, 'text', texts);

  if (style.whoosh) {
    const cuts = main.flatMap((item, index) => (index > 0 && item.transitionIn ? [cutTimes(main)[index - 1]] : []));
    if (cuts.length) doc = whooshEveryTransition(doc, cuts, reel, style.whoosh);
  }

  const hasMusic = !!music;
  return {
    ...doc,
    meta: {
      ...(base.meta as any), look: 'original', lookIntensity: 1, pacing: style.pacing, autoStyle: style.id,
      clipVolume: hasMusic ? style.clipVolume : Math.max(0.8, base.meta?.clipVolume ?? 0.8),
    },
  };
}
