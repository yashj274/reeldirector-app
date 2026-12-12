// A tiny looping picture of a shot's camera move, shown on storyboard cards: a phone frame with
// the scene inside it sliding, pushing in or pulling out, so the move is clear before any words.
// Only transforms of two small views; stands still with "Reduce motion".
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';

import { theme } from '@/src/theme';

type Path = { x: number; y: number; scale: number };
const PATHS: Record<string, [Path, Path]> = {
  pan_left: [{ x: 8, y: 0, scale: 1.4 }, { x: -8, y: 0, scale: 1.4 }],
  pan_right: [{ x: -8, y: 0, scale: 1.4 }, { x: 8, y: 0, scale: 1.4 }],
  tilt_up: [{ x: 0, y: -10, scale: 1.4 }, { x: 0, y: 10, scale: 1.4 }],
  tilt_down: [{ x: 0, y: 10, scale: 1.4 }, { x: 0, y: -10, scale: 1.4 }],
  dolly_in: [{ x: 0, y: 0, scale: 1 }, { x: 0, y: 0, scale: 1.8 }],
  dolly_out: [{ x: 0, y: 0, scale: 1.8 }, { x: 0, y: 0, scale: 1 }],
  tracking: [{ x: -8, y: 0, scale: 1.3 }, { x: 8, y: 0, scale: 1.3 }],
  orbit: [{ x: -7, y: 2, scale: 1.3 }, { x: 7, y: -2, scale: 1.3 }],
  reveal: [{ x: 0, y: 10, scale: 1.6 }, { x: 0, y: 0, scale: 1.1 }],
  handheld: [{ x: -1.5, y: 1, scale: 1.25 }, { x: 1.5, y: -1, scale: 1.25 }],
  static: [{ x: 0, y: 0, scale: 1.2 }, { x: 0, y: 0, scale: 1.24 }],
};

export function MovePreview({ movement }: { movement?: string | null }) {
  const key = String(movement || 'static').toLowerCase().replace(/[\s-]+/g, '_');
  const [from, to] = PATHS[key] || PATHS.static;
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduced) { t.value = 0.5; return; }
    const quick = key === 'handheld';
    const leg = quick ? 260 : 1500;
    t.value = 0;
    t.value = withRepeat(withSequence(
      withTiming(1, { duration: leg, easing: Easing.inOut(Easing.cubic) }),
      withDelay(quick ? 0 : 500, withTiming(0, { duration: quick ? leg : 0 })),
      withDelay(quick ? 0 : 300, withTiming(0, { duration: 0 })),
    ), -1, false);
  }, [key, reduced, t]);
  const scene = useAnimatedStyle(() => ({
    transform: [
      { translateX: from.x + (to.x - from.x) * t.value },
      { translateY: from.y + (to.y - from.y) * t.value },
      { scale: from.scale + (to.scale - from.scale) * t.value },
    ],
  }));
  return (
    <View style={styles.phone} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.scene, scene]}>
        <View style={styles.sky} />
        <View style={styles.ground} />
        <Ionicons name="person" size={11} color={theme.color.white} style={styles.person} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  phone: { width: 26, height: 40, borderRadius: 5, borderWidth: 1.5, borderColor: theme.color.onSurface2, overflow: 'hidden', backgroundColor: theme.color.surface3 },
  scene: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  sky: { ...StyleSheet.absoluteFillObject, bottom: '45%', backgroundColor: theme.color.brandTint },
  ground: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%', backgroundColor: theme.color.surface2 },
  person: { marginTop: 2 },
});
