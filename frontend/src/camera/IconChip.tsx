import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { Pressable, StyleSheet } from 'react-native';

import { theme } from '@/src/theme';

/** A round, blurred toggle on the camera screen (countdown, grid, mode…). */
export function IconChip({ icon, on, onPress, testID, label }: { icon: keyof typeof Ionicons.glyphMap; on: boolean; onPress: () => void; testID: string; label?: string }) {
  return (
    <Pressable style={[styles.iconChip, on && styles.iconChipOn]} onPress={onPress} testID={testID}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }}>
      <BlurView tint="dark" intensity={40} style={StyleSheet.absoluteFill} />
      <Ionicons name={icon} size={18} color={on ? theme.color.brand : theme.color.onVideo} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconChip: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  iconChipOn: { borderWidth: 1, borderColor: theme.color.brand },
});
