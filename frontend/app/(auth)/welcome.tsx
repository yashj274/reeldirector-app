// First screen after choosing the language: logo and one-tap sign-in choices.
// Apple / Google appear only when switched on in Supabase (src/oauth.ts); email always.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { APP_NAME } from '@/src/brand';
import { useT } from '@/src/i18n';
import { enabledProviders, signInWithProvider, type OAuthProvider } from '@/src/oauth';
import { PressScale } from '@/src/motion';
import { LivingBackground } from '@/src/LivingBackground';
import { theme } from '@/src/theme';

const LAST_METHOD_KEY = 'reeldirector:last_sign_in_method';
type Method = OAuthProvider | 'email';

export default function Welcome() {
  const t = useT();
  const router = useRouter();
  const [enabled, setEnabled] = useState<Record<OAuthProvider, boolean>>({ google: false, apple: false });
  const [last, setLast] = useState<Method | null>(null);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    void enabledProviders().then((value) => { if (active) setEnabled(value); });
    void AsyncStorage.getItem(LAST_METHOD_KEY).then((value) => {
      if (active && (value === 'google' || value === 'apple' || value === 'email')) setLast(value);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const remember = (method: Method) => { void AsyncStorage.setItem(LAST_METHOD_KEY, method).catch(() => {}); };

  const social = async (provider: OAuthProvider) => {
    if (busy) return;
    setBusy(provider);
    setErr('');
    remember(provider);
    try {
      const result = await signInWithProvider(provider);
      if (result === 'signed-in') router.replace('/(tabs)/dashboard');
    } catch (error: any) {
      setErr(error?.message || t('social_sign_in_failed'));
    } finally {
      if (Platform.OS !== 'web') setBusy(null);
    }
  };

  const badge = (method: Method) => (last === method ? (
    <View style={styles.badge}><Text style={styles.badgeText}>{t('last_used')}</Text></View>
  ) : null);

  // Apple first, as Apple's guidelines ask.
  const providers = (['apple', 'google'] as OAuthProvider[]).filter((provider) => enabled[provider]);

  return (
    <View style={styles.root} testID="welcome-screen">
      <LivingBackground>
        <Image source={require('../../assets/images/welcome-bg.jpg')} style={StyleSheet.absoluteFill}
          contentFit="cover" contentPosition="top" accessibilityIgnoresInvertColors />
      </LivingBackground>
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.brandRow} accessibilityRole="header">
          <Image source={require('../../assets/images/logo-mark.png')} style={styles.mark} contentFit="contain" />
          <Text style={styles.brand}>{APP_NAME}</Text>
        </View>

        <View style={styles.buttons}>
          {providers.map((provider) => (
            <View key={provider}>
              <PressScale onPress={() => void social(provider)} disabled={!!busy} accessibilityRole="button" feedback="press"
                style={[styles.light, busy && busy !== provider && styles.dim]}
                testID={`welcome-${provider}`}>
                {busy === provider ? <ActivityIndicator color={theme.color.black} /> : (
                  <>
                    <Ionicons name={provider === 'apple' ? 'logo-apple' : 'logo-google'} size={20} color={theme.color.black} />
                    <Text style={styles.lightText}>{provider === 'apple' ? t('continue_with_apple') : t('continue_with_google')}</Text>
                  </>
                )}
              </PressScale>
              {badge(provider)}
            </View>
          ))}
          <View>
            <PressScale onPress={() => { remember('email'); router.push('/(auth)/login'); }} accessibilityRole="button" feedback="tap"
              style={styles.dark} testID="welcome-email">
              <Text style={styles.darkText}>{t('continue_with_email')}</Text>
            </PressScale>
            {badge('email')}
          </View>
          {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerLink} onPress={() => router.push('/privacy' as any)} accessibilityRole="link">{t('privacy_policy')}</Text>
          <Text style={styles.footerLink} onPress={() => router.push('/terms' as any)} accessibilityRole="link">{t('terms_of_use')}</Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

const PILL = 58;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface, overflow: 'hidden' },
  safe: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 24, paddingBottom: 12, width: '100%', maxWidth: 480, alignSelf: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 48 },
  mark: { width: 38, height: 38 },
  brand: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: 34, letterSpacing: -0.8 },
  buttons: { gap: 12 },
  light: {
    height: PILL, borderRadius: PILL / 2, backgroundColor: theme.color.white,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
  },
  lightText: { fontFamily: theme.font.textBold, color: theme.color.black, fontSize: theme.size.lg },
  dark: {
    height: PILL, borderRadius: PILL / 2, backgroundColor: theme.color.surface3,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.color.border,
  },
  darkText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  dim: { opacity: 0.5 },
  badge: {
    position: 'absolute', top: -9, right: 22, paddingHorizontal: 9, paddingVertical: 3,
    borderRadius: 999, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border,
  },
  badgeText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.sm },
  err: { fontFamily: theme.font.text, color: theme.color.error, textAlign: 'center' },
  footer: { flexDirection: 'row', justifyContent: 'center', gap: 32, marginTop: 28, marginBottom: 8 },
  footerLink: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.base },
});
