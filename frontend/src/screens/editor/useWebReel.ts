// The editor preview on the web: plays the main track as one continuous reel.
//
// Why a separate engine: expo-video's web player draws every clip into ONE <video>
// element and swaps its file at each cut, so the browser has to load and decode the
// next clip exactly when it is needed. That was the pause at every cut.
//
// Here a small pool of <video> elements is kept in the preview:
//   • the clip on screen (two of them while a transition plays, layered and animated),
//   • the next clip, already loaded, paused on its first frame and ready to go.
// A single clock (wall time) drives the timeline; every element follows it. If a clip
// is not ready yet, the clock waits instead of skipping, so nothing jumps or desyncs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated } from 'react-native';

import { GlCompositor } from '@/src/editor/glRenderer';
import { motionAt, motionCss, type MotionKey } from '@/src/editor/motion';
import { effectInfo, fadeGain, fxAt, fxCss } from '@/src/editor/effects';
import { layerCss, maskCss, NONE, transitionFrame, transitionInfo } from '@/src/editor/transitions';
import type { TransitionType } from '@/src/editor/types';
import type { PlayItem } from './useReelPlayback';

export type WebPlayItem = PlayItem & {
  /** Seconds this clip overlaps the clip before it (its incoming transition). */
  overlap: number;
  transition: TransitionType | null;
  /** First clip only: comes in from black with this transition over `seconds`. */
  intro?: { type: TransitionType; seconds: number } | null;
  /** CSS filter for the clip's look (colour), applied under the transition. */
  look: string;
  /** Measured shake to remove (stabilized clips): per-frame offsets, fractions of the frame. */
  stab: { fps: number; zoom: number; path: [number, number][] } | null;
  /** Keyframed zoom and position. */
  motion?: MotionKey[];
  /** 0 – 1; the stage behind is black, like the export. */
  opacity?: number;
  /** Effect fades to black at the clip's start/end, in seconds (editor/effects.ts). */
  fades?: { fadeIn: number; fadeOut: number };
  /** The clip effect, for its per-frame blur / flash / black & white / spin. */
  effect?: { id: string; duration?: number };
  /** Adjust drawn on the GPU: [tint, highlights, shadows, vignette, sharpen]. */
  grade?: number[];
  /** Adjust → HSL: 24 values, or null when unchanged. */
  hsl?: number[] | null;
  /** Adjust → colour wheels: 6 values, or null when unchanged. */
  wheels?: number[] | null;
  /** Adjust → curves: 12 values, or null when unchanged. */
  curves?: number[] | null;
};

type Slot = {
  el: HTMLVideoElement;
  index: number;        // the clip it holds, -1 when free
  uri: string | null;
  unlocked: boolean;    // played inside a tap, so it may play with sound
  kicked: boolean;      // muted play() issued to make iPhone Safari load it
  shownAt: number;      // media time of the frame on screen (from requestVideoFrameCallback), -1 if unknown
};

const POOL = 3;
const PRELOAD_AHEAD = 2.5; // seconds before a clip is needed
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** iPhone Safari ignores element.volume, so overlaps there switch sound at the midpoint. */
let volumeWorks: boolean | null = null;
function canSetVolume(el: HTMLVideoElement) {
  if (volumeWorks === null) {
    try { const before = el.volume; el.volume = 0.5; volumeWorks = Math.abs(el.volume - 0.5) < 0.01; el.volume = before; } catch { volumeWorks = false; }
  }
  return volumeWorks;
}

/** Extra CSS transform that removes the clip's measured shake (same maths as the export's crop). */
function stabilizeCss(item: WebPlayItem, slot: Slot, width: number, height: number, fit: 'cover' | 'contain') {
  const stab = item.stab;
  const el = slot.el;
  if (!stab?.path.length || !el.videoWidth) return '';
  const at = slot.shownAt >= 0 && Math.abs(slot.shownAt - el.currentTime) < 0.25 ? slot.shownAt : el.currentTime;
  const index = Math.max(0, Math.min(stab.path.length - 1, Math.round(at * stab.fps)));
  const [dx, dy] = stab.path[index];
  // Size of the picture inside the element (object-fit), so offsets match the video's own pixels.
  const fitScale = (fit === 'cover' ? Math.max : Math.min)(width / el.videoWidth, height / el.videoHeight);
  return ` scale(${stab.zoom.toFixed(4)}) translate(${(dx * el.videoWidth * fitScale).toFixed(2)}px, ${(dy * el.videoHeight * fitScale).toFixed(2)}px)`;
}

