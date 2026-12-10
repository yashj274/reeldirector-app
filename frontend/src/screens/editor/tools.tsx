import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';

import { MIN_ITEM, SPEEDS, TEXT_PLACEHOLDER, TEXT_SIZES, sizeName, type SizeName } from '@/src/editor/editDoc';
import { fadeSpans, MAX_FADE } from '@/src/editor/audioMix';
import { FONT_GROUPS, REEL_FONTS, expoFontFamily, getFont, type FontGroup } from '@/src/editor/fonts';
import { loadLazyFonts } from '@/src/editor/fontAssets';
import { isLoaded as isFontLoaded } from 'expo-font';
import { CLIP_FILTERS, LOOKS, presetCss } from '@/src/editor/looks';
import { IN_ANIMATIONS, OUT_ANIMATIONS, animationIn, animationOut } from '@/src/editor/textAnim';
import { TEXT_EFFECTS, textEffect } from '@/src/editor/textEffects';
import { TEXT_LOOKS, TEXT_STYLES, TITLE_LAYOUTS } from '@/src/editor/textStyles';
import { CURVE_CHANNELS, HSL_COLORS, WHEELS, curveAt, type CurveChannel, type HslColor } from '@/src/editor/looks';
import { sharedCompositor } from '@/src/editor/glRenderer';
import { SOUND_EFFECTS } from '@/src/editor/sfx';
import { MAX_SCALE, MOTION_PRESETS, motionAt, panLimit, presetFor, removeKeyAt, setKeyAt, type MotionKey } from '@/src/editor/motion';
import { timecode } from '@/src/editor/timelineScale';
import {
  layerCss, maskCss, MAX_TRANSITION, MIN_TRANSITION, normalizeTransition, TRANSITION_CATEGORIES, TRANSITION_LIBRARY, transitionFrame, transitionInfo, TRENDING,
  type LayerFx, type TransitionCategory,
} from '@/src/editor/transitions';
import { EFFECTS, EFFECT_CATEGORIES, EFFECT_MAX_SECONDS, EFFECT_MIN_SECONDS, effectInfo, effectPreview, effectSeconds, fxCss, type ClipEffect, type EffectCategory } from '@/src/editor/effects';
import type { Adjust, AudioItem, EditMeta, EditProject, ImageItem, TextItem, Transition, TransitionType, VideoItem } from '@/src/editor/types';
import { theme, type } from '@/src/theme';
import { ActionButton, ChoiceRow, ErrorText, Hint, LevelSlider, SectionLabel, Swatch } from './controls';
import { ReelText } from './ReelText';
import { MusicLibrary } from './MusicLibrary';
import type { LibraryTrack } from '@/src/api';

export type ProjectClip = { shotIndex: number; src: string; sourceDuration: number; frameUrl?: string | null; title: string };

// ---------------------------------------------------------------- selected clip

export function SpeedTool({ item, onSpeed, onSmooth }: { item: VideoItem; onSpeed: (speed: number) => void; onSmooth: (on: boolean) => void }) {
  return (
    <>
      <ChoiceRow options={SPEEDS.map((speed) => [String(speed), `${speed}×`] as [string, string])} selected={String(item.speed)} onSelect={(value) => onSpeed(Number(value))} />
      {item.speed < 1 ? (
        <>
          <SectionLabel>Slow motion</SectionLabel>
          <ChoiceRow options={[['off', 'Standard'], ['on', 'Smooth']]} selected={item.smoothSlowMo ? 'on' : 'off'} onSelect={(value) => onSmooth(value === 'on')} />
        </>
      ) : null}
    </>
  );
}

