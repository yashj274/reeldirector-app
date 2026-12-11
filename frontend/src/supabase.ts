import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

import { dataConfig } from './deployEnv';

const extra = Constants.expoConfig?.extra ?? {};
const DATA = dataConfig(extra, {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL, supabaseKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});
/** A Vercel pull-request preview: never connected to the real data (src/deployEnv.ts). */
export const IS_PREVIEW_BUILD = DATA.isPreview;
export const SUPABASE_URL = DATA.supabaseUrl;
export const SUPABASE_PUBLISHABLE_KEY = DATA.supabaseKey;
export const API_URL = DATA.apiUrl;

let client: SupabaseClient | null = null;

export function hasSupabaseConfig() {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
}

export function getSupabase(): SupabaseClient {
  if (!hasSupabaseConfig()) {
    throw new Error('Supabase is not configured. Add the project URL and publishable key to frontend/.env.local, then restart the app.');
  }
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        ...(Platform.OS !== 'web' ? { storage: AsyncStorage } : {}),
        autoRefreshToken: true,
        persistSession: true,
        // The /auth/callback route exchanges confirmation codes on both web and native.
        // Avoid a second automatic exchange racing that route on web.
        detectSessionInUrl: false,
      },
    });

    if (Platform.OS !== 'web') {
      AppState.addEventListener('change', (state) => {
        if (state === 'active') client?.auth.startAutoRefresh();
        else client?.auth.stopAutoRefresh();
      });
    }
  }
  return client;
}
