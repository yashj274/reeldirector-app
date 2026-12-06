import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { theme, type } from '@/src/theme';

/**
 * A short panel that takes the place of the timeline's lower area. It sits in
 * the layout below the preview, never over it, so the video stays fully visible.
 */
export function Drawer({ title, onClose, height, children }: { title: string; onClose: () => void; height: number; children: ReactNode }) {
  return (
    <View style={[styles.drawer, { height }]} accessibilityViewIsModal={false}>
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <Pressable onPress={onClose} style={styles.done} accessibilityRole="button" accessibilityLabel={`Close ${title}`} hitSlop={8}>
          <Ionicons name="checkmark" size={20} color={theme.color.onBrand} />
        </Pressable>
      </View>
      <ScrollView style={styles.body} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  drawer: {
    backgroundColor: theme.color.surface2, borderTopLeftRadius: theme.radius.lg, borderTopRightRadius: theme.radius.lg,
    borderTopWidth: 1, borderColor: theme.color.border, overflow: 'hidden',
  },
  header: {
    height: 48, paddingLeft: theme.space.lg, paddingRight: theme.space.md, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: theme.color.divider,
  },
  title: { ...type.heading, flex: 1 },
  done: { width: 32, height: 32, borderRadius: 16, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  content: { paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm, paddingBottom: theme.space.xl },
});
