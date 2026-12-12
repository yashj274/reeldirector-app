import { isAdultConfirmed } from './ageGate';
import { mediaContentType } from './mediaTypes';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { decode } from 'base64-arraybuffer';
import { API_URL, getSupabase, hasSupabaseConfig } from '@/src/supabase';
import { getLanguage } from '@/src/i18n';
import { logBeta } from '@/src/betaLog';
import { setAnalyticsSender, track } from '@/src/analytics';
import { toEditProject } from '@/src/editor/project';
import { shotStatusAfterRating } from '@/src/shotFlow';
import { displayFirstName } from '@/src/displayName';

const configuredBackend = API_URL.replace(/\/+$/, '');
function getBackendBase() {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.protocol === 'http:') {
    if (!configuredBackend) return `http://${window.location.hostname}:8000`;
    try {
      const configuredHost = new URL(configuredBackend).hostname;
      const isLocalBackend = configuredHost === 'localhost'
        || /^127(?:\.\d{1,3}){3}$/.test(configuredHost)
        || /^10(?:\.\d{1,3}){3}$/.test(configuredHost)
        || /^192\.168(?:\.\d{1,3}){2}$/.test(configuredHost)
        || /^172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}$/.test(configuredHost);
      if (isLocalBackend) return `http://${window.location.hostname}:8000`;
    } catch {
      // Keep the configured value below so request() can show its setup error.
    }
  }
  return Platform.OS === 'android'
    ? configuredBackend.replace(/^http:\/\/(?:127\.0\.0\.1|localhost)(?=:|$)/i, 'http://10.0.2.2')
    : configuredBackend;
}
const BASE = getBackendBase();
/** A built-in sound effect's file (public). */
export function sfxUrl(id: string) {
  return `${BASE}/api/sfx/${encodeURIComponent(id)}.m4a`;
}
const TOKEN_KEY = 'reeldirector.token';
const USER_KEY = 'reeldirector.user';
const CREATOR_SKILL_KEY = 'reeldirector.creatorSkill';
const CREATOR_STYLE_KEY = 'reeldirector.creatorStyleProfile';
const PROJECT_CACHE_PREFIX = 'reeldirector.project.';
const PROJECT_INDEX_PREFIX = 'reeldirector.projects.';
const PENDING_CREATE_PREFIX = 'reeldirector.project-create.';
const PROJECT_LIST_PREFIX = 'reeldirector.project-list.';
const BACKEND_WARM_KEY = 'reeldirector.backend.lastHealthy';
const MAX_CACHED_PROJECTS = 10;
export type CreatorSkillLevel = 'beginner' | 'creator' | 'pro';
export type CreatorStyle = 'cinematic' | 'fast_pace' | 'minimal' | 'editorial' | 'luxury' | 'action';
export type CreatorStyleMood = 'Cinematic' | 'Emotional' | 'Energetic' | 'Luxury' | 'Minimal' | 'Warm';
export type CreatorStyleProfile = {
  style: CreatorStyle;
  mood: CreatorStyleMood;
  duration_seconds: number;
  category: string;
  goal: string;
  pacing: string;
  text_amount: string;
  movements: string[];
  project_count: number;
  has_preferences: boolean;
};
type StyleSnapshot = Partial<Omit<CreatorStyleProfile, 'project_count'>> & { project_id: string };
type CreatorStyleRecord = { preferences: Partial<Pick<CreatorStyleProfile, 'style' | 'mood' | 'duration_seconds'>>; recent: StyleSnapshot[]; total: number };
const isCreatorSkillLevel = (value: unknown): value is CreatorSkillLevel =>
  value === 'beginner' || value === 'creator' || value === 'pro';
const CREATOR_STYLES: CreatorStyle[] = ['cinematic', 'fast_pace', 'minimal', 'editorial', 'luxury', 'action'];
const CREATOR_MOODS: CreatorStyleMood[] = ['Cinematic', 'Emotional', 'Energetic', 'Luxury', 'Minimal', 'Warm'];
const CREATOR_DURATIONS = [15, 20, 30, 45, 60];
const CREATOR_CATEGORIES = ['wedding', 'travel', 'food', 'fashion', 'gym', 'product', 'real_estate', 'cafe', 'restaurant', 'event', 'documentary', 'business', 'lifestyle', 'daily_vlog', 'social_media', 'cinematic', 'other'];
const CREATOR_GOALS = ['storytelling', 'showcase', 'sales', 'education', 'entertainment', 'memory', 'brand_awareness'];
const CREATOR_PACING = ['relaxed', 'balanced', 'fast'];
const CREATOR_TEXT_AMOUNT = ['minimal', 'some', 'more'];
const CREATOR_MOVEMENTS = ['static', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'dolly_in', 'dolly_out', 'tracking', 'orbit', 'reveal', 'handheld'];
const SIGNED_URL_CACHE_TTL_MS = 50 * 60 * 1000;
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();
let backendHealthyAt = 0;
let backendWarmupRequest: Promise<void> | null = null;

// Render's free tier sleeps after ~15 minutes idle and takes up to a minute to
// wake. When a request the user is waiting on runs longer than this while the
// server hasn't answered recently, the app shows "Waking up the server…".
const BACKEND_SLOW_MS = 3000;
const BACKEND_AWAKE_WINDOW_MS = 14 * 60 * 1000;
export type BackendStatus = 'idle' | 'waking';
let backendStatus: BackendStatus = 'idle';
let backendPendingCalls = 0;
let backendSlowTimer: ReturnType<typeof setTimeout> | null = null;
const backendStatusListeners = new Set<(status: BackendStatus) => void>();

function setBackendStatus(next: BackendStatus) {
  if (next === backendStatus) return;
  backendStatus = next;
  for (const listener of backendStatusListeners) listener(next);
}

export function getBackendStatus() {
  return backendStatus;
}

export function subscribeBackendStatus(listener: (status: BackendStatus) => void) {
  backendStatusListeners.add(listener);
  return () => { backendStatusListeners.delete(listener); };
}

function markBackendAwake() {
  backendHealthyAt = Date.now();
  void AsyncStorage.setItem(BACKEND_WARM_KEY, JSON.stringify({ base: BASE, at: backendHealthyAt })).catch(() => {});
  setBackendStatus('idle');
}

/** Tracks a backend call the user is waiting on, for the "Waking up the server…" state. */
async function trackBackendCall<T>(call: () => Promise<T>): Promise<T> {
  backendPendingCalls += 1;
  if (!backendSlowTimer && Date.now() - backendHealthyAt >= BACKEND_AWAKE_WINDOW_MS) {
    backendSlowTimer = setTimeout(() => {
      backendSlowTimer = null;
      if (backendPendingCalls > 0 && Date.now() - backendHealthyAt >= BACKEND_AWAKE_WINDOW_MS) setBackendStatus('waking');
    }, BACKEND_SLOW_MS);
  }
  try {
    return await call();
  } finally {
    backendPendingCalls -= 1;
    if (backendPendingCalls <= 0) {
      backendPendingCalls = 0;
      if (backendSlowTimer) clearTimeout(backendSlowTimer);
      backendSlowTimer = null;
      setBackendStatus('idle');
    }
  }
}
const pendingProjectCreates = new Map<string, Promise<any>>();

type CachedProject = { project: any; pending: boolean; remoteUpdatedAt: string | null; conflict?: boolean };

function projectCacheKey(userId: string, projectId: string) {
  return `${PROJECT_CACHE_PREFIX}${userId}.${projectId}`;
}

function withoutTemporaryUrls(project: any) {
  const copy = JSON.parse(JSON.stringify(project));
  delete copy.local_recovery;
  delete copy.local_sync_pending;
  delete copy.local_sync_conflict;
  if (copy.export) delete copy.export.url;
  if (copy.export) delete copy.export.thumbnail_url;
  delete copy.export_url;
  delete copy.thumbnail_url;
  if (copy.soundtrack) delete copy.soundtrack.signed_url;
  if (copy.voiceover) delete copy.voiceover.signed_url;
  for (const clip of copy.clips || []) {
    delete clip.video_url;
    delete clip.frame_url;
  }
  for (const track of copy.edit_json?.tracks || []) for (const item of track.items || []) delete item.signed_url;
  return copy;
}

async function readCachedProject(userId: string, projectId: string): Promise<CachedProject | null> {
  try {
    const value = await AsyncStorage.getItem(projectCacheKey(userId, projectId));
    if (!value) return null;
    const parsed = JSON.parse(value);
    // Older cache entries held only the project document.
    return parsed?.project
      ? parsed as CachedProject
      : { project: parsed, pending: false, remoteUpdatedAt: parsed?.updated_at || null };
  } catch {
    return null;
  }
}

async function rememberProject(userId: string, project: any, remoteUpdatedAt: string | null, pending = false, conflict = false) {
  const clean = withoutTemporaryUrls(project);
  try {
    await AsyncStorage.setItem(projectCacheKey(userId, clean.id), JSON.stringify({
      project: clean, pending, remoteUpdatedAt, conflict,
    } satisfies CachedProject));
    const indexKey = `${PROJECT_INDEX_PREFIX}${userId}`;
    const ids = JSON.parse(await AsyncStorage.getItem(indexKey) || '[]') as string[];
    const nextIds = [clean.id, ...ids.filter((id) => id !== clean.id)].slice(0, MAX_CACHED_PROJECTS);
    await AsyncStorage.setItem(indexKey, JSON.stringify(nextIds));
    const staleIds = ids.filter((id) => !nextIds.includes(id));
    if (staleIds.length) await AsyncStorage.multiRemove(staleIds.map((id) => projectCacheKey(userId, id)));
    return true;
  } catch (error) {
    console.warn('Project recovery cache could not be updated:', error);
    return false;
  }
}

