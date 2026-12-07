import { Href, useRouter } from 'expo-router';
import { useCallback } from 'react';

import { goBackOr } from '@/src/goBack';

/** A back/close handler that still works when there is no history. See goBackOr. */
export function useGoBack(fallback: Href) {
  const router = useRouter();
  const key = typeof fallback === 'string' ? fallback : JSON.stringify(fallback);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback(() => goBackOr(router, fallback), [router, key]);
}
