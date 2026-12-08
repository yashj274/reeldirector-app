import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { decode as base64ToArrayBuffer } from 'base64-arraybuffer';
import { decode as decodeJpeg } from 'jpeg-js';

import { api } from '@/src/api';
import { useT } from '@/src/i18n';
import { theme } from '@/src/theme';
import { useGoBack } from '@/src/useGoBack';
import { useWebCameraPermission } from '@/src/camera/useWebCameraPermission';
import { DirectorProgress } from '@/src/DirectorProgress';
import {
  fitWithin, judgeScanFrame, MAX_SCAN_FRAMES, MIN_SCAN_FRAMES, SCAN_FRAME_MAX_SIDE, SCAN_THUMB_WIDTH,
  ScanThumb, toGrayscale,
} from '@/src/scanFrames';

type ScanHint = 'pan' | 'blurry' | 'duplicate';
type Photo = { uri: string; width?: number; height?: number };

// Pause between capture attempts; decoding and checking each view adds a little more.
const CAPTURE_INTERVAL_MS = 450;

async function readThumb(uri: string): Promise<ScanThumb | null> {
  const small = await manipulateAsync(
    uri,
    [{ resize: { width: SCAN_THUMB_WIDTH } }],
    { compress: 0.8, format: SaveFormat.JPEG, base64: true },
  );
  const base64 = (small.base64 || '').replace(/^data:[^,]*,/, '');
  if (!base64) return null;
  const image = decodeJpeg(new Uint8Array(base64ToArrayBuffer(base64)), { useTArray: true, formatAsRGBA: true });
  return toGrayscale(image.data, image.width, image.height);
}

async function frameForAI(photo: Photo): Promise<string | null> {
  const known = !!photo.width && !!photo.height;
  // Unknown size: assume a portrait photo and resize it to 768px tall at 9:16.
  const fit = known ? fitWithin(photo.width!, photo.height!) : { width: Math.round(SCAN_FRAME_MAX_SIDE * 9 / 16) };
  const resized = await manipulateAsync(
    photo.uri,
    fit ? [{ resize: fit }] : [],
    { compress: 0.7, format: SaveFormat.JPEG, base64: true },
  );
  return resized.base64 || null;
}

const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);

