import { ComponentType, lazy, Suspense } from 'react';
import { Platform } from 'react-native';

import { BrandLoader } from '@/src/BrandLoader';

const RELOAD_KEY = 'reeldirector-chunk-reload-at';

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
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        let lastReload = 0;
        try { lastReload = Number(window.sessionStorage.getItem(RELOAD_KEY)) || 0; } catch { /* storage unavailable */ }
        if (Date.now() - lastReload > 60_000) {
          try { window.sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* storage unavailable */ }
          window.location.reload();
          return new Promise<never>(() => {});
        }
      }
      throw error ?? firstError;
    }
  }
}

/**
 * Wraps a heavy screen in React.lazy so the web build puts it in its own
 * chunk, downloaded only when the user opens that screen.
 */
export function lazyScreen(load: () => Promise<{ default: ComponentType<any> }>) {
  const Screen = lazy(() => loadWithRecovery(load));
  function LazyScreen(props: any) {
    return (
      <Suspense fallback={<BrandLoader testID="screen-loading" />}>
        <Screen {...props} />
      </Suspense>
    );
  }
  return LazyScreen;
}
