// Age check for accounts that have not confirmed they are 18+ (Google/Apple sign-in, older accounts).
// Under 18: the sign-up is removed (no parent consent), and the person is signed out.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, clearAuth } from '@/src/api';
import { checkBirthDate, formatBirthInput } from '@/src/ageGate';
import { useT } from '@/src/i18n';
import { theme } from '@/src/theme';

export default function AgeCheck() {
  const t = useT();
  const router = useRouter();
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);

  const submit = async () => {
    const age = checkBirthDate(birth);
    if (age === 'invalid' || age === 'future') { setErr(t('age_enter_birth_date')); return; }
    setBusy(true);
    setErr(null);
    try {
      if (age === 'child') {
        // No parent consent: the account and anything in it is deleted, then signed out.
        await api.deleteAccount().catch(() => null);
        await clearAuth().catch(() => null);
        setRemoved(true);
        return;
      }
      await api.confirmAdult();
      router.replace('/(tabs)/dashboard');
    } catch (error: any) {
      setErr(error?.message || t('age_enter_birth_date'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.root} testID="age-check-screen">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.body}>
        {removed ? (
          <>
            <Text style={styles.title}>{t('age_under_18_title')}</Text>
            <Text style={styles.sub}>{t('age_under_18')}</Text>
            <Pressable style={styles.primary} onPress={() => router.replace('/(auth)/login')} accessibilityRole="button">
              <Text style={styles.primaryText}>{t('ok_word')}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={styles.title}>{t('age_title')}</Text>
            <Text style={styles.sub}>{t('age_birth_hint')}</Text>
            <View style={styles.input}>
              <TextInput value={birth} onChangeText={(text) => setBirth(formatBirthInput(text))}
                placeholder={t('age_birth_placeholder')} placeholderTextColor={theme.color.onSurface3}
                keyboardType="number-pad" maxLength={10} style={styles.text} autoFocus testID="age-birth-input"
                accessibilityLabel={t('age_birth_label')} onSubmitEditing={() => void submit()} />
            </View>
            {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
            <Pressable style={styles.primary} onPress={() => void submit()} disabled={busy} accessibilityRole="button" testID="age-continue">
              {busy ? <ActivityIndicator color={theme.color.white} /> : <Text style={styles.primaryText}>{t('continue')}</Text>}
            </Pressable>
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  body: { flex: 1, justifyContent: 'center', padding: 24 },
  title: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xxl, letterSpacing: -1 },
  sub: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.lg, marginTop: 8, marginBottom: 24 },
  input: {
    backgroundColor: theme.color.surface3, borderRadius: theme.radius.md, paddingHorizontal: 16, marginBottom: 12,
    height: 56, justifyContent: 'center', borderWidth: 1, borderColor: theme.color.border,
  },
  text: { fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.lg },
  err: { fontFamily: theme.font.text, color: theme.color.error, marginBottom: 8 },
  primary: {
    marginTop: 12, height: 56, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    alignItems: 'center', justifyContent: 'center',
  },
  primaryText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
});
