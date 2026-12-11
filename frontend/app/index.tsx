import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { getToken } from '@/src/api';
import { BrandLoader } from '@/src/BrandLoader';
import { isOnboarded } from '@/src/i18n';

export default function AppEntry() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    void Promise.all([getToken(), isOnboarded()])
      .then(([token, onboarded]) => {
        if (!active) return;
        if (!onboarded) router.replace('/(auth)/language');
        else router.replace(token ? '/(tabs)/dashboard' : ('/(auth)/welcome' as any));
      })
      .catch(() => {
        if (active) router.replace('/(auth)/welcome' as any);
      });
    return () => { active = false; };
  }, [router]);

  return <BrandLoader testID="app-entry" />;
}
