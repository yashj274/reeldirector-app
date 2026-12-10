"""Composes the built-in music library in music/ (run once; the files are committed).

Every track is written and synthesized here from scratch (drums, bass, chords, melody),
so ReelDirector owns it outright: nothing to license, no credit needed.

    python make_music.py            # all tracks
    python make_music.py sunny_side # one track

Each track: 48 kHz stereo AAC, a steady tempo (so its beats are known exactly), an intro,
two sections and an ending, about 45-60 seconds.
"""
import json
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np
from scipy import signal

RATE = 48000
OUT = Path(__file__).resolve().parent / "music"

NOTE = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6, "Gb": 6, "G": 7,
        "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}
SCALES = {"major": [0, 2, 4, 5, 7, 9, 11], "minor": [0, 2, 3, 5, 7, 8, 10], "dorian": [0, 2, 3, 5, 7, 9, 10]}


def hz(midi):
    return 440.0 * 2 ** ((np.asarray(midi, float) - 69) / 12)


# ------------------------------------------------------------------ sound building blocks

def env_adsr(n, attack, decay, sustain, release, hold=None):
    """An amplitude envelope n samples long; the note is held for `hold` samples then released."""
    hold = n if hold is None else min(hold, n)
    e = np.zeros(n)
    a, d, r = max(1, int(attack * RATE)), max(1, int(decay * RATE)), max(1, int(release * RATE))
    idx = np.arange(n)
    e = np.where(idx < a, idx / a, sustain + (1 - sustain) * np.exp(-(idx - a) / d * 3))
    after = idx >= hold
    level = e[min(hold, n - 1)] if n else 0
    e[after] = level * np.exp(-(idx[after] - hold) / r * 5)
    return e


def lp(x, cutoff, order=2):
    b, a = signal.butter(order, min(0.99, cutoff / (RATE / 2)), "low")
    return signal.lfilter(b, a, x, axis=0)


def hp(x, cutoff, order=2):
    b, a = signal.butter(order, min(0.99, cutoff / (RATE / 2)), "high")
    return signal.lfilter(b, a, x, axis=0)


def bp(x, low, high, order=2):
    b, a = signal.butter(order, [low / (RATE / 2), min(0.99, high / (RATE / 2))], "band")
    return signal.lfilter(b, a, x, axis=0)


def saw(phase):
    return 2 * (phase % 1.0) - 1


def osc(kind, freq, n, rng, detune=0.0):
    t = np.arange(n) / RATE
    phase = freq * (1 + detune) * t + rng.random()
    if kind == "sine":
        return np.sin(2 * np.pi * phase)
    if kind == "tri":
        return 2 * np.abs(saw(phase)) - 1
    if kind == "square":
        return np.sign(np.sin(2 * np.pi * phase)) * 0.7
    return saw(phase)


class Song:
    """A stereo buffer with a beat grid; instruments write notes into it."""

    def __init__(self, bpm, bars, seed):
        self.bpm, self.bars = bpm, bars
        self.beat = 60.0 / bpm
        self.length = int((bars * 4 * self.beat + 2.5) * RATE)  # + a tail for the last ring-out
        self.buses = {}
        self.rng = np.random.default_rng(seed)

    def bus(self, name):
        if name not in self.buses:
            self.buses[name] = np.zeros((self.length, 2))
        return self.buses[name]

    def put(self, name, start_beats, audio, pan=0.0, gain=1.0):
        start = int(start_beats * self.beat * RATE)
        if start >= self.length:
            return
        audio = audio[: self.length - start]
        left, right = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
        buf = self.bus(name)
        if audio.ndim == 1:
            buf[start:start + len(audio), 0] += audio * gain * left * 1.414
            buf[start:start + len(audio), 1] += audio * gain * right * 1.414
        else:
            buf[start:start + len(audio)] += audio * gain


# ------------------------------------------------------------------ instruments

