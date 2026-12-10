import { memo, useMemo, useRef, useState } from 'react';
import { effectInfo, effectSeconds } from '@/src/editor/effects';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent, PanResponderGestureState } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';

import { beatMarks } from '@/src/editor/audioMix';
import { getTrack, overlapBefore } from '@/src/editor/editDoc';
import { soundEffect } from '@/src/editor/sfx';
import { normalizeTransition, transitionInfo } from '@/src/editor/transitions';
import { clampZoom, pxPerSecond, pxToSeconds, rulerLabel, rulerTicks, secondsToPx } from '@/src/editor/timelineScale';
import type { AudioItem, EditProject, ImageItem, TextItem, TrackItem, TrackKind, VideoItem } from '@/src/editor/types';
import { theme, type } from '@/src/theme';

const RULER = 22;
/** Touch width of the white playhead line, and how close to the edge it may be dragged. */
const GRAB = 28;
const EDGE = 24;
const MAIN = 52;
const LANE = 26;
const GAP = 4;
const HANDLE = 14;
const THUMB = 40;
const JOINT = 20;
// On the web the timeline handles pinch and drag itself, so the browser must not zoom or scroll the page.
const WEB_NO_BROWSER_GESTURES = Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none' } as any) : null;

export type TimelineProps = {
  doc: EditProject;
  onToggleTrack?: (kind: TrackKind) => void; // speaker / eye icons
  duration: number;
  zoom: number;
  onZoom: (zoom: number) => void;
  position: Animated.Value; // timeline seconds
  getTime: () => number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onScrubStart: () => void;
  onScrub: (time: number) => void;
  onScrubEnd: (time: number) => void;
  onEditStart: () => void; // a trim or move drag began: record one undo step
  onTrim: (id: string, edge: 'start' | 'end', delta: number) => void;
  onTrimEnd: () => void;
  onReorder: (id: string, toIndex: number) => void;
  onMoveItem: (id: string, start: number) => void;
  onLaneTap: (kind: TrackKind) => void;
  onAddClip: () => void;
  onJoint: (id: string) => void; // the joint before clip `id` was tapped
  activeJoint?: string | null;
  thumbnailFor: (item: VideoItem) => string | null | undefined;
};

type Lanes<T> = { items: { item: T; lane: number }[]; count: number };

/** Place overlapping items on separate lanes (at most two) so none hides another. */
function assignLanes<T extends TrackItem>(items: T[]): Lanes<T> {
  const laneEnds: number[] = [];
  const placed = [...items].sort((a, b) => a.start - b.start).map((item) => {
    let lane = laneEnds.findIndex((end) => end <= item.start + 1e-6);
    if (lane < 0) lane = laneEnds.length < 2 ? laneEnds.length : 1;
    laneEnds[lane] = Math.max(laneEnds[lane] || 0, item.start + item.duration);
    return { item, lane };
  });
  return { items: placed, count: Math.max(1, laneEnds.length) };
}

type Drag =
  | { kind: 'scrub'; startTime: number; lastX: number; lastT: number; velocity: number }
  | { kind: 'pinch'; startDistance: number; startZoom: number }
  | { kind: 'reorder'; id: string; offset: number }
  | { kind: 'move'; id: string; offset: number; startTime: number }
  | null;

