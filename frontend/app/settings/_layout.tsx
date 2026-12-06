import { Stack } from 'expo-router';
import { theme } from '@/src/theme';
export default function SettingsLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.color.surface } }} />;
}
