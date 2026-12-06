import { useEffect, useState } from 'react';
import { Tabs, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { getToken } from '@/src/api';
import { theme } from '@/src/theme';
import { useT } from '@/src/i18n';
import { BrandLoader } from '@/src/BrandLoader';

export default function TabsLayout() {
  const t = useT();
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    let mounted = true;
    getToken().then((token) => {
      if (!mounted) return;
      if (token) setAuthChecked(true);
      else router.replace('/(auth)/login');
    }).catch(() => {
      if (mounted) router.replace('/(auth)/login');
    });
    return () => { mounted = false; };
  }, [router]);

  if (!authChecked) return <BrandLoader />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.color.brand,
        tabBarInactiveTintColor: theme.color.onSurface3,
        tabBarStyle: {
          position: 'absolute',
          backgroundColor: theme.color.glass,
          borderTopColor: theme.color.border,
          borderTopWidth: 0.5,
          height: 82,
          paddingTop: 8,
          paddingBottom: 24,
        },
        tabBarBackground: () => (
          <BlurView tint="dark" intensity={40} style={StyleSheet.absoluteFill}>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.glass }]} />
          </BlurView>
        ),
        tabBarLabelStyle: { fontFamily: theme.font.textBold, fontSize: theme.size.sm },
      }}
    >
      <Tabs.Screen name="dashboard" options={{
        title: t('home'),
        tabBarIcon: ({ color, size }) => <Ionicons name="film-outline" size={size} color={color} />,
      }} />
      <Tabs.Screen name="projects" options={{
        title: t('projects'),
        tabBarIcon: ({ color, size }) => <Ionicons name="albums-outline" size={size} color={color} />,
      }} />
      <Tabs.Screen name="templates" options={{
        title: t('templates'),
        tabBarIcon: ({ color, size }) => <Ionicons name="sparkles-outline" size={size} color={color} />,
      }} />
      <Tabs.Screen name="profile" options={{
        title: t('profile'),
        tabBarIcon: ({ color, size }) => <Ionicons name="person-outline" size={size} color={color} />,
      }} />
    </Tabs>
  );
}