export function Timeline(props: TimelineProps) {
  const { doc, duration, zoom, position, selectedId } = props;
  const [width, setWidth] = useState(0);
  const [held, setHeld] = useState<{ id: string; mode: 'reorder' | 'move'; offset: number } | null>(null);
  const pps = pxPerSecond(zoom);
  const center = width / 2;
  const live = useRef({ props, pps, width });
  live.current = { props, pps, width };
  const drag = useRef<Drag>(null);
  const handleActive = useRef(false);
  const rootRef = useRef<View>(null);
  const momentum = useRef(0);

  const main = getTrack(doc, 'main').items as VideoItem[];
  // Clips that overlap for a transition are drawn side by side, meeting in the middle of the overlap.
  const shownMain = useMemo(() => main.map((item, index) => {
    const before = index ? overlapBefore(main, index) / 2 : 0;
    const after = index < main.length - 1 ? overlapBefore(main, index + 1) / 2 : 0;
    return before || after ? { ...item, start: item.start + before, duration: Math.max(0.05, item.duration - before - after) } : item;
  }), [main]);
  const overlay = useMemo(() => assignLanes(getTrack(doc, 'overlay').items as ImageItem[]), [doc]);
  const text = useMemo(() => assignLanes(getTrack(doc, 'text').items as TextItem[]), [doc]);
  const audioItems = getTrack(doc, 'audio').items as AudioItem[];
  const audioRoles = [...new Set(audioItems.map((item) => item.role))];
  const audioLanes = Math.max(1, audioRoles.length);

  const top = { main: RULER + GAP, overlay: 0, text: 0, audio: 0 };
  top.overlay = top.main + MAIN + GAP;
  top.text = top.overlay + overlay.count * LANE + GAP;
  top.audio = top.text + text.count * LANE + GAP;
  const height = top.audio + audioLanes * LANE + GAP;
  const contentWidth = secondsToPx(Math.max(duration, 1), pps) + 120;

  // The white line normally sits in the middle and the tracks scroll under it. While it is
  // dragged it follows the finger over still tracks (lineOffset), then glides back to the middle.
  const lineOffset = useRef(new Animated.Value(0)).current;
  const translateX = useMemo(
    () => Animated.add(Animated.add(new Animated.Value(center), lineOffset), Animated.multiply(position, -pps)),
    [center, lineOffset, position, pps],
  );

  const lineResponder = useMemo(() => {
    let startTime = 0;
    let lastTime = 0;
    const move = (dx: number) => {
      const { props: p, pps: scale, width: full } = live.current;
      const time = Math.max(0, Math.min(p.duration, startTime + pxToSeconds(dx, scale)));
      lastTime = time;
      // Near either edge the line stops and the tracks scroll instead, so any time is reachable.
      const half = full / 2;
      const offset = Math.max(-half + EDGE, Math.min(half - EDGE, secondsToPx(time - startTime, scale)));
      lineOffset.setValue(offset);
      p.onScrub(time);
    };
    const end = () => {
      handleActive.current = false;
      live.current.props.onScrubEnd(lastTime);
      Animated.spring(lineOffset, { toValue: 0, useNativeDriver: false, speed: 18, bounciness: 0 }).start();
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        handleActive.current = true;
        stopMomentum();
        lineOffset.stopAnimation();
        lineOffset.setValue(0);
        startTime = live.current.props.getTime();
        lastTime = startTime;
        live.current.props.onScrubStart();
      },
      onPanResponderMove: (_event, gesture) => move(gesture.dx),
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
      onPanResponderTerminationRequest: () => false,
    });
  }, [lineOffset]);

  const stopMomentum = () => { if (momentum.current) cancelAnimationFrame(momentum.current); momentum.current = 0; };

  const distance = (event: GestureResponderEvent) => {
    const touches = event.nativeEvent.touches || [];
    if (touches.length < 2) return 0;
    return Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
  };

  const responder = useMemo(() => {
    const beginScrub = () => {
      stopMomentum();
      const time = live.current.props.getTime();
      drag.current = { kind: 'scrub', startTime: time, lastX: 0, lastT: Date.now(), velocity: 0 };
      live.current.props.onScrubStart();
    };
    const finish = (_event: GestureResponderEvent, gesture: PanResponderGestureState) => {
      const current = drag.current;
      drag.current = null;
      const { props: p, pps: scale } = live.current;
      if (current?.kind === 'reorder') {
        const items = getTrack(p.doc, 'main').items as VideoItem[];
        const dragged = items.find((item) => item.id === current.id);
        if (dragged) {
          const centre = dragged.start + dragged.duration / 2 + pxToSeconds(gesture.dx, scale);
          const others = items.filter((item) => item.id !== current.id);
          // The new index is the number of other clips whose middle is left of the dragged clip's middle.
          const index = others.filter((item) => item.start + item.duration / 2 < centre).length;
          p.onReorder(current.id, index);
        }
        setHeld(null);
        return;
      }
      if (current?.kind === 'move') {
        p.onMoveItem(current.id, Math.max(0, current.startTime + pxToSeconds(gesture.dx, scale)));
        setHeld(null);
        return;
      }
      if (current?.kind === 'scrub') {
        // Keep gliding after a fling, slowing to a stop.
        let velocity = -current.velocity; // seconds per ms
        let time = current.startTime - pxToSeconds(gesture.dx, scale);
        const end = p.duration;
        if (Math.abs(velocity) * 16 < 0.004) { p.onScrubEnd(Math.max(0, Math.min(end, time))); return; }
        let last = Date.now();
        const step = () => {
          const now = Date.now();
          time = Math.max(0, Math.min(end, time + velocity * (now - last)));
          velocity *= Math.pow(0.94, (now - last) / 16);
          last = now;
          if (Math.abs(velocity) * 16 < 0.002 || time <= 0 || time >= end) {
            momentum.current = 0;
            live.current.props.onScrubEnd(time);
            return;
          }
          live.current.props.onScrub(time);
          momentum.current = requestAnimationFrame(step);
        };
        momentum.current = requestAnimationFrame(step);
      }
    };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (event) => {
        if (distance(event) > 0) { stopMomentum(); drag.current = { kind: 'pinch', startDistance: distance(event), startZoom: live.current.props.zoom }; return true; }
        stopMomentum();
        return false;
      },
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: (event, gesture) => {
        if (handleActive.current) return false;
        if (drag.current?.kind === 'reorder' || drag.current?.kind === 'move') return true;
        if (distance(event) > 0) return true;
        return Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy);
      },
      onPanResponderGrant: (event) => {
        if (drag.current?.kind === 'reorder' || drag.current?.kind === 'move' || drag.current?.kind === 'pinch') return;
        if (distance(event) > 0) { drag.current = { kind: 'pinch', startDistance: distance(event), startZoom: live.current.props.zoom }; return; }
        beginScrub();
      },
      onPanResponderMove: (event, gesture) => {
        const current = drag.current;
        const { props: p, pps: scale } = live.current;
        const spread = distance(event);
        if (spread > 0 && current?.kind !== 'pinch' && current?.kind !== 'reorder' && current?.kind !== 'move') {
          drag.current = { kind: 'pinch', startDistance: spread, startZoom: p.zoom };
          return;
        }
        if (current?.kind === 'pinch') {
          if (spread > 0) p.onZoom(clampZoom(current.startZoom * spread / Math.max(1, current.startDistance)));
          return;
        }
        if (current?.kind === 'reorder' || current?.kind === 'move') {
          setHeld({ id: current.id, mode: current.kind, offset: gesture.dx });
          return;
        }
        if (current?.kind !== 'scrub') beginScrub();
        const scrub = drag.current as Extract<Drag, { kind: 'scrub' }>;
        const now = Date.now();
        const elapsed = Math.max(1, now - scrub.lastT);
        scrub.velocity = 0.7 * (pxToSeconds(gesture.dx - scrub.lastX, scale) / elapsed) + 0.3 * scrub.velocity;
        scrub.lastX = gesture.dx;
        scrub.lastT = now;
        p.onScrub(Math.max(0, Math.min(p.duration, scrub.startTime - pxToSeconds(gesture.dx, scale))));
      },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
      onPanResponderTerminationRequest: () => false,
    });
  }, []);

  const startHold = (item: TrackItem, mode: 'reorder' | 'move') => {
    live.current.props.onSelect(item.id);
    if (mode === 'move') live.current.props.onEditStart();
    drag.current = mode === 'reorder' ? { kind: 'reorder', id: item.id, offset: 0 } : { kind: 'move', id: item.id, offset: 0, startTime: item.start };
    setHeld({ id: item.id, mode, offset: 0 });
  };

  const handlers = {
    onTrimStart: () => { handleActive.current = true; stopMomentum(); live.current.props.onEditStart(); },
    onTrim: (id: string, edge: 'start' | 'end', dx: number) => live.current.props.onTrim(id, edge, pxToSeconds(dx, live.current.pps)),
    onTrimEnd: () => { handleActive.current = false; live.current.props.onTrimEnd(); },
  };

  const ruler = useMemo(() => rulerTicks(duration, pps), [duration, pps]);

  return (
    <View ref={rootRef} style={[styles.root, { height }, WEB_NO_BROWSER_GESTURES]} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} {...responder.panHandlers}>
      <Animated.View style={[styles.content, { width: contentWidth, height, transform: [{ translateX }] }]}>
        <Pressable
          style={[styles.ruler, { width: contentWidth }]} accessibilityRole="adjustable" accessibilityLabel="Time ruler. Tap to jump the playhead here."
          onPress={(event) => {
            // The tap's distance from the white line, in seconds (locationX is unreliable on the web).
            const pageX = Number(event.nativeEvent.pageX);
            rootRef.current?.measureInWindow((x: number) => {
              const { props: p, pps: scale, width: full } = live.current;
              const time = p.getTime() + pxToSeconds(pageX - x - full / 2, scale);
              if (!Number.isFinite(time)) return;
              p.onScrubStart();
              p.onScrubEnd(Math.max(0, Math.min(p.duration, time)));
            });
          }}
        >
          {ruler.ticks.map((tick) => <View key={tick.time} style={[styles.tick, { left: tick.x }, tick.major ? styles.tickMajor : null]} />)}
          {ruler.ticks.filter((tick) => tick.major).map((tick) => (
            <Text key={`label-${tick.time}`} pointerEvents="none" style={[styles.tickLabel, { left: tick.x + 4 }]} numberOfLines={1}>{rulerLabel(tick.time, ruler.step)}</Text>
          ))}
        </Pressable>

        <Lane top={top.main} height={MAIN} kind="main" onTap={props.onLaneTap} width={contentWidth} />
        {shownMain.map((item, index) => (
          <ItemBlock
            key={item.id} item={item} pps={pps} top={top.main} height={MAIN} selected={item.id === selectedId}
            held={held?.id === item.id ? held : null} onSelect={props.onSelect} onHold={() => startHold(item, 'reorder')}
            {...handlers}
            label={`${index + 1}`} thumbnail={props.thumbnailFor(item)}
          />
        ))}
        {main[0] && selectedId !== main[0].id ? (() => {
          // The first clip's start: an intro transition from black (just clear of the playhead at 0:00).
          const transition = normalizeTransition(main[0].transitionIn);
          const active = props.activeJoint === main[0].id;
          return (
            <Pressable
              key={`intro-${main[0].id}`} hitSlop={8}
              style={[styles.joint, { left: secondsToPx(shownMain[0].start, pps) + GRAB / 2 + 2, top: top.main + (MAIN - JOINT) / 2 }, (transition || active) && styles.jointOn]}
              onPress={() => props.onJoint(main[0].id)} accessibilityRole="button"
              accessibilityLabel={`Transition at the start of clip 1 (from black): ${transition ? transitionInfo(transition.type)?.label ?? 'transition' : 'none'}`}
            >
              <Ionicons name={transition ? 'git-compare' : 'add'} size={transition ? 12 : 14} color={transition || active ? theme.color.onBrand : theme.color.onSurfaceInverse} />
            </Pressable>
          );
        })() : null}
        {main.slice(1).map((item, index) => {
          // Hidden beside the selected clip, where its trim handles sit.
          if (selectedId && (selectedId === item.id || selectedId === main[index].id)) return null;
          const transition = normalizeTransition(item.transitionIn);
          const active = props.activeJoint === item.id;
          return (
            <Pressable
              key={`joint-${item.id}`} hitSlop={8}
              style={[styles.joint, { left: secondsToPx(shownMain[index + 1].start, pps) - JOINT / 2, top: top.main + (MAIN - JOINT) / 2 }, (transition || active) && styles.jointOn]}
              onPress={() => props.onJoint(item.id)} accessibilityRole="button"
              accessibilityLabel={`Transition between clip ${index + 1} and clip ${index + 2}: ${transition ? transitionInfo(transition.type)?.label ?? 'transition' : 'cut'}`}
            >
              <Ionicons name={transition ? 'git-compare' : 'remove'} size={transition ? 12 : 14} color={transition || active ? theme.color.onBrand : theme.color.onSurfaceInverse} />
            </Pressable>
          );
        })}
        <Pressable
          style={[styles.addClip, { left: secondsToPx(duration, pps) + 8, top: top.main + (MAIN - 36) / 2 }]}
          onPress={props.onAddClip} accessibilityRole="button" accessibilityLabel="Add a clip"
        >
          <Ionicons name="add" size={22} color={theme.color.onSurfaceInverse} />
        </Pressable>

        <Lane top={top.overlay} height={overlay.count * LANE} kind="overlay" onTap={props.onLaneTap} width={contentWidth} empty={false} />
        {overlay.items.map(({ item, lane }) => (
          <ItemBlock key={item.id} item={item} pps={pps} top={top.overlay + lane * LANE} height={LANE - 2} selected={item.id === selectedId}
            held={held?.id === item.id ? held : null} onSelect={props.onSelect} onHold={() => startHold(item, 'move')} {...handlers}
            label="B-roll" thumbnail={item.signed_url} tone="overlay" />
        ))}

        <Lane top={top.text} height={text.count * LANE} kind="text" onTap={props.onLaneTap} width={contentWidth} empty={!text.items.length} label="Add text" icon="text-outline" />
        {text.items.map(({ item, lane }) => (
          <ItemBlock key={item.id} item={item} pps={pps} top={top.text + lane * LANE} height={LANE - 2} selected={item.id === selectedId}
            held={held?.id === item.id ? held : null} onSelect={props.onSelect} onHold={() => startHold(item, 'move')} {...handlers}
            label={item.text || 'Text'} tone={item.role === 'caption' ? 'caption' : 'text'} />
        ))}

        <Lane top={top.audio} height={audioLanes * LANE} kind="audio" onTap={props.onLaneTap} width={contentWidth} empty={!audioItems.length} label="Add music" icon="musical-notes-outline" />
        {audioItems.map((item) => (
          <ItemBlock key={item.id} item={item} pps={pps} top={top.audio + Math.max(0, audioRoles.indexOf(item.role)) * LANE} height={LANE - 2}
            selected={item.id === selectedId} held={held?.id === item.id ? held : null} onSelect={props.onSelect}
            onHold={() => startHold(item, 'move')} {...handlers}
            label={item.role === 'voiceover' ? 'Voiceover' : item.role === 'sfx' ? soundEffect(item.src)?.label || 'Sound' : item.role === 'clip' ? 'Clip sound' : 'Music'} tone="audio" clipTo={duration}
            marks={item.role === 'music' ? beatMarks(item, duration).map((mark) => mark - item.start) : undefined} />
        ))}
      </Animated.View>

      <View pointerEvents="box-none" style={[styles.trackIcons, { height }]}>
        {([['main', top.main, MAIN], ['overlay', top.overlay, overlay.count * LANE], ['text', top.text, text.count * LANE], ['audio', top.audio, audioLanes * LANE]] as const).map(([kind, y, h]) => {
          const track = doc.tracks.find((value) => value.kind === kind);
          const sound = kind === 'main' || kind === 'audio';
          const off = sound ? !!track?.muted : !!track?.hidden;
          const icon = sound ? (off ? 'volume-mute' : 'volume-high-outline') : (off ? 'eye-off' : 'eye-outline');
          const name = kind === 'main' ? 'clip sound' : kind === 'audio' ? 'audio track' : kind === 'overlay' ? 'overlays' : 'text';
          return (
            <Pressable key={kind} onPress={() => props.onToggleTrack?.(kind)} style={[styles.trackIcon, { top: y, height: h }]} hitSlop={4}
              accessibilityRole="switch" accessibilityState={{ checked: !off }} accessibilityLabel={`${sound ? 'Sound' : 'Show'}: ${name}`}>
              <Ionicons name={icon} size={14} color={off ? theme.color.warning : theme.color.onSurface3} />
            </Pressable>
          );
        })}
      </View>
      <Animated.View
        {...lineResponder.panHandlers}
        style={[styles.playheadGrab, { left: center - GRAB / 2, height, transform: [{ translateX: lineOffset }] }]}
        accessibilityRole="adjustable" accessibilityLabel="Playhead. Drag left or right to move through the reel."
      >
        <View pointerEvents="none" style={[styles.playhead, { height }]} />
        <View pointerEvents="none" style={styles.playheadCap} />
      </Animated.View>
    </View>
  );
}