function quietPlay(el: HTMLVideoElement) {
  try {
    const attempt = el.play();
    if (attempt && typeof attempt.catch === 'function') attempt.catch(() => { /* interrupted or blocked; retried next frame */ });
  } catch { /* detached */ }
}

export function useWebReel(items: WebPlayItem[], masterVolume: number, onLoadError: () => void, fit: 'cover' | 'contain') {
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const volumeRef = useRef(masterVolume);
  volumeRef.current = masterVolume;
  const errorRef = useRef(onLoadError);
  errorRef.current = onLoadError;
  const fitRef = useRef(fit);
  fitRef.current = fit;

  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [jumps, setJumps] = useState(0);
  const [time, setTime] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const position = useRef(new Animated.Value(0)).current;

  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const anchor = useRef({ wall: 0, t: 0 });
  const stopAt = useRef<number | null>(null);
  const waitingSince = useRef<number | null>(null);
  const lastPublish = useRef(0);
  const activeRef = useRef(0);
  const slots = useRef<Slot[]>([]);
  const stage = useRef<HTMLElement | null>(null);
  const wash = useRef<HTMLDivElement | null>(null);
  const gpu = useRef<GlCompositor | null>(null);
  const blackFrame = useRef<HTMLCanvasElement | null>(null); // the intro's "clip before"
  const size = useRef({ width: 1, height: 1 });

  const total = () => {
    const list = itemsRef.current;
    const last = list[list.length - 1];
    return last ? last.start + last.duration : 0;
  };

  const lastPosition = useRef(-1);
  const publish = useCallback((value: number, force = false) => {
    timeRef.current = value;
    // Only when it changes: while the playhead is dragged the timeline sets the position itself.
    if (value !== lastPosition.current) { lastPosition.current = value; position.setValue(value); }
    const now = performance.now();
    if (force || now - lastPublish.current > 90) { lastPublish.current = now; setTime(value); }
  }, [position]);

  // ------------------------------------------------------------ the stage

  /** The preview passes its container here; the engine places its <video> elements inside. */
  const attachStage = useCallback((node: any) => {
    const element: HTMLElement | null = node && typeof node === 'object' && 'appendChild' in node ? node : null;
    if (stage.current === element) return;
    slots.current.forEach((slot) => slot.el.remove());
    wash.current?.remove();
    stage.current = element;
    if (!element || typeof document === 'undefined') return;
    if (!slots.current.length) {
      slots.current = Array.from({ length: POOL }, () => {
        const el = document.createElement('video');
        el.playsInline = true;
        el.setAttribute('playsinline', '');
        el.setAttribute('webkit-playsinline', '');
        el.preload = 'auto';
        el.muted = true;
        el.crossOrigin = 'anonymous';
        Object.assign(el.style, {
          position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
          transformOrigin: '50% 50%', visibility: 'hidden', pointerEvents: 'none', willChange: 'transform, opacity, filter',
        });
        const slot: Slot = { el, index: -1, uri: null, unlocked: false, kicked: false, shownAt: -1 };
        // Stabilization must move the exact frame on screen; currentTime can be a frame ahead.
        const watch = (el as any).requestVideoFrameCallback?.bind(el);
        if (watch) {
          const onFrame = (_now: number, meta: { mediaTime: number }) => { slot.shownAt = meta.mediaTime; watch(onFrame); };
          watch(onFrame);
        }
        el.addEventListener('error', () => {
          if (slot.index >= 0 && slot.uri) errorRef.current();
        });
        return slot;
      });
    }
    slots.current.forEach((slot) => element.appendChild(slot.el));
    // Pro transitions are drawn here (WebGL), over the two playing clips.
    if (!gpu.current) {
      const canvas = document.createElement('canvas');
      Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', display: 'none', zIndex: '4', pointerEvents: 'none' });
      gpu.current = new GlCompositor(canvas);
    }
    element.appendChild(gpu.current.canvas);
    const overlay = document.createElement('div');
    Object.assign(overlay.style, { position: 'absolute', inset: '0', opacity: '0', pointerEvents: 'none', zIndex: '5' });
    element.appendChild(overlay);
    wash.current = overlay;
    const rect = element.getBoundingClientRect();
    size.current = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
  }, []);

  // ------------------------------------------------------------ clip ↔ element

  const sourceTimeAt = (item: WebPlayItem, t: number) =>
    item.freeze ? item.inPoint : Math.max(0, item.inPoint + clamp(t - item.start, 0, item.duration) * (item.speed || 1));

  const slotFor = (index: number, keep: Set<number>): Slot | null => {
    const list = itemsRef.current;
    const item = list[index];
    if (!item?.uri) return null;
    const existing = slots.current.find((slot) => slot.index === index);
    if (existing) {
      if (existing.uri !== item.uri) load(existing, item.uri, sourceTimeAt(item, item.start));
      return existing;
    }
    const free = slots.current.filter((slot) => slot.index < 0 || !keep.has(slot.index));
    if (!free.length) return null;
    const pick = free.find((slot) => slot.uri === item.uri) || free.find((slot) => slot.index < 0) || free[0];
    pick.index = index;
    if (pick.uri !== item.uri) load(pick, item.uri, sourceTimeAt(item, item.start));
    return pick;
  };

  const load = (slot: Slot, uri: string, at: number) => {
    slot.uri = uri;
    slot.kicked = false;
    slot.shownAt = -1;
    slot.el.src = uri;
    slot.el.addEventListener('loadedmetadata', () => {
      try { if (Math.abs(slot.el.currentTime - at) > 0.04) slot.el.currentTime = at; } catch { /* not seekable yet */ }
    }, { once: true });
    try { slot.el.load(); } catch { /* detached */ }
  };

  // ------------------------------------------------------------ every frame

  const render = useCallback((now: number) => {
    const list = itemsRef.current;
    if (!list.length || !slots.current.length) return;
    const end = total();

    let t = timeRef.current;
    if (playingRef.current) {
      t = anchor.current.t + (now - anchor.current.wall) / 1000;
      if (stopAt.current !== null && t >= stopAt.current) {
        t = stopAt.current;
        stopAt.current = null;
        playingRef.current = false;
        setPlaying(false);
      }
      if (t >= end) {
        t = end;
        playingRef.current = false;
        setPlaying(false);
      }
    }
    t = clamp(t, 0, end);

    // Clips on screen now (two while a transition plays), then the ones to preload.
    const visible: number[] = [];
    list.forEach((item, index) => {
      const inside = t >= item.start - 1e-4 && (t < item.start + item.duration - 1e-4 || (index === list.length - 1 && t <= end));
      if (inside) visible.push(index);
    });
    if (!visible.length) visible.push(list.length - 1);
    const lastVisible = visible[visible.length - 1];
    const upcoming: number[] = [];
    for (let index = lastVisible + 1; index < list.length && upcoming.length < POOL - visible.length; index += 1) {
      if (list[index].start - t <= PRELOAD_AHEAD || upcoming.length === 0) upcoming.push(index);
    }
    const keep = new Set([...visible, ...upcoming]);
    const visibleSlots = visible.map((index) => ({ index, slot: slotFor(index, keep) }));
    upcoming.forEach((index) => slotFor(index, keep));

    // While playing, every visible clip must be able to play; otherwise hold the clock.
    const ready = (slot: Slot | null) => !!slot && slot.el.readyState >= 3 && !slot.el.seeking;
    const allReady = visibleSlots.every(({ index, slot }) => !list[index].uri || ready(slot));
    if (playingRef.current) {
      if (!allReady) {
        if (waitingSince.current === null) waitingSince.current = now;
        anchor.current = { wall: now, t }; // the clock waits for the clip
        if (now - waitingSince.current > 250) setWaiting(true);
      } else {
        if (waitingSince.current !== null) { waitingSince.current = null; anchor.current = { wall: now, t }; setWaiting(false); }
      }
    } else if (waitingSince.current !== null) {
      waitingSince.current = null;
      setWaiting(false);
    }

    // Transition between the two visible clips, if any.
    const [aIndex, bIndex] = visible.length > 1 ? [visible[0], visible[visible.length - 1]] : [visible[0], -1];
    // The first clip's intro: a transition from black (the clip plays the "B" part).
    const intro = bIndex < 0 && aIndex === 0 && list[0]?.intro && t < list[0].start + list[0].intro.seconds ? list[0].intro : null;
    const bItem = bIndex >= 0 ? list[bIndex] : null;
    const progress = intro ? clamp((t - list[0].start) / intro.seconds, 0, 1)
      : bItem && bItem.overlap > 0 ? clamp((t - bItem.start) / bItem.overlap, 0, 1) : 1;
    const effect = intro ? transitionFrame(intro.type, progress) : bItem && bItem.transition ? transitionFrame(bItem.transition, progress) : null;
    // Pro (per-pixel) transitions: draw both clips through the shader; fall back to a cross-fade.
    let drewGpu = false;
    if (bItem?.transition && transitionInfo(bItem.transition)?.engine === 'gl' && gpu.current?.ready) {
      const aSlot = slots.current.find((slot) => slot.index === aIndex);
      const bSlot = slots.current.find((slot) => slot.index === bIndex);
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const { width: stageWidth, height: stageHeight } = size.current;
      if (aSlot && bSlot && aSlot.el.readyState >= 2 && bSlot.el.readyState >= 2) {
        const moves = [list[aIndex], bItem].map((item) => motionAt(item.motion, (t - item.start) / Math.max(0.01, item.duration))) as [ReturnType<typeof motionAt>, ReturnType<typeof motionAt>];
        drewGpu = gpu.current.draw(bItem.transition, progress, aSlot.el, bSlot.el, stageWidth * scale, stageHeight * scale, fitRef.current, moves);
      }
      if (drewGpu) gpu.current.canvas.style.filter = (progress < 0.5 ? list[aIndex].look : bItem.look) || 'none';
    } else if (intro && transitionInfo(intro.type)?.engine === 'gl' && gpu.current?.ready) {
      const slot = slots.current.find((entry) => entry.index === 0);
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const { width: stageWidth, height: stageHeight } = size.current;
      if (slot && slot.el.readyState >= 2) {
        if (!blackFrame.current) { blackFrame.current = document.createElement('canvas'); blackFrame.current.width = 2; blackFrame.current.height = 2; }
        const move = motionAt(list[0].motion, (t - list[0].start) / Math.max(0.01, list[0].duration));
        drewGpu = gpu.current.draw(intro.type, progress, blackFrame.current, slot.el, stageWidth * scale, stageHeight * scale, fitRef.current, [move, move]);
        if (drewGpu) gpu.current.canvas.style.filter = list[0].look || 'none';
      }
    }
    // A clip style (Effects → Styles): draw the clip on screen through its shader.
    const styleItem = !drewGpu ? list[aIndex] : null;
    const style = styleItem ? effectInfo(styleItem.effect?.id)?.style : undefined;
    const graded = !!styleItem?.grade?.some((value) => value !== 0) || !!styleItem?.hsl || !!styleItem?.wheels || !!styleItem?.curves;
    if (styleItem && (style || graded) && gpu.current?.ready && bIndex < 0 && !intro) {
      const slot = slots.current.find((entry) => entry.index === aIndex);
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const { width: stageWidth, height: stageHeight } = size.current;
      if (slot && slot.el.readyState >= 2) {
        const local = t - styleItem.start;
        const move = motionAt(styleItem.motion, local / Math.max(0.01, styleItem.duration));
        try {
          drewGpu = gpu.current.draw(`style_${style || 'none'}`, local, slot.el, slot.el, stageWidth * scale, stageHeight * scale, fitRef.current,
            [move, move], styleItem.grade, styleItem.hsl || undefined, styleItem.wheels || undefined, styleItem.curves || undefined);
        } catch {
          drewGpu = false; // a shader that does not compile on this device: show the plain clip
        }
        if (drewGpu) {
          gpu.current.canvas.style.filter = styleItem.look || 'none';
          gpu.current.canvas.style.opacity = String(clamp(styleItem.opacity ?? 1, 0, 1) * fadeGain(styleItem.fades, local, styleItem.duration));
        }
      }
    } else if (gpu.current) {
      gpu.current.canvas.style.opacity = '1';
    }
    if (gpu.current) gpu.current.canvas.style.display = drewGpu ? 'block' : 'none';
    const nowActive = bIndex >= 0 && progress >= 0.5 ? bIndex : aIndex;
    if (activeRef.current !== nowActive) { activeRef.current = nowActive; setActiveIndex(nowActive); }

    const { width, height } = size.current;
    const fitMode = fitRef.current;
    const settable = slots.current[0] ? canSetVolume(slots.current[0].el) : false;

    slots.current.forEach((slot) => {
      const el = slot.el;
      const role = intro && slot.index === 0 ? 'b' : slot.index === aIndex ? 'a' : slot.index === bIndex ? 'b' : null;
      const item = slot.index >= 0 ? list[slot.index] : null;
      if (!role || !item) {
        // Hidden: either preloading (paused on its first frame) or spare.
        el.style.visibility = 'hidden';
        if (!el.paused && !(slot.kicked && el.readyState < 2)) el.pause();
        if (item && slot.uri === item.uri) {
          const want = sourceTimeAt(item, item.start);
          if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - want) > 0.05) { try { el.currentTime = want; } catch { /* later */ } }
          if (el.readyState < 2 && !slot.kicked) { slot.kicked = true; el.muted = true; quietPlay(el); } // iPhone: load now
        }
        return;
      }

      // Visible: position it, then keep it in time with the clock.
      el.style.visibility = 'visible';
      el.style.objectFit = fitMode;
      el.style.zIndex = role === 'b' ? '2' : '1';
      const layer = effect ? (role === 'a' ? effect.a : effect.b) : NONE;
      const css = layerCss(layer, width, height, item.look);
      const move = motionAt(item.motion, (t - item.start) / Math.max(0.01, item.duration));
      const fx = fxCss(fxAt(item.effect, t - item.start, item.duration), width);
      el.style.transform = css.transform + fx.transform + motionCss(move, width, height) + stabilizeCss(item, slot, width, height, fitMode);
      el.style.filter = [css.filter, fx.filter].filter((part) => part && part !== 'none').join(' ') || 'none';
      el.style.opacity = String(Number(css.opacity) * clamp(item.opacity ?? 1, 0, 1) * fadeGain(item.fades, t - item.start, item.duration));
      el.style.clipPath = role === 'b' && effect ? maskCss(effect.mask, width, height) : 'none';

      // Sound: the clip's level, crossfading through a transition.
      const base = clamp((item.volume ?? 1) * volumeRef.current, 0, 1);
      const share = bIndex >= 0 || intro ? (role === 'a' ? 1 - progress : progress) : 1; // the intro fades the sound in
      if (settable) {
        el.volume = clamp(base * share, 0, 1);
        el.muted = !slot.unlocked || base <= 0;
      } else {
        const loud = bIndex >= 0 || intro ? (role === 'a' ? progress < 0.5 : progress >= 0.5) : true;
        el.muted = !slot.unlocked || base <= 0 || !loud;
      }

      const want = sourceTimeAt(item, t);
      const speed = item.speed || 1;
      if (playingRef.current && allReady && !item.freeze) {
        const drift = el.currentTime - want;
        if (Math.abs(drift) > 0.3) { try { el.currentTime = want; } catch { /* later */ } }
        el.playbackRate = Math.abs(drift) > 0.04 ? speed * (drift > 0 ? 0.94 : 1.06) : speed;
        if (el.paused) quietPlay(el);
      } else {
        if (!el.paused && !(slot.kicked && el.readyState < 2)) el.pause();
        if (el.readyState < 2 && !slot.kicked) { slot.kicked = true; el.muted = true; quietPlay(el); }
        if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - want) > 0.03) { try { el.currentTime = want; } catch { /* later */ } }
      }
    });

    // Colour wash (black / white fades, flash).
    if (wash.current) {
      wash.current.style.background = effect?.wash?.color === 'white' ? '#FFFFFF' : '#000000';
      wash.current.style.opacity = String(effect?.wash ? clamp(effect.wash.alpha, 0, 1) : 0);
    }
    publish(t, !playingRef.current);
  // slotFor and load only touch refs, so they never go stale.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publish]);

  // One loop for the lifetime of the editor; it is cheap when nothing changes.
  useEffect(() => {
    let frame = 0;
    const loop = (now: number) => { frame = requestAnimationFrame(loop); render(now); };
    frame = requestAnimationFrame(loop);
    const resize = () => {
      const rect = stage.current?.getBoundingClientRect();
      if (rect) size.current = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
    };
    window.addEventListener('resize', resize);
    const sizer = setInterval(resize, 1000);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', resize); clearInterval(sizer); };
  }, [render]);

  // Release the files when the editor closes.
  useEffect(() => () => {
    slots.current.forEach((slot) => {
      slot.el.pause();
      slot.el.removeAttribute('src');
      try { slot.el.load(); } catch { /* detached */ }
      slot.el.remove();
    });
    slots.current = [];
  }, []);

  // ------------------------------------------------------------ controls

  const pause = useCallback(() => {
    playingRef.current = false;
    stopAt.current = null;
    setPlaying(false);
    slots.current.forEach((slot) => { if (!slot.el.paused) slot.el.pause(); });
    publish(timeRef.current, true);
  }, [publish]);

  const play = useCallback(() => {
    const end = total();
    if (!itemsRef.current.length) return;
    const from = timeRef.current >= end - 0.05 ? 0 : timeRef.current;
    timeRef.current = from;
    anchor.current = { wall: performance.now(), t: from };
    playingRef.current = true;
    setPlaying(true);
    setJumps((count) => count + 1);
    // Still inside the tap: play every element once so the browser lets each one make
    // sound from now on (iPhone Safari unlocks sound per element, only inside a tap).
    slots.current.forEach((slot) => {
      if (!slot.el.src) return;
      slot.unlocked = true;
      slot.el.muted = false;
      quietPlay(slot.el);
    });
  }, []);

  const toggle = useCallback(() => (playingRef.current ? pause() : play()), [pause, play]);

  const seek = useCallback((value: number) => {
    if (!Number.isFinite(value)) return; // never let a bad number stop the clock
    const t = clamp(value, 0, total());
    timeRef.current = t;
    anchor.current = { wall: performance.now(), t };
    publish(t, true);
    setJumps((count) => count + 1);
  }, [publish]);

  /** Play from `from` to `to` (timeline seconds): previews of a transition or a text animation. */
  const playRange = useCallback((from: number, to: number) => {
    seek(Math.max(0, from));
    play();
    stopAt.current = to;
  }, [play, seek]);

  // Edits (trim, reorder, new transitions) keep the playhead where it is.
  const itemsKey = useMemo(() => items.map((item) => `${item.id}|${item.uri}|${item.start}|${item.duration}`).join(';'), [items]);
  useEffect(() => { seek(Math.min(timeRef.current, total())); }, [itemsKey, seek]);

  const safeIndex = clamp(activeIndex, 0, Math.max(0, items.length - 1));
  return {
    player: null, activeIndex: safeIndex, playing, waiting: playing && waiting, jumps, time, position,
    getTime: () => timeRef.current, play, pause, toggle, seek, playRange, attachStage,
  };
}
