// "I already have clips": choose videos from the phone, upload them, then the editor
// opens and "Edit for me" starts by itself.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { Image as ExpoImage } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';

import { track } from '@/src/analytics';
import { api } from '@/src/api';
import { sampleClip } from '@/src/camera/clipFrames';
import { rememberFrames } from '@/src/editor/clipFramesCache';
import { useT } from '@/src/i18n';
import { theme, type } from '@/src/theme';
import { useGoBack } from '@/src/useGoBack';

const MAX_CLIPS = 20;
const MAX_MB = 500;

type Frame = { time: number; image: string };
type Picked = { key: string; uri: string; file?: Blob; mimeType?: string; seconds: number; sizeMb: number; thumb?: string; frames?: Frame[] };

export default function UploadScreen() {
  const t = useT();
  const tOr = (key: string, fallback: string) => { const value = t(key); return value && value !== key ? value : fallback; };
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack({ pathname: '/project/[id]', params: { id: id || '' } });
  const [clips, setClips] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');

  const choose = async () => {
    setError('');
    const room = MAX_CLIPS - clips.length;
    if (room <= 0) { setError(tOr('upload_too_many', 'Pick up to 20 clips.')); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'], allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true, quality: 1,
    });
    if (result.canceled) return;
    const picked: Picked[] = [];
    for (const asset of result.assets.slice(0, room)) {
      const sizeMb = (asset.fileSize || (asset.file as Blob | undefined)?.size || 0) / (1024 * 1024);
      if (sizeMb > MAX_MB) { setError(tOr('upload_too_big', 'This video is too big (over 500 MB). Trim it first.')); continue; }
      picked.push({
        key: `${asset.assetId || asset.uri}-${Math.random().toString(36).slice(2, 6)}`, uri: asset.uri,
        file: (asset.file as Blob | undefined) || undefined, mimeType: asset.mimeType || undefined,
        // The picker reports seconds on the web and milliseconds on phones.
        seconds: asset.duration ? (Platform.OS === 'web' ? asset.duration : asset.duration / 1000) : 0, sizeMb,
      });
    }
    setClips((current) => [...current, ...picked]);
    // Thumbnails (and the AI's frames) come from the clip itself, one by one.
    for (const clip of picked) {
      sampleClip({ uri: clip.uri, blob: clip.file }, clip.seconds || 5)
        .then((sampled) => {
          const frames = sampled.reviewFrames.map((image, at) => ({ time: sampled.frames[at]?.time ?? 0, image }));
          const thumb = frames[Math.floor(frames.length / 2)]?.image;
          setClips((current) => current.map((item) => (item.key === clip.key
            ? { ...item, frames, thumb: thumb ? `data:image/jpeg;base64,${thumb}` : undefined, seconds: item.seconds || sampled.durationSeconds } : item)));
        })
        .catch(() => {});
    }
  };

  const start = async () => {
    if (!id || !clips.length) return;
    setBusy(true);
    setError('');
    track('upload_clips_started', { clips: clips.length });
    let failed = 0;
    try {
      // One planned "shot" per clip, so the rest of the app (project page, retakes) works as usual.
      await api.updateStoryboard(id, clips.map((_clip, index) => ({
        title: `Clip ${index + 1}`, description: 'Uploaded clip', purpose: '', status: 'pending',
      })));
      for (const [index, clip] of clips.entries()) {
        setProgress({ done: index + 1, total: clips.length });
        try {
          // The frames read for the thumbnail are reused; a clip is only read again if that has not finished.
          let frames = clip.frames || [];
          let seconds = clip.seconds;
          if (!frames.length) {
            const sampled = await sampleClip({ uri: clip.uri, blob: clip.file }, clip.seconds || 5).catch(() => null);
            frames = sampled ? sampled.reviewFrames.map((image, at) => ({ time: sampled.frames[at]?.time ?? 0, image })) : [];
            seconds = seconds || sampled?.durationSeconds || 0;
          }
          seconds = Math.max(0.5, seconds || 5);
          const poster = frames[Math.floor(frames.length / 2)]?.image || '';
          await api.saveClip(id, index, poster, seconds, { uri: clip.uri, blob: clip.file, mimeType: clip.mimeType });
          rememberFrames(id, index, frames);
        } catch (uploadError) {
          console.warn('Clip upload failed:', uploadError);
          failed += 1;
        }
      }
      if (failed === clips.length) throw new Error(tOr('upload_failed', 'Some clips could not be uploaded. Try again.'));
      track('upload_clips_done', { clips: clips.length, failed });
      router.replace({ pathname: '/project/[id]/export', params: { id, auto: '1' } });
    } catch (startError: any) {
      setError(startError?.message || tOr('upload_failed', 'Some clips could not be uploaded. Try again.'));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const remove = (key: string) => setClips((current) => current.filter((item) => item.key !== key));

  return (
    <View style={styles.root} testID="upload-screen">
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back" disabled={busy}>
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title}>{tOr('upload_title', 'Your clips')}</Text>
          <View style={{ width: 26 }} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.hint}>{tOr('upload_hint', 'Pick up to 20 videos. AI finds the best moments and edits them into a reel.')}</Text>
          <View style={styles.grid}>
            {clips.map((clip, index) => (
              <View key={clip.key} style={styles.tile}>
                {clip.thumb ? <ExpoImage source={{ uri: clip.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  : <ActivityIndicator color={theme.color.onSurface3} />}
                <Text style={styles.tileIndex}>{index + 1}</Text>
                {clip.seconds ? <Text style={styles.tileTime}>{`${clip.seconds.toFixed(1)} s`}</Text> : null}
                {!busy ? (
                  <Pressable onPress={() => remove(clip.key)} style={styles.tileRemove} hitSlop={8}
                    accessibilityRole="button" accessibilityLabel={`${tOr('upload_remove', 'Remove')} ${index + 1}`}>
                    <Ionicons name="close" size={14} color={theme.color.white} />
                  </Pressable>
                ) : null}
              </View>
            ))}
            {clips.length < MAX_CLIPS && !busy ? (
              <Pressable onPress={() => void choose()} style={[styles.tile, styles.addTile]} accessibilityRole="button"
                accessibilityLabel={clips.length ? tOr('upload_add_more', 'Add more') : tOr('upload_add', 'Choose videos')} testID="upload-choose">
                <Ionicons name="add" size={28} color={theme.color.brand} />
                <Text style={styles.addText}>{clips.length ? tOr('upload_add_more', 'Add more') : tOr('upload_add', 'Choose videos')}</Text>
              </Pressable>
            ) : null}
          </View>
          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        </ScrollView>
        <View style={styles.footer}>
          <Pressable style={[styles.primary, (!clips.length || busy) && styles.disabled]} onPress={() => void start()}
            disabled={!clips.length || busy} accessibilityRole="button" testID="upload-start">
            {busy ? <ActivityIndicator color={theme.color.white} /> : <Ionicons name="sparkles" size={18} color={theme.color.white} />}
            <Text style={styles.primaryText}>
              {progress
                ? tOr('upload_progress', 'Uploading {done} of {total}…').replace('{done}', String(progress.done)).replace('{total}', String(progress.total))
                : tOr('upload_start', 'Upload and edit for me')}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.md, height: 52 },
  title: { ...type.heading },
  body: { padding: theme.space.lg, gap: theme.space.md },
  hint: { ...type.label, color: theme.color.onSurface2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm },
  tile: {
    width: '31%', aspectRatio: 9 / 16, borderRadius: theme.radius.md, overflow: 'hidden', backgroundColor: theme.color.surface2,
    alignItems: 'center', justifyContent: 'center',
  },
  tileIndex: { ...type.labelStrong, position: 'absolute', top: 6, left: 8, color: theme.color.white },
  tileTime: { ...type.label, position: 'absolute', bottom: 6, left: 8, color: theme.color.white },
  tileRemove: {
    position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: theme.color.scrim,
    alignItems: 'center', justifyContent: 'center',
  },
  addTile: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: theme.color.borderStrong, gap: 6 },
  addText: { ...type.labelStrong, color: theme.color.brand, textAlign: 'center' },
  error: { ...type.label, color: theme.color.error },
  footer: { padding: theme.space.lg },
  primary: {
    height: 54, borderRadius: theme.radius.pill, backgroundColor: theme.color.brand, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: theme.space.sm,
  },
  primaryText: { ...type.labelStrong, color: theme.color.white },
  disabled: { opacity: 0.5 },
});
