// Time estimates for the export sheet. No React imports: tests run this in Node.

/**
 * A rough guess before the export starts reporting progress: the server prepares
 * each clip, then combines everything. Measured on the Render free instance.
 */
export function initialEstimate(reelSeconds: number, clips: number, resolution: '720p' | '1080p') {
  const perSecond = resolution === '1080p' ? 2.4 : 1.4;
  return Math.round(12 + clips * 3 + reelSeconds * perSecond);
}

export type ProgressSample = { at: number; progress: number }; // ms, 0 – 100

/** Need this much before an estimate means anything; until then the sheet says "Estimating…". */
export const MIN_ESTIMATE_MS = 5000;
export const MIN_ESTIMATE_PROGRESS = 3;
const SMOOTHING = 0.3;

/**
 * Seconds left from the average speed since the render first reported progress,
 * measured up to now (so a stall makes the estimate grow instead of freezing).
 * Using the whole run, not the last two samples, stops one fast or slow step from
 * swinging the estimate. Null while there is not enough data yet.
 */
export function rawRemainingSeconds(samples: ProgressSample[], now: number): number | null {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) return null;
  const elapsedMs = now - first.at;
  const gained = last.progress - first.progress;
  if (elapsedMs < MIN_ESTIMATE_MS || gained < MIN_ESTIMATE_PROGRESS) return null;
  if (last.progress >= 100) return 0;
  const rate = gained / (elapsedMs / 1000); // percent per second
  return (100 - last.progress) / rate;
}

export type Eta = { seconds: number; at: number } | null;

/**
 * The next value to show. Between updates the previous estimate counts down in
 * real time; each new measurement only pulls it part of the way, so the number
 * moves smoothly instead of jumping (60 s → 15 s → 5 min).
 */
export function nextEta(previous: Eta, samples: ProgressSample[], now: number): Eta {
  const raw = rawRemainingSeconds(samples, now);
  if (raw === null) return previous ? countDown(previous, now) : null;
  if (!previous) return { seconds: raw, at: now };
  const projected = countDown(previous, now).seconds;
  return { seconds: Math.max(0, projected + SMOOTHING * (raw - projected)), at: now };
}

function countDown(eta: NonNullable<Eta>, now: number) {
  return { seconds: Math.max(0, eta.seconds - (now - eta.at) / 1000), at: now };
}

/** Text for the sheet: "Estimating…" until there is enough data. */
export function etaLabel(eta: Eta) {
  return eta ? formatRemaining(eta.seconds) : 'Estimating…';
}

export function formatRemaining(seconds: number) {
  if (seconds < 7.5) return 'almost done';
  if (seconds < 60) return `about ${Math.max(5, Math.round(seconds / 5) * 5)} s left`;
  const minutes = Math.round(seconds / 60);
  return `about ${minutes} min left`;
}
