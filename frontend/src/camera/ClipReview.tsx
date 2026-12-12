// Full-screen review shown right after a shot, like Instagram's camera: the clip
// loops at 9:16 (letterboxed, never cropped) and stays in view. The rating is one slim
// line (score, verdict, top tip) over a soft shade; tapping it opens the full scores.
// Playback always stays inline; Safari's own fullscreen player is disabled.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

import { WebClipVideo } from './WebClipVideo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { theme } from '@/src/theme';
import { useT } from '@/src/i18n';
import { fitAspect } from '@/src/layoutFit';
import { useContainerSize } from '@/src/useContainerSize';

export type ReviewStage = 'measuring' | 'device' | 'ai' | 'unavailable';
export type ReviewAction = 'keep' | 'edit' | 'retake' | null;

export type ClipReviewRating = {
  overall_score: number | null;
  blur_score?: number | null;
  exposure_score?: number | null;
  stability_score?: number | null;
  composition_score?: number | null;
  framing_score?: number | null;
  match_score?: number | null;
  recommendation?: 'keep' | 'retake_optional' | 'retake_required';
  tips?: string[];
  reason?: string;
};

type Props = {
  source: string;
  rating: ClipReviewRating | null;
  stage: ReviewStage;
  /** True while the AI framing check is still running (never blocks the buttons). */
  aiPending: boolean;
  saving: boolean;
  saveError: string | null;
  busyAction: ReviewAction;
  shotLabel: string;
  /** "Keep" while shots remain; "Finish & edit" on the last one. */
  keepLabel: string;
  onRetake: () => void;
  /** Accept this take and move to the next unfilmed shot (or finish). */
  onKeep: () => void;
  onEditClip: () => void;
  onRetrySave: () => void;
};

const scoreColor = (rating: ClipReviewRating | null) =>
  rating?.recommendation === 'retake_required' ? theme.color.error
    : rating?.recommendation === 'retake_optional' ? theme.color.warning : theme.color.success;

/** The take's score: pops in and counts up, so a good take feels like a win. */
function ScoreBadge({ score, color, small }: { score: number; color: string; small?: boolean }) {
  const target = Math.max(0, Math.min(100, Math.round(score)));
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);
  const pop = useRef(new Animated.Value(0.6)).current;
  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 120, useNativeDriver }).start();
    const from = shownRef.current;
    const started = Date.now();
    const duration = 650;
    const timer = setInterval(() => {
      const k = Math.min(1, (Date.now() - started) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      const value = Math.round(from + (target - from) * eased);
      shownRef.current = value;
      setShown(value);
      if (k >= 1) clearInterval(timer);
    }, 30);
    return () => clearInterval(timer);
  }, [target, pop]);
  return (
    <Animated.View style={[styles.scoreRing, small && styles.scoreRingSmall, { borderColor: color, transform: [{ scale: pop }] }]}
      accessibilityRole="text" accessibilityLabel={`Score ${target} out of 100`} testID="clip-review-score">
      <View style={[styles.scoreInner, small && styles.scoreInnerSmall, { backgroundColor: color }]}>
        <Text style={[styles.scoreText, small && styles.scoreTextSmall]}>{shown}</Text>
      </View>
    </Animated.View>
  );
}

