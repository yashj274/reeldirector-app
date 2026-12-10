import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform } from 'react-native';
import { useVideoPlayer, type VideoPlayer } from 'expo-video';

/** One clip of the main track, as the player needs it. */
export type PlayItem = {
  id: string;
  uri: string | null;
  inPoint: number;
  outPoint: number;
  speed: number;
  volume: number;
  start: number;
  duration: number;
  /** Freeze frame: show the frame at inPoint for `duration`, no sound. */
  freeze?: boolean;
};

type Pending = { sourceTime: number; play: boolean };

const IS_WEB = Platform.OS === 'web';

/**
 * Web sound. Browsers refuse to start unmuted playback without a user gesture
 * (iPhone Safari: a gesture on that same <video> element). On web, expo-video
 * draws every player into the one persistent <video> of the preview's
 * VideoView and only swaps its `src` at a cut, so once that element has been
 * played inside a tap it may keep playing with sound across every later cut.
 * Until the first tap, web players start muted so nothing is blocked.
 */
let webSoundUnlocked = false;

/** The <video> elements expo-video's web player is drawing into (web only). */
function webVideos(player: VideoPlayer): HTMLVideoElement[] {
  const mounted = (player as unknown as { _mountedVideos?: Set<HTMLVideoElement> })._mountedVideos;
  return mounted ? [...mounted] : [];
}

/**
 * Call synchronously from a tap handler, after the normal play flow. Unmutes
 * the players and calls play() on any of their <video> elements that is still
 * paused (because its seek is waiting for the clip to load), so the browser
 * sees a play inside the gesture and lifts its sound restriction for that
 * element. The pending seek then lands as usual. No pause() here: expo-video's
 * web player re-broadcasts play/pause events to its elements, so a quick
 * play/pause/play in one tap could bounce back and forth.
 */
function unlockWebSound(players: VideoPlayer[]) {
  if (!IS_WEB) return;
  webSoundUnlocked = true;
  players.forEach((player) => {
    try { player.muted = false; } catch { /* released */ }
    webVideos(player).forEach((video) => {
      video.muted = false;
      if (!video.paused) return;
      try {
        const attempt = video.play();
        if (attempt && typeof attempt.catch === 'function') attempt.catch(() => { /* interrupted by a source change */ });
      } catch { /* released */ }
    });
  });
}