def kick(rng, punch=1.0, length=0.45):
    n = int(length * RATE)
    t = np.arange(n) / RATE
    f = 45 + 110 * punch * np.exp(-t * 32)
    body = np.sin(2 * np.pi * np.cumsum(f) / RATE) * np.exp(-t * 7)
    click = hp(rng.standard_normal(n) * np.exp(-t * 250), 2000) * 0.25
    return np.tanh((body + click) * 1.4) * 0.9


def snare(rng, tone=190, length=0.3, bright=1.0):
    n = int(length * RATE)
    t = np.arange(n) / RATE
    noise = bp(rng.standard_normal(n), 1200, 9000 * bright) * np.exp(-t * 22)
    body = np.sin(2 * np.pi * tone * t) * np.exp(-t * 30)
    return (noise * 0.8 + body * 0.6) * 0.8


def clap(rng, length=0.3):
    n = int(length * RATE)
    t = np.arange(n) / RATE
    bursts = sum(np.exp(-np.clip(t - d, 0, None) * 180) * (t >= d) for d in (0, 0.011, 0.023))
    tail = np.exp(-t * 18) * 0.5
    return bp(rng.standard_normal(n), 900, 5000) * (bursts * 0.6 + tail) * 0.9


def hat(rng, open_=False):
    length = 0.35 if open_ else 0.06
    n = int(length * RATE)
    t = np.arange(n) / RATE
    return hp(rng.standard_normal(n), 7000) * np.exp(-t * (9 if open_ else 70)) * 0.35


def shaker(rng):
    n = int(0.12 * RATE)
    t = np.arange(n) / RATE
    return bp(rng.standard_normal(n), 4000, 12000) * np.sin(np.pi * np.clip(t / 0.12, 0, 1)) * 0.18


def tom(rng, freq=110):
    n = int(0.6 * RATE)
    t = np.arange(n) / RATE
    f = freq * (1 + 0.5 * np.exp(-t * 20))
    return np.sin(2 * np.pi * np.cumsum(f) / RATE) * np.exp(-t * 5) * 0.9


def bass(rng, midi, beats, beat_s, kind="sub", cutoff=600):
    n = int((beats * beat_s + 0.15) * RATE)
    f = hz(midi)
    if kind == "sub":
        x = osc("sine", f, n, rng) + 0.25 * osc("tri", f * 2, n, rng)
    elif kind == "saw":
        x = lp(osc("saw", f, n, rng) + osc("saw", f, n, rng, 0.004), cutoff)
    else:  # pluck
        t = np.arange(n) / RATE
        x = lp(osc("saw", f, n, rng), cutoff) * np.exp(-t * 3) + osc("sine", f, n, rng) * 0.6
    return x * env_adsr(n, 0.005, 0.3, 0.8, 0.08, int(beats * beat_s * RATE)) * 0.55


def pad(rng, midis, beats, beat_s, bright=1800, attack=0.6):
    n = int((beats * beat_s + 1.2) * RATE)
    out = np.zeros((n, 2))
    for m in midis:
        f = hz(m)
        for d, side in ((-0.006, 0), (0.0, None), (0.006, 1)):
            voice = osc("saw", f, n, rng, d)
            if side is None:
                out += voice[:, None] * 0.5
            else:
                out[:, side] += voice
    out = lp(out, bright, 2)
    e = env_adsr(n, attack, 1.0, 0.85, 1.0, int(beats * beat_s * RATE))
    return out * e[:, None] * (0.11 / max(1, len(midis)) ** 0.5)


def keys(rng, midis, beats, beat_s, tone="rhodes"):
    """Electric-piano / piano chord: decaying harmonics, a little tine bite."""
    n = int((beats * beat_s + 1.5) * RATE)
    t = np.arange(n) / RATE
    out = np.zeros(n)
    for m in midis:
        f = hz(m)
        decay = 2.2 if tone == "rhodes" else 1.4
        partials = ((1, 1.0), (2, 0.35), (3, 0.12), (4, 0.06)) if tone == "rhodes" else ((1, 1.0), (2, 0.5), (3, 0.3), (4, 0.18), (5, 0.1))
        for k, a in partials:
            out += a * np.sin(2 * np.pi * f * k * t + rng.random()) * np.exp(-t * decay * k ** 0.6)
        if tone == "rhodes":
            out += 0.15 * np.sin(2 * np.pi * f * 7 * t) * np.exp(-t * 25)
    hold = int(beats * beat_s * RATE)
    out *= env_adsr(n, 0.004, 1.5, 0.6, 0.4, hold)
    return out * (0.16 / max(1, len(midis)) ** 0.5)


