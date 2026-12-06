import { ComponentType, lazy, Suspense } from 'react';

import { BrandLoader } from '@/src/BrandLoader';

/**
 * Wraps a heavy screen in React.lazy so the web build puts it in its own
 * chunk, downloaded only when the user opens that screen.
 */
export function lazyScreen(load: () => Promise<{ default: ComponentType<any> }>) {
  const Screen = lazy(load);
  function LazyScreen(props: any) {
    return (
      <Suspense fallback={<BrandLoader testID="screen-loading" />}>
        <Screen {...props} />
      </Suspense>
    );
  }
  return LazyScreen;
}
