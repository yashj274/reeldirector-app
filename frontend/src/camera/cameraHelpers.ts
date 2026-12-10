/** Camera helpers moved out of CameraScreen: lens / zoom options, frame reading, guide text. */
import { digitalCropRect } from '@/src/camera/zoom';

export type VideoFrame = { frameBase64: string; durationSeconds: number };

export type ZoomOption = { label: string; factor: number; value?: number; cameraZoom?: number; lens?: string; digitalOnly?: boolean };

export const WEB_DIGITAL_ZOOM_OPTIONS: ZoomOption[] = [1, 1.5, 2, 3].map((factor) => ({
  label: `${factor}x`, factor, digitalOnly: true,
}));

export const ANDROID_ZOOM_OPTIONS: ZoomOption[] = [
  { label: '1x', factor: 1, cameraZoom: 0 },
  { label: '2x', factor: 2, cameraZoom: 0.25 },
  { label: '3x', factor: 3, cameraZoom: 0.5 },
];

export function getWebZoomOptions(track: MediaStreamTrack): ZoomOption[] {
  try {
    const getCapabilities = (track as MediaStreamTrack & { getCapabilities?: () => any }).getCapabilities;
    const range = getCapabilities?.call(track)?.zoom;
    const min = Number(range?.min);
    const max = Number(range?.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) {
      return WEB_DIGITAL_ZOOM_OPTIONS;
    }
    const base = min <= 1 && max >= 1 ? 1 : min;
    return [0.5, 1, 1.5, 2, 3, 4]
      .map((factor) => ({ factor, value: factor === 1 ? base : base * factor }))
      .filter(({ value }) => value >= min && value <= max)
      .map(({ factor, value }) => ({ label: `${factor}x`, factor, value }));
  } catch {
    return WEB_DIGITAL_ZOOM_OPTIONS;
  }
}

export function getWebHardwareZoomRange(track: MediaStreamTrack) {
  try {
    const getCapabilities = (track as MediaStreamTrack & { getCapabilities?: () => any }).getCapabilities;
    const range = getCapabilities?.call(track)?.zoom;
    const min = Number(range?.min);
    const max = Number(range?.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null;
    return { base: min <= 1 && max >= 1 ? 1 : min, min, max };
  } catch {
    return null;
  }
}

export function getIosLensZoomOptions(lenses: string[]): ZoomOption[] {
  const options = lenses.flatMap((lens) => {
    const name = lens.toLowerCase().replace(/[_-]/g, ' ');
    if (name.includes('ultra wide') || name.includes('ultrawide')) return [{ label: '0.5x', factor: 0.5, lens }];
    if (name.includes('wide')) return [{ label: '1x', factor: 1, lens }];
    if (name.includes('tele')) return [{ label: 'Tele', factor: 2, lens }];
    return [];
  });
  return options.sort((a, b) => a.factor - b.factor);
}

export function drawCameraFrame(context: CanvasRenderingContext2D, video: HTMLVideoElement, width: number, height: number, zoomFactor: number) {
  const { sx, sy, sw, sh } = digitalCropRect(video.videoWidth, video.videoHeight, zoomFactor);
  context.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
}

export function movementArrow(movement?: string): string {
  switch (String(movement || 'static').toLowerCase().trim().replace(/[\s-]+/g, '_')) {
    case 'pan_left': return 'left';
    case 'pan_right': case 'tracking': case 'reveal': return 'right';
    case 'tilt_up': return 'up';
    case 'tilt_down': return 'down';
    case 'dolly_in': return 'forward';
    case 'dolly_out': return 'back';
    case 'orbit': return 'rotate_cw';
    default: return 'none';
  }
}

export function compactInstruction(shot: any, fallback: string) {
  const text = String(shot?.instruction || shot?.direction || '').split(/[.!?]/, 1)[0].trim();
  return text ? text.split(/\s+/).slice(0, 12).join(' ') : fallback;
}

export function readVideoFrame(file: File): Promise<VideoFrame> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    const cleanup = () => {
      video.onerror = null;
      video.onloadedmetadata = null;
      video.onseeked = null;
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
    };
    video.onerror = () => {
      cleanup();
      reject(new Error('The selected video could not be opened. Try recording it again.'));
    };
    video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        cleanup();
        reject(new Error('The selected video has no readable duration.'));
        return;
      }
      video.currentTime = Math.min(0.25, video.duration / 2);
    };
    video.onseeked = () => {
      try {
        const scale = Math.min(1, 512 / video.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not read a frame from the selected video.');
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frameBase64 = canvas.toDataURL('image/jpeg', 0.4).split(',', 2)[1];
        const durationSeconds = video.duration;
        cleanup();
        resolve({ frameBase64, durationSeconds });
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    video.src = url;
    video.load();
  });
}
