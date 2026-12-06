import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';

import { SPEEDS, TEXT_SIZES, sizeName, type SizeName } from '@/src/editor/editDoc';
import { REEL_FONTS, expoFontFamily } from '@/src/editor/fonts';
import { CLIP_FILTERS, LOOKS, TEXT_ANIMATIONS } from '@/src/editor/looks';
import { TEXT_STYLES } from '@/src/editor/textStyles';
import type { AudioItem, EditMeta, EditProject, ImageItem, TextItem, VideoItem } from '@/src/editor/types';
import { theme, type } from '@/src/theme';
import { ActionButton, ChoiceRow, ErrorText, Hint, LevelSlider, SectionLabel } from './controls';

export type ProjectClip = { shotIndex: number; src: string; sourceDuration: number; frameUrl?: string | null; title: string };

// ---------------------------------------------------------------- selected clip

export function SpeedTool({ item, onSpeed }: { item: VideoItem; onSpeed: (speed: number) => void }) {
  return (
    <>
      <ChoiceRow options={SPEEDS.map((speed) => [String(speed), `${speed}×`] as [string, string])} selected={String(item.speed)} onSelect={(value) => onSpeed(Number(value))} />
      <Hint>{`This clip plays for ${item.duration.toFixed(1)} s on the timeline. Slower speeds make it longer; the rest of the reel moves to make room.`}</Hint>
    </>
  );
}

