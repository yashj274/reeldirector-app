import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '@/src/api';
import { MovePreview } from '@/src/MovePreview';
import { PressScale, Sheen } from '@/src/motion';
import { theme } from '@/src/theme';
import { showAlert } from '@/src/dialog';
import { DirectorProgress } from '@/src/DirectorProgress';
import { SkeletonScreen } from '@/src/Skeleton';
import { labelFor, useT } from '@/src/i18n';
import { shotProgress } from '@/src/shotFlow';
import { useGoBack } from '@/src/useGoBack';

function sceneElements(sceneMap: any): string[] {
  const values = [
    ...(Array.isArray(sceneMap?.focus_elements) ? sceneMap.focus_elements.map((item: any) => typeof item === 'string' ? item : item?.name) : []),
    ...(Array.isArray(sceneMap?.objects) ? sceneMap.objects : []),
    ...(Array.isArray(sceneMap?.subjects) ? sceneMap.subjects : []),
  ];
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))].slice(0, 5);
}

export default function ProjectDetail() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/dashboard');
  const [proj, setProj] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [projectLoadError, setProjectLoadError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [startingShooting, setStartingShooting] = useState(false);
  const [storyboardNotice, setStoryboardNotice] = useState('');
  const [focusedShotIndex, setFocusedShotIndex] = useState(0);
  const [updatingShot, setUpdatingShot] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [deckWidth, setDeckWidth] = useState(0);
  const deckRef = useRef<ScrollView>(null);
  const deckScrolled = useRef(false);

  const load = useCallback(async () => {
    if (!id) return;
    setProjectLoadError('');
    try {
      const project = await api.getProject(id);
      setProj(project);
      const clips = new Set((project.clips || []).map((clip: any) => Number(clip.shot_index)));
      const next = (project.storyboard || []).findIndex((shot: any, index: number) =>
        !clips.has(index) || shot.status === 'retake');
      if (next >= 0) setFocusedShotIndex(next);
    } catch (e: any) {
      console.warn(e);
      setProjectLoadError(e?.message || t('project_load_failed'));
    }
    finally { setLoading(false); }
  }, [id, t]);

  useEffect(() => { load(); }, [load]);

  const doStoryboard = async () => {
    if (!id) return;
    setGenerating(true);
    try {
      const result = await api.storyboard(id, true);
      await load();
      setStoryboardNotice(result?.preserved_existing
        ? t('storyboard_preserved')
        : result?.ai_generated === false
          ? 'This script is tailored to your description and the scene scan, if available. You can edit every shot or retry the AI custom script.'
          : '');
    } catch (e: any) {
      console.warn(e);
      setStoryboardNotice(e.message || 'Could not create a storyboard. Please try again.');
    }
    finally { setGenerating(false); }
  };

  const retakeShot = async (shotIndex: number) => {
    if (!id) return;
    try {
      await api.retakeShot(id, shotIndex);
      await load();
    } catch (e: any) {
      showAlert('Could not retake shot', e.message || 'Please try again.');
    }
  };

  const toggleSkipped = async (index: number = focusedShotIndex) => {
    if (!id || updatingShot) return;
    const shot = proj?.storyboard?.[index];
    if (!shot) return;
    setUpdatingShot(true);
    try {
      await api.setShotSkipped(id, index, shot.status !== 'skipped');
      await load();
    } catch (error: any) {
      showAlert('Could not update this shot', error?.message || 'Please try again.');
    } finally { setUpdatingShot(false); }
  };

  const startShooting = async (preferredIndex: number = focusedShotIndex) => {
    if (!id || startingShooting) return;
    let targetProject = proj;
    const needsCompletePlan = (proj.storyboard || []).length > 0 && (proj.storyboard || []).length < 4
      && proj.storyboard_ai_generated !== false && proj.storyboard_user_edited !== true
      && !(proj.clips || []).length;
    if (needsCompletePlan) {
      setStartingShooting(true);
      try {
        await api.storyboard(id, true);
        targetProject = await api.getProject(id);
        setProj(targetProject);
      } catch (error: any) {
        showAlert('Could not finish the shot plan', error?.message || 'Please try again.');
        setStartingShooting(false);
        return;
      }
      setStartingShooting(false);
    }
    const saved = new Set((targetProject.clips || []).map((clip: any) => Number(clip.shot_index)));
    const isAvailable = (index: number) => targetProject.storyboard?.[index]?.status !== 'skipped'
      && (!saved.has(index) || targetProject.storyboard?.[index]?.status === 'retake');
    const focused = isAvailable(preferredIndex) ? preferredIndex : -1;
    const pending = (targetProject.storyboard || []).findIndex((_shot: any, index: number) => isAvailable(index));
    if (pending < 0) {
      if (saved.size === 0) {
        showAlert(t('shot_plan'), t('all_shots_skipped'));
      } else {
        router.push({ pathname: '/project/[id]/export', params: { id } });
      }
      return;
    }
    router.push({ pathname: '/project/[id]/camera', params: { id, shot: String(focused >= 0 ? focused : Math.max(0, pending)) } });
  };

  if (loading && !proj) {
    return (
      <View style={styles.root}>
        <SkeletonScreen />
      </View>
    );
  }
  if (!proj) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
        <Text style={styles.projectLoadError}>{projectLoadError || 'Could not open this project.'}</Text>
        <Pressable style={styles.retryStoryboard} onPress={() => void load()} testID="project-load-retry">
          <Ionicons name="refresh" size={16} color={theme.color.brand} />
          <Text style={styles.retryStoryboardText}>{t('try_again')}</Text>
        </Pressable>
      </View>
    );
  }

  const progress = shotProgress(proj.storyboard || [], proj.clips || []);
  const { total, skipped, canEdit } = progress;
  const captured = progress.filmed;
  const recordedClips = progress.clipCount;
  const finishedCount = Math.min(total, captured + skipped);
  const allFilmed = total > 0 && finishedCount >= total;
  const clipShots = new Set((proj.clips || []).map((clip: any) => Number(clip.shot_index)));
  const nextShot = (proj.storyboard || []).findIndex((shot: any, index: number) => shot.status !== 'skipped'
    && (!clipShots.has(index) || shot.status === 'retake'));
  const cardWidth = deckWidth ? Math.round(Math.min(deckWidth - 36, 420)) : 0;
  return (
    <View style={styles.root} testID="project-detail-screen">
      <DirectorProgress visible={generating || startingShooting} />
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Pressable onPress={goBack} testID="project-back" accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.hdrTitle} numberOfLines={1}>{proj.title}</Text>
          <View style={{ width: 26 }} />
        </View>

        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 28 }}>
          {proj.local_recovery && (
            <View style={styles.recoveryNotice} testID="project-local-recovery">
              <Text style={styles.recoveryText}>
                {proj.local_sync_conflict
                  ? t('local_recovery_conflict')
                  : proj.local_sync_pending ? t('local_recovery_pending') : t('local_recovery_offline')}
              </Text>
              {!proj.local_sync_conflict && (
                <Pressable onPress={() => void load()} style={styles.recoveryRetry} testID="project-sync-retry">
                  <Ionicons name="refresh" size={15} color={theme.color.brand} />
                  <Text style={styles.retryStoryboardText}>{t('sync_try_again')}</Text>
                </Pressable>
              )}
            </View>
          )}
          <View style={styles.metaCard}>
            <Text style={styles.metaLabel}>{labelFor('shoot_type', proj.shoot_type).toUpperCase()} · {labelFor('style', proj.style).toUpperCase()}</Text>
            <Text style={styles.metaTitle}>{labelFor('mood', proj.mood)} · {proj.duration_seconds}s</Text>
            <Text style={styles.metaSub} numberOfLines={detailsOpen || !proj.storyboard ? undefined : 2}>{proj.purpose || t('no_purpose')}</Text>
          </View>
          {(storyboardNotice || proj.storyboard_ai_generated === false) && (
            <View style={styles.storyboardNoticeBox} accessibilityRole="alert">
              <Text style={styles.storyboardNotice}>
                {storyboardNotice || 'This script is tailored to your description and the scene scan, if available. You can edit every shot or retry the AI custom script.'}
              </Text>
              {recordedClips > 0 && <Text style={styles.retryStoryboardHelp}>Your {recordedClips} recorded {recordedClips === 1 ? 'clip stays' : 'clips stay'} saved and linked by shot number. Review them against the refreshed shot list.</Text>}
              <Pressable onPress={doStoryboard} disabled={generating} style={styles.retryStoryboard} testID="project-retry-ai-storyboard">
                {generating ? <ActivityIndicator size="small" color={theme.color.brand} /> : <Ionicons name="refresh" size={16} color={theme.color.brand} />}
                <Text style={styles.retryStoryboardText}>{generating ? t('directing_your_shoot') : 'Retry AI custom script'}</Text>
              </Pressable>
            </View>
          )}

          {/* Storyboard section */}
          {!proj.storyboard ? (
            <Pressable style={styles.bigCta} onPress={doStoryboard} disabled={generating} testID="project-generate-storyboard">
              <LinearGradient colors={[theme.color.brand, theme.color.brandDim]} style={StyleSheet.absoluteFill} />
              <View style={styles.bigCtaInner}>
                {generating ? <ActivityIndicator color={theme.color.white} /> : <Ionicons name="sparkles" size={22} color={theme.color.white} />}
                <Text style={styles.bigCtaText}>{generating ? t('directing_your_shoot') : t('generate_storyboard')}</Text>
              </View>
            </Pressable>
          ) : (
            <>
              {!!proj.scene_map?.summary && (
                <View style={styles.scanCard}>
                  <Text style={styles.scanLabel}>{t('scene_scan_label')}</Text>
                  <Text style={styles.scanSummary} numberOfLines={detailsOpen ? undefined : 2}>{proj.scene_map.summary}</Text>
                  {detailsOpen && !!sceneElements(proj.scene_map).length && (
                    <Text style={[styles.scanSummary, { color: theme.color.onSurface2 }]}>
                      {t('scene_elements')}: {sceneElements(proj.scene_map).join(' · ')}
                    </Text>
                  )}
                  {proj.scene_map.ai_generated === false && <Text style={styles.scanFallback}>{t('scan_fallback')}</Text>}
                </View>
              )}
              {!!proj.script && (
                <View style={styles.scriptCard}>
                  <Text style={styles.scriptLabel}>{t('custom_script')}</Text>
                  <Text style={styles.scriptText} numberOfLines={detailsOpen ? undefined : 3}>{proj.script}</Text>
                </View>
              )}
              {(!!proj.scene_map?.summary || !!proj.script || String(proj.purpose || '').length > 90) && (
                <Pressable onPress={() => setDetailsOpen((value) => !value)} style={styles.moreLink} testID="project-toggle-details">
                  <Text style={styles.linkText}>{detailsOpen ? t('show_less') : t('show_more')}</Text>
                  <Ionicons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={14} color={theme.color.brand} />
                </Pressable>
              )}
              <View style={styles.progressRow}>
                <Text style={styles.sectionTitle}>{t('storyboard')}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Pressable onPress={() => router.push({ pathname: '/project/[id]/edit-storyboard', params: { id: id! } })} testID="project-customize-storyboard"
                    accessibilityRole="button" accessibilityLabel={t('edit_shots')}>
                    <Ionicons name="options-outline" size={20} color={theme.color.brand} />
                  </Pressable>
                  <Text style={styles.progress}>{captured}/{total} shots</Text>
                </View>
              </View>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: total ? `${(finishedCount / total) * 100}%` : '0%' }]} />
              </View>

              <ScrollView
                ref={deckRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                snapToInterval={cardWidth + CARD_GAP}
                snapToAlignment="start"
                onLayout={(event) => setDeckWidth(event.nativeEvent.layout.width)}
                onContentSizeChange={() => {
                  if (deckScrolled.current || !cardWidth || focusedShotIndex <= 0) return;
                  deckScrolled.current = true;
                  deckRef.current?.scrollTo({ x: focusedShotIndex * (cardWidth + CARD_GAP), animated: false });
                }}
                scrollEventThrottle={48}
                onScroll={(event) => {
                  // onMomentumScrollEnd never fires on web, so track the visible card while scrolling.
                  if (!cardWidth) return;
                  const index = Math.max(0, Math.min(total - 1, Math.round(event.nativeEvent.contentOffset.x / (cardWidth + CARD_GAP))));
                  setFocusedShotIndex((current) => current === index ? current : index);
                }}
                contentContainerStyle={styles.deck}
                testID="storyboard-deck">
                {(proj.storyboard || []).map((shot: any, index: number) => {
                  const clip = (proj.clips || []).find((item: any) => Number(item.shot_index) === index);
                  const isSkipped = shot.status === 'skipped';
                  const status = isSkipped ? 'shot_skipped'
                    : shot.status === 'retake' ? 'shot_retake'
                    : shot.status === 'captured' || clip ? 'shot_done'
                      : index === nextShot ? 'shot_current' : 'shot_upcoming';
                  const statusColor = status === 'shot_done' ? theme.color.success
                    : status === 'shot_retake' ? theme.color.warning
                      : status === 'shot_current' ? theme.color.brand : theme.color.onSurface3;
                  const phase = ['hook', 'detail', 'action', 'hero', 'cta'].includes(shot.purpose)
                    ? `phase_${shot.purpose}` : `phase_${['hook', 'detail', 'action', 'hero', 'cta'][Math.min(index, 4)]}`;
                  return (
                    <View key={`shot-${index}`} style={[styles.card, { width: cardWidth || 300 }, isSkipped && { opacity: 0.55 }, index === nextShot && styles.cardNext]}
                      testID={`shot-card-${index}`}>
                      <View style={styles.cardHead}>
                        <View style={styles.shotNum}><Text style={styles.shotNumText}>{index + 1}</Text></View>
                        <Text style={styles.cardPhase}>{t(phase)}</Text>
                        <View style={{ flex: 1 }} />
                        <View style={[styles.statusPill, { borderColor: statusColor }]}>
                          <Text style={[styles.statusText, { color: statusColor }]}>{t(status)}</Text>
                        </View>
                      </View>

                      {clip ? (
                        <Pressable style={styles.cardMedia}
                          onPress={() => router.push({ pathname: '/project/[id]/export', params: { id: id!, clip: String(index) } })}
                          accessibilityRole="button" accessibilityLabel={t('preview_edit_clip')} testID={`shot-edit-${index}`}>
                          {clip.frame_url ? <Image source={{ uri: clip.frame_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                          <View style={styles.cardPlay}><Ionicons name="play" size={18} color={theme.color.white} /></View>
                          <Text style={styles.cardMediaLabel}>{Number(clip.duration_seconds || 0).toFixed(1)}s</Text>
                        </Pressable>
                      ) : null}

                      <Text style={styles.shotTitle} numberOfLines={2}>{shot.title}</Text>
                      <Text style={styles.shotDesc} numberOfLines={clip ? 2 : 4}>{shot.instruction || shot.direction || shot.description}</Text>
                      {!!shot.on_screen_text && <Text style={styles.shotCaption} numberOfLines={1}>“{shot.on_screen_text}”</Text>}
                      <View style={styles.shotTags}>
                        <MovePreview movement={shot.camera_movement} />
                        <Text style={styles.shotTag}>{t(`move_${shot.camera_movement || 'static'}`)}</Text>
                        <Text style={styles.shotTag}>{shot.duration_seconds?.toFixed?.(1) ?? shot.duration_seconds}s</Text>
                      </View>
                      <View style={{ flex: 1 }} />
                      <View style={styles.cardActions}>
                        {clip ? (
                          <Pressable style={styles.cardGhost} onPress={() => void retakeShot(index)}
                            accessibilityRole="button" testID={`shot-retake-${index}`}>
                            <Ionicons name="refresh" size={15} color={theme.color.brand} />
                            <Text style={styles.cardGhostText}>{t('retake')}</Text>
                          </Pressable>
                        ) : (
                          <>
                            {!isSkipped && (
                              <Pressable style={styles.cardFilm} onPress={() => void startShooting(index)}
                                accessibilityRole="button" testID={`shot-film-${index}`}>
                                <Ionicons name="videocam" size={15} color={theme.color.white} />
                                <Text style={styles.cardFilmText}>{t('film_this_shot')}</Text>
                              </Pressable>
                            )}
                            <Pressable style={styles.cardGhost} onPress={() => void toggleSkipped(index)} disabled={updatingShot}
                              accessibilityRole="button" testID={`storyboard-toggle-skipped-${index}`}>
                              <Text style={styles.cardGhostText}>{isSkipped ? t('include_shot') : t('skip_shot')}</Text>
                            </Pressable>
                          </>
                        )}
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
              <View style={styles.dots}>
                {(proj.storyboard || []).map((_shot: any, index: number) => (
                  <View key={`dot-${index}`} style={[styles.dot, index === focusedShotIndex && styles.dotOn]} />
                ))}
              </View>

              <Pressable style={styles.linkRow}
                onPress={() => router.push({ pathname: '/project/[id]/scan', params: { id: id! } })}
                testID="project-open-scanner">
                <Ionicons name="scan-outline" size={16} color={theme.color.brand} />
                <Text style={styles.linkText}>{proj.scene_map?.summary ? t('rescan_location') : t('scene_scan_label')}</Text>
              </Pressable>
            </>
          )}
        </ScrollView>
        {!!proj.storyboard && (
          <View style={styles.footer}>
            <PressScale style={[styles.primary, styles.footerPrimary, styles.clip, startingShooting && { opacity: 0.7 }]}
              onPress={() => allFilmed && canEdit ? router.push({ pathname: '/project/[id]/export', params: { id: id! } }) : void startShooting()}
              disabled={startingShooting}
              feedback="press"
              accessibilityRole="button"
              testID="project-start-shooting">
              {!startingShooting ? <Sheen /> : null}
              {startingShooting ? <ActivityIndicator size="small" color={theme.color.white} />
                : <Ionicons name={allFilmed && canEdit ? 'sparkles' : 'videocam'} size={18} color={theme.color.white} />}
              <Text style={styles.primaryText}>{startingShooting ? t('prepare_scenes')
                : allFilmed && canEdit ? t('edit_video_export')
                  : captured === 0 ? t('start_shooting') : t('continue_shooting_n').replace('{n}', String(Math.max(1, nextShot + 1)))}</Text>
            </PressScale>
            {canEdit && (
              <View style={styles.footerLinks}>
                <Pressable onPress={() => router.push({ pathname: '/project/[id]/final', params: { id: id! } })} testID="project-goto-final">
                  <Text style={styles.linkText}>{t('preview_final_reel')}</Text>
                </Pressable>
                {!allFilmed && (
                  <Pressable onPress={() => router.push({ pathname: '/project/[id]/export', params: { id: id! } })} testID="project-goto-export">
                    <Text style={styles.linkText}>{t('edit_with_n_clips').replace('{n}', String(recordedClips))}</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}

const CARD_GAP = 12;

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  deck: { gap: CARD_GAP, paddingTop: 16, paddingRight: 20 },
  card: { minHeight: 300, padding: 16, borderRadius: theme.radius.lg, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  cardNext: { borderColor: theme.color.brand },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  cardPhase: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.sm, textTransform: 'uppercase', letterSpacing: 0.8 },
  statusPill: { paddingHorizontal: 9, height: 24, borderRadius: theme.radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  statusText: { fontFamily: theme.font.textBold, fontSize: theme.size.sm },
  cardMedia: { height: 150, borderRadius: theme.radius.md, overflow: 'hidden', backgroundColor: theme.color.surface3, marginBottom: 12, alignItems: 'center', justifyContent: 'center' },
  cardPlay: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center' },
  cardMediaLabel: { position: 'absolute', right: 8, bottom: 8, fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.sm, backgroundColor: theme.color.scrim, paddingHorizontal: 7, paddingVertical: 2, borderRadius: theme.radius.pill, overflow: 'hidden' },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  cardFilm: { flex: 1, height: 42, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  cardFilmText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.base },
  cardGhost: { minWidth: 92, paddingHorizontal: 14, height: 42, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  cardGhostText: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  dots: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 6, marginTop: 14 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.color.surface3 },
  dotOn: { width: 18, backgroundColor: theme.color.brand },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, marginTop: 10 },
  linkText: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  moreLink: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', minHeight: 36 },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14, borderTopWidth: 1, borderTopColor: theme.color.border, backgroundColor: theme.color.surface },
  footerPrimary: { marginTop: 0 },
  footerLinks: { flexDirection: 'row', justifyContent: 'center', gap: 22, marginTop: 10 },
  root: { flex: 1, backgroundColor: theme.color.surface },
  projectLoadError: { fontFamily: theme.font.text, color: theme.color.onSurface2, textAlign: 'center', fontSize: theme.size.base, lineHeight: 21, marginBottom: 12 },
  recoveryNotice: { padding: 12, marginBottom: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, gap: 8 },
  recoveryText: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.sm, lineHeight: 17 },
  recoveryRetry: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 12 },
  hdrTitle: { fontFamily: theme.font.textBold, flex: 1, color: theme.color.onSurface, fontSize: theme.size.lg },
  metaCard: { padding: 20, borderRadius: theme.radius.lg, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, marginBottom: 20 },
  storyboardNoticeBox: { marginTop: -8, marginBottom: 18, padding: 12, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, gap: 10 },
  storyboardNotice: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, lineHeight: 19 },
  retryStoryboardHelp: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, lineHeight: 17 },
  retryStoryboard: { minHeight: 38, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, borderRadius: theme.radius.md, backgroundColor: theme.color.brandTint },
  retryStoryboardText: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  metaLabel: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, letterSpacing: 1.5 },
  metaTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xxl, marginTop: 8, letterSpacing: -0.5 },
  metaSub: { fontFamily: theme.font.text, color: theme.color.onSurface2, marginTop: 6, fontSize: theme.size.base },
  scanCard: { marginTop: 12, marginBottom: 10, padding: 15, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  scanLabel: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, textTransform: 'uppercase', letterSpacing: 0.5 },
  scanSummary: { fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.base, lineHeight: 20, marginTop: 6 },
  scanFallback: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, marginTop: 5 },
  scriptCard: { marginTop: 12, padding: 15, borderRadius: theme.radius.md, backgroundColor: theme.color.brandTint, borderWidth: 1, borderColor: theme.color.border },
  scriptLabel: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, textTransform: 'uppercase', letterSpacing: 0.5 },
  scriptText: { fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.base, lineHeight: 21, marginTop: 7 },
  bigCta: { height: 84, borderRadius: theme.radius.lg, overflow: 'hidden' },
  bigCtaInner: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  bigCtaText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  sectionTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl, letterSpacing: -0.3 },
  progress: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.base },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: theme.color.surface3, marginTop: 10, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: theme.color.brand },
  shotNum: { width: 32, height: 32, borderRadius: 16, backgroundColor: theme.color.brandTint, alignItems: 'center', justifyContent: 'center' },
  shotNumText: { fontFamily: theme.font.textBold, color: theme.color.brand },
  shotTitle: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.lg },
  shotDesc: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, marginTop: 4 },
  shotCaption: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, marginTop: 5 },
  shotTags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 8 },
  shotTag: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, backgroundColor: theme.color.surface3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: theme.radius.pill, textTransform: 'capitalize' },
  primary: { marginTop: 12, height: 56, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  primaryText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
});
