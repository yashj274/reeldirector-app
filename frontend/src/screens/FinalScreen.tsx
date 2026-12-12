import { useLocalSearchParams, useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library';
import { File, Paths } from 'expo-file-system';

import { api } from '@/src/api';
import { FadeUp, PressScale } from '@/src/motion';
import { Premiere } from '@/src/Premiere';
import { theme, type } from '@/src/theme';
import { showAlert } from '@/src/dialog';
import { useT } from '@/src/i18n';
import { useGoBack } from '@/src/useGoBack';
import { canShareVideoFiles, prefetchVideoForShare, shareVideoFile } from '@/src/shareVideo';
import { useContainerSize } from '@/src/useContainerSize';

const STYLES = ['cinematic', 'luxury', 'minimal', 'action', 'editorial', 'warm', 'fast_pace'];
const RATIOS = [
  { id: '9:16', label: 'Instagram / TikTok · 9:16', icon: 'logo-instagram' as const },
  { id: '9:16-yt', label: 'YouTube Shorts · 9:16', icon: 'logo-youtube' as const },
  { id: '1:1', label: 'Square · 1:1', icon: 'square-outline' as const },
  { id: '16:9', label: 'Landscape · 16:9', icon: 'tv-outline' as const },
];

export default function FinalPlayer() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack({ pathname: '/project/[id]', params: { id: id || '' } });
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // Width comes from the screen's own container: on wide web screens the app is a 560px column.
  const [container, onContainerLayout] = useContainerSize({ width: Math.min(windowWidth, 560), height: windowHeight });
  const [project, setProject] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [fs, setFs] = useState(false);
  const [showFormats, setShowFormats] = useState(false);
  const [showEditAgain, setShowEditAgain] = useState(false);

  useEffect(() => {
    if (!id) return;
    api.getProject(id).then((p) => {
      // If no export yet, render one automatically
      if (!p.export) {
        api.export(id).then((exp) => {
          setProject({ ...p, export: exp });
          setLoading(false);
        }).catch((e) => { setLoadError(e.message || 'Could not render your video.'); setLoading(false); });
      } else {
        setProject(p); setLoading(false);
      }
    }).catch((e) => { setLoadError(e.message || 'Could not load this project.'); setLoading(false); });
  }, [id]);

  const url = project?.export?.url;
  const player = useVideoPlayer(url || null, (p) => {
    p.loop = true;
    p.muted = false;
  });

  useEffect(() => {
    if (url) player.play();
  }, [url, player]);

  const rebuild = async (opts: { editing_style?: string; aspect_ratio?: string } = {}) => {
    if (!id) return;
    setRebuilding(true);
    setActionError('');
    try {
      const exp = await api.export(id, opts);
      setProject((p: any) => ({ ...p, export: exp }));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e: any) { setActionError(e.message || 'Could not render your video.'); }
    finally { setRebuilding(false); }
  };

  const [sharing, setSharing] = useState(false);
  const [shareReady, setShareReady] = useState(false);
  // Start fetching the video in the background so Share opens instantly (web only).
  useEffect(() => { if (url) prefetchVideoForShare(url, project?.title); }, [url, project?.title]);
  const shareIt = async () => {
    if (!url || sharing) return;
    setSharing(true);
    setActionError('');
    try {
      const outcome = await shareVideoFile(url, project?.title);
      if (outcome === 'needs-tap') {
        // The download took longer than the browser allows after a tap: the file is now ready.
        setShareReady(true);
        showAlert(t('share_ready_title'), t('share_ready_body'));
      } else if (outcome === 'unsupported') {
        // Browsers without file sharing (most desktops): fall back to saving the video.
        await downloadIt();
        showAlert(t('share_unsupported_title'), t('share_unsupported_body'));
      } else {
        setShareReady(false);
      }
    } catch (e: any) {
      setActionError(e?.message || t('try_again'));
    } finally {
      setSharing(false);
    }
  };
  const shareLabel = sharing ? t('preparing_video') : shareReady ? t('share_now') : t('share');

  const downloadIt = async () => {
    if (!url || downloading) return;
    setDownloading(true);
    try {
      if (Platform.OS === 'web') {
        const filename = `${(project?.title || 'reel').replace(/[^a-z0-9_-]/gi, '-')}.mp4`;
        const downloadUrl = new URL(url);
        downloadUrl.searchParams.set('download', filename);
        const anchor = document.createElement('a');
        anchor.href = downloadUrl.toString();
        anchor.download = filename;
        anchor.rel = 'noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        return;
      }
      const local = await File.downloadFileAsync(
        url,
        new File(Paths.cache, 'reeldirector-reel.mp4'),
        { idempotent: true },
      );
      const permission = await MediaLibrary.requestPermissionsAsync(true, ['video']);
      if (!permission.granted) throw new Error('Allow photo-library access to save the video.');
      await MediaLibrary.saveToLibraryAsync(local.uri);
      showAlert(t('video_saved'), t('reel_saved_library'));
    } catch (e: any) {
      showAlert(t('save_video_failed'), e.message || t('try_again'));
    } finally {
      setDownloading(false);
    }
  };

  const styleName = useMemo(() =>
    (project?.export?.editing_style || project?.style || 'cinematic').replace('_', ' '),
    [project],
  );
  const ratioMatch = String(project?.export?.aspect_ratio || '9:16').match(/^(\d+):(\d+)/);
  const aspectRatio = ratioMatch ? Number(ratioMatch[1]) / Number(ratioMatch[2]) : 9 / 16;
  const playerHeight = Math.min(windowHeight * 0.68, 680);
  const playerWidth = Math.min(Math.max(1, container.width - 40), playerHeight * aspectRatio);
  const playerFrameHeight = playerWidth / aspectRatio;

  if (loading) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={theme.color.brand} />
        <Text style={{ fontFamily: theme.font.text, color: theme.color.onSurface2, marginTop: 12 }}>{t('loading_reel')}</Text>
      </View>
    );
  }

  if (!project) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', padding: 28 }]}>
        <Ionicons name="alert-circle-outline" size={42} color={theme.color.error} />
        <Text style={{ fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.xl, marginTop: 12 }}>{t('could_not_open_reel')}</Text>
        <Text style={{ fontFamily: theme.font.text, color: theme.color.onSurface2, textAlign: 'center', marginTop: 8 }}>{loadError || t('project_unavailable')}</Text>
        <Pressable style={styles.errorBack} onPress={goBack}><Text style={{ fontFamily: theme.font.textBold, color: theme.color.white }}>{t('go_back')}</Text></Pressable>
      </View>
    );
  }

  const exp = project.export;

  return (
    <View style={styles.root} testID="final-player-screen" onLayout={onContainerLayout}>
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Pressable onPress={goBack} testID="final-back" accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>{t('reel_ready')}</Text>
          <Pressable onPress={() => void shareIt()} testID="final-share-icon" accessibilityRole="button" accessibilityLabel={canShareVideoFiles() ? 'Share video' : 'Save video'}>
            <Ionicons name="share-outline" size={22} color={theme.color.onSurface} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
          <View style={[styles.playerWrap, { width: playerWidth, height: playerFrameHeight }]}>
            {exp.thumbnail_url ? <Image source={{ uri: exp.thumbnail_url }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
            {url ? (
              <VideoView
                player={player}
                style={styles.videoFill}
                contentFit="contain"
                nativeControls
                testID="final-video-view"
              />
            ) : null}
            <Premiere ready={!!url} height={playerFrameHeight} />
            <LinearGradient colors={[theme.color.scrim, theme.color.transparent]} style={styles.topShade} pointerEvents="none" />
            <View style={styles.playerTopBar} pointerEvents="box-none">
              <View style={styles.playerBadge}>
                <BlurView tint="dark" intensity={40} style={StyleSheet.absoluteFill} />
                <Text style={styles.playerBadgeText}>🎉 READY</Text>
              </View>
              <Pressable style={styles.fsBtn} onPress={() => setFs(true)} testID="final-fullscreen">
                <BlurView tint="dark" intensity={40} style={StyleSheet.absoluteFill} />
                <Ionicons name="expand" size={18} color={theme.color.white} />
              </Pressable>
            </View>
          </View>

          <FadeUp index={0} delay={700}>
          <View style={styles.metaCard}>
            <Text style={styles.metaHead}>{project.title}</Text>
            <Text style={styles.metaLine}>
              {[`${(exp.duration_seconds || 0).toFixed(1)} s`, exp.resolution, exp.aspect_ratio, exp.size_mb ? `${exp.size_mb} MB` : null, styleName].filter(Boolean).join('  ·  ')}
            </Text>
          </View>

          </FadeUp>
          <FadeUp index={1} delay={700}>
          <View style={styles.primaryRow}>
            <PressScale style={[styles.primaryButton, downloading && styles.dim]} feedback="press" onPress={downloadIt} disabled={downloading} accessibilityRole="button" testID="final-download">
              {downloading ? <ActivityIndicator color={theme.color.white} /> : <Ionicons name="download-outline" size={20} color={theme.color.white} />}
              <Text style={styles.primaryText}>{t('download')}</Text>
            </PressScale>
            <PressScale style={styles.secondaryButton} feedback="press" onPress={() => void shareIt()} accessibilityRole="button" testID="final-share">
              <Ionicons name="share-social-outline" size={20} color={theme.color.onSurface} />
              <Text style={styles.secondaryText}>{shareLabel}</Text>
            </PressScale>
          </View>
          </FadeUp>

          <Pressable
            style={styles.editVideoCta}
            onPress={() => router.push({ pathname: '/project/[id]/export', params: { id: id! } })}
            testID="final-edit-video"
          >
            <View style={styles.editVideoIcon}><Ionicons name="options-outline" size={22} color={theme.color.white} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.editVideoTitle}>{t('edit_this_video')}</Text>
              <Text style={styles.editVideoSubtitle}>{t('edit_video_features')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={theme.color.white} />
          </Pressable>

          <View style={styles.actionsWrap}>
            {!!actionError && <Text style={styles.actionError} accessibilityRole="alert">{actionError}</Text>}
            <SecActionRow title={t('change_regenerate')}>
              <SecAction icon="musical-notes-outline" label={t('change_music')} onPress={() => router.push({ pathname: '/project/[id]/music', params: { id: id!, current: exp.music?.id || '' } })} testID="final-change-music" />
              <SecAction icon="color-palette-outline" label={t('change_style')} onPress={() => cycleStyle(exp.editing_style, rebuild)} testID="final-change-style" />
              <SecAction icon="brush-outline" label={t('edit_again')} onPress={() => setShowEditAgain(true)} testID="final-edit-again" />
              <SecAction icon="apps-outline" label={t('more_formats')} onPress={() => setShowFormats(true)} testID="final-more-formats" />
            </SecActionRow>
          </View>
        </ScrollView>

        {rebuilding && (
          <View style={styles.rebuildOverlay} pointerEvents="none">
            <BlurView tint="dark" intensity={30} style={StyleSheet.absoluteFill} />
            <ActivityIndicator color={theme.color.brand} size="large" />
            <Text style={styles.rebuildText}>{t('rendering_video')}</Text>
          </View>
        )}
      </SafeAreaView>

      <Modal visible={fs} animationType="fade" onRequestClose={() => setFs(false)}>
        <View style={{ flex: 1, backgroundColor: theme.color.black }}>
          <VideoView player={player} style={styles.videoFill} contentFit="contain" nativeControls />
          <SafeAreaView style={{ position: 'absolute', top: 0, left: 0 }}>
            <Pressable style={styles.fsClose} onPress={() => setFs(false)} testID="final-fullscreen-close">
              <Ionicons name="close" size={26} color={theme.color.white} />
            </Pressable>
          </SafeAreaView>
        </View>
      </Modal>

      <Modal visible={showEditAgain} transparent animationType="slide" onRequestClose={() => setShowEditAgain(false)}>
        <View style={styles.sheetRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowEditAgain(false)} accessibilityLabel={t('cancel')} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{t('edit_again')}</Text>
            {([
              ['film-outline', 'edit_again_editor', 'edit_again_editor_hint', '/project/[id]/export', 'final-edit-again-editor'],
              ['list-outline', 'edit_again_storyboard', 'edit_again_storyboard_hint', '/project/[id]/edit-storyboard', 'final-edit-again-storyboard'],
            ] as const).map(([icon, label, hint, pathname, testID]) => (
              <Pressable key={testID} style={styles.sheetRow} testID={testID} accessibilityRole="button"
                onPress={() => { setShowEditAgain(false); router.push({ pathname, params: { id: id! } }); }}>
                <Ionicons name={icon} size={20} color={theme.color.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sheetLabel, { flex: 0 }]}>{t(label)}</Text>
                  <Text style={styles.metaLine}>{t(hint)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.color.onSurface3} />
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>

      <Modal visible={showFormats} transparent animationType="slide" onRequestClose={() => setShowFormats(false)}>
        <View style={styles.sheetRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowFormats(false)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{t('export_other_format')}</Text>
            {RATIOS.map((r) => (
              <Pressable key={r.id} style={styles.sheetRow}
                onPress={() => { setShowFormats(false); rebuild({ aspect_ratio: r.id.startsWith('9:16') ? '9:16' : r.id }); }}
                testID={`final-format-${r.id}`}>
                <Ionicons name={r.icon} size={20} color={theme.color.brand} />
                <Text style={styles.sheetLabel}>{r.label}</Text>
                <Ionicons name="chevron-forward" size={18} color={theme.color.onSurface3} />
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function cycleStyle(current: string | undefined, rebuild: (o: any) => void) {
  const idx = STYLES.indexOf(current || 'cinematic');
  const next = STYLES[(idx + 1) % STYLES.length];
  rebuild({ editing_style: next });
}

function SecActionRow({ title, children }: { title: string; children: any }) {
  return (
    <View style={{ marginTop: 20 }}>
      <Text style={styles.secTitle}>{title}</Text>
      <View style={styles.secRow}>{children}</View>
    </View>
  );
}
function SecAction({ icon, label, onPress, testID, busy }: any) {
  return (
    <Pressable style={styles.secAct} onPress={onPress} disabled={busy} testID={testID}>
      {busy ? <ActivityIndicator color={theme.color.brand} /> : <Ionicons name={icon} size={20} color={theme.color.onSurface} />}
      <Text style={styles.secActText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 90 },
  metaLine: { ...type.label, color: theme.color.onSurface3, marginTop: 4 },
  primaryRow: { flexDirection: 'row', gap: theme.space.sm, marginTop: theme.space.md, marginHorizontal: 20 },
  primaryButton: {
    flex: 1, minHeight: 52, borderRadius: theme.radius.pill, backgroundColor: theme.color.brand,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space.sm,
  },
  primaryText: { ...type.bodyStrong, color: theme.color.white },
  secondaryButton: {
    flex: 1, minHeight: 52, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface3,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space.sm,
  },
  secondaryText: { ...type.bodyStrong, color: theme.color.onSurface },
  dim: { opacity: 0.6 },
  root: { flex: 1, backgroundColor: theme.color.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 12 },
  title: { fontFamily: theme.font.textBold, flex: 1, color: theme.color.onSurface, fontSize: theme.size.lg },
  // On the web a <video> ignores top/left/right/bottom and keeps its native size (1080×1920),
  // so it needs an explicit width and height to fit the frame.
  videoFill: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  playerWrap: { alignSelf: 'center', borderRadius: theme.radius.lg, overflow: 'hidden', backgroundColor: theme.color.black },
  playerTopBar: { position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  playerBadge: { paddingHorizontal: 10, height: 28, borderRadius: theme.radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  playerBadgeText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.sm, letterSpacing: 1 },
  fsBtn: { width: 34, height: 34, borderRadius: 17, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  metaCard: { marginHorizontal: 20, marginTop: 20, padding: 18, borderRadius: theme.radius.lg, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  metaHead: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xxl, letterSpacing: -0.6 },
  editVideoCta: { marginHorizontal: 20, marginTop: 14, minHeight: 72, padding: 14, borderRadius: theme.radius.lg, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, flexDirection: 'row', alignItems: 'center', gap: 12 },
  editVideoIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: theme.color.glassStrong, alignItems: 'center', justifyContent: 'center' },
  editVideoTitle: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
  editVideoSubtitle: { fontFamily: theme.font.text, color: theme.color.onVideo, fontSize: theme.size.sm, marginTop: 3 },
  actionsWrap: { paddingHorizontal: 20, marginTop: 20 },
  secTitle: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 10, marginLeft: 4 },
  secRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  secAct: { minWidth: '48%', flexGrow: 1, height: 52, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  secActText: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base, flex: 1 },
  rebuildOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 12 },
  rebuildText: { fontFamily: theme.font.textBold, color: theme.color.onSurface },
  actionError: { fontFamily: theme.font.text, color: theme.color.error, marginBottom: 14, textAlign: 'center' },
  errorBack: { marginTop: 18, height: 48, paddingHorizontal: 24, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  fsClose: { margin: 12, width: 44, height: 44, borderRadius: 22, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center' },
  sheetRoot: { flex: 1, justifyContent: 'flex-end', backgroundColor: theme.color.scrim },
  sheet: { backgroundColor: theme.color.surface2, borderTopLeftRadius: theme.radius.xl, borderTopRightRadius: theme.radius.xl, padding: 20, paddingBottom: 40 },
  sheetHandle: { alignSelf: 'center', width: 46, height: 4, borderRadius: 2, backgroundColor: theme.color.onSurface3, marginBottom: 16 },
  sheetTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl, marginBottom: 12 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.color.divider },
  sheetLabel: { fontFamily: theme.font.textBold, flex: 1, color: theme.color.onSurface },
});
