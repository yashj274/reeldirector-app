import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';

import { api, CreatorStyleProfile, getCreatorStyleProfile } from '@/src/api';
import { currentLanguage, getLanguage, speechLocale, useT } from '@/src/i18n';
import { theme, type } from '@/src/theme';
import { useGoBack } from '@/src/useGoBack';

const DEFAULT_TYPES = [
  'wedding', 'travel', 'food', 'fashion', 'gym', 'product', 'real_estate',
  'cafe', 'restaurant', 'event', 'documentary', 'business', 'lifestyle',
  'daily_vlog', 'social_media', 'cinematic',
];
const label = (id: string, t: (key: string) => string) => {
  const key = `shoot_type_${id}`;
  const translated = t(key);
  return translated === key ? id.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : translated;
};

type RecommendationState = 'idle' | 'waiting' | 'loading' | 'ready' | 'fallback';

const MOODS = ['Cinematic', 'Emotional', 'Energetic', 'Luxury', 'Minimal', 'Warm'];

/** Map a template's descriptive mood ("Adventure • Wide", "High Energy", "Clean • Premium") to one of MOODS. */
export function moodFromTemplate(value: string | undefined): string {
  const words = String(value || '').toLowerCase();
  const exact = MOODS.find((m) => words.split(/[^a-z]+/).includes(m.toLowerCase()));
  if (exact) return exact;
  if (/romantic|emotion|love/.test(words)) return 'Emotional';
  if (/adventure|energy|energetic|fast|hype|bold|action/.test(words)) return 'Energetic';
  if (/clean|minimal|simple/.test(words)) return 'Minimal';
  if (/premium|luxur|elegant|spacious/.test(words)) return 'Luxury';
  if (/warm|cosy|cozy|macro/.test(words)) return 'Warm';
  return 'Cinematic';
}
const STYLES = ['cinematic', 'fast_pace', 'minimal', 'editorial', 'luxury', 'action'];
const DURATIONS = [15, 20, 30, 45, 60];
const PLATFORMS = [
  { id: 'instagram_reel', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'youtube_shorts', label: 'YouTube' },
];

function inferDefaults(value: string) {
  const text = value.toLowerCase();
  const explicit = text.match(/\b(15|20|30|45|60)\s*-?\s*(?:s|sec|secs|second|seconds)\b/);
  const base = inferCategoryDefaults(text);
  return explicit ? { ...base, duration: Number(explicit[1]) } : base;
}

function inferCategoryDefaults(text: string) {
  if (/wedding|mehndi|haldi|engagement|anniversary|ceremony|bride|groom/.test(text)) return { category: 'wedding', mood: 'Emotional', duration: 45, style: 'cinematic', specific: true };
  if (/travel|trip|holiday|vacation|journey|mountain|beach/.test(text)) return { category: 'travel', mood: 'Cinematic', duration: 30, style: 'cinematic', specific: true };
  if (/\bcaf[eé]s?\b|coffee|barista|latte|espresso|bakery|pastr/.test(text)) return { category: 'cafe', mood: 'Warm', duration: 20, style: 'minimal', specific: true };
  if (/restaurant|dining|chef|menu|bistro/.test(text)) return { category: 'restaurant', mood: 'Warm', duration: 20, style: 'cinematic', specific: true };
  if (/food|recipe|dish|cook/.test(text)) return { category: 'food', mood: 'Warm', duration: 20, style: 'minimal', specific: true };
  if (/fashion|outfit|clothes|lookbook|makeup|beauty/.test(text)) return { category: 'fashion', mood: 'Minimal', duration: 20, style: 'editorial', specific: true };
  if (/gym|fitness|workout|training|exercise/.test(text)) return { category: 'gym', mood: 'Energetic', duration: 20, style: 'action', specific: true };
  if (/house|home|property|apartment|room|hotel|interior/.test(text)) return { category: 'real_estate', mood: 'Luxury', duration: 45, style: 'luxury', specific: true };
  if (/product|shop|launch|brand|business|sell|sale/.test(text)) return { category: 'product', mood: 'Minimal', duration: 15, style: 'minimal', specific: true };
  if (/birthday|party|concert|festival|event|graduation/.test(text)) return { category: 'event', mood: 'Energetic', duration: 30, style: 'cinematic', specific: true };
  return { category: 'social_media', mood: 'Cinematic', duration: 30, style: 'cinematic', specific: false };
}

