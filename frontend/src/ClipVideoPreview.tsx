import { useVideoPlayer, VideoView } from 'expo-video';
import { Image } from 'expo-image';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { theme } from '@/src/theme';

type Props = {
  uri?: string | null;
  posterUri?: string | null;
  height?: number;
  filter?: string;
  look?: string;
  title?: string;
  titleFont?: string;
  titlePosition?: string;
  titleColor?: string;
  titleSize?: string;
  brightness?: number;
  /** 'cover' fills the frame (cards); 'contain' shows the whole clip (review). */
  fit?: 'cover' | 'contain';
};

const cssFilters: Record<string, string> = {
  warm: 'sepia(0.16) saturate(1.12)',
  cool: 'hue-rotate(9deg) saturate(1.06)',
  mono: 'grayscale(1) contrast(1.04)',
  vivid: 'saturate(1.22) contrast(1.08)',
  vintage: 'sepia(0.24) saturate(0.8) contrast(0.92)',
  soft: 'saturate(0.92) contrast(0.92)',
  cinematic: 'contrast(1.08) saturate(0.9)',
  luxury: 'contrast(1.08) saturate(0.94)',
  editorial: 'contrast(1.06) saturate(0.86)',
  action: 'contrast(1.12) saturate(1.12)',
  fast_pace: 'contrast(1.08) saturate(1.12)',
  minimal: 'saturate(0.85)',
};

const nativeTint: Record<string, string> = {
  warm: theme.filterTint.warm,
  cool: theme.filterTint.cool,
  vintage: theme.filterTint.vintage,
  soft: theme.filterTint.soft,
  luxury: theme.filterTint.luxury,
};

const titleColors = theme.reelText;

export function ClipVideoPreview({
  uri, posterUri, height = 190, filter = 'original', look = 'original', title,
  titleFont = 'sans', titlePosition = 'bottom', titleColor = 'white', titleSize = 'medium',
  brightness = 0, fit = 'cover',
}: Props) {
  const player = useVideoPlayer(uri || null, (videoPlayer) => {
    videoPlayer.loop = true;
    videoPlayer.muted = true;
  });
  const activePresets = [filter !== 'original' ? filter : null, look !== 'original' ? look : null].filter(Boolean) as string[];
  const effectiveFilter = activePresets.map((preset) => preset.replace('_', ' ')).join(' · ');
  const brightnessFilter = `brightness(${Math.max(0.5, Math.min(1.5, 1 + brightness))})`;
  // Only add a CSS filter when it changes the picture: iOS Safari mis-sizes videos
  // that carry any CSS filter (even brightness(1)), which shrank the clip preview.
  const webFilter = [
    ...activePresets.map((preset) => cssFilters[preset]).filter(Boolean),
    brightness !== 0 ? brightnessFilter : '',
  ].filter(Boolean).join(' ');
  const tint = nativeTint[filter !== 'original' ? filter : look];
  const fontFamily = titleFont === 'serif' ? 'Georgia' : titleFont === 'mono' ? 'Courier New' : undefined;
  const fontSize = titleSize === 'large' ? 22 : titleSize === 'small' ? 14 : 18;

  return (
    <View style={[styles.frame, { height }]}>
      {uri ? (
        <VideoView
          player={player}
          style={[StyleSheet.absoluteFill, Platform.OS === 'web' && webFilter ? ({ filter: webFilter } as any) : null]}
          contentFit={fit}
          nativeControls
          playsInline
          // Keep playback inside the app; Safari's own fullscreen player drew clips at the wrong size.
          fullscreenOptions={{ enable: false }}
          allowsPictureInPicture={false}
        />
      ) : posterUri ? (
        <Image source={{ uri: posterUri }} style={StyleSheet.absoluteFill} contentFit={fit} />
      ) : (
        <View style={styles.empty}><Text style={styles.emptyText}>Clip preview unavailable</Text></View>
      )}
      {Platform.OS !== 'web' && tint ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} /> : null}
      {Platform.OS !== 'web' && brightness !== 0 ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: brightness > 0 ? theme.color.onVideo : theme.color.black, opacity: Math.min(0.5, Math.abs(brightness)) }]} /> : null}
      {!!title && (
        <View pointerEvents="none" style={[styles.titleWrap, titlePosition === 'top' ? styles.titleTop : titlePosition === 'center' ? styles.titleCenter : styles.titleBottom]}>
          <Text
            numberOfLines={2}
            style={[
              styles.title,
              { color: titleColors[titleColor] || theme.reelText.white, fontFamily, fontSize },
              titleColor === 'black' ? styles.darkTitle : null,
            ]}
          >
            {title}
          </Text>
        </View>
      )}
      {effectiveFilter !== 'original' && (
        <View pointerEvents="none" style={styles.filterBadge}>
          <Text style={styles.filterBadgeText}>{effectiveFilter.replace('_', ' ')}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', borderRadius: 12, overflow: 'hidden', backgroundColor: theme.color.black },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontFamily: theme.font.text, color: theme.color.onVideoMuted, fontSize: theme.size.base },
  filterBadge: { position: 'absolute', top: 9, left: 9, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: theme.color.scrim },
  filterBadgeText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.sm, textTransform: 'capitalize' },
  titleWrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  titleTop: { top: '14%' },
  titleCenter: { top: '43%' },
  titleBottom: { bottom: '14%' },
  // Reel title preview: mirrors the export renderer's content font, not app UI type.
  title: { maxWidth: '94%', overflow: 'hidden', textAlign: 'center', fontWeight: '800', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, color: theme.color.onVideo, backgroundColor: theme.color.scrimLight, textShadowColor: theme.color.scrimStrong, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  darkTitle: { backgroundColor: theme.color.onVideoMuted, textShadowColor: theme.color.transparent },
});