function Lane({ top, height, kind, onTap, width, empty, label, icon }: {
  top: number; height: number; kind: TrackKind; onTap: (kind: TrackKind) => void; width: number; empty?: boolean; label?: string; icon?: string;
}) {
  return (
    <Pressable onPress={() => onTap(kind)} style={[styles.lane, { top, height, width }]} accessibilityRole="button" accessibilityLabel={label || 'Deselect'}>
      {empty && label ? (
        <View style={styles.laneHint}>
          <Ionicons name={(icon || 'add') as any} size={13} color={theme.color.onSurface3} />
          <Text style={styles.laneHintText}>{label}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

type ItemProps = {
  item: TrackItem; pps: number; top: number; height: number; selected: boolean;
  held: { mode: 'reorder' | 'move'; offset: number } | null;
  onSelect: (id: string) => void; onHold: () => void;
  onTrimStart: () => void; onTrim: (id: string, edge: 'start' | 'end', dx: number) => void; onTrimEnd: () => void;
  label: string; thumbnail?: string | null; tone?: 'main' | 'overlay' | 'text' | 'caption' | 'audio'; clipTo?: number;
  marks?: number[]; // beat marks, seconds from the item's start
};

/** Where a clip's effect acts, as shares (0-1) of the clip, and its name (the orange bar, like Edits). */
function effectBar(item: TrackItem) {
  if (item.type !== 'video' || !item.effect) return null;
  const def = effectInfo(item.effect.id);
  if (!def) return null;
  const share = def.span === 'whole' ? 1 : Math.min(1, effectSeconds(item.effect, item.duration) / Math.max(0.01, item.duration));
  return { start: def.span === 'out' ? 1 - share : 0, share, label: def.label };
}

/** Keyframes of a clip's motion, as shares (0-1) of its length. */
function keyShares(item: TrackItem) {
  return item.type === 'video' && item.motion?.length ? item.motion.map((key) => key.t) : null;
}

const ItemBlock = memo(function ItemBlock({ item, pps, top, height, selected, held, onSelect, onHold, onTrimStart, onTrim, onTrimEnd, label, thumbnail, tone = 'main', clipTo, marks }: ItemProps) {
  const visibleDuration = clipTo !== undefined ? Math.max(0.05, Math.min(item.duration, clipTo - item.start)) : item.duration;
  const width = Math.max(6, secondsToPx(visibleDuration, pps) - 2);
  const left = secondsToPx(item.start, pps) + 1 + (held ? held.offset : 0);
  const video = item.type === 'video' ? item : null;
  const thumbs = tone === 'main' && thumbnail ? Math.min(40, Math.ceil(width / THUMB)) : 0;
  const toneStyle = tone === 'overlay' ? styles.toneOverlay : tone === 'text' ? styles.toneText : tone === 'caption' ? styles.toneCaption : tone === 'audio' ? styles.toneAudio : styles.toneMain;

  return (
    <View style={[styles.item, toneStyle, { left, top, width, height }, held && styles.itemHeld, selected && styles.itemSelected]}>
      <Pressable
        style={StyleSheet.absoluteFill} onPress={() => onSelect(item.id)} onLongPress={onHold} delayLongPress={350}
        accessibilityRole="button" accessibilityState={{ selected }}
        accessibilityLabel={`${label}, ${item.duration.toFixed(1)} seconds${tone === 'main' ? '. Long-press and drag to reorder.' : '. Long-press and drag to move.'}`}
      >
        {thumbs ? (
          <View style={styles.thumbs} pointerEvents="none">
            {Array.from({ length: thumbs }, (_value, index) => <Image key={index} source={{ uri: thumbnail! }} style={styles.thumb} contentFit="cover" />)}
          </View>
        ) : tone === 'overlay' && thumbnail ? (
          <Image source={{ uri: thumbnail }} style={styles.overlayThumb} contentFit="cover" />
        ) : null}
        {keyShares(item) ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {keyShares(item)!.map((share, index) => <View key={`k${index}`} style={[styles.keyframe, { left: Math.max(0, Math.min(width - 8, share * width - 4)) }]} />)}
          </View>
        ) : null}
        {effectBar(item) ? (
          <View pointerEvents="none" style={[styles.effectBar, { left: effectBar(item)!.start * width, width: Math.max(6, effectBar(item)!.share * width) }]}>
            <Text style={styles.effectBarText} numberOfLines={1}>{effectBar(item)!.label}</Text>
          </View>
        ) : null}
        {marks?.length ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {marks.map((mark, index) => <View key={index} style={[styles.beat, { left: secondsToPx(mark, pps) - 1 }]} />)}
          </View>
        ) : null}
        <View style={styles.itemLabelRow} pointerEvents="none">
          {tone === 'main' ? <Text style={styles.badge}>{label}</Text> : null}
          {tone !== 'main' ? <Text style={styles.itemLabel} numberOfLines={1}>{label}</Text> : null}
          {video && video.speed !== 1 ? <Text style={styles.badge}>{video.speed}×</Text> : null}
          {video && video.volume === 0 ? <Ionicons name="volume-mute" size={12} color={theme.color.onVideo} /> : null}
        </View>
      </Pressable>
      {selected && !held ? (
        <>
          <TrimHandle edge="start" id={item.id} onStart={onTrimStart} onTrim={onTrim} onEnd={onTrimEnd} />
          <TrimHandle edge="end" id={item.id} onStart={onTrimStart} onTrim={onTrim} onEnd={onTrimEnd} />
        </>
      ) : null}
    </View>
  );
});

function TrimHandle({ edge, id, onStart, onTrim, onEnd }: {
  edge: 'start' | 'end'; id: string; onStart: () => void; onTrim: (id: string, edge: 'start' | 'end', dx: number) => void; onEnd: () => void;
}) {
  const live = useRef({ onStart, onTrim, onEnd, id });
  live.current = { onStart, onTrim, onEnd, id };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => live.current.onStart(),
    onPanResponderMove: (_event, gesture) => live.current.onTrim(live.current.id, edge, gesture.dx),
    onPanResponderRelease: () => live.current.onEnd(),
    onPanResponderTerminate: () => live.current.onEnd(),
    onPanResponderTerminationRequest: () => false,
  })).current;
  return (
    <View
      {...pan.panHandlers}
      hitSlop={{ left: 10, right: 10, top: 6, bottom: 6 }}
      style={[styles.handle, edge === 'start' ? styles.handleStart : styles.handleEnd]}
      accessibilityRole="adjustable"
      accessibilityLabel={edge === 'start' ? 'Drag to trim the start' : 'Drag to trim the end'}
    >
      <View style={styles.grip} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: theme.color.surface },
  content: { position: 'absolute', left: 0, top: 0 },
  ruler: { position: 'absolute', left: 0, right: 0, top: 0, height: RULER },
  tick: { position: 'absolute', bottom: 0, width: 1, height: 5, backgroundColor: theme.color.borderStrong },
  tickMajor: { height: 9, backgroundColor: theme.color.onSurface3 },
  tickLabel: { ...type.mono, position: 'absolute', top: 2, width: 48, color: theme.color.onSurface3 },
  trackIcons: { position: 'absolute', left: 0, top: 0, width: 30, alignItems: 'center' },
  trackIcon: { position: 'absolute', left: 6, width: 20, alignItems: 'center', justifyContent: 'center' },
  lane: { position: 'absolute', left: 0, backgroundColor: theme.color.surface2, borderRadius: theme.radius.sm },
  laneHint: { position: 'absolute', left: 6, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: theme.space.xs },
  laneHintText: { ...type.label, color: theme.color.onSurface3 },
  item: { position: 'absolute', borderRadius: theme.radius.sm, overflow: 'hidden', borderWidth: 1, borderColor: theme.color.transparent },
  itemSelected: { borderColor: theme.color.white, borderWidth: 2, zIndex: 3 },
  itemHeld: { opacity: 0.85, zIndex: 5, transform: [{ scale: 1.04 }] },
  toneMain: { backgroundColor: theme.color.surface3 },
  toneOverlay: { backgroundColor: theme.color.layerOverlay, borderColor: theme.color.layerOverlayEdge },
  toneText: { backgroundColor: theme.color.layerText, borderColor: theme.color.layerTextEdge },
  toneCaption: { backgroundColor: theme.color.surface3, borderColor: theme.color.borderStrong },
  toneAudio: { backgroundColor: theme.color.successTint, borderColor: theme.color.success },
  thumbs: { ...StyleSheet.absoluteFillObject, flexDirection: 'row' },
  thumb: { width: THUMB, height: '100%' },
  overlayThumb: { position: 'absolute', left: 0, top: 0, bottom: 0, width: LANE },
  itemLabelRow: { position: 'absolute', left: HANDLE + 2, right: HANDLE + 2, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: theme.space.xs },
  itemLabel: { ...type.labelStrong, flexShrink: 1, color: theme.color.onVideo },
  badge: { ...type.labelStrong, color: theme.color.onVideo, backgroundColor: theme.color.scrim, borderRadius: theme.radius.sm, paddingHorizontal: 4, overflow: 'hidden' },
  joint: {
    position: 'absolute', width: JOINT, height: JOINT, borderRadius: theme.radius.sm, zIndex: 6,
    backgroundColor: theme.color.white, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: theme.color.surface,
  },
  jointOn: { backgroundColor: theme.color.brand },
  beat: { position: 'absolute', top: 3, bottom: 3, width: 2, borderRadius: 1, backgroundColor: theme.color.onVideoMuted },
  addClip: { position: 'absolute', width: 36, height: 36, borderRadius: theme.radius.md, backgroundColor: theme.color.surfaceInverse, alignItems: 'center', justifyContent: 'center' },
  handle: { position: 'absolute', top: 0, bottom: 0, width: HANDLE, backgroundColor: theme.color.white, alignItems: 'center', justifyContent: 'center', zIndex: 4 },
  handleStart: { left: 0 },
  handleEnd: { right: 0 },
  grip: { width: 3, height: '45%', borderRadius: 2, backgroundColor: theme.color.onSurfaceInverse },
  effectBar: {
    position: 'absolute', top: 0, height: 13, paddingHorizontal: 4, justifyContent: 'center', overflow: 'hidden',
    backgroundColor: theme.color.warning, borderBottomLeftRadius: 3, borderBottomRightRadius: 3,
  },
  effectBarText: { fontSize: 9, fontWeight: '700', color: theme.color.black },
  keyframe: {
    position: 'absolute', bottom: 4, width: 8, height: 8, backgroundColor: theme.color.white,
    borderWidth: 1, borderColor: theme.color.black, transform: [{ rotate: '45deg' }],
  },
  playheadGrab: { position: 'absolute', top: 0, width: GRAB, alignItems: 'center', zIndex: 10, ...(Platform.OS === 'web' ? { cursor: 'ew-resize' } as any : null) },
  playhead: { position: 'absolute', top: 0, left: GRAB / 2 - 1, width: 2, backgroundColor: theme.color.white },
  // A larger handle on top, so the line is easy to grab with a thumb.
  playheadCap: {
    position: 'absolute', top: 0, left: GRAB / 2 - 8, width: 16, height: 20, borderRadius: 5, backgroundColor: theme.color.white,
    borderWidth: 1, borderColor: theme.color.black,
  },
});