export default function Scan() {
  const { id } = useLocalSearchParams<{ id: string; flow?: string }>();
  const router = useRouter();
  const goBack = useGoBack({ pathname: '/project/[id]', params: { id: id || '' } });
  const t = useT();
  const { height: windowHeight } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  // On web the browser's own answer is checked too, so a camera it already allows opens straight away.
  const webPermission = useWebCameraPermission();
  const cameraRef = useRef<CameraView>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [framesCaptured, setFramesCaptured] = useState(0);
  const [hint, setHint] = useState<ScanHint>('pan');
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [project, setProject] = useState<any>(null);
  const [scanError, setScanError] = useState('');
  const visibleElements = [...new Set([
    ...listOf(result?.focus_elements).map((item: any) => typeof item === 'string' ? item : item?.name),
    ...listOf(result?.subjects),
    ...listOf(result?.objects),
  ].map((name) => String(name || '').trim()).filter(Boolean))].slice(0, 8);
  const lightSources = listOf(result?.light_sources).filter((item) => textOf(item?.source));
  const backgrounds = listOf(result?.best_backgrounds).filter((item) => textOf(item?.description));
  const cameraSpots = listOf(result?.camera_positions).filter((item) => textOf(item?.position));
  const problems = listOf(result?.problem_areas).filter((item) => textOf(item?.issue));
  // Scans saved before camera positions existed only have suggested shots and warnings.
  const fallbackSpots = cameraSpots.length ? [] : listOf(result?.suggested_shots).map(textOf).filter(Boolean);
  const fallbackWarnings = problems.length ? [] : listOf(result?.visual_warnings).map(textOf).filter(Boolean);

  const scanActiveRef = useRef(false);
  const analyzingRef = useRef(false);
  const scanFramesRef = useRef<string[]>([]);
  const lastKeptThumbRef = useRef<ScanThumb | null>(null);
  const bestSharpnessRef = useRef(0);
  const rejectionsRef = useRef(0);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captureTaskRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    void api.warmBackend();
    if (id) api.getProject(id).then(setProject).catch(() => {});
  }, [id]);
  useEffect(() => () => {
    scanActiveRef.current = false;
    if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
  }, []);

  const analyzeFrames = async () => {
    if (analyzingRef.current) return;
    analyzingRef.current = true;
    setAnalyzing(true);
    const frames = scanFramesRef.current;
    if (!frames.length || !id) {
      setScanError('Hold the camera steady for a moment so the scan can capture a view, then try again.');
      setAnalyzing(false);
      analyzingRef.current = false;
      return;
    }
    setScanError('');
    try {
      const r = await api.scan(id, frames[frames.length - 1], frames);
      setResult(r);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (error) {
      console.warn(error);
      setScanError(error instanceof Error ? error.message : 'Could not analyze this scene. Try again.');
    } finally {
      setAnalyzing(false);
      analyzingRef.current = false;
    }
  };

  const captureNext = async () => {
    try {
      const photo = await cameraRef.current?.takePictureAsync({ quality: 0.7, skipProcessing: true });
      if (photo?.uri && scanActiveRef.current) {
        let thumb: ScanThumb | null = null;
        try {
          thumb = await readThumb(photo.uri);
        } catch (error) {
          // Without a thumbnail the view cannot be checked; keep it rather than stall the scan.
          console.warn('Environment scan frame check failed:', error);
        }
        const judged = thumb
          ? judgeScanFrame(thumb, lastKeptThumbRef.current, bestSharpnessRef.current, rejectionsRef.current)
          : { verdict: 'keep' as const, sharpness: 0 };
        if (judged.verdict === 'keep') {
          const frame = await frameForAI(photo);
          if (frame && scanActiveRef.current) {
            scanFramesRef.current = [...scanFramesRef.current, frame].slice(0, MAX_SCAN_FRAMES);
            if (thumb) lastKeptThumbRef.current = thumb;
            bestSharpnessRef.current = Math.max(bestSharpnessRef.current, judged.sharpness);
            rejectionsRef.current = 0;
            setFramesCaptured(scanFramesRef.current.length);
            setHint('pan');
            Haptics.selectionAsync().catch(() => {});
          }
        } else {
          rejectionsRef.current += 1;
          setHint(judged.verdict);
        }
      }
    } catch (error) {
      console.warn('Environment scan frame capture failed:', error);
      if (!scanFramesRef.current.length) setScanError('Could not capture a view. Check camera access and try again.');
    }
    if (!scanActiveRef.current) return;
    if (scanFramesRef.current.length >= MAX_SCAN_FRAMES) {
      // Enough angles: finish on our own. This runs inside the capture task, so do not wait for it.
      scanActiveRef.current = false;
      setScanning(false);
      void analyzeFrames();
      return;
    }
    scanTimerRef.current = setTimeout(() => {
      captureTaskRef.current = captureNext();
    }, CAPTURE_INTERVAL_MS);
  };

  const startScan = () => {
    if (!cameraRef.current || !cameraReady || !id || scanning || analyzing) return;
    scanFramesRef.current = [];
    lastKeptThumbRef.current = null;
    bestSharpnessRef.current = 0;
    rejectionsRef.current = 0;
    setFramesCaptured(0);
    setHint('pan');
    setResult(null);
    setScanError('');
    scanActiveRef.current = true;
    setScanning(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    captureTaskRef.current = captureNext();
  };

  const stopScan = async () => {
    if (!scanning || analyzing) return;
    scanActiveRef.current = false;
    if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
    scanTimerRef.current = null;
    setScanning(false);
    setAnalyzing(true);
    if (captureTaskRef.current) await captureTaskRef.current;
    captureTaskRef.current = null;
    await analyzeFrames();
  };

  const continueFromScan = async () => {
    if (!id) return;
    const hasRecordedClips = (project?.clips || []).length > 0;
    if (project?.storyboard?.length && hasRecordedClips) {
      const recorded = new Set((project.clips || []).map((clip: any) => Number(clip.shot_index)));
      const nextShot = (project.storyboard || []).findIndex((_shot: any, index: number) => !recorded.has(index));
      router.replace({ pathname: '/project/[id]/camera', params: { id, shot: String(Math.max(0, nextShot)) } });
      return;
    }
    setGenerating(true);
    setScanError('');
    try {
      await api.storyboard(id, true);
      router.replace(`/project/${id}`);
    } catch (error: any) {
      setScanError(error?.message || 'Could not write the custom script. Try again.');
    } finally { setGenerating(false); }
  };

  const skipScan = () => router.replace(`/project/${id}`);

  const cameraAllowed = !!permission?.granted || webPermission === 'granted';
  if (!cameraAllowed && (Platform.OS === 'web' ? webPermission === 'checking' : !permission)) return <View style={styles.root} />;
  if (!cameraAllowed) {
    return (
      <View style={[styles.root, styles.center]} testID="scan-permission-screen">
        <SafeAreaView style={styles.permHeader} edges={['top']}>
          <Pressable style={styles.iconBtn} onPress={goBack} accessibilityRole="button" accessibilityLabel={t('go_back')} testID="scan-permission-back">
            <Ionicons name="chevron-back" size={22} color={theme.color.onVideo} />
          </Pressable>
        </SafeAreaView>
        <Ionicons name="camera-outline" size={48} color={theme.color.onSurface2} />
        <Text style={styles.permTitle}>{t('camera_access_needed')}</Text>
        <Text style={styles.permSub}>{Platform.OS === 'web' && webPermission === 'denied'
          ? 'Camera access is blocked for this site. Allow the camera in your browser’s site settings, then try again.'
          : t('scan_permission')}</Text>
        {!!scanError && <Text style={styles.error}>{scanError}</Text>}
        <Pressable style={styles.permBtn} onPress={requestPermission} testID="scan-grant-permission">
          <Text style={styles.permBtnText}>{t('grant_access')}</Text>
        </Pressable>
        <Pressable onPress={skipScan} testID="scan-skip-permission"><Text style={styles.skipText}>{t('skip_scan')}</Text></Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root} testID="scan-screen">
      <DirectorProgress visible={generating} />
      <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" onCameraReady={() => setCameraReady(true)} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.topBar}>
          <Pressable style={styles.iconBtn} onPress={goBack} testID="scan-back" accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={22} color={theme.color.onVideo} />
          </Pressable>
          <View style={styles.topLabel}>
            <BlurView tint="dark" intensity={40} style={StyleSheet.absoluteFill} />
            <Text style={styles.topLabelText}>{t('environment_scan')}</Text>
          </View>
          <View style={{ width: 40 }} />
        </View>

        {/* The viewfinder takes whatever space the controls leave, so the controls never cover it. */}
        <View style={styles.viewfinder} pointerEvents="none">
          {!result && (
            <View style={styles.reticle}>
              <View style={[styles.corner, { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3 }]} />
              <View style={[styles.corner, { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3 }]} />
              <View style={[styles.corner, { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3 }]} />
              <View style={[styles.corner, { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3 }]} />
            </View>
          )}
          {scanning && <PanGuide hint={hint} label={t(hint === 'blurry' ? 'scan_slow_down' : hint === 'duplicate' ? 'scan_keep_panning' : 'scan_pan_hint')} />}
        </View>

        <View style={[styles.bottomWrap, !result && styles.bottomScrim]}>
          {result ? (
            <View style={styles.resultSheet}>
              <BlurView tint="dark" intensity={60} style={StyleSheet.absoluteFill} />
              <ScrollView style={{ maxHeight: windowHeight * 0.62 }} contentContainerStyle={{ padding: 20 }} testID="scan-result-card">
                <Text style={styles.resTitle}>{t('scene_analyzed')}</Text>
                {!project?.storyboard?.length && <Text style={styles.scanExplain}>{t('scan_explainer')}</Text>}
                {!!textOf(result.summary) && <Text style={styles.resSummary}>{result.summary}</Text>}

                {!!(visibleElements.length || lightSources.length || backgrounds.length) && (
                  <ResultSection icon="eye-outline" title={t('scan_found')}>
                    {!!visibleElements.length && (
                      <View style={styles.chips}>
                        {visibleElements.map((name) => <Text key={name} style={styles.chip}>{name}</Text>)}
                      </View>
                    )}
                    {lightSources.map((light, i) => (
                      <Text key={`light-${i}`} style={styles.tip}>
                        <Text style={styles.tipLabel}>{t('scan_light')}: </Text>
                        {[light.source, light.direction, light.quality].map(textOf).filter(Boolean).join(' · ')}
                      </Text>
                    ))}
                    {backgrounds.map((bg, i) => (
                      <Text key={`bg-${i}`} style={styles.tip}>
                        <Text style={styles.tipLabel}>{t('scan_backgrounds')}: </Text>
                        {[bg.description, bg.position].map(textOf).filter(Boolean).join(' · ')}
                      </Text>
                    ))}
                  </ResultSection>
                )}

                {!!(cameraSpots.length || fallbackSpots.length) && (
                  <ResultSection icon="videocam-outline" title={t('scan_best_spots')}>
                    {cameraSpots.map((spot, i) => (
                      <View key={`spot-${i}`} style={styles.spotRow}>
                        <Text style={styles.spotNumber}>{i + 1}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.spotTitle}>{spot.position}</Text>
                          {!!(textOf(spot.aim) || textOf(spot.why)) && (
                            <Text style={styles.spotDetail}>{[spot.aim, spot.why].map(textOf).filter(Boolean).join(' — ')}</Text>
                          )}
                        </View>
                      </View>
                    ))}
                    {fallbackSpots.map((shot, i) => <Text key={`shot-${i}`} style={styles.tip}>• {shot}</Text>)}
                  </ResultSection>
                )}

                {!!(problems.length || fallbackWarnings.length) && (
                  <ResultSection icon="alert-circle-outline" title={t('scan_watch_out')}>
                    {problems.map((problem, i) => (
                      <Text key={`problem-${i}`} style={styles.tip}>
                        <Text style={styles.tipLabel}>{problem.issue}</Text>
                        {textOf(problem.fix) ? ` — ${problem.fix}` : ''}
                      </Text>
                    ))}
                    {fallbackWarnings.map((warning, i) => <Text key={`warn-${i}`} style={styles.tip}>• {warning}</Text>)}
                  </ResultSection>
                )}

                <View style={styles.resButtons}>
                  <Pressable style={styles.resGhost} onPress={() => setResult(null)} testID="scan-rescan">
                    <Text style={styles.resGhostText}>{t('scan_again')}</Text>
                  </Pressable>
                  <Pressable style={styles.resPrimary}
                    onPress={() => void continueFromScan()}
                    disabled={generating}
                    testID="scan-continue">
                    {generating ? <ActivityIndicator color={theme.color.onVideo} /> : <Text style={styles.resPrimaryText}>
                      {project?.storyboard?.length && (project?.clips || []).length > 0 ? t('start_shooting') : t('generate_script')}
                    </Text>}
                    {!generating && <Ionicons name="arrow-forward" size={16} color={theme.color.onVideo} />}
                  </Pressable>
                </View>
                {!!scanError && <Text style={styles.error}>{scanError}</Text>}
              </ScrollView>
            </View>
          ) : analyzing ? (
            <View style={styles.scanStatus} testID="scan-analyzing">
              <ActivityIndicator color={theme.color.onVideo} />
              <Text style={styles.scanBtnText}>{t('analyzing_scene')}</Text>
            </View>
          ) : scanning ? (
            <View style={styles.scanControls}>
              <ScanProgress count={framesCaptured} />
              <Text style={styles.scanCount}>
                {t('scan_angles_progress').replace('{count}', String(framesCaptured)).replace('{total}', String(MAX_SCAN_FRAMES))}
              </Text>
              <Pressable style={[styles.scanBtn, styles.stopBtn]} onPress={() => void stopScan()} testID="scan-stop">
                <Ionicons name="stop" size={20} color={theme.color.onVideo} />
                <Text style={styles.scanBtnText}>{t('scan_stop')}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.scanControls}>
              <Pressable style={[styles.scanBtn, !cameraReady && { opacity: 0.65 }]} onPress={startScan} disabled={!cameraReady} testID="scan-start">
                {!cameraReady ? <ActivityIndicator color={theme.color.onVideo} /> : <Ionicons name="scan" size={22} color={theme.color.onVideo} />}
                <Text style={styles.scanBtnText}>{cameraReady ? t('scan_start') : t('starting_camera')}</Text>
              </Pressable>
              <Text style={styles.scanCount}>{t('scan_capture_hint')}</Text>
            </View>
          )}
          {!result && !scanning && !analyzing && <Text style={styles.scanIntro}>{t('scan_explainer')}</Text>}
          {!!scanError && !result && <Text style={styles.error}>{scanError}</Text>}
          {!result && <Pressable onPress={skipScan} testID="scan-skip"><Text style={styles.skipText}>{t('skip_scan')}</Text></Pressable>}
        </View>
      </SafeAreaView>
    </View>
  );
}