async function cachedProjects(userId: string) {
  try {
    const ids = JSON.parse(await AsyncStorage.getItem(`${PROJECT_INDEX_PREFIX}${userId}`) || '[]') as string[];
    const entries = await Promise.all(ids.map((id) => readCachedProject(userId, id)));
    return entries.flatMap((entry) => entry ? [{ ...entry.project, local_recovery: true }] : []);
  } catch {
    return [];
  }
}

async function removeFromProjectIndex(userId: string, projectId: string) {
  try {
    const value = await AsyncStorage.getItem(`${PROJECT_INDEX_PREFIX}${userId}`);
    const ids = JSON.parse(value || '[]') as string[];
    await AsyncStorage.setItem(`${PROJECT_INDEX_PREFIX}${userId}`, JSON.stringify(ids.filter((id) => id !== projectId)));
    await AsyncStorage.removeItem(projectCacheKey(userId, projectId));
  } catch { /* The cloud deletion is still complete if local cleanup fails. */ }
}

function friendlyServiceError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/429|rate.?limit|resource_exhausted|quota/i.test(message)) {
    return new Error('AI is busy right now. Your project is safe; please try again in a moment.');
  }
  if (/failed to fetch|network request failed|load failed|networkerror|timed? ?out|502|503|504|did not respond/i.test(message)) {
    return new Error('This service is taking longer to respond. Your saved progress is safe; please try again shortly.');
  }
  return error instanceof Error ? error : new Error('Something went wrong. Please try again.');
}

export function friendlyAuthError(error: unknown, action: 'sign in' | 'create account') {
  const message = error instanceof Error ? error.message : '';
  if (/failed to fetch|network request failed|load failed|networkerror/i.test(message)) {
    return 'We could not reach the account service. It may be starting up; please wait a few seconds and try again.';
  }
  if (/invalid login credentials|invalid email or password/i.test(message)) {
    return 'That email and password do not match. Check them and try again.';
  }
  if (/user already registered|already registered/i.test(message)) {
    return 'An account already exists for this email. Sign in instead.';
  }
  return message || `Could not ${action}. Please try again.`;
}

const TEMPLATES = [
  { id: 'wedding', name: 'Wedding Cinema', mood: 'Emotional • Romantic', duration: 45, style: 'cinematic', image: 'https://images.pexels.com/photos/33419097/pexels-photo-33419097.jpeg?auto=compress&cs=tinysrgb&w=720' },
  { id: 'travel', name: 'Travel Vlog', mood: 'Adventure • Wide', duration: 30, style: 'cinematic', image: 'https://images.unsplash.com/photo-1534196213718-bd643e406be4?w=720&q=70&auto=format&fit=crop' },
  { id: 'food', name: 'Food Cinematic', mood: 'Warm • Macro', duration: 20, style: 'cinematic', image: 'https://images.unsplash.com/photo-1623594629187-2a68392cbab9?w=720&q=70&auto=format&fit=crop' },
  { id: 'fashion', name: 'Fashion Editorial', mood: 'Bold • Editorial', duration: 25, style: 'editorial', image: 'https://images.unsplash.com/photo-1664076458686-3449062080ac?w=720&q=70&auto=format&fit=crop' },
  { id: 'gym', name: 'Gym Motivation', mood: 'High Energy', duration: 20, style: 'action', image: 'https://images.unsplash.com/photo-1550345332-09e3ac987658?w=720&q=70&auto=format&fit=crop' },
  { id: 'real_estate', name: 'Real Estate', mood: 'Luxury • Spacious', duration: 40, style: 'luxury', image: 'https://images.pexels.com/photos/33529500/pexels-photo-33529500.jpeg?auto=compress&cs=tinysrgb&w=720' },
  { id: 'product', name: 'Product Showcase', mood: 'Clean • Premium', duration: 15, style: 'minimal', image: 'https://images.unsplash.com/photo-1761701390293-27a1d3fa9df5?w=720&q=70&auto=format&fit=crop' },
  { id: 'viral', name: 'Viral Reel', mood: 'Fast • Bold', duration: 15, style: 'fast_pace', image: 'https://images.pexels.com/photos/13327382/pexels-photo-13327382.jpeg?auto=compress&cs=tinysrgb&w=720' },
];

function profile(user: any) {
  const metadata = user?.user_metadata || {};
  return {
    id: user.id,
    email: user.email,
    name: metadata.name || metadata.full_name || 'Director',
    /** First name to greet by, or null: never a piece of the email address. */
    first_name: displayFirstName(user),
    // Server-controlled (app_metadata): users cannot change their own plan.
    plan: user?.app_metadata?.plan || 'free',
    creator_skill_level: isCreatorSkillLevel(metadata.creator_skill_level) ? metadata.creator_skill_level : 'beginner',
  };
}

export async function getCreatorSkillLevel(): Promise<CreatorSkillLevel> {
  const local = await AsyncStorage.getItem(CREATOR_SKILL_KEY);
  if (!hasSupabaseConfig()) return isCreatorSkillLevel(local) ? local : 'beginner';
  const { data } = await getSupabase().auth.getSession();
  const saved = data.session?.user.user_metadata?.creator_skill_level;
  if (isCreatorSkillLevel(saved)) {
    await AsyncStorage.setItem(CREATOR_SKILL_KEY, saved);
    return saved;
  }
  return isCreatorSkillLevel(local) ? local : 'beginner';
}

export async function setCreatorSkillLevel(level: CreatorSkillLevel): Promise<void> {
  await AsyncStorage.setItem(CREATOR_SKILL_KEY, level);
  if (!hasSupabaseConfig()) return;
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw error;
  if (data.session) {
    const result = await getSupabase().auth.updateUser({ data: { creator_skill_level: level } });
    if (result.error) throw result.error;
  }
}

function cleanStyleRecord(value: any): CreatorStyleRecord {
  const rawPreferences = value?.preferences || {};
  const preferences: CreatorStyleRecord['preferences'] = {};
  if (CREATOR_STYLES.includes(rawPreferences.style)) preferences.style = rawPreferences.style;
  if (CREATOR_MOODS.includes(rawPreferences.mood)) preferences.mood = rawPreferences.mood;
  if (CREATOR_DURATIONS.includes(rawPreferences.duration_seconds)) preferences.duration_seconds = rawPreferences.duration_seconds;
  const recent = Array.isArray(value?.recent) ? value.recent.filter((item: any) => item && typeof item.project_id === 'string').slice(-12).map((item: any) => {
    const clean: StyleSnapshot = { project_id: item.project_id.slice(0, 64) };
    for (const field of ['style', 'mood', 'category', 'goal', 'pacing', 'text_amount'] as const) {
      const allowed = field === 'style' ? CREATOR_STYLES : field === 'mood' ? CREATOR_MOODS
        : field === 'category' ? CREATOR_CATEGORIES : field === 'goal' ? CREATOR_GOALS
          : field === 'pacing' ? CREATOR_PACING : CREATOR_TEXT_AMOUNT;
      if (allowed.includes(item[field])) (clean as any)[field] = item[field];
    }
    if (CREATOR_DURATIONS.includes(item.duration_seconds)) clean.duration_seconds = item.duration_seconds;
    clean.movements = Array.isArray(item.movements) ? item.movements.filter((movement: unknown) => CREATOR_MOVEMENTS.includes(movement as string)).slice(0, 6) : [];
    return clean;
  }) : [];
  return { preferences, recent, total: Math.max(recent.length, Number(value?.total) || 0) };
}

function creatorStyleStorageKey(userId?: string) {
  return userId ? `${CREATOR_STYLE_KEY}.${userId}` : CREATOR_STYLE_KEY;
}

async function readCreatorStyleRecord(): Promise<CreatorStyleRecord> {
  let userId: string | undefined;
  let saved: any;
  try {
    if (hasSupabaseConfig()) {
      const { data, error } = await getSupabase().auth.getSession();
      if (!error && data.session) {
        userId = data.session.user.id;
        saved = data.session.user.user_metadata?.creator_style_profile;
      }
    }
  } catch { /* Keep the device copy available offline. */ }
  let local: CreatorStyleRecord = { preferences: {}, recent: [], total: 0 };
  try { local = cleanStyleRecord(JSON.parse(await AsyncStorage.getItem(creatorStyleStorageKey(userId)) || 'null')); } catch { /* Use an empty profile if local data is unavailable. */ }
  if (saved) {
    const remote = cleanStyleRecord(saved);
    void AsyncStorage.setItem(creatorStyleStorageKey(userId), JSON.stringify(remote)).catch(() => {});
    return remote;
  }
  return local;
}

async function writeCreatorStyleRecord(record: CreatorStyleRecord): Promise<void> {
  const clean = cleanStyleRecord(record);
  let userId: string | undefined;
  if (hasSupabaseConfig()) {
    const { data, error } = await getSupabase().auth.getSession();
    if (error) throw error;
    userId = data.session?.user.id;
    if (data.session) {
      const result = await getSupabase().auth.updateUser({ data: { creator_style_profile: clean } });
      if (result.error) throw result.error;
    }
  }
  await AsyncStorage.setItem(creatorStyleStorageKey(userId), JSON.stringify(clean));
}

