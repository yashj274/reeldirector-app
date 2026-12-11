// The editor preview in the phone app, drawn on the GPU with Skia (the native twin of useWebReel).
//
// • Three decoders (Skia Video) are kept: the clip on screen (two during a transition) and the next
//   one, already opened and paused on its first frame, so cuts never stall.
// • One clock on the JS thread decides every frame with planFrame (editor/reelPlan.ts): which clips
//   show, transition progress, motion, looks and sound. It sends small commands (play / pause / seek /
//   volume) to the decoders and the shader inputs to the canvas.
// • A frame callback on the UI thread carries out the commands and pulls new video frames.
// • Every frame is drawn by one shader: the pro transitions and clip styles reuse the web's shaders
//   (glTransitions.skslShader), everything else goes through editor/skiaLayers.ts.
// Limitation: Skia's decoder has no playback rate, so clips with speed ≠ 1 play at normal speed here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import {
  AlphaType, Canvas, ColorMatrix, ColorType, Fill, ImageShader, Shader, Skia,
  type SkImage, type SkRuntimeEffect, type Video,
} from '@shopify/react-native-skia';
import {
  createWorkletRuntime, runOnJS, runOnRuntime, runOnUI, useDerivedValue, useFrameCallback, useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { IDENTITY_MATRIX } from '@/src/editor/colorMatrix';
import { skslShader, type GlTransitionType } from '@/src/editor/glTransitions';
import { planFrame, sourceTimeAt, type FrameInfo, type Plan } from '@/src/editor/reelPlan';
import { LAYERS_SKSL } from '@/src/editor/skiaLayers';
import type { WebPlayItem } from './useWebReel';

const POOL = 3;
const PRELOAD_AHEAD = 2.5;
const SCRUB_EVERY_MS = 70;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

type Command = { seq: number; play: boolean; seek: number | null; volume: number };
type Slot = {
  index: number;            // clip held, -1 when free
  uri: string | null;
  video: Video | null;
  info: FrameInfo | null;
  playing: boolean;
  mediaAt: number;          // seconds of the clip the decoder is at (our estimate)
  lastSeekWall: number;
  command: Command;
};
type DrawState = {
  key: string;              // 'empty' | 'layers' | shader type
  aSlot: number;            // slot whose frame feeds uA (-2 = black)
  bSlot: number;
  uniforms: Record<string, number | number[]>;
  colour: number[];
  opacity: number;
};

const EMPTY_DRAW: DrawState = { key: 'empty', aSlot: -1, bSlot: -1, uniforms: {}, colour: IDENTITY_MATRIX, opacity: 1 };
const openRuntime = createWorkletRuntime('reel-video-open');
const IS_ANDROID = Platform.OS === 'android';

// Shaders compile once per type; null when this phone's GPU refuses one (the plan then uses layers).
const effects = new Map<string, SkRuntimeEffect | null>();
function effectFor(key: string) {
  if (!effects.has(key)) {
    let effect: SkRuntimeEffect | null = null;
    try { effect = Skia.RuntimeEffect.Make(key === 'layers' ? LAYERS_SKSL : skslShader(key as GlTransitionType)); } catch { effect = null; }
    effects.set(key, effect);
  }
  return effects.get(key) || null;
}

let blackFrame: SkImage | null = null;
function blackImage() {
  if (!blackFrame) {
    const bytes = new Uint8Array(16);
    for (let i = 3; i < 16; i += 4) bytes[i] = 255;
    blackFrame = Skia.Image.MakeImage(
      { width: 2, height: 2, alphaType: AlphaType.Opaque, colorType: ColorType.RGBA_8888 }, Skia.Data.fromBytes(bytes), 8,
    );
  }
  return blackFrame;
}

const rotationOf = (value: number): FrameInfo['rotation'] => (value === 90 || value === 180 || value === 270 ? value : 0);

export function useSkiaReel(items: WebPlayItem[], masterVolume: number, onLoadError: () => void, fit: 'cover' | 'contain') {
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
  const [drawKey, setDrawKey] = useState('empty');
  const position = useRef(new Animated.Value(0)).current;

  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const anchor = useRef({ wall: 0, t: 0 });
  const stopAt = useRef<number | null>(null);
  const waitingSince = useRef<number | null>(null);
  const lastPublish = useRef(0);
  const lastPosition = useRef(-1);
  const activeRef = useRef(0);
  const drawKeyRef = useRef('empty');
  const committedKey = useRef('empty'); // the shader the canvas has actually mounted
  const size = useRef<[number, number]>([1, 1]);
  const slots = useRef<Slot[]>(Array.from({ length: POOL }, () => ({
    index: -1, uri: null, video: null, info: null, playing: false, mediaAt: -1, lastSeekWall: 0,
    command: { seq: 0, play: false, seek: null, volume: 0 },
  })));

  // Shared with the UI thread.
  const videos = useSharedValue<(Video | null)[]>([null, null, null]);
  const commands = useSharedValue<Command[]>(slots.current.map((slot) => slot.command));
  const applied = useSharedValue<number[]>([0, 0, 0]);
  const pulls = useSharedValue<number[]>([0, 0, 0]); // frames still to fetch after a seek while paused
  const volumes = useSharedValue<number[]>([-1, -1, -1]);
  const frame0 = useSharedValue<SkImage | null>(null);
  const frame1 = useSharedValue<SkImage | null>(null);
  const frame2 = useSharedValue<SkImage | null>(null);
  const draw = useSharedValue<DrawState>(EMPTY_DRAW);
  const frames = useMemo(() => [frame0, frame1, frame2] as SharedValue<SkImage | null>[], [frame0, frame1, frame2]);

  // ------------------------------------------------------------ UI thread: decoders
  useFrameCallback(() => {
    'worklet';
    const list = videos.value;
    const wanted = commands.value;
    for (let i = 0; i < 3; i += 1) {
      const video = list[i];
      const command = wanted[i];
      if (!video || !command) continue;
      if (command.seq !== applied.value[i]) {
        if (command.seek !== null) video.seek(command.seek * 1000);
        if (command.play) video.play(); else video.pause();
        const done = applied.value.slice(); done[i] = command.seq; applied.value = done;
        const more = pulls.value.slice(); more[i] = command.play ? 0 : 6; pulls.value = more;
      }
      if (command.volume !== volumes.value[i]) {
        video.setVolume(command.volume);
        const next = volumes.value.slice(); next[i] = command.volume; volumes.value = next;
      }
      if (command.play || pulls.value[i] > 0) {
        const image = video.nextImage();
        const target = i === 0 ? frame0 : i === 1 ? frame1 : frame2;
        if (image) {
          if (target.value) target.value.dispose();
          target.value = image;
          // Android hands over a texture that is reused; keep a copy (as Skia's useVideo does).
          if (IS_ANDROID) {
            const copy = image.makeNonTextureImage();
            if (copy) { image.dispose(); target.value = copy; }
          }
          if (!command.play) { const more = pulls.value.slice(); more[i] = Math.max(0, more[i] - 1); pulls.value = more; }
        }
      }
    }
  });

  // ------------------------------------------------------------ JS thread: slots and commands
  const sendCommands = () => { commands.value = slots.current.map((slot) => slot.command); };
  const command = (slot: Slot, patch: Partial<Omit<Command, 'seq'>>) => {
    slot.command = { ...slot.command, seek: null, ...patch, seq: slot.command.seq + 1 };
  };

  const openVideo = useCallback((slotIndex: number, uri: string) => {
    const done = (video: Video | null) => {
      const slot = slots.current[slotIndex];
      if (slot.uri !== uri) { if (video) runOnUI((v: Video) => { 'worklet'; v.dispose(); })(video); return; }
      if (!video) { errorRef.current(); return; }
      slot.video = video;
      const { width, height } = video.size();
      slot.info = { width, height, rotation: rotationOf(video.rotation()) };
      const next = videos.value.slice(); next[slotIndex] = video; videos.value = next;
      const item = itemsRef.current[slot.index];
      slot.mediaAt = item ? sourceTimeAt(item, Math.max(item.start, timeRef.current)) : 0;
      command(slot, { play: false, seek: slot.mediaAt });
      sendCommands();
    };
    runOnRuntime(openRuntime, (source: string) => {
      'worklet';
      let video: Video | null = null;
      try { video = Skia.Video(source) as Video; } catch { video = null; }
      runOnJS(done)(video);
    })(uri);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const slotFor = (index: number, keep: Set<number>) => {
    const item = itemsRef.current[index];
    if (!item?.uri) return null;
    const existing = slots.current.find((slot) => slot.index === index && slot.uri === item.uri);
    if (existing) return existing;
    const free = slots.current.filter((slot) => slot.index < 0 || !keep.has(slot.index));
    if (!free.length) return null;
    const pick = free.find((slot) => slot.uri === item.uri) || free.find((slot) => slot.index < 0) || free[0];
    const at = slots.current.indexOf(pick);
    pick.index = index;
    if (pick.uri !== item.uri) {
      const old = pick.video;
      pick.uri = item.uri;
      pick.video = null;
      pick.info = null;
      pick.playing = false;
      pick.mediaAt = -1;
      const next = videos.value.slice(); next[at] = null; videos.value = next;
      frames[at].value = null;
      if (old) runOnUI((v: Video) => { 'worklet'; v.pause(); v.dispose(); })(old);
      openVideo(at, item.uri);
    }
    return pick;
  };

  const publish = useCallback((value: number, force = false) => {
    timeRef.current = value;
    if (value !== lastPosition.current) { lastPosition.current = value; position.setValue(value); }
    const now = Date.now();
    if (force || now - lastPublish.current > 90) { lastPublish.current = now; setTime(value); }
  }, [position]);

  const total = () => {
    const list = itemsRef.current;
    const last = list[list.length - 1];
    return last ? last.start + last.duration : 0;
  };

  // ------------------------------------------------------------ every frame (JS)
  const render = useCallback((now: number) => {
    const list = itemsRef.current;
    if (!list.length) {
      if (drawKeyRef.current !== 'empty') { drawKeyRef.current = 'empty'; setDrawKey('empty'); }
      return;
    }
    const end = total();
    let t = timeRef.current;
    if (playingRef.current) {
      t = anchor.current.t + (now - anchor.current.wall) / 1000;
      if (stopAt.current !== null && t >= stopAt.current) { t = stopAt.current; stopAt.current = null; playingRef.current = false; setPlaying(false); }
      if (t >= end) { t = end; playingRef.current = false; setPlaying(false); }
    }
    t = clamp(t, 0, end);

    // Clips that will be needed: on screen now, then the next ones (preloaded, paused on their first frame).
    const slotOf = (index: number) => slots.current.find((slot) => slot.index === index && slot.uri === list[index]?.uri) || null;
    const frameInfo = (index: number) => {
      const slot = slotOf(index);
      const at = slot ? slots.current.indexOf(slot) : -1;
      return slot?.info && at >= 0 && frames[at].value ? slot.info : null;
    };
    let plan: Plan = planFrame(list, t, size.current, fitRef.current, frameInfo, (type) => !!effectFor(type));
    const visible = plan.visible;
    const upcoming: number[] = [];
    for (let index = visible[visible.length - 1] + 1; index < list.length && upcoming.length < POOL - visible.length; index += 1) {
      if (list[index].start - t <= PRELOAD_AHEAD || upcoming.length === 0) upcoming.push(index);
    }
    const keep = new Set([...visible, ...upcoming]);
    visible.forEach((index) => slotFor(index, keep));
    upcoming.forEach((index) => slotFor(index, keep));

    // While playing, every visible clip must have a frame; otherwise the clock waits for it.
    const allReady = visible.every((index) => !list[index].uri || !!frameInfo(index));
    if (playingRef.current) {
      if (!allReady) {
        if (waitingSince.current === null) waitingSince.current = now;
        anchor.current = { wall: now, t };
        if (now - waitingSince.current > 250) setWaiting(true);
      } else if (waitingSince.current !== null) {
        waitingSince.current = null;
        anchor.current = { wall: now, t };
        setWaiting(false);
      }
    } else if (waitingSince.current !== null) {
      waitingSince.current = null;
      setWaiting(false);
    }
    if (!allReady) plan = planFrame(list, t, size.current, fitRef.current, frameInfo, (type) => !!effectFor(type));

    // Decoders: play the visible clips in time with the clock, keep the rest paused where they start.
    let changed = false;
    const share = new Map(plan.sound.map((entry) => [entry.index, entry.share]));
    const wall = Date.now();
    slots.current.forEach((slot) => {
      const item = slot.index >= 0 ? list[slot.index] : null;
      const before = slot.command;
      if (!item || !slot.video) return;
      const onScreen = visible.includes(slot.index);
      const want = sourceTimeAt(item, onScreen ? t : item.start);
      const volume = onScreen ? clamp((item.volume ?? 1) * volumeRef.current * (share.get(slot.index) ?? 0), 0, 1) : 0;
      const shouldPlay = onScreen && playingRef.current && allReady && !item.freeze;
      if (shouldPlay) {
        if (!slot.playing) {
          command(slot, { play: true, seek: Math.abs(slot.mediaAt - want) > 0.12 ? want : null, volume });
          slot.playing = true;
        } else if (Math.abs(before.volume - volume) > 0.01) {
          slot.command = { ...before, seek: null, volume, seq: before.seq + 1 };
        }
        slot.mediaAt = want;
      } else {
        if (slot.playing) { command(slot, { play: false, volume }); slot.playing = false; }
        if (Math.abs(slot.mediaAt - want) > 0.03 && wall - slot.lastSeekWall > SCRUB_EVERY_MS) {
          command(slot, { play: false, seek: want, volume });
          slot.mediaAt = want;
          slot.lastSeekWall = wall;
        }
      }
      if (slot.command !== before) changed = true;
    });
    if (changed) sendCommands();

    // What the canvas draws.
    const d = plan.draw;
    const slotIndex = (clip: number | 'black' | null) => {
      if (clip === 'black') return -2;
      if (clip === null) return -1;
      const slot = slotOf(clip);
      return slot ? slots.current.indexOf(slot) : -1;
    };
    let state: DrawState = EMPTY_DRAW;
    if (d.kind === 'layers') {
      state = { key: 'layers', aSlot: slotIndex(d.a), bSlot: slotIndex(d.b ?? d.a), uniforms: d.uniforms, colour: IDENTITY_MATRIX, opacity: 1 };
    } else if (d.kind === 'shader') {
      state = { key: d.type, aSlot: slotIndex(d.a), bSlot: slotIndex(d.b), uniforms: d.uniforms, colour: d.colour, opacity: d.opacity };
    }
    // A new shader mounts on the next React render; until then keep feeding the one on screen,
    // so a shader never receives another shader's inputs.
    if (state.key === committedKey.current) draw.value = state;
    if (state.key !== drawKeyRef.current) { drawKeyRef.current = state.key; setDrawKey(state.key); }
    if (activeRef.current !== plan.active) { activeRef.current = plan.active; setActiveIndex(plan.active); }
    publish(t, !playingRef.current);
  // slotFor / openVideo only touch refs and shared values.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publish]);

  useEffect(() => {
    let frame = 0;
    const loop = () => { frame = requestAnimationFrame(loop); render(performance.now()); };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [render]);

  // Release the decoders when the editor closes.
  useEffect(() => () => {
    const open = slots.current.map((slot) => slot.video).filter(Boolean) as Video[];
    videos.value = [null, null, null];
    if (open.length) runOnUI((list: Video[]) => { 'worklet'; list.forEach((v) => { v.pause(); v.dispose(); }); })(open);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ controls (same as useWebReel)
  const pause = useCallback(() => {
    playingRef.current = false;
    stopAt.current = null;
    setPlaying(false);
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
  }, []);

  const toggle = useCallback(() => (playingRef.current ? pause() : play()), [pause, play]);

  const seek = useCallback((value: number) => {
    if (!Number.isFinite(value)) return;
    const t = clamp(value, 0, total());
    timeRef.current = t;
    anchor.current = { wall: performance.now(), t };
    publish(t, true);
    setJumps((count) => count + 1);
  }, [publish]);

  const playRange = useCallback((from: number, to: number) => {
    seek(Math.max(0, from));
    play();
    stopAt.current = to;
  }, [play, seek]);

  const itemsKey = useMemo(() => items.map((item) => `${item.id}|${item.uri}|${item.start}|${item.duration}`).join(';'), [items]);
  useEffect(() => { seek(Math.min(timeRef.current, total())); }, [itemsKey, seek]);

  // ------------------------------------------------------------ the canvas
  const black = useMemo(() => blackImage(), []);
  const imageA = useDerivedValue(() => {
    const at = draw.value.aSlot;
    return at === 0 ? frame0.value : at === 1 ? frame1.value : at === 2 ? frame2.value : at === -2 ? black : null;
  });
  const imageB = useDerivedValue(() => {
    const at = draw.value.bSlot;
    return at === 0 ? frame0.value : at === 1 ? frame1.value : at === 2 ? frame2.value : null;
  });
  const uniforms = useDerivedValue(() => draw.value.uniforms);
  const colour = useDerivedValue(() => draw.value.colour);
  const opacity = useDerivedValue(() => draw.value.opacity);
  const effect = drawKey === 'empty' ? null : effectFor(drawKey);
  useEffect(() => { committedKey.current = drawKey; }, [drawKey]);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    size.current = [Math.max(1, width), Math.max(1, height)];
  }, []);

  const stage = (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="none">
    <Canvas style={StyleSheet.absoluteFill}>
      {effect ? (
        <Fill opacity={opacity}>
          <Shader source={effect} uniforms={uniforms}>
            <ImageShader image={imageA} tx="clamp" ty="clamp" />
            <ImageShader image={imageB} tx="clamp" ty="clamp" />
          </Shader>
          <ColorMatrix matrix={colour} />
        </Fill>
      ) : null}
    </Canvas>
    </View>
  );

  const safeIndex = clamp(activeIndex, 0, Math.max(0, items.length - 1));
  return {
    player: null, activeIndex: safeIndex, playing, waiting: playing && waiting, jumps, time, position,
    getTime: () => timeRef.current, play, pause, toggle, seek, playRange, stage,
  };
}
