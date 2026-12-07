import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import { audioEnd, fadeSpans, gainAt } from '@/src/editor/audioMix';
import type { AudioItem } from '@/src/editor/types';

export type TimelineAudio = { item: AudioItem; url: string };

const IS_WEB = Platform.OS === 'web';
/** Restart a track when it drifts this far (seconds) from the playhead. */
const DRIFT = 0.15;

// ---------------------------------------------------------------- web: Web Audio
// iPhone Safari ignores an <audio> element's volume, so levels and fades only
// work through a gain node. Files are decoded once and scheduled on the clock.

let context: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();

function audioContext() {
  if (!IS_WEB || typeof window === 'undefined') return null;
  const Context = window.AudioContext || (window as any).webkitAudioContext;
  if (!Context) return null;
  context ||= new Context();
  return context;
}

function decoded(url: string) {
  let entry = buffers.get(url);
  if (!entry) {
    const ctx = audioContext();
    entry = ctx ? fetch(url).then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.arrayBuffer();
    }).then((data) => new Promise<AudioBuffer>((resolve, reject) => ctx.decodeAudioData(data, resolve, reject)))
      .catch(() => { buffers.delete(url); return null; }) : Promise.resolve(null);
    buffers.set(url, entry);
  }
  return entry;
}

type WebVoice = { source: AudioBufferSourceNode; gain: GainNode; startedAt: number; from: number };

function scheduleWeb(track: TimelineAudio, buffer: AudioBuffer, from: number, reelEnd: number): WebVoice | null {
  const ctx = audioContext();
  const { item } = track;
  const end = audioEnd(item, reelEnd);
  if (!ctx || from >= end) return null;
  const now = ctx.currentTime + 0.03;
  const begin = Math.max(from, item.start);
  const at = (time: number) => now + (time - from);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true; // the export loops a short file too
  const gain = ctx.createGain();
  const { fadeIn, fadeOut } = fadeSpans(item, reelEnd);
  // The level envelope: the same corner points as gainAt, with linear ramps between.
  const points = [begin, item.start + fadeIn, end - fadeOut, end].filter((time) => time >= begin).sort((a, b) => a - b);
  gain.gain.setValueAtTime(gainAt(item, begin, reelEnd), at(begin));
  points.forEach((time) => gain.gain.linearRampToValueAtTime(gainAt(item, Math.min(time, end - 1e-3), reelEnd), at(time)));
  source.connect(gain).connect(ctx.destination);
  const offset = (item.inPoint + (begin - item.start)) % buffer.duration;
  source.start(at(begin), offset);
  source.stop(at(end));
  return { source, gain, startedAt: now, from };
}

// ---------------------------------------------------------------- the hook

/**
 * Plays the music and voiceover tracks in step with the preview: they start, stop
 * and jump with the playhead, pause while a clip buffers, and follow each track's
 * level and fades exactly as the export mixes them.
 */
export function useTimelineAudio(tracks: TimelineAudio[], reelEnd: number, active: boolean, jumps: number, getTime: () => number) {
  const live = useRef({ tracks, reelEnd, getTime });
  live.current = { tracks, reelEnd, getTime };
  const key = tracks.map(({ item, url }) => `${url}|${item.start}|${item.duration}|${item.inPoint}|${item.volume}|${item.fadeIn}|${item.fadeOut}`).join(';');
  const nativePlayers = useRef(new Map<string, AudioPlayer>());

  // Decode web audio ahead of the first play.
  useEffect(() => { if (IS_WEB) tracks.forEach(({ url }) => { void decoded(url); }); }, [key, tracks]);

  // Native players, one per file.
  useEffect(() => {
    if (IS_WEB) return undefined;
    const players = nativePlayers.current;
    const wanted = new Set(tracks.map(({ url }) => url));
    players.forEach((player, url) => { if (!wanted.has(url)) { player.remove(); players.delete(url); } });
    tracks.forEach(({ url }) => { if (!players.has(url)) players.set(url, createAudioPlayer(url, { updateInterval: 250 })); });
    return undefined;
  }, [key, tracks]);
  useEffect(() => () => { nativePlayers.current.forEach((player) => player.remove()); nativePlayers.current.clear(); }, []);

  useEffect(() => {
    if (!active) {
      nativePlayers.current.forEach((player) => { try { player.pause(); } catch { /* released */ } });
      return undefined;
    }
    let cancelled = false;
    const players = nativePlayers.current;
    const voices: WebVoice[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    let startedAt = Date.now();
    let startTime = live.current.getTime();

    let generation = 0;
    const startWeb = async () => {
      const mine = ++generation; // a newer restart wins over one still decoding
      const ctx = audioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') { try { await ctx.resume(); } catch { /* needs a tap */ } }
      for (const track of live.current.tracks) {
        const buffer = await decoded(track.url);
        if (cancelled || mine !== generation) return;
        if (!buffer) continue;
        const voice = scheduleWeb(track, buffer, live.current.getTime(), live.current.reelEnd);
        if (voice) voices.push(voice);
      }
    };
    const stopWeb = () => voices.splice(0).forEach((voice) => { try { voice.source.stop(); } catch { /* not started */ } voice.source.disconnect(); });

    const startNative = () => {
      const now = live.current.getTime();
      live.current.tracks.forEach(({ item, url }) => {
        const player = nativePlayers.current.get(url);
        if (!player) return;
        const end = audioEnd(item, live.current.reelEnd);
        const begin = () => {
          if (cancelled) return;
          const time = live.current.getTime();
          player.volume = gainAt(item, time, live.current.reelEnd);
          void player.seekTo(item.inPoint + Math.max(0, time - item.start)).then(() => { if (!cancelled) player.play(); });
        };
        if (now >= end) return;
        if (now >= item.start) begin();
        else timers.push(setTimeout(begin, (item.start - now) * 1000));
      });
    };

    if (IS_WEB) void startWeb(); else startNative();

    // Keep levels (native) and position (both) in line with the playhead.
    const check = setInterval(() => {
      const time = live.current.getTime();
      const expected = startTime + (Date.now() - startedAt) / 1000;
      if (IS_WEB) {
        if (Math.abs(expected - time) > DRIFT) {
          startedAt = Date.now();
          startTime = time;
          stopWeb();
          void startWeb();
        }
        return;
      }
      live.current.tracks.forEach(({ item, url }) => {
        const player = nativePlayers.current.get(url);
        if (!player) return;
        const end = audioEnd(item, live.current.reelEnd);
        if (time >= end) { if (player.playing) player.pause(); return; }
        player.volume = gainAt(item, time, live.current.reelEnd);
        if (player.playing && Math.abs(player.currentTime - (item.inPoint + (time - item.start))) > DRIFT * 2) {
          void player.seekTo(item.inPoint + (time - item.start));
        }
      });
    }, 100);

    return () => {
      cancelled = true;
      clearInterval(check);
      timers.forEach(clearTimeout);
      stopWeb();
      players.forEach((player) => { try { player.pause(); } catch { /* released */ } });
    };
  // Restart on play, pause, buffering, seeks and any change to the tracks (`key`).
  }, [active, jumps, key]);

  /** Call inside the tap that starts playback: browsers only allow audio to start from a gesture. */
  const unlock = useCallback(() => {
    const ctx = audioContext();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => {});
  }, []);

  return { unlock };
}
