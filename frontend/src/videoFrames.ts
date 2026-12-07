// Web only: let the admin pick a reel video from their device and pull a few evenly
// spaced frames from it, so the AI can break the reel down. The video never leaves
// the browser; only the small JPEG frames are sent.
import { Platform } from 'react-native';
import { fitWithin } from '@/src/scanFrames';

export const REFERENCE_FRAME_COUNT = 8;

export function pickVideoFile(): Promise<File | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}

/** Times (seconds) of `count` frames spread across the clip, skipping the very first and last moments. */
export function frameTimes(duration: number, count = REFERENCE_FRAME_COUNT): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [0];
  const n = Math.max(1, Math.min(count, Math.floor(duration * 4) || 1));
  return Array.from({ length: n }, (_, i) => Math.min(duration - 0.05, ((i + 0.5) / n) * duration));
}

export async function extractFrames(file: File, count = REFERENCE_FRAME_COUNT): Promise<{ frames: string[]; duration: number }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('This video could not be read. Try an MP4 or MOV file.'));
    });
    const duration = video.duration;
    const size = fitWithin(video.videoWidth, video.videoHeight) || { width: video.videoWidth };
    const scale = 'width' in size ? size.width / video.videoWidth : size.height / video.videoHeight;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not read frames in this browser.');
    const frames: string[] = [];
    for (const time of frameTimes(duration, count)) {
      await new Promise<void>((resolve) => {
        const done = () => { video.removeEventListener('seeked', done); resolve(); };
        video.addEventListener('seeked', done);
        video.currentTime = time;
        setTimeout(done, 3000);
      });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.8));
    }
    return { frames, duration };
  } finally {
    URL.revokeObjectURL(url);
  }
}