function configurePlayer(player: VideoPlayer) {
  player.loop = false;
  player.muted = IS_WEB && !webSoundUnlocked;
  player.timeUpdateEventInterval = 0.25;
  if (Platform.OS === 'android') {
    // The OnePlus 6T hit the Android heap limit while ExoPlayer buffered a
    // remote MP4. Bound both players so preloading the next cut stays light.
    player.bufferOptions = {
      preferredForwardBufferDuration: 3,
      minBufferForPlayback: 0.75,
      maxBufferBytes: 6 * 1024 * 1024,
      prioritizeTimeOverSizeThreshold: false,
    };
  } else if (Platform.OS === 'ios') {
    player.bufferOptions = { preferredForwardBufferDuration: 3 };
  }
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * Whether a player can take a seek and a play() now. Native players report it in
 * `status`. On the web expo-video only says 'readyToPlay' after `canplay`, which
 * iPhone Safari does not fire for a new file until something calls play(); waiting
 * for it froze the reel at a cut on first play. Metadata is enough to seek and play:
 * the browser then buffers and starts by itself.
 */
function isReady(player: VideoPlayer) {
  if (player.status === 'readyToPlay') return true;
  return IS_WEB && webVideos(player).some((video) => video.readyState >= 1 && !video.error);
}

/** play() that never throws or leaves an unhandled rejection (web: interrupted by a source change). */
function safePlay(player: VideoPlayer) {
  if (!IS_WEB) { try { player.play(); } catch { /* released */ } return; }
  webVideos(player).forEach((video) => {
    try {
      const attempt = video.play();
      if (attempt && typeof attempt.catch === 'function') attempt.catch(() => { /* retried by the stall check */ });
    } catch { /* released */ }
  });
}

function isActuallyPlaying(player: VideoPlayer) {
  if (!IS_WEB) return player.playing;
  const videos = webVideos(player);
  return videos.length > 0 && videos.some((video) => !video.paused);
}

/**
 * Web only: warm the browser's cache with the next clips. expo-video's web player
 * only loads a file once it is drawn into the preview's <video>, so without this
 * the next clip starts downloading at the cut. Hidden muted <video> elements fetch
 * the start of each upcoming file; the preview then finds it cached.
 */
const preloaders = new Map<string, HTMLVideoElement>();
function preloadOnWeb(wanted: { uri: string; at: number }[]) {
  if (!IS_WEB || typeof document === 'undefined') return;
  const keep = new Set(wanted.map((entry) => entry.uri));
  preloaders.forEach((video, uri) => {
    if (keep.has(uri)) return;
    video.removeAttribute('src');
    try { video.load(); } catch { /* detached */ }
    video.remove();
    preloaders.delete(uri);
  });
  wanted.forEach(({ uri, at }) => {
    if (preloaders.has(uri)) return;
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    Object.assign(video.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
    video.addEventListener('loadedmetadata', () => { if (at > 0.05) video.currentTime = at; }, { once: true });
    // iPhone Safari ignores preload until a video plays; a muted play is allowed and
    // makes it buffer. Pause as soon as it has started.
    video.addEventListener('playing', () => video.pause(), { once: true });
    video.src = uri;
    document.body.appendChild(video);
    preloaders.set(uri, video);
    try {
      video.load();
      const attempt = video.play();
      if (attempt && typeof attempt.catch === 'function') attempt.catch(() => { /* metadata still loads */ });
    } catch { /* unsupported */ }
  });
}

/**
 * Plays the main track as one continuous reel. Two players alternate: the
 * active one shows the current clip while the other preloads the next clip from
 * a different file, so a cut does not wait for a remote video to load. Clips
 * cut from the same file (split pieces, copies) reuse the active player.
 *
 * `position` is an Animated.Value in timeline seconds, updated every frame while
 * playing, for the playhead and timeline scroll. `time` is the same position as
 * React state, updated about ten times a second for overlays and labels.
 */
export function useReelPlayback(items: PlayItem[], masterVolume: number, onLoadError: () => void) {
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [activeIndex, setActiveIndexState] = useState(0);
  const [slot, setSlotState] = useState<0 | 1>(0);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaitingState] = useState(false);
  const [jumps, setJumps] = useState(0); // counts seeks and play starts, for the music to follow
  const [time, setTime] = useState(0);
  const position = useRef(new Animated.Value(0)).current;
  const indexRef = useRef(0);
  const slotRef = useRef<0 | 1>(0);
  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const freezeClock = useRef<{ index: number; at: number } | null>(null);
  const pending = useRef<Pending | null>({ sourceTime: items[0]?.inPoint || 0, play: false });
  const lastStateUpdate = useRef(0);
  const volumeRef = useRef(masterVolume);
  volumeRef.current = masterVolume;
  const errorRef = useRef(onLoadError);
  errorRef.current = onLoadError;
  const waitingRef = useRef(false);
  const stopAt = useRef<number | null>(null);
  // Last time the active clip's position moved, to spot a stall while playing.
  const progress = useRef({ source: -1, at: 0, retried: 0 });
  const kicked = useRef(false);

  const safeIndex = clamp(activeIndex, 0, Math.max(0, items.length - 1));
  const activeUri = items[safeIndex]?.uri ?? null;
  const nextUri = items.slice(safeIndex + 1).find((item) => item.uri && item.uri !== activeUri)?.uri ?? null;
  const uriA = slot === 0 ? activeUri : nextUri;
  const uriB = slot === 1 ? activeUri : nextUri;
  const playerA = useVideoPlayer(uriA, configurePlayer);
  const playerB = useVideoPlayer(uriB, configurePlayer);
  const playersRef = useRef<[VideoPlayer, VideoPlayer]>([playerA, playerB]);
  playersRef.current = [playerA, playerB];
  const urisRef = useRef<[string | null, string | null]>([uriA, uriB]);
  urisRef.current = [uriA, uriB];
  const player = slot === 0 ? playerA : playerB;

  const activePlayer = () => playersRef.current[slotRef.current];
  const setIndex = (index: number) => { indexRef.current = index; setActiveIndexState(index); };
  const setSlot = (value: 0 | 1) => { slotRef.current = value; setSlotState(value); };
  const setWaiting = (value: boolean) => {
    if (waitingRef.current === value) return;
    waitingRef.current = value;
    setWaitingState(value);
  };
  const resetProgress = () => { progress.current = { source: -1, at: Date.now(), retried: 0 }; };

  const publishTime = useCallback((value: number, force = false) => {
    timeRef.current = value;
    position.setValue(value);
    const now = Date.now();
    if (force || now - lastStateUpdate.current > 90) {
      lastStateUpdate.current = now;
      setTime(value);
    }
  }, [position]);

  const applyItemSettings = (target: VideoPlayer, item: PlayItem | undefined) => {
    if (!item) return;
    try {
      target.playbackRate = item.speed || 1;
      const volume = clamp((item.volume ?? 1) * volumeRef.current, 0, 1);
      target.volume = volume;
      // iPhone Safari ignores `volume` (always full), so a clip turned all the
      // way down must be muted to stay silent there.
      if (IS_WEB) target.muted = !webSoundUnlocked || volume <= 0;
    } catch { /* The player may be mid-release. */ }
  };

  /** Start the pending seek/play on the active player once it has loaded. */
  const applyPending = useCallback(() => {
    const target = playersRef.current[slotRef.current];
    const next = pending.current;
    if (!next) return;
    if (!isReady(target)) {
      // iPhone Safari loads nothing until play() is called on the element; ask once.
      if (IS_WEB && next.play && !kicked.current && webVideos(target).length) {
        kicked.current = true;
        safePlay(target);
      }
      return;
    }
    pending.current = null;
    kicked.current = false;
    const item = itemsRef.current[indexRef.current];
    applyItemSettings(target, item);
    target.currentTime = next.sourceTime;
    resetProgress();
    if (next.play) safePlay(target);
    else if (IS_WEB && isActuallyPlaying(target)) target.pause();
  }, []);

  /** Move to clip `index` at `sourceTime`, continuing to play if `play` is set. */
  const goTo = useCallback((index: number, sourceTime: number, play: boolean) => {
    const list = itemsRef.current;
    const item = list[index];
    if (!item) return;
    const current = activePlayer();
    const currentUri = urisRef.current[slotRef.current];
    const standby = 1 - slotRef.current as 0 | 1;
    resetProgress();
    if (item.uri && item.uri === currentUri && isReady(current)) {
      pending.current = null;
      setIndex(index);
      applyItemSettings(current, item);
      if (Math.abs(current.currentTime - sourceTime) > 0.06) current.currentTime = sourceTime;
      if (play && !isActuallyPlaying(current)) safePlay(current);
      if (!play && isActuallyPlaying(current)) current.pause();
      return;
    }
    if (isActuallyPlaying(current)) current.pause();
    kicked.current = false;
    pending.current = { sourceTime, play };
    if (item.uri && urisRef.current[standby] === item.uri) {
      // The next file is already loading in the other player: switch to it.
      setSlot(standby);
      setIndex(index);
      applyPending();
    } else {
      setIndex(index);
    }
   
  }, [applyPending]);

  const locateTime = (value: number) => {
    const list = itemsRef.current;
    if (!list.length) return null;
    const total = list[list.length - 1].start + list[list.length - 1].duration;
    const t = clamp(value, 0, total);
    let index = list.findIndex((item) => t < item.start + item.duration - 1e-6);
    if (index < 0) index = list.length - 1;
    const item = list[index];
    return { index, t, sourceTime: item.freeze ? item.inPoint : item.inPoint + clamp(t - item.start, 0, item.duration) * item.speed };
  };

  const seek = useCallback((value: number) => {
    if (!Number.isFinite(value)) return;
    const found = locateTime(value);
    if (!found) { publishTime(0, true); return; }
    publishTime(found.t, true);
    goTo(found.index, found.sourceTime, playingRef.current);
    setJumps((count) => count + 1);
  }, [goTo, publishTime]);

  const pause = useCallback(() => {
    playingRef.current = false;
    stopAt.current = null;
    setPlaying(false);
    setWaiting(false);
    if (pending.current) pending.current.play = false;
    try { activePlayer().pause(); } catch { /* released */ }
    publishTime(timeRef.current, true);
   
  }, [publishTime]);

  const play = useCallback(() => {
    const list = itemsRef.current;
    if (!list.length) return;
    const total = list[list.length - 1].start + list[list.length - 1].duration;
    const from = timeRef.current >= total - 0.05 ? 0 : timeRef.current;
    const found = locateTime(from);
    if (!found) return;
    playingRef.current = true;
    stopAt.current = null;
    setPlaying(true);
    setJumps((count) => count + 1);
    publishTime(found.t, true);
    goTo(found.index, found.sourceTime, true);
    // Still inside the tap: let the preview's <video> play with sound from now on.
    unlockWebSound(playersRef.current);
    if (IS_WEB) applyItemSettings(activePlayer(), itemsRef.current[indexRef.current]); // re-mute a silent clip
   
  }, [goTo, publishTime]);

  const toggle = useCallback(() => (playingRef.current ? pause() : play()), [pause, play]);

  /** Play from `from` and stop at `to` (timeline seconds): previews of a transition or a text animation. */
  const playRange = useCallback((from: number, to: number) => {
    publishTime(Math.max(0, from), true);
    play();
    stopAt.current = to;
  }, [play, publishTime]);

  // Advance at each clip's out point and drive the playhead every frame.
  useEffect(() => {
    if (!playing) return undefined;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (stopAt.current !== null && timeRef.current >= stopAt.current) {
        const end = stopAt.current;
        pause();
        publishTime(end, true);
        return;
      }
      if (pending.current) { applyPending(); setWaiting(true); return; }
      const list = itemsRef.current;
      const index = indexRef.current;
      const item = list[index];
      const current = activePlayer();
      if (!item) return;
      if (item.freeze) {
        // A still: hold the player on the frame and run the playhead on the wall clock.
        const now = performance.now();
        if (freezeClock.current?.index !== index) {
          freezeClock.current = { index, at: now - Math.max(0, timeRef.current - item.start) * 1000 };
          try { current.pause(); } catch { /* released */ }
        }
        setWaiting(false);
        const t = item.start + (now - freezeClock.current.at) / 1000;
        if (t < item.start + item.duration) { publishTime(t); return; }
        freezeClock.current = null;
        const next = list[index + 1];
        if (!next) {
          playingRef.current = false;
          setPlaying(false);
          publishTime(item.start + item.duration, true);
          return;
        }
        publishTime(next.start);
        goTo(index + 1, next.inPoint, true);
        return;
      }
      freezeClock.current = null;
      if (!isReady(current)) { setWaiting(true); return; }
      const sourceTime = current.currentTime;
      if (!Number.isFinite(sourceTime)) return;
      const ended = sourceTime >= item.outPoint - 0.03 || (!isActuallyPlaying(current) && sourceTime >= (current.duration || Infinity) - 0.1);
      if (ended) {
        const next = list[index + 1];
        if (!next) {
          current.pause();
          playingRef.current = false;
          setPlaying(false);
          setWaiting(false);
          publishTime(item.start + item.duration, true);
          return;
        }
        publishTime(next.start);
        goTo(index + 1, next.inPoint, true);
        return;
      }
      // Buffering: the clip should be playing but its position has not moved.
      // Show the spinner, nudge play() again, and as a last resort repeat the seek.
      const now = Date.now();
      if (Math.abs(sourceTime - progress.current.source) > 0.001) {
        progress.current = { source: sourceTime, at: now, retried: 0 };
        setWaiting(false);
      } else {
        const stalled = now - progress.current.at;
        if (stalled > 300) setWaiting(true);
        if (stalled > 1200 && progress.current.retried === 0) { progress.current.retried = 1; safePlay(current); }
        if (stalled > 6000 && progress.current.retried === 1) {
          progress.current.retried = 2;
          kicked.current = false;
          pending.current = { sourceTime: Math.max(item.inPoint, sourceTime), play: true };
        }
      }
      if (sourceTime < item.inPoint - 0.25) return; // a stale position from before the last seek
      publishTime(item.start + clamp((sourceTime - item.inPoint) / (item.speed || 1), 0, item.duration));
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, goTo, publishTime, applyPending]);

  // Web: fetch the next two files ahead of their cuts (native players preload by themselves).
  const preloadKey = useMemo(() => {
    const upcoming: { uri: string; at: number }[] = [];
    for (const item of items.slice(safeIndex + 1)) {
      if (!item.uri || item.uri === activeUri || upcoming.some((entry) => entry.uri === item.uri)) continue;
      upcoming.push({ uri: item.uri, at: item.inPoint });
      if (upcoming.length >= 2) break;
    }
    return JSON.stringify(upcoming);
  }, [items, safeIndex, activeUri]);
  useEffect(() => { preloadOnWeb(JSON.parse(preloadKey)); }, [preloadKey]);
  useEffect(() => () => preloadOnWeb([]), []);

  // Some players turn ready before a listener is attached; check now and then
  // so a pending seek is never left waiting.
  useEffect(() => {
    const timer = setInterval(() => { if (pending.current) applyPending(); }, 200);
    return () => clearInterval(timer);
  }, [applyPending]);

  // Players report readiness and errors; only the active one acts on them.
  useEffect(() => {
    const subscriptions = ([playerA, playerB] as const).map((target, index) => target.addListener('statusChange', ({ status }) => {
      if (index !== slotRef.current) {
        if (status === 'readyToPlay' && target.playing) target.pause();
        return;
      }
      if (status === 'readyToPlay') setWaiting(false);
      if (status === 'readyToPlay' || status === 'loading') applyPending();
      if (status === 'error') {
        pending.current = { sourceTime: itemsRef.current[indexRef.current]?.inPoint ?? 0, play: playingRef.current };
        errorRef.current();
      }
    }));
    // A player can be ready before this effect subscribes.
    applyPending();
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [playerA, playerB, applyPending]);

  // When the edit changes (trim, speed, reorder…), stay at the same timeline position.
  const itemsKey = useMemo(() => items.map((item) => `${item.id}|${item.uri}|${item.inPoint}|${item.outPoint}|${item.speed}|${item.volume}`).join(';'), [items]);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      if (items[0]) pending.current = { sourceTime: items[0].inPoint, play: false };
      applyPending();
      return;
    }
    seek(timeRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey]);

  useEffect(() => { applyItemSettings(activePlayer(), itemsRef.current[indexRef.current]); }, [masterVolume]);  

  return {
    player, activeIndex: safeIndex, playing, waiting: playing && waiting, jumps, time, position,
    getTime: () => timeRef.current, play, pause, toggle, seek, playRange,
  };
}
