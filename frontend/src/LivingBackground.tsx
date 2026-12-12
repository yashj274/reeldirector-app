// The welcome screen's sky: drifts very slowly (a long, soft zoom) and, on phones, shifts a few
// points against the way the phone tilts, so it feels deep. One image, transforms only; the
// sensor stops when the screen closes. Still with "Reduce motion".
import { useEffect, type ReactNode } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { Accelerometer } from 'expo-sensors';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';

const SHIFT = 10; // points of parallax at full tilt

export function LivingBackground({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const drift = useSharedValue(0);
  const tiltX = useSharedValue(0);
  const tiltY = useSharedValue(0);

  useEffect(() => {
    if (reduced) return undefined;
    drift.value = withRepeat(withTiming(1, { duration: 18000, easing: Easing.inOut(Easing.sin) }), -1, true);
    if (Platform.OS === 'web') return undefined;
    Accelerometer.setUpdateInterval(60);
    const subscription = Accelerometer.addListener(({ x, y }) => {
      tiltX.value = withSpring(Math.max(-1, Math.min(1, x)) * SHIFT, { damping: 30, stiffness: 90 });
      tiltY.value = withSpring(Math.max(-1, Math.min(1, y + 0.6)) * SHIFT, { damping: 30, stiffness: 90 });
    });
    return () => subscription.remove();
  }, [reduced, drift, tiltX, tiltY]);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: -tiltX.value },
      { translateY: tiltY.value - drift.value * 6 },
      { scale: 1.06 + drift.value * 0.04 },
    ],
  }));
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}
