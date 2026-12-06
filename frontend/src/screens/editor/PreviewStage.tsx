import { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { VideoView, type VideoPlayer } from 'expo-video';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';

import { activeAt, getTrack } from '@/src/editor/editDoc';
import { expoFontFamily } from '@/src/editor/fonts';
import { CSS_FILTERS } from '@/src/editor/looks';
import type { EditProject, ImageItem, TextItem, VideoItem } from '@/src/editor/types';
import { theme, type } from '@/src/theme';

const ASPECTS: Record<string, number> = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9 };
const SINGLE_WEIGHT_FONTS = ['bebas', 'anton', 'archivo-black', 'dm-serif', 'marker', 'fraunces', 'playfair', 'caveat'];

type Props = {
  doc: EditProject;
  width: number; // space available
  height: number;
  player: VideoPlayer;
  activeItem: VideoItem | null;
  clipFor: (item: VideoItem) => { video_url?: string | null; frame_url?: string | null } | undefined;
  time: number;
  playing: boolean;
  fontsLoaded: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onMoveText: (id: string, x: number, y: number) => void;
  onMoveStart: () => void;
  onTogglePlay: () => void;
};

export function PreviewStage(props: Props) {
  const { doc, width, height, player, activeItem, clipFor, time, playing, fontsLoaded, selectedId } = props;
  const ratio = ASPECTS[doc.aspect] || 9 / 16;
  const mediaWidth = Math.max(1, Math.min(width, height * ratio));
  const mediaHeight = Math.max(1, Math.min(height, width / ratio));
  const shortSide = Math.min(mediaWidth, mediaHeight);
  const look = doc.meta?.look || 'original';
  const clipFilter = activeItem?.filter?.presetId || 'original';
  const brightness = activeItem?.brightness || 0;
  const clip = activeItem ? clipFor(activeItem) : undefined;
  const webFilter = [CSS_FILTERS[clipFilter], CSS_FILTERS[look], brightness ? `brightness(${1 + brightness})` : null].filter(Boolean).join(' ');
  const tint = theme.filterTint[clipFilter !== 'original' ? clipFilter : look];

  const broll = activeAt(getTrack(doc, 'overlay').items as ImageItem[], time);
  const texts = (getTrack(doc, 'text').items as TextItem[]).filter((item) => item.id === selectedId || (time >= item.start && time < item.start + item.duration));

  return (
    <View style={[styles.stage, { width, height }]}>
      <Pressable onPress={props.onTogglePlay} style={[styles.media, { width: mediaWidth, height: mediaHeight }]} accessibilityLabel={playing ? 'Pause preview' : 'Play preview'}>
        {clip?.frame_url ? <Image source={{ uri: clip.frame_url }} style={StyleSheet.absoluteFill} contentFit={doc.meta?.fitMode === 'fit' ? 'contain' : 'cover'} /> : null}
        {clip?.video_url ? (
          <VideoView
            player={player}
            style={[StyleSheet.absoluteFill, Platform.OS === 'web' && webFilter ? ({ filter: webFilter } as any) : null]}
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
        {Platform.OS !== 'web' && tint ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} /> : null}
        {Platform.OS !== 'web' && brightness ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: brightness > 0 ? theme.color.white : theme.color.black, opacity: Math.min(0.5, Math.abs(brightness)) }]} />
        ) : null}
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
        {texts.map((item) => (
          <TextOverlay
            key={item.id} item={item} mediaWidth={mediaWidth} mediaHeight={mediaHeight} shortSide={shortSide}
            progress={playing ? Math.max(0, Math.min(1, (time - item.start) / 0.45)) : 1}
            fontFamily={fontsLoaded ? expoFontFamily(item.fontId, SINGLE_WEIGHT_FONTS.includes(item.fontId) ? 400 : item.weight) : undefined}
            selected={item.id === selectedId}
            dimmed={!(time >= item.start && time < item.start + item.duration)}
            onSelect={() => props.onSelect(item.id)}
            onMove={(x, y) => props.onMoveText(item.id, x, y)}
            onMoveStart={props.onMoveStart}
          />
        ))}
      </Pressable>
    </View>
  );
}

