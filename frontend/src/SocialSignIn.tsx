// "Continue with Apple / Google" buttons for the login and sign-up screens.
// Each button appears only when that provider is switched on in Supabase.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';

import { enabledProviders, signInWithProvider, type OAuthProvider } from '@/src/oauth';
import { theme } from '@/src/theme';
import { useT } from '@/src/i18n';

export function SocialSignIn({ onError }: { onError: (message: string | null) => void }) {
  const t = useT();
  const router = useRouter();
  const [enabled, setEnabled] = useState<Record<OAuthProvider, boolean>>({ google: false, apple: false });
  const [busy, setBusy] = useState<OAuthProvider | null>(null);

  useEffect(() => {
    let active = true;
    void enabledProviders().then((value) => { if (active) setEnabled(value); });
    return () => { active = false; };
  }, []);

  const start = async (provider: OAuthProvider) => {
    if (busy) return;
    setBusy(provider);
    onError(null);
    try {
      const result = await signInWithProvider(provider);
      if (result === 'signed-in') router.replace('/(tabs)/dashboard');
      // 'redirecting' (web): the browser is leaving for the provider's page.
    } catch (error: any) {
      onError(error?.message || t('social_sign_in_failed'));
    } finally {
      // On web the page is navigating away; keep the spinner until it does.
      if (Platform.OS !== 'web') setBusy(null);
    }
  };

  // Apple first, as Apple's guidelines ask on iOS.
  const providers = (['apple', 'google'] as OAuthProvider[]).filter((provider) => enabled[provider]);
  if (!providers.length) return null;

  return (
    <View style={styles.wrap} testID="social-sign-in">
      {providers.map((provider) => (
        <Pressable key={provider} onPress={() => void start(provider)} disabled={!!busy}
          style={[styles.button, provider === 'apple' ? styles.apple : styles.google, busy && busy !== provider && { opacity: 0.5 }]}
          accessibilityRole="button" testID={`social-${provider}`}>
          {busy === provider ? (
            <ActivityIndicator color={provider === 'apple' ? theme.color.black : theme.color.onSurface} />
          ) : (
            <>
              <Ionicons name={provider === 'apple' ? 'logo-apple' : 'logo-google'} size={20}
                color={provider === 'apple' ? theme.color.black : theme.color.onSurface} />
              <Text style={[styles.label, provider === 'apple' && { color: theme.color.black }]}>
                {provider === 'apple' ? t('continue_with_apple') : t('continue_with_google')}
              </Text>
            </>
          )}
        </Pressable>
      ))}
      <View style={styles.dividerRow}>
        <View style={styles.line} />
        <Text style={styles.or}>{t('or_use_email')}</Text>
        <View style={styles.line} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10, marginBottom: 6 },
  button: { height: 52, borderRadius: theme.radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  apple: { backgroundColor: theme.color.white },
  google: { backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  label: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6, marginBottom: 4 },
  line: { flex: 1, height: 1, backgroundColor: theme.color.border },
  or: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm },
});
