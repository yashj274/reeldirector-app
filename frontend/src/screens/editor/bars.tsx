import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { timecode } from '@/src/editor/timelineScale';
import type { TrackItem } from '@/src/editor/types';
import { theme, type } from '@/src/theme';
import type { SaveState } from './useEditDoc';
import { IconButton } from './controls';

export function EditorHeader({ title, saveState, onBack, onExport, onFormat, exporting, exportLabel }: {
  title: string; saveState: SaveState; onBack: () => void; onExport: () => void; onFormat: () => void; exporting: boolean; exportLabel: string;
}) {
  const status = saveState === 'saving' ? 'Saving…' : saveState === 'unsaved' ? 'Editing' : saveState === 'error' ? 'Not saved yet · retrying' : 'All changes saved';
  return (
    <View style={styles.header}>
      <IconButton icon="chevron-back" label="Back to project" onPress={onBack} size={24} />
      <View style={styles.headerCenter}>
        <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
        <View style={styles.saveRow}>
          {saveState === 'saving' ? <ActivityIndicator size="small" color={theme.color.onSurface3} style={styles.saveSpinner} /> : (
            <Ionicons name={saveState === 'error' ? 'cloud-offline-outline' : saveState === 'saved' ? 'cloud-done-outline' : 'ellipse'} size={saveState === 'unsaved' ? 6 : 13}
              color={saveState === 'error' ? theme.color.warning : theme.color.onSurface3} />
          )}
          <Text style={[styles.headerMeta, saveState === 'error' && { color: theme.color.warning }]}>{status}</Text>
        </View>
      </View>
      <IconButton icon="options-outline" label="Format: shape, framing, resolution" onPress={onFormat} size={21} />
      <Pressable onPress={onExport} disabled={exporting} style={[styles.exportButton, exporting && styles.disabled]} accessibilityRole="button" accessibilityLabel="Export reel" testID="export-render-button">
        {exporting ? <ActivityIndicator size="small" color={theme.color.onBrand} /> : <Ionicons name="arrow-up-circle" size={18} color={theme.color.onBrand} />}
        <Text style={styles.exportText}>{exportLabel}</Text>
      </Pressable>
    </View>
  );
}

export function TransportBar({ playing, time, duration, onToggle, zoom, onZoom, canUndo, canRedo, onUndo, onRedo }: {
  playing: boolean; time: number; duration: number; onToggle: () => void; zoom: number; onZoom: (zoom: number) => void;
  canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void;
}) {
  return (
    <View style={styles.transport}>
      <Text style={styles.timecode} accessibilityLabel={`${timecode(time)} of ${timecode(duration)}`}>
        {timecode(time)}<Text style={styles.timecodeTotal}> / {timecode(duration)}</Text>
      </Text>
      <Pressable onPress={onToggle} style={styles.play} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'}>
        <Ionicons name={playing ? 'pause' : 'play'} size={22} color={theme.color.onSurfaceInverse} />
      </Pressable>
      <View style={styles.transportRight}>
        {Platform.OS === 'web' ? (
          <>
            <IconButton icon="remove" label="Zoom timeline out" onPress={() => onZoom(zoom / 1.5)} size={18} />
            <IconButton icon="add" label="Zoom timeline in" onPress={() => onZoom(zoom * 1.5)} size={18} />
          </>
        ) : null}
        <IconButton icon="arrow-undo" label="Undo" onPress={onUndo} disabled={!canUndo} />
        <IconButton icon="arrow-redo" label="Redo" onPress={onRedo} disabled={!canRedo} />
      </View>
    </View>
  );
}


export type ToolName = 'audio' | 'text' | 'voice' | 'captions' | 'broll' | 'looks' | 'format' | 'addClip'
  | 'speed' | 'volume' | 'filter' | 'replace' | 'editText' | 'transition' | 'stabilize' | 'motion' | 'opacity' | 'effects' | 'export';

// Like Instagram Edits: one row that scrolls sideways when it does not fit.
const TOOLS: { name: ToolName; icon: string; label: string }[] = [
  { name: 'audio', icon: 'musical-notes-outline', label: 'Audio' },
  { name: 'text', icon: 'text-outline', label: 'Text' },
  { name: 'voice', icon: 'mic-outline', label: 'Voice' },
  { name: 'broll', icon: 'images-outline', label: 'Overlay' },
  { name: 'filter', icon: 'color-filter-outline', label: 'Filters' },
  { name: 'transition', icon: 'git-compare-outline', label: 'Transitions' },
  { name: 'looks', icon: 'sparkles-outline', label: 'Looks' },
];

export function ToolBar({ onOpen }: { onOpen: (tool: ToolName) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toolRow} style={styles.toolScroll}>
      {TOOLS.map((tool) => <BarButton key={tool.name} icon={tool.icon} label={tool.label} onPress={() => onOpen(tool.name)} />)}
    </ScrollView>
  );
}