def pluck(rng, midi, beat_s, length_beats=0.5, bright=4000, kind="saw"):
    n = int((length_beats * beat_s + 0.6) * RATE)
    t = np.arange(n) / RATE
    f = hz(midi)
    x = osc(kind, f, n, rng) + 0.5 * osc(kind, f, n, rng, 0.005)
    x = lp(x, bright) * np.exp(-t * 7)
    return x * 0.22


def lead(rng, midi, beats, beat_s, kind="square", vibrato=0.004, bright=3000):
    n = int((beats * beat_s + 0.3) * RATE)
    t = np.arange(n) / RATE
    f = hz(midi) * (1 + vibrato * np.sin(2 * np.pi * 5.5 * t) * np.clip(t / 0.3, 0, 1))
    phase = np.cumsum(f) / RATE
    x = {"square": np.sign(np.sin(2 * np.pi * phase)) * 0.6, "saw": saw(phase), "sine": np.sin(2 * np.pi * phase),
         "flute": np.sin(2 * np.pi * phase) + 0.2 * np.sin(4 * np.pi * phase)}[kind]
    if kind == "flute":
        x = x + lp(rng.standard_normal(n), 3000) * 0.05
    x = lp(x, bright)
    return x * env_adsr(n, 0.02, 0.3, 0.7, 0.15, int(beats * beat_s * RATE)) * 0.2


def riser(rng, beats, beat_s):
    n = int(beats * beat_s * RATE)
    t = np.linspace(0, 1, n)
    noise = rng.standard_normal(n)
    out = np.zeros(n)
    for i, chunk in enumerate(np.array_split(np.arange(n), 16)):
        cut = 500 + 9000 * (i / 15) ** 2
        out[chunk] = hp(noise[chunk], cut)
    return out * t ** 2 * 0.25


def impact(rng):
    n = int(2.5 * RATE)
    t = np.arange(n) / RATE
    boom = np.sin(2 * np.pi * np.cumsum(38 + 60 * np.exp(-t * 6)) / RATE) * np.exp(-t * 2)
    hiss = lp(rng.standard_normal(n), 3000) * np.exp(-t * 3) * 0.3
    return (boom + hiss) * 0.8


# ------------------------------------------------------------------ effects and mix

def reverb(x, seconds=2.2, wet=0.25, seed=1, damp=4000):
    rng = np.random.default_rng(seed)
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    ir = rng.standard_normal((n, 2)) * np.exp(-t * 6.9 / seconds)[:, None]
    ir = lp(ir, damp)
    ir[: int(0.012 * RATE)] = 0  # pre-delay
    ir /= np.sqrt((ir ** 2).sum(axis=0))
    tail = np.stack([signal.fftconvolve(x[:, c], ir[:, c])[: len(x)] for c in range(2)], axis=1)
    return x * (1 - wet) + tail * wet * 1.4


def delay(x, seconds, feedback=0.35, wet=0.25, bright=3500):
    out = x.copy()
    d = int(seconds * RATE)
    echo = x.copy()
    for k in range(1, 6):
        echo = lp(echo, bright) * feedback
        shifted = np.zeros_like(x)
        shifted[d * k:] = echo[: len(x) - d * k]
        # ping-pong
        if k % 2:
            shifted = shifted[:, ::-1]
        out += shifted * wet / feedback
    return out


def sidechain(x, song, kicks, depth=0.5, release=0.25):
    """Duck x after every kick (the pumping of dance and pop mixes)."""
    gain = np.ones(len(x))
    r = int(release * RATE)
    shape = 1 - depth * np.exp(-np.arange(r) / r * 4)
    for beat in kicks:
        s = int(beat * song.beat * RATE)
        if s < len(x):
            seg = min(r, len(x) - s)
            gain[s:s + seg] = np.minimum(gain[s:s + seg], shape[:seg])
    return x * gain[:, None]