const EXAMPLES = [
  { id: 'cafe', labelKey: 'example_cafe', textKey: 'example_cafe_text' },
  { id: 'wedding', labelKey: 'example_wedding', textKey: 'example_wedding_text' },
  { id: 'product', labelKey: 'example_product', textKey: 'example_product_text' },
  { id: 'gym', labelKey: 'example_gym', textKey: 'example_gym_text' },
];

/** A short project name from the description, used when the name is left empty. */
function titleFromPurpose(purpose: string) {
  const first = purpose.trim().split(/[.!?:\n]/)[0]
    .replace(/^(a|an|the)\s+/i, '')
    .replace(/^\d+[-\s]?(second|sec|s|minute|min)s?\s+/i, '')
    .replace(/^(short|quick|fast|cinematic)\s+/i, '')
    .replace(/^(instagram\s+)?(reel|video|clip)\s+(for|of|about|showing)\s+(our|my|the|a)?\s*/i, '')
    .trim();
  const words = first.split(/\s+/).filter(Boolean);
  let out = '';
  for (const word of words) {
    if ((out + ' ' + word).trim().length > 40) break;
    out = (out + ' ' + word).trim();
  }
  out = out || 'My reel';
  return out.charAt(0).toUpperCase() + out.slice(1);
}

type SpeechRecognitionLike = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: any) => void) | null; onend: (() => void) | null; onerror: (() => void) | null;
  start: () => void; stop: () => void;
};
function speechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export default function NewProject() {
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/dashboard');
  const t = useT();
  const params = useLocalSearchParams<{ template?: string; mood?: string; style?: string; duration?: string; mode?: string }>();
  // Film with the AI director, or upload clips already filmed and let AI edit them.
  const [mode, setMode] = useState<'shoot' | 'upload'>(params.mode === 'upload' ? 'upload' : 'shoot');

  const [title, setTitle] = useState('');
  const [types, setTypes] = useState<string[]>(DEFAULT_TYPES);
  const [shootType, setShootType] = useState<string>(params.template || 'social_media');
  const [mood, setMood] = useState<string>(moodFromTemplate(params.mood));
  const [duration, setDuration] = useState<number>(params.duration ? parseInt(params.duration) : 30);
  const [durationMode, setDurationMode] = useState<'auto' | 'manual'>(params.duration ? 'manual' : 'auto');
  const [style, setStyle] = useState<string>((params.style as string) || 'cinematic');
  const [platform, setPlatform] = useState<string>('instagram_reel');
  const [audience, setAudience] = useState('');
  const [purpose, setPurpose] = useState('');
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState('');
  const [creatorProfile, setCreatorProfile] = useState<CreatorStyleProfile | null>(null);
  const [useMyStyle, setUseMyStyle] = useState(false);
  const [moreOptions, setMoreOptions] = useState(false);
  const [choicesTouched, setChoicesTouched] = useState(false);
  const [recommendationState, setRecommendationStateRaw] = useState<RecommendationState>('idle');
  const recommendationStateRef = useRef<RecommendationState>('idle');
  // The effect below runs on every keystroke. Calling a state setter there, even
  // with an unchanged value, queues a synchronous re-render per keystroke; when
  // keys arrive faster than React can commit (fast typing on web), those pile up
  // into "Maximum update depth exceeded" and the keystroke that threw is lost.
  // Only set state when the value really changes.
  const setRecommendationState = useCallback((next: RecommendationState) => {
    if (recommendationStateRef.current === next) return;
    recommendationStateRef.current = next;
    setRecommendationStateRaw(next);
  }, []);
  const recommendationSequence = useRef(0);
  const choicesTouchedRef = useRef(choicesTouched);
  const useMyStyleRef = useRef(useMyStyle);
  choicesTouchedRef.current = choicesTouched;
  useMyStyleRef.current = useMyStyle;
  const latestText = useRef({ title, purpose });
  latestText.current = { title, purpose };

  const [customize, setCustomize] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceSupported = useMemo(() => !!speechRecognitionCtor(), []);
  useEffect(() => () => { recognitionRef.current?.stop(); }, []);

  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');

  const canSubmit = useMemo(() => purpose.trim().length >= 10, [purpose]);

  useEffect(() => {
    void api.warmBackend();
    void getCreatorStyleProfile().then((profile) => {
      setCreatorProfile(profile);
      if (!params.template && (profile.project_count > 0 || profile.has_preferences)) {
        setMood(profile.mood);
        setDuration(profile.duration_seconds);
        setStyle(profile.style);
      }
    }).catch(() => {});
  }, [params.template]);

  const recommendationsEnabled = !params.template && !choicesTouched && !useMyStyle && purpose.trim().length >= 10;
  useEffect(() => {
    const sequence = ++recommendationSequence.current;
    if (!recommendationsEnabled) {
      setRecommendationState('idle');
      return;
    }
    setRecommendationState('waiting');
    const stale = () => sequence !== recommendationSequence.current || choicesTouchedRef.current || useMyStyleRef.current;
    const timer = setTimeout(() => {
      const { title: currentTitle, purpose: currentPurpose } = latestText.current;
      setRecommendationState('loading');
      void getLanguage()
        .then((language) => api.recommendProjectSettings(currentTitle.trim(), currentPurpose.trim(), language))
        .then((result) => {
          if (stale()) return;
          if (!DEFAULT_TYPES.includes(result.shoot_type) || !STYLES.includes(result.style) || !MOODS.includes(result.mood)) {
            throw new Error('Unsupported AI recommendation');
          }
          setShootType(result.shoot_type);
          setStyle(result.style);
          setMood(result.mood);
          setRecommendationState('ready');
        })
        .catch(() => {
          if (stale()) return;
          const suggestion = inferDefaults(`${currentTitle} ${currentPurpose}`);
          setShootType(suggestion.category);
          setStyle(suggestion.style);
          setMood(suggestion.mood);
          setRecommendationState('fallback');
        });
    }, 650);
    return () => clearTimeout(timer);
  }, [title, purpose, recommendationsEnabled, setRecommendationState]);

  const createErrorRef = useRef('');
  createErrorRef.current = createError;
  const onPurposeChange = useCallback((value: string) => {
    setPurpose(value);
    if (createErrorRef.current) setCreateError('');
  }, []);

  const toggleVoice = () => {
    if (listening) { recognitionRef.current?.stop(); return; }
    const Ctor = speechRecognitionCtor();
    if (!Ctor) return;
    try {
      const recognition = new Ctor();
      // Voice typing follows the app language (Hinglish: Indian English, which handles Hindi words mixed in).
      recognition.lang = speechLocale(currentLanguage(), typeof navigator !== 'undefined' ? navigator.language : undefined);
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onresult = (event: any) => {
        let spoken = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          if (event.results[i].isFinal) spoken += event.results[i][0].transcript;
        }
        spoken = spoken.trim();
        if (!spoken) return;
        const current = latestText.current.purpose.trim();
        onPurposeChange(`${current ? `${current} ` : ''}${spoken}`.slice(0, 500));
      };
      recognition.onend = () => { setListening(false); recognitionRef.current = null; };
      recognition.onerror = () => { setListening(false); recognitionRef.current = null; };
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  // A label from the dictionary, or a readable fallback when the key is missing (AI or template values).
  const tOr = (key: string, fallback: string) => { const value = t(key); return value && value !== key ? value : fallback; };
  // A length written in the description ("a 20-second reel") is what the plan uses, so show it.
  const statedLength = /\b(15|20|30|45|60)\s*-?\s*(?:s|sec|secs|second|seconds)\b/i.test(purpose);
  const durationLabel = durationMode === 'auto' && !statedLength ? t('ai_length') : `${duration}s`;
  const platformLabel = PLATFORMS.find((p) => p.id === platform)?.label || platform;
  const aiThinking = recommendationState === 'waiting' || recommendationState === 'loading';
  const pickedTitle = choicesTouched ? t('picked_yours') : useMyStyle ? t('picked_your_style') : params.template ? t('picked_template') : t('picked_by_ai');
  const pickedHint = purpose.trim().length < 10
    ? t('picked_hint_empty')
    : aiThinking ? t('ai_setup_thinking') : recommendationState === 'fallback' ? t('picked_hint_fallback') : t('picked_hint_ready');

  const addCustom = () => {
    const raw = customName.trim();
    if (raw.length < 2) return;
    const id = raw.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (!types.includes(id)) setTypes([id, ...types]);
    setShootType(id);
    setChoicesTouched(true);
    setCustomName('');
    setCustomOpen(false);
  };

  const toggleMyStyle = () => {
    const next = !useMyStyle;
    setUseMyStyle(next);
    setChoicesTouched(false);
    if (next && creatorProfile) {
      const inferred = inferDefaults(`${title} ${purpose}`);
      setShootType(inferred.specific ? inferred.category : DEFAULT_TYPES.includes(creatorProfile.category) ? creatorProfile.category : 'social_media');
      setMood(creatorProfile.mood);
      setDuration(creatorProfile.duration_seconds);
      setStyle(creatorProfile.style);
    }
  };

  const submit = async () => {
    if (purpose.trim().length < 10) { setCreateError(t('purpose_required')); return; }
    const finalTitle = title.trim().length >= 2 ? title.trim() : titleFromPurpose(purpose);
    if (!canSubmit) return;
    setCreateError('');
    setBusy(true);
    try {
      const p = await api.createProject({
        title: finalTitle, shoot_type: shootType, purpose, mood, duration_seconds: duration, duration_mode: durationMode,
        style, platform, audience, language: await getLanguage(), use_creator_style: useMyStyle,
        ...(mode === 'upload' ? { source: 'upload' } : {}),
      });
      if (mode === 'upload') router.replace({ pathname: '/project/[id]/upload', params: { id: p.id } });
      else router.replace({ pathname: '/project/[id]/scan', params: { id: p.id, flow: 'new' } });
    } catch (e: any) {
      console.warn('Project creation failed:', e);
      const message = typeof e?.message === 'string' ? e.message : '';
      setCreateError(/failed to fetch|network request failed|load failed/i.test(message)
        ? 'Could not reach Supabase. Check your phone’s internet connection and try again.'
        : message || 'Could not create the project. Please try again.');
    }
    finally { setBusy(false); }
  };

  const chip = (active: boolean, txt: string, onPress: () => void, testID: string, extraStyle?: any) => (
    <Pressable key={testID} onPress={onPress} style={[styles.chip, extraStyle, active && styles.chipOn]} testID={testID}>
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{txt}</Text>
    </Pressable>
  );

  return (
    <View style={styles.root} testID="new-project-screen">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Pressable onPress={goBack} testID="new-project-back" accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title}>{t('new_reel')}</Text>
          <View style={{ width: 26 }} />
        </View>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
            <View style={styles.modeRow}>
              {([['shoot', 'videocam-outline', 'start_mode_shoot', 'Film it with the AI director', 'start_mode_shoot_hint', 'AI plans the shots and guides your camera'],
                ['upload', 'cloud-upload-outline', 'start_mode_upload', 'I already have clips', 'start_mode_upload_hint', 'Describe it, upload your videos, AI edits the reel']] as const)
                .map(([value, icon, key, fallback, hintKey, hintFallback]) => (
                  <Pressable key={value} onPress={() => setMode(value)} style={[styles.modeCard, mode === value && styles.modeCardOn]}
                    accessibilityRole="radio" accessibilityState={{ selected: mode === value }} testID={`new-project-mode-${value}`}>
                    <Ionicons name={icon} size={20} color={mode === value ? theme.color.brand : theme.color.onSurface2} />
                    <Text style={styles.modeTitle}>{tOr(key, fallback)}</Text>
                    <Text style={styles.modeHint}>{tOr(hintKey, hintFallback)}</Text>
                  </Pressable>
                ))}
            </View>
            <Text style={styles.heroTitle}>{t('new_reel_question')}</Text>
            <Text style={styles.heroSub}>{t('new_reel_question_sub')}</Text>

            <View style={[styles.input, styles.purposeInput]}>
              <TextInput value={purpose} onChangeText={onPurposeChange}
                placeholder={t('purpose_placeholder')}
                placeholderTextColor={theme.color.onSurface3} style={[styles.text, styles.purposeText]}
                multiline textAlignVertical="top" maxLength={500}
                accessibilityLabel={t('purpose_label')}
                testID="new-project-purpose" />
              {voiceSupported && (
                <Pressable onPress={toggleVoice} style={[styles.micButton, listening && styles.micButtonOn]}
                  accessibilityRole="button" accessibilityLabel={listening ? t('voice_stop') : t('voice_start')}
                  testID="new-project-voice">
                  <Ionicons name={listening ? 'stop' : 'mic'} size={18} color={listening ? theme.color.white : theme.color.brand} />
                </Pressable>
              )}
            </View>
            {listening ? <Text style={[styles.helper, { color: theme.color.brand }]}>{t('voice_listening')}</Text>
              : <Text style={styles.helper}>{t('purpose_hint')}</Text>}

            {purpose.trim().length === 0 && (
              <View style={styles.examples}>
                {EXAMPLES.map((example) => (
                  <Pressable key={example.id} onPress={() => onPurposeChange(t(example.textKey))} style={styles.exampleChip}
                    accessibilityRole="button" accessibilityLabel={`${t('use_example')}: ${t(example.labelKey)}`}
                    testID={`new-project-example-${example.id}`}>
                    <Ionicons name="sparkles-outline" size={14} color={theme.color.brand} />
                    <Text style={styles.exampleText}>{t(example.labelKey)}</Text>
                  </Pressable>
                ))}
              </View>
            )}

            <Text style={styles.label}>{t('give_reel_name_optional')}</Text>
            <View style={styles.input}>
              <TextInput value={title} onChangeText={setTitle}
                placeholder={purpose.trim().length >= 10 ? titleFromPurpose(purpose) : t('reel_name_example')}
                placeholderTextColor={theme.color.onSurface3} style={styles.text}
                accessibilityLabel={t('give_reel_name_optional')}
                testID="new-project-title" />
            </View>

            <View style={styles.pickedCard} testID="new-project-picked-card">
              <View style={styles.pickedHeader}>
                <Ionicons name="sparkles" size={16} color={theme.color.brand} />
                <Text style={styles.pickedTitle}>{pickedTitle}</Text>
                {aiThinking && <ActivityIndicator size="small" color={theme.color.brand} style={{ marginLeft: 6 }} />}
                <View style={{ flex: 1 }} />
                <Pressable onPress={() => setCustomize((value) => !value)} accessibilityRole="button"
                  accessibilityLabel={customize ? t('done') : t('customize')} testID="new-project-customize">
                  <Text style={styles.pickedEdit}>{customize ? t('done') : t('customize')}</Text>
                </Pressable>
              </View>
              <View style={styles.pickedPills}>
                {Array.from(new Set([label(shootType, t), tOr(`style_${style}`, style.replace('_', ' ')), tOr(`mood_${mood.toLowerCase()}`, mood), durationLabel, platformLabel])).map((value, index) => (
                  <View key={`${index}-${value}`} style={styles.pickedPill}><Text style={styles.pickedPillText}>{value}</Text></View>
                ))}
              </View>
              <Text style={styles.pickedHint}>{pickedHint}</Text>
            </View>

            {customize && <View testID="new-project-customize-panel">
            <Text style={styles.label}>{t('type_of_shoot')}</Text>
              <View style={styles.chipRow}>
                {types.map((id) => chip(shootType === id, label(id, t), () => { setChoicesTouched(true); setShootType(id); }, `chip-shoot-${id}`))}
                <Pressable onPress={() => setCustomOpen(true)} style={[styles.chip, styles.chipAdd]} testID="chip-shoot-add-custom">
                  <Ionicons name="add" size={16} color={theme.color.brand} />
                  <Text style={[styles.chipText, { color: theme.color.brand, marginLeft: 4 }]}>{t('custom')}</Text>
                </Pressable>
              </View>
              <Text style={styles.label}>{t('style_label')}</Text>
              <View style={styles.chipRow}>
                {STYLES.map((value) => chip(style === value, t(`style_${value}`), () => { setChoicesTouched(true); setStyle(value); }, `chip-style-${value}`))}
              </View>
              <Text style={styles.label}>{t('mood')}</Text>
              <View style={styles.chipRow}>
                {MOODS.map((m) => chip(mood === m, t(`mood_${m.toLowerCase()}`), () => { setChoicesTouched(true); setMood(m); }, `chip-mood-${m}`))}
              </View>
              <Text style={styles.label}>{t('duration')}</Text>
              <View style={styles.chipRow}>
                {chip(durationMode === 'auto', t('ai_picks'), () => setDurationMode('auto'), 'chip-dur-auto')}
                {DURATIONS.map((d) => chip(durationMode === 'manual' && duration === d, `${d}s`, () => {
                  setChoicesTouched(true); setDuration(d); setDurationMode('manual');
                }, `chip-dur-${d}`))}
              </View>
              <Text style={styles.label}>{t('platform')}</Text>
              <View style={styles.chipRow}>
                {PLATFORMS.map((p) => chip(platform === p.id, p.label, () => { setChoicesTouched(true); setPlatform(p.id); }, `chip-plat-${p.id}`))}
              </View>

              <Pressable style={[styles.myStyle, useMyStyle && styles.myStyleOn]} onPress={toggleMyStyle}
                accessibilityRole="checkbox" accessibilityState={{ checked: useMyStyle }} testID="new-project-use-my-style">
                <Ionicons name={useMyStyle ? 'checkbox' : 'square-outline'} size={22} color={useMyStyle ? theme.color.brand : theme.color.onSurface3} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.myStyleTitle}>{t('create_in_my_style')}</Text>
                  <Text style={styles.myStyleHint}>{t('create_in_my_style_help')}</Text>
                </View>
              </Pressable>

              <Pressable style={styles.moreOptions} onPress={() => setMoreOptions((value) => !value)} testID="new-project-more-options">
                <Text style={styles.moreOptionsText}>{moreOptions ? t('fewer_options') : t('more_options')}</Text>
                <Ionicons name={moreOptions ? 'chevron-up' : 'chevron-down'} size={18} color={theme.color.onSurface2} />
              </Pressable>
              {moreOptions && <View style={styles.advanced}>
                <Text style={styles.label}>{t('target_audience')}</Text>
                <View style={styles.input}>
                  <TextInput value={audience} onChangeText={setAudience} placeholder={t('audience_example')}
                    placeholderTextColor={theme.color.onSurface3} style={styles.text} testID="new-project-audience" />
                </View>
              </View>}

            </View>}

            <Pressable
              style={[styles.primary, (!canSubmit || busy) && { opacity: 0.5 }]}
              onPress={submit}
              disabled={!canSubmit || busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit || busy }}
              testID="new-project-create-button"
            >
              {busy ? <ActivityIndicator color={theme.color.white} /> : (
                <>
                <Text style={styles.primaryText}>{mode === 'upload' ? tOr('upload_next', 'Next: choose your clips') : t('create_reel_plan')}</Text>
                  <Ionicons name="arrow-forward" size={18} color={theme.color.white} />
                </>
              )}
            </Pressable>
            {createError ? (
              <View style={styles.errorWrap}>
                <Text accessibilityRole="alert" testID="new-project-error" style={styles.error}>{createError}</Text>
                {/sign in|session/i.test(createError) ? (
                  <Pressable onPress={() => router.replace('/(auth)/login')} testID="new-project-sign-in-again">
                    <Text style={styles.errorAction}>{t('sign_in_again')}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <Modal visible={customOpen} transparent animationType="fade" onRequestClose={() => setCustomOpen(false)}>
        <View style={styles.modalRoot}>
          <BlurView tint="dark" intensity={40} style={StyleSheet.absoluteFill} />
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('custom_shoot_type')}</Text>
            <Text style={styles.modalSub}>{t('custom_shoot_help')}</Text>
            <View style={[styles.input, { marginTop: 16 }]}>
              <TextInput
                value={customName}
                onChangeText={setCustomName}
                placeholder={t('custom_shoot_example')}
                placeholderTextColor={theme.color.onSurface3}
                autoFocus
                style={styles.text}
                testID="custom-shoot-input"
                onSubmitEditing={addCustom}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <Pressable style={styles.modalGhost} onPress={() => { setCustomOpen(false); setCustomName(''); }} testID="custom-shoot-cancel">
                <Text style={styles.modalGhostText}>{t('cancel')}</Text>
              </Pressable>
              <Pressable style={styles.modalPrimary} onPress={addCustom} testID="custom-shoot-save">
                <Text style={styles.modalPrimaryText}>{t('add')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  title: { fontFamily: theme.font.textBold, flex: 1, textAlign: 'center', color: theme.color.onSurface, fontSize: theme.size.lg },
  heroTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl, marginTop: 4 },
  heroSub: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, lineHeight: 20, marginTop: 6, marginBottom: 14 },
  micButton: { position: 'absolute', right: 10, bottom: 10, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.brandTint, borderWidth: 1, borderColor: theme.color.brand },
  micButtonOn: { backgroundColor: theme.color.brand },
  examples: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  exampleChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  exampleText: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.sm },
  modeRow: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  modeCard: {
    flex: 1, padding: 12, gap: 4, borderRadius: theme.radius.lg, backgroundColor: theme.color.surface2,
    borderWidth: 1.5, borderColor: theme.color.border,
  },
  modeCardOn: { borderColor: theme.color.brand, backgroundColor: theme.color.brandTint },
  modeTitle: { ...type.labelStrong },
  modeHint: { ...type.label, color: theme.color.onSurface3 },
  pickedCard: { marginTop: 22, padding: 16, borderRadius: theme.radius.lg, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  pickedHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pickedTitle: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base },
  pickedEdit: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  pickedPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  pickedPill: { paddingHorizontal: 10, height: 28, borderRadius: theme.radius.pill, backgroundColor: theme.color.brandTint, alignItems: 'center', justifyContent: 'center' },
  pickedPillText: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm },
  pickedHint: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, lineHeight: 17, marginTop: 10 },
  label: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, marginTop: 20, marginBottom: 10, letterSpacing: 0.3, textTransform: 'uppercase' },
  input: { backgroundColor: theme.color.surface3, borderRadius: theme.radius.md, paddingHorizontal: 16, height: 56, justifyContent: 'center', borderWidth: 1, borderColor: theme.color.border },
  purposeInput: { height: 150, justifyContent: 'flex-start', paddingRight: 52 },
  purposeText: { minHeight: 126, paddingVertical: 12 },
  helper: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, lineHeight: 17, marginTop: 7 },
  text: { fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.lg },
  myStyle: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 18, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  myStyleOn: { borderColor: theme.color.brand, backgroundColor: theme.color.brandTint },
  myStyleTitle: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base },
  myStyleHint: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, lineHeight: 17, marginTop: 3 },
  moreOptions: { minHeight: 48, marginTop: 10, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  moreOptionsText: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.base },
  advanced: { paddingBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14, height: 36, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row',
  },
  chipOn: { backgroundColor: theme.color.brandTint, borderColor: theme.color.brand },
  chipAdd: { borderColor: theme.color.brand, borderStyle: 'dashed' },
  chipText: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.base },
  chipTextOn: { color: theme.color.brand },
  primary: {
    marginTop: 32, height: 56, borderRadius: theme.radius.md,
    backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: 10,
  },
  primaryText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
  errorWrap: { marginTop: 12, alignItems: 'center', gap: 8 },
  error: { fontFamily: theme.font.text, color: theme.color.error, fontSize: theme.size.base, lineHeight: 20, textAlign: 'center' },
  errorAction: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
  modalRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  modalCard: { width: '100%', maxWidth: 420, backgroundColor: theme.color.surface2, borderRadius: theme.radius.lg, padding: 22, borderWidth: 1, borderColor: theme.color.border },
  modalTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl },
  modalSub: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, marginTop: 6 },
  modalGhost: { flex: 1, height: 48, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border, alignItems: 'center', justifyContent: 'center' },
  modalGhostText: { fontFamily: theme.font.textBold, color: theme.color.onSurface },
  modalPrimary: { flex: 1, height: 48, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' },
  modalPrimaryText: { fontFamily: theme.font.textBold, color: theme.color.white },
});
