// Share the finished reel as a video FILE (not a link), so the phone's share sheet
// offers Instagram, TikTok, WhatsApp, YouTube and so on, and the video posts directly.
//
// Web: the Web Share API with files (iOS Safari, Android Chrome). Browsers only allow
// sharing right after a tap, and downloading the video can take longer than that, so
// the file is cached after the first download; if the browser refuses because the tap
// "expired", the caller asks the user to tap once more and the share is instant.
// Native: download to the cache, then open the system share sheet with expo-sharing.
import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';

export type ShareOutcome = 'shared' | 'cancelled' | 'needs-tap' | 'unsupported';

const webCache = new Map<string, File | globalThis.File>();

export function safeVideoName(title: string | undefined) {
  const base = (title || 'reel').trim().replace(/[^a-z0-9 _-]/gi, '').replace(/\s+/g, '-').slice(0, 60) || 'reel';
  return `${base}.mp4`;
}

/** True when this browser can share video files (so the share sheet shows Instagram etc.). */
export function canShareVideoFiles(): boolean {
  if (Platform.OS !== 'web') return true;
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function' || typeof globalThis.File !== 'function') return false;
  try {
    const probe = new globalThis.File([new Blob([''], { type: 'video/mp4' })], 'probe.mp4', { type: 'video/mp4' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

async function webFile(url: string, name: string): Promise<globalThis.File> {
  const cached = webCache.get(url);
  if (cached) return cached as globalThis.File;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download the video (${response.status}).`);
  const blob = await response.blob();
  const file = new globalThis.File([blob], name, { type: 'video/mp4' });
  webCache.set(url, file);
  return file;
}

/** Start downloading in the background so a later tap can share instantly (web only). */
export function prefetchVideoForShare(url: string, title?: string) {
  if (Platform.OS !== 'web' || !url || webCache.has(url) || !canShareVideoFiles()) return;
  void webFile(url, safeVideoName(title)).catch(() => { /* the tap will retry */ });
}

export async function shareVideoFile(url: string, title?: string): Promise<ShareOutcome> {
  const name = safeVideoName(title);
  if (Platform.OS === 'web') {
    if (!canShareVideoFiles()) return 'unsupported';
    const file = await webFile(url, name);
    try {
      await navigator.share({ files: [file], title: title || 'My reel' });
      return 'shared';
    } catch (error: any) {
      if (error?.name === 'AbortError') return 'cancelled';
      if (error?.name === 'NotAllowedError') return 'needs-tap';
      throw error;
    }
  }
  if (!(await Sharing.isAvailableAsync())) return 'unsupported';
  const local = await File.downloadFileAsync(url, new File(Paths.cache, name), { idempotent: true });
  await Sharing.shareAsync(local.uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4', dialogTitle: title || 'Share your reel' });
  return 'shared';
}
