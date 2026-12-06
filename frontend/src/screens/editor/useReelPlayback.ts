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
  const [time, setTime] = useState(0);
  const position = useRef(new Animated.Value(0)).current;
  const indexRef = useRef(0);
  const slotRef = useRef<0 | 1>(0);
  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const pending = useRef<Pending | null>({ sourceTime: items[0]?.inPoint || 0, play: false });
  const lastStateUpdate = useRef(0);
  const volumeRef = useRef(masterVolume);
  volumeRef.current = masterVolume;
  const errorRef = useRef(onLoadError);
  errorRef.current = onLoadError;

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
    if (!next || target.status !== 'readyToPlay') return;
    pending.current = null;
    const item = itemsRef.current[indexRef.current];
    applyItemSettings(target, item);
    target.currentTime = next.sourceTime;
    if (next.play) target.play();
   
  }, []);

  /** Move to clip `index` at `sourceTime`, continuing to play if `play` is set. */
  const goTo = useCallback((index: number, sourceTime: number, play: boolean) => {
    const list = itemsRef.current;
    const item = list[index];
    if (!item) return;
    const current = activePlayer();
    const currentUri = urisRef.current[slotRef.current];
    const standby = 1 - slotRef.current as 0 | 1;
    if (item.uri && item.uri === currentUri && current.status === 'readyToPlay') {
      pending.current = null;
      setIndex(index);
      applyItemSettings(current, item);
      if (Math.abs(current.currentTime - sourceTime) > 0.06) current.currentTime = sourceTime;
      if (play && !current.playing) current.play();
      if (!play && current.playing) current.pause();
      return;
    }
    if (current.playing) current.pause();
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
    return { index, t, sourceTime: item.inPoint + clamp(t - item.start, 0, item.duration) * item.speed };
  };

  const seek = useCallback((value: number) => {
    const found = locateTime(value);
    if (!found) { publishTime(0, true); return; }
    publishTime(found.t, true);
    goTo(found.index, found.sourceTime, playingRef.current);
   
  }, [goTo, publishTime]);

  const pause = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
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
    setPlaying(true);
    publishTime(found.t, true);
    goTo(found.index, found.sourceTime, true);
    // Still inside the tap: let the preview's <video> play with sound from now on.
    unlockWebSound(playersRef.current);
    if (IS_WEB) applyItemSettings(activePlayer(), itemsRef.current[indexRef.current]); // re-mute a silent clip
   
  }, [goTo, publishTime]);

  const toggle = useCallback(() => (playingRef.current ? pause() : play()), [pause, play]);

  // Advance at each clip's out point and drive the playhead every frame.
  useEffect(() => {
    if (!playing) return undefined;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (pending.current) { applyPending(); return; }
      const list = itemsRef.current;
      const index = indexRef.current;
      const item = list[index];
      const current = activePlayer();
      if (!item || current.status !== 'readyToPlay') return;
      const sourceTime = current.currentTime;
      if (!Number.isFinite(sourceTime)) return;
      const ended = sourceTime >= item.outPoint - 0.03 || (!current.playing && sourceTime >= (current.duration || Infinity) - 0.1);
      if (ended) {
        const next = list[index + 1];
        if (!next) {
          current.pause();
          playingRef.current = false;
          setPlaying(false);
          publishTime(item.start + item.duration, true);
          return;
        }
        publishTime(next.start);
        goTo(index + 1, next.inPoint, true);
        return;
      }
      if (sourceTime < item.inPoint - 0.25) return; // a stale position from before the last seek
      publishTime(item.start + clamp((sourceTime - item.inPoint) / (item.speed || 1), 0, item.duration));
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
   
  }, [playing, goTo, publishTime, applyPending]);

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
      if (status === 'readyToPlay') applyPending();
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
    player, activeIndex: safeIndex, playing, time, position,
    getTime: () => timeRef.current, play, pause, toggle, seek,
  };
}