function ResultSection({ icon, title, children }: {
  icon: keyof typeof Ionicons.glyphMap; title: string; children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Ionicons name={icon} size={16} color={theme.color.brand} />
        <Text style={styles.resSection}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function ScanProgress({ count }: { count: number }) {
  return (
    <View style={styles.progressRow} accessibilityElementsHidden>
      {Array.from({ length: MAX_SCAN_FRAMES }, (_, i) => (
        <View key={i} style={[
          styles.progressDot,
          i < count && styles.progressDotDone,
          i === MIN_SCAN_FRAMES - 1 && styles.progressDotGoal,
        ]} />
      ))}
    </View>
  );
}

/** An arrow that drifts right to show the pan direction; it turns amber when the last view was rejected. */
function PanGuide({ hint, label }: { hint: ScanHint; label: string }) {
  const drift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(drift, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver }),
      Animated.timing(drift, { toValue: 0, duration: 0, useNativeDriver }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [drift]);
  const translateX = drift.interpolate({ inputRange: [0, 1], outputRange: [-36, 36] });
  const opacity = drift.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 1, 1, 0] });
  const warn = hint !== 'pan';
  return (
    <View style={styles.panGuide} pointerEvents="none" testID="scan-pan-guide">
      <Animated.View style={{ transform: [{ translateX }], opacity }}>
        <Ionicons name="arrow-forward" size={44} color={warn ? theme.color.warning : theme.color.onVideo} />
      </Animated.View>
      <View style={[styles.panPill, warn && styles.panPillWarn]}>
        {warn && <Ionicons name="alert-circle" size={20} color={theme.color.warning} />}
        <Text style={styles.panLabel} accessibilityLiveRegion="polite" testID="scan-pan-hint">{label}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.black },
  center: { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  permHeader: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 8, zIndex: 2 },
  permTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl, marginTop: 12 },
  permSub: { fontFamily: theme.font.text, color: theme.color.onSurface2, textAlign: 'center' },
  permBtn: { marginTop: 20, backgroundColor: theme.color.brand, paddingHorizontal: 20, height: 48, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center' },
  permBtnText: { fontFamily: theme.font.textBold, color: theme.color.onVideo },
  scanIntro: { fontFamily: theme.font.text, color: theme.color.onVideoMuted, fontSize: theme.size.sm, textAlign: 'center', marginTop: 10, marginHorizontal: 20 },
  scanExplain: { fontFamily: theme.font.text, color: theme.color.onVideoMuted, fontSize: theme.size.sm, lineHeight: 17, marginTop: 6 },
  skipText: { fontFamily: theme.font.textBold, color: theme.color.onVideoMuted, fontSize: theme.size.base, textAlign: 'center', paddingVertical: 10 },
  error: { fontFamily: theme.font.text, color: theme.color.onVideo, backgroundColor: theme.color.errorGlass, paddingHorizontal: 12, paddingVertical: 8, borderRadius: theme.radius.md, textAlign: 'center', marginTop: 10 },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center' },
  topLabel: { flex: 1, height: 40, borderRadius: theme.radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  topLabelText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, letterSpacing: 0.5 },
  viewfinder: { flex: 1, minHeight: 120, marginVertical: 12, alignItems: 'center', justifyContent: 'center' },
  reticle: { position: 'absolute', top: '6%', left: '15%', right: '15%', bottom: '6%' },
  corner: { position: 'absolute', width: 26, height: 26, borderColor: theme.color.onVideo },
  bottomWrap: { padding: 16, paddingTop: 14 },
  bottomScrim: { backgroundColor: theme.color.scrim, borderTopLeftRadius: theme.radius.lg, borderTopRightRadius: theme.radius.lg },
  scanControls: { alignItems: 'center', gap: 10 },
  scanCount: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.base, textAlign: 'center' },
  scanStatus: { flexDirection: 'row', gap: 10, alignSelf: 'center', backgroundColor: theme.color.scrimStrong, paddingHorizontal: 22, height: 54, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
  scanBtn: { flexDirection: 'row', gap: 10, alignSelf: 'center', backgroundColor: theme.color.brand, paddingHorizontal: 28, height: 60, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
  stopBtn: { backgroundColor: theme.color.brandDim },
  scanBtnText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.lg },
  resultSheet: { borderRadius: theme.radius.lg, overflow: 'hidden' },
  resTitle: { fontFamily: theme.font.display, color: theme.color.onVideo, fontSize: theme.size.xl },
  resSummary: { fontFamily: theme.font.text, color: theme.color.onVideo, marginTop: 6, fontSize: theme.size.base },
  section: { marginTop: 16, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.glassStrong },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  resSection: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.lg },
  tip: { fontFamily: theme.font.text, color: theme.color.onVideo, fontSize: theme.size.base, lineHeight: 18, marginBottom: 6 },
  tipLabel: { fontFamily: theme.font.textBold, color: theme.color.onVideo },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  chip: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.sm, paddingHorizontal: 10, paddingVertical: 5, borderRadius: theme.radius.pill, backgroundColor: theme.color.glassBorder, overflow: 'hidden' },
  spotRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  spotNumber: { fontFamily: theme.font.textBold, width: 22, height: 22, borderRadius: 11, backgroundColor: theme.color.brand, color: theme.color.onVideo, fontSize: theme.size.sm, textAlign: 'center', lineHeight: 22, overflow: 'hidden' },
  spotTitle: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.base },
  spotDetail: { fontFamily: theme.font.text, color: theme.color.onVideoMuted, fontSize: theme.size.base, lineHeight: 18, marginTop: 2 },
  progressRow: { flexDirection: 'row', gap: 6 },
  progressDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.color.glassStrong },
  progressDotDone: { backgroundColor: theme.color.brand },
  progressDotGoal: { borderWidth: 1.5, borderColor: theme.color.onVideo },
  panGuide: { alignItems: 'center', gap: 10, paddingHorizontal: 20 },
  panPill: {
    flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 360,
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.scrimStrong, borderWidth: 1, borderColor: theme.color.glassBorder,
  },
  panPillWarn: { borderColor: theme.color.warning, borderWidth: 2 },
  panLabel: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.xl, lineHeight: 26, textAlign: 'center', flexShrink: 1 },
  resButtons: { flexDirection: 'row', gap: 10, marginTop: 16 },
  resGhost: { flex: 1, height: 48, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.glassStrong, alignItems: 'center', justifyContent: 'center' },
  resGhostText: { fontFamily: theme.font.textBold, color: theme.color.onVideo },
  resPrimary: { flex: 1, height: 48, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  resPrimaryText: { fontFamily: theme.font.textBold, color: theme.color.onVideo },
});