export function MotionTool({ item, playhead, onChange, onStart }: {
  item: VideoItem; playhead: number; onChange: (keys: MotionKey[] | undefined, history?: boolean) => void; onStart: () => void;
}) {
  const u = Math.max(0, Math.min(1, (playhead - item.start) / Math.max(0.01, item.duration)));
  const keys = item.motion;
  const state = motionAt(keys, u);
  const preset = presetFor(keys);
  const keyHere = keys?.some((key) => Math.abs(key.t - u) <= 0.02);
  const limit = panLimit(state.scale);
  const toPercent = (value: number) => (limit ? Math.round((value / limit + 1) * 50) : 50);
  const fromPercent = (percent: number) => (percent / 50 - 1) * limit;
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.transitionRow}>
        {[{ id: 'none', label: 'None', icon: 'close-outline', keys: undefined as MotionKey[] | undefined }, ...MOTION_PRESETS].map((option) => {
          const on = preset === option.id;
          return (
            <Pressable key={option.id} style={[styles.motionTile, on && styles.tileOn]} onPress={() => onChange(option.keys)}
              accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Motion: ${option.label}`}>
              <Ionicons name={option.icon as any} size={20} color={on ? theme.color.onBrandTint : theme.color.onSurface} />
              <Text numberOfLines={1} style={[styles.fontName, on && { color: theme.color.onBrandTint }]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <SectionLabel>{keyHere ? 'Keyframe at the playhead' : 'Set a keyframe at the playhead'}</SectionLabel>
      <LevelSlider label="Zoom" value={Math.round((state.scale - 1) / (MAX_SCALE - 1) * 100)} step={1} onStart={onStart}
        format={(percent) => `${Math.round((1 + percent / 100 * (MAX_SCALE - 1)) * 100)}%`}
        onChange={(percent) => onChange(setKeyAt(keys, u, { scale: 1 + percent / 100 * (MAX_SCALE - 1) }), false)} />
      <LevelSlider label="Left / right" value={toPercent(state.x)} step={1} onStart={onStart} format={(percent) => `${percent - 50}`}
        onChange={(percent) => onChange(setKeyAt(keys, u, { x: fromPercent(percent) }), false)} />
      <LevelSlider label="Up / down" value={toPercent(state.y)} step={1} onStart={onStart} format={(percent) => `${percent - 50}`}
        onChange={(percent) => onChange(setKeyAt(keys, u, { y: fromPercent(percent) }), false)} />
      {keyHere ? <ActionButton icon="remove-circle-outline" label="Remove this keyframe" onPress={() => onChange(removeKeyAt(keys, u))} /> : null}
      {keys?.length ? <Hint>{`${keys.length} keyframes`}</Hint> : null}
    </>
  );
}

/** Crop (like Edits): zoom into the clip and choose which part shows. Keyframed moves play on top. */
export function CropTool({ value, onStart, onChange }: {
  value: { scale: number; x: number; y: number } | undefined; onStart: () => void;
  onChange: (crop: { scale: number; x: number; y: number } | undefined, history?: boolean) => void;
}) {
  const crop = value || { scale: 1, x: 0, y: 0 };
  const limit = panLimit(crop.scale);
  const set = (next: { scale: number; x: number; y: number }) => {
    const l = panLimit(next.scale);
    const clean = { scale: Math.round(next.scale * 100) / 100, x: Math.round(Math.max(-l, Math.min(l, next.x)) * 1000) / 1000, y: Math.round(Math.max(-l, Math.min(l, next.y)) * 1000) / 1000 };
    onChange(clean.scale <= 1.001 && !clean.x && !clean.y ? undefined : clean);
  };
  const toPercent = (v: number) => (limit ? Math.round((v / limit + 1) * 50) : 50);
  const fromPercent = (p: number) => (p / 50 - 1) * limit;
  return (
    <>
      <ChoiceRow options={[['1', 'Full'], ['1.25', '1.25×'], ['1.5', '1.5×'], ['2', '2×']]}
        selected={String([1, 1.25, 1.5, 2].find((s) => Math.abs(s - crop.scale) < 0.01) ?? '')}
        onSelect={(v) => { onStart(); set({ ...crop, scale: Number(v) }); }} />
      <SectionLabel>Zoom</SectionLabel>
      <LevelSlider label="Crop zoom" step={1} value={Math.round(((crop.scale - 1) / (MAX_SCALE - 1)) * 100)}
        format={() => `${crop.scale.toFixed(2)}×`} onStart={onStart} onChange={(v) => set({ ...crop, scale: 1 + (v / 100) * (MAX_SCALE - 1) })} />
      <SectionLabel>Left – right</SectionLabel>
      <LevelSlider label="Crop left to right" step={1} value={toPercent(crop.x)} format={(p) => `${Math.round(p - 50)}`}
        onStart={onStart} onChange={(p) => set({ ...crop, x: fromPercent(p) })} />
      <SectionLabel>Up – down</SectionLabel>
      <LevelSlider label="Crop up to down" step={1} value={toPercent(crop.y)} format={(p) => `${Math.round(p - 50)}`}
        onStart={onStart} onChange={(p) => set({ ...crop, y: fromPercent(p) })} />
      {value ? <ActionButton icon="refresh-outline" label="Reset crop" onPress={() => { onStart(); onChange(undefined, true); }} /> : null}
      <Hint>Zoom in, then slide to keep the part you want. Motion keyframes and effects still play on top.</Hint>
    </>
  );
}

export function OpacityTool({ value, onStart, onChange }: { value: number; onStart: () => void; onChange: (opacity: number) => void }) {
  return (
    <>
      <SectionLabel>Opacity</SectionLabel>
      <LevelSlider label="Opacity" value={Math.round(value * 100)} onStart={onStart} onChange={(next) => onChange(next / 100)} />
      <Hint>Lower it to see through this layer. A see-through main clip fades toward black.</Hint>
    </>
  );
}

export function VolumeTool({ item, onStart, onVolume, masterVolume, onMaster }: {
  item: VideoItem | AudioItem; onStart: () => void; onVolume: (volume: number) => void; masterVolume?: number; onMaster?: (volume: number) => void;
}) {
  return (
    <>
      <SectionLabel>{item.type === 'audio' ? (item.role === 'voiceover' ? 'Voiceover level' : item.role === 'clip' ? 'Clip sound level' : item.role === 'sfx' ? 'Sound level' : 'Music level') : 'This clip'}</SectionLabel>
      <LevelSlider label="Volume" value={Math.round((item.volume ?? 1) * 100)} onStart={onStart} onChange={(value) => onVolume(value / 100)} />
      {item.type === 'video' && onMaster && masterVolume !== undefined ? (
        <>
          <SectionLabel>All clip sound</SectionLabel>
          <LevelSlider label="All clip sound" value={Math.round(masterVolume * 100)} onStart={onStart} onChange={(value) => onMaster(value / 100)} />
          <Hint>Each clip’s level is multiplied by this. Music and voiceover have their own levels.</Hint>
        </>
      ) : null}
    </>
  );
}

/** Filter swatches of the current frame, with a strength slider for the chosen one. */
function FilterSwatches({ options, selected, intensity, frame, onSelect, onIntensity, onStart, grid = false }: {
  options: [string, string][]; selected: string; intensity: number; frame: any;
  onSelect: (id: string) => void; onIntensity: (value: number) => void; onStart: () => void; grid?: boolean;
}) {
  const tiles = options.map(([id, label]) => (
    <Swatch key={id} source={frame} label={label} active={selected === id} onPress={() => onSelect(id)} grid={grid}
      css={presetCss(id, selected === id ? intensity : 1)}
      tint={{ color: theme.filterTint[id], opacity: selected === id ? intensity : 1 }} />
  ));
  const strength = selected !== 'original' ? (
    <>
      <SectionLabel>Strength</SectionLabel>
      <LevelSlider label="Filter strength" value={Math.round(intensity * 100)} step={5} onStart={onStart} onChange={(value) => onIntensity(value / 100)} />
    </>
  ) : null;
  // In the grid the strength sits on top, so it stays reachable above a long list.
  return grid ? <>{strength}<View style={styles.swatchGrid}>{tiles}</View></> : (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatches}>{tiles}</ScrollView>
      {strength}
    </>
  );
}

// Adjust sliders like Edits: centre = no change. Fade only goes one way.
const ADJUST_SLIDERS: [Exclude<keyof Adjust, 'hsl' | 'wheels' | 'curves'>, string, boolean][] = [
  ['contrast', 'Contrast', true], ['saturation', 'Saturation', true], ['warmth', 'Warmth', true], ['tint', 'Tint', true],
  ['highlights', 'Highlights', true], ['shadows', 'Shadows', true], ['fade', 'Fade', false], ['vignette', 'Vignette', false],
  ['sharpen', 'Sharpen', false],
];

export function FilterTool({ item, frame, onFilter, onIntensity, onBrightness, onAdjust, onStart, onRetake, retaking, preview, onApplyAll, clipCount }: {
  item: VideoItem; frame: any; onFilter: (id: string) => void; onIntensity: (value: number) => void; onBrightness: (value: number) => void;
  onAdjust: (adjust: Adjust) => void; onStart: () => void; onRetake: () => void; retaking: boolean; preview: 'full' | 'approximate';
  /** Give every clip this clip's filter, strength and adjustments. */
  onApplyAll: () => void; clipCount: number;
}) {
  const [tab, setTab] = useState<'filters' | 'adjust' | 'hsl' | 'wheels' | 'curves'>('filters');
  const [hslColor, setHslColor] = useState<HslColor>('red');
  const [curveChannel, setCurveChannel] = useState<CurveChannel>('rgb');
  const adjust = item.adjust || {};
  const changed = !!item.brightness || Object.entries(adjust).some(([key, value]) => key !== 'hsl' && key !== 'wheels' && key !== 'curves' && Boolean(value));
  return (
    <>
      <PanelTabs tabs={[['filters', 'Filters'], ['adjust', 'Adjust'], ['hsl', 'HSL'], ['wheels', 'Wheels'], ['curves', 'Curves']]} value={tab} onChange={setTab} />
      {tab === 'curves' ? (
        <>
          <View style={styles.hslDots}>
            {CURVE_CHANNELS.map((channel) => {
              const on = channel === curveChannel;
              const changed = (adjust.curves?.[channel] || []).some(Boolean);
              return (
                <Pressable key={channel} onPress={() => setCurveChannel(channel)} accessibilityRole="button" accessibilityLabel={`${channel} curve`}
                  accessibilityState={{ selected: on }}
                  style={[styles.hslDot, { backgroundColor: channel === 'rgb' ? theme.color.white : theme.hslSwatch[channel === 'green' ? 'green' : channel] }, on && styles.hslDotOn]}>
                  {changed ? <View style={[styles.hslChanged, channel === 'rgb' && styles.curveChangedDark]} /> : null}
                </Pressable>
              );
            })}
          </View>
          <CurvePreview points={adjust.curves?.[curveChannel] || [0, 0, 0]} />
          {(['Shadows', 'Midtones', 'Highlights'] as const).map((label, index) => {
            const entry = adjust.curves?.[curveChannel] || [0, 0, 0];
            return (
              <View key={label}>
                <SectionLabel>{label}</SectionLabel>
                <LevelSlider label={`${curveChannel} curve ${label}`} step={2} value={Math.round(((entry[index] || 0) + 100) / 2)}
                  format={(v) => `${Math.round(v * 2 - 100)}`} onStart={onStart}
                  onChange={(v) => {
                    const next = [...entry] as [number, number, number];
                    next[index] = Math.round(v * 2 - 100);
                    const curves = { ...(adjust.curves || {}), [curveChannel]: next };
                    if (!next.some(Boolean)) delete curves[curveChannel];
                    onAdjust({ ...adjust, curves: Object.keys(curves).length ? curves : undefined });
                  }} />
              </View>
            );
          })}
          <Hint>Lift or crush the shadows, midtones and highlights. Pick a colour to curve one channel (e.g. blue up in the shadows).</Hint>
        </>
      ) : tab === 'wheels' ? (
        <>
          {WHEELS.map((name) => {
            const [hue, amount] = adjust.wheels?.[name] || [210, 0];
            const set = (next: [number, number]) => {
              const wheels = { ...(adjust.wheels || {}), [name]: next };
              if (!next[1]) delete wheels[name];
              onAdjust({ ...adjust, wheels: Object.keys(wheels).length ? wheels : undefined });
            };
            return (
              <View key={name} style={styles.wheelRow}>
                <View style={styles.wheelHead}>
                  <View style={[styles.wheelDot, { backgroundColor: `hsl(${Math.round(hue)}, 85%, 55%)`, opacity: 0.35 + 0.65 * (amount / 100) }]} />
                  <Text style={styles.fontName}>{name[0].toUpperCase() + name.slice(1)}</Text>
                </View>
                <LevelSlider label={`${name} colour`} step={1} value={Math.round((hue / 360) * 100)}
                  format={() => `${Math.round(hue)}°`} onStart={onStart} onChange={(v) => set([Math.round((v / 100) * 360), amount || 30])} />
                <LevelSlider label={`${name} amount`} step={2} value={Math.round(amount)} onStart={onStart} onChange={(v) => set([hue, Math.round(v)])} />
              </View>
            );
          })}
          <Hint>Colour the shadows, midtones and highlights separately, like a colourist (e.g. teal shadows, warm highlights).</Hint>
        </>
      ) : tab === 'hsl' ? (
        <>
          <View style={styles.hslDots}>
            {HSL_COLORS.map((color) => {
              const on = color === hslColor;
              const changed = (adjust.hsl?.[color] || []).some(Boolean);
              return (
                <Pressable key={color} onPress={() => setHslColor(color)} accessibilityRole="button" accessibilityLabel={`${color} colours`}
                  accessibilityState={{ selected: on }} style={[styles.hslDot, { backgroundColor: theme.hslSwatch[color] }, on && styles.hslDotOn]}>
                  {changed ? <View style={styles.hslChanged} /> : null}
                </Pressable>
              );
            })}
          </View>
          {(['Hue', 'Saturation', 'Lightness'] as const).map((label, index) => {
            const entry = adjust.hsl?.[hslColor] || [0, 0, 0];
            return (
              <View key={label}>
                <SectionLabel>{label}</SectionLabel>
                <LevelSlider label={`${hslColor} ${label}`} step={2} value={Math.round(((entry[index] || 0) + 100) / 2)}
                  format={(v) => `${Math.round(v * 2 - 100)}`} onStart={onStart}
                  onChange={(v) => {
                    const next = [...entry] as [number, number, number];
                    next[index] = Math.round(v * 2 - 100);
                    const hsl = { ...(adjust.hsl || {}), [hslColor]: next };
                    if (!next.some(Boolean)) delete hsl[hslColor];
                    onAdjust({ ...adjust, hsl: Object.keys(hsl).length ? hsl : undefined });
                  }} />
              </View>
            );
          })}
          <Hint>Change one colour only, like making skies bluer or greens softer.</Hint>
        </>
      ) : tab === 'filters' ? (
        <FilterSwatches options={CLIP_FILTERS} selected={item.filter?.presetId || 'original'} intensity={item.filter?.intensity ?? 1}
          frame={frame} onSelect={onFilter} onIntensity={onIntensity} onStart={onStart} grid />
      ) : (
        <>
          <SectionLabel>Brightness</SectionLabel>
          <LevelSlider label="Brightness" value={Math.round(((item.brightness || 0) + 0.5) * 100)} format={(v) => `${Math.round((v - 50) * 2)}`}
            onStart={onStart} onChange={(value) => onBrightness(Math.round((value / 100 - 0.5) * 100) / 100)} />
          {ADJUST_SLIDERS.map(([key, label, twoWay]) => (
            <View key={key}>
              <SectionLabel>{label}</SectionLabel>
              <LevelSlider label={label} step={2}
                value={twoWay ? Math.round(((adjust[key] || 0) + 100) / 2) : Math.round(adjust[key] || 0)}
                format={(v) => `${twoWay ? Math.round(v * 2 - 100) : Math.round(v)}`}
                onStart={onStart} onChange={(v) => onAdjust({ ...adjust, [key]: twoWay ? Math.round(v * 2 - 100) : Math.round(v) })} />
            </View>
          ))}
          {changed ? (
            <ActionButton icon="refresh-outline" label="Reset adjustments" onPress={() => { onStart(); onBrightness(0); onAdjust({}); }} />
          ) : null}
        </>
      )}
      {clipCount > 1 ? (
        <ActionButton icon="copy-outline" label={`Apply to all ${clipCount} clips`} onPress={onApplyAll} />
      ) : null}
      {preview === 'approximate' ? <Hint>Your phone shows a simplified filter preview. The exported video applies the full effect.</Hint> : null}
      {tab === 'filters' ? <ActionButton icon="refresh-outline" label="Retake this shot" onPress={onRetake} loading={retaking} /> : null}
    </>
  );
}

export function ClipPicker({ clips, onPick, onRecord, recordLabel, busy, currentSrc }: {
  clips: ProjectClip[]; onPick: (clip: ProjectClip) => void; onRecord: () => void; recordLabel: string; busy: boolean; currentSrc?: string;
}) {
  return (
    <>
      <View style={styles.clipGrid}>
        {clips.map((clip) => (
          <Pressable key={clip.shotIndex} style={[styles.clipCard, clip.src === currentSrc && styles.clipCardOn]} onPress={() => onPick(clip)} accessibilityRole="button" accessibilityLabel={`Use ${clip.title}`}>
            {clip.frameUrl ? <Image source={{ uri: clip.frameUrl }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Ionicons name="videocam" size={20} color={theme.color.onSurface3} />}
            <View style={styles.clipCaption}><Text style={styles.clipCaptionText} numberOfLines={1}>{clip.title}</Text></View>
          </Pressable>
        ))}
      </View>
      {!clips.length ? <Hint>No recorded clips yet.</Hint> : null}
      <ActionButton icon="videocam-outline" label={recordLabel} onPress={onRecord} loading={busy} />
    </>
  );
}

// ---------------------------------------------------------------- text

const SIZE_OPTIONS: [string, string][] = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']];
const COLOR_OPTIONS: [string, string][] = [['white', 'White'], ['gold', 'Gold'], ['pink', 'Pink'], ['black', 'Black']];
const POSITIONS: [string, string][] = [['15', 'Top'], ['50', 'Middle'], ['84', 'Bottom']];

export function TextTool({ item, onChange, onStart, fontsLoaded, playhead, reelDuration, onPreview }: {
  item: TextItem; onChange: (patch: Partial<TextItem>, history?: boolean) => void; onStart: () => void; fontsLoaded: boolean;
  playhead: number; reelDuration: number; onPreview: (side: 'in' | 'out') => void;
}) {
  const [fontGroup, setFontGroup] = useState<FontGroup | 'all'>('all');
  // The on-demand fonts (Poppins, Pacifico, …) load when the text tool opens.
  const [, setLazyReady] = useState(0);
  useEffect(() => { void loadLazyFonts().then((loaded) => { if (loaded) setLazyReady((n) => n + 1); }); }, []);
  const familyFor = (id: string) => {
    const family = expoFontFamily(id, 700);
    return getFont(id).lazy ? (isFontLoaded(family) ? family : undefined) : fontsLoaded ? family : undefined;
  };
  const role = item.role === 'caption' ? 'caption' : 'title';
  const colorName = Object.entries(theme.reelText).find(([, hex]) => hex.toLowerCase() === item.color.toLowerCase())?.[0] || 'white';
  const nearestY = POSITIONS.reduce((best, entry) => (Math.abs(Number(entry[0]) - item.y) < Math.abs(Number(best[0]) - item.y) ? entry : best))[0];
  const end = item.start + item.duration;
  const round = (value: number) => Math.round(value * 100) / 100;
  const setStart = (value: number) => {
    const start = round(Math.max(0, Math.min(end - MIN_ITEM, value)));
    onChange({ start, duration: round(end - start) });
  };
  const setEnd = (value: number) => onChange({ duration: round(Math.max(MIN_ITEM, Math.min(Math.max(reelDuration, item.start + MIN_ITEM), value) - item.start)) });
  return (
    <>
      <TextInput
        value={item.text} onFocus={onStart} onChangeText={(text) => onChange({ text: text.slice(0, 180) }, false)}
        placeholder={TEXT_PLACEHOLDER} placeholderTextColor={theme.color.onSurface3} maxLength={180} multiline
        autoFocus={!item.text}
        style={styles.input} accessibilityLabel="Text"
      />
      <SectionLabel>Styles</SectionLabel>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tiles} keyboardShouldPersistTaps="handled">
        {TEXT_LOOKS.map((look) => {
          const active = item.fontId === look.fontId && item.color.toLowerCase() === look.color.toLowerCase() && textEffect(item) === look.effect;
          const family = familyFor(look.fontId);
          return (
            <Pressable key={look.id} onPress={() => onChange({ fontId: look.fontId, color: look.color, effect: look.effect })}
              style={[styles.fontTile, styles.lookTile, active && styles.tileOn]} accessibilityRole="button" accessibilityLabel={`Text style: ${look.label}`} accessibilityState={{ selected: active }}>
              <Text style={[styles.fontSample, { fontFamily: family, color: look.color },
                look.effect === 'outline' ? styles.lookOutline : look.effect === 'shadow' ? styles.lookShadow : null,
                look.effect === 'box' ? styles.lookBox : look.effect === 'soft' ? styles.lookSoft : null]} numberOfLines={1}>Aa</Text>
              <Text style={styles.fontName} numberOfLines={1}>{look.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <SectionLabel>Font</SectionLabel>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow} keyboardShouldPersistTaps="handled">
        {([['all', 'All'], ...FONT_GROUPS] as [FontGroup | 'all', string][]).map(([group, label]) => (
          <Pressable key={group} onPress={() => setFontGroup(group)} style={[styles.categoryChip, fontGroup === group && styles.categoryChipOn]}
            accessibilityRole="tab" accessibilityState={{ selected: fontGroup === group }}>
            <Text style={[styles.categoryText, fontGroup === group && styles.categoryTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tiles} keyboardShouldPersistTaps="handled">
        {REEL_FONTS.filter((font) => fontGroup === 'all' || font.group === fontGroup).map((font) => {
          const active = item.fontId === font.id;
          const family = familyFor(font.id);
          return (
            <Pressable key={font.id} onPress={() => onChange({ fontId: font.id })} style={[styles.fontTile, active && styles.tileOn]}
              accessibilityRole="button" accessibilityLabel={`Font: ${font.label}`} accessibilityState={{ selected: active }}>
              <Text style={[styles.fontSample, { fontFamily: family }]} numberOfLines={1}>Aa</Text>
              <Text style={[styles.fontName, { fontFamily: family }]} numberOfLines={1}>{font.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <SectionLabel>Style</SectionLabel>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tiles} keyboardShouldPersistTaps="handled">
        {TEXT_EFFECTS.map(([effect, label]) => {
          const active = textEffect(item) === effect;
          return (
            <Pressable key={effect} onPress={() => onChange({ effect })} style={[styles.effectTile, active && styles.tileOn]}
              accessibilityRole="button" accessibilityLabel={`Text style: ${label}`} accessibilityState={{ selected: active }}>
              <View style={styles.effectStage}>
                <ReelText item={{ effect, role: item.role, color: item.color }} text="Aa" fontSize={20} frameWidth={320}
                  fontFamily={fontsLoaded ? expoFontFamily(item.fontId, 700) : undefined} lines={1} />
              </View>
              <Text style={styles.fontName}>{label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <SectionLabel>Colour</SectionLabel>
      <ChoiceRow options={COLOR_OPTIONS} selected={colorName} onSelect={(value) => onChange({ color: theme.reelText[value] })} />
      <SectionLabel>Size</SectionLabel>
      <ChoiceRow options={SIZE_OPTIONS} selected={sizeName(item)} onSelect={(value) => onChange({ size: TEXT_SIZES[role][value as SizeName] })} />
      {/* Any size, like Edits' size slider: 2 – 16 % of the frame's shorter edge (the export matches). */}
      <LevelSlider label="Text size" step={1} value={Math.round(((Math.max(2, Math.min(16, item.size)) - 2) / 14) * 100)}
        format={() => `${Math.round(item.size * 10) / 10}`} onStart={onStart}
        onChange={(value) => onChange({ size: Math.round((2 + (value / 100) * 14) * 10) / 10 }, false)} />
      <SectionLabel>Animation in</SectionLabel>
      <ChoiceRow options={IN_ANIMATIONS} selected={animationIn(item)} onSelect={(value) => { onChange({ animationIn: value as TextItem['animationIn'] }); if (value !== 'none') onPreview('in'); }} />
      <SectionLabel>Animation out</SectionLabel>
      <ChoiceRow options={OUT_ANIMATIONS} selected={animationOut(item)} onSelect={(value) => { onChange({ animationOut: value as TextItem['animationOut'] }); if (value !== 'none') onPreview('out'); }} />
      <Hint>Picking an animation plays it on the preview.</Hint>
      <SectionLabel>On screen</SectionLabel>
      <TimeRow label="Starts" value={item.start} onSet={() => setStart(playhead)} onNudge={(delta) => setStart(item.start + delta)} />
      <TimeRow label="Ends" value={end} onSet={() => setEnd(playhead)} onNudge={(delta) => setEnd(end + delta)} />
      <Hint>Or drag the ends of the text on the timeline.</Hint>
      <SectionLabel>Position</SectionLabel>
      <ChoiceRow options={POSITIONS} selected={nearestY} onSelect={(value) => onChange({ y: Number(value), x: 50 })} />
      <Hint>Or drag the text on the preview. It snaps to the centre lines.</Hint>
      <SectionLabel>Quick styles</SectionLabel>
      <ChoiceRow
        options={TEXT_STYLES.map((style) => [style.id, style.label] as [string, string])} selected=""
        fontFor={(id) => fontsLoaded ? expoFontFamily(TEXT_STYLES.find((style) => style.id === id)!.font, 700) : undefined}
        onSelect={(id) => {
          const style = TEXT_STYLES.find((value) => value.id === id)!;
          onChange({
            fontId: style.font, size: TEXT_SIZES[role][style.size as SizeName], color: theme.reelText[style.color] || theme.reelText.white,
            y: style.position === 'top' ? 15 : style.position === 'center' ? 50 : 84, x: 50, animationIn: style.animation,
          });
        }}
      />
    </>
  );
}

function TimeRow({ label, value, onSet, onNudge }: { label: string; value: number; onSet: () => void; onNudge: (delta: number) => void }) {
  return (
    <View style={styles.timeRow}>
      <Text style={styles.timeLabel}>{label}</Text>
      <Text style={styles.timeValue}>{timecode(value)}</Text>
      <Pressable onPress={() => onNudge(-0.1)} style={styles.nudge} accessibilityRole="button" accessibilityLabel={`${label} 0.1 seconds earlier`} hitSlop={4}>
        <Ionicons name="remove" size={16} color={theme.color.onSurface} />
      </Pressable>
      <Pressable onPress={() => onNudge(0.1)} style={styles.nudge} accessibilityRole="button" accessibilityLabel={`${label} 0.1 seconds later`} hitSlop={4}>
        <Ionicons name="add" size={16} color={theme.color.onSurface} />
      </Pressable>
      <Pressable onPress={onSet} style={styles.setButton} accessibilityRole="button" accessibilityLabel={`${label} at the playhead`}>
        <Ionicons name="locate-outline" size={14} color={theme.color.onSurface} />
        <Text style={styles.setText}>Playhead</Text>
      </Pressable>
    </View>
  );
}

export function TextAddTool({ onAdd, onAddTitle }: { onAdd: () => void; onAddTitle: (layoutId: string) => void }) {
  const [, setLazyReady] = useState(0);
  useEffect(() => { void loadLazyFonts().then((loaded) => { if (loaded) setLazyReady((n) => n + 1); }); }, []);
  const family = (id: string) => { const name = expoFontFamily(id, 700); return isFontLoaded(name) ? name : undefined; };
  return (
    <>
      <ActionButton icon="add" label="Add text at the playhead" onPress={onAdd} tone="brand" />
      <SectionLabel>Titles</SectionLabel>
      <View style={styles.titleGrid}>
        {TITLE_LAYOUTS.map((layout) => (
          <Pressable key={layout.id} onPress={() => onAddTitle(layout.id)} style={styles.titleTile} accessibilityRole="button" accessibilityLabel={`Add title: ${layout.label}`}>
            {layout.parts.map((part, index) => (
              <Text key={index} numberOfLines={1} style={[index ? styles.titleSub : styles.titleMain, { fontFamily: family(part.fontId), color: part.color },
                part.effect === 'box' ? styles.lookBox : part.effect === 'soft' ? styles.lookSoft : part.effect === 'outline' ? styles.lookOutline : part.effect === 'shadow' ? styles.lookShadow : null]}>
                {part.text}
              </Text>
            ))}
          </Pressable>
        ))}
      </View>
    </>
  );
}

export function CaptionsTool({ count, available, onAdd, onRemove }: { count: number; available: number; onAdd: () => void; onRemove: () => void }) {
  return (
    <>
      {available ? null : <Hint>Your shot plan has no caption text yet.</Hint>}
      {available ? <ActionButton icon="chatbox-ellipses-outline" label={count ? 'Add captions for clips without one' : 'Add captions from the shot plan'} onPress={onAdd} tone="brand" /> : null}
      {count ? <ActionButton icon="trash-outline" label={`Remove all ${count} captions`} onPress={onRemove} tone="danger" /> : null}
    </>
  );
}

// ---------------------------------------------------------------- B-roll

const FRAMES: [string, string][] = [['tl', 'Top left'], ['tr', 'Top right'], ['c', 'Centre'], ['bl', 'Bottom left'], ['br', 'Bottom right']];
const FRAME_SIZES: [string, string][] = [['26', 'Small'], ['38', 'Medium'], ['56', 'Large']];

export function BrollTool({ selected, onAdd, onFrame, busy }: {
  selected: ImageItem | null; onAdd: () => void; onFrame: (frame: NonNullable<ImageItem['frame']>) => void; busy: boolean;
}) {
  const frame = selected?.frame || { x: 70, y: 72, width: 38, height: 30, radius: 18 };
  const place = (where: string, width = frame.width) => {
    const height = Math.round(width * 0.8);
    const x = where.endsWith('l') ? width / 2 + 4 : where.endsWith('r') ? 100 - width / 2 - 4 : 50;
    const y = where.startsWith('t') ? height / 2 + 8 : where.startsWith('b') ? 100 - height / 2 - 12 : 50;
    onFrame({ ...frame, x, y, width, height });
  };
  const where = frame.x < 40 ? (frame.y < 50 ? 'tl' : 'bl') : frame.x > 60 ? (frame.y < 50 ? 'tr' : 'br') : 'c';
  return (
    <>
      <ActionButton icon="images-outline" label="Add a B-roll image at the playhead" onPress={onAdd} loading={busy} tone="brand" />
      {selected ? (
        <>
          <SectionLabel>Placement</SectionLabel>
          <ChoiceRow options={FRAMES} selected={where} onSelect={(value) => place(value)} />
          <SectionLabel>Size</SectionLabel>
          <ChoiceRow options={FRAME_SIZES} selected={String(frame.width)} onSelect={(value) => place(where, Number(value))} />
        </>
      ) : <Hint>Select a B-roll item on the timeline to place or resize it.</Hint>}
    </>
  );
}

// ---------------------------------------------------------------- audio

export function AudioTool({ music, reelDuration, onChoose, onBeatSync, beatSyncing, busy, onChange, onStart, onFindBeats, findingBeats, bpm,
  onUseLibrary, usingLibraryId, libraryId, onPreviewStart }: {
  music: AudioItem | null; reelDuration: number; onChoose: () => void; onBeatSync: () => void; beatSyncing: boolean; busy: boolean;
  onChange: (patch: Partial<AudioItem>, history?: boolean) => void; onStart: () => void; onFindBeats: () => void; findingBeats: boolean; bpm: number | null;
  onUseLibrary: (track: LibraryTrack) => void; usingLibraryId: string | null; libraryId: string | null; onPreviewStart: () => void;
}) {
  const spans = music ? fadeSpans(music, reelDuration) : null;
  const seconds = (value: number) => `${(value / 100 * MAX_FADE).toFixed(1)} s`;
  const beats = music?.beats?.length || 0;
  return (
    <>
      <View style={styles.trackCard}>
        <View style={styles.trackIcon}><Ionicons name="musical-notes" size={20} color={theme.color.onBrandTint} /></View>
        <View style={styles.flex}>
          <Text style={type.bodyStrong} numberOfLines={1}>{music ? 'Music on the timeline' : 'No music yet'}</Text>
          <Text style={type.label}>{music ? 'Drag the green track to move or trim it' : 'Pick a track below, or import your own'}</Text>
        </View>
      </View>
      {music ? (
        <>
          <SectionLabel>Volume</SectionLabel>
          <LevelSlider label="Music volume" value={Math.round(music.volume * 100)} onStart={onStart} onChange={(value) => onChange({ volume: value / 100 }, false)} />
          <SectionLabel>Fade in</SectionLabel>
          <LevelSlider label="Fade in" value={Math.round((music.fadeIn || 0) / MAX_FADE * 100)} step={2} format={seconds}
            onStart={onStart} onChange={(value) => onChange({ fadeIn: Math.round(value / 100 * MAX_FADE * 10) / 10 }, false)} />
          <SectionLabel>Fade out</SectionLabel>
          <LevelSlider label="Fade out" value={Math.round((music.fadeOut || 0) / MAX_FADE * 100)} step={2} format={seconds}
            onStart={onStart} onChange={(value) => onChange({ fadeOut: Math.round(value / 100 * MAX_FADE * 10) / 10 }, false)} />
          {spans && ((music.fadeIn || 0) > spans.fadeIn + 0.05 || (music.fadeOut || 0) > spans.fadeOut + 0.05)
            ? <Hint>{`The music plays for ${(spans.end - music.start).toFixed(1)} s in this reel, so each fade is limited to half of that.`}</Hint> : null}
          <SectionLabel>Beats</SectionLabel>
          {beats ? <Hint>{`${beats} beats${bpm ? ` · about ${bpm} BPM` : ''}, marked on the music track.`}</Hint> : null}
          {!beats ? <ActionButton icon="pulse-outline" label="Find the beats" onPress={onFindBeats} loading={findingBeats} /> : null}
          <ActionButton icon="cut-outline" label="Cut clips to the beat" onPress={onBeatSync} loading={beatSyncing} />
          <Hint>Beat sync moves clip ends to nearby beats. Undo if you prefer the old timing.</Hint>
        </>
      ) : null}
      <SectionLabel>{music ? 'Change music' : 'Music library'}</SectionLabel>
      <MusicLibrary onUse={onUseLibrary} usingId={usingLibraryId} currentId={libraryId} onPreviewStart={onPreviewStart} />
      <ActionButton icon="folder-open-outline" label="Import from your device" onPress={onChoose} loading={busy} tone="neutral" />
      {!music ? <Hint>Your voiceover is a separate track.</Hint> : null}
    </>
  );
}

/** Tabs at the top of a panel (Music · Sound FX · Voice). */
export function PanelTabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (value: T) => void }) {
  return (
    <View style={styles.categoryRow}>
      {tabs.map(([id, label]) => {
        const on = id === value;
        return (
          <Pressable key={id} onPress={() => onChange(id)} style={[styles.categoryChip, on && styles.categoryChipOn]}
            accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}>
            <Text style={[styles.categoryText, on && styles.categoryTextOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SoundsTool({ onAdd, onWhooshAll, hasTransitions, count }: {
  onAdd: (id: string) => void; onWhooshAll: () => void; hasTransitions: boolean; count: number;
}) {
  return (
    <>
      <View style={styles.soundGrid}>
        {SOUND_EFFECTS.map((sound) => (
          <Pressable key={sound.id} style={styles.soundTile} onPress={() => onAdd(sound.id)} accessibilityRole="button"
            accessibilityLabel={`Add ${sound.label} at the playhead`}>
            <Ionicons name={sound.icon as any} size={20} color={theme.color.onSurface} />
            <Text numberOfLines={1} style={styles.fontName}>{sound.label}</Text>
          </Pressable>
        ))}
      </View>
      {hasTransitions ? <ActionButton icon="git-compare-outline" label="Whoosh on every transition" onPress={onWhooshAll} /> : null}
      <Hint>Tap to add at the playhead.</Hint>
    </>
  );
}

export function VoiceTool({ voice, recording, busy, onRecord, onImport, onSelectVoice }: {
  voice: AudioItem | null; recording: boolean; busy: boolean; onRecord: () => void; onImport: () => void; onSelectVoice: () => void;
}) {
  return (
    <>
      <View style={styles.voiceRow}>
        <Pressable onPress={onRecord} disabled={busy} style={[styles.recordButton, recording && styles.recording]} accessibilityRole="button" accessibilityLabel={recording ? 'Stop and add voiceover' : 'Start recording'}>
          <Ionicons name={recording ? 'stop' : 'mic'} size={26} color={theme.color.onBrand} />
        </Pressable>
        <View style={styles.flex}>
          <Text style={type.bodyStrong}>{busy ? 'Saving recording…' : recording ? 'Recording… tap to stop' : voice ? 'Record a new voiceover' : 'Record a voiceover'}</Text>
          <Text style={type.label}>{voice ? 'It replaces the current voiceover track.' : 'Find a quiet place, then tap the button.'}</Text>
        </View>
      </View>
      <ActionButton icon="folder-open-outline" label="Import a voice recording" onPress={onImport} loading={busy || recording} />
      {voice ? <ActionButton icon="options-outline" label="Adjust the voiceover track" onPress={onSelectVoice} /> : null}
    </>
  );
}

// ---------------------------------------------------------------- whole reel

export function LooksTool({ meta, frame, onLook, onIntensity, onStart, onPacing, onAutoEdit, autoEditing, error }: {
  meta: EditMeta; frame: any; onLook: (look: string) => void; onIntensity: (value: number) => void; onStart: () => void;
  onPacing: (pacing: EditMeta['pacing']) => void; onAutoEdit: () => void; autoEditing: boolean; error: string;
}) {
  return (
    <>
      <SectionLabel>Look for the whole reel</SectionLabel>
      <FilterSwatches options={LOOKS} selected={meta.look} intensity={meta.lookIntensity ?? 1} frame={frame}
        onSelect={onLook} onIntensity={onIntensity} onStart={onStart} />
      <SectionLabel>AI first cut</SectionLabel>
      <ChoiceRow options={[['relaxed', 'Relaxed'], ['balanced', 'Balanced'], ['fast', 'Fast']]} selected={meta.pacing} onSelect={(value) => onPacing(value as EditMeta['pacing'])} />
      <ActionButton icon="sparkles-outline" label="Make my reel" onPress={onAutoEdit} loading={autoEditing} tone="brand" />
      <Hint>AI orders and trims your clips from the shot plan and your clip reviews. It replaces the clip track; undo brings yours back.</Hint>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </>
  );
}

const PREVIEW_LOOP = 1.6; // seconds: hold A, transition, hold B
/** Transition tiles in the 3-column gallery (like Edits). */
const THUMB = { width: 78, height: 104 };

/** One tile of the gallery: the transition played on the user's own two clips. */
function TransitionThumb({ type: kind, progress, from, to }: { type: TransitionType; progress: number; from?: string | null; to?: string | null }) {
  const size = THUMB;
  const effect = transitionFrame(kind, progress);
  const layer = (fx: LayerFx, uri: string | null | undefined, top: boolean) => {
    const style: any = {
      ...StyleSheet.absoluteFillObject, opacity: fx.opacity,
      transform: [{ translateX: fx.x * size.width }, { translateY: fx.y * size.height }, { rotate: `${fx.rot}deg` }, { scaleX: fx.sx }, { scaleY: fx.sy }],
    };
    if (Platform.OS === 'web') {
      const css = layerCss(fx, size.width, size.height);
      style.filter = css.filter;
      if (top) style.clipPath = maskCss(effect.mask, size.width, size.height);
    }
    return (
      <View style={style}>
        {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: top ? theme.color.brand : theme.color.surface3 }]} />}
      </View>
    );
  };
  const maskedNative = Platform.OS !== 'web' && effect.mask.kind !== 'none';
  return (
    <View style={[styles.transitionThumb, size]}>
      {layer(effect.a, from, false)}
      {maskedNative ? <View style={[StyleSheet.absoluteFill, { opacity: effect.mask.kind === 'none' ? 1 : (effect.mask as any).amount }]}>{layer(effect.b, to, true)}</View> : layer(effect.b, to, true)}
      {effect.wash ? <View style={[StyleSheet.absoluteFill, { backgroundColor: effect.wash.color === 'white' ? theme.color.white : theme.color.black, opacity: effect.wash.alpha }]} /> : null}
    </View>
  );
}

const thumbImages = new Map<string, HTMLImageElement>();
function thumbImage(uri: string | null | undefined) {
  if (!uri || typeof document === 'undefined') return null;
  let image = thumbImages.get(uri);
  if (!image) {
    image = document.createElement('img');
    image.crossOrigin = 'anonymous';
    image.src = uri;
    thumbImages.set(uri, image);
  }
  return image.complete && image.naturalWidth ? image : null;
}

/** Web: a pro transition's tile, drawn by the same shader as the preview. */
function GlThumb({ type: kind, progress, from, to }: { type: TransitionType; progress: number; from?: string | null; to?: string | null }) {
  const host = useRef<View>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const node = host.current as unknown as HTMLElement | null;
    if (!node || canvas.current) return;
    const element = document.createElement('canvas');
    element.width = THUMB.width * 2;
    element.height = THUMB.height * 2;
    Object.assign(element.style, { width: '100%', height: '100%', display: 'block' });
    node.appendChild(element);
    canvas.current = element;
  }, []);
  useEffect(() => {
    const target = canvas.current;
    const compositor = sharedCompositor();
    if (!target || !compositor?.ready) { if (!compositor?.ready) setFailed(true); return; }
    const ok = compositor.draw(kind, progress, thumbImage(from), thumbImage(to), THUMB.width * 2, THUMB.height * 2, 'cover');
    if (!ok) return;
    const context = target.getContext('2d');
    context?.drawImage(compositor.canvas, 0, 0);
  }, [kind, progress, from, to]);
  if (failed) return <TransitionThumb type={kind} progress={progress} from={from} to={to} />;
  return <View ref={host} style={[styles.transitionThumb, THUMB]} />;
}

/** Loops 0 → 1 with a pause on each clip, for the gallery's live tiles. */
// ---------------------------------------------------------------- effects

/** Clip effects like Edits: In & out and Motion, with looping previews on the clip's frame. */
export function EffectsTool({ item, frame, onChange, onStart, onApplyAll, clipCount }: {
  item: VideoItem; frame: any; onChange: (effect: ClipEffect | undefined, history?: boolean) => void; onStart: () => void;
  /** Put this clip's effect (or no effect) on every clip. */
  onApplyAll: () => void; clipCount: number;
}) {
  const current = effectInfo(item.effect?.id);
  const [category, setCategory] = useState<EffectCategory>(current?.category ?? 'In & out');
  const progress = useLoopProgress();
  const seconds = effectSeconds(item.effect, item.duration);
  return (
    <>
      <PanelTabs tabs={EFFECT_CATEGORIES.map((name) => [name, name] as [EffectCategory, string])} value={category} onChange={setCategory} />
      <View style={styles.effectGrid}>
        <Pressable onPress={() => onChange(undefined)} style={[styles.clipEffectTile, !current && styles.tileOn]} accessibilityRole="button"
          accessibilityLabel="No effect" accessibilityState={{ selected: !current }}>
          <View style={[styles.effectThumb, styles.effectNone]}><Ionicons name="ban-outline" size={22} color={theme.color.onSurface2} /></View>
          <Text style={[styles.fontName, !current && { color: theme.color.onBrandTint }]}>None</Text>
        </Pressable>
        {EFFECTS.filter((effect) => effect.category === category).map((effect) => {
          const on = current?.id === effect.id;
          // Loop the effect over a 1-second stand-in clip on the tile.
          const look = effectPreview(effect.id, progress);
          return (
            <Pressable key={effect.id} onPress={() => onChange({ id: effect.id, duration: item.effect?.duration })}
              style={[styles.clipEffectTile, on && styles.tileOn]} accessibilityRole="button" accessibilityLabel={effect.label} accessibilityState={{ selected: on }}>
              <View style={styles.effectThumb}>
                {frame ? (
                  <Image source={frame} contentFit="cover" style={[StyleSheet.absoluteFill, {
                    transform: [{ rotate: `${look.fx.rotate}deg` }, { scale: look.scale }, { translateX: `${-look.x * 100}%` as any }, { translateY: `${-look.y * 100}%` as any }],
                    opacity: look.gain,
                  }, Platform.OS === 'web' ? ({ filter: fxCss(look.fx, 110).filter || 'none' } as any) : null]} />
                ) : <Ionicons name={effect.icon as any} size={22} color={theme.color.onSurface2} />}
                {frame && effect.style ? (
                  <View style={styles.styleBadge}><Ionicons name={effect.icon as any} size={20} color={theme.color.white} /></View>
                ) : null}
              </View>
              <Text style={[styles.fontName, on && { color: theme.color.onBrandTint }]} numberOfLines={1}>{effect.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {current && current.span !== 'whole' ? (
        <>
          <SectionLabel>Length</SectionLabel>
          <LevelSlider label="Effect length" step={5}
            value={Math.round(((seconds - EFFECT_MIN_SECONDS) / (EFFECT_MAX_SECONDS - EFFECT_MIN_SECONDS)) * 100)}
            format={() => `${seconds.toFixed(1)}s`} onStart={onStart}
            onChange={(value) => onChange({ id: current.id, duration: Math.round((EFFECT_MIN_SECONDS + (value / 100) * (EFFECT_MAX_SECONDS - EFFECT_MIN_SECONDS)) * 10) / 10 }, false)} />
        </>
      ) : null}
      {clipCount > 1 ? (
        <ActionButton icon="copy-outline" label={current ? `Apply ${current.label} to all ${clipCount} clips` : `Remove effects from all ${clipCount} clips`} onPress={onApplyAll} />
      ) : null}
      <Hint>{current ? `${current.label} on this clip. Play to see it; the export matches.` : category === 'Styles' ? 'Styles change the whole clip\'s look; you see them live in the preview.' : 'Pick an effect for this clip.'}</Hint>
    </>
  );
}

function useLoopProgress() {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      const t = ((Date.now() - started) / 1000) % (PREVIEW_LOOP + 0.9);
      setProgress(Math.max(0, Math.min(1, (t - 0.45) / PREVIEW_LOOP)));
    }, 50);
    return () => clearInterval(timer);
  }, []);
  return progress;
}

export function TransitionTool({ value, maxDuration, onChange, onStart, onApplyAll, onPreview, jointLabel, fromFrame, toFrame }: {
  value: Transition | undefined; maxDuration: number; onChange: (value: Transition, history?: boolean) => void; onStart: () => void;
  onApplyAll: () => void; onPreview: () => void; jointLabel: string; fromFrame?: string | null; toFrame?: string | null;
}) {
  const current = normalizeTransition(value);
  const currentInfo = current ? transitionInfo(current.type) : undefined;
  const [category, setCategory] = useState<TransitionCategory | 'Trending'>(currentInfo?.category ?? 'Trending');
  const progress = useLoopProgress();
  const span = MAX_TRANSITION - MIN_TRANSITION;
  const shown = category === 'Trending'
    ? TRENDING.map((id) => TRANSITION_LIBRARY.find((item) => item.id === id)!).filter(Boolean)
    : TRANSITION_LIBRARY.filter((item) => item.category === category);
  return (
    <>
      <Hint>{jointLabel}</Hint>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
        {(['Trending', ...TRANSITION_CATEGORIES] as const).map((name) => {
          const on = name === category;
          return (
            <Pressable key={name} onPress={() => setCategory(name)} style={[styles.categoryChip, on && styles.categoryChipOn]}
              accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${name} transitions`}>
              <Text style={[styles.categoryText, on && styles.categoryTextOn]}>{name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.transitionGrid}>
        <Pressable style={[styles.transitionTile, !current && styles.tileOn]} accessibilityRole="button" accessibilityLabel="No transition, a straight cut"
          accessibilityState={{ selected: !current }} onPress={() => onChange({ type: 'none' })}>
          <View style={[styles.transitionThumb, styles.noneThumb, THUMB]}><Ionicons name="cut-outline" size={22} color={theme.color.onSurface2} /></View>
          <Text style={[styles.fontName, !current && { color: theme.color.onBrandTint }]}>Cut</Text>
        </Pressable>
        {shown.map((item) => {
          const active = current?.type === item.id;
          return (
            <Pressable key={item.id} style={[styles.transitionTile, active && styles.tileOn]} accessibilityRole="button" accessibilityLabel={`Transition: ${item.label}`}
              accessibilityState={{ selected: active }}
              onPress={() => { onChange({ type: item.id, duration: active && current ? current.duration : item.seconds }); onPreview(); }}>
              {item.engine === 'gl' && Platform.OS === 'web'
                ? <GlThumb type={item.id} progress={progress} from={fromFrame} to={toFrame} />
                : <TransitionThumb type={item.id} progress={progress} from={fromFrame} to={toFrame} />}
              {item.engine === 'gl' ? <Text style={styles.proBadge}>PRO</Text> : null}
              <Text numberOfLines={1} style={[styles.fontName, active && { color: theme.color.onBrandTint }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {current ? (
        <>
          <SectionLabel>{`Duration · ${currentInfo?.label ?? ''}`}</SectionLabel>
          <LevelSlider label="Transition length" value={Math.round((current.duration - MIN_TRANSITION) / span * 100)} step={5}
            format={(percent) => `${(MIN_TRANSITION + percent / 100 * span).toFixed(1)} s`} onStart={onStart}
            onChange={(percent) => onChange({ type: current.type, duration: Math.round((MIN_TRANSITION + percent / 100 * span) * 100) / 100 }, false)} />
          {current.duration > maxDuration + 0.01 ? <Hint>{`These clips are short, so this transition plays for ${maxDuration.toFixed(1)} s.`}</Hint> : null}
          <ActionButton icon="play-outline" label="Play this transition" onPress={onPreview} />
          <ActionButton icon="git-merge-outline" label="Apply to all cuts" onPress={onApplyAll} />
        </>
      ) : null}
    </>
  );
}

export function StabilizeTool({ on, busy, error, onChange }: { on: boolean; busy: boolean; error: string; onChange: (on: boolean) => void }) {
  return (
    <>
      <ChoiceRow options={[['off', 'Original'], ['on', 'Stabilized']]} selected={on ? 'on' : 'off'} onSelect={(value) => { if (!busy) onChange(value === 'on'); }} />
      {busy ? <Hint>Smoothing out the shake… this takes a few seconds.</Hint> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Hint>Removes hand-shake, keeps your moves. Zooms in slightly.</Hint>
    </>
  );
}

export function FormatTool({ doc, onChange, onMeta, summary }: {
  doc: EditProject; onChange: (patch: Partial<Pick<EditProject, 'aspect' | 'resolution' | 'fps'>>) => void; onMeta: (patch: Partial<EditMeta>) => void; summary: string;
}) {
  return (
    <>
      <SectionLabel>Shape</SectionLabel>
      <ChoiceRow options={[['9:16', 'Reels · 9:16'], ['1:1', 'Square'], ['16:9', 'Landscape']]} selected={doc.aspect} onSelect={(value) => onChange({ aspect: value as EditProject['aspect'] })} />
      <SectionLabel>Framing</SectionLabel>
      <ChoiceRow options={[['fill', 'Fill the frame'], ['fit', 'Fit whole clip']]} selected={doc.meta?.fitMode || 'fill'} onSelect={(value) => onMeta({ fitMode: value as EditMeta['fitMode'] })} />
      <SectionLabel>Resolution</SectionLabel>
      <ChoiceRow options={[['1080p', '1080p'], ['720p', '720p']]} selected={doc.resolution} onSelect={(value) => onChange({ resolution: value as EditProject['resolution'] })} />
      <SectionLabel>Frame rate</SectionLabel>
      <ChoiceRow options={[['24', '24 fps'], ['30', '30 fps'], ['60', '60 fps']]} selected={String(doc.fps)} onSelect={(value) => onChange({ fps: Number(value) as EditProject['fps'] })} />
      <Hint>{summary}</Hint>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  input: {
    ...type.body, minHeight: 48, maxHeight: 96, paddingHorizontal: theme.space.md, paddingVertical: theme.space.sm,
    borderRadius: theme.radius.md, backgroundColor: theme.color.surface3, borderWidth: 1, borderColor: theme.color.borderStrong,
  },
  clipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm, marginBottom: theme.space.sm },
  clipCard: {
    width: 72, height: 110, borderRadius: theme.radius.md, overflow: 'hidden', backgroundColor: theme.color.surface3,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: theme.color.transparent,
  },
  clipCardOn: { borderColor: theme.color.brand },
  clipCaption: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: theme.color.scrim, paddingHorizontal: 4, paddingVertical: 2 },
  clipCaptionText: { ...type.label, color: theme.color.onVideo },
  trackCard: {
    flexDirection: 'row', alignItems: 'center', gap: theme.space.md, padding: theme.space.md, marginBottom: theme.space.sm,
    borderRadius: theme.radius.md, backgroundColor: theme.color.surface3,
  },
  trackIcon: { width: 40, height: 40, borderRadius: theme.radius.md, backgroundColor: theme.color.brandTint, alignItems: 'center', justifyContent: 'center' },
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space.lg, paddingVertical: theme.space.md },
  recordButton: { width: 60, height: 60, borderRadius: 30, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  recording: { backgroundColor: theme.color.error },
  swatches: { gap: theme.space.sm, paddingRight: theme.space.lg },
  swatchGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: theme.space.md },
  tiles: { gap: theme.space.sm, paddingRight: theme.space.lg },
  tileOn: { borderColor: theme.color.brand, backgroundColor: theme.color.brandTint },
  fontTile: {
    width: 76, height: 64, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border,
    backgroundColor: theme.color.surface3, alignItems: 'center', justifyContent: 'center', paddingHorizontal: theme.space.xs,
  },
  fontSample: { color: theme.color.onSurface, fontSize: theme.size.xxl, lineHeight: 30 },
  fontName: { ...type.label, color: theme.color.onSurface2 },
  effectTile: {
    width: 76, height: 72, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border,
    backgroundColor: theme.color.surface3, alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  effectStage: { width: 60, height: 40, borderRadius: theme.radius.sm, backgroundColor: theme.color.scrimLight, alignItems: 'center', justifyContent: 'center' },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space.sm, minHeight: 40 },
  timeLabel: { ...type.label, width: 48 },
  timeValue: { ...type.mono, flex: 1 },
  nudge: { width: 32, height: 32, borderRadius: 16, backgroundColor: theme.color.surface3, alignItems: 'center', justifyContent: 'center' },
  setButton: {
    flexDirection: 'row', alignItems: 'center', gap: theme.space.xs, height: 32, paddingHorizontal: theme.space.md,
    borderRadius: theme.radius.pill, backgroundColor: theme.color.surface3,
  },
  setText: { ...type.labelStrong },
  categoryRow: { flexDirection: 'row', gap: theme.space.xs, paddingBottom: theme.space.sm },
  categoryChip: { paddingHorizontal: theme.space.md, minHeight: 32, justifyContent: 'center', borderRadius: theme.radius.pill, backgroundColor: theme.color.surface3 },
  categoryChipOn: { backgroundColor: theme.color.onSurface },
  categoryText: { ...type.labelStrong },
  categoryTextOn: { color: theme.color.surface },
  transitionRow: { flexDirection: 'row', gap: theme.space.sm, paddingBottom: theme.space.sm },
  transitionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm, rowGap: theme.space.md, paddingBottom: theme.space.sm },
  transitionTile: {
    width: '31.5%', borderRadius: theme.radius.md, borderWidth: 2, borderColor: theme.color.transparent,
    alignItems: 'center', gap: 4, padding: 4,
  },
  soundGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm, marginBottom: theme.space.sm },
  soundTile: {
    width: 70, height: 60, borderRadius: theme.radius.md, backgroundColor: theme.color.surface3,
    alignItems: 'center', justifyContent: 'center', gap: 4,
  },
  motionTile: {
    width: 70, height: 64, borderRadius: theme.radius.md, borderWidth: 2, borderColor: theme.color.transparent,
    backgroundColor: theme.color.surface3, alignItems: 'center', justifyContent: 'center', gap: 4,
  },
  proBadge: {
    position: 'absolute', top: 6, right: 6, paddingHorizontal: 4, borderRadius: 4, overflow: 'hidden',
    backgroundColor: theme.color.brand, color: theme.color.onBrand, fontSize: 8, fontWeight: '700', letterSpacing: 0.5,
  },
  transitionThumb: { borderRadius: theme.radius.sm, overflow: 'hidden', backgroundColor: theme.color.black },
  effectGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', gap: theme.space.sm, rowGap: theme.space.md },
  clipEffectTile: { width: '31.5%', alignItems: 'center', gap: theme.space.xs, padding: 4, borderRadius: theme.radius.md, borderWidth: 2, borderColor: theme.color.transparent },
  effectThumb: { width: '100%', aspectRatio: 3 / 4, borderRadius: theme.radius.sm, overflow: 'hidden', backgroundColor: theme.color.black, alignItems: 'center', justifyContent: 'center' },
  effectNone: { backgroundColor: theme.color.surface3 },
  lookTile: { backgroundColor: theme.color.surface3 },
  wheelRow: { gap: theme.space.xs, marginBottom: theme.space.md },
  wheelHead: { flexDirection: 'row', alignItems: 'center', gap: theme.space.sm },
  wheelDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: theme.color.borderStrong },
  curveBox: { height: 120, marginVertical: theme.space.sm, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.color.border, overflow: 'hidden' },
  curveGuide: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: theme.color.border },
  curveDot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: theme.color.white },
  curveChangedDark: { backgroundColor: theme.color.black },
  hslDots: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: theme.space.sm },
  hslDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: theme.color.transparent, alignItems: 'center', justifyContent: 'center' },
  hslDotOn: { borderColor: theme.color.white, transform: [{ scale: 1.12 }] },
  hslChanged: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.color.white },
  titleGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: theme.space.sm },
  titleTile: {
    width: '48.5%', height: 78, borderRadius: theme.radius.md, backgroundColor: theme.color.surface3, alignItems: 'center',
    justifyContent: 'center', gap: 2, paddingHorizontal: 6, overflow: 'hidden',
  },
  titleMain: { fontSize: 20, maxWidth: '100%' },
  titleSub: { fontSize: 10, maxWidth: '100%' },
  lookOutline: { textShadowColor: theme.color.black, textShadowRadius: 2, textShadowOffset: { width: 0, height: 0 } },
  lookShadow: { textShadowColor: theme.color.scrim, textShadowRadius: 4, textShadowOffset: { width: 0, height: 2 } },
  lookBox: { backgroundColor: theme.color.scrimStrong, paddingHorizontal: 4, borderRadius: 4 },
  lookSoft: { backgroundColor: theme.color.white, paddingHorizontal: 4, borderRadius: 4 },
  styleBadge: { position: 'absolute', width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.scrim },
  noneThumb: { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface3 },
});

/** The curve, drawn as dots over a diagonal guide (no SVG needed). */
function CurvePreview({ points }: { points: [number, number, number] }) {
  const [d0, d1, d2] = points.map((n) => (n / 100) * 0.25);
  const dots = Array.from({ length: 41 }, (_, i) => i / 40);
  return (
    <View style={styles.curveBox}>
      {[0.25, 0.5, 0.75].map((g) => <View key={g} style={[styles.curveGuide, { top: `${g * 100}%` }]} />)}
      {dots.map((x) => (
        <View key={x} style={[styles.curveDot, { left: `${x * 98}%`, bottom: `${curveAt(x, d0, d1, d2) * 96}%` }]} />
      ))}
    </View>
  );
}
