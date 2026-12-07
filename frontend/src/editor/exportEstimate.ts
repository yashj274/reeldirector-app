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

/**
 * Seconds left, from how fast progress has moved so far. Falls back to the
 * initial estimate minus the time already spent until there is enough to go on.
 */
export function remainingSeconds(samples: ProgressSample[], startedAt: number, now: number, fallback: number) {
  const elapsed = Math.max(0, (now - startedAt) / 1000);
  const moving = samples.filter((sample) => sample.progress > 0);
  const first = moving[0];
  const last = moving[moving.length - 1];
  if (first && last && last.progress >= 10 && last.at - first.at >= 3000 && last.progress > first.progress) {
    const rate = (last.progress - first.progress) / ((last.at - first.at) / 1000); // percent per second
    const sinceLast = (now - last.at) / 1000;
    return Math.max(1, Math.round((100 - last.progress) / rate - sinceLast));
  }
  return Math.max(5, Math.round(fallback - elapsed));
}

export function formatRemaining(seconds: number) {
  if (seconds < 60) return `about ${Math.max(5, Math.round(seconds / 5) * 5)} s left`;
  const minutes = Math.round(seconds / 60);
  return `about ${minutes} min left`;
}
