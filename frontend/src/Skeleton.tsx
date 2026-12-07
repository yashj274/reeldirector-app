// Grey placeholder blocks that gently pulse while content loads, so screens keep
// their shape instead of showing a lone spinner.
import { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, View, type DimensionValue, type ViewStyle } from 'react-native';
import { theme } from '@/src/theme';

export function SkeletonBlock({ width = '100%', height = 16, radius = theme.radius.md, style }: {
  width?: DimensionValue; height?: number; radius?: number; style?: ViewStyle;
}) {
  const pulse = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.9, duration: 700, useNativeDriver }),
      Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={[{ width, height, borderRadius: radius, backgroundColor: theme.color.surface3, opacity: pulse }, style]} />;
}

/** A list of project-row placeholders (thumbnail + two lines). */
export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <View style={styles.rows} accessibilityLabel="Loading" testID="skeleton-rows">
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={styles.row}>
          <SkeletonBlock width={52} height={64} />
          <View style={{ flex: 1, gap: 8 }}>
            <SkeletonBlock width="70%" height={16} />
            <SkeletonBlock width="40%" height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Placeholder for a whole screen: a header card and a few rows. */
export function SkeletonScreen() {
  return (
    <View style={styles.screen} accessibilityLabel="Loading" testID="skeleton-screen">
      <SkeletonBlock width="45%" height={14} />
      <SkeletonBlock width="70%" height={28} style={{ marginTop: 10 }} />
      <SkeletonBlock height={108} radius={theme.radius.lg} style={{ marginTop: 24 }} />
      <SkeletonBlock width="50%" height={20} style={{ marginTop: 28 }} />
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
        <SkeletonBlock width={150} height={190} radius={theme.radius.lg} />
        <SkeletonBlock width={150} height={190} radius={theme.radius.lg} />
      </View>
      <SkeletonRows count={2} />
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { padding: 20, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2 },
  screen: { flex: 1, paddingHorizontal: 20, paddingTop: 64 },
});
