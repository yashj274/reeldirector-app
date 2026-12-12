import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';

import { PressScale } from '@/src/motion';
import { theme, type } from '@/src/theme';

export function SectionLabel({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <Text style={styles.hint}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <Text style={styles.error} accessibilityRole="alert">{children}</Text>;
}

export function Choice({ label, active, onPress, fontFamily }: { label: string; active: boolean; onPress: () => void; fontFamily?: string }) {
  return (
    <Pressable onPress={onPress} style={[styles.choice, active && styles.choiceOn]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }}>
      <Text style={[styles.choiceText, active && styles.choiceTextOn, fontFamily ? { fontFamily } : null]}>{label}</Text>
    </Pressable>
  );
}

/** A single row of choices that scrolls sideways, so a drawer stays short. */
export function ChoiceRow({ options, selected, onSelect, fontFor }: {
  options: [string, string][]; selected: string; onSelect: (value: string) => void; fontFor?: (value: string) => string | undefined;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.choiceRow} keyboardShouldPersistTaps="handled">
      {options.map(([value, label]) => <Choice key={value} label={label} active={selected === value} onPress={() => onSelect(value)} fontFamily={fontFor?.(value)} />)}
    </ScrollView>
  );
}

export function ActionButton({ icon, label, onPress, loading = false, tone = 'neutral', disabled = false }: {
  icon: string; label: string; onPress: () => void; loading?: boolean; tone?: 'neutral' | 'brand' | 'danger'; disabled?: boolean;
}) {
  const iconColor = tone === 'danger' ? theme.color.error : theme.color.onSurface;
  return (
    <PressScale
      style={[styles.action, tone === 'brand' && styles.actionBrand, (loading || disabled) && styles.disabled]}
      onPress={onPress} disabled={loading || disabled} accessibilityRole="button" accessibilityLabel={label}
      feedback={tone === 'brand' ? 'press' : null}
    >
      {loading ? <ActivityIndicator color={theme.color.onSurface} /> : <Ionicons name={icon as any} size={18} color={tone === 'brand' ? theme.color.onBrand : iconColor} />}
      <Text style={[styles.actionText, tone === 'brand' && { color: theme.color.onBrand }, tone === 'danger' && { color: theme.color.error }]}>{label}</Text>
    </PressScale>
  );
}

/**
 * A 0–100 slider. Drag along the bar or tap a point; `onStart` fires once per
 * drag so the change undoes in one step.
 */
export function LevelSlider({ value, onChange, onStart, label, format, step = 1 }: {
  value: number; onChange: (value: number) => void; onStart?: () => void; label: string;
  format?: (value: number) => string; // the value label, '42%' by default
  step?: number; // snap to multiples of this (0 – 100 scale)
}) {
  const [width, setWidth] = useState(1);
  const widthRef = useRef(1);
  widthRef.current = width;
  const snap = (fraction: number) => Math.round(Math.max(0, Math.min(1, fraction)) * 100 / step) * step;
  const callbacks = useRef({ onChange, onStart, snap });
  callbacks.current = { onChange, onStart, snap };
  const startX = useRef(0);
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (event) => {
      callbacks.current.onStart?.();
      startX.current = event.nativeEvent.locationX;
      callbacks.current.onChange(callbacks.current.snap(startX.current / widthRef.current));
    },
    onPanResponderMove: (_event, gesture) => {
      callbacks.current.onChange(callbacks.current.snap((startX.current + gesture.dx) / widthRef.current));
    },
    onPanResponderTerminationRequest: () => false,
  })).current;
  const percent = Math.max(0, Math.min(100, value));
  return (
    <View style={styles.sliderRow}>
      <View
        style={styles.sliderTrack}
        onLayout={(event) => setWidth(Math.max(1, event.nativeEvent.layout.width))}
        {...pan.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={format ? { text: format(percent) } : { min: 0, max: 100, now: percent }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => onChange(Math.max(0, Math.min(100, percent + (event.nativeEvent.actionName === 'increment' ? 10 : -10))))}
      >
        <View pointerEvents="none" style={styles.sliderRail}><View style={[styles.sliderFill, { width: `${percent}%` }]} /></View>
        <View pointerEvents="none" style={[styles.sliderKnob, { left: `${percent}%` }]} />
      </View>
      <Text style={styles.sliderValue}>{format ? format(percent) : `${Math.round(percent)}%`}</Text>
    </View>
  );
}

