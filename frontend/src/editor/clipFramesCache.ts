// Frames sampled from clips the user just uploaded, kept in memory so "Edit for me"
// can send them to the AI without reading the videos again. Lost on reload (then the
// server uses each clip's poster frame instead).
export type CachedFrame = { time: number; image: string };

const cache = new Map<string, Map<number, CachedFrame[]>>();

export function rememberFrames(projectId: string, shotIndex: number, frames: CachedFrame[]) {
  if (!frames.length) return;
  const project = cache.get(projectId) ?? new Map<number, CachedFrame[]>();
  project.set(shotIndex, frames.slice(0, 6));
  cache.set(projectId, project);
}

export function framesFor(projectId: string) {
  const project = cache.get(projectId);
  return project ? [...project.entries()].map(([shot_index, frames]) => ({ shot_index, frames })) : [];
}
