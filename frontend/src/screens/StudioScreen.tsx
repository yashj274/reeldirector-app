// AI Studio (admin only): the reference library the AI director learns from.
// Add proven reels (link + notes, or frames from a video file), import from Pexels or
// the connected Instagram creator account (official APIs), browse and switch
// references on/off, and chat with the Studio about what the library has learned.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { labelFor } from '@/src/i18n';
import { useGoBack } from '@/src/useGoBack';
import { SkeletonRows } from '@/src/Skeleton';
import { extractFrames, pickVideoFile } from '@/src/videoFrames';

type Tab = 'library' | 'add' | 'chat';
type ChatTurn = { role: 'user' | 'assistant'; content: string };

const CATEGORIES = ['', 'wedding', 'travel', 'food', 'cafe', 'restaurant', 'fashion', 'gym', 'product', 'real_estate',
  'event', 'business', 'lifestyle', 'daily_vlog', 'documentary', 'social_media', 'cinematic'];

const SETUP_SQL_HINT = 'Run supabase/reel_references.sql once in Supabase → SQL Editor, then reload.';

export default function StudioScreen() {
  const goBack = useGoBack('/admin');
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>('library');
  const [overview, setOverview] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const refresh = useCallback(async (category = filter) => {
    setLoading(true);
    setError('');
    try {
      const [ov, list] = await Promise.all([api.studioOverview(), api.studioReferences(category)]);
      setOverview(ov);
      setItems(list.items || []);
    } catch (cause: any) {
      setError(cause?.message || 'Could not load the library.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  const [accessError, setAccessError] = useState(false);
  const [slow, setSlow] = useState(false);
  const checkAccess = useCallback(() => {
    setAccessError(false);
    setSlow(false);
    setAllowed(null);
    // A sleeping free-tier server can hold the first request for a long time:
    // say so after a few seconds and give up (with a retry) after 60s.
    const slowTimer = setTimeout(() => setSlow(true), 5000);
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 60000));
    Promise.race([api.adminAccess(), timeout]).then((me: any) => {
      setAllowed(!!me?.is_admin);
      if (me?.is_admin) void refresh('');
    }).catch(() => setAccessError(true)).finally(() => clearTimeout(slowTimer));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { checkAccess(); }, [checkAccess]);

  const toggleActive = async (ref: any) => {
    setItems((list) => list.map((item) => item.id === ref.id ? { ...item, active: !ref.active } : item));
    try { await api.studioUpdateReference(ref.id, { active: !ref.active }); }
    catch (cause: any) {
      setItems((list) => list.map((item) => item.id === ref.id ? { ...item, active: ref.active } : item));
      setError(cause?.message || 'Could not update this reference.');
    }
  };
  const remove = async (ref: any) => {
    try {
      await api.studioDeleteReference(ref.id);
      setItems((list) => list.filter((item) => item.id !== ref.id));
    } catch (cause: any) { setError(cause?.message || 'Could not delete this reference.'); }
  };

  if (accessError) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.muted}>The server did not answer. It may still be waking up.</Text>
        <Pressable onPress={checkAccess} style={styles.primary} testID="studio-retry"><Text style={styles.primaryText}>Try again</Text></Pressable>
      </View>
    );
  }
  if (allowed === null) {
    return (
      <View style={styles.root}>
        <SkeletonRows count={4} />
        {slow && <Text style={[styles.muted, { textAlign: 'center' }]}>Waking up the server… this can take up to a minute.</Text>}
      </View>
    );
  }
  if (!allowed) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.muted}>The AI Studio is for admins only.</Text>
        <Pressable onPress={goBack} style={styles.linkBtn}><Text style={styles.link}>Go back</Text></Pressable>
      </View>
    );
  }

  const summary = overview?.summary;
  return (
    <View style={styles.root} testID="studio-screen">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back" testID="studio-back">
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.hdrTitle}>AI Studio</Text>
          <Pressable onPress={() => void refresh()} accessibilityRole="button" accessibilityLabel="Refresh">
            <Ionicons name="refresh" size={20} color={theme.color.onSurface2} />
          </Pressable>
        </View>

        <View style={styles.stats}>
          <Stat label="References" value={summary?.total ?? '–'} />
          <Stat label="Active" value={summary?.active ?? '–'} />
          <Stat label="Used in plans" value={summary?.uses ?? '–'} />
          <Stat label="Projects (7d)" value={overview?.projects_active_7d ?? '–'} />
        </View>
        {overview && overview.table_ready === false && (
          <View style={styles.warn}><Ionicons name="warning-outline" size={16} color={theme.color.warning} /><Text style={styles.warnText}>{SETUP_SQL_HINT}</Text></View>
        )}

        <View style={styles.tabs}>
          {(['library', 'add', 'chat'] as Tab[]).map((item) => (
            <Pressable key={item} onPress={() => setTab(item)} style={[styles.tab, tab === item && styles.tabOn]}
              accessibilityRole="button" accessibilityState={{ selected: tab === item }} testID={`studio-tab-${item}`}>
              <Text style={[styles.tabText, tab === item && styles.tabTextOn]}>{item === 'library' ? 'Library' : item === 'add' ? 'Teach' : 'Ask Studio'}</Text>
            </Pressable>
          ))}
        </View>
        {!!error && <Text style={styles.error}>{error}</Text>}

        {tab === 'library' && (
          <ScrollView contentContainerStyle={styles.body}>
            {!!summary?.builtin && (
              <Text style={styles.muted} testID="studio-builtin-count">
                {`Plus ${summary.builtin} built-in pro patterns (all categories), always used by the director.`}
              </Text>
            )}
            {!!summary?.by_category && Object.keys(summary.by_category).length > 0 && (
              <Text style={styles.muted}>
                {Object.entries(summary.by_category).map(([k, v]) => `${labelFor('shoot_type', k)} ${v}`).join(' · ')}
              </Text>
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {CATEGORIES.map((category) => (
                <Pressable key={category || 'all'} onPress={() => { setFilter(category); void refresh(category); }}
                  style={[styles.chip, filter === category && styles.chipOn]}>
                  <Text style={[styles.chipText, filter === category && styles.chipTextOn]}>{category ? labelFor('shoot_type', category) : 'All'}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {loading ? <SkeletonRows count={4} /> : items.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="library-outline" size={40} color={theme.color.onSurface3} />
                <Text style={styles.emptyTitle}>Nothing learned yet</Text>
                <Text style={styles.muted}>Teach the Studio a few great reels per category. The AI director uses the closest 3 when it plans a storyboard.</Text>
                <Pressable onPress={() => setTab('add')} style={styles.primary}><Text style={styles.primaryText}>Teach a reel</Text></Pressable>
              </View>
            ) : items.map((ref) => {
              const b = ref.breakdown || {};
              const open = expanded === ref.id;
              return (
                <Pressable key={ref.id} onPress={() => setExpanded(open ? null : ref.id)} style={[styles.ref, !ref.active && { opacity: 0.55 }]}
                  testID={`studio-ref-${ref.id}`}>
                  <View style={styles.refHead}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.refMeta}>{labelFor('shoot_type', ref.category).toUpperCase()} · {ref.style} · {ref.source}</Text>
                      <Text style={styles.refTitle} numberOfLines={open ? undefined : 1}>{ref.title}</Text>
                      <Text style={styles.muted}>{ref.shot_count} shots · {Number(ref.duration_seconds || 0)}s · used {ref.uses || 0}×</Text>
                    </View>
                    <Pressable onPress={() => void toggleActive(ref)} accessibilityRole="switch" accessibilityState={{ checked: !!ref.active }}
                      accessibilityLabel={ref.active ? 'Turn off' : 'Turn on'} style={[styles.toggle, ref.active && styles.toggleOn]}>
                      <View style={[styles.knob, ref.active && styles.knobOn]} />
                    </Pressable>
                  </View>
                  <Text style={styles.refWhy} numberOfLines={open ? undefined : 2}>{b.why_it_works}</Text>
                  {open && (
                    <View style={{ marginTop: 8, gap: 6 }}>
                      {!!b.hook && <Text style={styles.refLine}><Text style={styles.bold}>Hook </Text>{b.hook}</Text>}
                      {!!b.pacing && <Text style={styles.refLine}><Text style={styles.bold}>Pacing </Text>{b.pacing}</Text>}
                      {!!b.music && <Text style={styles.refLine}><Text style={styles.bold}>Sound </Text>{b.music}</Text>}
                      {(b.shots || []).map((shot: any, index: number) => (
                        <Text key={index} style={styles.refShot}>{index + 1}. {shot.purpose} · {shot.movement} · {shot.duration_seconds}s — {shot.framing} {shot.note}</Text>
                      ))}
                      {!!ref.source_url && <Text style={styles.muted} numberOfLines={1}>{ref.source_url}</Text>}
                      <Pressable onPress={() => void remove(ref)} style={styles.deleteBtn}><Text style={styles.deleteText}>Delete reference</Text></Pressable>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {tab === 'add' && <TeachPanel sources={overview?.sources || {}} onAdded={() => { setTab('library'); void refresh(''); setFilter(''); }} />}
        {tab === 'chat' && <ChatPanel />}
      </SafeAreaView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: any }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{String(value)}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

// One search per category for "Fill every category": cinematic, vertical-friendly stock.
const PEXELS_PRESETS: [string, string][] = [
  ['wedding', 'wedding details cinematic'], ['travel', 'travel landscape cinematic'], ['food', 'food cooking close up'],
  ['fashion', 'fashion model walking'], ['gym', 'gym workout slow motion'], ['product', 'product showcase studio'],
  ['real_estate', 'luxury interior home'], ['cafe', 'coffee latte art'], ['restaurant', 'restaurant chef plating'],
  ['event', 'party crowd concert'], ['lifestyle', 'morning routine aesthetic'], ['cinematic', 'cinematic moody silhouette'],
];

function TeachPanel({ sources, onAdded }: { sources: Record<string, boolean>; onAdded: () => void }) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [frames, setFrames] = useState<string[]>([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [igUser, setIgUser] = useState('');

  const pick = async () => {
    setMessage('');
    const file = await pickVideoFile();
    if (!file) return;
    setBusy('frames');
    try {
      const result = await extractFrames(file);
      setFrames(result.frames);
      setFileName(`${file.name} · ${result.duration.toFixed(1)}s · ${result.frames.length} frames`);
    } catch (cause: any) { setMessage(cause?.message || 'Could not read this video.'); }
    finally { setBusy(''); }
  };

  const save = async () => {
    setBusy('save');
    setMessage('');
    try {
      const ref = await api.studioAddReference({ title, category, source_url: url.trim(), notes, frames, source: frames.length ? 'upload' : 'curated' });
      setMessage(`Learned: ${ref.title}`);
      setTitle(''); setUrl(''); setNotes(''); setFrames([]); setFileName('');
      onAdded();
    } catch (cause: any) { setMessage(cause?.message || 'Could not add this reel.'); }
    finally { setBusy(''); }
  };

  const importFrom = async (kind: 'pexels' | 'instagram') => {
    setBusy(kind);
    setMessage('');
    try {
      const result = kind === 'pexels'
        ? await api.studioImportPexels(query.trim(), category)
        : await api.studioImportInstagram(igUser.trim(), category);
      setMessage(`Added ${result.added?.length || 0}, skipped ${result.skipped || 0}.`);
      if (result.added?.length) onAdded();
    } catch (cause: any) { setMessage(cause?.message || 'Import failed.'); }
    finally { setBusy(''); }
  };

  // Imports 3 clips for each category in turn; already-imported videos are skipped.
  const fillEveryCategory = async () => {
    setBusy('pexels-all');
    let added = 0;
    let skipped = 0;
    try {
      for (const [index, [preset, search]] of PEXELS_PRESETS.entries()) {
        setMessage(`Importing ${labelFor('shoot_type', preset)} (${index + 1} of ${PEXELS_PRESETS.length})…`);
        try {
          const result = await api.studioImportPexels(search, preset);
          added += result.added?.length || 0;
          skipped += result.skipped || 0;
        } catch (cause: any) {
          if (/503|limit/i.test(String(cause?.message))) throw cause;
          skipped += 1;
        }
      }
      setMessage(`Added ${added} references across ${PEXELS_PRESETS.length} categories, skipped ${skipped}.`);
    } catch (cause: any) {
      setMessage(`${cause?.message || 'Import stopped.'} Added ${added} before stopping.`);
    } finally {
      setBusy('');
      if (added) onAdded();
    }
  };

  const canSave = !busy && (frames.length > 0 || notes.trim().length >= 20);
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.section}>Teach a reel</Text>
        <Text style={styles.muted}>Use reels you made, or that the creator allowed you to use. The Studio stores a breakdown of the technique, not the video.</Text>
        <Field label="Category">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {CATEGORIES.map((item) => (
              <Pressable key={item || 'auto'} onPress={() => setCategory(item)} style={[styles.chip, category === item && styles.chipOn]}>
                <Text style={[styles.chipText, category === item && styles.chipTextOn]}>{item ? labelFor('shoot_type', item) : 'AI decides'}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Field>
        {Platform.OS === 'web' && (
          <Pressable onPress={() => void pick()} style={styles.upload} disabled={!!busy} testID="studio-pick-video">
            {busy === 'frames' ? <ActivityIndicator color={theme.color.brand} /> : <Ionicons name="film-outline" size={20} color={theme.color.brand} />}
            <Text style={styles.link}>{fileName || 'Choose a reel video (frames are read on this device)'}</Text>
          </Pressable>
        )}
        <Field label="Link (optional)"><TextInput value={url} onChangeText={setUrl} placeholder="https://www.instagram.com/reel/…" placeholderTextColor={theme.color.onSurface3} style={styles.input} autoCapitalize="none" /></Field>
        <Field label="Name (optional)"><TextInput value={title} onChangeText={setTitle} placeholder="e.g. Cafe slow-reveal opening" placeholderTextColor={theme.color.onSurface3} style={styles.input} /></Field>
        <Field label={frames.length ? 'Notes (optional)' : 'What happens in the reel'}>
          <TextInput value={notes} onChangeText={setNotes} multiline textAlignVertical="top" maxLength={4000}
            placeholder="Shot by shot: opens on…, then…, cuts on the beat when…, ends with…" placeholderTextColor={theme.color.onSurface3}
            style={[styles.input, { height: 120, paddingTop: 12 }]} testID="studio-notes" />
        </Field>
        <Pressable onPress={() => void save()} disabled={!canSave} style={[styles.primary, !canSave && { opacity: 0.5 }]} testID="studio-save">
          {busy === 'save' ? <ActivityIndicator color={theme.color.white} /> : <Ionicons name="sparkles" size={18} color={theme.color.white} />}
          <Text style={styles.primaryText}>{busy === 'save' ? 'Breaking it down…' : 'Teach the Studio'}</Text>
        </Pressable>

        <Text style={[styles.section, { marginTop: 28 }]}>Import</Text>
        <View style={styles.importCard}>
          <Text style={styles.bold}>Pexels (free stock, official API)</Text>
          {sources.pexels ? (
            <View style={styles.row}>
              <TextInput value={query} onChangeText={setQuery} placeholder="e.g. latte art slow motion" placeholderTextColor={theme.color.onSurface3} style={[styles.input, { flex: 1 }]} />
              <Pressable onPress={() => void importFrom('pexels')} disabled={!!busy || query.trim().length < 2} style={[styles.smallBtn, (query.trim().length < 2 || !!busy) && { opacity: 0.5 }]}>
                {busy === 'pexels' ? <ActivityIndicator color={theme.color.white} size="small" /> : <Text style={styles.primaryText}>Import 3</Text>}
              </Pressable>
            </View>
          ) : null}
          {sources.pexels ? (
            <Pressable onPress={() => void fillEveryCategory()} disabled={!!busy} style={[styles.primary, !!busy && { opacity: 0.5 }]} testID="studio-pexels-all">
              {busy === 'pexels-all' ? <ActivityIndicator color={theme.color.white} size="small" /> : <Ionicons name="albums-outline" size={18} color={theme.color.white} />}
              <Text style={styles.primaryText}>Fill every category (3 each)</Text>
            </Pressable>
          ) : <Text style={styles.muted}>Not connected. Add PEXELS_API_KEY on Render (free at pexels.com/api).</Text>}
        </View>
        <View style={styles.importCard}>
          <Text style={styles.bold}>Instagram (your creator account, official Graph API)</Text>
          {sources.instagram ? (
            <View style={styles.row}>
              <TextInput value={igUser} onChangeText={setIgUser} placeholder="@pro_account (empty = your own reels)" placeholderTextColor={theme.color.onSurface3} style={[styles.input, { flex: 1 }]} autoCapitalize="none" />
              <Pressable onPress={() => void importFrom('instagram')} disabled={!!busy} style={[styles.smallBtn, !!busy && { opacity: 0.5 }]}>
                {busy === 'instagram' ? <ActivityIndicator color={theme.color.white} size="small" /> : <Text style={styles.primaryText}>Import 3</Text>}
              </Pressable>
            </View>
          ) : <Text style={styles.muted}>Not connected. Add INSTAGRAM_ACCESS_TOKEN and INSTAGRAM_USER_ID on Render.</Text>}
        </View>
        {!!message && <Text style={styles.message}>{message}</Text>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={{ marginTop: 14 }}><Text style={styles.label}>{label}</Text>{children}</View>;
}

function ChatPanel() {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const send = async (text = draft) => {
    const message = text.trim();
    if (!message || busy) return;
    const history = turns;
    setTurns([...history, { role: 'user', content: message }]);
    setDraft('');
    setBusy(true);
    try {
      const { reply } = await api.studioChat(message, history);
      setTurns((list) => [...list, { role: 'assistant', content: reply || '…' }]);
    } catch (cause: any) {
      setTurns((list) => [...list, { role: 'assistant', content: cause?.message || 'The Studio is busy. Try again.' }]);
    } finally { setBusy(false); }
  };
  const suggestions = ['Which categories need more references?', 'What do the best wedding hooks have in common?', 'How long are fast-paced reels on average?'];
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView ref={scroll} contentContainerStyle={styles.body} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
        {turns.length === 0 && (
          <View style={{ gap: 8 }}>
            <Text style={styles.muted}>Ask the Studio about what it has learned.</Text>
            {suggestions.map((item) => (
              <Pressable key={item} onPress={() => void send(item)} style={styles.suggestion}><Text style={styles.link}>{item}</Text></Pressable>
            ))}
          </View>
        )}
        {turns.map((turn, index) => (
          <View key={index} style={[styles.bubble, turn.role === 'user' ? styles.bubbleUser : styles.bubbleAi]}>
            <Text style={[styles.bubbleText, turn.role === 'user' && { color: theme.color.white }]}>{turn.content}</Text>
          </View>
        ))}
        {busy && <ActivityIndicator color={theme.color.brand} style={{ alignSelf: 'flex-start', marginTop: 8 }} />}
      </ScrollView>
      <View style={styles.composer}>
        <TextInput value={draft} onChangeText={setDraft} placeholder="Ask the Studio…" placeholderTextColor={theme.color.onSurface3}
          style={[styles.input, { flex: 1 }]} onSubmitEditing={() => void send()} returnKeyType="send" testID="studio-chat-input" />
        <Pressable onPress={() => void send()} disabled={busy || !draft.trim()} style={[styles.sendBtn, (busy || !draft.trim()) && { opacity: 0.5 }]}
          accessibilityRole="button" accessibilityLabel="Send">
          <Ionicons name="arrow-up" size={20} color={theme.color.white} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 },
  hdrTitle: { flex: 1, fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl },
  stats: { flexDirection: 'row', gap: 8, paddingHorizontal: 20 },
  stat: { flex: 1, padding: 10, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  statValue: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl },
  statLabel: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, marginTop: 2 },
  warn: { flexDirection: 'row', gap: 8, alignItems: 'center', marginHorizontal: 20, marginTop: 10, padding: 10, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.warning },
  warnText: { flex: 1, fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.sm },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginTop: 14 },
  tab: { flex: 1, height: 38, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  tabOn: { backgroundColor: theme.color.brandTint, borderColor: theme.color.brand },
  tabText: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.base },
  tabTextOn: { color: theme.color.brand },
  body: { padding: 20, paddingBottom: 60, gap: 10 },
  error: { fontFamily: theme.font.text, color: theme.color.error, paddingHorizontal: 20, marginTop: 8 },
  muted: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, lineHeight: 18 },
  chips: { gap: 6, paddingVertical: 4 },
  chip: { paddingHorizontal: 12, height: 32, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: theme.color.brandTint, borderColor: theme.color.brand },
  chipText: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.sm },
  chipTextOn: { color: theme.color.brand },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 30 },
  emptyTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl },
  ref: { padding: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  refHead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  refMeta: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, letterSpacing: 0.5 },
  refTitle: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.lg, marginTop: 3 },
  refWhy: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, lineHeight: 20, marginTop: 8 },
  refLine: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.sm, lineHeight: 18 },
  refShot: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, lineHeight: 18 },
  bold: { fontFamily: theme.font.textBold, color: theme.color.onSurface },
  toggle: { width: 44, height: 26, borderRadius: 13, backgroundColor: theme.color.surface3, padding: 3, justifyContent: 'center' },
  toggleOn: { backgroundColor: theme.color.brand },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: theme.color.white },
  knobOn: { alignSelf: 'flex-end' },
  deleteBtn: { alignSelf: 'flex-start', marginTop: 6, minHeight: 34, justifyContent: 'center' },
  deleteText: { fontFamily: theme.font.textBold, color: theme.color.error, fontSize: theme.size.sm },
  section: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl },
  label: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.sm, textTransform: 'uppercase', letterSpacing: 0.3, marginBottom: 6 },
  input: { minHeight: 46, paddingHorizontal: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.surface3, borderWidth: 1, borderColor: theme.color.border, color: theme.color.onSurface, fontFamily: theme.font.text, fontSize: theme.size.base },
  upload: { marginTop: 14, minHeight: 56, borderRadius: theme.radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.color.brand, backgroundColor: theme.color.brandTint, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  primary: { marginTop: 16, height: 52, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  primaryText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.base },
  importCard: { padding: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, gap: 8 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  smallBtn: { height: 46, paddingHorizontal: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  message: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base, marginTop: 8 },
  link: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  linkBtn: { marginTop: 12, minHeight: 40, justifyContent: 'center' },
  suggestion: { padding: 12, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border, backgroundColor: theme.color.surface2 },
  bubble: { maxWidth: '88%', padding: 12, borderRadius: theme.radius.md },
  bubbleUser: { alignSelf: 'flex-end', backgroundColor: theme.color.brand },
  bubbleAi: { alignSelf: 'flex-start', backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  bubbleText: { fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.base, lineHeight: 21 },
  composer: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: theme.color.border },
  sendBtn: { width: 46, height: 46, borderRadius: 23, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
});
