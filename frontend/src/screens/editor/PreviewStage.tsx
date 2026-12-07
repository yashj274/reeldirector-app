import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { VideoView, type VideoPlayer } from 'expo-video';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';

import { activeAt, getTrack, mainItems, TEXT_PLACEHOLDER } from '@/src/editor/editDoc';
import { expoFontFamily } from '@/src/editor/fonts';
import { presetCss } from '@/src/editor/looks';
import { animationSpans, textFrameAt } from '@/src/editor/textAnim';
import { transitionKeyframes, WHIP_BLUR } from '@/src/editor/transitions';
import type { EditProject, ImageItem, TextItem, VideoItem } from '@/src/editor/types';
import { theme, type } from '@/src/theme';
import { ReelText } from './ReelText';

const ASPECTS: Record<string, number> = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9 };
const SINGLE_WEIGHT_FONTS = ['bebas', 'anton', 'archivo-black', 'dm-serif', 'marker', 'fraunces', 'playfair', 'caveat'];
const IS_WEB = Platform.OS === 'web';
/** Dragged text snaps to the frame's centre lines within this many percent. */
const SNAP = 2;

type Props = {
  doc: EditProject;
  width: number; // space available
  height: number;
  player: VideoPlayer;
  activeItem: VideoItem | null;
  clipFor: (item: VideoItem) => { video_url?: string | null; frame_url?: string | null } | undefined;
  time: number;
  position: Animated.Value; // timeline seconds, every frame
  playing: boolean;
  waiting: boolean;
  fontsLoaded: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void; // a tap on text: select it and open its tools
  onDragSelect: (id: string) => void; // a drag started on text that was not selected
  onMoveText: (id: string, x: number, y: number) => void;
  onMoveStart: () => void;
  onTogglePlay: () => void;
};

/** Combined CSS filter of a clip on the web: its own filter, the reel's look, then brightness. */
export function clipCss(item: VideoItem | null, doc: EditProject) {
  const look = doc.meta?.look || 'original';
  return [
    presetCss(item?.filter?.presetId, item?.filter?.intensity ?? 1),
    presetCss(look, doc.meta?.lookIntensity ?? 1),
    item?.brightness ? `brightness(${1 + item.brightness})` : '',
  ].filter(Boolean).join(' ');
}

/** Native stand-in for the web filters: a translucent tint, faded by the filter strength. */
export function clipTint(item: VideoItem | null, doc: EditProject) {
  const clipFilter = item?.filter?.presetId || 'original';
  if (clipFilter !== 'original') return { color: theme.filterTint[clipFilter], opacity: item?.filter?.intensity ?? 1 };
  const look = doc.meta?.look || 'original';
  return { color: theme.filterTint[look], opacity: doc.meta?.lookIntensity ?? 1 };
}

