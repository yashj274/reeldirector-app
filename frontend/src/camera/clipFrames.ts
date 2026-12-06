// Pulls 4–6 frames out of a just-recorded clip for the two-stage rating:
// a small greyscale thumbnail of each (plus a companion 0.1s later, for shake) for
// the on-device score, and a JPEG of each sampled frame for the AI review.
import { Platform } from 'react-native';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { decode as base64ToArrayBuffer } from 'base64-arraybuffer';
import { decode as decodeJpeg } from 'jpeg-js';

import { RATING_THUMB_WIDTH, REVIEW_FRAME_MAX_SIDE, sampleTimes, type RatedFrame } from '@/src/clipRating';
import { fitWithin, toGrayscale, type ScanThumb } from '@/src/scanFrames';

export type SampledClip = {
  frames: RatedFrame[];
  /** JPEG base64 (no data: prefix) of each sampled frame, in time order. */
  reviewFrames: string[];
  durationSeconds: number;
  elapsedMs: number;
};

type ClipSource = { uri?: string; blob?: Blob };

const SEEK_TIMEOUT_MS = 2500;
const LOAD_TIMEOUT_MS = 4000;

export async function sampleClip(source: ClipSource, durationHint: number): Promise<SampledClip> {
  const started = Date.now();
  const result = Platform.OS === 'web'
    ? await sampleOnWeb(source, durationHint)
    : await sampleOnDevice(source, durationHint);
  return { ...result, elapsedMs: Date.now() - started };
}

// ---------- Web: one hidden <video>, seeked to each time and drawn to a canvas ----------

function waitFor(video: HTMLVideoElement, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error(`video ${event} timed out`)); }, timeoutMs);
    const onEvent = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error('The clip could not be read for rating.')); };
    function cleanup() {
      clearTimeout(timer);
      video.removeEventListener(event, onEvent);
      video.removeEventListener('error', onError);
    }
    video.addEventListener(event, onEvent);
    video.addEventListener('error', onError);
  });
}

async function sampleOnWeb(source: ClipSource, durationHint: number) {
  const ownsUrl = !!source.blob;
  const url = source.blob ? URL.createObjectURL(source.blob) : source.uri;
  if (!url) throw new Error('No clip to rate.');
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.preload = 'auto';
  try {
    const loaded = waitFor(video, 'loadeddata', LOAD_TIMEOUT_MS);
    video.src = url;
    video.load();
    await loaded;
    // MediaRecorder WebM files often report an infinite duration; use the timer's.
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationHint;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new Error('The clip has no picture to rate.');

    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = RATING_THUMB_WIDTH;
    thumbCanvas.height = Math.max(1, Math.round(height * (RATING_THUMB_WIDTH / width)));
    const thumbContext = thumbCanvas.getContext('2d', { willReadFrequently: true });
    const scale = Math.min(1, REVIEW_FRAME_MAX_SIDE / Math.max(width, height));
    const reviewCanvas = document.createElement('canvas');
    reviewCanvas.width = Math.max(1, Math.round(width * scale));
    reviewCanvas.height = Math.max(1, Math.round(height * scale));
    const reviewContext = reviewCanvas.getContext('2d');
    if (!thumbContext || !reviewContext) throw new Error('This browser cannot read video frames.');

    const seek = async (time: number) => {
      if (Math.abs(video.currentTime - time) < 0.001) return;
      const seeked = waitFor(video, 'seeked', SEEK_TIMEOUT_MS);
      video.currentTime = time;
      await seeked;
    };
    const grabThumb = (): ScanThumb => {
      thumbContext.drawImage(video, 0, 0, thumbCanvas.width, thumbCanvas.height);
      const pixels = thumbContext.getImageData(0, 0, thumbCanvas.width, thumbCanvas.height).data;
      return toGrayscale(new Uint8Array(pixels.buffer), thumbCanvas.width, thumbCanvas.height);
    };

    const frames: RatedFrame[] = [];
    const reviewFrames: string[] = [];
    // Seek in time order so the browser decodes forwards as much as possible.
    for (const { time, companion } of sampleTimes(duration)) {
      try {
        await seek(time);
        const thumb = grabThumb();
        reviewContext.drawImage(video, 0, 0, reviewCanvas.width, reviewCanvas.height);
        const jpeg = reviewCanvas.toDataURL('image/jpeg', 0.7).split(',', 2)[1];
        let companionThumb: RatedFrame['companion'] = null;
        try {
          await seek(companion);
          companionThumb = { time: companion, thumb: grabThumb() };
        } catch { /* rate without this shake sample */ }
        frames.push({ time, thumb, companion: companionThumb });
        if (jpeg) reviewFrames.push(jpeg);
      } catch (error) {
        console.warn('Skipped a rating frame:', error);
      }
    }
    return { frames, reviewFrames, durationSeconds: duration };
  } finally {
    video.removeAttribute('src');
    video.load();
    if (ownsUrl) URL.revokeObjectURL(url);
  }
}

// ---------- iOS / Android: native thumbnails, resized and decoded in JS ----------

async function readGray(uri: string): Promise<ScanThumb | null> {
  const small = await manipulateAsync(uri, [{ resize: { width: RATING_THUMB_WIDTH } }], {
    compress: 0.85, format: SaveFormat.JPEG, base64: true,
  });
  const base64 = (small.base64 || '').replace(/^data:[^,]*,/, '');
  if (!base64) return null;
  const image = decodeJpeg(new Uint8Array(base64ToArrayBuffer(base64)), { useTArray: true, formatAsRGBA: true });
  return toGrayscale(image.data, image.width, image.height);
}

async function sampleOnDevice(source: ClipSource, durationHint: number) {
  if (!source.uri) throw new Error('No clip to rate.');
  const uri = source.uri;
  const duration = Math.max(0.2, durationHint);
  const thumbnailAt = (time: number) => VideoThumbnails.getThumbnailAsync(uri, { time: Math.round(time * 1000), quality: 0.8 });

  const samples = await Promise.all(sampleTimes(duration).map(async ({ time, companion }) => {
    try {
      const [main, after] = await Promise.all([
        thumbnailAt(time),
        thumbnailAt(companion).catch(() => null),
      ]);
      const fit = fitWithin(main.width, main.height, REVIEW_FRAME_MAX_SIDE);
      const [thumb, companionThumb, review] = await Promise.all([
        readGray(main.uri),
        after ? readGray(after.uri).catch(() => null) : Promise.resolve(null),
        manipulateAsync(main.uri, fit ? [{ resize: fit }] : [], { compress: 0.7, format: SaveFormat.JPEG, base64: true }),
      ]);
      if (!thumb) return null;
      const frame: RatedFrame = {
        time, thumb,
        companion: companionThumb && companionThumb.width === thumb.width && companionThumb.height === thumb.height
          ? { time: companion, thumb: companionThumb } : null,
      };
      return { frame, review: review.base64 || null };
    } catch (error) {
      console.warn('Skipped a rating frame:', error);
      return null;
    }
  }));
  const kept = samples.filter((sample): sample is NonNullable<typeof sample> => !!sample);
  return {
    frames: kept.map((sample) => sample.frame),
    reviewFrames: kept.map((sample) => sample.review).filter((frame): frame is string => !!frame),
    durationSeconds: duration,
  };
}