def master(x, target_rms=0.11):
    x = hp(x, 28)
    x = x + 0.45 * hp(x, 3200)  # a little "air": synth mixes come out dull otherwise
    rms = np.sqrt((x ** 2).mean())
    x = x * (target_rms / max(rms, 1e-9))
    x = np.tanh(x * 1.1) / np.tanh(1.1)  # gentle soft clip
    peak = np.abs(x).max()
    # Headroom for the AAC encoder (it overshoots on sharp transients): peaks at -2.5 dBFS.
    return x * (0.75 / peak) if peak > 0.75 else x


# ------------------------------------------------------------------ composition

def chord_notes(root_midi, scale, degree, size=3, spread=False, extensions=()):
    """Scale-degree chord (0-based degree) as MIDI notes, stacked in thirds."""
    steps = [degree + 2 * i for i in range(size)] + [degree + e for e in extensions]
    notes = []
    for s in steps:
        octave, idx = divmod(s, 7)
        notes.append(root_midi + scale[idx] + 12 * octave)
    if spread and len(notes) >= 3:
        notes[1] += 12
    return notes


def melody_line(rng, root_midi, scale, chords, bars, density=0.6, octave=12, motif_bars=2):
    """A melody that repeats a short motif with small changes, landing on chord tones."""
    motif = []
    for step in range(motif_bars * 8):  # eighth notes
        if rng.random() < density:
            motif.append((step, int(rng.integers(0, 5)), 1 if rng.random() < 0.7 else 2))
    notes = []
    for bar in range(0, bars, motif_bars):
        variation = rng.integers(-1, 2)
        for step, deg, length in motif:
            b = bar + step // 8
            if b >= bars:
                continue
            chord = chords[b % len(chords)]
            d = chord + deg + (variation if step % 8 == 7 else 0)
            # strong beats land on chord tones
            if step % 4 == 0:
                d = chord + 2 * int(rng.integers(0, 3))
            octv, idx = divmod(d, 7)
            midi = root_midi + octave + scale[idx] + 12 * octv
            notes.append((b * 4 + (step % 8) * 0.5, midi, length * 0.5))
    return notes