function TextOverlay({ item, mediaWidth, mediaHeight, shortSide, progress, fontFamily, selected, dimmed, onSelect, onMove, onMoveStart }: {
  item: TextItem; mediaWidth: number; mediaHeight: number; shortSide: number; progress: number; fontFamily?: string;
  selected: boolean; dimmed: boolean; onSelect: () => void; onMove: (x: number, y: number) => void; onMoveStart: () => void;
}) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const live = useRef({ item, mediaWidth, mediaHeight, selected, onSelect, onMove, onMoveStart });
  live.current = { item, mediaWidth, mediaHeight, selected, onSelect, onMove, onMoveStart };
  const origin = useRef({ x: 50, y: 50 });
  const moved = useRef(false);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_event, gesture) => live.current.selected && (Math.abs(gesture.dx) > 3 || Math.abs(gesture.dy) > 3),
    onPanResponderGrant: () => {
      origin.current = { x: live.current.item.x, y: live.current.item.y };
      moved.current = false;
    },
    onPanResponderMove: (_event, gesture) => {
      if (!live.current.selected) return;
      if (!moved.current) { moved.current = true; live.current.onMoveStart(); }
      const x = Math.max(0, Math.min(100, origin.current.x + gesture.dx / live.current.mediaWidth * 100));
      const y = Math.max(0, Math.min(100, origin.current.y + gesture.dy / live.current.mediaHeight * 100));
      live.current.onMove(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
    },
    onPanResponderRelease: () => { if (!moved.current) live.current.onSelect(); },
    onPanResponderTerminationRequest: () => false,
  }), []);

  const isCaption = item.role === 'caption';
  const fontSize = Math.max(8, item.size / 100 * shortSide);
  const animation = item.animationIn || 'none';
  const animated = animation === 'fade' ? { opacity: progress }
    : animation === 'pop' ? { opacity: progress, transform: [{ scale: 0.65 + progress * 0.35 }] }
      : animation === 'slide-up' ? { opacity: progress, transform: [{ translateY: 18 * (1 - progress) }] } : {};
  const words = item.text.split(/\s+/);
  const shown = animation === 'typewriter' ? item.text.slice(0, Math.ceil(item.text.length * progress))
    : animation === 'word-by-word' ? words.slice(0, Math.ceil(words.length * progress)).join(' ') : item.text;
  const dark = item.color.toLowerCase() === theme.reelText.black.toLowerCase();
  const left = Math.max(0, Math.min(mediaWidth - box.width, item.x / 100 * mediaWidth - box.width / 2));
  const top = Math.max(0, Math.min(mediaHeight - box.height, item.y / 100 * mediaHeight - box.height / 2));

  return (
    <View
      {...pan.panHandlers}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (Math.abs(width - box.width) > 1 || Math.abs(height - box.height) > 1) setBox({ width, height });
      }}
      style={[styles.textBox, { left, top, maxWidth: mediaWidth * (item.maxWidth || 92) / 100, opacity: box.width ? (dimmed ? 0.45 : 1) : 0 }, selected && styles.textSelected]}
      accessibilityRole="button"
      accessibilityLabel={selected ? `Text “${item.text}”. Drag to move it.` : `Select text “${item.text}”`}
    >
      <Text
        numberOfLines={3}
        style={[
          styles.text,
          isCaption ? styles.captionLook : styles.titleLook,
          dark && styles.darkText,
          { color: item.color, fontSize, lineHeight: fontSize * 1.2, fontFamily },
          animated,
        ]}
      >{shown}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.black },
  media: { overflow: 'hidden', backgroundColor: theme.color.black, borderRadius: theme.radius.sm },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.space.md, padding: theme.space.lg },
  emptyText: { ...type.label, textAlign: 'center' },
  textBox: { position: 'absolute', padding: 2, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.color.transparent },
  textSelected: { borderColor: theme.color.onVideo, borderStyle: 'dashed' },
  text: { textAlign: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: theme.radius.sm, overflow: 'hidden' },
  titleLook: { backgroundColor: theme.color.scrimLight, textShadowColor: theme.color.scrimStrong, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  captionLook: { backgroundColor: theme.color.scrimStrong },
  darkText: { backgroundColor: theme.color.onVideoMuted, textShadowColor: theme.color.transparent },
});
