// The 3-2-1 countdown as a film clapperboard. The hinged stick sits open while counting and
// snaps shut with a clack and a tap of vibration on "Action!", like on a real set.
import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming, ZoomIn } from 'react-native-reanimated';

import { haptic } from '@/src/motion';
import { theme } from '@/src/theme';

let clack: AudioPlayer | null = null;
function playClack() {
  try {
    if (!clack) clack = createAudioPlayer(require('../../assets/sounds/clapper.wav'));
    clack.seekTo(0);
    clack.volume = 0.8;
    clack.play();
  } catch { /* no sound on this device */ }
}

/** Load the clack early so it plays on time (call when the camera opens). */
export function preloadClack() {
  try { if (!clack) clack = createAudioPlayer(require('../../assets/sounds/clapper.wav')); } catch { /* optional */ }
}

const STRIPES = 6;

export function Clapper({ count, hint }: {
  /** 3, 2, 1 while counting; 0 = "Action!" (the stick snaps shut). */
  count: number;
  hint: string;
}) {
  const reduced = useReducedMotion();
  const open = useSharedValue(reduced ? 0 : -24);
  const bump = useSharedValue(1);
  const snapped = useRef(false);

  useEffect(() => {
    if (count > 0) {
      bump.value = reduced ? 1 : withSequence(withTiming(1.06, { duration: 90 }), withSpring(1, { damping: 12 }));
      haptic('tick');
      return;
    }
    if (snapped.current) return;
    snapped.current = true;
    open.value = reduced ? 0 : withTiming(0, { duration: 110 });
    haptic('press');
    playClack();
  }, [count, reduced, open, bump]);

  const stick = useAnimatedStyle(() => ({ transform: [{ rotate: `${open.value}deg` }] }));
  const board = useAnimatedStyle(() => ({ transform: [{ scale: bump.value }] }));

  return (
    <View style={styles.wrap} pointerEvents="none" testID="camera-countdown">
      <Animated.View style={[styles.clapper, board]} entering={reduced ? undefined : ZoomIn.springify().damping(14)}>
        <Animated.View style={[styles.stick, stick]}>
          {Array.from({ length: STRIPES }).map((_, index) => <View key={index} style={styles.stripe} />)}
        </Animated.View>
        <View style={styles.hinge} />
        <View style={styles.slate}>
          <View style={styles.stripeRow}>
            {Array.from({ length: STRIPES }).map((_, index) => <View key={index} style={styles.stripe} />)}
          </View>
          <Text style={[styles.count, count === 0 && styles.action]} accessibilityLiveRegion="assertive">
            {count > 0 ? count : 'Action!'}
          </Text>
        </View>
      </Animated.View>
      {count > 0 ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const W = 190;
const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', zIndex: 5, gap: 16 },
  clapper: { width: W },
  stick: {
    height: 26, borderRadius: 4, backgroundColor: '#111', flexDirection: 'row', overflow: 'hidden',
    transformOrigin: 'left bottom', marginBottom: 3, borderWidth: 1.5, borderColor: '#2A2A2A',
  } as any,
  hinge: { position: 'absolute', left: 4, top: 22, width: 10, height: 10, borderRadius: 5, backgroundColor: '#888' },
  slate: { borderRadius: 8, backgroundColor: '#111', overflow: 'hidden', borderWidth: 1.5, borderColor: '#2A2A2A' },
  stripeRow: { height: 22, flexDirection: 'row', overflow: 'hidden' },
  stripe: { width: 22, marginRight: 12, backgroundColor: theme.color.white, transform: [{ skewX: '-30deg' }] },
  count: {
    fontFamily: theme.font.display, color: theme.color.white, fontSize: 72, lineHeight: 84,
    textAlign: 'center', paddingVertical: 8,
  },
  action: { fontSize: 40, lineHeight: 84, color: theme.color.brand },
  hint: {
    fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.base,
    textShadowColor: theme.color.scrim, textShadowRadius: 8,
  },
});