def drums(song, style, start_bar, bars, rng, fill=True):
    """Write a drum pattern; returns the beats where kicks land (for side-chain)."""
    kicks = []
    k, s = kick(rng, 1.0 if style != "soft" else 0.7), snare(rng)
    cp = clap(rng)
    for bar in range(start_bar, start_bar + bars):
        base = bar * 4
        last = fill and bar == start_bar + bars - 1
        if style == "four":  # dance: four on the floor
            for b in range(4):
                song.put("drums", base + b, k); kicks.append(base + b)
            for b in (1, 3):
                song.put("drums", base + b, cp, gain=0.7)
            for b in range(4):
                song.put("drums", base + b + 0.5, hat(rng, open_=True), pan=0.2, gain=0.5)
        elif style == "pop":
            for b in (0, 2.5) if bar % 2 else (0, 1.5, 2):
                song.put("drums", base + b, k); kicks.append(base + b)
            for b in (1, 3):
                song.put("drums", base + b, cp, gain=0.75)
                song.put("drums", base + b, s, gain=0.3)
            for b in np.arange(0, 4, 0.5):
                song.put("drums", base + b, hat(rng), pan=0.25, gain=0.6 if b % 1 == 0 else 0.4)
        elif style == "lofi":
            swing = 0.08
            for b in (0, 1.75, 2.5) if bar % 2 else (0, 2.5):
                song.put("drums", base + b, kick(rng, 0.7)); kicks.append(base + b)
            for b in (1, 3):
                song.put("drums", base + b, snare(rng, 170, bright=0.5), gain=0.55)
            for b in np.arange(0, 4, 0.5):
                song.put("drums", base + b + (swing if b % 1 else 0), hat(rng), pan=-0.2, gain=0.35 if b % 1 else 0.45)
        elif style == "trap":
            for b in (0, 0.75, 2.5) if bar % 2 else (0, 1.75, 2.25):
                song.put("drums", base + b, kick(rng, 1.2, 0.8)); kicks.append(base + b)
            song.put("drums", base + 2, cp, gain=0.85)
            song.put("drums", base + 2, s, gain=0.4)
            for b in np.arange(0, 4, 0.25):
                if last and b >= 3:
                    for r in np.arange(0, 0.25, 0.0833):
                        song.put("drums", base + b + r, hat(rng), pan=0.3, gain=0.35)
                else:
                    song.put("drums", base + b, hat(rng), pan=0.3, gain=0.45 if b % 0.5 == 0 else 0.25)
            continue
        elif style == "epic":
            for b in (0, 1.5, 2, 3.5) if bar % 2 else (0, 2):
                song.put("drums", base + b, tom(rng, 70), gain=0.9); kicks.append(base + b)
            song.put("drums", base + 1, snare(rng, 150), gain=0.6)
            song.put("drums", base + 3, snare(rng, 150), gain=0.6)
            for b in np.arange(0, 4, 0.5):
                song.put("drums", base + b, shaker(rng), pan=0.3)
        elif style == "soft":
            song.put("drums", base, kick(rng, 0.6)); kicks.append(base)
            song.put("drums", base + 2.5, kick(rng, 0.6), gain=0.7); kicks.append(base + 2.5)
            song.put("drums", base + 2, snare(rng, 200, bright=0.4), gain=0.35)
            for b in np.arange(0, 4, 0.5):
                song.put("drums", base + b, shaker(rng), pan=-0.3, gain=0.9)
        elif style == "half":  # half-time: kick on 1, snare on 3
            song.put("drums", base, k); kicks.append(base)
            song.put("drums", base + 2.75, k, gain=0.7); kicks.append(base + 2.75)
            song.put("drums", base + 2, cp, gain=0.8)
            song.put("drums", base + 2, s, gain=0.4)
            for b in np.arange(0, 4, 0.5):
                song.put("drums", base + b, hat(rng), pan=0.2, gain=0.4)
        if last and style not in ("soft",):
            for i, b in enumerate((3, 3.25, 3.5, 3.75)):
                song.put("drums", base + b, snare(rng), gain=0.25 + 0.12 * i)
    return kicks