/**
 * A filter or look shown on a picture: the current frame with the filter applied
 * (CSS on the web, a tint on phones, as in the preview).
 */
export function Swatch({ source, css, tint, label, active, onPress, grid = false }: {
  source: any; css?: string; tint?: { color?: string; opacity: number }; label: string; active: boolean; onPress: () => void;
  /** Fill a grid cell (3 per row, like Edits' filter grid) instead of a fixed 64px tile. */
  grid?: boolean;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.swatch, grid && styles.swatchGrid]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }}>
      <View style={[grid ? styles.swatchFrameGrid : styles.swatchFrame, active && styles.swatchFrameOn]}>
        {source ? <ExpoImage source={source} style={[StyleSheet.absoluteFill, Platform.OS === 'web' && css ? ({ filter: css } as any) : null]} contentFit="cover" /> : null}
        {Platform.OS !== 'web' && tint?.color ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint.color, opacity: tint.opacity }]} /> : null}
      </View>
      <Text style={[styles.swatchLabel, active && styles.swatchLabelOn]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, disabled = false, active = false, size = 20 }: {
  icon: string; label: string; onPress: () => void; disabled?: boolean; active?: boolean; size?: number;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.iconButton, active && styles.iconButtonActive]} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}>
      <Ionicons name={icon as any} size={size} color={disabled ? theme.color.borderStrong : active ? theme.color.brand : theme.color.onSurface} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sectionLabel: { ...type.caps, marginTop: theme.space.md, marginBottom: theme.space.sm },
  hint: { ...type.label, color: theme.color.onSurface3, marginTop: theme.space.sm, lineHeight: 17 },
  error: { ...type.label, color: theme.color.error, marginVertical: theme.space.sm, textAlign: 'center' },
  choiceRow: { gap: theme.space.sm, paddingRight: theme.space.lg },
  choice: {
    minHeight: 34, paddingHorizontal: theme.space.md, borderRadius: theme.radius.pill, justifyContent: 'center',
    backgroundColor: theme.color.surface3, borderWidth: 1, borderColor: theme.color.border,
  },
  choiceOn: { backgroundColor: theme.color.brandTint, borderColor: theme.color.brand },
  choiceText: { ...type.label, color: theme.color.onSurface },
  choiceTextOn: { color: theme.color.onBrandTint, fontFamily: theme.font.textBold },
  action: {
    minHeight: 44, borderRadius: theme.radius.md, paddingHorizontal: theme.space.lg, marginVertical: theme.space.xs,
    backgroundColor: theme.color.surface3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space.sm,
  },
  actionBrand: { backgroundColor: theme.color.brand },
  actionText: { ...type.bodyStrong },
  disabled: { opacity: 0.5 },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space.md, minHeight: 40 },
  sliderTrack: { flex: 1, height: 36, justifyContent: 'center' },
  sliderRail: { height: 4, borderRadius: 2, backgroundColor: theme.color.borderStrong, overflow: 'hidden' },
  sliderFill: { height: '100%', backgroundColor: theme.color.brand },
  sliderKnob: {
    position: 'absolute', width: 20, height: 20, marginLeft: -10, borderRadius: 10,
    backgroundColor: theme.color.white, borderWidth: 2, borderColor: theme.color.brand,
  },
  sliderValue: { ...type.labelStrong, minWidth: 42, textAlign: 'right' },
  swatch: { width: 64, alignItems: 'center', gap: theme.space.xs },
  swatchFrame: {
    width: 60, height: 80, borderRadius: theme.radius.md, overflow: 'hidden', backgroundColor: theme.color.surface3,
    borderWidth: 2, borderColor: theme.color.transparent,
  },
  swatchFrameOn: { borderColor: theme.color.brand },
  swatchGrid: { width: '31.5%' },
  // Its own complete style: merging over swatchFrame would keep the fixed 80px height on web.
  swatchFrameGrid: {
    width: '100%', aspectRatio: 3 / 4, borderRadius: theme.radius.md, overflow: 'hidden', backgroundColor: theme.color.surface3,
    borderWidth: 2, borderColor: theme.color.transparent,
  },
  swatchLabel: { ...type.label, color: theme.color.onSurface2 },
  swatchLabelOn: { color: theme.color.onSurface, fontFamily: theme.font.textBold },
  iconButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  iconButtonActive: { backgroundColor: theme.color.brandTint },
});
