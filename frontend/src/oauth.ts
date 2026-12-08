// "Continue with Google" and "Continue with Apple", through Supabase Auth.
//
// Web: a normal redirect to the provider; Supabase sends the browser back to /auth/callback,
//      which finishes the session (that screen already handles codes and tokens).
// iOS + Apple: the native Sign in with Apple sheet (required by the App Store when other
//      social logins are offered), exchanged with Supabase via an ID token and nonce.
// Other native cases: the provider page opens in an in-app browser session that returns to
//      reeldirector://auth/callback, then the code or tokens are exchanged here.
//
// The buttons only appear for providers that are switched on in Supabase (Authentication →
// Providers), so nobody sees a button that leads to an error page.
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import { getSupabase, hasSupabaseConfig, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/src/supabase';

export type OAuthProvider = 'google' | 'apple';
export type OAuthResult = 'redirecting' | 'signed-in' | 'cancelled';

WebBrowser.maybeCompleteAuthSession();

let enabledCache: Promise<Record<OAuthProvider, boolean>> | null = null;

/** Which social providers are switched on in Supabase (public settings endpoint). */
export function enabledProviders(): Promise<Record<OAuthProvider, boolean>> {
  if (!hasSupabaseConfig()) return Promise.resolve({ google: false, apple: false });
  if (!enabledCache) {
    enabledCache = fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY } })
      .then((response) => (response.ok ? response.json() : {}))
      .then((settings: any) => ({
        google: Boolean(settings?.external?.google),
        apple: Boolean(settings?.external?.apple),
      }))
      .catch(() => {
        enabledCache = null; // try again next time
        return { google: false, apple: false };
      });
  }
  return enabledCache;
}

function callbackUrl() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return `${window.location.origin}/auth/callback`;
  return Linking.createURL('auth/callback');
}

async function finishFromUrl(url: string) {
  const [beforeHash, hash = ''] = url.split('#', 2);
  const query = new URLSearchParams(beforeHash.split('?')[1] || '');
  const fragment = new URLSearchParams(hash);
  const failure = query.get('error_description') || fragment.get('error_description');
  if (failure) throw new Error(failure);
  const auth = getSupabase().auth;
  const code = query.get('code');
  if (code) {
    const { error } = await auth.exchangeCodeForSession(code);
    if (error) throw error;
    return;
  }
  const accessToken = fragment.get('access_token') || query.get('access_token');
  const refreshToken = fragment.get('refresh_token') || query.get('refresh_token');
  if (accessToken && refreshToken) {
    const { error } = await auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (error) throw error;
    return;
  }
  throw new Error('Sign-in did not finish. Please try again.');
}

async function nativeAppleSignIn(): Promise<OAuthResult> {
  const rawNonce = Crypto.randomUUID() + Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
    if (!credential.identityToken) throw new Error('Apple did not return a sign-in token.');
    const auth = getSupabase().auth;
    const { error } = await auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce: rawNonce });
    if (error) throw error;
    // Apple shares the name only on the very first sign-in, so keep it.
    const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ').trim();
    if (name) await auth.updateUser({ data: { name, full_name: name } }).catch(() => {});
    return 'signed-in';
  } catch (error: any) {
    if (error?.code === 'ERR_REQUEST_CANCELED') return 'cancelled';
    throw error;
  }
}

export async function signInWithProvider(provider: OAuthProvider): Promise<OAuthResult> {
  const auth = getSupabase().auth;
  if (Platform.OS === 'web') {
    const { error } = await auth.signInWithOAuth({ provider, options: { redirectTo: callbackUrl() } });
    if (error) throw error;
    return 'redirecting';
  }
  if (provider === 'apple' && Platform.OS === 'ios' && (await AppleAuthentication.isAvailableAsync())) {
    return nativeAppleSignIn();
  }
  const redirectTo = callbackUrl();
  const { data, error } = await auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
  if (error) throw error;
  if (!data?.url) throw new Error('Could not start sign-in. Please try again.');
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return 'cancelled';
  await finishFromUrl(result.url);
  return 'signed-in';
}
