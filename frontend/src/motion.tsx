// Small motion kit shared by every screen. Rules:
// • only transform and opacity move (cheap on any phone), on Reanimated's UI thread;
// • short (150 – 350 ms) with soft springs;
// • everything stands still when the phone's "Reduce motion" setting is on;
// • haptics only on real moments (press of a main action, success), never on scroll.
import { forwardRef, useEffect, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type View as RNView, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming,
} from 'react-native-reanimated';

import { theme } from '@/src/theme';

export type HapticKind = 'tap' | 'press' | 'success' | 'warning' | 'tick';

/** A short vibration on phones; nothing on the web. */
export function haptic(kind: HapticKind = 'tap') {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'success') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (kind === 'warning') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    else if (kind === 'tick') void Haptics.selectionAsync();
    else void Haptics.impactAsync(kind === 'press' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
  } catch { /* no vibration motor */ }
}

const SPRING = { damping: 18, stiffness: 320, mass: 0.6 };
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Pressable that dips slightly when touched and springs back, like a physical button.
 * Drop-in for Pressable (style must be a style, not a function).
 */
export const PressScale = forwardRef<RNView, Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  /** How far it dips (0.97 for buttons, 0.985 for big cards). */
  scaleTo?: number;
  /** Vibration when the press counts (onPress). */
  feedback?: HapticKind | null;
}>(function PressScale({ style, scaleTo = 0.97, feedback = null, onPressIn, onPressOut, onPress, disabled, ...rest }, ref) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      ref={ref}
      {...rest}
      disabled={disabled}
      style={[style, animated]}
      onPressIn={(event) => { if (!reduced) scale.value = withSpring(scaleTo, SPRING); onPressIn?.(event); }}
      onPressOut={(event) => { scale.value = withSpring(1, SPRING); onPressOut?.(event); }}
      onPress={(event) => { if (feedback) haptic(feedback); onPress?.(event); }}
    />
  );
});

/** Content that rises gently into place when it appears; `index` staggers lists. */
export function FadeUp({ index = 0, children, style, delay = 0 }: {
  index?: number; children: ReactNode; style?: StyleProp<ViewStyle>; delay?: number;
}) {
  const reduced = useReducedMotion();
  const entering = reduced ? undefined
    : FadeInDown.duration(320).delay(delay + Math.min(index, 8) * 45).springify().damping(20).stiffness(180);
  return <Animated.View entering={entering} style={style}>{children}</Animated.View>;
}

/** A grey placeholder with a soft light sweeping across, shown while something loads. */
export function Shimmer({ style, radius = theme.radius.md }: { style?: StyleProp<ViewStyle>; radius?: number }) {
  const reduced = useReducedMotion();
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    sweep.value = withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.ease) }), -1, false);
  }, [reduced, sweep]);
  const band = useAnimatedStyle(() => ({ transform: [{ translateX: `${-100 + sweep.value * 200}%` as never }] }));
  return (
    <View style={[styles.shimmer, { borderRadius: radius }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, band]}>
        <LinearGradient
          colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

/** A soft looping "breath" (scale + glow) for things that are alive: AI working, record ready. */
export function useBreath(active = true, from = 1, to = 1.06, duration = 1400) {
  const reduced = useReducedMotion();
  const value = useSharedValue(from);
  useEffect(() => {
    if (!active || reduced) { value.value = withTiming(from, { duration: 200 }); return; }
    value.value = withRepeat(withTiming(to, { duration, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [active, reduced, from, to, duration, value]);
  return value;
}

const styles = StyleSheet.create({
  shimmer: { backgroundColor: theme.color.surface2, overflow: 'hidden' },
});
