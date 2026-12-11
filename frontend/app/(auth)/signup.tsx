import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable,
  StyleSheet, Text, TextInput, View, ScrollView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, friendlyAuthError } from '@/src/api';
import { theme } from '@/src/theme';
import { useT } from '@/src/i18n';
import { APP_NAME } from '@/src/brand';
import { SocialSignIn } from '@/src/SocialSignIn';
import { checkBirthDate, formatBirthInput } from '@/src/ageGate';
import { passwordProblem } from '@/src/passwordRules';

export default function Signup() {
  const t = useT();
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async () => {
    if (!name || !email || !password) { setErr('Fill all fields'); return; }
    const weak = passwordProblem(password, email);
    if (weak) { setErr(weak); return; }
    const age = checkBirthDate(birth);
    if (age === 'invalid' || age === 'future') { setErr(t('age_enter_birth_date')); return; }
    if (age === 'child') { setErr(t('age_under_18')); return; }
    setBusy(true); setErr(null); setInfo(null);
    try {
      const r = await api.signup(email.trim().toLowerCase(), password, name, new Date().toISOString());
      if (r.requiresEmailConfirmation) {
        setInfo('Account created. Check your email to confirm it, then sign in.');
        return;
      }
      router.replace('/(tabs)/dashboard');
    } catch (e: any) { setErr(friendlyAuthError(e, 'create account')); }
    finally { setBusy(false); }
  };

  return (
    <View style={styles.root} testID="signup-screen">
      <Image
        source={{ uri: 'https://images.unsplash.com/photo-1534196213718-bd643e406be4?w=720&q=70&auto=format&fit=crop' }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
      />
      <LinearGradient colors={[theme.color.scrim, theme.color.glass, theme.color.surface]} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', padding: 24 }}>
            <Text style={styles.brand}>{APP_NAME}</Text>
            <Text style={styles.title}>{t('create_account_title')}</Text>
            <Text style={styles.sub}>{t('signup_subtitle')}</Text>

            <SocialSignIn onError={setErr} />

            <View style={styles.input}>
              <TextInput value={name} onChangeText={setName} placeholder={t('full_name')}
                placeholderTextColor={theme.color.onSurface3} style={styles.text}
                testID="signup-name-input" />
            </View>
            <View style={styles.input}>
              <TextInput value={email} onChangeText={setEmail} placeholder={t('email')}
                placeholderTextColor={theme.color.onSurface3} autoCapitalize="none"
                keyboardType="email-address" style={styles.text}
                testID="signup-email-input" />
            </View>
            <View style={styles.input}>
              <TextInput value={password} onChangeText={setPassword} placeholder={`${t('password')} (8+)`}
                placeholderTextColor={theme.color.onSurface3} secureTextEntry style={styles.text}
                testID="signup-password-input" />
            </View>

            <View style={styles.input}>
              <TextInput value={birth} onChangeText={(text) => setBirth(formatBirthInput(text))}
                placeholder={t('age_birth_placeholder')} placeholderTextColor={theme.color.onSurface3}
                keyboardType="number-pad" maxLength={10} style={styles.text} testID="signup-birth-input"
                accessibilityLabel={t('age_birth_label')} />
            </View>
            <Text style={styles.hint}>{t('age_birth_hint')}</Text>

            {err && <Text style={styles.err} testID="signup-error">{err}</Text>}
            {info && <Text style={styles.info} testID="signup-info">{info}</Text>}

            <Pressable style={styles.primary} onPress={submit} disabled={busy} testID="signup-submit-button">
              {busy ? <ActivityIndicator color={theme.color.white} /> : <Text style={styles.primaryText}>{t('create_account')}</Text>}
            </Pressable>

            <Text style={styles.legal} testID="signup-legal">
              {t('agree_terms')}{' '}
              <Text style={styles.legalLink} onPress={() => router.push('/terms' as any)} accessibilityRole="link">{t('terms_of_use')}</Text>
              {' '}{t('and_word')}{' '}
              <Text style={styles.legalLink} onPress={() => router.push('/privacy' as any)} accessibilityRole="link">{t('privacy_policy')}</Text>.
            </Text>

            <Pressable onPress={() => router.replace('/(auth)/login')} testID="signup-goto-login">
              <Text style={styles.link}>{t('have_account')} <Text style={{ color: theme.color.brand }}>{t('sign_in')}</Text></Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  legal: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, lineHeight: 18, textAlign: 'center', marginTop: 14 },
  legalLink: { fontFamily: theme.font.textBold, color: theme.color.brand },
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
  err: { fontFamily: theme.font.text, color: theme.color.error, marginBottom: 8 },
  hint: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, marginTop: -6, marginBottom: 12 },
  info: { fontFamily: theme.font.text, color: theme.color.brand, marginBottom: 8 },
});
