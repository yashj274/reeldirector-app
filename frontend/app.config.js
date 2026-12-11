// IOS_PERSONAL_TEAM=1: build for a free Apple ID ("Personal Team", no $99 developer account).
// Free accounts cannot sign apps that use "Sign in with Apple" as a built-in capability, and the
// app ID must be unique to the person, so this switch turns that capability off and lets
// IOS_BUNDLE_ID set a personal ID. The Apple button still works through the web sign-in.
// See docs/IPHONE_FREE_INSTALL.md.
module.exports = ({ config }) => {
  const personalTeam = process.env.IOS_PERSONAL_TEAM === '1';
  const ios = { ...config.ios };
  if (personalTeam) {
    delete ios.usesAppleSignIn;
    ios.bundleIdentifier = process.env.IOS_BUNDLE_ID || 'com.reeldirector.personal';
  }
  return {
    ...config,
    ios,
    extra: {
      ...config.extra,
      backendUrl: process.env.REELDIRECTOR_API_URL || 'https://reeldirector-api.onrender.com',
      supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || '',
      supabasePublishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '',
      // Vercel sets VERCEL_ENV=preview for pull-request builds; see src/deployEnv.ts.
      deployEnv: process.env.VERCEL_ENV || '',
      previewSupabaseUrl: process.env.PREVIEW_SUPABASE_URL || '',
      previewSupabaseKey: process.env.PREVIEW_SUPABASE_PUBLISHABLE_KEY || '',
      previewApiUrl: process.env.PREVIEW_API_URL || '',
    },
  };
};
