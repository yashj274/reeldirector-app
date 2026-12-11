// Two-step sign-in for the admin console (Supabase MFA, authenticator app codes).
// First time: scan the QR code (or open it in the authenticator on this phone), then type the
// 6-digit code. Next times: just the code. The server refuses admin pages without it.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';

import { getSupabase } from '@/src/supabase';
import { theme } from '@/src/theme';

type Step =
  | { kind: 'loading' }
  | { kind: 'enroll'; factorId: string; qr: string; secret: string; uri: string }
  | { kind: 'verify'; factorId: string }
  | { kind: 'error'; message: string };

export function AdminTwoStep({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const start = useCallback(async () => {
    setErr('');
    try {
      const mfa = getSupabase().auth.mfa;
      const { data, error } = await mfa.listFactors();
      if (error) throw error;
      const ready = data?.totp?.find((factor: any) => factor.status === 'verified');
      if (ready) { setStep({ kind: 'verify', factorId: ready.id }); return; }
      // Leftover half-finished set-ups are removed, then a fresh one is made.
      for (const factor of data?.all || []) {
        if (factor.status !== 'verified') await mfa.unenroll({ factorId: factor.id }).catch(() => null);
      }
      const enrolled = await mfa.enroll({ factorType: 'totp', friendlyName: `ReelDirector admin ${Date.now()}` });
      if (enrolled.error || !enrolled.data) throw enrolled.error || new Error('Could not start the set-up.');
      const totp: any = (enrolled.data as any).totp;
      setStep({ kind: 'enroll', factorId: enrolled.data.id, qr: totp.qr_code, secret: totp.secret, uri: totp.uri });
    } catch (error: any) {
      setStep({ kind: 'error', message: error?.message || 'Two-step sign-in is not available right now.' });
    }
  }, []);

  useEffect(() => { void start(); }, [start]);

  const confirm = async () => {
    if (step.kind !== 'enroll' && step.kind !== 'verify') return;
    if (!/^\d{6}$/.test(code.trim())) { setErr('Enter the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setErr('');
    try {
      const { error } = await getSupabase().auth.mfa.challengeAndVerify({ factorId: step.factorId, code: code.trim() });
      if (error) throw error;
      setCode('');
      onDone();
    } catch (error: any) {
      setErr(error?.message?.includes('Invalid') ? 'That code did not match. Wait for a new code and try again.' : error?.message || 'Could not check the code.');
    } finally {
      setBusy(false);
    }
  };

  if (step.kind === 'loading') return <ActivityIndicator color={theme.color.brand} />;
  if (step.kind === 'error') {
    return (
      <View style={styles.box}>
        <Text style={styles.title}>Two-step sign-in</Text>
        <Text style={styles.err}>{step.message}</Text>
        <Pressable style={styles.secondary} onPress={() => void start()}><Text style={styles.secondaryText}>Try again</Text></Pressable>
      </View>
    );
  }
  return (
    <View style={styles.box} testID="admin-two-step">
      <Text style={styles.title}>{step.kind === 'enroll' ? 'Protect the admin console' : 'Enter your admin code'}</Text>
      {step.kind === 'enroll' ? (
        <>
          <Text style={styles.body}>
            Admin can see every user, so it needs a second step. Add ReelDirector to an authenticator app (Google
            Authenticator, Microsoft Authenticator or 1Password): scan this code, or open it on this phone.
          </Text>
          <View style={styles.qr}><Image source={{ uri: step.qr }} style={{ width: 180, height: 180 }} contentFit="contain" /></View>
          <Pressable style={styles.secondary} onPress={() => void Linking.openURL(step.uri).catch(() => null)}>
            <Text style={styles.secondaryText}>Open in authenticator app</Text>
          </Pressable>
          <Text style={styles.muted} selectable>Or type this key: {step.secret}</Text>
        </>
      ) : (
        <Text style={styles.body}>Open your authenticator app and type the 6-digit ReelDirector code.</Text>
      )}
      <TextInput value={code} onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))} placeholder="123456"
        placeholderTextColor={theme.color.onSurface3} keyboardType="number-pad" maxLength={6} style={styles.input}
        textContentType="oneTimeCode" autoComplete="one-time-code" testID="admin-two-step-code" onSubmitEditing={() => void confirm()} />
      {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
      <Pressable style={styles.primary} onPress={() => void confirm()} disabled={busy} accessibilityRole="button" testID="admin-two-step-confirm">
        {busy ? <ActivityIndicator color={theme.color.white} /> : <Text style={styles.primaryText}>Confirm</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 12, padding: 20, maxWidth: 420, width: '100%', alignSelf: 'center' },
  title: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl },
  body: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, lineHeight: 21 },
  muted: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm },
  qr: { alignSelf: 'center', padding: 10, borderRadius: theme.radius.md, backgroundColor: theme.color.white },
  input: {
    height: 52, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border, backgroundColor: theme.color.surface3,
    color: theme.color.onSurface, fontFamily: theme.font.text, fontSize: theme.size.xl, letterSpacing: 6, textAlign: 'center',
  },
  err: { fontFamily: theme.font.text, color: theme.color.error },
  primary: { height: 52, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
  secondary: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 14 },
  secondaryText: { fontFamily: theme.font.textBold, color: theme.color.brand },
});
