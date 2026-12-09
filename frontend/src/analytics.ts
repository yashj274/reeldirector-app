// Usage events for the admin dashboard: queued here and sent in small batches to
// POST /api/events (see backend/analytics.py). Never blocks or breaks the app.
import { Platform } from 'react-native';

type Event = { name: string; at: string; props?: Record<string, unknown>; ms?: number; ok?: boolean };
type Sender = (body: { session_id: string; platform: string; events: Event[] }) => Promise<unknown>;

const queue: Event[] = [];
let sender: Sender | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastScreen = '';
export const SESSION_ID = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
/** When this module loaded: close to when the app started. */
const STARTED_AT = Date.now();

/** api.ts registers how to send (it owns auth), which avoids an import cycle. */
export function setAnalyticsSender(send: Sender) {
  sender = send;
  schedule(2000);
}

export function track(name: string, props?: Record<string, unknown>, extra: { ms?: number; ok?: boolean } = {}) {
  try {
    if (queue.length >= 200) queue.shift();
    queue.push({ name, at: new Date().toISOString(), ...(props ? { props } : {}), ...extra });
    schedule(queue.length >= 20 ? 0 : 8000);
  } catch { /* analytics must never break the app */ }
}

/** Screen views, de-duplicated (Expo Router can re-render the same path). */
export function trackScreen(path: string) {
  if (!path || path === lastScreen) return;
  lastScreen = path;
  track('screen', { path });
}

/** Once, when the first screen is ready: how long the app took to open. */
let opened = false;
export function trackAppOpen() {
  if (opened) return;
  opened = true;
  const ms = Platform.OS === 'web' && typeof performance !== 'undefined' ? performance.now() : Date.now() - STARTED_AT;
  track('app_open', { build: (globalThis as any).__REELDIRECTOR_BUILD__ || '', ...visitSource() }, { ms: Math.round(ms) });
}

/** Where a web visit came from: the referring site (host only) and utm tags. */
function visitSource(): Record<string, string> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return {};
  const out: Record<string, string> = {};
  try {
    const referrer = document.referrer ? new URL(document.referrer).hostname : '';
    if (referrer && referrer !== window.location.hostname) out.referrer = referrer.replace(/^www\./, '');
    const params = new URLSearchParams(window.location.search);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
      const value = params.get(key);
      if (value) out[key] = value.slice(0, 60);
    }
  } catch { /* ignore */ }
  return out;
}

function schedule(delay: number) {
  if (timer) {
    if (delay > 0) return;
    clearTimeout(timer);
  }
  timer = setTimeout(() => { timer = null; void flush(); }, delay);
}

let flushing = false;
export async function flush() {
  if (!sender || flushing || !queue.length) return;
  flushing = true;
  const batch = queue.splice(0, 25);
  try {
    await sender({ session_id: SESSION_ID, platform: Platform.OS, events: batch });
  } catch (error: any) {
    // Signed out (401) or offline: keep the events for a later try, but never grow forever.
    if (error?.status !== 401 && queue.length < 150) queue.unshift(...batch);
  } finally {
    flushing = false;
    if (queue.length) schedule(15000);
  }
}

/** Crashes and unhandled errors on web and native. */
export function installErrorTracking() {
  const report = (message: unknown) => track('js_error', { message: String(message || 'Unknown error').slice(0, 300) });
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.addEventListener('error', (event) => report(event.message));
    window.addEventListener('unhandledrejection', (event) => report((event as PromiseRejectionEvent).reason?.message || (event as PromiseRejectionEvent).reason));
    window.addEventListener('pagehide', () => { void flush(); });
    return;
  }
  const errorUtils = (globalThis as any).ErrorUtils;
  if (errorUtils?.getGlobalHandler) {
    const previous = errorUtils.getGlobalHandler();
    errorUtils.setGlobalHandler((error: any, isFatal: boolean) => {
      report(error?.message || error);
      void flush();
      previous?.(error, isFatal);
    });
  }
}
