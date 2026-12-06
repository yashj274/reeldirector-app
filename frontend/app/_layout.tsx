import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { LogBox, Platform, StatusBar, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { api } from '@/src/api';
import { useAppFonts } from '@/src/appFonts';
import { ServerWakeBanner } from '@/src/ServerWakeBanner';
import { theme } from '@/src/theme';

LogBox.ignoreAllLogs(true);

export default function RootLayout() {
  // Start waking the backend in the background. Nothing on the first screens
  // waits for it: projects and auth come straight from Supabase.
  useEffect(() => { void api.warmBackend(); }, []);
  // Native text does not restyle itself when a font arrives later, so hold the
  // first paint briefly (bounded by a timeout) until the UI fonts are ready.
  const fontsReady = useAppFonts();

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" backgroundColor={theme.color.surface} />
        {/* On wide web screens, keep the mobile-first layout in a centered phone-width column. */}
        <View style={Platform.OS === 'web' ? { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' } : { flex: 1 }}>
        {fontsReady || Platform.OS === 'web' ? (
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.color.surface },
              animation: 'fade',
            }}
          />
        ) : null}
        </View>
        <ServerWakeBanner />
      </SafeAreaProvider>
    </View>
  );
}
