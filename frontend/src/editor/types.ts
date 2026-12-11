// Versioned, portable edit description persisted alongside the editor settings.
// All times are in seconds. All positions/sizes are percentages (0–100) of the video frame.

export type TrackKind = 'main' | 'overlay' | 'text' | 'audio';
export type Aspect = '9:16' | '1:1' | '4:5' | '16:9';
export type Resolution = '720p' | '1080p';

// version 1: derived from edit_settings on every save (the old editor).
// version 2: written by the timeline editor and authoritative; edit_settings is
// then derived from it for older app builds. Same shape, a few optional fields more.
export interface EditProject {
  version: 1 | 2;
  id: string;
  aspect: Aspect;
  fps: 24 | 30 | 60;
  resolution: Resolution;
  tracks: Track[]; // array order = z-order, first is bottom
  meta?: EditMeta;
}

export interface EditMeta {
  look: string; // whole-reel look, e.g. 'cinematic'
  cleanVoice?: boolean; // noise reduction and levelling on clip audio and voiceover (export)
  pacing: 'relaxed' | 'balanced' | 'fast';
  fitMode: 'fill' | 'fit';
  renderProvider: 'ffmpeg' | 'creatomate';
  clipVolume: number; // master level for all clip sound, 0 – 1
  knownShots: number[]; // shots already placed once, so a deleted clip is not re-added on load
  knownAudio?: string[]; // music/voiceover files already placed once, likewise
  lookIntensity?: number; // strength of the whole-reel look, 0 – 1 (default 1)
  autoStyle?: string; // the 'Edit for me' style this edit started from (editor/autoStyles.ts)
}

export interface Track {
  id: string;
  kind: TrackKind;
  muted?: boolean; // main / audio: silent in the preview and the export (speaker icon)
  hidden?: boolean; // overlay / text: not shown in the preview or the export (eye icon)
  items: TrackItem[];
}

export type TrackItem = VideoItem | ImageItem | TextItem | AudioItem;
export type ItemType = TrackItem['type'];

interface BaseItem {
  id: string;
  start: number; // position on the timeline
  duration: number; // length on the timeline (already accounts for speed)
  signed_url?: string; // temporary preview URL; stripped before persistence
}

/** Adjust sliders, -100 – 100 (fade 0 – 100). Missing = 0. */
export type Adjust = {
  contrast?: number; saturation?: number; warmth?: number; fade?: number;
  // Drawn on the GPU in the preview (glTransitions.ts grade), FFmpeg twins in render_filters.grade_filter.
  tint?: number; highlights?: number; shadows?: number; vignette?: number; sharpen?: number;
  /** Per colour (red … magenta): [hue, saturation, lightness], -100 – 100. */
  hsl?: Partial<Record<'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'magenta', [number, number, number]>>;
  /** Colour wheels: [hue 0 – 360, amount 0 – 100] for shadows, midtones, highlights. */
  wheels?: Partial<Record<'shadows' | 'midtones' | 'highlights', [number, number]>>;
  /** Curves: per channel, the points at 25 / 50 / 75 % moved by -100 – 100. */
  curves?: Partial<Record<'rgb' | 'red' | 'green' | 'blue', [number, number, number]>>;
};

export interface VideoItem extends BaseItem {
  type: 'video';
  src: string; // Supabase storage path
  shotIndex?: number; // the recorded shot this came from; lets a retake update the item
  brightness?: number; // -0.5 – 0.5
  sourceDuration: number; // full length of the source file
  inPoint: number; // trim start inside the source
  outPoint: number; // trim end inside the source
  speed: number; // 0.25 – 4
  volume: number; // 0 – 1
  filter?: FilterRef;
  transitionIn?: Transition; // the joint between the previous clip and this one
  motion?: import('./motion').MotionKey[]; // keyframed zoom and position
  smoothSlowMo?: boolean; // export slowed clips with generated in-between frames
  opacity?: number; // 0 – 1, missing = 1; a see-through clip shows the black background
  adjust?: Adjust; // Adjust sliders (Filters → Adjust)
  effect?: { id: string; duration?: number }; // clip effect (editor/effects.ts)
  crop?: { scale: number; x: number; y: number }; // fixed zoom + position (editor/motion.ts withCrop)
  reverse?: boolean; // plays backwards (picture and sound); in/out points stay in the forward clip
  freeze?: number; // freeze frame: the frame at inPoint, held for this many seconds (silent)
  frame?: Frame; // only for B-roll / picture-in-picture
}

