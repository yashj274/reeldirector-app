import { ComponentType, lazy, Suspense } from 'react';
import { Platform } from 'react-native';

import { BrandLoader } from '@/src/BrandLoader';

const RELOAD_KEY = 'reeldirector-chunk-reload-at';
const loaders: (() => Promise<unknown>)[] = [];

/**
 * After the app has opened, download every screen's code in the background (one at a
 * time, when the browser is idle), so opening New Reel, the camera or the editor later
 * shows the screen at once instead of a loader.
 */
export function prefetchScreens() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const idle = (callback: () => void) => ((window as any).requestIdleCallback
    ? (window as any).requestIdleCallback(callback, { timeout: 3000 }) : setTimeout(callback, 300));
  const queue = [...loaders];
  const next = () => {
    const load = queue.shift();
    if (!load) return;
    load().catch(() => { /* fetched again on demand */ }).finally(() => idle(next));
  };
  setTimeout(() => idle(next), 1200);
}

/** Reload once (at most every minute) to pick up a new build; false if just tried. */
function reloadForNewBuild() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  let lastReload = 0;
  try { lastReload = Number(window.sessionStorage.getItem(RELOAD_KEY)) || 0; } catch { /* storage unavailable */ }
  if (Date.now() - lastReload <= 60_000) return false;
  try { window.sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* storage unavailable */ }
  window.location.reload();
  return true;
}

/**
 * An app tab left open across a deploy asks for screen files that no longer exist. Vercel now
 * answers those with 404 (vercel.json), but an older cached answer may still be the HTML page,
 * which the browser runs as script: "Unexpected token '<'". Either way, reload into the new build.
 */
export function recoverFromStaleBuild() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  window.addEventListener('error', (event) => {
    const file = String((event as ErrorEvent).filename || '');
    const message = String((event as ErrorEvent).message || '');
    if (file.includes('/_expo/static/js/') && /Unexpected token '<'|Unexpected token </.test(message)) reloadForNewBuild();
  });
}

/**
 * Load a screen chunk, retrying once. If it still fails on web, the app was
 * probably redeployed while open (old chunk files are gone), so reload the
 * page once to pick up the new build instead of showing a blank screen.
 */
async function loadWithRecovery(load: () => Promise<{ default: ComponentType<any> }>) {
  try {
    return await load();
  } catch (firstError) {
    try {
      return await load();
    } catch (error) {
      if (reloadForNewBuild()) return new Promise<never>(() => {});
      throw error ?? firstError;
    }
  }
}

/**
 * Wraps a heavy screen in React.lazy so the web build puts it in its own
 * chunk, downloaded only when the user opens that screen.
 */
export function lazyScreen(load: () => Promise<{ default: ComponentType<any> }>) {
  let pending: Promise<{ default: ComponentType<any> }> | null = null;
  const once = () => (pending ??= loadWithRecovery(load).catch((error) => { pending = null; throw error; }));
  loaders.push(once);
  const Screen = lazy(once);
  function LazyScreen(props: any) {
    return (
      <Suspense fallback={<BrandLoader testID="screen-loading" />}>
        <Screen {...props} />
      </Suspense>
    );
  }
  return LazyScreen;
}
