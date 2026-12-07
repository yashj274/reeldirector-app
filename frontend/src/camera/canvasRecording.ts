/** Helpers for recording the web camera through a canvas (used for digital zoom). */

type FrameCallbackVideo = {
  requestVideoFrameCallback?: (callback: (now: number, metadata: unknown) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

type AnimationFrames = {
  request: (callback: (now: number) => void) => number;
  cancel: (handle: number) => void;
};

const defaultAnimationFrames = (): AnimationFrames => ({
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
});

/** True when the browser can tell us about each new camera frame (Chrome, Safari 15.4+). */
export function supportsVideoFrameCallback(video: FrameCallbackVideo) {
  return typeof video.requestVideoFrameCallback === 'function'
    && typeof video.cancelVideoFrameCallback === 'function';
}

/**
 * Calls `draw` once now, then once per new camera frame. Uses requestVideoFrameCallback
 * when available, so every frame is drawn exactly once at the camera's own timing;
 * falls back to requestAnimationFrame. Returns a function that stops the loop.
 */
export function startVideoFrameLoop(
  video: FrameCallbackVideo,
  draw: () => void,
  animationFrames: AnimationFrames = defaultAnimationFrames(),
): { stop: () => void; usesVideoFrameCallback: boolean } {
  const usesVideoFrameCallback = supportsVideoFrameCallback(video);
  let handle: number | null = null;
  let stopped = false;
  const schedule = () => {
    if (stopped) return;
    handle = usesVideoFrameCallback
      ? video.requestVideoFrameCallback!(tick)
      : animationFrames.request(tick);
  };
  function tick() {
    if (stopped) return;
    draw();
    schedule();
  }
  draw();
  schedule();
  return {
    usesVideoFrameCallback,
    stop: () => {
      stopped = true;
      if (handle === null) return;
      if (usesVideoFrameCallback) video.cancelVideoFrameCallback!(handle);
      else animationFrames.cancel(handle);
      handle = null;
    },
  };
}

/** The camera track's actual frame rate, for canvas.captureStream; 30 when the browser does not say. */
export function captureFrameRateFor(settings: { frameRate?: number } | null | undefined, fallback = 30) {
  const rate = Number(settings?.frameRate);
  if (!Number.isFinite(rate) || rate <= 0) return fallback;
  return Math.min(120, Math.round(rate * 100) / 100);
}
