// "Edit for me": the AI edits the reel. Six styles from one AI plan: three free, three premium.
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { AUTO_STYLES, type AutoStyle } from '@/src/editor/autoStyles';
import { theme, type } from '@/src/theme';
import { ActionButton, ErrorText, Hint, SectionLabel } from './controls';

export type EditForMeState =
  | { phase: 'working'; step: string }
  | { phase: 'ready'; summary: string; ai: boolean }
  | { phase: 'error'; message: string };

export function EditForMeTool({ state, selected, premiumAllowed, onPick, onKeep, onRetry, readyToPost = false, onExport }: {
  state: EditForMeState;
  selected: string | null;
  premiumAllowed: boolean;
  onPick: (style: AutoStyle) => void;
  onKeep: () => void;
  onRetry: () => void;
  /** Arrived from "I already have clips": the finished reel is the goal, the editor is optional. */
  readyToPost?: boolean;
  onExport?: () => void;
}) {
  if (state.phase === 'working') {
    return (
      <View style={styles.working} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.color.brand} />
        <Text style={styles.workingText}>{state.step}</Text>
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
      {AUTO_STYLES.filter((style) => style.premium === premium).map((style) => {
        const active = selected === style.id;
        return (
          <Pressable key={style.id} onPress={() => onPick(style)} style={[styles.card, active && styles.cardOn]}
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
          </Pressable>
        );
      })}
    </View>
  );
  const chosen = AUTO_STYLES.find((style) => style.id === selected);
  const locked = !!chosen?.premium && !premiumAllowed;
  if (readyToPost) {
    return (
      <View style={styles.gap} testID="reel-ready">
        <Text style={styles.readyTitle}>Your reel is ready</Text>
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
      </View>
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
  working: { alignItems: 'center', gap: theme.space.sm, paddingVertical: theme.space.lg },
  workingText: { ...type.labelStrong },
  readyTitle: { ...type.title },
  summary: { ...type.label, color: theme.color.onSurface2 },
  grid: { flexDirection: 'row', gap: theme.space.sm },
  card: {
    flex: 1, minHeight: 96, padding: theme.space.sm, borderRadius: theme.radius.md, gap: 4,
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