function mostUsed<T extends string | number>(recent: StyleSnapshot[], field: keyof Omit<StyleSnapshot, 'project_id' | 'movements'>, fallback: T): T {
  const counts = new Map<string | number, number>();
  for (const entry of recent) {
    const value = entry[field];
    if (typeof value === 'string' || typeof value === 'number') counts.set(value, (counts.get(value) || 0) + 1);
  }
  return ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] as T | undefined) ?? fallback;
}

export async function getCreatorStyleProfile(): Promise<CreatorStyleProfile> {
  const record = await readCreatorStyleRecord();
  const { preferences, recent } = record;
  const movementCounts = new Map<string, number>();
  recent.forEach((entry) => entry.movements?.forEach((movement) => movementCounts.set(movement, (movementCounts.get(movement) || 0) + 1)));
  const movements = [...movementCounts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([movement]) => movement);
  return {
    style: preferences.style || mostUsed(recent, 'style', 'cinematic'),
    mood: preferences.mood || mostUsed(recent, 'mood', 'Cinematic'),
    duration_seconds: preferences.duration_seconds || mostUsed(recent, 'duration_seconds', 30),
    category: mostUsed(recent, 'category', 'social_media'),
    goal: mostUsed(recent, 'goal', 'storytelling'),
    pacing: mostUsed(recent, 'pacing', 'balanced'),
    text_amount: mostUsed(recent, 'text_amount', 'minimal'),
    movements,
    project_count: record.total,
    has_preferences: Object.keys(preferences).length > 0,
  };
}

export async function saveCreatorStylePreferences(preferences: Partial<Pick<CreatorStyleProfile, 'style' | 'mood' | 'duration_seconds'>>) {
  const record = await readCreatorStyleRecord();
  const next = cleanStyleRecord({ ...record, preferences: { ...record.preferences, ...preferences } });
  await writeCreatorStyleRecord(next);
  return getCreatorStyleProfile();
}

export async function resetCreatorStyleProfile() {
  let userId: string | undefined;
  if (hasSupabaseConfig()) {
    const { data, error } = await getSupabase().auth.getSession();
    if (error) throw error;
    userId = data.session?.user.id;
    if (data.session) {
      const result = await getSupabase().auth.updateUser({ data: { creator_style_profile: null } });
      if (result.error) throw result.error;
    }
  }
  await AsyncStorage.removeItem(creatorStyleStorageKey(userId));
}

function styleSnapshot(project: any): StyleSnapshot {
  const purpose = String(project?.purpose || '').toLowerCase();
  const goal = /sell|sale|order|shop|book|buy|launch/.test(purpose) ? 'sales'
    : /teach|learn|how to|tutorial|explain|guide/.test(purpose) ? 'education'
      : /brand|business|company|promote/.test(purpose) ? 'brand_awareness'
        : /remember|memory|anniversary|wedding|birthday|family/.test(purpose) ? 'memory'
          : /funny|entertain|viral|trend/.test(purpose) ? 'entertainment'
            : /show|feature|product|portfolio/.test(purpose) ? 'showcase' : 'storytelling';
  const shots = Array.isArray(project?.storyboard) ? project.storyboard : [];
  const averageShot = shots.length ? Number(project?.duration_seconds || 30) / shots.length : 4;
  const edit = project?.edit_settings || {};
  const captions = !!edit.captions_enabled;
  const titleText = String(edit.title_text || '').trim().length > 0;
  const rawDuration = Number(project?.duration_seconds) || 30;
  const duration = CREATOR_DURATIONS.reduce((best, value) => Math.abs(value - rawDuration) < Math.abs(best - rawDuration) ? value : best, 30);
  const movementNames = new Set<string>();
  shots.forEach((shot: any) => {
    const movement = String(shot?.camera_movement || '').toLowerCase().replace(/[\s-]+/g, '_');
    if (CREATOR_MOVEMENTS.includes(movement)) movementNames.add(movement);
  });
  return {
    project_id: String(project?.id || '').slice(0, 64),
    style: CREATOR_STYLES.includes(project?.style) ? project.style : 'cinematic',
    mood: CREATOR_MOODS.includes(project?.mood) ? project.mood : 'Cinematic',
    duration_seconds: duration,
    category: CREATOR_CATEGORIES.includes(project?.shoot_type) ? project.shoot_type : 'other',
    goal,
    pacing: averageShot <= 3 ? 'fast' : averageShot >= 6 ? 'relaxed' : 'balanced',
    text_amount: captions && titleText ? 'more' : captions || titleText ? 'some' : 'minimal',
    movements: [...movementNames].slice(0, 6),
  };
}

async function rememberCreatorStyleChoice(project: any) {
  if (!project?.id) return;
  try {
    const record = await readCreatorStyleRecord();
    const snapshot = styleSnapshot(project);
    const existed = record.recent.some((entry) => entry.project_id === snapshot.project_id);
    const recent = [...record.recent.filter((entry) => entry.project_id !== snapshot.project_id), snapshot].slice(-12);
    await writeCreatorStyleRecord({ ...record, recent, total: record.total + (existed ? 0 : 1) });
  } catch { /* Style learning is optional; project work must continue offline. */ }
}

export type DirectorCommand = 'move_left' | 'move_right' | 'move_forward' | 'move_backward' | 'tilt_up' | 'tilt_down' | 'hold_steady' | 'subject_left' | 'subject_right' | 'improve_lighting' | 'ready_to_record' | 'start_recording' | 'stop_recording';
export type DirectorGuidance = { command: DirectorCommand; message: string; ready: boolean; confidence: number; personalized?: boolean };

function directorCommand(raw: any): DirectorCommand {
  if (raw?.ready) return 'ready_to_record';
  switch (raw?.arrow_direction) {
    case 'left': return 'move_left';
    case 'right': return 'move_right';
    case 'forward': return 'move_forward';
    case 'back': return 'move_backward';
    case 'up': return 'tilt_up';
    case 'down': return 'tilt_down';
    default: return 'hold_steady';
  }
}

async function currentUser() {
  const client = getSupabase();
  // This runs in the client. Project and storage access are still enforced by
  // Supabase RLS; reading the refreshed local session avoids an Auth network
  // round trip every time a project is loaded or saved.
  const { data: { session }, error } = await client.auth.getSession();
  if (/auth session missing|session not found/i.test(error?.message || '')) {
    throw new Error('Please sign in on this device before creating or editing projects.');
  }
  if (error) throw error;
  if (!session?.user) throw new Error('Please sign in on this device before creating or editing projects.');
  return session.user;
}

/** The storage path of a project's cover frame: the first kept clip, in shot order. */
export function coverFramePath(project: any): string | null {
  const clips = (project?.clips || []).filter((clip: any) => clip?.frame_storage_path);
  if (!clips.length) return null;
  clips.sort((a: any, b: any) => (Number(a.shot_index) || 0) - (Number(b.shot_index) || 0));
  return clips[0].frame_storage_path;
}

/**
 * Give each project a thumbnail from its own footage. Older exports stored a stock template
 * photo as the thumbnail, which looked like someone else's reel, so those are never shown.
 */
async function attachCoverFrames(projects: any[]) {
  const paths = projects.map(coverFramePath).filter((path): path is string => !!path);
  let urls = new Map<string, string>();
  if (paths.length) {
    try { urls = await signMediaPaths(paths); } catch { /* fall back to the placeholder icon */ }
  }
  return projects.map((project) => {
    const path = coverFramePath(project);
    return { ...project, thumbnail_url: (path && urls.get(path)) || null };
  });
}

async function signMediaPaths(paths: string[]) {
  const now = Date.now();
  const urls = new Map<string, string>();
  const missing: string[] = [];
  for (const path of [...new Set(paths)]) {
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAt > now) urls.set(path, cached.url);
    else {
      signedUrlCache.delete(path);
      missing.push(path);
    }
  }
  if (!missing.length) return urls;

  const { data, error } = await getSupabase().storage.from('project-media')
    .createSignedUrls(missing, 3600);
  if (error) throw error;
  for (const item of data || []) {
    if (!item.path || !item.signedUrl) continue;
    urls.set(item.path, item.signedUrl);
    signedUrlCache.set(item.path, { url: item.signedUrl, expiresAt: now + SIGNED_URL_CACHE_TTL_MS });
  }
  // Keep the in-memory cache bounded on long-running sessions.
  while (signedUrlCache.size > 500) {
    const oldestPath = signedUrlCache.keys().next().value;
    if (!oldestPath) break;
    signedUrlCache.delete(oldestPath);
  }
  return urls;
}

/**
 * Wakes the backend without blocking the UI. Pass `foreground` when the user is
 * waiting on the result, so a slow wake-up shows "Waking up the server…".
 */
async function warmBackend(options: { foreground?: boolean } = {}): Promise<void> {
  if (!BASE) return;
  if (backendWarmupRequest) {
    return options.foreground ? trackBackendCall(() => backendWarmupRequest as Promise<void>) : backendWarmupRequest;
  }
  if (Date.now() - backendHealthyAt < 5 * 60 * 1000) return;
  if (options.foreground) return trackBackendCall(() => warmBackend());
  backendWarmupRequest = (async () => {
    try {
      const stored = JSON.parse(await AsyncStorage.getItem(BACKEND_WARM_KEY) || 'null');
      if (stored?.base === BASE && stored?.at && Date.now() - stored.at >= 0 && Date.now() - stored.at < 5 * 60 * 1000) {
        backendHealthyAt = stored.at;
        return;
      }
    } catch { /* Warm the service if local storage is unavailable. */ }
    const controller = new AbortController();
    // Render free services can take about a minute to wake; this wait stays in
    // the background and lets the health request finish when the service is up.
    const timeout = setTimeout(() => controller.abort(), 90000);
    try {
      const response = await fetch(`${BASE}/`, { signal: controller.signal });
      if (response.ok) markBackendAwake();
    } catch { /* The next feature request can retry the health check. */ }
    finally { clearTimeout(timeout); }
  })().finally(() => { backendWarmupRequest = null; });
  return backendWarmupRequest;
}

