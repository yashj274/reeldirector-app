import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { track } from '@/src/analytics';
import { effectFades, effectMotion } from '@/src/editor/effects';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { useFonts } from 'expo-font';

import { api, sfxUrl, type LibraryTrack } from '@/src/api';
import {
  addFreezeFrame, addItem, applyToAllClips, appendClip, copyStyle, extractAudio, toggleTrack, visibleDoc, docDuration, duplicateItem, pasteStyle, type ItemStyle, findItem, getTrack, locate, mainItems, MIN_ITEM, moveMainItem, introSeconds, overlapBefore,
  moveTimedItem, newId, removeEmptyText, removeItem, replaceSource, setAllTransitions, setMeta, setSpeed, setTransition, setVolume, splitItem,
  reconcile, TEXT_SIZES, toExportPayload, trimPatch, updateItem,
} from '@/src/editor/editDoc';
import { AUTO_STYLES, buildAutoEdit, fallbackPlan, isPremiumStyle, type AutoPlan, type AutoStyle } from '@/src/editor/autoStyles';
import { framesFor } from '@/src/editor/clipFramesCache';
import { beatMarks } from '@/src/editor/audioMix';
import { initialEstimate } from '@/src/editor/exportEstimate';
import { EDITOR_FONT_ASSETS, loadLazyFonts } from '@/src/editor/fontAssets';
import { expoFontFamily, getFont } from '@/src/editor/fonts';
import { TITLE_LAYOUTS } from '@/src/editor/textStyles';
import { withCrop } from '@/src/editor/motion';
import { curveValues, gradeValues, hslValues, wheelValues } from '@/src/editor/looks';
import { ANIMATION_SECONDS } from '@/src/editor/textAnim';
import { addSoundEffect, whooshEveryTransition } from '@/src/editor/sfx';
import { beatAlignedOutPoints, cutTimes, snapTime } from '@/src/editor/snap';
import { clampZoom, pxPerSecond } from '@/src/editor/timelineScale';
import { normalizeTransition } from '@/src/editor/transitions';
import type { AudioItem, EditProject, ImageItem, TextItem, TrackItem, TrackKind, Transition, VideoItem } from '@/src/editor/types';
import { theme, type } from '@/src/theme';
import { useGoBack } from '@/src/useGoBack';
import { ActionBar, EditorHeader, ToolBar, TransportBar, type ItemAction, type ToolName } from './editor/bars';
import { ChoiceRow, ErrorText, Hint, SectionLabel } from './editor/controls';
import { Drawer } from './editor/Drawer';
import { EditForMeTool, type EditForMeState } from './editor/EditForMe';
import { ExportSheet, type ExportProgress } from './editor/ExportSheet';
import { clipCss, PreviewStage } from './editor/PreviewStage';
import { Timeline } from './editor/Timeline';
import {
  AudioTool, BrollTool, CaptionsTool, ClipPicker, FilterTool, FormatTool, LooksTool, SpeedTool, TextAddTool, TextTool,
  MotionTool, PanelTabs, SoundsTool, StabilizeTool, TransitionTool, VoiceTool, OpacityTool, CropTool, EffectsTool, VolumeTool, type ProjectClip,
} from './editor/tools';
import { useEditDoc } from './editor/useEditDoc';
import { useFrameGrab } from './editor/useFrameGrab';
import { useReelPlayback, type PlayItem } from './editor/useReelPlayback';
import { useWebReel, type WebPlayItem } from './editor/useWebReel';
import { useSkiaReel } from './editor/useSkiaReel';
import { skiaPreviewOn } from '@/src/previewEngine';
import { haptic } from '@/src/motion';
import { useTimelineAudio, type TimelineAudio } from './editor/useTimelineAudio';

const DRAWER_HEIGHT = 300;

// The web preview plays clips back to back with transitions on layered <video> elements. The phone
// app uses the GPU (Skia) preview when its switch is on (Profile → Smooth preview), otherwise
// expo-video with plain cuts. Chosen once per editor visit, so the hook order never changes.
type Playback = Omit<ReturnType<typeof useWebReel>, 'player' | 'attachStage'> & {
  player: import('expo-video').VideoPlayer | null; attachStage?: (node: any) => void; stage?: ReactNode;
};
type PlaybackHook = (items: WebPlayItem[], volume: number, onError: () => void, fit: 'cover' | 'contain') => Playback;
const useExpoPlayback: PlaybackHook = (items, volume, onError) => useReelPlayback(useMemo(() => cutAtOverlaps(items), [items]), volume, onError);
function pickPlayback(): PlaybackHook {
  if (Platform.OS === 'web') return useWebReel;
  return skiaPreviewOn() ? useSkiaReel : useExpoPlayback;
}

/** Native preview has no layered transitions yet: each clip simply cuts where the next one starts. */
function cutAtOverlaps(items: WebPlayItem[]): PlayItem[] {
  return items.map((item, index) => {
    const next = items[index + 1];
    if (!next || next.start >= item.start + item.duration) return item;
    const duration = Math.max(0.05, next.start - item.start);
    return { ...item, duration, outPoint: item.inPoint + duration * (item.speed || 1) };
  });
}

const TOOL_TITLES: Record<ToolName, string> = {
  editForMe: 'Edit for me', audio: 'Audio', text: 'Text', voice: 'Voiceover', captions: 'Captions', broll: 'Overlay', looks: 'Looks & AI cut',
  format: 'Format', addClip: 'Add a clip', speed: 'Speed', volume: 'Volume', filter: 'Filter & adjust', replace: 'Replace', editText: 'Edit text',
  transition: 'Transitions', stabilize: 'Stabilize', motion: 'Motion', opacity: 'Opacity', effects: 'Effects', crop: 'Crop', export: 'Export',
};

/** Play a sound effect once, so a tap gives immediate feedback (web). */
function previewSound(id: string) {
  if (Platform.OS !== 'web' || typeof Audio === 'undefined') return;
  try { void new Audio(sfxUrl(id)).play().catch(() => {}); } catch { /* no audio */ }
}

function shotOf(clip: any, fallback: number) {
  const value = Number(clip?.shot_index);
  return Number.isInteger(value) ? value : fallback;
}

