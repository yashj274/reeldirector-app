import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { VideoPlayer } from 'expo-video';

type Source = { uri: string } | object;
const cache = new Map<string, string>();

/** Web: draw one frame of a video file into a small JPEG. Needs the storage's CORS headers. */
function grabOnWeb(uri: string, at: number, width = 160): Promise<string> {
  const key = `${uri}@${at.toFixed(1)}`;
  const cached = cache.get(key);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const done = (error?: unknown) => {
      clearTimeout(timer);
      video.removeAttribute('src');
      try { video.load(); } catch { /* detached */ }
      if (error) reject(error);
    };
    const timer = setTimeout(() => done(new Error('Frame grab timed out')), 8000);
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.addEventListener('error', () => done(new Error('Frame grab failed')), { once: true });
    video.addEventListener('loadedmetadata', () => { video.currentTime = Math.min(Math.max(0, at), Math.max(0, (video.duration || at) - 0.05)); }, { once: true });
    video.addEventListener('seeked', () => {
      try {
        const height = Math.round(width * (video.videoHeight || 16) / (video.videoWidth || 9));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d')!.drawImage(video, 0, 0, width, height);
        const data = canvas.toDataURL('image/jpeg', 0.75);
        cache.set(key, data);
        resolve(data);
        done();
      } catch (error) { done(error); }
    }, { once: true });
    video.src = uri;
  });
}

/**
 * The frame under the playhead, for filter swatches. Falls back to the clip's
 * saved frame when a frame cannot be grabbed (offline, no CORS, old browsers).
 */
export function useFrameGrab(player: VideoPlayer | null, uri: string | null | undefined, sourceTime: number, fallback: string | null | undefined) {
  const [source, setSource] = useState<Source | null>(fallback ? { uri: fallback } : null);
  const rounded = Math.round(sourceTime * 10) / 10;
  useEffect(() => {
    let alive = true;
    setSource(fallback ? { uri: fallback } : null);
    if (!uri) return undefined;
    if (Platform.OS === 'web') {
      grabOnWeb(uri, rounded).then((data) => { if (alive) setSource({ uri: data }); }).catch(() => {});
    } else if (player) {
      player.generateThumbnailsAsync([rounded], { maxWidth: 200 })
        .then(([thumbnail]) => { if (alive && thumbnail) setSource(thumbnail); })
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [player, uri, rounded, fallback]);
  return source;
}
