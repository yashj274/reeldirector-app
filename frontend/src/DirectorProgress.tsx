// Shown while the AI writes the shot plan (20-30 s): what it is doing, step by step,
// with a progress bar that eases towards the end without ever claiming to be done.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { theme, type } from '@/src/theme';

const STEPS = [
  { icon: 'bulb-outline', text: 'Reading your idea' },
  { icon: 'film-outline', text: 'Studying pro reels like yours' },
  { icon: 'flash-outline', text: 'Planning a hook for the first 2 seconds' },
  { icon: 'videocam-outline', text: 'Choosing shots and camera moves' },
  { icon: 'text-outline', text: 'Writing on-screen text' },
  { icon: 'musical-notes-outline', text: 'Timing it to the pace of your reel' },
  { icon: 'checkmark-done-outline', text: 'Final check' },
] as const;
const EXPECTED_SECONDS = 25;

export function DirectorProgress({ visible, title = 'Directing your shoot' }: { visible: boolean; title?: string }) {
  const [elapsed, setElapsed] = useState(0);
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) { setElapsed(0); return; }
    const started = Date.now();
    const timer = setInterval(() => setElapsed((Date.now() - started) / 1000), 250);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => { clearInterval(timer); loop.stop(); };
  }, [visible, pulse]);
  // Eases towards 95%; never reaches 100% until the plan arrives.
  const share = 0.95 * (1 - Math.exp(-elapsed / (EXPECTED_SECONDS / 2.2)));
  const step = Math.min(STEPS.length - 1, Math.floor((share / 0.95) * STEPS.length));
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
      <View style={styles.scrim}>
        <View style={styles.card} accessibilityLiveRegion="polite" accessibilityLabel={`${title}. ${STEPS[step].text}`}>
          <Text style={styles.title}>{title}</Text>
          <View style={styles.steps}>
            {STEPS.map((item, index) => {
              const done = index < step;
              const current = index === step;
              return (
                <View key={item.text} style={[styles.row, !done && !current && styles.rowLater]}>
                  {current ? (
                    <Animated.View style={{ opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }}>
                      <Ionicons name={item.icon as any} size={18} color={theme.color.brand} />
                    </Animated.View>
                  ) : (
                    <Ionicons name={done ? 'checkmark-circle' : (item.icon as any)} size={18} color={done ? theme.color.success : theme.color.onSurface3} />
                  )}
                  <Text style={[styles.rowText, current && styles.rowCurrent]}>{item.text}{current ? '…' : ''}</Text>
                </View>
              );
            })}
          </View>
          <View style={styles.track}><View style={[styles.fill, { width: `${Math.round(share * 100)}%` }]} /></View>
          <Text style={styles.note}>{elapsed > 40 ? 'Taking longer than usual: the server is busy. Hang on…' : 'Usually takes about 20–30 seconds'}</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center', padding: theme.space.lg },
  card: { width: '100%', maxWidth: 420, borderRadius: theme.radius.xl, backgroundColor: theme.color.surface2, padding: theme.space.lg, gap: theme.space.md },
  title: { ...type.title, color: theme.color.onSurface },
  steps: { gap: theme.space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.space.sm },
  rowLater: { opacity: 0.45 },
  rowText: { ...type.body, color: theme.color.onSurface2 },
  rowCurrent: { color: theme.color.onSurface, fontWeight: '600' },
  track: { height: 4, borderRadius: 2, backgroundColor: theme.color.surface3, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: theme.color.brand },
  note: { ...type.label, color: theme.color.onSurface3 },
});
