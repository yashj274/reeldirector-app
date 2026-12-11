import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, friendlyAuthError } from '@/src/api';
import { hasSupabaseConfig, IS_PREVIEW_BUILD } from '@/src/supabase';
import Ionicons from '@expo/vector-icons/Ionicons';
import { theme } from '@/src/theme';
import { useT } from '@/src/i18n';
import { APP_NAME } from '@/src/brand';
import { SocialSignIn } from '@/src/SocialSignIn';

export default function Login() {
  const t = useT();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (!email || !password) { setErr('Enter email and password'); return; }
    setBusy(true); setErr(null);
    try {
      await api.login(email.trim().toLowerCase(), password);
      router.replace('/(tabs)/dashboard');
    } catch (e: any) { setErr(friendlyAuthError(e, 'sign in')); }
    finally { setBusy(false); }
  };

  return (
    <View style={styles.root} testID="login-screen">
      <Image
        source={{ uri: 'https://images.pexels.com/photos/13327382/pexels-photo-13327382.jpeg?auto=compress&cs=tinysrgb&w=720' }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
      />
      <LinearGradient colors={[theme.color.scrim, theme.color.glass, theme.color.surface]} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{ flex: 1 }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/(auth)/welcome' as any))}
          style={styles.back} accessibilityRole="button" accessibilityLabel="Go back" hitSlop={10} testID="login-back">
          <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
        </Pressable>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1, justifyContent: 'flex-end', padding: 24 }}
        >
          <Text style={styles.brand}>{APP_NAME}</Text>
          <Text style={styles.title}>{t('welcome_back')}</Text>
          <Text style={styles.sub}>{t('signin_subtitle')}</Text>
          {IS_PREVIEW_BUILD && !hasSupabaseConfig() ? (
            <Text style={styles.err} testID="preview-build-notice">
              This is a test build of a code change. It is not connected to real accounts or data.
            </Text>
          ) : null}

          <SocialSignIn onError={setErr} />

          <View style={styles.input}>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder={t('email')}
              placeholderTextColor={theme.color.onSurface3}
              autoCapitalize="none"
              keyboardType="email-address"
              style={styles.text}
              testID="login-email-input"
            />
          </View>
          <View style={styles.input}>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder={t('password')}
              placeholderTextColor={theme.color.onSurface3}
              secureTextEntry
              style={styles.text}
              testID="login-password-input"
            />
          </View>

          <Pressable style={styles.forgot} onPress={() => router.push('/(auth)/reset-password' as any)} testID="login-forgot-password">
            <Text style={styles.forgotText}>{t('forgot_password')}</Text>
          </Pressable>

          {err && <Text style={styles.err} testID="login-error">{err}</Text>}

          <Pressable style={styles.primary} onPress={submit} disabled={busy} testID="login-submit-button">
            {busy ? <ActivityIndicator color={theme.color.white} /> : <Text style={styles.primaryText}>{t('sign_in')}</Text>}
          </Pressable>

          <Pressable onPress={() => router.push('/(auth)/signup')} testID="login-goto-signup">
            <Text style={styles.link}>{t('new_here')} <Text style={{ color: theme.color.brand }}>{t('create_account')}</Text></Text>
          </Pressable>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  brand: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl, marginBottom: 40, letterSpacing: -0.5 },
  title: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xxl, letterSpacing: -1 },
  sub: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.lg, marginTop: 8, marginBottom: 32 },
  input: {
    backgroundColor: theme.color.surface3, borderRadius: theme.radius.md,
    paddingHorizontal: 16, marginBottom: 12, height: 56, justifyContent: 'center',
    borderWidth: 1, borderColor: theme.color.border,
  },
  text: { fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.lg },
  primary: {
    marginTop: 12, height: 56, borderRadius: theme.radius.md,
    backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center',
  },
  primaryText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
  link: { fontFamily: theme.font.text, color: theme.color.onSurface2, textAlign: 'center', marginTop: 20 },
  forgot: { alignSelf: 'flex-end', paddingVertical: 3 },
  forgotText: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  err: { fontFamily: theme.font.text, color: theme.color.error, marginBottom: 8 },
  back: { position: 'absolute', top: 8, left: 16, zIndex: 2, padding: 4 },
});
