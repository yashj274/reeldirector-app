type BackRouter<Target> = { canGoBack(): boolean; back(): void; replace(target: Target): void };

/**
 * Go back if there is somewhere to go back to. When the page was refreshed or
 * opened from a link there is no history, and `router.back()` silently does
 * nothing, so open the fallback screen instead.
 */
export function goBackOr<Target>(router: BackRouter<Target>, fallback: Target) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
