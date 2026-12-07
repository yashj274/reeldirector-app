/**
 * The browser's camera permission, read without prompting. `unknown` means the browser cannot
 * say (no Permissions API, or it does not support the `camera` name, as in older Firefox/Safari).
 */
export type WebCameraPermission = 'granted' | 'prompt' | 'denied' | 'unknown';

type PermissionsLike = { query: (descriptor: { name: string }) => Promise<{ state: string; onchange?: unknown }> };
type NavigatorLike = { permissions?: PermissionsLike } | undefined;

function toState(state: unknown): WebCameraPermission {
  return state === 'granted' || state === 'prompt' || state === 'denied' ? state : 'unknown';
}

/**
 * Query the camera permission. `onChange` is called when the user changes it later
 * (for example allows it in site settings); the returned function stops listening.
 */
export async function watchWebCameraPermission(
  onChange?: (state: WebCameraPermission) => void,
  nav: NavigatorLike = typeof navigator === 'undefined' ? undefined : (navigator as unknown as NavigatorLike),
): Promise<{ state: WebCameraPermission; stop: () => void }> {
  const none = { state: 'unknown' as const, stop: () => {} };
  if (!nav?.permissions?.query) return none;
  try {
    const status: any = await nav.permissions.query({ name: 'camera' });
    if (!onChange) return { state: toState(status.state), stop: () => {} };
    const listener = () => onChange(toState(status.state));
    if (typeof status.addEventListener === 'function') {
      status.addEventListener('change', listener);
      return { state: toState(status.state), stop: () => status.removeEventListener('change', listener) };
    }
    status.onchange = listener;
    return { state: toState(status.state), stop: () => { if (status.onchange === listener) status.onchange = null; } };
  } catch {
    return none;
  }
}
