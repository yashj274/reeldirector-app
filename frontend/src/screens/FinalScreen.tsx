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
import { theme } from '@/src/theme';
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
            {url ? (
              <VideoView
                player={player}
                style={styles.videoFill}
                contentFit="contain"
                nativeControls
                testID="final-video-view"
              />
            ) : (
              <Image source={{ uri: exp.thumbnail_url }} style={StyleSheet.absoluteFill} contentFit="contain" />
            )}
            <LinearGradient colors={[theme.color.scrim, theme.color.transparent, theme.color.glass]} style={StyleSheet.absoluteFill} pointerEvents="none" />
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

          <View style={styles.metaCard}>
            <Text style={styles.metaHead}>{project.title}</Text>
            <Text style={styles.metaBlurb}>{exp.summary}</Text>
            <View style={styles.metaGrid}>
              <MetaCell label={t('duration_label')} value={`${(exp.duration_seconds || 0).toFixed(1)}s`} />
              <MetaCell label="Resolution" value={exp.resolution} />
              <MetaCell label="Frame rate" value={`${exp.fps} fps`} />
              <MetaCell label={t('aspect_label')} value={exp.aspect_ratio} />
              <MetaCell label={t('size_label')} value={`${exp.size_mb} MB`} />
              <MetaCell label={t('style_label')} value={styleName} />
              <MetaCell label={t('music_label')} value={exp.music?.title || t('none')} />
              <MetaCell label={t('captions_label')} value={exp.captions ? t('on') : t('off')} />
              <MetaCell label={t('render_label')} value={`${exp.render_seconds}s`} />
            </View>
          </View>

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
            <ActionRow>
              <BigAction icon="play" label={t('play')} onPress={() => player.play()} testID="final-play" />
              <BigAction icon="pause" label={t('pause')} onPress={() => player.pause()} testID="final-pause" />
              <BigAction icon="expand" label={t('full')} onPress={() => setFs(true)} testID="final-full" />
              <BigAction icon="share-social" label={shareLabel} onPress={() => void shareIt()} testID="final-share" />
            </ActionRow>

            <SecActionRow title={t('content')}>
              <SecAction icon="download-outline" label={t('download')} onPress={downloadIt} busy={downloading} testID="final-download" />
              <SecAction icon="cloud-outline" label={t('saved_to_cloud')} onPress={() => showAlert(t('saved_to_cloud'), 'Your reel is securely stored with this project.')} testID="final-cloud" />
              <SecAction icon="save-outline" label={t('save_project')} onPress={() => router.push('/(tabs)/projects')} testID="final-save-project" />
            </SecActionRow>

            <SecActionRow title={t('change_regenerate')}>
              <SecAction icon="musical-notes-outline" label={t('change_music')} onPress={() => router.push({ pathname: '/project/[id]/music', params: { id: id!, current: exp.music?.id || '' } })} testID="final-change-music" />
              <SecAction icon="color-palette-outline" label={t('change_style')} onPress={() => cycleStyle(exp.editing_style, rebuild)} testID="final-change-style" />
              <SecAction icon="refresh" label={t('regenerate')} onPress={() => rebuild()} testID="final-regenerate" busy={rebuilding} />
              <SecAction icon="brush-outline" label={t('edit_again')} onPress={() => router.push({ pathname: '/project/[id]/edit-storyboard', params: { id: id! } })} testID="final-edit-again" />
            </SecActionRow>

            <SecActionRow title={t('export_for')}>
              <SecAction icon="logo-instagram" label="Instagram" onPress={() => rebuild({ aspect_ratio: '9:16' })} testID="final-export-ig" />
              <SecAction icon="musical-note" label="TikTok" onPress={() => rebuild({ aspect_ratio: '9:16' })} testID="final-export-tt" />
              <SecAction icon="logo-youtube" label="YouTube video" onPress={() => rebuild({ aspect_ratio: '16:9' })} testID="final-export-yt" />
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

function MetaCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.mc}>
      <Text style={styles.mcLabel}>{label}</Text>
      <Text style={styles.mcVal} numberOfLines={1}>{value}</Text>
    </View>
  );
}
function ActionRow({ children }: { children: any }) {
  return <View style={styles.actionRow}>{children}</View>;
}
function BigAction({ icon, label, onPress, testID }: any) {
  return (
    <Pressable style={styles.bigAct} onPress={onPress} testID={testID}>
      <Ionicons name={icon} size={22} color={theme.color.brand} />
      <Text style={styles.bigActText}>{label}</Text>
    </Pressable>
  );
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
  metaBlurb: { fontFamily: theme.font.text, color: theme.color.onSurface2, marginTop: 6, fontSize: theme.size.base, lineHeight: 18 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 14, marginHorizontal: -6 },
  editVideoCta: { marginHorizontal: 20, marginTop: 14, minHeight: 72, padding: 14, borderRadius: theme.radius.lg, backgroundColor: theme.color.brand, flexDirection: 'row', alignItems: 'center', gap: 12 },
  editVideoIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: theme.color.glassStrong, alignItems: 'center', justifyContent: 'center' },
  editVideoTitle: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
  editVideoSubtitle: { fontFamily: theme.font.text, color: theme.color.onVideo, fontSize: theme.size.sm, marginTop: 3 },
  mc: { width: '33.333%', paddingHorizontal: 6, marginBottom: 10 },
  mcLabel: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, letterSpacing: 0.5, textTransform: 'uppercase' },
  mcVal: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base, marginTop: 3, textTransform: 'capitalize' },
  actionsWrap: { paddingHorizontal: 20, marginTop: 20 },
  actionRow: { flexDirection: 'row', gap: 10 },
  bigAct: { flex: 1, aspectRatio: 1, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, alignItems: 'center', justifyContent: 'center', gap: 6 },
  bigActText: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.sm },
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