export async function getToken(): Promise<string | null> {
  if (!hasSupabaseConfig()) return null;
  const { data, error } = await getSupabase().auth.getSession();
  if (error) return null;
  return data.session?.access_token || null;
}

export async function getUser(): Promise<any | null> {
  if (!hasSupabaseConfig()) return null;
  const { data, error } = await getSupabase().auth.getSession();
  return error || !data.session?.user ? null : profile(data.session.user);
}

/** Removes what this device kept for a user (project list, project copies, style profile), so the next
 *  person on a shared device does not find them. Copies with edits not yet saved are kept. */
async function forgetUserCaches(userId: string) {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const remove: string[] = [];
    for (const key of keys) {
      if (key === `${PROJECT_LIST_PREFIX}${userId}` || key === `${PROJECT_INDEX_PREFIX}${userId}`
        || key === creatorStyleStorageKey(userId)) {
        remove.push(key);
      } else if (key.startsWith(`${PROJECT_CACHE_PREFIX}${userId}.`)) {
        let cached: CachedProject | null = null;
        try { cached = JSON.parse(await AsyncStorage.getItem(key) || 'null'); } catch { /* Unreadable: drop it. */ }
        if (!cached?.pending) remove.push(key);
      }
    }
    if (remove.length) await AsyncStorage.multiRemove(remove);
  } catch { /* Sign-out must still finish. */ }
}

export async function clearAuth() {
  if (hasSupabaseConfig()) {
    const { data } = await getSupabase().auth.getSession().catch(() => ({ data: { session: null } }) as any);
    const userId = data?.session?.user?.id;
    await getSupabase().auth.signOut();
    if (userId) await forgetUserCaches(userId);
  }
  await AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY, CREATOR_SKILL_KEY]);
}

async function request(path: string, opts: RequestInit = {}): Promise<any> {
  if (!BASE) {
    throw new Error('ReelDirector backend URL is not configured. Set REELDIRECTOR_API_URL in frontend/.env.local and rebuild.');
  }
  const token = await getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    // Analytics never shows the "waking up the server" banner.
    const call = () => fetch(`${BASE}/api${path}`, { ...opts, headers });
    res = path === '/events' ? await call() : await trackBackendCall(call);
  } catch {
    if (path !== '/events') track('api_unreachable', { path: path.split('?')[0] });
    throw friendlyServiceError('The service did not respond.');
  }
  // Any HTTP response, even an error, means the server is awake.
  markBackendAwake();
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    if (path !== '/events' && res.status !== 401) track('api_error', { path: path.split('?')[0], status: res.status });
    const msg = (data && (data.detail || data.message)) || `HTTP ${res.status}`;
    const message = typeof msg === 'string' ? msg : JSON.stringify(msg);
    const error = res.status === 429 || res.status >= 500 ? friendlyServiceError(message || `HTTP ${res.status}`) : new Error(message);
    throw Object.assign(error, { status: res.status });
  }
  return data;
}

// Visitors who have not signed in yet send visits and screens only (the server checks).
setAnalyticsSender((body) => request('/events', { method: 'POST', body: JSON.stringify(body), keepalive: true }));

/** A clip's preview copies (smooth slow motion, voice clean-up), for clean-up. */
function previewFiles(clip: any): string[] {
  return Object.values(clip?.previews || {}).flatMap((byKey: any) => Object.values(byKey || {})).filter((path): path is string => typeof path === 'string');
}

async function readProject(id: string) {
  const user = await currentUser();
  const cached = await readCachedProject(user.id, id);
  if (cached?.pending) {
    try {
      const { data: remote, error: readError } = await getSupabase().from('projects').select('data,updated_at')
        .eq('id', id).eq('user_id', user.id).maybeSingle();
      if (!readError && remote?.updated_at === cached.remoteUpdatedAt) {
        const { data: saved, error: saveError } = await getSupabase().from('projects').update({
          data: cached.project, updated_at: new Date().toISOString(),
        }).eq('id', id).eq('user_id', user.id).eq('updated_at', cached.remoteUpdatedAt).select('updated_at').maybeSingle();
        if (!saveError && saved?.updated_at) {
          await rememberProject(user.id, cached.project, saved.updated_at);
        }
      } else if (!readError && remote && remote.data?.updated_at === cached.project.updated_at) {
        // The write may have reached Supabase even if its response was lost.
        await rememberProject(user.id, cached.project, remote.updated_at || null);
      } else if (!readError) {
        await rememberProject(user.id, cached.project, cached.remoteUpdatedAt, true, true);
      }
    } catch { /* Keep the local copy until the account service is available. */ }
    const latestCache = await readCachedProject(user.id, id);
    if (latestCache?.pending) return {
      ...latestCache.project, local_recovery: true,
      ...(latestCache.conflict ? { local_sync_conflict: true } : { local_sync_pending: true }),
    };
  }

  let data: any;
  try {
    const result = await getSupabase().from('projects').select('data,updated_at')
      .eq('id', id).eq('user_id', user.id).maybeSingle();
    if (result.error) throw result.error;
    data = result.data;
    if (!data?.data) throw new Error('Project not found');
  } catch (error) {
    if (cached) return {
      ...cached.project,
      local_recovery: true,
      ...(cached.pending ? cached.conflict ? { local_sync_conflict: true } : { local_sync_pending: true } : {}),
    };
    throw friendlyServiceError(error);
  }
  const project = data.data;
  await rememberProject(user.id, project, data.updated_at || project.updated_at || null);
  const assets: { path: string; apply: (url: string | null) => void }[] = [];
  if (project.export?.storage_path) assets.push({ path: project.export.storage_path, apply: (url) => { project.export.url = url; } });
  if (project.soundtrack?.storage_path) assets.push({ path: project.soundtrack.storage_path, apply: (url) => { project.soundtrack.signed_url = url; } });
  if (project.voiceover?.storage_path) assets.push({ path: project.voiceover.storage_path, apply: (url) => { project.voiceover.signed_url = url; } });
  for (const track of (project.edit_json?.tracks || []).filter((value: any) => value.kind === 'overlay')) {
    for (const item of track.items || []) if (item.src) assets.push({ path: item.src, apply: (url) => { item.signed_url = url; } });
  }
  for (const clip of project.clips || []) {
    if (clip.video_storage_path) assets.push({ path: clip.video_storage_path, apply: (url) => { clip.video_url = url; } });
    // Preview copies (smooth slow motion, voice clean-up) made for the current recording.
    for (const [key, path] of Object.entries(clip.previews?.[clip.video_storage_path] || {})) {
      if (typeof path === 'string') assets.push({ path, apply: (url) => { clip.preview_urls = { ...(clip.preview_urls || {}), [key]: url }; } });
    }
    if (clip.frame_storage_path) assets.push({ path: clip.frame_storage_path, apply: (url) => { clip.frame_url = url; } });
  }
  if (assets.length) {
    try {
      const urlByPath = await signMediaPaths(assets.map((asset) => asset.path));
      for (const asset of assets) asset.apply(urlByPath.get(asset.path) || null);
    } catch {
      // Metadata is still useful when storage is briefly unavailable.
      for (const asset of assets) asset.apply(null);
    }
  }
  return project;
}

async function updateProjectData(project: any) {
  const user = await currentUser();
  const previous = await readCachedProject(user.id, project.id);
  const baseRevision = previous?.remoteUpdatedAt || null;
  const timestamp = new Date(Math.max(Date.now(), (Date.parse(baseRevision || '') || 0) + 1)).toISOString();
  const projectToSave = { ...project, updated_at: timestamp };
  const locallySaved = await rememberProject(user.id, projectToSave, baseRevision, true);
  let update = getSupabase().from('projects').update({ data: withoutTemporaryUrls(projectToSave), updated_at: timestamp })
    .eq('id', project.id).eq('user_id', user.id);
  if (baseRevision) update = update.eq('updated_at', baseRevision) as typeof update;
  let data: any = null;
  let error: any = null;
  try {
    const result = await update.select('updated_at').maybeSingle();
    data = result.data;
    error = result.error;
  } catch (saveError) {
    error = saveError;
  }
  if (error || !data?.updated_at) {
    if (locallySaved) {
      const message = !error
        ? 'This project changed elsewhere. Your latest changes are safe on this device, but could not sync automatically.'
        : 'Your changes are saved on this device. Reopen this project when you are back online to sync them.';
      const offline = new Error(message) as Error & { localSaved?: boolean };
      offline.localSaved = true;
      throw offline;
    }
    throw friendlyServiceError(error || new Error('Could not save this project.'));
  }
  await rememberProject(user.id, projectToSave, data.updated_at);
}

