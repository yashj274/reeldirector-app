import { Stack, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { LogBox, Platform, StatusBar, View } from 'react-native';

import { SafeAreaProvider } from 'react-native-safe-area-context';
import { api } from '@/src/api';
import { useAppFonts } from '@/src/appFonts';
import { ServerWakeBanner } from '@/src/ServerWakeBanner';
import { AuthGateCover, useAuthGate } from '@/src/AuthGate';
import { prefetchScreens, recoverFromStaleBuild } from '@/src/lazyScreen';
import { theme } from '@/src/theme';
import { loadPreviewEngine } from '@/src/previewEngine';
import { PageEnter } from '@/src/motion';
import { installErrorTracking, trackAppOpen, trackScreen } from '@/src/analytics';

installErrorTracking();

// Bumped when a deploy must force browsers onto a new entry bundle. Expo can keep
// the entry file's name while its contents change (e.g. new lazy-chunk names), so
// changing this value guarantees a new entry filename after cache-policy fixes.
const WEB_BUILD_TAG = '2026-12-07-entry-cache-fix';
if (typeof globalThis !== 'undefined') (globalThis as any).__REELDIRECTOR_BUILD__ = WEB_BUILD_TAG;

LogBox.ignoreAllLogs(true);

export default function RootLayout() {
  // Start waking the backend in the background. Nothing on the first screens
  // waits for it: projects and auth come straight from Supabase.
  useEffect(() => { void api.warmBackend(); }, []);
  useEffect(() => { void loadPreviewEngine(); }, []);
  // Native text does not restyle itself when a font arrives later, so hold the
  // first paint briefly (bounded by a timeout) until the UI fonts are ready.
  const fontsReady = useAppFonts();
  const { blocking } = useAuthGate();
  useEffect(() => { recoverFromStaleBuild(); prefetchScreens(); }, []);
  const pathname = usePathname();
  useEffect(() => { trackScreen(pathname); }, [pathname]);
  useEffect(() => { if (fontsReady && !blocking) trackAppOpen(); }, [fontsReady, blocking]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" backgroundColor={theme.color.surface} />
        {/* On wide web screens, keep the mobile-first layout in a centered phone-width column. */}
        <View style={Platform.OS === 'web' ? { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' } : { flex: 1 }}>
        {fontsReady || Platform.OS === 'web' ? (
          <PageEnter path={pathname}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: theme.color.surface },
                animation: 'fade',
              }}
            />
          </PageEnter>
        ) : null}
        {blocking && <AuthGateCover />}
        </View>
        <ServerWakeBanner />
      </SafeAreaProvider>
    </View>
  );
}
