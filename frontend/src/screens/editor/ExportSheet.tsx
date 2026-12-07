import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatRemaining, remainingSeconds, type ProgressSample } from '@/src/editor/exportEstimate';
import type { Resolution } from '@/src/editor/types';
import { theme, type } from '@/src/theme';
import { ActionButton, ChoiceRow, ErrorText, Hint, SectionLabel } from './controls';

export type ExportProgress = { phase: string; percent: number | null; startedAt: number; samples: ProgressSample[]; estimate: number };

const RESOLUTIONS: [Resolution, string][] = [['1080p', '1080p · best quality'], ['720p', '720p · faster, smaller']];

/** Choose the export quality, then follow the render with a percentage and the time left. */
export function ExportSheet({ resolution, onResolution, summary, sizeHint, onStart, progress, error }: {
  resolution: Resolution; onResolution: (value: Resolution) => void; summary: string; sizeHint: string;
  onStart: () => void; progress: ExportProgress | null; error: string;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!progress) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [progress]);

  if (progress) {
    const percent = progress.percent ?? 0;
    const left = remainingSeconds(progress.samples, progress.startedAt, now, progress.estimate);
    return (
      <View accessibilityLiveRegion="polite">
        <View style={styles.headline}>
          <Text style={styles.percent}>{`${Math.round(percent)}%`}</Text>
          <Text style={styles.eta}>{percent >= 100 ? 'Finishing…' : formatRemaining(left)}</Text>
        </View>
        <View style={styles.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}>
          <View style={[styles.fill, { width: `${Math.max(2, Math.min(100, percent))}%` }]} />
        </View>
        <Text style={styles.phase} numberOfLines={2}>{progress.phase}</Text>
        <Hint>You can leave this screen; the export keeps running and your reel appears on the project page.</Hint>
      </View>
    );
  }
  return (
    <>
      <SectionLabel>Quality</SectionLabel>
      <ChoiceRow options={RESOLUTIONS} selected={resolution} onSelect={(value) => onResolution(value as Resolution)} />
      <Hint>{sizeHint}</Hint>
      <Hint>{summary}</Hint>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <ActionButton icon="arrow-up-circle-outline" label={error ? 'Try the export again' : 'Export reel'} onPress={onStart} tone="brand" />
    </>
  );
}

const styles = StyleSheet.create({
  headline: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: theme.space.md },
  percent: { ...type.display },
  eta: { ...type.label },
  bar: { height: 8, borderRadius: 4, backgroundColor: theme.color.surface3, overflow: 'hidden', marginTop: theme.space.md },
  fill: { height: '100%', borderRadius: 4, backgroundColor: theme.color.brand },
  phase: { ...type.body, marginTop: theme.space.md },
});