async function createProjectOnce(payload: any) {
  const user = await currentUser();
  const pendingKey = `${PENDING_CREATE_PREFIX}${user.id}`;
  const payloadKey = JSON.stringify(payload);
  let pending: { id: string; payload: string } | null = null;
  try { pending = JSON.parse(await AsyncStorage.getItem(pendingKey) || 'null'); } catch { /* Start a new draft key. */ }
  const id = pending?.payload === payloadKey ? pending.id : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
  try { await AsyncStorage.setItem(pendingKey, JSON.stringify({ id, payload: payloadKey })); } catch { /* In-memory de-duplication still protects this attempt. */ }
  const now = new Date().toISOString();
  const project = {
    id, user_id: user.id, ...payload, status: 'draft', storyboard: null,
    scene_map: null, clips: [], export_url: null, thumbnail_url: null,
    created_at: now, updated_at: now,
  };
  let error: any = null;
  try {
    const result = await getSupabase().from('projects').insert({
      id, user_id: user.id, data: project, created_at: now, updated_at: now,
    });
    error = result.error;
  } catch (insertError) {
    error = insertError;
  }
  if (error) {
    // A retry after a lost response may hit the same row created by the first attempt.
    let existing: any = null;
    try {
      const lookup = await getSupabase().from('projects').select('data,updated_at')
        .eq('id', id).eq('user_id', user.id).maybeSingle();
      if (lookup.error) throw lookup.error;
      existing = lookup.data;
    } catch (lookupError) {
      throw friendlyServiceError(lookupError || error);
    }
    if (!existing?.data) throw friendlyServiceError(error);
    await AsyncStorage.removeItem(pendingKey).catch(() => {});
    await rememberProject(user.id, existing.data, existing.updated_at || null);
    void rememberCreatorStyleChoice(existing.data);
    return existing.data;
  }
  await AsyncStorage.removeItem(pendingKey).catch(() => {});
  await rememberProject(user.id, project, now);
  void rememberCreatorStyleChoice(project);
  return project;
}

async function deleteStoredFrames(paths: string[]) {
  if (!paths.length || !hasSupabaseConfig()) return;
  paths.forEach((path) => signedUrlCache.delete(path));
  const { error } = await getSupabase().storage.from('project-media').remove(paths);
  if (error) console.warn('Unable to remove stored frame images:', error.message);
}

async function saveAudioTrack(
  projectId: string,
  track: 'soundtrack' | 'voiceover',
  file: { uri: string; name: string; mimeType?: string; file?: Blob },
  extra: Record<string, unknown> = {},
) {
  const user = await currentUser();
  const project = await readProject(projectId);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || `${track}.mp3`;
  const storagePath = `${user.id}/${projectId}/audio/${stamp}-${safeName}`;
  const { File } = await import('expo-file-system');
  const bytes = file.file ? await file.file.arrayBuffer() : await new File(file.uri).arrayBuffer();
  logBeta('upload', 'started');
  const { error } = await getSupabase().storage.from('project-media').upload(storagePath, bytes, {
    contentType: mediaContentType('audio', file.mimeType, file.name), upsert: false,
  });
  if (error) { logBeta('upload', 'failed'); throw error; }
  const oldPath = project[track]?.storage_path;
  const audioTrack = { storage_path: storagePath, title: file.name, content_type: mediaContentType('audio', file.mimeType, file.name), ...extra };
  try {
    await updateProjectData({ ...project, [track]: audioTrack, updated_at: new Date().toISOString() });
  } catch (updateError) {
    logBeta('upload', 'failed');
    if (!(updateError as any)?.localSaved) await deleteStoredFrames([storagePath]);
    throw updateError;
  }
  logBeta('upload', 'completed');
  if (oldPath) await deleteStoredFrames([oldPath]);
  return { ...audioTrack, signed_url: (await readProject(projectId))[track]?.signed_url };
}

async function removeAudioTrack(projectId: string, track: 'soundtrack' | 'voiceover') {
  const project = await readProject(projectId);
  const oldPath = project[track]?.storage_path;
  const updated = { ...project };
  delete updated[track];
  await updateProjectData({ ...updated, updated_at: new Date().toISOString() });
  if (oldPath) await deleteStoredFrames([oldPath]);
}

export const PENDING_CLIP_QUALITY = {
  overall_score: null, blur_score: null, exposure_score: null, composition_score: null,
  stability_score: null, subject_visible: null, issues: [], recommendation: 'keep',
  review_available: false, review_pending: true,
  reason: 'Your clip is saved. Rating it now.',
};

/** A track in the music library (built-in, or added by the admin). */
export type LibraryTrack = {
  id: string; title: string; mood: string; bpm: number; duration: number;
  source: 'builtin' | 'custom'; license: string; credit: string; url: string;
};

/** A library track's play link: built-in tracks come from our server, added ones are signed links. */
export function libraryTrackUrl(track: LibraryTrack) {
  return track.url.startsWith('/') ? `${BASE}${track.url}` : track.url;
}

