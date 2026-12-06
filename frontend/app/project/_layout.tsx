import { Stack } from 'expo-router';
import { theme } from '@/src/theme';
export default function ProjectLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.color.surface } }} />;
}
