// Web only: the take review's player. iPhone Safari often shows black for a freshly
// recorded clip when play() is called before the file has loaded, so this player waits
// for the data, forces the first frame to draw, and keeps retrying playback.
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

export function WebClipVideo({ uri, muted, paused }: { uri: string | null; muted: boolean; paused: boolean }) {
  const host = useRef<View>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const state = useRef({ muted, paused });
  state.current = { muted, paused };

  useEffect(() => {
    const node = host.current as unknown as HTMLElement | null;
    if (!node || !uri) return;
    const el = document.createElement('video');
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.loop = true;
    el.muted = true; // start muted so autoplay is allowed; unmuted below when asked
    el.preload = 'auto';
    Object.assign(el.style, { width: '100%', height: '100%', objectFit: 'contain', background: '#000', display: 'block' });
    const tryPlay = () => {
      if (state.current.paused) return;
      el.muted = state.current.muted;
      const attempt = el.play();
      if (attempt?.catch) attempt.catch(() => { el.muted = true; void el.play().catch(() => {}); });
    };
    // A tiny seek makes Safari decode and draw the first frame even before playback starts.
    const firstFrame = () => { if (el.currentTime === 0) { try { el.currentTime = 0.001; } catch { /* not seekable yet */ } } };
    el.addEventListener('loadedmetadata', firstFrame);
    el.addEventListener('loadeddata', tryPlay);
    el.addEventListener('canplay', tryPlay);
    el.src = uri;
    node.appendChild(el);
    video.current = el;
    // Safari sometimes drops the first play request; retry briefly until it is playing.
    const retry = setInterval(() => { if (el.paused && !state.current.paused && el.readyState >= 2) tryPlay(); }, 400);
    const stopRetry = setTimeout(() => clearInterval(retry), 6000);
    return () => {
      clearInterval(retry);
      clearTimeout(stopRetry);
      el.pause();
      el.removeAttribute('src');
      try { el.load(); } catch { /* detached */ }
      el.remove();
      video.current = null;
    };
  }, [uri]);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    el.muted = muted;
    if (paused) el.pause();
    else void el.play().catch(() => { el.muted = true; void el.play().catch(() => {}); });
  }, [muted, paused]);

  return <View ref={host} pointerEvents="none" style={StyleSheet.absoluteFill} />;
}
