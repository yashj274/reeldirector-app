import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { LogBox, Platform, StatusBar, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { api } from '@/src/api';
import { ServerWakeBanner } from '@/src/ServerWakeBanner';

LogBox.ignoreAllLogs(true);

export default function RootLayout() {
  // Start waking the backend in the background. Nothing on the first screens
  // waits for it: projects and auth come straight from Supabase.
  useEffect(() => { void api.warmBackend(); }, []);

  return (
    <View style={{ flex: 1, backgroundColor: '#0A0B0E' }}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" backgroundColor="#0A0B0E" />
        {/* On wide web screens, keep the mobile-first layout in a centered phone-width column. */}
        <View style={Platform.OS === 'web' ? { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' } : { flex: 1 }}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: '#0A0B0E' },
            animation: 'fade',
          }}
        />
        </View>
        <ServerWakeBanner />
      </SafeAreaProvider>
    </View>
  );
}
