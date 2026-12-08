// Routes anyone can open without signing in. Everything else needs an account.
const PUBLIC_SEGMENTS = new Set(['(auth)', 'auth', 'privacy', 'terms']);

export function isPublicRoute(segments: string[]) {
  // The bare entry ("/") decides where to go by itself.
  return segments.length === 0 || PUBLIC_SEGMENTS.has(segments[0]);
}
