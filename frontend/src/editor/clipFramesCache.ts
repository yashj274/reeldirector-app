// Frames sampled from clips the user just uploaded, kept in memory so "Edit for me"
// can send them to the AI without reading the videos again. Lost on reload (then the
// server uses each clip's poster frame instead).
export type CachedFrame = { time: number; image: string };

const cache = new Map<string, Map<number, CachedFrame[]>>();

export function rememberFrames(projectId: string, shotIndex: number, frames: CachedFrame[]) {
  if (!frames.length) return;
  const project = cache.get(projectId) ?? new Map<number, CachedFrame[]>();
  // First, middle and last: enough for the AI when the server cannot read the clip itself,
  // and a small request from a phone.
  const picked = frames.length > 3 ? [frames[0], frames[Math.floor(frames.length / 2)], frames[frames.length - 1]] : frames;
  project.set(shotIndex, picked);
  cache.set(projectId, project);
}

export function framesFor(projectId: string) {
  const project = cache.get(projectId);
  return project ? [...project.entries()].map(([shot_index, frames]) => ({ shot_index, frames })) : [];
}
