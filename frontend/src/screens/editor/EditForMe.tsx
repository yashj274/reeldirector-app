// "Edit for me": the AI edits the reel. Six styles from one AI plan: three free, three premium.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeIn, FadeInDown, ZoomIn, useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';

import { AUTO_STYLES, type AutoStyle } from '@/src/editor/autoStyles';
import { theme, type } from '@/src/theme';
import { haptic, PressScale, Shimmer, useBreath } from '@/src/motion';
import { ActionButton, ErrorText, Hint, SectionLabel } from './controls';

export type EditForMeState =
  | { phase: 'working'; step: string }
  | { phase: 'ready'; summary: string; ai: boolean }
  | { phase: 'error'; message: string };

const STEPS = ['Watching your clips', 'Picking the best moments', 'Adding music', 'Making your six styles'];

/**
 * While the AI works: the user's own clips with a light passing over the one being read, and
 * the steps ticking off. The server answers in one go, so the first two steps follow the clock
 * (about how long reading and planning take); "Adding music" is real.
 */
function Working({ step, thumbs, expectSeconds }: { step: string; thumbs: string[]; expectSeconds: number }) {
  const reduced = useReducedMotion();
  const [elapsed, setElapsed] = useState(0);
  const [reading, setReading] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const clock = setInterval(() => setElapsed((Date.now() - started) / 1000), 500);
    return () => clearInterval(clock);
  }, []);
  const shown = thumbs.slice(0, 8);
  useEffect(() => {
    if (reduced || shown.length < 2) return;
    const turn = setInterval(() => setReading((index) => (index + 1) % shown.length), 700);
    return () => clearInterval(turn);
  }, [reduced, shown.length]);
  const active = step.startsWith('Adding music') ? 2 : step.startsWith('Making') ? 3 : elapsed > expectSeconds * 0.45 ? 1 : 0;
  const breath = useBreath(true, 1, 1.12, 1100);
  const sparkle = useAnimatedStyle(() => ({ transform: [{ scale: breath.value }] }));
  return (
    <View style={styles.working} accessibilityLiveRegion="polite" accessibilityLabel={`${STEPS[active]}…`} testID="edit-for-me-working">
      <Animated.View style={[styles.sparkle, sparkle]}>
        <Ionicons name="sparkles" size={22} color={theme.color.brand} />
      </Animated.View>
      {shown.length ? (
        <View style={styles.thumbs}>
          {shown.map((uri, index) => {
            const on = active <= 1 && index === reading;
            const done = active > 1 || index < reading;
            return (
              <View key={`${uri}-${index}`} style={[styles.thumb, on && styles.thumbOn, done && !on && styles.thumbDone]}>
                <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                {on ? <Shimmer radius={6} style={[StyleSheet.absoluteFill, styles.sweep]} /> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      <View style={styles.steps}>
        {STEPS.map((label, index) => (
          <View key={label} style={styles.stepRow}>
            {index < active ? (
              <Animated.View entering={reduced ? undefined : ZoomIn.springify().damping(14)}>
                <Ionicons name="checkmark-circle" size={18} color={theme.color.success} />
              </Animated.View>
            ) : index === active ? (
              <Ionicons name="ellipse" size={18} color={theme.color.brand} />
            ) : (
              <Ionicons name="ellipse-outline" size={18} color={theme.color.onSurface3} />
            )}
            <Text style={[styles.stepText, index === active && styles.stepTextOn, index > active && styles.stepTextLater]}>
              {label}{index === active ? '…' : ''}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function EditForMeTool({ state, selected, premiumAllowed, onPick, onKeep, onRetry, readyToPost = false, onExport, thumbs = [] }: {
  state: EditForMeState;
  selected: string | null;
  premiumAllowed: boolean;
  onPick: (style: AutoStyle) => void;
  onKeep: () => void;
  onRetry: () => void;
  /** Arrived from "I already have clips": the finished reel is the goal, the editor is optional. */
  readyToPost?: boolean;
  onExport?: () => void;
  /** The reel's clip thumbnails, shown while the AI reads them. */
  thumbs?: string[];
}) {
  if (state.phase === 'working') {
    return (
      <View>
        <Working step={state.step} thumbs={thumbs} expectSeconds={readyToPost ? 45 : 25} />
        <Hint>{readyToPost
          ? 'AI is going through every clip and making your reel in six styles. This takes up to a minute.'
          : 'AI is watching your clips and planning six edits. This takes about 20 seconds.'}</Hint>
      </View>
    );
  }
  if (state.phase === 'error') {
    return (
      <View style={styles.gap}>
        <ErrorText>{state.message}</ErrorText>
        <ActionButton icon="refresh" label="Try again" onPress={onRetry} tone="brand" />
      </View>
    );
  }
  const group = (premium: boolean) => (
    <View style={styles.grid}>
      {AUTO_STYLES.filter((style) => style.premium === premium).map((style, index) => {
        const active = selected === style.id;
        return (
          <Animated.View key={style.id} style={styles.cardSlot} entering={FadeIn.delay((premium ? 180 : 60) + index * 60).duration(260)}>
          <PressScale scaleTo={0.95} onPress={() => { haptic('tick'); onPick(style); }} style={[styles.card, active && styles.cardOn]}
            accessibilityRole="button" accessibilityLabel={`${style.label} edit${style.premium ? ', premium' : ''}`}
            accessibilityState={{ selected: active }} testID={`edit-for-me-${style.id}`}>
            <View style={styles.cardTop}>
              <Ionicons name={style.icon as any} size={20} color={active ? theme.color.brand : theme.color.onSurface} />
              {style.premium ? (
                <View style={styles.badge}>
                  {!premiumAllowed ? <Ionicons name="lock-closed" size={9} color={theme.color.onWarning} /> : null}
                  <Text style={styles.badgeText}>PRO</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.cardTitle} numberOfLines={1}>{style.label}</Text>
            <Text style={styles.cardBlurb} numberOfLines={2}>{style.blurb}</Text>
          </PressScale>
          </Animated.View>
        );
      })}
    </View>
  );
  const chosen = AUTO_STYLES.find((style) => style.id === selected);
  const locked = !!chosen?.premium && !premiumAllowed;
  if (readyToPost) {
    return (
      <Animated.View style={styles.gap} testID="reel-ready" entering={FadeInDown.duration(380).springify().damping(18)}>
        <Animated.View style={styles.readyHead} entering={ZoomIn.delay(120).springify().damping(12)}>
          <Ionicons name="checkmark-circle" size={24} color={theme.color.success} />
          <Text style={styles.readyTitle}>Your reel is ready</Text>
        </Animated.View>
        <Text style={styles.summary} numberOfLines={3}>
          {state.ai ? state.summary : 'AI was busy, so this edit uses your clips in order, without captions. Try again later for the full AI edit.'}
        </Text>
        <SectionLabel>Pick a style · it plays above</SectionLabel>
        {group(false)}
        {group(true)}
        {locked ? <Hint>Premium styles are free to preview. Exporting one needs Pro, or pick a free style.</Hint> : null}
        <ActionButton icon="share-outline" label="Export and post" onPress={() => onExport?.()} tone="brand"
          disabled={!chosen || locked || !onExport} />
        <ActionButton icon="create-outline" label="Fine-tune in the editor" onPress={onKeep} disabled={!chosen} />
        <Hint>After export you can save it to your phone or share it straight to Instagram.</Hint>
      </Animated.View>
    );
  }
  return (
    <View style={styles.gap}>
      <Text style={styles.summary} numberOfLines={2}>
        {state.ai ? state.summary : 'AI was busy, so these edits use your clips in order, without captions. Try again later for the full AI edit.'}
      </Text>
      <SectionLabel>Free</SectionLabel>
      {group(false)}
      <SectionLabel>Premium</SectionLabel>
      {group(true)}
      {chosen?.premium && !premiumAllowed ? <Hint>Preview premium edits for free. Exporting one needs Pro.</Hint> : null}
      <ActionButton icon="checkmark" label={chosen ? `Keep the ${chosen.label} edit` : 'Pick a style to preview it'}
        onPress={onKeep} tone="brand" disabled={!chosen} />
      <Hint>Everything stays editable. Undo goes back to your own edit.</Hint>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: theme.space.sm },
  working: { alignItems: 'center', gap: theme.space.md, paddingVertical: theme.space.md },
  sparkle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.brandTint },
  thumbs: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center' },
  thumb: { width: 36, height: 56, borderRadius: 6, overflow: 'hidden', backgroundColor: theme.color.surface2, opacity: 0.55, borderWidth: 1.5, borderColor: 'transparent' },
  thumbOn: { opacity: 1, borderColor: theme.color.brand, transform: [{ scale: 1.08 }] },
  thumbDone: { opacity: 0.9 },
  sweep: { backgroundColor: 'transparent' },
  steps: { alignSelf: 'stretch', gap: 8, paddingHorizontal: theme.space.sm },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepText: { ...type.label, color: theme.color.onSurface2 },
  stepTextOn: { ...type.labelStrong, color: theme.color.onSurface },
  stepTextLater: { color: theme.color.onSurface3 },
  readyHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  readyTitle: { ...type.title },
  cardSlot: { flex: 1 },
  summary: { ...type.label, color: theme.color.onSurface2 },
  grid: { flexDirection: 'row', gap: theme.space.sm },
  card: {
    minHeight: 96, padding: theme.space.sm, borderRadius: theme.radius.md, gap: 4,
    backgroundColor: theme.color.surface2, borderWidth: 1.5, borderColor: theme.color.border,
  },
  cardOn: { borderColor: theme.color.brand, backgroundColor: theme.color.brandTint },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { ...type.labelStrong },
  cardBlurb: { ...type.label, color: theme.color.onSurface3 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 5, paddingVertical: 1,
    borderRadius: theme.radius.pill, backgroundColor: theme.color.warning,
  },
  badgeText: { ...type.label, color: theme.color.onWarning },
});
