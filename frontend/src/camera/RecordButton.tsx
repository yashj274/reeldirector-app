// The record button: a red circle that morphs into a rounded square while recording, inside a
// ring that fills up to the shot's length. Moves only size/radius of a small view and one SVG
// stroke, on Reanimated's UI thread.
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import Animated, {
  Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming,
} from 'react-native-reanimated';

import { haptic, PressScale } from '@/src/motion';
import { theme } from '@/src/theme';

const SIZE = 84;
const STROKE = 4;
const R = (SIZE - STROKE) / 2;
const LENGTH = 2 * Math.PI * R;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function RecordButton({ recording, counting, progress, onPress, label, testID }: {
  recording: boolean;
  /** The 3-2-1 countdown is running (the button cancels it). */
  counting: boolean;
  /** 0 – 1 of the shot's planned length. */
  progress: number;
  onPress: () => void;
  label: string;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const shape = useSharedValue(0); // 0 circle, 1 square
  const fill = useSharedValue(0);
  const glow = useSharedValue(0);

  useEffect(() => {
    shape.value = reduced ? (recording ? 1 : 0) : withSpring(recording ? 1 : 0, { damping: 16, stiffness: 260 });
  }, [recording, reduced, shape]);
  useEffect(() => {
    const target = recording ? Math.max(0, Math.min(1, progress)) : 0;
    fill.value = recording ? withTiming(target, { duration: 220, easing: Easing.linear }) : withTiming(0, { duration: 250 });
  }, [progress, recording, fill]);
  useEffect(() => {
    glow.value = counting && !reduced ? withRepeat(withTiming(1, { duration: 500 }), -1, true) : withTiming(0, { duration: 200 });
  }, [counting, reduced, glow]);

  const inner = useAnimatedStyle(() => {
    const size = 66 - shape.value * 36;
    return { width: size, height: size, borderRadius: 33 - shape.value * 26 };
  });
  const ring = useAnimatedProps(() => ({ strokeDashoffset: LENGTH * (1 - fill.value) }));
  const halo = useAnimatedStyle(() => ({ opacity: glow.value * 0.6, transform: [{ scale: 1 + glow.value * 0.12 }] }));

  return (
    <PressScale
      onPress={() => { haptic('press'); onPress(); }}
      scaleTo={0.92}
      style={styles.outer}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
    >
      <Animated.View pointerEvents="none" style={[styles.halo, halo]} />
      <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={theme.color.onVideo} strokeOpacity={0.9} strokeWidth={STROKE} fill="none" />
        <AnimatedCircle
          cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={theme.color.brand} strokeWidth={STROKE} fill="none"
          strokeDasharray={`${LENGTH} ${LENGTH}`} strokeLinecap="round" animatedProps={ring}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      </Svg>
      <View style={styles.center} pointerEvents="none">
        <Animated.View style={[styles.inner, inner]} />
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  outer: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  inner: { backgroundColor: theme.color.brand },
  halo: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: theme.color.brand },
});