export function PreviewStage(props: Props) {
  const { doc, width, height, player, activeItem, clipFor, time, position, playing, waiting, fontsLoaded, selectedId } = props;
  const ratio = ASPECTS[doc.aspect] || 9 / 16;
  const mediaWidth = Math.max(1, Math.min(width, height * ratio));
  const mediaHeight = Math.max(1, Math.min(height, width / ratio));
  const shortSide = Math.min(mediaWidth, mediaHeight);
  const brightness = activeItem?.brightness || 0;
  const clip = activeItem ? clipFor(activeItem) : undefined;
  const webFilter = clipCss(activeItem, doc);
  const tint = clipTint(activeItem, doc);
  const [guides, setGuides] = useState({ x: false, y: false });

  // Transitions: the clip layer moves, scales, fades and blurs with the playhead, frame by frame.
  const main = mainItems(doc);
  const transitionKey = main.map((item) => `${item.start}|${item.duration}|${item.transitionIn?.type}|${(item.transitionIn as any)?.duration}`).join(';');
  const motion = useMemo(() => {
    const frames = transitionKeyframes(main);
    if (!frames) return null;
    const along = (output: number[]) => position.interpolate({ inputRange: frames.input, outputRange: output, extrapolate: 'clamp' });
    const blurs = frames.blur.some((value) => value > 0);
    return {
      opacity: along(frames.opacity),
      translateX: along(frames.dx.map((value) => value * mediaWidth)),
      scale: along(frames.scale),
      // Web only: CSS blur is a gaussian with this standard deviation, like the export's gblur.
      filter: IS_WEB && blurs ? along(frames.blur.map((value) => value / WHIP_BLUR)).interpolate({
        inputRange: [0, 1], outputRange: ['blur(0px)', `blur(${(WHIP_BLUR * mediaWidth).toFixed(2)}px)`],
      }) : undefined,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transitionKey, position, mediaWidth]);

  // Text animations need the exact time while they run; `time` only updates ten times a second.
  const texts = getTrack(doc, 'text').items as TextItem[];
  const [fineTime, setFineTime] = useState<number | null>(null);
  const windows = useMemo(() => texts.flatMap((item) => {
    const spans = animationSpans(item);
    return [
      ...(spans.in ? [[item.start, item.start + spans.in]] : []),
      ...(spans.out ? [[item.start + item.duration - spans.out, item.start + item.duration]] : []),
    ];
  }), [texts]);
  const windowsRef = useRef(windows);
  windowsRef.current = windows;
  useEffect(() => {
    const id = position.addListener(({ value }) => {
      const animating = windowsRef.current.some(([from, to]) => value >= from - 0.02 && value <= to + 0.02);
      setFineTime((current) => (animating ? value : current === null ? current : null));
    });
    return () => position.removeListener(id);
  }, [position]);
  const textTime = fineTime ?? time;

  const broll = activeAt(getTrack(doc, 'overlay').items as ImageItem[], time);
  // While playing every text shows exactly as exported; when paused the selected one stays visible for editing.
  const shownTexts = texts.filter((item) => (!playing && item.id === selectedId) || (textTime >= item.start && textTime < item.start + item.duration));

  return (
    <View style={[styles.stage, { width, height }]}>
      <Pressable onPress={props.onTogglePlay} style={[styles.media, { width: mediaWidth, height: mediaHeight }]} accessibilityLabel={playing ? 'Pause preview' : 'Play preview'}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, motion ? {
            opacity: motion.opacity, transform: [{ translateX: motion.translateX }, { scale: motion.scale }],
            ...(motion.filter ? { filter: motion.filter } as any : null),
          } : null]}
        >
          {clip?.frame_url ? <Image source={{ uri: clip.frame_url }} style={[StyleSheet.absoluteFill, IS_WEB && webFilter ? ({ filter: webFilter } as any) : null]} contentFit={doc.meta?.fitMode === 'fit' ? 'contain' : 'cover'} /> : null}
          {clip?.video_url ? (
            <VideoView
              player={player}
              style={[styles.video, IS_WEB && webFilter ? ({ filter: webFilter } as any) : null]}
              contentFit={doc.meta?.fitMode === 'fit' ? 'contain' : 'cover'}
              nativeControls={false}
              playsInline
              fullscreenOptions={{ enable: false }}
              pointerEvents="none"
            />
          ) : (
            <View style={styles.empty}>
              <Ionicons name="videocam-outline" size={36} color={theme.color.onSurface3} />
              <Text style={styles.emptyText}>{activeItem ? 'This clip is not available' : 'Add a clip to start your reel'}</Text>
            </View>
          )}
          {!IS_WEB && tint.color ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint.color, opacity: tint.opacity }]} /> : null}
          {!IS_WEB && brightness ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: brightness > 0 ? theme.color.white : theme.color.black, opacity: Math.min(0.5, Math.abs(brightness)) }]} />
          ) : null}
        </Animated.View>
        {broll.map((item) => item.signed_url ? (
          <Image key={item.id} source={{ uri: item.signed_url }} contentFit="cover" pointerEvents="none" style={{
            position: 'absolute',
            left: `${Math.max(0, (item.frame?.x ?? 70) - (item.frame?.width ?? 38) / 2)}%`,
            top: `${Math.max(0, (item.frame?.y ?? 72) - (item.frame?.height ?? 30) / 2)}%`,
            width: `${item.frame?.width ?? 38}%`, height: `${item.frame?.height ?? 30}%`,
            borderRadius: (item.frame?.radius ?? 18) * mediaWidth / 1080,
            borderWidth: Math.max(1, mediaWidth * 0.004), borderColor: theme.color.white,
          }} />
        ) : null)}
        {guides.x ? <View pointerEvents="none" style={[styles.guide, styles.guideVertical]} /> : null}
        {guides.y ? <View pointerEvents="none" style={[styles.guide, styles.guideHorizontal]} /> : null}
        {shownTexts.map((item) => {
          const selected = item.id === selectedId;
          const inTime = textTime >= item.start && textTime < item.start + item.duration;
          // A new item starts empty: show a faint placeholder while it is selected so it can be seen and moved.
          const placeholder = !item.text.trim();
          if (placeholder && !selected) return null;
          const frame = selected && !playing
            ? { visible: true, opacity: placeholder ? 0.55 : 1, scale: 1, dy: 0, text: placeholder ? TEXT_PLACEHOLDER : item.text }
            : textFrameAt(item, textTime);
          return (
            <TextOverlay
              key={item.id} item={item} mediaWidth={mediaWidth} mediaHeight={mediaHeight} shortSide={shortSide}
              frame={frame}
              fontFamily={fontsLoaded ? expoFontFamily(item.fontId, SINGLE_WEIGHT_FONTS.includes(item.fontId) ? 400 : item.weight) : undefined}
              selected={selected}
              dimmed={!inTime}
              onSelect={() => props.onSelect(item.id)}
              onDragSelect={() => props.onDragSelect(item.id)}
              onMove={(x, y, snapped) => { setGuides(snapped); props.onMoveText(item.id, x, y); }}
              onMoveStart={props.onMoveStart}
              onMoveEnd={() => setGuides({ x: false, y: false })}
            />
          );
        })}
        {waiting ? (
          <View pointerEvents="none" style={styles.spinner} accessibilityLabel="Loading the next clip" accessibilityLiveRegion="polite">
            <ActivityIndicator color={theme.color.white} />
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

function TextOverlay({ item, mediaWidth, mediaHeight, shortSide, frame, fontFamily, selected, dimmed, onSelect, onDragSelect, onMove, onMoveStart, onMoveEnd }: {
  item: TextItem; mediaWidth: number; mediaHeight: number; shortSide: number; frame: ReturnType<typeof textFrameAt>; fontFamily?: string;
  selected: boolean; dimmed: boolean; onSelect: () => void; onDragSelect: () => void;
  onMove: (x: number, y: number, snapped: { x: boolean; y: boolean }) => void; onMoveStart: () => void; onMoveEnd: () => void;
}) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const live = useRef({ item, mediaWidth, mediaHeight, selected, box, onSelect, onDragSelect, onMove, onMoveStart, onMoveEnd });
  live.current = { item, mediaWidth, mediaHeight, selected, box, onSelect, onDragSelect, onMove, onMoveStart, onMoveEnd };
  const origin = useRef({ x: 50, y: 50 });
  const moved = useRef(false);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 3 || Math.abs(gesture.dy) > 3,
    onPanResponderGrant: () => {
      origin.current = { x: live.current.item.x, y: live.current.item.y };
      moved.current = false;
    },
    onPanResponderMove: (_event, gesture) => {
      const current = live.current;
      if (!moved.current) {
        if (Math.abs(gesture.dx) < 4 && Math.abs(gesture.dy) < 4) return;
        moved.current = true;
        if (!current.selected) current.onDragSelect();
        current.onMoveStart();
      }
      // The stored centre keeps the whole text inside the frame, as the export draws it there.
      const halfW = current.box.width / 2 / current.mediaWidth * 100;
      const halfH = current.box.height / 2 / current.mediaHeight * 100;
      let x = origin.current.x + gesture.dx / current.mediaWidth * 100;
      let y = origin.current.y + gesture.dy / current.mediaHeight * 100;
      const snapped = { x: Math.abs(x - 50) < SNAP, y: Math.abs(y - 50) < SNAP };
      if (snapped.x) x = 50;
      if (snapped.y) y = 50;
      x = Math.max(Math.min(50, halfW), Math.min(Math.max(50, 100 - halfW), x));
      y = Math.max(Math.min(50, halfH), Math.min(Math.max(50, 100 - halfH), y));
      current.onMove(Math.round(x * 10) / 10, Math.round(y * 10) / 10, snapped);
    },
    onPanResponderRelease: () => {
      if (moved.current) live.current.onMoveEnd();
      else live.current.onSelect();
    },
    onPanResponderTerminate: () => live.current.onMoveEnd(),
    onPanResponderTerminationRequest: () => false,
  }), []);

  const fontSize = Math.max(8, item.size / 100 * shortSide);
  const left = Math.max(0, Math.min(mediaWidth - box.width, item.x / 100 * mediaWidth - box.width / 2));
  const top = Math.max(0, Math.min(mediaHeight - box.height, item.y / 100 * mediaHeight - box.height / 2));

  return (
    <View
      {...pan.panHandlers}
      // On web the browser's click still bubbles to the play/pause layer after the pan responder handled the tap.
      {...(IS_WEB ? { onClick: (event: { stopPropagation: () => void }) => event.stopPropagation() } : null)}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (Math.abs(width - box.width) > 1 || Math.abs(height - box.height) > 1) setBox({ width, height });
      }}
      style={[
        styles.textBox,
        { left, top, maxWidth: mediaWidth * (item.maxWidth || 92) / 100, opacity: box.width ? (dimmed ? 0.45 : 1) * frame.opacity : 0 },
        { transform: [{ translateY: frame.dy * mediaHeight }, { scale: frame.scale }] },
        selected && styles.textSelected,
      ]}
      accessibilityRole="button"
      accessibilityLabel={selected ? `Text “${item.text}”. Drag to move it.` : `Text “${item.text}”. Tap to edit, drag to move.`}
    >
      <ReelText item={item} text={frame.text} fontSize={fontSize} frameWidth={mediaWidth} fontFamily={fontFamily} lines={item.role === 'caption' ? 3 : 2} />
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.black },
  media: { overflow: 'hidden', backgroundColor: theme.color.black, borderRadius: theme.radius.sm },
  // On web the style goes straight onto <video>, a replaced element: left/right/top/bottom alone leave it at its
  // natural size (a 1080x1920 clip overflowed the stage and looked zoomed in), so give it an explicit size.
  video: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.space.md, padding: theme.space.lg },
  emptyText: { ...type.label, textAlign: 'center' },
  textBox: { position: 'absolute', padding: 2, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.color.transparent },
  textSelected: { borderColor: theme.color.onVideo, borderStyle: 'dashed' },
  guide: { position: 'absolute', backgroundColor: theme.color.brand, opacity: 0.9 },
  guideVertical: { left: '50%', top: 0, bottom: 0, width: 1 },
  guideHorizontal: { top: '50%', left: 0, right: 0, height: 1 },
  spinner: {
    position: 'absolute', alignSelf: 'center', top: '50%', marginTop: -22, width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.scrim,
  },
});