export interface ImageItem extends BaseItem {
  type: 'image';
  src: string;
  filter?: FilterRef;
  transitionIn?: Transition;
  frame?: Frame;
  kenBurns?: boolean;
  opacity?: number; // 0 – 1, missing = 1
}

export type FontWeight = 400 | 500 | 600 | 700 | 800 | 900;

export interface TextItem extends BaseItem {
  type: 'text';
  role?: 'title' | 'caption'; // drawn with the title look or the caption box
  shotIndex?: number; // captions: the shot whose plan text this came from
  text: string;
  fontId: string; // id from fonts.ts
  weight: FontWeight;
  italic?: boolean;
  size: number; // % of the video's shorter edge, e.g. 6
  color: string; // hex
  // none | outline | shadow | box (dark box) | soft (light box). Missing: a caption
  // draws as 'box' and a title as 'soft', which is how text looked before styles existed.
  effect?: TextEffect;
  align: 'left' | 'center' | 'right';
  x: number; // centre, %
  y: number; // centre, %
  maxWidth: number; // %
  animationIn?: TextAnimation;
  animationOut?: TextAnimation;
  opacity?: number; // 0 – 1, missing = 1
}

export interface AudioItem extends BaseItem {
  type: 'audio';
  src: string;
  sourceDuration: number;
  inPoint: number;
  volume: number; // 0 – 1
  fadeIn?: number;
  fadeOut?: number;
  // clip: a clip's own sound, extracted onto the audio track (src = the clip's storage path)
  role: 'music' | 'voiceover' | 'sfx' | 'clip';
  shotIndex?: number; // role clip: the recorded shot
  beats?: number[]; // beat times in the source file, from the beat analysis
  beatsSrc?: string; // the file `beats` were measured on
  auto?: boolean; // a sound effect added by "whoosh on every transition"
}

export interface Frame {
  x: number; // centre, %
  y: number; // centre, %
  width: number; // %
  height: number; // %
  radius?: number; // px at 1080 wide
}

export interface FilterRef {
  presetId: string;
  intensity: number; // 0 – 1
}

// A transition plays the last half of the outgoing clip and the first half of the
// incoming one; clips do not overlap, so the reel's length and timing never change.
export type TransitionType =
  | 'dissolve' | 'black' | 'white' | 'flash' | 'blur'
  | 'pull_in' | 'pull_out' | 'spin' | 'whip_left' | 'whip_right' | 'shake'
  | 'push_left' | 'push_right' | 'push_up' | 'push_down' | 'wipe_left' | 'wipe_right'
  | 'circle' | 'stretch_v' | 'stretch_h'
  | 'wipe_up' | 'oval' | 'blink' | 'flicker' | 'zoom_bounce' | 'slide_bounce' | 'oval_out' | 'reveal' | 'quick_pan' | 'pan_around' | 'scanner'
  | import('./glTransitions').GlTransitionType;
/** Names used by older projects; read as the closest current transition. */
export type LegacyTransitionType = 'fade' | 'slide' | 'zoom' | 'whip';
export type Transition = { type: 'none' } | { type: TransitionType | LegacyTransitionType; duration: number };

export type TextAnimation = 'none' | 'fade' | 'pop' | 'slide-up' | 'slide-down' | 'typewriter' | 'word-by-word';
export type TextEffect = 'none' | 'outline' | 'shadow' | 'box' | 'soft';