STYLES = {
    # id: title, mood, bpm, key, scale, progression (scale degrees, 0-based), drums, instruments, seed
    "sunny_side": dict(title="Sunny Side", mood="Upbeat", bpm=118, key="C", scale="major", prog=[0, 4, 5, 3], drums="pop",
                       chords="pluck", bass="sub", lead="square", seed=11),
    "window_light": dict(title="Window Light", mood="Chill", bpm=80, key="F", scale="major", prog=[1, 4, 0, 5], drums="lofi",
                         chords="rhodes", bass="sub", lead=None, seed=12, ext=(6,), vinyl=True),
    "rising_horizon": dict(title="Rising Horizon", mood="Cinematic", bpm=90, key="D", scale="minor", prog=[0, 5, 2, 6], drums="epic",
                           chords="pad", bass="sub", lead="flute", seed=13, big=True),
    "velvet_hour": dict(title="Velvet Hour", mood="Luxury", bpm=94, key="Eb", scale="dorian", prog=[0, 3, 4, 3], drums="half",
                        chords="rhodes", bass="saw", lead=None, seed=14, ext=(6, 8)),
    "full_throttle": dict(title="Full Throttle", mood="Energetic", bpm=126, key="A", scale="minor", prog=[0, 5, 2, 6], drums="four",
                          chords="pad", bass="saw", lead="saw", seed=15, pump=True),
    "little_things": dict(title="Little Things", mood="Happy", bpm=108, key="G", scale="major", prog=[0, 3, 4, 0], drums="pop",
                          chords="uke", bass="pluck", lead="flute", seed=16),
    "letters": dict(title="Letters", mood="Emotional", bpm=70, key="A", scale="minor", prog=[5, 3, 0, 4], drums=None,
                    chords="piano", bass="sub", lead="piano", seed=17),
    "forward_motion": dict(title="Forward Motion", mood="Business", bpm=112, key="D", scale="major", prog=[0, 4, 5, 3], drums="soft",
                           chords="pad", bass="pluck", lead=None, seed=18, arp=True),
    "open_road": dict(title="Open Road", mood="Travel", bpm=104, key="E", scale="major", prog=[0, 5, 3, 4], drums="pop",
                      chords="uke", bass="sub", lead="flute", seed=19, arp=True),
    "runway": dict(title="Runway", mood="Fashion", bpm=122, key="F#", scale="minor", prog=[0, 0, 5, 6], drums="four",
                   chords="stab", bass="saw", lead=None, seed=20, pump=True),
    "morning_brew": dict(title="Morning Brew", mood="Cafe", bpm=88, key="Bb", scale="major", prog=[1, 4, 0, 3], drums="lofi",
                         chords="rhodes", bass="pluck", lead="flute", seed=21, ext=(6,)),
    "push_harder": dict(title="Push Harder", mood="Fitness", bpm=140, key="C", scale="minor", prog=[0, 5, 6, 4], drums="trap",
                        chords="pad", bass="sub", lead="square", seed=22, glide=True),
    "golden_vows": dict(title="Golden Vows", mood="Romantic", bpm=74, key="D", scale="major", prog=[0, 4, 5, 3], drums="soft",
                        chords="piano", bass="sub", lead="flute", seed=23, strings=True),
    "open_spaces": dict(title="Open Spaces", mood="Calm", bpm=96, key="C", scale="major", prog=[3, 0, 4, 5], drums="soft",
                        chords="pad", bass="sub", lead=None, seed=24, arp=True),
    "last_light": dict(title="Last Light", mood="Dramatic", bpm=84, key="C", scale="minor", prog=[0, 5, 3, 4], drums="epic",
                       chords="pad", bass="saw", lead="saw", seed=25, big=True),
    "night_drive": dict(title="Night Drive", mood="Retro", bpm=100, key="E", scale="minor", prog=[0, 5, 2, 6], drums="half",
                        chords="pad", bass="saw", lead="square", seed=26, arp=True, pump=True),
}

# Sections (bars): intro, A, B (fuller), A, outro — about 45-60 s depending on tempo.
# Reels need the music to arrive at once: a short (2-bar) intro.
FORM = [("intro", 2), ("a", 8), ("b", 8), ("outro", 4)]