export default function EditorScreen() {
  useEffect(() => { track('editor_opened'); }, []);
  const { id, clip: clipParam, auto: autoParam } = useLocalSearchParams<{ id: string; clip?: string; auto?: string }>();
  const router = useRouter();
  const goBack = useGoBack({ pathname: '/project/[id]', params: { id: id || '' } });
  const [fontsLoaded] = useFonts(EDITOR_FONT_ASSETS);
  const editor = useEditDoc(id);
  const { project, doc, commit, checkpoint } = editor;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<ToolName | null>(null);
  // Hold to compare: while pressed, the preview shows the clips without looks, Adjust and styles.
  const [comparing, setComparing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [audioTab, setAudioTab] = useState<'music' | 'sfx' | 'voice'>('music');
  const [notice, setNotice] = useState('');
  const [copiedStyle, setCopiedStyle] = useState<ItemStyle | null>(null);
  const [toolError, setToolError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [jointId, setJointId] = useState<string | null>(null);
  const [bpm, setBpm] = useState<number | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const trimBase = useRef<TrackItem | null>(null);
  const lastRefresh = useRef(0);

  // ------------------------------------------------------------ derived data

  const clipsByShot = useMemo(() => {
    const map = new Map<number, any>();
    (project?.clips || []).forEach((clip: any, index: number) => map.set(shotOf(clip, index), clip));
    return map;
  }, [project?.clips]);
  const clipFor = useCallback((item: VideoItem) => (item.shotIndex !== undefined ? clipsByShot.get(item.shotIndex) : undefined), [clipsByShot]);
  const projectClips: ProjectClip[] = useMemo(() => (project?.clips || []).flatMap((clip: any, index: number) => clip.video_storage_path ? [{
    shotIndex: shotOf(clip, index), src: clip.video_storage_path, sourceDuration: Number(clip.duration_seconds) || 5,
    frameUrl: clip.frame_url, title: project?.storyboard?.[shotOf(clip, index)]?.title || `Shot ${shotOf(clip, index) + 1}`,
  }] : []), [project?.clips, project?.storyboard]);

  const main = useMemo(() => (doc ? mainItems(doc) : []), [doc]);

  // Export-only processing shows in the editor too: the server makes a preview copy of a
  // clip with smooth slow motion and/or voice clean-up, and the editor plays that copy.
  const previewKeyFor = useCallback((item: VideoItem) => {
    const smooth = item.smoothSlowMo && (item.speed === 0.5 || item.speed === 0.75) ? item.speed : 1;
    const clean = !!doc?.meta?.cleanVoice;
    const reverse = !!item.reverse && !item.freeze;
    return smooth === 1 && !clean && !reverse ? null : `s${smooth}_v${clean ? 1 : 0}${reverse ? '_r1' : ''}`;
  }, [doc?.meta?.cleanVoice]);
  const previewUri = useCallback((item: VideoItem): string | null => {
    const key = previewKeyFor(item);
    const clip: any = clipFor(item);
    return key && clip?.preview_urls?.[key] ? clip.preview_urls[key] : null;
  }, [clipFor, previewKeyFor]);
  const requestedPreviews = useRef(new Set<string>());
  const [preparing, setPreparing] = useState(0);
  useEffect(() => {
    if (!id) return;
    for (const item of main) {
      const key = previewKeyFor(item);
      const clip: any = clipFor(item);
      if (!key || !clip?.clip_id || clip.preview_urls?.[key]) continue;
      const marker = `${clip.video_storage_path}|${key}`;
      if (requestedPreviews.current.has(marker)) continue;
      requestedPreviews.current.add(marker);
      setPreparing((count) => count + 1);
      const speed = key.startsWith('s1_') ? null : item.speed;
      void api.clipPreview(id, clip.clip_id, speed, key.includes('_v1'), key.endsWith('_r1'))
        .then(() => editor.refreshProject())
        .catch(() => { requestedPreviews.current.delete(marker); })
        .finally(() => setPreparing((count) => Math.max(0, count - 1)));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, main, previewKeyFor, clipFor]);
  const duration = doc ? docDuration(doc) : 0;
  const playItems: WebPlayItem[] = useMemo(() => main.map((item, index): WebPlayItem => {
    const base: PlayItem = {
      id: item.id, uri: previewUri(item) || clipFor(item)?.video_url || null,
      // A reversed copy runs backwards: the forward in/out points map to length - t.
      ...(item.reverse && !item.freeze && previewUri(item)
        ? { inPoint: Math.max(0, item.sourceDuration - item.outPoint), outPoint: Math.max(0, item.sourceDuration - item.inPoint) }
        : { inPoint: item.inPoint, outPoint: item.outPoint }),
      speed: item.speed, volume: item.freeze || (doc && getTrack(doc, 'main').muted) ? 0 : item.volume ?? 1, start: item.start, duration: item.duration,
      ...(item.freeze ? { freeze: true } : {}),
    };
    const clip: any = clipFor(item);
    const stab = clip?.stabilized && clip.stabilization?.path?.length ? clip.stabilization : null;
    const intro = index === 0 && introSeconds(main) > 0 ? { type: normalizeTransition(item.transitionIn)!.type, seconds: introSeconds(main) } : null;
    const original = comparing;
    const styleEffect = !!item.effect?.id?.startsWith('style_');
    return {
      ...base, intro, overlap: overlapBefore(main, index), transition: index ? normalizeTransition(item.transitionIn)?.type ?? null : null,
      look: doc && !original ? clipCss(item, doc) : '', stab, motion: effectMotion(withCrop(item.motion, item.crop), item.effect, item.duration),
      fades: effectFades(item.effect, item.duration), effect: original && styleEffect ? undefined : item.effect,
      grade: original ? undefined : gradeValues(item.adjust), hsl: original ? null : hslValues(item.adjust?.hsl),
      wheels: original ? null : wheelValues(item.adjust?.wheels), curves: original ? null : curveValues(item.adjust?.curves), opacity: item.opacity ?? 1,
    };
  }), [main, clipFor, doc, previewUri, comparing]);

  const refreshMedia = useCallback(() => {
    if (Date.now() - lastRefresh.current < 20_000) { setToolError('This clip could not load. Check your connection and try again.'); return; }
    lastRefresh.current = Date.now();
    void editor.refreshProject().catch(() => setToolError('This clip could not load. Check your connection and try again.'));
  }, [editor]);
  const [usePreviewPlayback] = useState(pickPlayback);
  const playback = usePreviewPlayback(playItems, doc?.meta?.clipVolume ?? 0.8, refreshMedia, doc?.meta?.fitMode === 'fit' ? 'contain' : 'cover');
  const activeItem = main[playback.activeIndex] || null;
  const selected = doc ? findItem(doc, selectedId)?.item || null : null;

  // Music and voiceover play along in the preview, with the export's levels and fades.
  const audioItems = useMemo(() => (doc ? getTrack(doc, 'audio').items as AudioItem[] : []), [doc]);
  // On-demand fonts this project's text uses (the rest load when the text tool opens).
  const [, setLazyFonts] = useState(0);
  const usedFonts = doc ? [...new Set((getTrack(doc, 'text').items as TextItem[]).map((item) => item.fontId))].sort().join(',') : '';
  useEffect(() => {
    const names = usedFonts.split(',').filter((id) => id && getFont(id).lazy).map((id) => expoFontFamily(id, 700));
    if (names.length) void loadLazyFonts(names).then((loaded) => { if (loaded) setLazyFonts((n) => n + 1); });
  }, [usedFonts]);
  const audioMuted = !!(doc && getTrack(doc, 'audio').muted);
  const audioTracks: TimelineAudio[] = useMemo(() => (audioMuted ? [] : audioItems).flatMap((item) => {
    const url = item.role === 'music' ? project?.soundtrack?.signed_url : item.role === 'voiceover' ? project?.voiceover?.signed_url
      : item.role === 'sfx' ? sfxUrl(item.src)
      : item.role === 'clip' ? (project?.clips || []).find((clip: any) => clip.video_storage_path === item.src)?.video_url || null : null;
    return url ? [{ item, url }] : [];
  }), [audioItems, project?.soundtrack?.signed_url, project?.voiceover?.signed_url, project?.clips, audioMuted]);
  const timelineAudio = useTimelineAudio(audioTracks, duration, playback.playing && !playback.waiting, playback.jumps, playback.getTime);
  const togglePlay = useCallback(() => { timelineAudio.unlock(); playback.toggle(); }, [playback, timelineAudio]);
  const playRange = useCallback((from: number, to: number) => { timelineAudio.unlock(); playback.playRange(Math.max(0, from), Math.min(duration, to)); }, [duration, playback, timelineAudio]);

  // Preview a transition once the timeline has moved the clips together (choosing one changes the overlap).
  const [previewJoint, setPreviewJoint] = useState<string | null>(null);
  useEffect(() => {
    if (!previewJoint) return;
    setPreviewJoint(null);
    const index = main.findIndex((item) => item.id === previewJoint);
    if (index > 0) playRange(main[index].start - 0.9, main[index].start + overlapBefore(main, index) + 0.9);
    else if (index === 0) playRange(0, introSeconds(main) + 0.9); // the intro from black
  }, [previewJoint, main, playRange]);

  // Swatches show the frame under the playhead (the selected clip's first frame if the playhead is elsewhere).
  const swatchClip = (tool === 'filter' || tool === 'effects') && selected?.type === 'video' ? selected : tool === 'looks' ? activeItem : null;
  const swatchTime = swatchClip && doc ? (() => {
    const found = locate(doc, playback.time);
    return found?.item.id === swatchClip.id ? found.sourceTime : swatchClip.inPoint;
  })() : 0;
  const swatchFrame = useFrameGrab(
    swatchClip && swatchClip.id === activeItem?.id ? playback.player : null,
    swatchClip ? clipFor(swatchClip)?.video_url : null, swatchTime, swatchClip ? clipFor(swatchClip)?.frame_url : null,
  );

  // Open on a particular shot when the project screen links to one.
  const openedShot = useRef(false);
  useEffect(() => {
    if (!doc || openedShot.current || clipParam === undefined) return;
    openedShot.current = true;
    const target = main.find((item) => item.shotIndex === Number(clipParam));
    if (target) { setSelectedId(target.id); playback.seek(target.start); }
  }, [doc, clipParam, main, playback]);

  // A selection that no longer exists (undo, delete) is cleared.
  useEffect(() => { if (selectedId && doc && !findItem(doc, selectedId)) setSelectedId(null); }, [doc, selectedId]);

  // An empty text item only lives while its text drawer is open: closing the drawer or selecting
  // something else removes it, so no blank "Text" block or "Your text" placeholder is left behind.
  const docRef = useRef(doc);
  docRef.current = doc;
  useEffect(() => {
    const current = docRef.current;
    if (!current) return;
    const cleaned = removeEmptyText(current, tool === 'editText' ? selectedId : null);
    if (cleaned !== current) commit(cleaned, false);
  }, [commit, selectedId, tool]);

  // ------------------------------------------------------------ editing helpers

  const edit = useCallback((next: EditProject, history = true) => {
    playback.pause();
    commit(next, history);
    setNotice('');
  }, [commit, playback]);

  const select = useCallback((itemId: string | null) => {
    setSelectedId(itemId);
    setTool((current) => (current && ['speed', 'volume', 'filter', 'replace', 'editText', 'transition', 'stabilize', 'motion', 'opacity', 'effects', 'crop'].includes(current) ? null : current));
    if (itemId) Haptics.selectionAsync().catch(() => {});
  }, []);

  const openTool = (name: ToolName) => { setToolError(''); setTool(name); };
  const closeTool = () => { setTool(null); setToolError(''); };
  /** The Transitions button: open the cut nearest the playhead (Tap a cut on the timeline to pick another). */
  const openTransitions = () => {
    const now = playback.getTime();
    const nearest = main.slice(1).reduce<VideoItem | null>((best, item) =>
      (!best || Math.abs(item.start - now) < Math.abs(best.start - now) ? item : best), null);
    if (nearest) { setJointId(nearest.id); playback.seek(Math.max(0, nearest.start - 0.05)); }
    select(null);
    openTool('transition');
  };

  /** The Filters button: the clip under the playhead (like Edits). */
  const openFilters = () => {
    const now = playback.getTime();
    const item = main.find((clip) => now >= clip.start && now < clip.start + clip.duration) ?? main[main.length - 1];
    if (!item) { setNotice('Add a clip first, then choose a filter for it.'); return; }
    select(item.id);
    openTool('filter');
  };

  const saveBeforeLeaving = async () => { await editor.save(); };

  // ------------------------------------------------------------ timeline callbacks

  // What edits snap to: music beats, cuts, and the reel's start and end.
  const snapTargets = useRef<number[]>([]);
  snapTargets.current = useMemo(() => {
    const music = audioItems.find((item) => item.role === 'music');
    return [0, duration, ...cutTimes(main), ...(music ? beatMarks(music, duration) : [])];
  }, [audioItems, duration, main]);
  const wasSnapped = useRef(false);
  const noteSnap = useCallback((snapped: boolean) => {
    if (snapped && !wasSnapped.current) Haptics.selectionAsync().catch(() => {});
    wasSnapped.current = snapped;
  }, []);

  const scrubTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubTarget = useRef(0);
  const onScrub = useCallback((raw: number) => {
    // The playhead clicks onto beats and cuts as it passes them.
    const snap = snapTime(raw, snapTargets.current, 6 / pxPerSecond(zoom));
    noteSnap(snap.snapped);
    const time = snap.time;
    // Move the playhead every frame; seek the video at most every 60 ms.
    playback.position.setValue(time);
    scrubTarget.current = time;
    if (!scrubTimer.current) {
      scrubTimer.current = setTimeout(() => { scrubTimer.current = null; playback.seek(scrubTarget.current); }, 60);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback, zoom]);
  const onScrubEnd = useCallback((time: number) => {
    if (scrubTimer.current) { clearTimeout(scrubTimer.current); scrubTimer.current = null; }
    playback.seek(time);
  }, [playback]);

  const onEditStart = useCallback(() => {
    playback.pause();
    checkpoint();
    trimBase.current = selectedId && doc ? findItem(doc, selectedId)?.item || null : null;
  }, [checkpoint, doc, playback, selectedId]);

  const onTrim = useCallback((itemId: string, edge: 'start' | 'end', delta: number) => {
    if (!doc) return;
    const base = trimBase.current?.id === itemId ? trimBase.current : findItem(doc, itemId)?.item;
    if (!base) return;
    trimBase.current = base;
    let patch = trimPatch(base, edge, delta);
    // Snap the edge being dragged to a beat or a cut (CapCut's magnet).
    const tolerance = 10 / pxPerSecond(zoom);
    const targets = [...snapTargets.current, playback.getTime()];
    if (base.type === 'video') {
      const trimmed = { ...base, ...patch } as VideoItem;
      const end = base.start + (trimmed.outPoint - trimmed.inPoint) / trimmed.speed;
      const snap = snapTime(end, targets, tolerance);
      if (snap.snapped && edge === 'end') patch = { outPoint: Math.min(base.sourceDuration, trimmed.inPoint + (snap.time - base.start) * trimmed.speed) } as Partial<VideoItem>;
      if (snap.snapped && edge === 'start') patch = { inPoint: Math.max(0, trimmed.outPoint - (snap.time - base.start) * trimmed.speed) } as Partial<VideoItem>;
      noteSnap(snap.snapped);
    } else {
      const trimmed = { ...base, ...patch } as TrackItem;
      const edgeTime = edge === 'start' ? trimmed.start : trimmed.start + trimmed.duration;
      const snap = snapTime(edgeTime, targets, tolerance);
      if (snap.snapped) patch = trimPatch(base, edge, delta + snap.time - edgeTime);
      noteSnap(snap.snapped);
    }
    commit(updateItem(doc, itemId, patch), false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit, doc, zoom]);

  const onLaneTap = useCallback((kind: TrackKind) => {
    if (selectedId) { select(null); return; }
    if (!doc) return;
    if (kind === 'overlay') openTool('broll');
    if (kind === 'text' && !getTrack(doc, 'text').items.length) openTool('text');
    if (kind === 'audio' && !getTrack(doc, 'audio').items.length) openTool('audio');
  }, [doc, select, selectedId]);

  // ------------------------------------------------------------ item actions

  const onAction = (action: ItemAction) => {
    if (!doc || !selected) return;
    setToolError('');
    if (action === 'split') {
      const result = splitItem(doc, selected.id, playback.getTime());
      if (!result) { setNotice(`Move the playhead inside the selected item, at least ${MIN_ITEM} s from either end, to split it.`); return; }
      edit(result.doc);
      // Deselect, so the square at the new cut shows: tap it to add a transition there.
      setSelectedId(null);
      setNotice('Split. Tap the square at the cut to add a transition.');
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } else if (action === 'duplicate') {
      const result = duplicateItem(doc, selected.id);
      edit(result.doc);
      setSelectedId(result.id);
    } else if (action === 'freeze') {
      const result = addFreezeFrame(doc, selected.id, playback.getTime());
      if (!result) { setNotice('This is already a freeze frame; drag its edges to make it longer or shorter.'); return; }
      edit(result.doc);
      setSelectedId(result.id);
      setNotice('Freeze frame added: the frame under the playhead holds for 2 s. Drag its edges to change the length.');
    } else if (action === 'reverse') {
      if (selected.type !== 'video' || selected.freeze) { setNotice('A freeze frame has nothing to reverse.'); return; }
      edit(updateItem(doc, selected.id, { reverse: selected.reverse ? undefined : true } as Partial<VideoItem>));
      setNotice(selected.reverse ? 'This clip plays forwards again.' : 'This clip now plays backwards. The preview shows it as soon as the reversed copy is ready.');
    } else if (action === 'copyStyle') {
      setCopiedStyle(copyStyle(selected));
      setNotice(selected.type === 'text' ? 'Text style copied. Select another text and tap Paste style.' : 'Clip style copied (filter, adjust, effect, opacity). Select another clip and tap Paste style.');
    } else if (action === 'pasteStyle') {
      const next = copiedStyle ? pasteStyle(doc, selected.id, copiedStyle) : null;
      if (!next) { setNotice(copiedStyle ? `That style is from a ${copiedStyle.kind === 'text' ? 'text' : 'clip'}; paste it onto a ${copiedStyle.kind === 'text' ? 'text' : 'clip'}.` : 'Copy a style first: select a clip or text and tap Copy style.'); return; }
      edit(next);
      setNotice('');
    } else if (action === 'delete') {
      edit(removeItem(doc, selected.id));
      setSelectedId(null);
      setNotice(selected.type === 'audio' ? 'Track removed from the reel. Undo to bring it back.' : '');
    } else if (action === 'replace' && selected.type === 'image') {
      void chooseBroll(selected.id);
    } else if (action === 'extractAudio') {
      const result = extractAudio(doc, selected.id);
      if (!result) {
        setNotice(selected.type === 'video' && (selected.volume ?? 1) <= 0 ? 'This clip is already silent.' : 'Extract audio works on clips at normal speed, playing forwards.');
        return;
      }
      edit(result.doc);
      setSelectedId(result.id);
      setNotice('The clip\'s sound is now on the audio track: move, trim or fade it on its own. The clip itself is silent.');
    } else if (action === 'replace' && selected.type === 'audio' && selected.role === 'clip') {
      setNotice('This is a clip\'s own sound. Delete it and turn the clip\'s volume back up to undo the extract.');
    } else if (action === 'replace' && selected.type === 'audio' && selected.role === 'sfx') {
      setAudioTab('sfx');
      openTool('audio');
    } else if (action === 'replace' && selected.type === 'audio') {
      void (selected.role === 'voiceover' ? chooseVoiceover() : chooseMusic());
    } else {
      openTool(action as ToolName);
    }
  };

  // ------------------------------------------------------------ media actions

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    setToolError('');
    try { await task(); } catch (error: any) { setToolError(error?.message || 'Something went wrong. Your edits are safe.'); } finally { setBusy(null); }
  };

  const pickFile = async (kind: 'audio/*' | 'image/*', limitMb: number) => {
    const result = await DocumentPicker.getDocumentAsync({ type: kind, copyToCacheDirectory: true, multiple: false });
    const file = result.assets?.[0];
    if (result.canceled || !file) return null;
    if (file.size && file.size > limitMb * 1024 * 1024) throw new Error(`Choose a file smaller than ${limitMb} MB.`);
    return { uri: file.uri, name: file.name, mimeType: file.mimeType || undefined, file: file.file || undefined, size: file.size || undefined };
  };

  const chooseMusic = () => run('music', async () => {
    if (!id) return;
    const file = await pickFile('audio/*', 25);
    if (!file) return;
    await api.saveSoundtrack(id, file);
    await editor.refreshProject();
    setNotice('Music added to the timeline');
  });

  const [libraryBusy, setLibraryBusy] = useState<string | null>(null);
  const addLibraryTrack = (track: LibraryTrack) => run('music', async () => {
    if (!id) return;
    setLibraryBusy(track.id);
    try {
      await api.useLibraryTrack(id, track);
      await editor.refreshProject();
      setNotice(`"${track.title}" is on the timeline. Drag it to move or trim it.`);
    } finally {
      setLibraryBusy(null);
    }
  });

  const chooseVoiceover = () => run('voice', async () => {
    if (!id) return;
    const file = await pickFile('audio/*', 25);
    if (!file) return;
    await api.saveVoiceover(id, file);
    await editor.refreshProject();
    setNotice('Voiceover added to the timeline');
  });

  const toggleRecording = () => run('voice', async () => {
    if (!id) return;
    if (!recording) {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) throw new Error('Allow microphone access to record a voiceover.');
      playback.pause();
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
      return;
    }
    await recorder.stop();
    setRecording(false);
    const uri = recorder.uri;
    if (!uri) throw new Error('The voice recording was empty. Please try again.');
    const blob = Platform.OS === 'web' ? await fetch(uri).then((response) => response.blob()) : undefined;
    const mimeType = blob?.type || 'audio/mp4';
    const extension = mimeType.includes('webm') ? 'webm' : mimeType.includes('mpeg') ? 'mp3' : 'm4a';
    await api.saveVoiceover(id, { uri, name: `voiceover-${Date.now()}.${extension}`, mimeType, file: blob });
    await editor.refreshProject();
    setNotice('Voiceover added to the timeline');
  });

  const chooseBroll = (replaceId?: string) => run('broll', async () => {
    if (!id || !doc) return;
    const file = await pickFile('image/*', 20);
    if (!file) return;
    const uploaded = await api.uploadBrollImage(id, file);
    if (replaceId) {
      edit(updateItem(doc, replaceId, { src: uploaded.path, signed_url: uploaded.signed_url || undefined } as Partial<ImageItem>));
      return;
    }
    const start = Math.min(playback.getTime(), Math.max(0, duration - 0.5));
    const item: ImageItem = {
      id: newId('broll'), type: 'image', src: uploaded.path, signed_url: uploaded.signed_url || undefined,
      start, duration: Math.max(0.5, Math.min(3, duration - start)), frame: { x: 70, y: 72, width: 38, height: 30, radius: 18 },
    };
    edit(addItem(doc, 'overlay', item));
    setSelectedId(item.id);
    setNotice('B-roll added at the playhead');
  });

  const addText = () => {
    if (!doc) return;
    const start = Math.min(playback.getTime(), Math.max(0, duration - MIN_ITEM));
    const item: TextItem = {
      id: newId('text'), type: 'text', role: 'title', text: '', start, duration: Math.max(MIN_ITEM, Math.min(3, duration - start || 3)),
      fontId: 'inter', weight: 700, size: TEXT_SIZES.title.large, color: theme.reelText.white, align: 'center', x: 50, y: 50, maxWidth: 90, animationIn: 'fade',
    };
    edit(addItem(doc, 'text', item));
    setSelectedId(item.id);
    setTool('editText');
  };

  /** Text → Titles: a title and a subtitle together, at the playhead. */
  const addTitle = (layoutId: string) => {
    const layout = TITLE_LAYOUTS.find((entry) => entry.id === layoutId);
    if (!doc || !layout) return;
    const start = Math.min(playback.getTime(), Math.max(0, duration - MIN_ITEM));
    const length = Math.max(MIN_ITEM, Math.min(3, duration - start || 3));
    let next = doc;
    const ids: string[] = [];
    layout.parts.forEach((part, index) => {
      const item: TextItem = {
        id: newId('text'), type: 'text', role: 'title', text: part.text, start, duration: length, fontId: part.fontId,
        weight: 700, size: part.size, color: part.color, effect: part.effect, align: 'center', x: 50, y: part.y, maxWidth: 90,
        animationIn: index ? 'slide-up' : 'pop',
      };
      ids.push(item.id);
      next = addItem(next, 'text', item);
    });
    edit(next);
    setSelectedId(ids[0]);
    setTool('editText');
  };

  const planText = (shot?: number) => String(shot !== undefined ? project?.storyboard?.[shot]?.on_screen_text || '' : '').trim();
  const captionCandidates = main.filter((item) => planText(item.shotIndex));
  const captions = doc ? (getTrack(doc, 'text').items as TextItem[]).filter((item) => item.role === 'caption') : [];
  const addCaptions = () => {
    if (!doc) return;
    let next = doc;
    for (const item of captionCandidates) {
      if (captions.some((caption) => caption.shotIndex === item.shotIndex && Math.abs(caption.start - item.start) < 0.05)) continue;
      next = addItem(next, 'text', {
        id: newId('caption'), type: 'text', role: 'caption', shotIndex: item.shotIndex, text: planText(item.shotIndex),
        start: item.start, duration: item.duration, fontId: 'inter', weight: 700, size: TEXT_SIZES.caption.medium,
        color: theme.reelText.white, align: 'center', x: 50, y: 84, maxWidth: 92, animationIn: 'fade',
      });
    }
    edit(next);
    setNotice('Captions added. Tap one to edit it.');
  };
  const removeCaptions = () => {
    if (!doc) return;
    edit(captions.reduce((next, item) => removeItem(next, item.id), doc));
  };


  // ------------------------------------------------------------ Edit for me
  // One AI plan of the clips; six styles are built from it on the phone (editor/autoStyles.ts).
  const [efState, setEfState] = useState<EditForMeState>({ phase: 'working', step: '' });
  const [efSelected, setEfSelected] = useState<string | null>(null);
  const [premiumEdits, setPremiumEdits] = useState(false);
  const efRef = useRef<{ base: EditProject; plan: AutoPlan; beats: number[] } | null>(null);

  const pickAutoStyle = (style: AutoStyle) => {
    const ready = efRef.current;
    if (!ready) return;
    edit(buildAutoEdit(ready.base, ready.plan, style, ready.beats));
    setEfSelected(style.id);
    playback.seek(0);
    track('edit_for_me_style', { style: style.id, premium: style.premium });
  };

  const startEditForMe = async (fresh = false) => {
    if (!id || !doc) return;
    playback.pause();
    select(null);
    setToolError('');
    setTool('editForMe');
    if (efRef.current && !fresh) return; // the styles are ready: just show them again
    if (!mainItems(doc).length) {
      setEfState({ phase: 'error', message: 'Add or record some clips first, then AI can edit them for you.' });
      return;
    }
    setEfSelected(null);
    setEfState({ phase: 'working', step: 'Watching your clips…' });
    track('edit_for_me_started');
    try {
      const hadMusic = (getTrack(doc, 'audio').items as AudioItem[]).some((item) => item.role === 'music') || !!project?.soundtrack?.storage_path;
      // Everything that does not need the AI's answer runs while the AI works.
      // Built-in library tracks are composed on a known beat grid starting at 0.
      const libraryBpm = project?.soundtrack?.library?.source === 'builtin' ? Number(project.soundtrack.library.bpm) || 0 : 0;
      const [answer, premium, library, ownBeats] = await Promise.all([
        api.editForMe(id, framesFor(id)).catch((error: any) => { console.warn('Edit for me plan failed:', error); return null; }),
        api.premiumEdits(),
        hadMusic ? Promise.resolve(null) : api.musicLibrary().catch(() => null),
        hadMusic && !libraryBpm ? api.analyzeMusicBeats(id).then((value: any) => value?.beat_times || []).catch(() => []) : Promise.resolve(null),
      ]);
      setPremiumEdits(premium || !!answer?.premium_allowed);
      const plan: AutoPlan = answer && Array.isArray(answer.order) ? answer : fallbackPlan(doc, project?.title || '');
      let base = doc;
      let bpm = libraryBpm;
      // Music: the user's own if there is one, otherwise a library track in the reel's mood.
      if (!hadMusic && library?.tracks?.length) {
        setEfState({ phase: 'working', step: 'Adding music…' });
        try {
          const tracks = library.tracks;
          const pick = tracks.find((entry) => entry.mood === plan.music_mood) || tracks.find((entry) => entry.mood === 'Upbeat') || tracks[0];
          await api.useLibraryTrack(id, pick);
          const loaded = await editor.refreshProject();
          if (loaded) base = reconcile(doc, loaded);
          bpm = pick.source === 'builtin' ? Number(pick.bpm) || 0 : 0;
        } catch (error) {
          console.warn('Edit for me: no music added', error);
        }
      }
      // Library tracks keep a steady tempo, so their beats are known without measuring them.
      let beats: number[] = (ownBeats || []).filter((beat: number) => Number.isFinite(beat));
      const music = (getTrack(base, 'audio').items as AudioItem[]).find((item) => item.role === 'music');
      if (music && bpm >= 30 && bpm <= 240) {
        const length = music.sourceDuration || 120;
        beats = Array.from({ length: Math.floor(length * bpm / 60) + 1 }, (_value, index) => Math.round(index * 60000 / bpm) / 1000);
      } else if (music && !beats.length && !hadMusic) {
        try {
          const analysis = await api.analyzeMusicBeats(id);
          beats = (analysis.beat_times || []).filter((beat: number) => Number.isFinite(beat));
        } catch { /* styles cut without the beat */ }
      }
      efRef.current = { base, plan, beats };
      setEfState({ phase: 'ready', summary: plan.summary, ai: plan.ai !== false });
      haptic('success');
      // Start with the free style that suits this kind of reel.
      const lively = ['party', 'event', 'fitness', 'sports', 'fashion', 'food', 'cafe'].includes(plan.category);
      const gentle = ['wedding', 'travel', 'nature', 'lifestyle', 'daily_vlog'].includes(plan.category);
      pickAutoStyle(AUTO_STYLES.find((style) => style.id === (lively ? 'quick' : gentle ? 'story' : 'clean'))!);
      // From "I already have clips": show the finished reel straight away.
      if (autoParam === '1') setTimeout(() => playback.play(), 400);
    } catch (error: any) {
      setEfState({ phase: 'error', message: error?.message || 'Could not make the edits. Your clips are safe.' });
    }
  };

  // Arriving from "Upload my clips": start straight away, once.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoParam !== '1' || autoStarted.current || !doc || !project) return;
    autoStarted.current = true;
    void startEditForMe();
  }, [autoParam, doc, project]); // eslint-disable-line react-hooks/exhaustive-deps

  const beatSync = () => run('beats', async () => {
    if (!id || !doc) return;
    const music = (getTrack(doc, 'audio').items as AudioItem[]).find((item) => item.role === 'music');
    if (!music) return;
    const stored = music.beatsSrc === music.src && music.beats?.length ? music.beats : null;
    const analysis = stored ? { beat_times: stored, bpm } : await api.analyzeMusicBeats(id);
    // Beat times are positions in the music file; move them to timeline time.
    const beats = (analysis.beat_times || []).map((beat: number) => beat - music.inPoint + music.start).filter((beat: number) => beat >= 0);
    // Each cut (the middle of its transition) lands on a beat.
    const ends = beatAlignedOutPoints(main, beats);
    if (!ends.size) throw new Error('Could not find safe beat-aligned cut points in this track.');
    let next = doc;
    ends.forEach((outPoint, itemId) => { next = updateItem(next, itemId, { outPoint } as Partial<VideoItem>); });
    edit(next);
    setNotice(analysis.bpm ? `Cuts moved to the beat (about ${analysis.bpm} BPM). Undo if you prefer the old timing.` : 'Cuts moved to the beat. Undo if you prefer the old timing.');
    closeTool();
  });

  // Beat marks: measure the music once per file and keep the result in the edit.
  const beatRequests = useRef(new Set<string>());
  const findBeats = useCallback(async (force = false) => {
    if (!id || !doc) return null;
    const music = (getTrack(doc, 'audio').items as AudioItem[]).find((item) => item.role === 'music');
    if (!music) return null;
    if (!force && (beatRequests.current.has(music.src) || (music.beatsSrc === music.src && music.beats?.length))) return music.beats || null;
    beatRequests.current.add(music.src);
    const analysis = await api.analyzeMusicBeats(id);
    const beats = (analysis.beat_times || []).filter((beat: number) => Number.isFinite(beat)).slice(0, 4000).map((beat: number) => Math.round(beat * 1000) / 1000);
    if (analysis.bpm) setBpm(Math.round(Number(analysis.bpm)));
    commit(updateItem(editor.doc ?? doc, music.id, { beats, beatsSrc: music.src } as Partial<AudioItem>), false);
    return beats as number[];
  }, [commit, doc, editor.doc, id]);
  const musicSrc = audioItems.find((item) => item.role === 'music')?.src;
  useEffect(() => { if (musicSrc) void findBeats().catch(() => {}); }, [musicSrc]); // eslint-disable-line react-hooks/exhaustive-deps

  const recordClip = () => run('record', async () => {
    if (!id) return;
    await saveBeforeLeaving();
    let storyboard = Array.isArray(project?.storyboard) ? [...project.storyboard] : [];
    let nextShot = storyboard.findIndex((_shot: any, index: number) => !clipsByShot.has(index));
    if (nextShot < 0) {
      const previous = storyboard[storyboard.length - 1] || {};
      nextShot = storyboard.length;
      storyboard = [...storyboard, {
        ...previous, index: nextShot, title: 'Extra moment', description: 'Capture another memorable detail for your reel.',
        direction: 'Frame the moment clearly and hold the phone steady.', camera_movement: 'static', duration_seconds: 5, on_screen_text: '', status: 'pending',
      }];
      await api.updateStoryboard(id, storyboard);
    }
    closeTool();
    router.push({ pathname: '/project/[id]/camera', params: { id, shot: String(nextShot) } });
  });

  const retake = () => run('retake', async () => {
    if (!id || selected?.type !== 'video' || selected.shotIndex === undefined) return;
    await saveBeforeLeaving();
    closeTool();
    router.push({ pathname: '/project/[id]/camera', params: { id, shot: String(selected.shotIndex), retake: '1' } });
  });

  const exportReel = () => run('export', async () => {
    if (!id || !doc || !project) return;
    if (!main.length) throw new Error('Add at least one clip before exporting.');
    if (isPremiumStyle(doc.meta?.autoStyle) && !(await api.premiumEdits())) {
      throw new Error('This reel uses a premium "Edit for me" style. Exporting it needs Pro. Open Edit for me to pick a free style.');
    }
    playback.pause();
    const startedAt = Date.now();
    const estimate = initialEstimate(duration, main.length, doc.resolution);
    setExportProgress({ phase: 'Saving your edit…', percent: null, startedAt, samples: [], estimate });
    await editor.save();
    await api.export(id, toExportPayload(doc, project, theme.reelText) as any, (status, percent) => {
      if (status === 'completed') return;
      setExportProgress((current) => current && ({
        ...current, phase: status, percent: percent ?? current.percent,
        samples: percent !== undefined ? [...current.samples, { at: Date.now(), progress: percent }].slice(-30) : current.samples,
      }));
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    router.replace({ pathname: '/project/[id]/final', params: { id } });
  }).finally(() => setExportProgress(null));

  /** Preview a text animation: play just around its start or its end. */
  const previewText = (item: TextItem, side: 'in' | 'out') => {
    const span = Math.min(ANIMATION_SECONDS, item.duration / 2);
    if (side === 'in') playRange(item.start - 0.25, item.start + span + 0.6);
    else playRange(item.start + item.duration - span - 0.6, item.start + item.duration + 0.1);
  };

  // ------------------------------------------------------------ drawers

  const renderTool = () => {
    if (!doc || !tool) return null;
    const meta = doc.meta!;
    const audio = getTrack(doc, 'audio').items as AudioItem[];
    const music = audio.find((item) => item.role === 'music') || null;
    const voice = audio.find((item) => item.role === 'voiceover') || null;
    switch (tool) {
      case 'stabilize': {
        const clip: any = selected?.type === 'video' ? clipFor(selected) : null;
        if (!clip?.clip_id) return <Hint>Select a clip on the timeline to stabilize it.</Hint>;
        return (
          <StabilizeTool on={!!clip.stabilized} busy={busy === 'stabilize'} error={toolError}
            onChange={(on) => void run('stabilize', async () => {
              playback.pause();
              await api.setClipStabilized(id!, clip.clip_id, on);
              await editor.refreshProject();
              setNotice(on ? 'Clip stabilized.' : 'Showing the original take.');
            })} />
        );
      }
      case 'speed': return selected?.type === 'video' ? (
        <SpeedTool item={selected} onSpeed={(speed) => edit(setSpeed(doc, selected.id, speed))}
          onSmooth={(smoothSlowMo) => edit(updateItem(doc, selected.id, { smoothSlowMo } as Partial<VideoItem>))} />
      ) : null;
      case 'motion': return selected?.type === 'video' ? (
        <MotionTool item={selected} playhead={playback.time} onStart={checkpoint}
          onChange={(motion, history = true) => { playback.pause(); commit(updateItem(doc, selected.id, { motion } as Partial<VideoItem>), history); }} />
      ) : null;
      case 'effects': return selected?.type === 'video' ? (
        <EffectsTool item={selected} frame={swatchFrame} onStart={checkpoint} clipCount={main.length}
          onApplyAll={() => { edit(applyToAllClips(doc, selected.id, ['effect'])); setNotice(selected.effect ? 'Every clip now has this effect. Undo to go back.' : 'Effects removed from every clip. Undo to go back.'); }}
          onChange={(effect, history = true) => { playback.pause(); commit(updateItem(doc, selected.id, { effect } as Partial<VideoItem>), history); }} />
      ) : null;
      case 'crop': return selected?.type === 'video' ? (
        <CropTool value={selected.crop} onStart={checkpoint}
          onChange={(crop, history = false) => { playback.pause(); commit(updateItem(doc, selected.id, { crop } as Partial<VideoItem>), history); }} />
      ) : null;
      case 'opacity': return selected && (selected.type === 'video' || selected.type === 'image' || selected.type === 'text') ? (
        <OpacityTool value={selected.opacity ?? 1} onStart={checkpoint}
          onChange={(opacity) => commit(updateItem(doc, selected.id, { opacity: Math.round(opacity * 100) / 100 } as Partial<VideoItem>), false)} />
      ) : null;
      case 'volume': return selected && (selected.type === 'video' || selected.type === 'audio') ? (
        <VolumeTool item={selected} onStart={checkpoint} onVolume={(volume) => commit(setVolume(doc, selected.id, volume), false)}
          masterVolume={meta.clipVolume} onMaster={(clipVolume) => commit(setMeta(doc, { clipVolume }), false)} />
      ) : null;
      case 'filter': return selected?.type === 'video' ? (
        <FilterTool item={selected} frame={swatchFrame} onStart={checkpoint} retaking={busy === 'retake'} onRetake={() => void retake()}
          preview={Platform.OS === 'web' ? 'full' : 'approximate'} clipCount={main.length}
          onApplyAll={() => { edit(applyToAllClips(doc, selected.id, ['filter', 'brightness', 'adjust'])); setNotice('Every clip now has this filter and these adjustments. Undo to go back.'); }}
          onFilter={(presetId) => edit(updateItem(doc, selected.id, { filter: presetId === 'original' ? undefined : { presetId, intensity: selected.filter?.intensity ?? 1 } } as Partial<VideoItem>))}
          onIntensity={(intensity) => selected.filter && commit(updateItem(doc, selected.id, { filter: { ...selected.filter, intensity } } as Partial<VideoItem>), false)}
          onBrightness={(brightness) => commit(updateItem(doc, selected.id, { brightness } as Partial<VideoItem>), false)}
          onAdjust={(adjust) => commit(updateItem(doc, selected.id, { adjust: Object.values(adjust).some(Boolean) ? adjust : undefined } as Partial<VideoItem>), false)} />
      ) : null;
      case 'replace': return selected?.type === 'video' ? (
        <ClipPicker clips={projectClips} currentSrc={selected.src} busy={busy === 'retake'} recordLabel="Retake this shot with the camera"
          onRecord={() => void retake()} onPick={(clip) => { edit(replaceSource(doc, selected.id, clip)); closeTool(); }} />
      ) : null;
      case 'addClip': return (
        <ClipPicker clips={projectClips} busy={busy === 'record'} recordLabel="Record a new clip"
          onRecord={() => void recordClip()}
          onPick={(clip) => { const result = appendClip(doc, clip); edit(result.doc); setSelectedId(result.id); playback.seek(docDuration(result.doc) - 0.01); closeTool(); }} />
      );
      case 'editText': return selected?.type === 'text' ? (
        <TextTool item={selected} fontsLoaded={fontsLoaded} onStart={checkpoint} playhead={playback.time} reelDuration={duration}
          onPreview={(side) => previewText(selected, side)}
          onChange={(patch, history = true) => commit(updateItem(doc, selected.id, patch), history)} />
      ) : null;
      case 'text': return (
        <>
          <TextAddTool onAdd={addText} onAddTitle={addTitle} />
          <SectionLabel>Captions</SectionLabel>
          <CaptionsTool count={captions.length} available={captionCandidates.length} onAdd={addCaptions} onRemove={removeCaptions} />
        </>
      );
      case 'captions': return <CaptionsTool count={captions.length} available={captionCandidates.length} onAdd={addCaptions} onRemove={removeCaptions} />;
      case 'broll': return (
        <BrollTool selected={selected?.type === 'image' ? selected : null} busy={busy === 'broll'} onAdd={() => void chooseBroll()}
          onFrame={(frame) => selected && edit(updateItem(doc, selected.id, { frame } as Partial<ImageItem>))} />
      );
      case 'audio': return (
        <>
          <PanelTabs tabs={[['music', 'Music'], ['sfx', 'Sound FX'], ['voice', 'Voice']]} value={audioTab} onChange={setAudioTab} />
          {audioTab === 'sfx' ? (
            <SoundsTool count={audioItems.filter((item) => item.role === 'sfx').length} hasTransitions={main.some((item, index) => index > 0 && !!normalizeTransition(item.transitionIn))}
              onAdd={(sound) => {
                previewSound(sound);
                const result = addSoundEffect(doc, sound, playback.getTime(), duration);
                edit(result.doc);
              }}
              onWhooshAll={() => {
                const cuts = main.flatMap((item, index) => (index > 0 && normalizeTransition(item.transitionIn) ? [cutTimes(main)[index - 1]] : []));
                edit(whooshEveryTransition(doc, cuts, duration));
                setNotice(`Added a whoosh to ${cuts.length} ${cuts.length === 1 ? 'transition' : 'transitions'}.`);
              }} />
          ) : audioTab === 'voice' ? (
            <>
              <VoiceTool voice={voice} recording={recording} busy={busy === 'voice' && !recording} onRecord={() => void toggleRecording()}
                onImport={() => void chooseVoiceover()} onSelectVoice={() => { if (voice) { setSelectedId(voice.id); setTool('volume'); } }} />
              <ChoiceRow options={[['off', 'Original sound'], ['on', 'Clean up voice']]} selected={meta.cleanVoice ? 'on' : 'off'}
                onSelect={(value) => edit(setMeta(doc, { cleanVoice: value === 'on' }))} />
              <Hint>Removes hum and hiss, evens out voices.</Hint>
            </>
          ) : (
        <AudioTool music={music} reelDuration={duration} busy={busy === 'music'} beatSyncing={busy === 'beats'} bpm={bpm}
          onChoose={() => void chooseMusic()} onBeatSync={() => void beatSync()} onStart={checkpoint}
          onUseLibrary={(track) => void addLibraryTrack(track)} usingLibraryId={libraryBusy} onPreviewStart={() => playback.pause()}
          libraryId={project?.soundtrack?.library?.id ?? null}
          onChange={(patch, history = true) => music && commit(updateItem(doc, music.id, patch), history)}
          findingBeats={busy === 'findBeats'} onFindBeats={() => void run('findBeats', async () => { await findBeats(true); })} />
          )}
        </>
      );
      case 'voice': return (
        <VoiceTool voice={voice} recording={recording} busy={busy === 'voice' && !recording} onRecord={() => void toggleRecording()}
          onImport={() => void chooseVoiceover()} onSelectVoice={() => { if (voice) { setSelectedId(voice.id); setTool('volume'); } }} />
      );
      case 'editForMe': return (
        <EditForMeTool state={efState} selected={efSelected} premiumAllowed={premiumEdits}
          onPick={(style) => { pickAutoStyle(style); if (autoParam === '1') setTimeout(() => playback.play(), 250); }}
          onRetry={() => void startEditForMe(true)}
          readyToPost={autoParam === '1'}
          thumbs={main.map((item) => clipFor(item)?.frame_url).filter((uri): uri is string => !!uri)}
          onExport={() => { track('reel_ready_export', { style: efSelected }); playback.pause(); setTool('export'); void exportReel(); }}
          onKeep={() => {
            const chosen = AUTO_STYLES.find((style) => style.id === efSelected);
            closeTool();
            setNotice(chosen?.premium && !premiumEdits
              ? `${chosen.label} edit kept. Exporting a premium edit needs Pro.`
              : `${chosen?.label ?? 'AI'} edit kept. Change anything you like, or Undo to go back.`);
          }} />
      );
      case 'looks': return (
        <LooksTool meta={meta} frame={swatchFrame} autoEditing={busy === 'auto'} error={toolError} onAutoEdit={() => void startEditForMe()}
          onStart={checkpoint} onIntensity={(lookIntensity) => commit(setMeta(doc, { lookIntensity }), false)}
          onLook={(look) => edit(setMeta(doc, { look }))} onPacing={(pacing) => edit(setMeta(doc, { pacing }))} />
      );
      case 'transition': {
        const index = main.findIndex((item) => item.id === jointId);
        if (index < 0) return <Hint>Tap the square between two clips (or at the start of the first clip) on the timeline to choose a transition.</Hint>;
        const before = index ? main[index - 1] : null; // the first clip: an intro from black
        const after = main[index];
        const change = (value: Transition, history = true) => commit(setTransition(doc, after.id, value), history);
        return (
          <TransitionTool
            value={after.transitionIn} maxDuration={Math.min(before ? before.duration : after.duration, after.duration) / 2}
            jointLabel={before ? `Between clip ${index} and clip ${index + 1}` : 'Start of the reel: clip 1 comes in from black'}
            fromFrame={before ? clipFor(before)?.frame_url : undefined} toFrame={clipFor(after)?.frame_url}
            onStart={checkpoint} onChange={(value, history) => { playback.pause(); change(value, history); }}
            onApplyAll={() => { if (after.transitionIn) { edit(setAllTransitions(doc, after.transitionIn)); setNotice('The same transition now plays at every cut.'); } }}
            onPreview={() => setPreviewJoint(after.id)}
          />
        );
      }
      case 'export': return (
        <ExportSheet
          resolution={doc.resolution} onResolution={(resolution) => edit({ ...doc, resolution })}
          summary={`${main.length} ${main.length === 1 ? 'clip' : 'clips'} · ${duration.toFixed(1)} s · ${doc.aspect} · ${doc.fps} fps`}
          sizeHint={`About ${Math.max(1, Math.round(duration * (doc.resolution === '1080p' ? 0.75 : 0.4)))} MB · ${doc.resolution === '1080p' ? 'sharpest on Reels and TikTok' : 'quicker to render and upload'}.`}
          onStart={() => void exportReel()} progress={busy === 'export' ? exportProgress : null} error={toolError}
        />
      );
      case 'format': return (
        <FormatTool doc={doc} onChange={(patch) => edit({ ...doc, ...patch })} onMeta={(patch) => edit(setMeta(doc, patch))}
          summary={`${main.length} clips · ${duration.toFixed(1)} s · ${doc.resolution} · ${doc.fps} fps`} />
      );
      default: return null;
    }
  };

  // ------------------------------------------------------------ layout

  const selectionHint = !selected ? '' : selected.type === 'video'
    ? 'Drag the white edges to trim · long-press and drag to reorder'
    : 'Drag the edges to trim · long-press and drag to move';

  return (
    <View style={styles.root} testID="export-screen">
      <SafeAreaView edges={['top']} style={styles.safeTop}>
        <EditorHeader
          title={project?.title || 'Edit your reel'} saveState={editor.saveState} onBack={goBack}
          onExport={() => { playback.pause(); select(null); openTool('export'); }} exporting={busy === 'export'}
          onFormat={() => { playback.pause(); select(null); openTool('format'); }}
          exportLabel={busy === 'export' ? `${Math.round(exportProgress?.percent ?? 0)}%` : 'Next'}
          resolution={doc?.resolution}
        />
      </SafeAreaView>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.stageArea} onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          if (Math.abs(width - stageSize.width) > 1 || Math.abs(height - stageSize.height) > 1) setStageSize({ width, height });
        }}>
          {doc && stageSize.height > 0 ? (
            <PreviewStage
              doc={visibleDoc(doc)} width={stageSize.width} height={stageSize.height} player={playback.player} attachStage={playback.attachStage} stage={playback.stage} flashKey={efSelected} activeItem={activeItem}
              clipFor={clipFor} time={playback.time} position={playback.position} playing={playback.playing} waiting={playback.waiting}
              fontsLoaded={fontsLoaded} selectedId={selectedId}
              onSelect={(itemId) => { select(itemId); setTool('editText'); }}
              onDragSelect={(itemId) => setSelectedId(itemId)}
              onMoveStart={() => { playback.pause(); checkpoint(); }}
              onMoveText={(itemId, x, y) => commit(updateItem(doc, itemId, { x, y } as Partial<TextItem>), false)}
              onTogglePlay={togglePlay}
            />
          ) : null}
          {doc && (tool === 'looks' || tool === 'filter' || tool === 'effects' || tool === 'editForMe') ? (
            <Pressable
              onPressIn={() => { haptic('tick'); setComparing(true); }} onPressOut={() => setComparing(false)}
              style={[styles.compare, comparing && styles.compareOn]} accessibilityRole="button"
              accessibilityLabel="Hold to see the original" testID="editor-compare">
              <Ionicons name="contrast-outline" size={16} color={theme.color.white} />
              <Text style={styles.compareText}>{comparing ? 'Original' : 'Hold to compare'}</Text>
            </Pressable>
          ) : null}
          {preparing ? (
            <View pointerEvents="none" style={styles.preparing} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={theme.color.white} />
              <Text style={styles.preparingText}>Preparing preview…</Text>
            </View>
          ) : null}
          {busy === 'export' && tool !== 'export' && exportProgress ? (
            <View style={styles.stagePill}><Text style={styles.stagePillText}>{`${exportProgress.phase} · ${Math.round(exportProgress.percent ?? 0)}%`}</Text></View>
          ) : null}
        </View>
        {editor.error ? <ErrorText>{editor.error}</ErrorText> : null}
        {toolError && tool !== 'looks' && tool !== 'export' ? <ErrorText>{toolError}</ErrorText> : null}
        {notice && !toolError ? <Text style={styles.notice} numberOfLines={2}>{notice}</Text> : null}
        <TransportBar
          playing={playback.playing} time={playback.time} duration={duration} onToggle={togglePlay}
          zoom={zoom} onZoom={(value) => setZoom(clampZoom(value))}
          canUndo={editor.canUndo} canRedo={editor.canRedo}
          onUndo={() => { playback.pause(); editor.undo(); setNotice(''); Haptics.selectionAsync().catch(() => {}); }}
          onRedo={() => { playback.pause(); editor.redo(); setNotice(''); Haptics.selectionAsync().catch(() => {}); }}
        />
        <SafeAreaView edges={['bottom']} style={styles.bottom}>
          {tool ? (
            <Drawer title={TOOL_TITLES[tool]} height={DRAWER_HEIGHT} onClose={closeTool}>{renderTool()}</Drawer>
          ) : (
            <>
              {doc ? (
                <Timeline
                  doc={doc} duration={duration} zoom={zoom} onZoom={(value) => setZoom(clampZoom(value))}
                  position={playback.position} getTime={playback.getTime} selectedId={selectedId} onSelect={select}
                  onScrubStart={playback.pause} onScrub={onScrub} onScrubEnd={onScrubEnd}
                  onEditStart={onEditStart} onTrim={onTrim} onTrimEnd={() => { trimBase.current = null; }}
                  onReorder={(itemId, index) => { checkpoint(); commit(moveMainItem(doc, itemId, index), false); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); }}
                  onMoveItem={(itemId, start) => commit(moveTimedItem(doc, itemId, start), false)}
                  onLaneTap={onLaneTap} onAddClip={() => openTool('addClip')} onToggleTrack={(kind) => edit(toggleTrack(doc, kind))}
                  onJoint={(itemId) => { select(null); setJointId(itemId); openTool('transition'); }} activeJoint={tool === 'transition' ? jointId : null}
                  thumbnailFor={(item) => clipFor(item)?.frame_url}
                />
              ) : <View style={styles.timelinePlaceholder}><Text style={type.label}>Loading your clips…</Text></View>}
              {selected ? (
                <ActionBar item={selected} hint={selectionHint} onAction={onAction} onClose={() => select(null)} />
              ) : (
                <ToolBar onOpen={(name) => (name === 'editForMe' ? void startEditForMe() : name === 'transition' ? openTransitions() : name === 'filter' ? openFilters() : openTool(name))} />
              )}
            </>
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  compare: {
    position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10,
    height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.55)', zIndex: 6,
  },
  compareOn: { backgroundColor: theme.color.brand },
  compareText: { fontFamily: theme.font.textBold, fontSize: 12, color: theme.color.white },
  preparing: {
    position: 'absolute', top: theme.space.sm, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: theme.space.xs,
    paddingHorizontal: theme.space.md, paddingVertical: 6, borderRadius: theme.radius.pill, backgroundColor: theme.color.scrim,
  },
  preparingText: { ...type.label, color: theme.color.white },
  root: { flex: 1, backgroundColor: theme.color.surface },
  safeTop: { backgroundColor: theme.color.surface },
  flex: { flex: 1 },
  stageArea: { flex: 1, minHeight: 220, backgroundColor: theme.color.black, alignItems: 'center', justifyContent: 'center' },
  stagePill: {
    position: 'absolute', bottom: theme.space.md, alignSelf: 'center', paddingHorizontal: theme.space.md, paddingVertical: theme.space.sm,
    borderRadius: theme.radius.pill, backgroundColor: theme.color.glass,
  },
  stagePillText: { ...type.labelStrong },
  notice: { ...type.label, color: theme.color.success, textAlign: 'center', paddingHorizontal: theme.space.lg, paddingTop: theme.space.xs },
  bottom: { backgroundColor: theme.color.surface },
  timelinePlaceholder: { height: 160, alignItems: 'center', justifyContent: 'center' },
});
