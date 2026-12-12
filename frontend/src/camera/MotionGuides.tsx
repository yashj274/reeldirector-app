// Two camera guides that read the phone's motion sensors (phones only; the web has no reliable
// sensor access without extra permission prompts). Sensors run only while a guide is mounted,
// and every move is a transform on Reanimated's UI thread.
//
// • LevelLine: a horizon line that stays level with the world and turns green when the phone is
//   straight. Uses the accelerometer (gravity).
// • FollowDot: for pans and tilts. A dot leads at the right speed; the gyroscope measures how far
//   the phone has really turned, so a user who keeps up keeps the dot inside the circle.
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Accelerometer, Gyroscope } from 'expo-sensors';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { haptic } from '@/src/motion';
import { theme } from '@/src/theme';

const LEVEL_DEGREES = 1.5;
/** Flip if the line turns the wrong way on a platform (checked on real phones). */
const ROLL_SIGN = Platform.OS === 'android' ? -1 : 1;

export function LevelLine() {
  const reduced = useReducedMotion();
  const tilt = useSharedValue(0);
  const shown = useSharedValue(0);
  const [level, setLevel] = useState(false);
  const levelRef = useRef(false);
  const lastTick = useRef(0);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    Accelerometer.setUpdateInterval(50);
    const subscription = Accelerometer.addListener(({ x, y, z }) => {
      // Sideways tilt of an upright phone; hidden when the phone lies flat (no horizon to show).
      const upright = Math.hypot(x, y);
      if (upright < 0.55 || Math.abs(z) > 0.8) { shown.value = withTiming(0, { duration: 200 }); return; }
      shown.value = withTiming(1, { duration: 200 });
      const roll = (Math.atan2(x, Math.abs(y)) * 180) / Math.PI * ROLL_SIGN;
      tilt.value = reduced ? -roll : withSpring(-roll, { damping: 20, stiffness: 220 });
      const isLevel = Math.abs(roll) <= LEVEL_DEGREES;
      if (isLevel !== levelRef.current) {
        levelRef.current = isLevel;
        setLevel(isLevel);
        const now = Date.now();
        if (isLevel && now - lastTick.current > 800) { lastTick.current = now; haptic('tick'); }
      }
    });
    return () => subscription.remove();
  }, [reduced, shown, tilt]);

  const line = useAnimatedStyle(() => ({ opacity: shown.value * 0.85, transform: [{ rotate: `${tilt.value}deg` }] }));
  if (Platform.OS === 'web') return null;
  return (
    <View pointerEvents="none" style={styles.levelWrap} testID="camera-level-line">
      <Animated.View style={[styles.levelLine, level && styles.levelOn, line]}>
        <View style={[styles.levelGap, level && styles.levelGapOn]} />
      </Animated.View>
    </View>
  );
}

type Axis = 'yaw' | 'pitch';
/** How far each move should turn over the whole shot (radians), and which way the dot leads. */
const MOVES: Record<string, { axis: Axis; radians: number; dx: number; dy: number }> = {
  pan_left: { axis: 'yaw', radians: 0.6, dx: -1, dy: 0 },
  pan_right: { axis: 'yaw', radians: 0.6, dx: 1, dy: 0 },
  tilt_up: { axis: 'pitch', radians: 0.45, dx: 0, dy: -1 },
  tilt_down: { axis: 'pitch', radians: 0.45, dx: 0, dy: 1 },
};

export function followDotSupported(movement: string | null | undefined) {
  return Platform.OS !== 'web' && !!MOVES[String(movement || '').toLowerCase().replace(/[\s-]+/g, '_')];
}

export function FollowDot({ movement, recording, seconds, hint }: {
  movement: string;
  recording: boolean;
  /** The shot's planned length: the dot finishes its path in this time. */
  seconds: number;
  hint: string;
}) {
  const { width } = useWindowDimensions();
  const move = MOVES[movement.toLowerCase().replace(/[\s-]+/g, '_')];
  const offset = useSharedValue(0);  // the dot's lead over the phone, in px along the move
  const onTrack = useSharedValue(1);
  const [state, setState] = useState<'ready' | 'good' | 'slow' | 'fast'>('ready');

  useEffect(() => {
    if (!move || !recording || Platform.OS === 'web') { offset.value = withTiming(0, { duration: 250 }); setState('ready'); return undefined; }
    const started = Date.now();
    let turned = 0;
    let last = started;
    let lastState = '';
    const span = width * 0.42;            // px the dot may lead or lag by
    const perRadian = span / (move.radians * 0.35);
    Gyroscope.setUpdateInterval(16);
    const subscription = Gyroscope.addListener(({ x, y }) => {
      const now = Date.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // Portrait phone: turning left/right spins about the long (y) axis, up/down about x.
      turned += (move.axis === 'yaw' ? y : x) * dt;
      const expected = Math.min(1, (now - started) / 1000 / Math.max(0.5, seconds)) * move.radians;
      const lead = expected - Math.abs(turned);
      const px = Math.max(-span, Math.min(span, lead * perRadian));
      offset.value = withTiming(px, { duration: 60 });
      const share = lead / move.radians;
      const next = Math.abs(share) < 0.12 ? 'good' : share > 0 ? 'slow' : 'fast';
      onTrack.value = withTiming(next === 'good' ? 1 : 0, { duration: 150 });
      if (next !== lastState) { lastState = next; setState(next); }
    });
    return () => subscription.remove();
  }, [move, recording, seconds, width, offset, onTrack]);

  const dot = useAnimatedStyle(() => ({
    transform: [{ translateX: move ? move.dx * offset.value : 0 }, { translateY: move ? move.dy * offset.value : 0 }],
  }));
  const ring = useAnimatedStyle(() => ({ borderColor: onTrack.value > 0.5 ? theme.color.success : theme.color.onVideo }));
  if (!move || Platform.OS === 'web') return null;
  const label = !recording ? hint : state === 'good' ? 'Perfect speed' : state === 'slow' ? 'A little faster' : state === 'fast' ? 'Slow down' : hint;
  return (
    <View pointerEvents="none" style={styles.dotWrap} testID="camera-follow-dot">
      <Animated.View style={[styles.target, ring]} />
      <Animated.View style={[styles.dot, dot]} />
      <Text style={[styles.dotLabel, state === 'good' && recording && { color: theme.color.success }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  levelWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  levelLine: { width: 150, height: 1.5, backgroundColor: theme.color.onVideo, alignItems: 'center', justifyContent: 'center' },
  levelOn: { backgroundColor: theme.color.success, height: 2 },
  levelGap: { width: 26, height: 6, backgroundColor: 'transparent', borderLeftWidth: 1.5, borderRightWidth: 1.5, borderColor: theme.color.onVideo },
  levelGapOn: { borderColor: theme.color.success },
  dotWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', zIndex: 3 },
  target: { position: 'absolute', width: 54, height: 54, borderRadius: 27, borderWidth: 2 },
  dot: {
    width: 18, height: 18, borderRadius: 9, backgroundColor: theme.color.brand,
    shadowColor: theme.color.brand, shadowOpacity: 0.8, shadowRadius: 8, shadowOffset: { width: 0, height: 0 },
  },
  dotLabel: {
    position: 'absolute', top: '50%', marginTop: 44, fontFamily: theme.font.textBold, fontSize: theme.size.sm,
    color: theme.color.onVideo, textShadowColor: theme.color.scrim, textShadowRadius: 6,
  },
});
