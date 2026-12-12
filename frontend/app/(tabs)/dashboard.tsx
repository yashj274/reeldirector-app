import { useRouter } from 'expo-router';
import { shotProgress } from '@/src/shotFlow';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { api, getUser } from '@/src/api';
import { theme } from '@/src/theme';
import { FadeUp, PressScale, Sheen } from '@/src/motion';
import { SkeletonScreen } from '@/src/Skeleton';
import { labelFor, useT } from '@/src/i18n';

export default function Dashboard() {
  const t = useT();
  const router = useRouter();
  const [templates, setTemplates] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const freshLoaded = useRef(false);

  const load = useCallback(async () => {
    try {
      const [t, p, u] = await Promise.all([api.templates(), api.listProjects(5), getUser()]);
      freshLoaded.current = true;
      setTemplates(t); setProjects(p); setUser(u);
      setLoadError('');
    } catch (e: any) {
      console.warn('Dashboard load failed:', e);
      setLoadError(e?.message || 'Could not load your projects. Check your connection and try again.');
    }
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  useEffect(() => {
    let active = true;
    // Paint the last known projects right away, then refresh from Supabase.
    // The backend warm-up runs in the background from the root layout and
    // nothing here waits for it.
    void Promise.all([api.cachedProjectList(5), api.templates(), getUser()]).then(([cached, t, u]) => {
      if (!active || freshLoaded.current || !cached.length) return;
      setProjects(cached); setTemplates(t); setUser(u);
      setLoading(false);
    }).catch(() => {});
    void load();
    return () => { active = false; };
  }, [load]);

  const onNewProject = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push('/project/new');
  };

  const onTemplate = (tpl: any) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({ pathname: '/project/new', params: { template: tpl.id, mood: tpl.mood, style: tpl.style, duration: String(tpl.duration) } });
  };

  if (loading) {
    return (
      <View style={styles.root}>
        <SkeletonScreen />
      </View>
    );
  }

  return (
    <View style={styles.root} testID="dashboard-screen">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ paddingBottom: 140 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} tintColor={theme.color.brand}
              onRefresh={() => { setRefreshing(true); load(); }} />
          }
        >
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.hello} testID="dashboard-greeting">{user?.first_name ? t('dashboard_hello').replace('{name}', user.first_name) : t('dashboard_hello_there')}</Text>
              <Text style={styles.title}>{t('ready_magic')}</Text>
            </View>
            <Pressable style={styles.avatar} onPress={() => router.push('/(tabs)/profile')} testID="dashboard-avatar">
              {user?.first_name
                ? <Text style={styles.avatarText}>{user.first_name[0].toUpperCase()}</Text>
                : <Ionicons name="person" size={20} color={theme.color.onSurface} />}
            </Pressable>
          </View>

          {loadError ? (
            <View style={styles.loadError} testID="dashboard-load-error">
              <Text style={styles.loadErrorText}>{loadError}</Text>
              <Pressable onPress={() => { setRefreshing(true); load(); }} testID="dashboard-retry-button">
                <Text style={styles.loadErrorAction}>{t('try_again')}</Text>
              </Pressable>
              {/sign in|session/i.test(loadError) ? (
                <Pressable onPress={() => router.replace('/(auth)/login')} testID="dashboard-sign-in-again">
                  <Text style={styles.loadErrorAction}>{t('sign_in_again')}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {(() => {
            const active = projects.find((p) => p && p.status !== 'exported');
            if (!active) return null;
            const { total, skipped, filmed } = shotProgress(Array.isArray(active.storyboard) ? active.storyboard : [], Array.isArray(active.clips) ? active.clips : []);
            const shots = Math.max(0, total - skipped);
            const shotCount = Math.min(filmed, shots);
            const progress = shots > 0 ? shotCount / shots : 0;
            const next = active.status === 'draft' ? t('continue_next_plan')
              : shots > 0 && shotCount >= shots ? t('continue_next_edit')
              : t('continue_next_shoot').replace('{done}', String(shotCount)).replace('{total}', String(shots));
            return (
              <FadeUp index={0}>
              <PressScale style={styles.continueCard} scaleTo={0.985} feedback="tap" onPress={() => router.push(`/project/${active.id}`)}
                accessibilityRole="button" accessibilityLabel={`${t('continue_your_reel')}: ${active.title}`}
                testID="dashboard-continue-card">
                <View style={styles.continueThumb}>
                  {active.thumbnail_url ? (
                    <Image source={{ uri: active.thumbnail_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Ionicons name="videocam" size={22} color={theme.color.brand} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.continueEyebrow}>{t('continue_your_reel')}</Text>
                  <Text style={styles.continueTitle} numberOfLines={1}>{active.title}</Text>
                  <Text style={styles.continueMeta} numberOfLines={1}>{next}</Text>
                  {shots > 0 && (
                    <View style={styles.continueTrack}>
                      <View style={[styles.continueFill, { width: `${Math.round(progress * 100)}%` }]} />
                    </View>
                  )}
                </View>
                <View style={styles.continueGo}>
                  <Ionicons name="play" size={16} color={theme.color.white} />
                </View>
              </PressScale>
              </FadeUp>
            );
          })()}

          <FadeUp index={1}>
          <PressScale style={styles.cta} scaleTo={0.98} feedback="press" onPress={onNewProject} testID="dashboard-new-project-button">
            <LinearGradient colors={[theme.color.brand, theme.color.brandDim]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill} />
            <View style={styles.ctaInner}>
              <View style={{ flex: 1 }}>
                <Text style={styles.ctaTitle}>{t('start_new_reel')}</Text>
                <Text style={styles.ctaSub}>{t('ai_plans_directs_edits')}</Text>
              </View>
              <View style={styles.ctaIcon}>
                <Ionicons name="arrow-forward" size={22} color={theme.color.white} />
              </View>
            </View>
            <Sheen />
          </PressScale>
          </FadeUp>

          <Text style={styles.sectionTitle}>{t('cinematic_templates')}</Text>
          <FlatList
            data={templates}
            horizontal
            keyExtractor={(t) => t.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
            renderItem={({ item, index }) => (
              <FadeUp index={index} delay={120}>
              <PressScale style={styles.tpl} scaleTo={0.96} feedback="tap" onPress={() => onTemplate(item)} testID={`template-card-${item.id}`}>
                <Image source={{ uri: item.image }} style={StyleSheet.absoluteFill} contentFit="cover" />
                <LinearGradient colors={[theme.color.transparent, theme.color.glass]} style={StyleSheet.absoluteFill} />
                {/* Fixed-height title area so every card's title starts on the same line. */}
                <View style={styles.tplText}>
                  <View style={styles.tplNameBox}>
                    <Text style={styles.tplName} numberOfLines={2}>{t(`template_${item.id}`)}</Text>
                  </View>
                  <Text style={styles.tplMood} numberOfLines={2}>{t(`template_mood_${item.id}`)} · {item.duration}s</Text>
                </View>
              </PressScale>
              </FadeUp>
            )}
          />

          <View style={styles.recentHead}>
            <Text style={[styles.sectionTitle, styles.sectionTitleInRow]}>{t('recent_projects')}</Text>
            <Pressable onPress={() => router.push('/(tabs)/projects')}>
              <Text style={{ fontFamily: theme.font.textBold, color: theme.color.brand }}>{t('see_all')}</Text>
            </Pressable>
          </View>

          {projects.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="film-outline" size={40} color={theme.color.onSurface3} />
              <Text style={styles.emptyText}>{t('first_masterpiece')}</Text>
              <PressScale onPress={onNewProject} feedback="press" style={styles.emptyCta} accessibilityRole="button" testID="dashboard-empty-new">
                <Ionicons name="sparkles" size={16} color={theme.color.white} />
                <Text style={styles.emptyCtaText}>{t('make_first_reel')}</Text>
              </PressScale>
            </View>
          ) : (
            <View style={{ paddingHorizontal: 20, gap: 12 }}>
              {projects.slice(0, 5).map((p, index) => (
                <FadeUp key={p.id} index={index} delay={200}>
                <PressScale style={styles.projRow} scaleTo={0.985}
                  onPress={() => router.push(`/project/${p.id}`)}
                  testID={`project-row-${p.id}`}>
                  <View style={styles.projThumb}>
                    {p.thumbnail_url ? (
                      <Image source={{ uri: p.thumbnail_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    ) : (
                      <Ionicons name="film" size={22} color={theme.color.onSurface3} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.projTitle} numberOfLines={1}>{p.title}</Text>
                    <Text style={styles.projMeta}>{labelFor('shoot_type', p.shoot_type)} · {t(`project_status_${p.status}`)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={theme.color.onSurface3} />
                </PressScale>
                </FadeUp>
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyCta: { marginTop: 14, height: 44, paddingHorizontal: 18, borderRadius: theme.radius.pill, backgroundColor: theme.color.brand, flexDirection: 'row', alignItems: 'center', gap: 8 },
  emptyCtaText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.base },
  continueCard: { marginHorizontal: 20, marginBottom: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: theme.radius.lg, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  continueThumb: { width: 56, height: 72, borderRadius: theme.radius.md, overflow: 'hidden', backgroundColor: theme.color.brandTint, alignItems: 'center', justifyContent: 'center' },
  continueEyebrow: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, letterSpacing: 0.3, textTransform: 'uppercase' },
  continueTitle: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.lg, marginTop: 3 },
  continueMeta: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.sm, marginTop: 3 },
  continueTrack: { height: 4, borderRadius: 2, backgroundColor: theme.color.surface3, marginTop: 8, overflow: 'hidden' },
  continueFill: { height: 4, borderRadius: 2, backgroundColor: theme.color.brand },
  continueGo: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  root: { flex: 1, backgroundColor: theme.color.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20 },
  hello: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base },
  title: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xxl, marginTop: 4, letterSpacing: -0.8 },
  avatar: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: theme.color.surface3,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.color.border,
  },
  avatarText: { fontFamily: theme.font.textBold, color: theme.color.onSurface },
  cta: {
    marginHorizontal: 20, height: 108, borderRadius: theme.radius.lg,
    overflow: 'hidden', marginBottom: 28,
  },
  ctaInner: { flex: 1, flexDirection: 'row', alignItems: 'center', padding: 20 },
  ctaTitle: { fontFamily: theme.font.display, color: theme.color.white, fontSize: theme.size.xxl, letterSpacing: -0.4 },
  ctaSub: { fontFamily: theme.font.text, color: theme.color.onVideo, marginTop: 4, fontSize: theme.size.base },
  ctaIcon: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: theme.color.glassStrong,
    alignItems: 'center', justifyContent: 'center',
  },
  sectionTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl, paddingHorizontal: 20, marginBottom: 12, letterSpacing: -0.3 },
  tpl: {
    width: 180, height: 220, borderRadius: theme.radius.lg, overflow: 'hidden',
    backgroundColor: theme.color.surface2,
  },
  tplText: { position: 'absolute', bottom: 14, left: 14, right: 14 },
  tplNameBox: { height: 42, justifyContent: 'flex-start' },
  tplName: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg, lineHeight: 21 },
  tplMood: { fontFamily: theme.font.text, color: theme.color.onVideoMuted, fontSize: theme.size.sm, lineHeight: 16, height: 32, marginTop: 4, textTransform: 'uppercase', letterSpacing: 1 },
  // The row already has the 20px inset, so its title must not add another (it lined up 20px right of the other headers).
  recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, marginTop: 32, marginBottom: 12 },
  sectionTitleInRow: { paddingHorizontal: 0, marginBottom: 0 },
  empty: { padding: 40, alignItems: 'center', gap: 12 },
  emptyText: { fontFamily: theme.font.text, color: theme.color.onSurface2 },
  loadError: { marginHorizontal: 20, marginTop: 18, padding: 14, borderRadius: 12, backgroundColor: theme.color.errorTint, borderWidth: 1, borderColor: theme.color.errorBorder, gap: 8 },
  loadErrorText: { fontFamily: theme.font.text, color: theme.color.error, fontSize: theme.size.base, lineHeight: 20 },
  loadErrorAction: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  projRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: theme.color.surface2, borderRadius: theme.radius.md,
    padding: 12, borderWidth: 1, borderColor: theme.color.border,
  },
  projThumb: {
    width: 56, height: 56, borderRadius: 8, backgroundColor: theme.color.surface3,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  projTitle: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.lg },
  projMeta: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, marginTop: 3, textTransform: 'capitalize' },
});
