import Ionicons from '@expo/vector-icons/Ionicons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, libraryTrackUrl, type LibraryTrack } from '@/src/api';
import { theme, type } from '@/src/theme';

const minutes = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

/**
 * The music library: mood chips, then tracks with a play preview and "Use".
 * Built-in tracks are original music made for ReelDirector (free to use, no credit);
 * tracks the admin adds carry their own licence and credit.
 */
export function MusicLibrary({ onUse, usingId, currentId, onPreviewStart }: {
  onUse: (track: LibraryTrack) => void;
  /** The track being added right now (shows a spinner). */
  usingId?: string | null;
  /** The library track already on the reel, if any. */
  currentId?: string | null;
  /** Called when a preview starts, so the caller can pause its own playback. */
  onPreviewStart?: () => void;
}) {
  const [tracks, setTracks] = useState<LibraryTrack[] | null>(null);
  const [error, setError] = useState('');
  const [mood, setMood] = useState('All');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    let alive = true;
    api.musicLibrary()
      .then((result) => { if (alive) setTracks(result.tracks || []); })
      .catch((reason) => { if (alive) setError(reason?.message || 'Could not load the music library.'); });
    return () => { alive = false; };
  }, []);

  // Stop the preview when the panel closes.
  useEffect(() => () => { try { player.pause(); } catch { /* released */ } }, [player]);
  // The preview ended by itself.
  useEffect(() => { if (playingId && status.didJustFinish) setPlayingId(null); }, [status.didJustFinish, playingId]);

  const moods = useMemo(() => ['All', ...Array.from(new Set((tracks || []).map((track) => track.mood)))], [tracks]);
  const shown = (tracks || []).filter((track) => mood === 'All' || track.mood === mood);

  const toggle = (track: LibraryTrack) => {
    if (playingId === track.id) {
      player.pause();
      setPlayingId(null);
      return;
    }
    onPreviewStart?.();
    player.replace({ uri: libraryTrackUrl(track) });
    player.play();
    setPlayingId(track.id);
  };

  if (error) return <Text style={styles.error} accessibilityRole="alert">{error}</Text>;
  if (!tracks) return <ActivityIndicator color={theme.color.brand} style={styles.loading} />;
  return (
    <View testID="music-library">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.moods}>
        {moods.map((name) => (
          <Pressable key={name} onPress={() => setMood(name)} style={[styles.mood, mood === name && styles.moodOn]}
            accessibilityRole="tab" accessibilityState={{ selected: mood === name }} accessibilityLabel={`${name} music`}>
            <Text style={[styles.moodText, mood === name && styles.moodTextOn]}>{name}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {shown.map((track) => {
        const playing = playingId === track.id;
        const loading = playing && !status.playing && !status.isLoaded;
        const current = currentId === track.id;
        return (
          <View key={track.id} style={[styles.row, current && styles.rowOn]}>
            <Pressable onPress={() => toggle(track)} style={styles.play} accessibilityRole="button"
              accessibilityLabel={`${playing ? 'Stop' : 'Play'} ${track.title}`}>
              {loading ? <ActivityIndicator size="small" color={theme.color.onBrand} />
                : <Ionicons name={playing ? 'pause' : 'play'} size={16} color={theme.color.onBrand} />}
            </Pressable>
            <View style={styles.info}>
              <Text style={type.bodyStrong} numberOfLines={1}>{track.title}</Text>
              <Text style={type.label} numberOfLines={1}>
                {[track.mood, track.bpm ? `${Math.round(track.bpm)} BPM` : '', minutes(track.duration), track.credit].filter(Boolean).join(' · ')}
              </Text>
            </View>
            {current ? (
              <View style={styles.inUse}><Ionicons name="checkmark" size={14} color={theme.color.brand} /><Text style={styles.inUseText}>On reel</Text></View>
            ) : (
              <Pressable onPress={() => { player.pause(); setPlayingId(null); onUse(track); }} disabled={!!usingId}
                style={[styles.use, !!usingId && styles.disabled]} accessibilityRole="button" accessibilityLabel={`Use ${track.title}`}>
                {usingId === track.id ? <ActivityIndicator size="small" color={theme.color.brand} /> : <Text style={styles.useText}>Use</Text>}
              </Pressable>
            )}
          </View>
        );
      })}
      <Text style={styles.note}>Built-in tracks are original music made for ReelDirector: free to use in your reels, no credit needed.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { marginVertical: theme.space.lg },
  error: { ...type.label, color: theme.color.warning, marginVertical: theme.space.sm },
  moods: { gap: theme.space.xs, paddingBottom: theme.space.sm },
  mood: { paddingHorizontal: theme.space.md, height: 32, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2, justifyContent: 'center' },
  moodOn: { backgroundColor: theme.color.onSurface },
  moodText: { ...type.labelStrong, color: theme.color.onSurface2 },
  moodTextOn: { color: theme.color.surface },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: theme.space.sm, paddingVertical: theme.space.sm, paddingHorizontal: theme.space.xs,
    borderRadius: theme.radius.sm,
  },
  rowOn: { backgroundColor: theme.color.surface2 },
  play: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, minWidth: 0 },
  use: {
    minWidth: 64, height: 32, paddingHorizontal: theme.space.md, borderRadius: theme.radius.pill, borderWidth: 1,
    borderColor: theme.color.brand, alignItems: 'center', justifyContent: 'center',
  },
  useText: { ...type.labelStrong, color: theme.color.brand },
  disabled: { opacity: 0.5 },
  inUse: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: theme.space.sm },
  inUseText: { ...type.labelStrong, color: theme.color.brand },
  note: { ...type.label, color: theme.color.onSurface3, marginTop: theme.space.sm },
});