def compose(track_id, spec):
    rng = np.random.default_rng(spec["seed"])
    bars = sum(b for _, b in FORM)
    if spec["bpm"] >= 115:
        bars += 8  # fast songs need more bars to reach a usable length
    song = Song(spec["bpm"], bars, spec["seed"])
    beat_s = song.beat
    root = 48 + NOTE[spec["key"]]
    if root > 53:
        root -= 12
    scale = SCALES[spec["scale"]]
    prog = spec["prog"]
    ext = spec.get("ext", ())
    form = list(FORM)
    if bars > 24:
        form = [("intro", 2), ("a", 8), ("b", 8), ("b2", 8), ("outro", 4)]
    chords_per_bar = [prog[i % len(prog)] for i in range(bars)]
    kicks = []
    bar = 0
    melody = melody_line(rng, root + 12, scale, chords_per_bar, bars, density=0.5 if spec["bpm"] > 110 else 0.42)
    for section, length in form:
        full = section in ("b", "b2")
        for b in range(bar, bar + length):
            degree = chords_per_bar[b]
            notes = chord_notes(root + 12, scale, degree, 3, spread=full, extensions=ext)
            start = b * 4
            # chords
            kind = spec["chords"]
            if kind == "pad" or spec.get("strings"):
                song.put("pad", start, pad(rng, notes, 4, beat_s, bright=2600 if full else 1500, attack=0.4 if full else 1.0),
                         gain=1.0 if section != "intro" else 0.85)
            elif section == "intro":
                # A soft bed under the intro, so it is not a few lonely notes.
                song.put("pad", start, pad(rng, notes, 4, beat_s, bright=1100, attack=0.8), gain=0.8)
            if kind == "rhodes":
                for hit in (0, 2.5) if section != "intro" else (0, 2):
                    song.put("keys", start + hit, keys(rng, notes, 2 if hit == 0 else 1.5, beat_s, "rhodes"), pan=-0.1)
            elif kind == "piano":
                for hit, length_ in ((0, 2), (2, 2)):
                    song.put("keys", start + hit, keys(rng, notes if hit == 0 else notes[1:] + [notes[0] + 12], length_, beat_s, "piano"))
            elif kind in ("pluck", "uke"):
                pattern = (0, 0.75, 1.5, 2, 2.75, 3.5) if section != "intro" else (0, 1.5, 2.75)
                for hit in pattern:
                    for i, m in enumerate(notes):
                        song.put("keys", start + hit + i * (0.02 if kind == "uke" else 0), pluck(
                            rng, m, beat_s, 0.6, 3500 if kind == "pluck" else 4500, "saw" if kind == "pluck" else "tri"),
                            pan=0.25 if kind == "pluck" else -0.2, gain=0.8)
            elif kind == "stab":
                for hit in (0.5, 1.5, 2.5, 3.5) if section != "intro" else (0.5, 2.5):
                    song.put("keys", start + hit, pad(rng, notes, 0.3, beat_s, 3000, 0.005), gain=1.6)
            # arpeggio
            if spec.get("arp") and section != "intro":
                arp = notes + [notes[0] + 12]
                for i, step in enumerate(np.arange(0, 4, 0.5 if spec["bpm"] > 105 else 0.25 if full else 0.5)):
                    song.put("arp", start + step, pluck(rng, arp[i % len(arp)] + 12, beat_s, 0.4, 5000, "tri"), pan=0.35, gain=0.55)
            # bass
            if spec["bass"] and section != "intro" or (spec["bass"] and section == "intro" and spec.get("big")):
                low = root - 12 + scale[degree % 7]
                if spec["drums"] in ("four",) or spec.get("pump"):
                    for hit in np.arange(0.5, 4, 1.0):
                        song.put("bass", start + hit, bass(rng, low, 0.45, beat_s, spec["bass"], 900 if full else 600))
                elif spec.get("glide"):
                    song.put("bass", start, bass(rng, low, 2.5, beat_s, "sub"), gain=1.2)
                    song.put("bass", start + 2.75, bass(rng, low + (7 if b % 2 else 3), 1.0, beat_s, "sub"), gain=1.0)
                else:
                    pattern = ((0, 1.5), (1.5, 1), (2.5, 1.5)) if spec["drums"] in ("pop", "half") else ((0, 3.5),)
                    for hit, length_ in pattern:
                        song.put("bass", start + hit, bass(rng, low, length_, beat_s, spec["bass"], 700))
        # drums
        if spec["drums"]:
            if section == "intro":
                if spec.get("big"):
                    song.put("fx", bar * 4, riser(rng, length * 4, beat_s))
                elif spec["drums"] in ("four", "pop", "trap"):
                    for b in range(bar, bar + length):
                        for hb in np.arange(0, 4, 0.5):
                            song.put("drums", b * 4 + hb, hat(rng), pan=0.2, gain=0.3)
            elif section == "outro":
                kicks += drums(song, spec["drums"], bar, 2, rng, fill=False)
            else:
                kicks += drums(song, spec["drums"], bar, length, rng)
                if full and spec["drums"] in ("four", "pop", "trap", "half"):
                    song.put("fx", bar * 4 - 4, riser(rng, 4, beat_s), gain=0.8)
            if full and spec.get("big"):
                song.put("fx", bar * 4, impact(rng), gain=0.9)
        bar += length
    # melody (in A and B; the B repeat an octave up for lift)
    if spec.get("lead"):
        a_start = form[0][1]
        end_bar = bars - form[-1][1]
        for when, midi, length_ in melody:
            if not (a_start * 4 <= when < end_bar * 4):
                continue
            in_b = any(s in ("b", "b2") for s, _ in form) and when >= (a_start + 8) * 4
            m = midi + (12 if in_b and spec["lead"] != "piano" else 0)
            kind = spec["lead"]
            if kind == "piano":
                song.put("lead", when, keys(rng, [m + 12], length_ * 2, beat_s, "piano"), gain=1.8)
            else:
                song.put("lead", when, lead(rng, m, length_, beat_s, kind, bright=2600 if kind == "saw" else 3500),
                         pan=0.1, gain=1.0 if kind != "saw" else 0.8)
    # final chord ring
    last = bars * 4
    song.put("pad", last - 4, pad(rng, chord_notes(root + 12, scale, prog[0], 3, True), 4, beat_s, 1200, 0.3), gain=0.8)

    # mix: every bus is first set to a target loudness (RMS while it plays), so no part buries
    # the others (a sine sub bass is otherwise far louder than chords for the same "gain").
    mix = np.zeros((song.length, 2))
    sends = {"drums": 0.08, "bass": 0.0, "pad": 0.35, "keys": 0.25, "lead": 0.3, "arp": 0.3, "fx": 0.3}
    targets = {"drums": -14, "bass": -19, "pad": -19, "keys": -16, "lead": -17, "arp": -21, "fx": -27}
    if spec["chords"] in ("rhodes", "piano") and not spec["drums"]:
        targets["keys"] = -14
    for name, buf in song.buses.items():
        active = np.abs(buf).max(axis=1) > 1e-4
        rms = np.sqrt((buf[active] ** 2).mean()) if active.any() else 0.0
        x = buf * (10 ** (targets.get(name, -20) / 20) / rms if rms > 0 else 1.0)
        if name in ("lead", "arp"):
            x = delay(x, song.beat * 0.75, wet=0.25)
        if name in ("pad", "bass", "keys", "arp") and (spec.get("pump") or spec["drums"] == "four") and kicks:
            x = sidechain(x, song, kicks, 0.55 if name != "bass" else 0.35)
        if name == "bass":
            x = lp(x, 2500)
        if name == "drums" and spec["drums"] == "lofi":
            x = lp(x, 6000)
        mix += reverb(x, 2.6 if spec.get("big") else 1.8, sends.get(name, 0.2), seed=spec["seed"])
    if spec.get("vinyl"):
        crackle = (rng.random(song.length) > 0.9993) * rng.standard_normal(song.length) * 0.15
        mix += hp(crackle + rng.standard_normal(song.length) * 0.004, 1000)[:, None]
    if spec["drums"] == "lofi":
        mix = lp(mix, 9000)
    mix = master(mix)
    # fade the tail and trim it to the music's end + ring-out
    tail = int(2.0 * RATE)
    end = int(last * song.beat * RATE) + tail
    mix = mix[:end]
    mix[-tail:] *= np.linspace(1, 0, tail)[:, None] ** 2
    return mix, song


def write(track_id, spec):
    audio, song = compose(track_id, spec)
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        wav = Path(folder) / "x.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(wav), "-c:a", "aac", "-b:a", "160k",
                        "-movflags", "+faststart", str(OUT / f"{track_id}.m4a")], check=True)
    seconds = len(audio) / RATE
    return {"id": track_id, "title": spec["title"], "mood": spec["mood"], "bpm": spec["bpm"],
            "duration": round(seconds, 2), "beat_offset": 0.0}


def main(only=None):
    catalog_path = OUT / "catalog.json"
    catalog = {entry["id"]: entry for entry in json.loads(catalog_path.read_text())} if catalog_path.exists() else {}
    for track_id, spec in STYLES.items():
        if only and track_id not in only:
            continue
        catalog[track_id] = write(track_id, spec)
        print(track_id, catalog[track_id]["duration"], "s")
    ordered = [catalog[key] for key in STYLES if key in catalog]
    catalog_path.write_text(json.dumps(ordered, indent=1) + "\n")


if __name__ == "__main__":
    main(set(sys.argv[1:]) or None)
