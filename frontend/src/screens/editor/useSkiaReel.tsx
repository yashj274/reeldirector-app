// The GPU preview exists only in the phone app (useSkiaReel.native.tsx); the web uses useWebReel.
import type { ReactNode } from 'react';
import type { useWebReel, WebPlayItem } from './useWebReel';

export function useSkiaReel(
  _items: WebPlayItem[], _volume: number, _onError: () => void, _fit: 'cover' | 'contain',
): Omit<ReturnType<typeof useWebReel>, 'attachStage'> & { stage: ReactNode } {
  throw new Error('The Skia preview is only used in the phone app.');
}
