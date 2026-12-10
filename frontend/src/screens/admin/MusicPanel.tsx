import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { api, type LibraryTrack } from '@/src/api';
import { theme, type } from '@/src/theme';

/**
 * Admin → Music: the library everyone picks from. Built-in tracks are listed; tracks you add
 * here need a licence that allows use in an app (e.g. CC0, or CC BY with the credit filled in).
 */
export function MusicPanel() {
  const [moods, setMoods] = useState<string[]>([]);
  const [tracks, setTracks] = useState<LibraryTrack[] | null>(null);
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [title, setTitle] = useState('');
  const [mood, setMood] = useState('');
  const [license, setLicense] = useState('');
  const [credit, setCredit] = useState('');
  const [bpm, setBpm] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.musicLibrary().then((result) => { setMoods(result.moods || []); setTracks(result.tracks || []); })
      .catch((reason) => setError(reason?.message || 'Could not load the library.'));
  }, []);
  useEffect(load, [load]);

  const pick = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, multiple: false });
    const asset = result.assets?.[0];
    if (result.canceled || !asset) return;
    if (asset.size && asset.size > 25 * 1024 * 1024) { setError('Choose an audio file under 25 MB.'); return; }
    setFile(asset);
    if (!title) setTitle(asset.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    setError('');
  };

  const add = async () => {
    if (!file || !title.trim() || !mood || !license.trim()) { setError('Choose a file, a title, a mood and its licence.'); return; }
    setBusy('add'); setError(''); setMessage('');
    try {
      await api.adminAddMusic({ uri: file.uri, name: file.name, mimeType: file.mimeType || undefined, file: file.file || undefined },
        { title: title.trim(), mood, license: license.trim(), credit: credit.trim(), bpm: Number(bpm) || 0 });
      setMessage(`Added "${title.trim()}" to the library.`);
      setFile(null); setTitle(''); setLicense(''); setCredit(''); setBpm('');
      load();
    } catch (reason: any) {
      setError(reason?.message || 'Could not add that track.');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (track: LibraryTrack) => {
    setBusy(track.id); setError(''); setMessage('');
    try {
      await api.adminRemoveMusic(track.id);
      setMessage(`Removed "${track.title}".`);
      load();
    } catch (reason: any) {
      setError(reason?.message || 'Could not remove that track.');
    } finally {
      setBusy(null);
    }
  };

  const builtin = (tracks || []).filter((track) => track.source === 'builtin');
  const custom = (tracks || []).filter((track) => track.source === 'custom');
  return (
    <View style={styles.wrap} testID="admin-music">
      <Text style={styles.heading}>Music library</Text>
      <Text style={styles.hint}>
        {`${builtin.length} built-in tracks (original, made for ReelDirector) and ${custom.length} you added. Everyone sees these in Audio → Music.`}
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Add a track</Text>
        <Text style={styles.hint}>Only add music whose licence allows use inside an app, for example CC0, or CC BY with the artist credited.</Text>
        <Pressable onPress={() => void pick()} style={styles.pick} accessibilityRole="button" accessibilityLabel="Choose an audio file">
          <Ionicons name="folder-open-outline" size={18} color={theme.color.brand} />
          <Text style={styles.pickText} numberOfLines={1}>{file ? file.name : 'Choose an audio file'}</Text>
        </Pressable>
        <TextInput value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor={theme.color.onSurface3} style={styles.input} accessibilityLabel="Title" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.moods}>
          {moods.map((name) => (
            <Pressable key={name} onPress={() => setMood(name)} style={[styles.mood, mood === name && styles.moodOn]}
              accessibilityRole="button" accessibilityState={{ selected: mood === name }} accessibilityLabel={`Mood ${name}`}>
              <Text style={[styles.moodText, mood === name && styles.moodTextOn]}>{name}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <TextInput value={license} onChangeText={setLicense} placeholder="Licence and source (e.g. CC0 from ...)" placeholderTextColor={theme.color.onSurface3}
          style={styles.input} accessibilityLabel="Licence and source" />
        <TextInput value={credit} onChangeText={setCredit} placeholder="Credit shown to users (if the licence needs one)" placeholderTextColor={theme.color.onSurface3}
          style={styles.input} accessibilityLabel="Credit" />
        <TextInput value={bpm} onChangeText={setBpm} placeholder="BPM (optional)" keyboardType="numeric" placeholderTextColor={theme.color.onSurface3}
          style={styles.input} accessibilityLabel="BPM" />
        <Pressable onPress={() => void add()} disabled={!!busy} style={[styles.add, !!busy && styles.disabled]} accessibilityRole="button" accessibilityLabel="Add to library">
          {busy === 'add' ? <ActivityIndicator color={theme.color.onBrand} /> : <Text style={styles.addText}>Add to library</Text>}
        </Pressable>
      </View>

      {message ? <Text style={styles.message}>{message}</Text> : null}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      {!tracks ? <ActivityIndicator color={theme.color.brand} /> : null}
      {custom.map((track) => (
        <View key={track.id} style={styles.row}>
          <View style={styles.info}>
            <Text style={type.bodyStrong} numberOfLines={1}>{track.title}</Text>
            <Text style={type.label} numberOfLines={2}>{[track.mood, track.license, track.credit].filter(Boolean).join(' · ')}</Text>
          </View>
          <Pressable onPress={() => void remove(track)} disabled={!!busy} accessibilityRole="button" accessibilityLabel={`Remove ${track.title}`} style={styles.remove}>
            {busy === track.id ? <ActivityIndicator size="small" color={theme.color.error} /> : <Ionicons name="trash-outline" size={18} color={theme.color.error} />}
          </Pressable>
        </View>
      ))}
      {builtin.map((track) => (
        <View key={track.id} style={styles.row}>
          <View style={styles.info}>
            <Text style={type.bodyStrong} numberOfLines={1}>{track.title}</Text>
            <Text style={type.label}>{`${track.mood} · ${Math.round(track.bpm)} BPM · built-in`}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space.sm },
  heading: { ...type.title, color: theme.color.onSurface },
  hint: { ...type.label, color: theme.color.onSurface3 },
  card: { padding: theme.space.md, gap: theme.space.sm, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  cardTitle: { ...type.bodyStrong, color: theme.color.onSurface },
  pick: { flexDirection: 'row', alignItems: 'center', gap: theme.space.sm, height: 44, paddingHorizontal: theme.space.md, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.color.brand },
  pickText: { ...type.labelStrong, color: theme.color.brand, flex: 1 },
  input: { height: 44, paddingHorizontal: theme.space.md, borderRadius: theme.radius.sm, backgroundColor: theme.color.surface, color: theme.color.onSurface, borderWidth: 1, borderColor: theme.color.border },
  moods: { gap: theme.space.xs },
  mood: { paddingHorizontal: theme.space.md, height: 32, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface, justifyContent: 'center' },
  moodOn: { backgroundColor: theme.color.onSurface },
  moodText: { ...type.labelStrong, color: theme.color.onSurface2 },
  moodTextOn: { color: theme.color.surface },
  add: { height: 44, borderRadius: theme.radius.pill, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  addText: { ...type.labelStrong, color: theme.color.onBrand },
  disabled: { opacity: 0.6 },
  message: { ...type.label, color: theme.color.success },
  error: { ...type.label, color: theme.color.error },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.space.sm, paddingVertical: theme.space.sm, borderBottomWidth: 1, borderBottomColor: theme.color.border },
  info: { flex: 1, minWidth: 0 },
  remove: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