export const api = {
  musicLibrary: async (): Promise<{ moods: string[]; tracks: LibraryTrack[] }> => request('/music/library'),
  /** Use a library track as the project's music: a copy goes into the project, like an imported file. */
  useLibraryTrack: async (project_id: string, track: LibraryTrack) => {
    const url = libraryTrackUrl(track);
    const name = `${track.title}.m4a`;
    const extra = { library: { id: track.id, source: track.source, license: track.license, credit: track.credit, bpm: track.bpm } };
    if (Platform.OS === 'web') {
      const blob = await fetch(url).then((response) => {
        if (!response.ok) throw new Error('Could not download that track. Check your connection and try again.');
        return response.blob();
      });
      return saveAudioTrack(project_id, 'soundtrack', { uri: url, name, mimeType: 'audio/mp4', file: blob }, extra);
    }
    const { File, Paths } = await import('expo-file-system');
    const local = await File.downloadFileAsync(url, Paths.cache, { idempotent: true });
    return saveAudioTrack(project_id, 'soundtrack', { uri: local.uri, name, mimeType: 'audio/mp4' }, extra);
  },
  adminAddMusic: async (file: { uri: string; name: string; mimeType?: string; file?: Blob },
    details: { title: string; mood: string; license: string; credit: string; bpm: number }) => {
    const user = await currentUser();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'track.mp3';
    const storagePath = `${user.id}/music-uploads/${Date.now()}-${safeName}`;
    const { File } = await import('expo-file-system');
    const bytes = file.file ? await file.file.arrayBuffer() : await new File(file.uri).arrayBuffer();
    const { error } = await getSupabase().storage.from('project-media').upload(storagePath, bytes, {
      contentType: mediaContentType('audio', file.mimeType, file.name), upsert: false,
    });
    if (error) throw error;
    return request('/admin/music', { method: 'POST', body: JSON.stringify({ storage_path: storagePath, ...details }) });
  },
  adminRemoveMusic: async (trackId: string) => request(`/admin/music/${encodeURIComponent(trackId)}`, { method: 'DELETE' }),

  warmBackend,
  adminAccess: async () => request('/auth/me'),
  adminOverview: async () => request('/admin/overview'),
  adminAnalytics: async (days = 7) => request(`/admin/analytics?days=${days}`),
  adminTestAlert: async () => request('/admin/alerts/test', { method: 'POST' }),
  adminUsers: async (page = 1) => request(`/admin/users?page=${page}&per_page=20`),
  adminProjects: async (page = 1) => request(`/admin/projects?page=${page}&per_page=20`),
  deleteAccount: async () => request('/account', { method: 'DELETE' }),
  /** True when the signed-in account has not yet confirmed it is 18+ (e.g. Google/Apple sign-in). */
  needsAgeCheck: async (): Promise<boolean> => {
    const { data } = await getSupabase().auth.getSession();
    const user = data.session?.user;
    return !!user && !isAdultConfirmed(user.user_metadata);
  },
  /** Record that the user confirmed they are 18 or older (the birth date itself is not stored). */
  confirmAdult: async () => {
    const { error } = await getSupabase().auth.updateUser({ data: { adult_confirmed_at: new Date().toISOString() } });
    if (error) throw error;
    await getSupabase().auth.refreshSession().catch(() => null);
  },
  studioOverview: async () => request('/admin/studio/overview'),
  studioReferences: async (category = '', q = '') =>
    request(`/admin/references?category=${encodeURIComponent(category)}&q=${encodeURIComponent(q)}`),
  studioAddReference: async (body: { title?: string; category?: string; source_url?: string; notes?: string; frames?: string[]; source?: 'curated' | 'upload' }) =>
    request('/admin/references', { method: 'POST', body: JSON.stringify(body) }),
  studioUpdateReference: async (id: string, changes: { active?: boolean; title?: string; category?: string; notes?: string }) =>
    request(`/admin/references/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) }),
  studioDeleteReference: async (id: string) => request(`/admin/references/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  studioImportPexels: async (query: string, category: string, count = 3) =>
    request('/admin/references/import/pexels', { method: 'POST', body: JSON.stringify({ query, category, count }) }),
  studioImportInstagram: async (username: string, category: string, count = 3) =>
    request('/admin/references/import/instagram', { method: 'POST', body: JSON.stringify({ username, category, count }) }),
  studioChat: async (message: string, history: { role: 'user' | 'assistant'; content: string }[]) =>
    request('/admin/studio/chat', { method: 'POST', body: JSON.stringify({ message, history }) }),
  signup: async (email: string, password: string, name: string, adultConfirmedAt?: string) => {
    const creatorSkillLevel = await AsyncStorage.getItem(CREATOR_SKILL_KEY);
    const emailRedirectTo = Platform.OS === 'web' && typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : Linking.createURL('auth/callback');
    const { data, error } = await getSupabase().auth.signUp({
      email,
      password,
      options: {
        data: {
          name, full_name: name, creator_skill_level: isCreatorSkillLevel(creatorSkillLevel) ? creatorSkillLevel : 'beginner',
          ...(adultConfirmedAt ? { adult_confirmed_at: adultConfirmedAt } : {}),
        },
        emailRedirectTo,
      },
    });
    if (error) throw error;
    return { user: data.user ? profile(data.user) : null, requiresEmailConfirmation: !data.session };
  },
  login: async (email: string, password: string) => {
    const { data, error } = await getSupabase().auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!data.session) throw new Error('Confirm your email before signing in.');
    const savedLevel = data.user.user_metadata?.creator_skill_level;
    if (isCreatorSkillLevel(savedLevel)) {
      await AsyncStorage.setItem(CREATOR_SKILL_KEY, savedLevel);
    } else {
      const localLevel = await AsyncStorage.getItem(CREATOR_SKILL_KEY);
      try {
        const result = await getSupabase().auth.updateUser({ data: { creator_skill_level: isCreatorSkillLevel(localLevel) ? localLevel : 'beginner' } });
        if (result.error) throw result.error;
      } catch (error) {
        console.warn('Could not sync creator level yet:', error);
      }
    }
    return { user: profile(data.user) };
  },
  requestPasswordReset: async (email: string) => {
    const resetPath = '/(auth)/reset-password?mode=update';
    const redirectTo = Platform.OS === 'web' && typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback?${new URLSearchParams({ next: resetPath }).toString()}`
      : Linking.createURL('auth/callback', { queryParams: { next: resetPath } });
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    return { ok: true };
  },
  updatePassword: async (password: string) => {
    const { error } = await getSupabase().auth.updateUser({ password });
    if (error) throw error;
    // A new password should also end sign-ins on other devices (a stolen session among them).
    await getSupabase().auth.signOut({ scope: 'others' }).catch(() => undefined);
    return { ok: true };
  },
  me: async () => profile(await currentUser()),
  templates: async () => TEMPLATES,
  recommendProjectSettings: (title: string, purpose: string, language: string) => request('/projects/recommendations', {
    method: 'POST', body: JSON.stringify({ title, purpose, language }),
  }),
  createProject: (payload: any) => {
    const key = JSON.stringify(payload);
    const active = pendingProjectCreates.get(key);
    if (active) return active;
    const task = createProjectOnce(payload).then((project: any) => {
      track('project_created', { category: payload?.shoot_type || '' });
      return project;
    }).finally(() => pendingProjectCreates.delete(key));
    pendingProjectCreates.set(key, task);
    return task;
  },
  listProjects: async (limit = 200) => {
    const user = await currentUser();
    try {
      const { data, error } = await getSupabase().from('projects').select('data,updated_at')
        .eq('user_id', user.id).order('created_at', { ascending: false })
        .limit(Math.max(1, Math.min(200, Math.floor(limit))));
      if (error) throw error;
      const projects = (data || []).map((row: any) => row.data);
      for (const row of (data || []).slice(0, MAX_CACHED_PROJECTS).reverse()) {
        await rememberProject(user.id, row.data, row.updated_at || null);
      }
      void AsyncStorage.setItem(`${PROJECT_LIST_PREFIX}${user.id}`,
        JSON.stringify(projects.slice(0, MAX_CACHED_PROJECTS).map((project: any) => project.id))).catch(() => {});
      return attachCoverFrames(projects);
    } catch (error) {
      const local = await cachedProjects(user.id);
      if (local.length) return local.slice(0, Math.max(1, Math.min(200, Math.floor(limit)))).map((project: any) => ({ ...project, thumbnail_url: null }));
      throw friendlyServiceError(error);
    }
  },
  /** The last project list seen on this device, read from local storage only, for an instant first paint. */
  cachedProjectList: async (limit = MAX_CACHED_PROJECTS) => {
    try {
      const user = await currentUser();
      const ids = JSON.parse(await AsyncStorage.getItem(`${PROJECT_LIST_PREFIX}${user.id}`) || '[]') as string[];
      const entries = await Promise.all(ids.slice(0, limit).map((id) => readCachedProject(user.id, id)));
      // Instant first paint from this device: no network, so show placeholders, never a stock photo.
      return entries.flatMap((entry) => entry ? [{ ...entry.project, thumbnail_url: null }] : []);
    } catch {
      return [];
    }
  },
  getProject: readProject,
  saveEditSettings: async (id: string, settings: Record<string, any>) => {
    const project = await readProject(id);
    const updated = {
      ...project, edit_settings: settings, edit_json: toEditProject(project, settings),
      updated_at: new Date().toISOString(),
    };
    await updateProjectData(updated);
    void rememberCreatorStyleChoice(updated);
    return { ok: true };
  },
  /**
   * Save the timeline editor's document (edit_json version 2) together with the
   * per-shot settings derived from it, which older app builds still read.
   */
  saveEditDoc: async (id: string, editJson: Record<string, any>, settings: Record<string, any>) => {
    const project = await readProject(id);
    const updated = { ...project, edit_settings: settings, edit_json: editJson, updated_at: new Date().toISOString() };
    await updateProjectData(updated);
    void rememberCreatorStyleChoice(updated);
    return { ok: true };
  },
  /** Upload a B-roll image for the editor to place on its overlay track. Saving the item is the editor's job. */
  uploadBrollImage: async (project_id: string, file: { uri: string; name: string; mimeType?: string; file?: Blob; size?: number }) => {
    if (file.size && file.size > 20 * 1024 * 1024) throw new Error('Choose a B-roll image smaller than 20 MB.');
    const user = await currentUser();
    const picked = (file.mimeType || '').toLowerCase();
    if (picked && !picked.startsWith('image/') && picked !== 'application/octet-stream') throw new Error('Choose an image for the B-roll overlay.');
    const mimeType = mediaContentType('image', file.mimeType, file.name);
    const extension = (file.name.match(/\.([a-zA-Z0-9]{1,8})$/)?.[1] || (mimeType === 'image/png' ? 'png' : 'jpg')).toLowerCase();
    const path = `${user.id}/${project_id}/broll/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
    const { File } = await import('expo-file-system');
    const bytes = file.file ? await file.file.arrayBuffer() : await new File(file.uri).arrayBuffer();
    const { error } = await getSupabase().storage.from('project-media').upload(path, bytes, { contentType: mimeType, upsert: false });
    if (error) throw error;
    const signed = await signMediaPaths([path]);
    return { path, signed_url: signed.get(path) || null };
  },
  autoEdit: async (id: string, style: string, pacing = 'balanced') => request(`/projects/${encodeURIComponent(id)}/auto-edit`, {
    method: 'POST', body: JSON.stringify({ style, pacing }),
  }),
  /** "Edit for me": one AI plan of the clips (frames: what the app already sampled, e.g. uploads). */
  editForMe: async (id: string, clips: { shot_index: number; frames: { time: number; image: string }[] }[] = []) =>
    request(`/projects/${encodeURIComponent(id)}/edit-for-me`, {
      method: 'POST', body: JSON.stringify({ clips, language: await getLanguage() }),
    }),
  /** Whether this account may export the premium "Edit for me" styles. */
  premiumEdits: async (): Promise<boolean> => {
    try { return !!(await request('/auth/me'))?.premium_edits; } catch { return false; }
  },
  analyzeMusicBeats: async (id: string) => request(`/projects/${encodeURIComponent(id)}/beat-sync`, { method: 'POST' }),
  deleteProject: async (id: string) => {
    const user = await currentUser();
    const { data, error: readError } = await getSupabase().from('projects').select('data')
      .eq('id', id).eq('user_id', user.id).maybeSingle();
    if (readError) throw readError;
    if (!data?.data) throw new Error('Project not found');
    const project = data.data;
    const projectPrefix = `${user.id}/${id}/`;
    const paths: string[] = [
      ...(project.clips || []).flatMap((clip: any) => [clip.frame_storage_path, clip.video_storage_path, ...previewFiles(clip)]),
      project.soundtrack?.storage_path,
      project.voiceover?.storage_path,
      project.export?.storage_path,
      ...(project.edit_json?.tracks || []).flatMap((track: any) => (track.items || []).map((item: any) => item.src)),
    ].filter((path: unknown): path is string => typeof path === 'string' && path.startsWith(projectPrefix));
    // B-roll images removed in the editor stay in storage so undo can bring them
    // back; collect the whole folder so none are left behind.
    try {
      const { data: broll } = await getSupabase().storage.from('project-media').list(`${projectPrefix}broll`, { limit: 1000 });
      for (const file of broll || []) paths.push(`${projectPrefix}broll/${file.name}`);
    } catch { /* The known paths are still removed. */ }
    const { error } = await getSupabase().from('projects').delete()
      .eq('id', id).eq('user_id', user.id);
    if (error) throw error;
    await removeFromProjectIndex(user.id, id);
    await deleteStoredFrames([...new Set(paths)]);
    return { ok: true };
  },
  storyboard: async (id: string, force = false) => {
    if (!force) {
      const project = await readProject(id);
      if (project.storyboard?.length) return {
        storyboard: project.storyboard, storyboard_plan: project.storyboard_plan,
        script: project.script || '', ai_generated: project.storyboard_ai_generated,
        preserved_existing: true, cached: true,
      };
    }
    logBeta('storyboard', 'started');
    logBeta('ai_request', 'started');
    try {
      const result = await request(`/projects/${encodeURIComponent(id)}/storyboard`, {
        method: 'POST', body: JSON.stringify({ language: await getLanguage() }),
      });
      logBeta('storyboard', 'completed');
      logBeta('ai_request', 'completed');
      const project = await readProject(id).catch(() => null);
      if (project) void rememberCreatorStyleChoice({ ...project, storyboard: result?.storyboard || project.storyboard });
      return result;
    } catch (error) {
      logBeta('storyboard', 'failed');
      logBeta('ai_request', 'failed');
      throw error;
    }
  },
  scan: async (project_id: string, image_base64: string, frames: string[] = []) => {
    logBeta('scan', 'started');
    logBeta('ai_request', 'started');
    try {
      const result = await request('/scan', {
        method: 'POST', body: JSON.stringify({ project_id, frames: frames.length ? frames : [image_base64], language: await getLanguage() }),
      });
      // The backend saved the scan; refresh the cached revision so the next app save does not conflict.
      if (project_id) await readProject(project_id).catch(() => null);
      logBeta('scan', 'completed');
      logBeta('ai_request', 'completed');
      return result;
    } catch (error) {
      logBeta('scan', 'failed');
      logBeta('ai_request', 'failed');
      throw error;
    }
  },
  director: async (project_id: string, shot_index: number, image_base64?: string): Promise<DirectorGuidance> => {
    logBeta('ai_request', 'started');
    try {
      const raw = await request('/director/instruct', {
        method: 'POST', body: JSON.stringify({ project_id, shot_index, image_base64, language: await getLanguage() }),
      });
      logBeta('ai_request', 'completed');
      return {
        command: directorCommand(raw), message: String(raw?.instruction || 'Hold camera steady'),
        ready: !!raw?.ready, confidence: Math.max(0, Math.min(100, Number(raw?.confidence) || 0)),
        personalized: raw?.personalized !== false,
      };
    } catch (error) {
      logBeta('ai_request', 'failed');
      throw error;
    }
  },
  /**
   * Upload a just-recorded clip (and its poster frame) and add it to the project.
   * Rating happens separately (reviewClip / storeClipQuality) so the upload never waits for it.
   */
  saveClip: async (
    project_id: string,
    shot_index: number,
    poster_base64: string,
    duration_seconds: number,
    video: { uri?: string; blob?: Blob; mimeType?: string },
    brightness = 0,
    quality: any = PENDING_CLIP_QUALITY,
  ): Promise<{ clip_id: string; project: any; frame_storage_path: string | null; video_storage_path: string }> => {
    const user = await currentUser();
    const prefix = `${user.id}/${project_id}`;
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const frame_storage_path = poster_base64 ? `${prefix}/${stamp}.jpg` : null;
    if (!video.uri && !video.blob) throw new Error('The recorded video is missing. Record the shot again.');
    const inferredMimeType = video.uri?.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4';
    const mimeType = mediaContentType('video', video.mimeType || video.blob?.type || inferredMimeType, video.uri);
    const extension = mimeType === 'video/webm' ? 'webm' : mimeType === 'video/quicktime' ? 'mov' : 'mp4';
    const video_storage_path = `${prefix}/${stamp}.${extension}`;
    const uploaded: string[] = [];
    logBeta('upload', 'started');
    try {
      const storage = getSupabase().storage.from('project-media');
      const videoBytes = video.blob
        ? video.blob
        : await new (await import('expo-file-system')).File(video.uri!).arrayBuffer();
      const [frameUpload, videoUpload] = await Promise.all([
        frame_storage_path
          ? storage.upload(frame_storage_path, decode(poster_base64), { contentType: 'image/jpeg', upsert: false })
          : Promise.resolve(null),
        storage.upload(video_storage_path, videoBytes, { contentType: mimeType, upsert: false }),
      ]);
      if (frameUpload && !frameUpload.error && frame_storage_path) uploaded.push(frame_storage_path);
      if (!videoUpload.error) uploaded.push(video_storage_path);
      if (frameUpload?.error) throw frameUpload.error;
      if (videoUpload.error) throw videoUpload.error;

      const [project, signedByPath] = await Promise.all([
        readProject(project_id),
        signMediaPaths([...(frame_storage_path ? [frame_storage_path] : []), video_storage_path]),
      ]);
      const clip = {
        shot_index, clip_id: stamp, duration_seconds, quality,
        brightness: Math.max(-0.5, Math.min(0.5, brightness)), recorded_at: new Date().toISOString(),
        frame_storage_path, video_storage_path,
        frame_url: frame_storage_path ? signedByPath.get(frame_storage_path) || null : null,
        video_url: signedByPath.get(video_storage_path) || null,
      };
      const replacedClips = (project.clips || []).filter((item: any) => item.shot_index === shot_index);
      const clips = [...(project.clips || []).filter((item: any) => item.shot_index !== shot_index), clip];
      clips.sort((a: any, b: any) => a.shot_index - b.shot_index);
      const storyboard = project.storyboard || [];
      if (storyboard[shot_index]) storyboard[shot_index].status = 'captured';
      const savedProject = { ...project, clips, storyboard, status: 'shooting' };
      await updateProjectData(savedProject);
      logBeta('upload', 'completed');
      void deleteStoredFrames(replacedClips.flatMap((item: any) => [item.frame_storage_path, item.video_storage_path, ...previewFiles(item)]).filter(Boolean));
      return { clip_id: stamp, project: savedProject, frame_storage_path, video_storage_path };
    } catch (error) {
      logBeta('upload', 'failed');
      if (!(error as any)?.localSaved) await deleteStoredFrames(uploaded);
      throw error;
    }
  },
  /** AI review of 4–6 sampled frames: composition, framing and shot match, merged with the device scores. */
  reviewClip: async (
    project_id: string,
    shot_index: number,
    review: { frames: string[]; local_rating?: any; duration_seconds: number; brightness?: number; director_instruction?: string },
  ) => {
    const language = await getLanguage();
    logBeta('ai_request', 'started');
    try {
      const quality = await request('/clips/quality', {
        method: 'POST',
        body: JSON.stringify({ project_id, shot_index, language, ...review }),
      });
      logBeta('ai_request', 'completed');
      return quality;
    } catch (error) {
      logBeta('ai_request', 'failed');
      throw error;
    }
  },
  /** Save a rating onto the clip it belongs to (if that take is still the current one). */
  storeClipQuality: async (project_id: string, shot_index: number, clip_id: string, quality: any, options: { kept?: boolean } = {}) => {
    const latest = await readProject(project_id);
    const current = (latest.clips || []).find((item: any) => item.clip_id === clip_id);
    if (!current) return null;
    current.quality = quality;
    if (latest.storyboard?.[shot_index]) {
      latest.storyboard[shot_index].status = shotStatusAfterRating(quality.recommendation, Boolean(options.kept));
    }
    await updateProjectData(latest);
    return latest;
  },
  /**
   * Stabilize a take: the server measures its shake once (a few seconds) and the path is
   * kept on the clip. The preview and the export both remove the shake with it, so the
   * recording itself is never changed and switching back is instant.
   */
  stabilizeClip: async (project_id: string, clip_id: string): Promise<any> => {
    const project = await readProject(project_id);
    const clip = (project.clips || []).find((item: any) => item.clip_id === clip_id);
    if (!clip) return null;
    if (clip.stabilization) return api.setClipStabilized(project_id, clip_id, true);
    const path = clip.video_storage_path;
    const result = await request('/clips/stabilize', { method: 'POST', body: JSON.stringify({ project_id, video_storage_path: path }) });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const latest = await readProject(project_id);
      const current = (latest.clips || []).find((item: any) => item.clip_id === clip_id && item.video_storage_path === path);
      if (!current) return null; // retaken meanwhile
      Object.assign(current, { stabilization: result.stabilization, stabilized: true });
      try {
        await updateProjectData(latest);
        return latest;
      } catch (error) {
        if (attempt) throw error; // another save won the race: read again and retry once
      }
    }
    return null;
  },
  /**
   * A preview copy of a take with smooth slow motion and/or voice clean-up, so the editor
   * shows what the export will. Stored on the clip per recording, so a retake starts fresh.
   */
  clipPreview: async (project_id: string, clip_id: string, speed: number | null, clean_voice: boolean, reverse = false): Promise<any> => {
    const project = await readProject(project_id);
    const clip = (project.clips || []).find((item: any) => item.clip_id === clip_id);
    if (!clip) return null;
    const path = clip.video_storage_path;
    const result = await request('/clips/preview', { method: 'POST', body: JSON.stringify({ project_id, video_storage_path: path, speed, clean_voice, ...(reverse ? { reverse: true } : {}) }) });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const latest = await readProject(project_id);
      const current = (latest.clips || []).find((item: any) => item.clip_id === clip_id && item.video_storage_path === path);
      if (!current) { void deleteStoredFrames([result.storage_path]); return null; }
      current.previews = { [path]: { ...(current.previews?.[path] || {}), [result.key]: result.storage_path } };
      current.preview_urls = { ...(current.preview_urls || {}), [result.key]: result.url };
      try {
        await updateProjectData(latest);
        return latest;
      } catch (error) {
        if (attempt) throw error;
      }
    }
    return null;
  },
  /** Switch a take between stabilized and original. */
  setClipStabilized: async (project_id: string, clip_id: string, on: boolean): Promise<any> => {
    const project = await readProject(project_id);
    const clip = (project.clips || []).find((item: any) => item.clip_id === clip_id);
    if (!clip) return null;
    if (on && !clip.stabilization) return api.stabilizeClip(project_id, clip_id);
    if (Boolean(clip.stabilized) === on) return project;
    clip.stabilized = on;
    await updateProjectData(project);
    return project;
  },
  saveSoundtrack: async (project_id: string, file: { uri: string; name: string; mimeType?: string; file?: Blob }) =>
    saveAudioTrack(project_id, 'soundtrack', file),
  removeSoundtrack: async (project_id: string) => removeAudioTrack(project_id, 'soundtrack'),
  saveVoiceover: async (project_id: string, file: { uri: string; name: string; mimeType?: string; file?: Blob }) =>
    saveAudioTrack(project_id, 'voiceover', file),
  removeVoiceover: async (project_id: string) => removeAudioTrack(project_id, 'voiceover'),
  addBrollImage: async (project_id: string, file: { uri: string; name: string; mimeType?: string; file?: Blob; size?: number }, start: number, duration: number) => {
    if (file.size && file.size > 20 * 1024 * 1024) throw new Error('Choose a B-roll image smaller than 20 MB.');
    const user = await currentUser();
    const project = await readProject(project_id);
    const picked = (file.mimeType || '').toLowerCase();
    if (picked && !picked.startsWith('image/') && picked !== 'application/octet-stream') throw new Error('Choose an image for the B-roll overlay.');
    const mimeType = mediaContentType('image', file.mimeType, file.name);
    const extension = (file.name.match(/\.([a-zA-Z0-9]{1,8})$/)?.[1] || (mimeType === 'image/png' ? 'png' : 'jpg')).toLowerCase();
    const path = `${user.id}/${project_id}/broll/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
    const { File } = await import('expo-file-system');
    const bytes = file.file ? await file.file.arrayBuffer() : await new File(file.uri).arrayBuffer();
    const { error } = await getSupabase().storage.from('project-media').upload(path, bytes, { contentType: mimeType, upsert: false });
    if (error) throw error;
    const edit = project.edit_json || toEditProject(project, project.edit_settings || {});
    const overlay = edit.tracks.find((track: any) => track.kind === 'overlay');
    const item: { id: string; type: 'image'; src: string; start: number; duration: number; filter?: undefined;
      frame: { x: number; y: number; width: number; height: number; radius: number }; signed_url?: string | null } = {
      id: `broll-${Date.now()}`, type: 'image', src: path, start: Math.max(0, start), duration: Math.max(0.5, duration), filter: undefined,
      frame: { x: 70, y: 72, width: 38, height: 30, radius: 18 }, signed_url: null,
    };
    overlay.items.push(item);
    try {
      await updateProjectData({ ...project, edit_json: edit, updated_at: new Date().toISOString() });
    } catch (saveError) {
      if (!(saveError as any)?.localSaved) await deleteStoredFrames([path]);
      throw saveError;
    }
    const signed = await signMediaPaths([path]);
    item.signed_url = signed.get(path) || null;
    return item;
  },
  removeBroll: async (project_id: string, itemId: string) => {
    const project = await readProject(project_id);
    const edit = project.edit_json;
    const overlay = edit?.tracks?.find((track: any) => track.kind === 'overlay');
    if (!overlay) return;
    const removed = overlay.items.find((item: any) => item.id === itemId);
    overlay.items = overlay.items.filter((item: any) => item.id !== itemId);
    await updateProjectData({ ...project, edit_json: edit, updated_at: new Date().toISOString() });
    if (removed?.src) await deleteStoredFrames([removed.src]);
  },
  updateStoryboard: async (id: string, shots: any[]) => {
    const project = await readProject(id);
    for (let i = 0; i < shots.length; i++) {
      shots[i].index = i;
      shots[i].status ??= 'pending';
    }
    const updated = { ...project, storyboard: shots, storyboard_user_edited: true, updated_at: new Date().toISOString() };
    await updateProjectData(updated);
    void rememberCreatorStyleChoice(updated);
    return { storyboard: shots };
  },
  regenerateShot: async (id: string, shot_index: number, notes?: string) => {
    const shot = await request(`/projects/${encodeURIComponent(id)}/storyboard/regenerate`, {
      method: 'POST', body: JSON.stringify({ shot_index, notes, language: await getLanguage() }),
    });
    // The backend saved the project; refresh the cached revision so the next app save does not conflict.
    await readProject(id).catch(() => null);
    return shot;
  },
  retakeShot: async (id: string, shot_index: number) => {
    const project = await readProject(id);
    const removed = (project.clips || []).filter((clip: any) => clip.shot_index === shot_index);
    const clips = (project.clips || []).filter((clip: any) => clip.shot_index !== shot_index);
    const storyboard = project.storyboard || [];
    if (storyboard[shot_index]) storyboard[shot_index].status = 'pending';
    await updateProjectData({ ...project, clips, storyboard, updated_at: new Date().toISOString() });
    await deleteStoredFrames(removed.flatMap((clip: any) => [
      clip.frame_storage_path, clip.video_storage_path, ...previewFiles(clip),
    ]).filter(Boolean));
    return { ok: true, shot_index };
  },
  /** The user accepted the take for this shot (Keep): mark it captured, whatever the AI rated it. */
  keepShot: async (id: string, shot_index: number) => {
    const project = await readProject(id);
    const shot = project.storyboard?.[shot_index];
    const hasClip = (project.clips || []).some((clip: any) => Number(clip.shot_index) === shot_index);
    if (!shot || !hasClip || shot.status === 'captured') return project;
    shot.status = 'captured';
    await updateProjectData(project);
    return project;
  },
  setShotSkipped: async (id: string, shot_index: number, skipped: boolean) => {
    const project = await readProject(id);
    const storyboard = project.storyboard || [];
    if (storyboard[shot_index]) storyboard[shot_index].status = skipped ? 'skipped' : 'pending';
    await updateProjectData({ ...project, storyboard, updated_at: new Date().toISOString() });
    return { ok: true };
  },
  export: async (
    id: string,
    opts: {
      aspect_ratio?: string; fit_mode?: string; resolution?: string; fps?: number; editing_style?: string;
      clip_order?: number[]; clip_edits?: Record<string, any>[];
      caption_edits?: Record<string, any>[];
      segments?: Record<string, any>[]; text_items?: Record<string, any>[]; audio_items?: Record<string, any>[]; look_intensity?: number;
      title_text?: string; title_font?: string; title_position?: string;
      title_color?: string; title_size?: string; music_volume?: number; voiceover_volume?: number; original_volume?: number;
      captions_enabled?: boolean; title_animation?: string;
      render_provider?: 'creatomate' | 'ffmpeg';
    } = {},
    onProgress?: (status: string, percent?: number) => void,
  ) => {
    const project = await readProject(id);
    const exportOptions: Record<string, any> = {
      ...(project.edit_settings || {}), ...opts,
      render_provider: opts.render_provider || project.edit_settings?.render_provider || 'ffmpeg', show_shot_titles: false,
      async_export: true,
    };
    if (typeof exportOptions.music_volume === 'number' && exportOptions.music_volume > 1) {
      exportOptions.music_volume /= 100;
    }
    if (typeof exportOptions.voiceover_volume === 'number' && exportOptions.voiceover_volume > 1) {
      exportOptions.voiceover_volume /= 100;
    }
    if (typeof exportOptions.original_volume === 'number' && exportOptions.original_volume > 1) {
      exportOptions.original_volume /= 100;
    }
    logBeta('render', 'started');
    logBeta('export', 'started');
    try {
      await warmBackend({ foreground: true });
      const result = await request(`/projects/${encodeURIComponent(id)}/export`, {
        method: 'POST', body: JSON.stringify(exportOptions),
      });
      if (!result?.job_id) {
        logBeta('render', 'completed');
        logBeta('export', 'completed');
        onProgress?.('completed');
        return result;
      }
      const startedAt = Date.now();
      let waitMs = 1500;
      while (Date.now() - startedAt < 15 * 60_000) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        const endpoint = result.provider === 'ffmpeg' ? 'render-jobs' : 'creatomate-renders';
        let status;
        try {
          status = await request(`/projects/${encodeURIComponent(id)}/${endpoint}/${result.job_id}`);
        } catch (error) {
          const code = (error as any)?.status;
          if (code === 401 || code === 403 || code === 404) throw error;
          onProgress?.('Reconnecting to your export…');
          waitMs = 5000;
          continue;
        }
        const percent = Number(status.progress);
        onProgress?.(status.phase || (status.status === 'FINALIZING' ? 'Saving your finished video…' : 'Rendering your reel…'),
          Number.isFinite(percent) && percent > 0 ? Math.min(100, percent) : undefined);
        if (status.status === 'COMPLETED') {
          logBeta('render', 'completed');
          logBeta('export', 'completed');
          onProgress?.('completed');
          return status.export;
        }
        if (status.status === 'FAILED') throw new Error(status.error || 'Could not finish this reel. Your clips are safe; please retry Export.');
        waitMs = Math.min(5000, Math.round(waitMs * 1.35));
      }
      throw new Error('Your export is still running in the background. Your clips are safe; return to Export to check it again.');
    } catch (error) {
      logBeta('render', 'failed');
      logBeta('export', 'failed');
      throw error;
    }
  },
};
