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
  Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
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
  /** On computers: lift slightly with a soft glow under the mouse (default on). */
  hover?: boolean;
}>(function PressScale({ style, scaleTo = 0.97, feedback = null, hover = true, onPressIn, onPressOut, onPress, disabled, ...rest }, ref) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const lift = useSharedValue(0);
  const animated = useAnimatedStyle(() => ({
    transform: [{ translateY: -3 * lift.value }, { scale: scale.value * (1 + 0.012 * lift.value) }],
  }));
  const glow = useAnimatedStyle(() => ({ opacity: lift.value }));
  const canHover = Platform.OS === 'web' && hover && !disabled && !reduced;
  const radius = (StyleSheet.flatten(style) as ViewStyle | undefined)?.borderRadius ?? theme.radius.lg;
  return (
    <AnimatedPressable
      ref={ref}
      {...rest}
      disabled={disabled}
      style={[style, animated]}
      onHoverIn={canHover ? () => { lift.value = withSpring(1, SPRING); } : undefined}
      onHoverOut={canHover ? () => { lift.value = withSpring(0, SPRING); } : undefined}
      onPressIn={(event) => { if (!reduced) scale.value = withSpring(scaleTo, SPRING); onPressIn?.(event); }}
      onPressOut={(event) => { scale.value = withSpring(1, SPRING); onPressOut?.(event); }}
      onPress={(event) => { if (feedback) haptic(feedback); onPress?.(event); }}
    >
      {(state) => (
        <>
          {canHover ? <Animated.View pointerEvents="none" style={[styles.hoverGlow, { borderRadius: radius as number }, glow]} /> : null}
          {typeof rest.children === 'function' ? rest.children(state) : rest.children}
        </>
      )}
    </AnimatedPressable>
  );
});

/**
 * A band of light that sweeps across a main button every few seconds to draw the eye to the
 * key action. Put it inside a button that has overflow: 'hidden'.
 */
export function Sheen({ every = 3800 }: { every?: number }) {
  const reduced = useReducedMotion();
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    sweep.value = withRepeat(withSequence(
      withTiming(0, { duration: 0 }),
      withDelay(every, withTiming(1, { duration: 900, easing: Easing.inOut(Easing.cubic) })),
    ), -1, false);
  }, [reduced, every, sweep]);
  const band = useAnimatedStyle(() => ({
    opacity: sweep.value > 0 && sweep.value < 1 ? 1 : 0,
    transform: [{ translateX: `${-120 + sweep.value * 260}%` as never }, { skewX: '-20deg' }],
  }));
  if (reduced) return null;
  return (
    <Animated.View pointerEvents="none" style={[styles.sheen, band]}>
      <LinearGradient
        colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

/**
 * Web pages swap instantly, so each new screen fades and rises in (phones already get the
 * native screen animation). Wraps the whole navigator; it never remounts it.
 */
export function PageEnter({ path, children }: { path: string; children: ReactNode }) {
  const reduced = useReducedMotion();
  const enter = useSharedValue(1);
  useEffect(() => {
    if (Platform.OS !== 'web' || reduced) return;
    enter.value = 0;
    enter.value = withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) });
  }, [path, reduced, enter]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.25 + 0.75 * enter.value,
    transform: [{ translateY: 18 * (1 - enter.value) }],
  }));
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>;
}

/**
 * Plays an entrance once when it mounts: 'rise' (fade + move up), 'zoom' (fade + grow, slight
 * overshoot) or 'fade'. Only opacity and transform, so layout never changes. (Reanimated's web
 * "entering" animations position elements absolutely while they run, which collapsed lists,
 * so they are not used anywhere.)
 */
export function Appear({ kind = 'rise', delay = 0, duration, children, style }: {
  kind?: 'rise' | 'zoom' | 'fade'; delay?: number; duration?: number; children: ReactNode; style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const shown = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) { shown.value = 1; return; }
    const time = duration ?? (kind === 'zoom' ? 380 : 480);
    const easing = kind === 'zoom' ? Easing.out(Easing.back(1.8)) : Easing.out(Easing.cubic);
    shown.value = withDelay(delay, withTiming(1, { duration: time, easing }));
  // Plays once, when it first appears.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const animated = useAnimatedStyle(() => {
    const opacity = Math.min(1, shown.value);
    if (kind === 'zoom') return { opacity, transform: [{ scale: 0.6 + 0.4 * shown.value }] };
    if (kind === 'fade') return { opacity };
    return { opacity, transform: [{ translateY: 36 * (1 - shown.value) }] };
  });
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/** Content that rises gently into place when it appears; `index` staggers lists. */
export function FadeUp({ index = 0, children, style, delay = 0 }: {
  index?: number; children: ReactNode; style?: StyleProp<ViewStyle>; delay?: number;
}) {
  return <Appear kind="rise" delay={delay + Math.min(index, 8) * 70} style={style}>{children}</Appear>;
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
  hoverGlow: {
    ...StyleSheet.absoluteFillObject, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
    boxShadow: '0 10px 28px rgba(225, 20, 90, 0.28)',
  } as any,
  sheen: { position: 'absolute', top: 0, bottom: 0, left: 0, width: '45%' },
});
