import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  api,
  clearAuth, getUser, getCreatorSkillLevel, setCreatorSkillLevel, CreatorSkillLevel,
  getCreatorStyleProfile, saveCreatorStylePreferences, resetCreatorStyleProfile,
  CreatorStyleProfile, CreatorStyle, CreatorStyleMood,
} from '@/src/api';
import { theme } from '@/src/theme';
import { useT } from '@/src/i18n';
import { confirmAction, showAlert } from '@/src/dialog';
import { APP_NAME } from '@/src/brand';
import { setSkiaPreview, skiaPreviewOn } from '@/src/previewEngine';

export default function Profile() {
  const t = useT();
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);
  const [user, setUser] = useState<any>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [smoothPreview, setSmoothPreview] = useState(skiaPreviewOn);
  const [skill, setSkill] = useState<CreatorSkillLevel>('beginner');
  const [skillSaving, setSkillSaving] = useState(false);
  const [skillError, setSkillError] = useState('');
  const [styleProfile, setStyleProfile] = useState<CreatorStyleProfile | null>(null);
  const [styleSaving, setStyleSaving] = useState(false);
  const [styleError, setStyleError] = useState('');
  const [styleY, setStyleY] = useState(0);
  const [infoTopic, setInfoTopic] = useState<null | 'subscription' | 'downloads' | 'notifications' | 'help'>(null);

  useEffect(() => {
    void Promise.all([getUser(), getCreatorSkillLevel(), getCreatorStyleProfile()]).then(([profile, level, style]) => {
      setUser(profile);
      setSkill(level);
      setStyleProfile(style);
    });
    void api.adminAccess().then((profile) => setIsAdmin(profile?.is_admin === true)).catch(() => setIsAdmin(false));
  }, []);

  const saveSkill = async (level: CreatorSkillLevel) => {
    setSkillSaving(true);
    setSkillError('');
    try { await setCreatorSkillLevel(level); setSkill(level); }
    catch (error: any) { setSkillError(error?.message || 'Could not save this preference. Try again.'); }
    finally { setSkillSaving(false); }
  };

  const saveStyle = async (preferences: Partial<Pick<CreatorStyleProfile, 'style' | 'mood' | 'duration_seconds'>>) => {
    if (!styleProfile) return;
    setStyleSaving(true);
    setStyleError('');
    setStyleProfile({ ...styleProfile, ...preferences });
    try { setStyleProfile(await saveCreatorStylePreferences(preferences)); }
    catch (error: any) { setStyleError(error?.message || 'Could not save this preference. Try again.'); }
    finally { setStyleSaving(false); }
  };

  const resetStyle = async () => {
    if (!(await confirmAction(t('reset_style_profile'), t('reset_style_confirm'), t('reset'), t('cancel')))) return;
    void resetCreatorStyleProfile().then(() => getCreatorStyleProfile()).then(setStyleProfile)
      .catch((error: any) => setStyleError(error?.message || 'Could not reset this profile. Try again.'));
  };

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const deleteAccount = async () => {
    if (deleteText.trim().toUpperCase() !== 'DELETE' || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await api.deleteAccount();
      await clearAuth();
      setDeleteOpen(false);
      router.replace('/(auth)/login');
    } catch (error: any) {
      setDeleteError(error?.message || 'Could not delete your account. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const logout = async () => {
    await clearAuth();
    router.replace('/(auth)/login');
  };

  const sendFeedback = async () => {
    try {
      await Share.share({
        title: `${APP_NAME} feedback`,
        message: `Feedback about ${APP_NAME} beta:\n\n\nAccount: ${user?.email || 'not signed in'}`,
      });
    } catch {
      showAlert('Feedback', 'Your device could not open its share options. Please try again.');
    }
  };

  const info = {
    subscription: {
      title: t('subscription'),
      body: `Your current account is on the ${(user?.plan || 'free').toUpperCase()} plan. Paid plan management is not available in this beta.`,
    },
    downloads: {
      title: t('downloads'),
      body: 'Finished reels are saved with their projects. Open a project, then choose Download on its finished reel to save a copy to this device.',
    },
    notifications: {
      title: t('notifications'),
      body: 'Push notifications are not enabled in this beta, so there are no notification settings to change yet.',
    },
    help: {
      title: t('help_faq'),
      body: 'Create a project from Home or Projects, add a clear description, then follow the shot plan. Allow camera and microphone access to record. If live camera is unavailable, use “Record or choose a video.” Review clips and edit the reel before exporting. Your saved projects are available from the Projects tab.',
    },
  } as const;

  const row = (icon: keyof typeof Ionicons.glyphMap, label: string, testID: string, onPress: () => void) => (
    <Pressable style={styles.row} onPress={onPress} testID={testID} accessibilityRole="button">
      <Ionicons name={icon} size={20} color={theme.color.onSurface} />
      <Text style={styles.rowText}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={theme.color.onSurface3} />
    </Pressable>
  );

  return (
    <View style={styles.root} testID="profile-screen">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} contentContainerStyle={{ padding: 20, paddingBottom: 140 }}>
          <Text style={styles.title}>{t('profile')}</Text>

          <View style={styles.card}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{(user?.name?.[0] || 'D').toUpperCase()}</Text>
            </View>
            <Text style={styles.name}>{user?.name || 'Director'}</Text>
            <Text style={styles.email}>{user?.email || ''}</Text>
            <View style={styles.planPill}>
              <Text style={styles.planText}>{(user?.plan || 'free').toUpperCase()} PLAN</Text>
            </View>
          </View>

          <Text style={styles.section}>{t('preferences')}</Text>
          <View style={styles.list}>
            {row('language-outline', t('language'), 'profile-language', () => router.push('/settings/language'))}
            {row('color-palette-outline', t('editing_style'), 'profile-editing-style', () => scrollRef.current?.scrollTo({ y: styleY, animated: true }))}
          </View>
          <View style={styles.skillPicker}>
            <Text style={styles.skillTitle}>{t('creator_skill_level')}</Text>
            <Text style={styles.skillHelp}>{t('skill_help')}</Text>
            <View style={styles.skillOptions}>
              {(['beginner', 'creator', 'pro'] as CreatorSkillLevel[]).map((level) => (
                <Pressable key={level} onPress={() => void saveSkill(level)} disabled={skillSaving}
                  style={[styles.skillOption, skill === level && styles.skillOptionOn]}
                  accessibilityRole="button" accessibilityState={{ selected: skill === level, disabled: skillSaving }}
                  testID={`profile-skill-${level}`}>
                  <Text style={[styles.skillOptionText, skill === level && styles.skillOptionTextOn]}>{t(level)}</Text>
                </Pressable>
              ))}
            </View>
            {!!skillError && <Text style={styles.skillError} accessibilityRole="alert">{skillError}</Text>}
          </View>

          <View onLayout={(event) => setStyleY(Math.max(0, event.nativeEvent.layout.y - 16))} style={styles.styleCard} testID="creator-style-profile">
            <Text style={styles.skillTitle}>{t('my_creator_style')}</Text>
            <Text style={styles.skillHelp}>{t('creator_style_help')}</Text>
            {styleProfile && <>
              <Text style={styles.styleLabel}>{t('style_label')}</Text>
              <View style={styles.preferenceOptions}>
                {(['cinematic', 'fast_pace', 'minimal', 'editorial', 'luxury', 'action'] as CreatorStyle[]).map((style) => (
                  <Pressable key={style} onPress={() => void saveStyle({ style })} disabled={styleSaving}
                    style={[styles.preferenceOption, styleProfile.style === style && styles.skillOptionOn]}
                    accessibilityRole="button" accessibilityState={{ selected: styleProfile.style === style, disabled: styleSaving }}
                    testID={`profile-style-${style}`}>
                    <Text style={[styles.skillOptionText, styleProfile.style === style && styles.skillOptionTextOn]}>{t(`style_${style}`)}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.styleLabel}>{t('mood')}</Text>
              <View style={styles.preferenceOptions}>
                {(['Cinematic', 'Emotional', 'Energetic', 'Luxury', 'Minimal', 'Warm'] as CreatorStyleMood[]).map((mood) => (
                  <Pressable key={mood} onPress={() => void saveStyle({ mood })} disabled={styleSaving}
                    style={[styles.preferenceOption, styleProfile.mood === mood && styles.skillOptionOn]}
                    accessibilityRole="button" accessibilityState={{ selected: styleProfile.mood === mood, disabled: styleSaving }}
                    testID={`profile-mood-${mood.toLowerCase()}`}>
                    <Text style={[styles.skillOptionText, styleProfile.mood === mood && styles.skillOptionTextOn]}>{t(`mood_${mood.toLowerCase()}`)}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.styleLabel}>{t('preferred_duration')}</Text>
              <View style={styles.preferenceOptions}>
                {[15, 20, 30, 45, 60].map((duration) => (
                  <Pressable key={duration} onPress={() => void saveStyle({ duration_seconds: duration })} disabled={styleSaving}
                    style={[styles.durationOption, styleProfile.duration_seconds === duration && styles.skillOptionOn]}
                    accessibilityRole="button" accessibilityState={{ selected: styleProfile.duration_seconds === duration, disabled: styleSaving }}
                    testID={`profile-duration-${duration}`}>
                    <Text style={[styles.skillOptionText, styleProfile.duration_seconds === duration && styles.skillOptionTextOn]}>{duration}s</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.profileSummary} testID="creator-style-summary">
                {styleProfile.project_count
                  ? t('creator_style_learned').replace('{count}', String(styleProfile.project_count))
                    .replace('{category}', t(`shoot_type_${styleProfile.category}`) || styleProfile.category)
                    .replace('{goal}', t(`goal_${styleProfile.goal}`))
                    .replace('{pacing}', t(`pacing_${styleProfile.pacing}`))
                    .replace('{text}', t(`text_amount_${styleProfile.text_amount}`))
                    .replace('{movements}', styleProfile.movements.map((movement) => t(`move_${movement}`)).join(', ') || t('not_enough_data'))
                  : t('creator_style_empty')}
              </Text>
            </>}
            {!!styleError && <Text style={styles.skillError} accessibilityRole="alert">{styleError}</Text>}
            <Pressable onPress={resetStyle} style={styles.resetButton} testID="profile-reset-style">
              <Text style={styles.resetText}>{t('reset_style_profile')}</Text>
            </Pressable>
          </View>

          <Text style={styles.section}>{t('account')}</Text>
          <View style={styles.list}>
            {row('card-outline', t('subscription'), 'profile-subscription', () => setInfoTopic('subscription'))}
            {row('cloud-download-outline', t('downloads'), 'profile-downloads', () => setInfoTopic('downloads'))}
            {row('notifications-outline', t('notifications'), 'profile-notifications', () => setInfoTopic('notifications'))}
            {Platform.OS !== 'web' ? row('sparkles-outline', `Smooth preview (beta): ${smoothPreview ? 'On' : 'Off'}`, 'profile-smooth-preview', () => {
              const next = !smoothPreview;
              setSmoothPreview(next);
              void setSkiaPreview(next);
            }) : null}
          </View>

          <Text style={styles.section}>{t('support')}</Text>
          <View style={styles.list}>
            {row('help-circle-outline', t('help_faq'), 'profile-help', () => setInfoTopic('help'))}
            {row('chatbubble-outline', t('send_feedback'), 'profile-feedback', () => void sendFeedback())}
            {row('shield-checkmark-outline', t('privacy_policy'), 'profile-privacy', () => router.push('/privacy' as any))}
            {row('document-text-outline', t('terms_of_use'), 'profile-terms', () => router.push('/terms' as any))}
          </View>

          {isAdmin && <>
            <Text style={styles.section}>Administration</Text>
            <View style={styles.list}>
              {row('speedometer-outline', 'Admin console', 'profile-admin', () => router.push('/admin' as any))}
            </View>
          </>}

          <Pressable style={styles.logout} onPress={logout} testID="profile-logout-button">
            <Text style={styles.logoutText}>{t('log_out')}</Text>
          </Pressable>
          <Pressable style={styles.deleteLink} onPress={() => { setDeleteText(''); setDeleteError(''); setDeleteOpen(true); }}
            accessibilityRole="button" testID="profile-delete-account">
            <Text style={styles.deleteLinkText}>{t('delete_account')}</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
      <Modal visible={deleteOpen} transparent animationType="fade" onRequestClose={() => setDeleteOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.infoCard} accessibilityViewIsModal testID="profile-delete-modal">
            <Text style={styles.infoTitle}>{t('delete_account')}</Text>
            <Text style={styles.infoBody}>{t('delete_account_body')}</Text>
            <Text style={[styles.infoBody, { marginTop: 12 }]}>{t('delete_account_type')}</Text>
            <TextInput value={deleteText} onChangeText={setDeleteText} autoCapitalize="characters" autoCorrect={false}
              placeholder="DELETE" placeholderTextColor={theme.color.onSurface3} style={styles.deleteInput}
              accessibilityLabel={t('delete_account_type')} testID="profile-delete-input" />
            {!!deleteError && <Text style={[styles.infoBody, { color: theme.color.error, marginTop: 8 }]}>{deleteError}</Text>}
            <Pressable style={[styles.deleteConfirm, (deleteText.trim().toUpperCase() !== 'DELETE' || deleting) && { opacity: 0.45 }]}
              onPress={() => void deleteAccount()} disabled={deleteText.trim().toUpperCase() !== 'DELETE' || deleting}
              accessibilityRole="button" testID="profile-delete-confirm">
              {deleting ? <ActivityIndicator color={theme.color.white} /> : <Text style={styles.infoCloseText}>{t('delete_account_forever')}</Text>}
            </Pressable>
            <Pressable style={styles.infoAction} onPress={() => setDeleteOpen(false)} disabled={deleting} accessibilityRole="button" testID="profile-delete-cancel">
              <Text style={[styles.infoCloseText, { color: theme.color.brand }]}>{t('cancel')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Modal visible={infoTopic !== null} transparent animationType="fade" onRequestClose={() => setInfoTopic(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.infoCard} accessibilityViewIsModal>
            <Text style={styles.infoTitle}>{infoTopic ? info[infoTopic].title : ''}</Text>
            <ScrollView style={styles.infoScroll}>
              <Text style={styles.infoBody}>{infoTopic ? info[infoTopic].body : ''}</Text>
            </ScrollView>
            {infoTopic === 'downloads' && <Pressable style={styles.infoAction} onPress={() => { setInfoTopic(null); router.push('/(tabs)/projects'); }} accessibilityRole="button" testID="profile-downloads-projects">
              <Text style={styles.infoCloseText}>{t('all_projects')}</Text>
            </Pressable>}
            <Pressable style={styles.infoClose} onPress={() => setInfoTopic(null)} accessibilityRole="button" testID="profile-info-close">
              <Text style={styles.infoCloseText}>{t('cancel')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  title: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xxl, letterSpacing: -0.8, marginBottom: 20 },
  card: {
    alignItems: 'center', padding: 24, borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, marginBottom: 24,
  },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  avatarText: { fontFamily: theme.font.display, color: theme.color.white, fontSize: theme.size.xxl },
  name: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl },
  email: { fontFamily: theme.font.text, color: theme.color.onSurface2, marginTop: 4 },
  planPill: { marginTop: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: theme.radius.pill, backgroundColor: theme.color.brandTint },
  planText: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, letterSpacing: 1 },
  section: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, marginBottom: 8, marginLeft: 4, textTransform: 'uppercase', letterSpacing: 1 },
  list: { borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, marginBottom: 24, overflow: 'hidden' },
  skillPicker: { marginTop: -12, marginBottom: 24, padding: 16, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  styleCard: { marginTop: -12, marginBottom: 24, padding: 16, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  skillTitle: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base },
  skillHelp: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, marginTop: 4 },
  skillOptions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  preferenceOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  skillOption: { flex: 1, minHeight: 40, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border, alignItems: 'center', justifyContent: 'center' },
  preferenceOption: { minWidth: 88, minHeight: 38, paddingHorizontal: 12, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.color.border, alignItems: 'center', justifyContent: 'center' },
  durationOption: { minWidth: 48, minHeight: 38, paddingHorizontal: 10, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.color.border, alignItems: 'center', justifyContent: 'center' },
  styleLabel: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.sm, marginTop: 18 },
  profileSummary: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.sm, lineHeight: 18, marginTop: 16, padding: 12, borderRadius: theme.radius.sm, backgroundColor: theme.color.surface3 },
  resetButton: { alignSelf: 'flex-start', marginTop: 14, paddingVertical: 6 },
  resetText: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  skillOptionOn: { borderColor: theme.color.brand, backgroundColor: theme.color.brandTint },
  skillOptionText: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.base },
  skillOptionTextOn: { color: theme.color.brand },
  skillError: { fontFamily: theme.font.text, color: theme.color.error, marginTop: 8, fontSize: theme.size.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: theme.color.divider },
  rowText: { fontFamily: theme.font.text, flex: 1, color: theme.color.onSurface, fontSize: theme.size.lg },
  logout: { marginTop: 20, height: 52, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.color.border },
  logoutText: { fontFamily: theme.font.textBold, color: theme.color.error },
  deleteLink: { marginTop: 14, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  deleteLinkText: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, textDecorationLine: 'underline' },
  deleteInput: { marginTop: 10, height: 48, paddingHorizontal: 14, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border, backgroundColor: theme.color.surface3, color: theme.color.onSurface, fontFamily: theme.font.textBold, letterSpacing: 2 },
  deleteConfirm: { minHeight: 46, marginTop: 16, borderRadius: theme.radius.md, backgroundColor: theme.color.error, alignItems: 'center', justifyContent: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: theme.color.scrimStrong, justifyContent: 'center', padding: 22 },
  infoCard: { maxHeight: '75%', width: '100%', maxWidth: 520, alignSelf: 'center', borderRadius: theme.radius.lg, padding: 20, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  infoTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl, marginBottom: 12 },
  infoScroll: { flexShrink: 1 },
  infoBody: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.lg, lineHeight: 23 },
  infoAction: { minHeight: 46, marginTop: 16, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  infoClose: { minHeight: 46, marginTop: 16, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  infoCloseText: { fontFamily: theme.font.textBold, color: theme.color.white },
});
