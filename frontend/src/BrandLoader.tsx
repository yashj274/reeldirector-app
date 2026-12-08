import { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';

import { theme } from '@/src/theme';
import { APP_NAME } from '@/src/brand';

// On web the icon comes from /public so the same file the HTML splash already
// downloaded is reused from the browser cache.
const ICON = Platform.OS === 'web' ? { uri: '/icon-192.png' } : require('@/assets/images/icon.png');
const TRACK_WIDTH = 120;
const BAR_WIDTH = 44;

/**
 * Full-screen branded loading state. It matches the HTML splash in
 * public/index.html, so the hand-off from HTML to React is seamless.
 */
export function BrandLoader({ message, testID = 'brand-loader' }: { message?: string; testID?: string }) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== 'web',
    }));
    loop.start();
    return () => loop.stop();
  }, [progress]);

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-BAR_WIDTH, TRACK_WIDTH] });

  return (
    <View style={styles.root} testID={testID} accessibilityRole="progressbar" accessibilityLabel={message || `Loading ${APP_NAME}`}>
      <Image source={ICON} style={styles.icon} />
      <Text style={styles.name}>{APP_NAME}</Text>
      <View style={styles.track}>
        <Animated.View style={[styles.bar, { transform: [{ translateX }] }]} />
      </View>
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface },
  icon: { width: 72, height: 72, borderRadius: 18 },
  name: { fontFamily: theme.font.display, marginTop: 16, color: theme.color.onSurface, fontSize: theme.size.xl, letterSpacing: 0.3 },
  track: {
    marginTop: 20, width: TRACK_WIDTH, height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: theme.color.surface3,
  },
  bar: { width: BAR_WIDTH, height: 3, borderRadius: 2, backgroundColor: theme.color.brand },
  message: { fontFamily: theme.font.text, marginTop: 14, color: theme.color.onSurface2, fontSize: theme.size.base, textAlign: 'center', paddingHorizontal: 32 },
});
