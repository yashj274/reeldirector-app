// Nobody can open the app's screens without signing in. Only the sign-in screens,
// the sign-in link handler and the legal pages are public. A signed-out visitor who
// opens any other address (a bookmarked project, the editor, the admin console…)
// is sent to the login screen; the app also returns there if the session ends.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter, useSegments } from 'expo-router';

import { getSupabase, hasSupabaseConfig, IS_PREVIEW_BUILD } from '@/src/supabase';
import { BrandLoader } from '@/src/BrandLoader';

import { isPublicRoute } from '@/src/authRoutes';

type AuthState = 'checking' | 'signed-in' | 'signed-out';

export function useAuthGate() {
  const router = useRouter();
  const segments = useSegments() as string[];
  // A preview build without its own preview database is never treated as signed in.
  const [state, setState] = useState<AuthState>(hasSupabaseConfig() ? 'checking' : IS_PREVIEW_BUILD ? 'signed-out' : 'signed-in');

  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    const auth = getSupabase().auth;
    let active = true;
    void auth.getSession().then(({ data }) => {
      if (active) setState(data.session ? 'signed-in' : 'signed-out');
    }).catch(() => { if (active) setState('signed-out'); });
    const { data } = auth.onAuthStateChange((_event, session) => {
      if (active) setState(session ? 'signed-in' : 'signed-out');
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);

  const protectedRoute = !isPublicRoute(segments);
  useEffect(() => {
    if (state === 'signed-out' && protectedRoute) router.replace('/(auth)/welcome' as any);
  }, [state, protectedRoute, router]);

  // Hide protected screens until the session is confirmed, so nothing flashes.
  return { blocking: protectedRoute && state !== 'signed-in' };
}

export function AuthGateCover() {
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50 }]} pointerEvents="auto">
      <BrandLoader testID="auth-gate" />
    </View>
  );
}
