// The finished reel opens like a cinema screen: black bars part from the middle as it starts
// playing. Two views sliding away once; nothing runs afterwards. Skipped with "Reduce motion".
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { haptic } from '@/src/motion';
import { theme } from '@/src/theme';

export function Premiere({ ready, height }: { ready: boolean; height: number }) {
  const reduced = useReducedMotion();
  const open = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!ready) return;
    haptic('success');
    if (!reduced) open.value = withDelay(250, withTiming(1, { duration: 900, easing: Easing.inOut(Easing.cubic) }));
  }, [ready, reduced, open]);
  const half = height / 2;
  const top = useAnimatedStyle(() => ({ transform: [{ translateY: -half * open.value }], opacity: open.value > 0.99 ? 0 : 1 }));
  const bottom = useAnimatedStyle(() => ({ transform: [{ translateY: half * open.value }], opacity: open.value > 0.99 ? 0 : 1 }));
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.bar, { top: 0, height: half }, top]} />
      <Animated.View pointerEvents="none" style={[styles.bar, { bottom: 0, height: half }, bottom]} />
    </>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, backgroundColor: theme.color.black, zIndex: 4 },
});