export function ClipReview({
  source, rating, stage, aiPending, saving, saveError, busyAction, shotLabel, keepLabel,
  onRetake, onKeep, onEditClip, onRetrySave,
}: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  // Size from this view, not the window: on wide web screens the app is a 560px column.
  const [container, onLayout] = useContainerSize();
  // Browsers only autoplay muted video; on the phone app the clip plays with sound.
  const [muted, setMuted] = useState(Platform.OS === 'web');
  const [paused, setPaused] = useState(false);
  // The rating starts as one slim line so the take stays visible; tap it for the details.
  const [expanded, setExpanded] = useState(false);
  // Web plays the take with its own player (WebClipVideo); native uses expo-video.
  const player = useVideoPlayer(Platform.OS === 'web' ? null : source, (videoPlayer) => {
    videoPlayer.loop = true;
    videoPlayer.muted = Platform.OS === 'web';
    videoPlayer.play();
  });
  useEffect(() => { if (Platform.OS !== 'web') player.muted = muted; }, [player, muted]);

  // The largest 9:16 frame that fits the review area.
  const frame = fitAspect(container.width, container.height, 9 / 16);

  const togglePlay = () => {
    if (Platform.OS !== 'web') { if (paused) player.play(); else player.pause(); }
    setPaused(!paused);
  };

  const title = stage === 'measuring' ? t('rating_pending')
    : !rating || stage === 'unavailable' ? t('clip_saved')
      : rating.recommendation === 'keep' ? t('great_shot')
        : rating.recommendation === 'retake_optional' ? t('retake_suggested') : t('retake_required');
  const subtitle = saveError ? saveError
    : stage === 'unavailable' ? t('rating_unavailable')
      : aiPending ? t('ai_checking_framing')
        : stage === 'device' ? t('ai_review_unavailable')
          : rating?.reason || '';
  const tips = (rating?.tips || []).slice(0, 2);
  const busy = busyAction !== null;
  const hasScores = stage !== 'measuring' && stage !== 'unavailable' && !!rating;
  // Collapsed: the top tip (or the status line) under the verdict. Errors always show.
  const summary = saveError ? saveError : (!aiPending && tips[0]) ? `💡 ${tips[0]}` : subtitle;
  const canExpand = hasScores || tips.length > 0;

  return (
    <View style={styles.root} testID="clip-review" onLayout={onLayout}>
      <Pressable
        onPress={togglePlay}
        accessibilityRole="button"
        accessibilityLabel={paused ? t('play') : t('pause')}
        style={[styles.frame, frame]}
        testID="clip-review-frame"
      >
        {Platform.OS === 'web' ? (
          <WebClipVideo uri={source} muted={muted} paused={paused} />
        ) : (
          <VideoView
            player={player}
            style={styles.video}
            contentFit="contain"
            nativeControls={false}
            playsInline
            fullscreenOptions={{ enable: false }}
            allowsPictureInPicture={false}
          />
        )}
        {paused && (
          <View pointerEvents="none" style={styles.pausedIcon}>
            <Ionicons name="play" size={44} color={theme.color.onVideo} />
          </View>
        )}
      </Pressable>

      <View style={[styles.topBar, { top: insets.top + 10 }]} pointerEvents="box-none">
        <View style={styles.pill}><Text style={styles.pillText}>{shotLabel}</Text></View>
        <Pressable
          onPress={() => setMuted((value) => !value)}
          style={styles.roundButton}
          accessibilityRole="button"
          accessibilityLabel={muted ? t('sound_on') : t('sound_off')}
          testID="clip-review-mute"
        >
          <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={20} color={theme.color.onVideo} />
        </Pressable>
      </View>

      <LinearGradient
        colors={[theme.color.transparent, theme.color.scrim, theme.color.scrimStrong]}
        style={[styles.shade, { height: (expanded ? 380 : 230) + insets.bottom }]}
        pointerEvents="none"
      />
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]} pointerEvents="box-none">
        <Pressable
          onPress={() => canExpand && setExpanded((value) => !value)}
          disabled={!canExpand}
          style={[styles.card, expanded && styles.cardOpen]}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={expanded ? t('review_hide_details') : t('review_details')}
          testID="clip-review-rating"
        >
          <View style={styles.headerRow}>
            {stage === 'measuring' || rating?.overall_score == null ? (
              <View style={[styles.badge, styles.badgeEmpty]}>
                {stage === 'measuring' ? <ActivityIndicator color={theme.color.onVideo} /> : <Ionicons name="eye-outline" size={20} color={theme.color.onVideo} />}
              </View>
            ) : (
              <ScoreBadge score={rating.overall_score} color={scoreColor(rating)} small />
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>{title}</Text>
              {!!(expanded ? subtitle : summary) && (
                <View style={styles.subtitleRow}>
                  {aiPending && !saveError && <ActivityIndicator size="small" color={theme.color.onVideoMuted} />}
                  <Text
                    style={[styles.subtitle, !expanded && !saveError && !aiPending && tips[0] ? styles.tipLine : null, saveError ? styles.errorText : null]}
                    numberOfLines={expanded ? 2 : 1}
                  >
                    {expanded ? subtitle : summary}
                  </Text>
                </View>
              )}
            </View>
            {canExpand && (
              <Ionicons name={expanded ? 'chevron-down' : 'chevron-up'} size={18} color={theme.color.onVideoMuted} />
            )}
          </View>

          {expanded && hasScores && rating && (
            <View style={styles.meters}>
              <Meter index={0} label={t('sharpness')} value={rating.blur_score} />
              <Meter index={1} label={t('exposure')} value={rating.exposure_score} />
              <Meter index={2} label={t('stability')} value={rating.stability_score} />
              <Meter index={3} label={t('framing')} value={rating.framing_score ?? rating.composition_score} pending={aiPending} />
              <Meter index={4} label={t('shot_match')} value={rating.match_score} pending={aiPending} />
            </View>
          )}
          {expanded && tips.map((tip, index) => (
            <Text key={`${index}-${tip}`} style={styles.tip} numberOfLines={2}>💡 {tip}</Text>
          ))}
          {!!saveError && (
            <Pressable onPress={onRetrySave} style={styles.retrySave} testID="clip-review-retry-save">
              <Ionicons name="refresh" size={14} color={theme.color.onVideo} />
              <Text style={styles.retrySaveText}>{t('sync_try_again')}</Text>
            </Pressable>
          )}
        </Pressable>

        <View style={styles.actions}>
          <ActionButton label={t('retake')} icon="refresh" onPress={onRetake} disabled={busy} busy={busyAction === 'retake'} testID="camera-retake" />
          <ActionButton label={keepLabel} icon="checkmark" primary onPress={onKeep} disabled={busy || !!saveError} busy={busyAction === 'keep'} testID="camera-keep" />
        </View>
        <Pressable
          onPress={onEditClip}
          disabled={busy || !!saveError}
          style={[styles.editLink, (busy || !!saveError) && busyAction !== 'edit' && styles.actionDisabled]}
          accessibilityRole="link"
          testID="camera-edit-clip"
        >
          {busyAction === 'edit' && <ActivityIndicator size="small" color={theme.color.onVideo} />}
          <Text style={styles.editLinkText}>{t('edit_this_clip')}</Text>
        </Pressable>
        {saving && busy && busyAction !== 'retake' && <Text style={styles.savingNote}>{t('saving_clip')}</Text>}
      </View>
    </View>
  );
}

