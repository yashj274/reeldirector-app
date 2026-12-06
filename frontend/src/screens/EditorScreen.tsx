import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { useFonts } from 'expo-font';

import { api } from '@/src/api';
import { syncClipEndsToBeats } from '@/src/beatSync';
import {
  addItem, appendClip, docDuration, duplicateItem, findItem, getTrack, mainFromShotEdits, mainItems, MIN_ITEM, moveMainItem,
  moveTimedItem, newId, removeItem, replaceSource, setMeta, setSpeed, setVolume, splitItem, TEXT_SIZES, toExportPayload,
  trimPatch, updateItem,
} from '@/src/editor/editDoc';
import { EDITOR_FONT_ASSETS } from '@/src/editor/fontAssets';
import { clampZoom } from '@/src/editor/timelineScale';
import type { AudioItem, EditProject, ImageItem, TextItem, TrackItem, TrackKind, VideoItem } from '@/src/editor/types';
import { theme, type } from '@/src/theme';
import { ActionBar, EditorHeader, ToolBar, TransportBar, type ItemAction, type ToolName } from './editor/bars';
import { ErrorText } from './editor/controls';
import { Drawer } from './editor/Drawer';
import { PreviewStage } from './editor/PreviewStage';
import { Timeline } from './editor/Timeline';
import {
  AudioTool, BrollTool, CaptionsTool, ClipPicker, FilterTool, FormatTool, LooksTool, SpeedTool, TextAddTool, TextTool,
  VoiceTool, VolumeTool, type ProjectClip,
} from './editor/tools';
import { useEditDoc } from './editor/useEditDoc';
import { useReelPlayback, type PlayItem } from './editor/useReelPlayback';

const DRAWER_HEIGHT = 300;

const TOOL_TITLES: Record<ToolName, string> = {
  audio: 'Music', text: 'Text', voice: 'Voiceover', captions: 'Captions', broll: 'B-roll', looks: 'Looks & AI cut',
  format: 'Format', addClip: 'Add a clip', speed: 'Speed', volume: 'Volume', filter: 'Filter & adjust', replace: 'Replace', editText: 'Edit text',
};

function shotOf(clip: any, fallback: number) {
  const value = Number(clip?.shot_index);
  return Number.isInteger(value) ? value : fallback;
}

