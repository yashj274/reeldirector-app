import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getBackendStatus, subscribeBackendStatus } from '@/src/api';
import { theme } from '@/src/theme';

/** Shown over every screen while a request waits on a sleeping backend for more than 3 seconds. */
export function ServerWakeBanner() {
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState(getBackendStatus);

  useEffect(() => subscribeBackendStatus(setStatus), []);

  if (status !== 'waking') return null;
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: insets.top + 8 }]}>
      <View style={styles.pill} testID="server-waking-banner" accessibilityRole="alert" accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={theme.color.brand} />
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.title}>Waking up the server…</Text>
          <Text style={styles.body}>This can take up to a minute after a quiet spell. Your work is safe.</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center', zIndex: 1000 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 420,
    paddingVertical: 10, paddingHorizontal: 14, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.borderStrong,
  },
  title: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base },
  body: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.sm, marginTop: 2 },
});