function Meter({ label, value, pending, index = 0 }: { label: string; value?: number | null; pending?: boolean; index?: number }) {
  const known = typeof value === 'number';
  const shown = known ? Math.max(0, Math.min(100, value)) : 0;
  // The bar grows to its value, one meter after another.
  const grow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(grow, { toValue: shown, duration: 520, delay: 90 * index, useNativeDriver: false }).start();
  }, [shown, index, grow]);
  const width = grow.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] });
  return (
    <View style={styles.meter}>
      <Text style={styles.meterLabel} numberOfLines={1}>{label}</Text>
      <Text style={styles.meterValue}>{known ? Math.round(shown) : pending ? '…' : '–'}</Text>
      <View style={styles.meterTrack}><Animated.View style={[styles.meterFill, { width }]} /></View>
    </View>
  );
}

function ActionButton({ label, icon, onPress, disabled, busy, primary, testID }: {
  label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void;
  disabled?: boolean; busy?: boolean; primary?: boolean; testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.action, primary && styles.actionPrimary, disabled && !busy && styles.actionDisabled]}
      accessibilityRole="button"
      accessibilityState={{ disabled, busy }}
      testID={testID}
    >
      {busy ? <ActivityIndicator color={theme.color.onVideo} size="small" /> : <Ionicons name={icon} size={16} color={theme.color.onVideo} />}
      <Text style={styles.actionText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, zIndex: 20, backgroundColor: theme.color.black },
  frame: { position: 'absolute', backgroundColor: theme.color.black, overflow: 'hidden' },
  video: { width: '100%', height: '100%' },
  pausedIcon: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.scrimLight },
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: theme.radius.pill, backgroundColor: theme.color.scrim },
  pillText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.sm },
  roundButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.scrim },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, gap: 10 },
  card: { borderRadius: theme.radius.lg, paddingVertical: 8, paddingHorizontal: 10, gap: 10 },
  cardOpen: { padding: 12, backgroundColor: theme.color.glass },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  scoreRing: { width: 64, height: 64, borderRadius: 32, borderWidth: 3, padding: 4, alignItems: 'center', justifyContent: 'center' },
  scoreInner: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  scoreText: { fontFamily: theme.font.display, color: theme.color.onVideo, fontSize: theme.size.xl },
  scoreRingSmall: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, padding: 3 },
  scoreInnerSmall: { width: 38, height: 38, borderRadius: 19 },
  scoreTextSmall: { fontSize: theme.size.lg },
  badge: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  badgeEmpty: { backgroundColor: theme.color.glassBorder },
  title: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.lg },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  subtitle: { fontFamily: theme.font.text, flex: 1, color: theme.color.onVideoMuted, fontSize: theme.size.sm },
  tipLine: { color: theme.color.onVideo },
  errorText: { color: theme.color.onBrandTint },
  meters: { flexDirection: 'row', gap: 8 },
  meter: { flex: 1, minWidth: 0 },
  meterLabel: { fontFamily: theme.font.textBold, color: theme.color.onVideoMuted, fontSize: theme.size.sm },
  meterValue: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.base, marginTop: 1 },
  meterTrack: { height: 3, borderRadius: 2, backgroundColor: theme.color.glassBorder, marginTop: 4, overflow: 'hidden' },
  meterFill: { height: '100%', backgroundColor: theme.color.brand },
  tip: { fontFamily: theme.font.text, color: theme.color.onVideo, fontSize: theme.size.base, lineHeight: 18 },
  retrySave: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: theme.radius.pill, backgroundColor: theme.color.error },
  retrySaveText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.sm },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, height: 48, borderRadius: theme.radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10, backgroundColor: theme.color.glassBorder, borderWidth: 1, borderColor: theme.color.glassStrong },
  actionPrimary: { flex: 1.3, backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  actionDisabled: { opacity: 0.5 },
  actionText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.base, flexShrink: 1 },
  editLink: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 4 },
  editLinkText: { fontFamily: theme.font.textBold, color: theme.color.onVideoMuted, fontSize: theme.size.base, textDecorationLine: 'underline' },
  savingNote: { fontFamily: theme.font.text, color: theme.color.onVideoMuted, fontSize: theme.size.sm, textAlign: 'center' },
});