export default function EditorScreen() {
  const { id, clip: clipParam } = useLocalSearchParams<{ id: string; clip?: string }>();
  const router = useRouter();
  const [fontsLoaded] = useFonts(EDITOR_FONT_ASSETS);
  const editor = useEditDoc(id);
  const { project, doc, commit, checkpoint } = editor;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<ToolName | null>(null);
  const [zoom, setZoom] = useState(1);
  const [notice, setNotice] = useState('');
  const [toolError, setToolError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [exportStage, setExportStage] = useState('');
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
  const duration = doc ? docDuration(doc) : 0;
  const playItems: PlayItem[] = useMemo(() => main.map((item) => ({
    id: item.id, uri: clipFor(item)?.video_url || null, inPoint: item.inPoint, outPoint: item.outPoint,
    speed: item.speed, volume: item.volume ?? 1, start: item.start, duration: item.duration,
  })), [main, clipFor]);

  const refreshMedia = useCallback(() => {
    if (Date.now() - lastRefresh.current < 20_000) { setToolError('This clip could not load. Check your connection and try again.'); return; }
    lastRefresh.current = Date.now();
    void editor.refreshProject().catch(() => setToolError('This clip could not load. Check your connection and try again.'));
  }, [editor]);
  const playback = useReelPlayback(playItems, doc?.meta?.clipVolume ?? 0.8, refreshMedia);
  const activeItem = main[playback.activeIndex] || null;
  const selected = doc ? findItem(doc, selectedId)?.item || null : null;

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

  // ------------------------------------------------------------ editing helpers

  const edit = useCallback((next: EditProject, history = true) => {
    playback.pause();
    commit(next, history);
    setNotice('');
  }, [commit, playback]);

  const select = useCallback((itemId: string | null) => {
    setSelectedId(itemId);
    setTool((current) => (current && ['speed', 'volume', 'filter', 'replace', 'editText'].includes(current) ? null : current));
    if (itemId) Haptics.selectionAsync().catch(() => {});
  }, []);

  const openTool = (name: ToolName) => { setToolError(''); setTool(name); };
  const closeTool = () => { setTool(null); setToolError(''); };

  const saveBeforeLeaving = async () => { await editor.save(); };

  // ------------------------------------------------------------ timeline callbacks

  const scrubTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubTarget = useRef(0);
  const onScrub = useCallback((time: number) => {
    // Move the playhead every frame; seek the video at most every 60 ms.
    playback.position.setValue(time);
    scrubTarget.current = time;
    if (!scrubTimer.current) {
      scrubTimer.current = setTimeout(() => { scrubTimer.current = null; playback.seek(scrubTarget.current); }, 60);
    }
  }, [playback]);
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
    commit(updateItem(doc, itemId, trimPatch(base, edge, delta)), false);
  }, [commit, doc]);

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
      setSelectedId(result.id);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } else if (action === 'duplicate') {
      const result = duplicateItem(doc, selected.id);
      edit(result.doc);
      setSelectedId(result.id);
    } else if (action === 'delete') {
      edit(removeItem(doc, selected.id));
      setSelectedId(null);
      setNotice(selected.type === 'audio' ? 'Track removed from the reel. Undo to bring it back.' : '');
    } else if (action === 'replace' && selected.type === 'image') {
      void chooseBroll(selected.id);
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
      id: newId('text'), type: 'text', role: 'title', text: 'Your text', start, duration: Math.max(MIN_ITEM, Math.min(3, duration - start || 3)),
      fontId: 'inter', weight: 700, size: TEXT_SIZES.title.medium, color: theme.reelText.white, align: 'center', x: 50, y: 50, maxWidth: 90, animationIn: 'fade',
    };
    edit(addItem(doc, 'text', item));
    setSelectedId(item.id);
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

  const autoEdit = () => run('auto', async () => {
    if (!id || !doc) return;
    const meta = doc.meta!;
    const suggestion = await api.autoEdit(id, meta.look, meta.pacing);
    edit(setMeta(mainFromShotEdits(doc, suggestion.clip_order || [], suggestion.clip_edits || []), { look: suggestion.editing_style || meta.look }));
    setNotice(suggestion.summary || 'AI first cut is ready. Undo to go back to yours.');
    closeTool();
  });

  const beatSync = () => run('beats', async () => {
    if (!id || !doc) return;
    const music = (getTrack(doc, 'audio').items as AudioItem[]).find((item) => item.role === 'music');
    if (!music) return;
    const analysis = await api.analyzeMusicBeats(id);
    // Beat times are positions in the music file; move them to timeline time.
    const beats = (analysis.beat_times || []).map((beat: number) => beat - music.inPoint + music.start).filter((beat: number) => beat >= 0);
    const ends = syncClipEndsToBeats(main.map((item, index) => ({
      shotIndex: index, sourceDuration: item.sourceDuration || item.outPoint,
      edit: { included: true, trim_start_seconds: item.inPoint, trim_end_seconds: item.outPoint, playback_rate: item.speed },
    })), beats);
    if (!ends.size) throw new Error('Could not find safe beat-aligned cut points in this track.');
    let next = doc;
    ends.forEach((outPoint, index) => { next = updateItem(next, main[index].id, { outPoint } as Partial<VideoItem>); });
    edit(next);
    setNotice(`Cuts moved to the beat (about ${analysis.bpm} BPM). Undo if you prefer the old timing.`);
    closeTool();
  });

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
    playback.pause();
    setExportStage('Saving your edit…');
    await editor.save();
    await api.export(id, toExportPayload(doc, project, theme.reelText) as any, (status) => setExportStage(status));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    router.replace({ pathname: '/project/[id]/final', params: { id } });
  }).finally(() => setExportStage(''));

  // ------------------------------------------------------------ drawers

  const renderTool = () => {
    if (!doc || !tool) return null;
    const meta = doc.meta!;
    const audio = getTrack(doc, 'audio').items as AudioItem[];
    const music = audio.find((item) => item.role === 'music') || null;
    const voice = audio.find((item) => item.role === 'voiceover') || null;
    switch (tool) {
      case 'speed': return selected?.type === 'video' ? <SpeedTool item={selected} onSpeed={(speed) => edit(setSpeed(doc, selected.id, speed))} /> : null;
      case 'volume': return selected && (selected.type === 'video' || selected.type === 'audio') ? (
        <VolumeTool item={selected} onStart={checkpoint} onVolume={(volume) => commit(setVolume(doc, selected.id, volume), false)}
          masterVolume={meta.clipVolume} onMaster={(clipVolume) => commit(setMeta(doc, { clipVolume }), false)} />
      ) : null;
      case 'filter': return selected?.type === 'video' ? (
        <FilterTool item={selected} onStart={checkpoint} retaking={busy === 'retake'} onRetake={() => void retake()}
          preview={Platform.OS === 'web' ? 'full' : 'approximate'}
          onFilter={(presetId) => edit(updateItem(doc, selected.id, { filter: presetId === 'original' ? undefined : { presetId, intensity: 1 } } as Partial<VideoItem>))}
          onBrightness={(brightness) => commit(updateItem(doc, selected.id, { brightness } as Partial<VideoItem>), false)} />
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
        <TextTool item={selected} fontsLoaded={fontsLoaded} onStart={checkpoint}
          onChange={(patch, history = true) => commit(updateItem(doc, selected.id, patch), history)} />
      ) : null;
      case 'text': return <TextAddTool onAdd={addText} />;
      case 'captions': return <CaptionsTool count={captions.length} available={captionCandidates.length} onAdd={addCaptions} onRemove={removeCaptions} />;
      case 'broll': return (
        <BrollTool selected={selected?.type === 'image' ? selected : null} busy={busy === 'broll'} onAdd={() => void chooseBroll()}
          onFrame={(frame) => selected && edit(updateItem(doc, selected.id, { frame } as Partial<ImageItem>))} />
      );
      case 'audio': return (
        <AudioTool music={music} busy={busy === 'music'} beatSyncing={busy === 'beats'} onChoose={() => void chooseMusic()} onBeatSync={() => void beatSync()}
          onSelectMusic={() => { if (music) { setSelectedId(music.id); setTool('volume'); } }} />
      );
      case 'voice': return (
        <VoiceTool voice={voice} recording={recording} busy={busy === 'voice' && !recording} onRecord={() => void toggleRecording()}
          onImport={() => void chooseVoiceover()} onSelectVoice={() => { if (voice) { setSelectedId(voice.id); setTool('volume'); } }} />
      );
      case 'looks': return (
        <LooksTool meta={meta} autoEditing={busy === 'auto'} error={toolError} onAutoEdit={() => void autoEdit()}
          onLook={(look) => edit(setMeta(doc, { look }))} onPacing={(pacing) => edit(setMeta(doc, { pacing }))} />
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
          title={project?.title || 'Edit your reel'} saveState={editor.saveState} onBack={() => router.back()}
          onExport={() => void exportReel()} exporting={busy === 'export'} exportLabel={busy === 'export' ? 'Exporting' : 'Export'}
        />
      </SafeAreaView>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.stageArea} onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          if (Math.abs(width - stageSize.width) > 1 || Math.abs(height - stageSize.height) > 1) setStageSize({ width, height });
        }}>
          {doc && stageSize.height > 0 ? (
            <PreviewStage
              doc={doc} width={stageSize.width} height={stageSize.height} player={playback.player} activeItem={activeItem}
              clipFor={clipFor} time={playback.time} playing={playback.playing} fontsLoaded={fontsLoaded} selectedId={selectedId}
              onSelect={(itemId) => { select(itemId); setTool('editText'); }}
              onMoveStart={() => { playback.pause(); checkpoint(); }}
              onMoveText={(itemId, x, y) => commit(updateItem(doc, itemId, { x, y } as Partial<TextItem>), false)}
              onTogglePlay={playback.toggle}
            />
          ) : null}
          {exportStage ? <View style={styles.stagePill}><Text style={styles.stagePillText}>{exportStage}</Text></View> : null}
        </View>
        {editor.error ? <ErrorText>{editor.error}</ErrorText> : null}
        {toolError && tool !== 'looks' ? <ErrorText>{toolError}</ErrorText> : null}
        {notice && !toolError ? <Text style={styles.notice} numberOfLines={2}>{notice}</Text> : null}
        <TransportBar
          playing={playback.playing} time={playback.time} duration={duration} onToggle={playback.toggle}
          zoom={zoom} onZoom={(value) => setZoom(clampZoom(value))}
          canUndo={editor.canUndo} canRedo={editor.canRedo}
          onUndo={() => { playback.pause(); editor.undo(); Haptics.selectionAsync().catch(() => {}); }}
          onRedo={() => { playback.pause(); editor.redo(); Haptics.selectionAsync().catch(() => {}); }}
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
                  onLaneTap={onLaneTap} onAddClip={() => openTool('addClip')}
                  thumbnailFor={(item) => clipFor(item)?.frame_url}
                />
              ) : <View style={styles.timelinePlaceholder}><Text style={type.label}>Loading your clips…</Text></View>}
              {selected ? (
                <ActionBar item={selected} hint={selectionHint} onAction={onAction} onClose={() => select(null)} />
              ) : (
                <ToolBar onOpen={(name) => (name === 'text' ? addText() : openTool(name))} />
              )}
            </>
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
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
