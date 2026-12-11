// Which data a build may connect to. Vercel preview builds (one per pull request) must never
// reach the real database or API: they run code that has not been reviewed yet. They connect
// only to separate preview resources (PREVIEW_SUPABASE_URL / PREVIEW_SUPABASE_PUBLISHABLE_KEY /
// PREVIEW_API_URL on Vercel, Preview scope); without those they connect to nothing.
// No React Native imports: tests run this file directly.
export type DataConfig = { isPreview: boolean; supabaseUrl: string; supabaseKey: string; apiUrl: string };

export function dataConfig(
  extra: Record<string, any>,
  publicEnv: { supabaseUrl?: string; supabaseKey?: string },
): DataConfig {
  if (extra.deployEnv === 'preview') {
    return {
      isPreview: true,
      supabaseUrl: String(extra.previewSupabaseUrl || ''),
      supabaseKey: String(extra.previewSupabaseKey || ''),
      apiUrl: String(extra.previewApiUrl || ''),
    };
  }
  return {
    isPreview: false,
    supabaseUrl: publicEnv.supabaseUrl || String(extra.supabaseUrl || ''),
    supabaseKey: publicEnv.supabaseKey || String(extra.supabasePublishableKey || ''),
    apiUrl: String(extra.backendUrl || ''),
  };
}