export function VolumeTool({ item, onStart, onVolume, masterVolume, onMaster }: {
  item: VideoItem | AudioItem; onStart: () => void; onVolume: (volume: number) => void; masterVolume?: number; onMaster?: (volume: number) => void;
}) {
  return (
    <>
      <SectionLabel>{item.type === 'audio' ? (item.role === 'voiceover' ? 'Voiceover level' : 'Music level') : 'This clip'}</SectionLabel>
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

export function FilterTool({ item, onFilter, onBrightness, onStart, onRetake, retaking, preview }: {
  item: VideoItem; onFilter: (id: string) => void; onBrightness: (value: number) => void; onStart: () => void;
  onRetake: () => void; retaking: boolean; preview: 'full' | 'approximate';
}) {
  return (
    <>
      <SectionLabel>Filter for this clip</SectionLabel>
      <ChoiceRow options={CLIP_FILTERS} selected={item.filter?.presetId || 'original'} onSelect={onFilter} />
      <SectionLabel>Brightness</SectionLabel>
      <LevelSlider label="Brightness" value={Math.round(((item.brightness || 0) + 0.5) * 100)} onStart={onStart} onChange={(value) => onBrightness(Math.round((value / 100 - 0.5) * 100) / 100)} />
      {preview === 'approximate' ? <Hint>Your phone shows a simplified filter preview. The exported video applies the full effect.</Hint> : null}
      <ActionButton icon="refresh-outline" label="Retake this shot" onPress={onRetake} loading={retaking} />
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

export function TextTool({ item, onChange, onStart, fontsLoaded }: {
  item: TextItem; onChange: (patch: Partial<TextItem>, history?: boolean) => void; onStart: () => void; fontsLoaded: boolean;
}) {
  const role = item.role === 'caption' ? 'caption' : 'title';
  const colorName = Object.entries(theme.reelText).find(([, hex]) => hex.toLowerCase() === item.color.toLowerCase())?.[0] || 'white';
  const nearestY = POSITIONS.reduce((best, entry) => (Math.abs(Number(entry[0]) - item.y) < Math.abs(Number(best[0]) - item.y) ? entry : best))[0];
  return (
    <>
      <TextInput
        value={item.text} onFocus={onStart} onChangeText={(text) => onChange({ text: text.slice(0, 180) }, false)}
        placeholder="Type your text" placeholderTextColor={theme.color.onSurface3} maxLength={180} multiline
        style={styles.input} accessibilityLabel="Text"
      />
      <SectionLabel>Style</SectionLabel>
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
      <SectionLabel>Font</SectionLabel>
      <ChoiceRow options={REEL_FONTS.map((font) => [font.id, font.label] as [string, string])} selected={item.fontId}
        fontFor={(id) => fontsLoaded ? expoFontFamily(id, 700) : undefined} onSelect={(fontId) => onChange({ fontId })} />
      <SectionLabel>Look</SectionLabel>
      <ChoiceRow options={[['title', 'Title'], ['caption', 'Caption box']]} selected={role}
        onSelect={(value) => onChange({ role: value as 'title' | 'caption', size: TEXT_SIZES[value as 'title' | 'caption'][sizeName(item)] })} />
      <SectionLabel>Size</SectionLabel>
      <ChoiceRow options={SIZE_OPTIONS} selected={sizeName(item)} onSelect={(value) => onChange({ size: TEXT_SIZES[role][value as SizeName] })} />
      <SectionLabel>Colour</SectionLabel>
      <ChoiceRow options={COLOR_OPTIONS} selected={colorName} onSelect={(value) => onChange({ color: theme.reelText[value] })} />
      <SectionLabel>Position</SectionLabel>
      <ChoiceRow options={POSITIONS} selected={nearestY} onSelect={(value) => onChange({ y: Number(value), x: 50 })} />
      <Hint>Or drag the text on the preview.</Hint>
      <SectionLabel>Animation</SectionLabel>
      <ChoiceRow options={TEXT_ANIMATIONS} selected={item.animationIn || 'none'} onSelect={(value) => onChange({ animationIn: value as TextItem['animationIn'] })} />
    </>
  );
}

export function TextAddTool({ onAdd }: { onAdd: () => void }) {
  return (
    <>
      <Hint>Text starts at the playhead and lasts three seconds. Drag its edges on the timeline to change when it shows.</Hint>
      <ActionButton icon="add" label="Add text at the playhead" onPress={onAdd} tone="brand" />
    </>
  );
}

export function CaptionsTool({ count, available, onAdd, onRemove }: { count: number; available: number; onAdd: () => void; onRemove: () => void }) {
  return (
    <>
      <Hint>{available
        ? `Your shot plan has caption text for ${available} ${available === 1 ? 'clip' : 'clips'}. Each caption is placed under its clip and can be edited, moved or trimmed like any text.`
        : 'None of the clips in your shot plan has caption text. Use Text to write your own.'}</Hint>
      {available ? <ActionButton icon="chatbox-ellipses-outline" label={count ? 'Add captions for clips without one' : 'Add captions from the shot plan'} onPress={onAdd} tone="brand" /> : null}
      {count ? <ActionButton icon="trash-outline" label={`Remove all ${count} captions`} onPress={onRemove} tone="danger" /> : null}
      <Hint>Automatic captions from speech are coming in a later update.</Hint>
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

export function AudioTool({ music, onChoose, onBeatSync, beatSyncing, busy, onSelectMusic }: {
  music: AudioItem | null; onChoose: () => void; onBeatSync: () => void; beatSyncing: boolean; busy: boolean; onSelectMusic: () => void;
}) {
  return (
    <>
      <View style={styles.trackCard}>
        <View style={styles.trackIcon}><Ionicons name="musical-notes" size={20} color={theme.color.onBrandTint} /></View>
        <View style={styles.flex}>
          <Text style={type.bodyStrong} numberOfLines={1}>{music ? 'Music on the timeline' : 'No music yet'}</Text>
          <Text style={type.label}>{music ? `${Math.round(music.volume * 100)}% · tap the green track to trim or adjust` : 'Choose an audio file from your device'}</Text>
        </View>
        {music ? <ActionButton icon="options-outline" label="Adjust" onPress={onSelectMusic} /> : null}
      </View>
      <ActionButton icon="folder-open-outline" label={music ? 'Replace music' : 'Choose music'} onPress={onChoose} loading={busy} tone={music ? 'neutral' : 'brand'} />
      {music ? <ActionButton icon="pulse-outline" label="Cut clips to the beat" onPress={onBeatSync} loading={beatSyncing} /> : null}
      <Hint>{music ? 'Beat sync moves clip ends to nearby beats. Undo if you prefer the old timing.' : 'Your voiceover is a separate track.'}</Hint>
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

export function LooksTool({ meta, onLook, onPacing, onAutoEdit, autoEditing, error }: {
  meta: EditMeta; onLook: (look: string) => void; onPacing: (pacing: EditMeta['pacing']) => void; onAutoEdit: () => void; autoEditing: boolean; error: string;
}) {
  return (
    <>
      <SectionLabel>Look for the whole reel</SectionLabel>
      <ChoiceRow options={LOOKS} selected={meta.look} onSelect={onLook} />
      <SectionLabel>AI first cut</SectionLabel>
      <ChoiceRow options={[['relaxed', 'Relaxed'], ['balanced', 'Balanced'], ['fast', 'Fast']]} selected={meta.pacing} onSelect={(value) => onPacing(value as EditMeta['pacing'])} />
      <ActionButton icon="sparkles-outline" label="Make my reel" onPress={onAutoEdit} loading={autoEditing} tone="brand" />
      <Hint>AI orders and trims your clips from the shot plan and your clip reviews. It replaces the clip track; undo brings yours back.</Hint>
      {error ? <ErrorText>{error}</ErrorText> : null}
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
      <SectionLabel>Renderer</SectionLabel>
      <ChoiceRow options={[['ffmpeg', 'Built-in'], ['creatomate', 'Creatomate']]} selected={doc.meta?.renderProvider || 'ffmpeg'} onSelect={(value) => onMeta({ renderProvider: value as EditMeta['renderProvider'] })} />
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
});