export type ItemAction = 'split' | 'speed' | 'volume' | 'filter' | 'effects' | 'motion' | 'stabilize' | 'opacity' | 'duplicate' | 'replace' | 'delete' | 'editText';

const ACTIONS: Record<TrackItem['type'], { action: ItemAction; icon: string; label: string }[]> = {
  video: [
    { action: 'split', icon: 'cut-outline', label: 'Split' },
    { action: 'speed', icon: 'speedometer-outline', label: 'Speed' },
    { action: 'volume', icon: 'volume-high-outline', label: 'Volume' },
    { action: 'filter', icon: 'color-wand-outline', label: 'Filter' },
    { action: 'effects', icon: 'sparkles-outline', label: 'Effects' },
    { action: 'motion', icon: 'move-outline', label: 'Motion' },
    { action: 'stabilize', icon: 'hand-left-outline', label: 'Stabilize' },
    { action: 'opacity', icon: 'contrast-outline', label: 'Opacity' },
    { action: 'duplicate', icon: 'copy-outline', label: 'Duplicate' },
    { action: 'replace', icon: 'swap-horizontal-outline', label: 'Replace' },
    { action: 'delete', icon: 'trash-outline', label: 'Delete' },
  ],
  image: [
    { action: 'split', icon: 'cut-outline', label: 'Split' },
    { action: 'opacity', icon: 'contrast-outline', label: 'Opacity' },
    { action: 'duplicate', icon: 'copy-outline', label: 'Duplicate' },
    { action: 'replace', icon: 'swap-horizontal-outline', label: 'Replace' },
    { action: 'delete', icon: 'trash-outline', label: 'Delete' },
  ],
  text: [
    { action: 'editText', icon: 'create-outline', label: 'Edit' },
    { action: 'split', icon: 'cut-outline', label: 'Split' },
    { action: 'duplicate', icon: 'copy-outline', label: 'Duplicate' },
    { action: 'delete', icon: 'trash-outline', label: 'Delete' },
  ],
  audio: [
    { action: 'volume', icon: 'volume-high-outline', label: 'Volume' },
    { action: 'replace', icon: 'swap-horizontal-outline', label: 'Replace' },
    { action: 'delete', icon: 'trash-outline', label: 'Delete' },
  ],
};

export function ActionBar({ item, onAction, onClose, hint }: { item: TrackItem; onAction: (action: ItemAction) => void; onClose: () => void; hint: string }) {
  return (
    <View>
      <View style={styles.actionRow}>
        <Pressable onPress={onClose} style={styles.closeSelection} accessibilityRole="button" accessibilityLabel="Done with this item">
          <Ionicons name="chevron-down" size={20} color={theme.color.onSurface} />
        </Pressable>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bar}>
          {ACTIONS[item.type].map((entry) => (
            <BarButton key={entry.action} icon={entry.icon} label={entry.label} onPress={() => onAction(entry.action)} danger={entry.action === 'delete'} />
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

function BarButton({ icon, label, onPress, danger = false }: { icon: string; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable style={styles.barButton} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon as any} size={22} color={danger ? theme.color.error : theme.color.onSurface} />
      <Text style={[styles.barLabel, danger && { color: theme.color.error }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toolScroll: { flexGrow: 0, flexShrink: 0 },
  toolRow: { flexGrow: 1, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: theme.space.sm, paddingVertical: theme.space.xs },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space.sm, gap: theme.space.sm },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { ...type.heading, maxWidth: '100%' },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space.xs, marginTop: 2 },
  saveSpinner: { transform: [{ scale: 0.6 }], width: 13, height: 13 },
  headerMeta: { ...type.label, color: theme.color.onSurface3 },
  exportButton: {
    height: 36, paddingHorizontal: theme.space.md, borderRadius: theme.radius.pill, backgroundColor: theme.color.brand,
    flexDirection: 'row', alignItems: 'center', gap: theme.space.xs,
  },
  exportText: { ...type.labelStrong, color: theme.color.onBrand },
  disabled: { opacity: 0.6 },
  transport: { height: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space.md },
  timecode: { ...type.mono, flex: 1, color: theme.color.onSurface },
  timecodeTotal: { color: theme.color.onSurface3 },
  play: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.color.surfaceInverse, alignItems: 'center', justifyContent: 'center' },
  transportRight: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  bar: { paddingHorizontal: theme.space.xs, alignItems: 'center' },
  barButton: { minWidth: 56, height: 58, alignItems: 'center', justifyContent: 'center', gap: theme.space.xs, paddingHorizontal: theme.space.xs },
  barLabel: { ...type.label, color: theme.color.onSurface },
  actionRow: { flexDirection: 'row', alignItems: 'center' },
  closeSelection: { width: 44, height: 58, alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderRightColor: theme.color.divider },
});
