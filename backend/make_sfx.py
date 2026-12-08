"""Builds the sound-effect library in sfx/ (run once; the files are committed).

Every sound is synthesized here, so there is nothing to license. 48 kHz stereo AAC.
"""
import subprocess
import wave
from pathlib import Path

import numpy as np

RATE = 48000
OUT = Path(__file__).resolve().parent / "sfx"
rng = np.random.default_rng(7)


def t(seconds):
    return np.arange(int(RATE * seconds)) / RATE


def envelope(n, attack, release, curve=3.0):
    env = np.ones(n)
    a, r = int(RATE * attack), int(RATE * release)
    if a:
        env[:a] = np.linspace(0, 1, a) ** 2
    if r:
        env[-r:] *= np.linspace(1, 0, r) ** curve
    return env


def lowpass(x, cutoff):
    """One-pole low-pass with a cutoff that may change per sample."""
    cutoff = np.broadcast_to(np.asarray(cutoff, float), x.shape)
    alpha = 1 - np.exp(-2 * np.pi * cutoff / RATE)
    y = np.zeros_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc += alpha[i] * (x[i] - acc)
        y[i] = acc
    return y


def bandsweep(seconds, f0, f1, width=0.6):
    noise = rng.standard_normal(int(RATE * seconds))
    freq = np.geomspace(f0, f1, len(noise))
    hi = lowpass(noise, freq * (1 + width))
    return hi - lowpass(hi, freq * (1 - width / 2))


def stereo(x, pan=None):
    if pan is None:
        return np.stack([x, x], axis=1)
    left = x * np.cos((pan + 1) * np.pi / 4)
    right = x * np.sin((pan + 1) * np.pi / 4)
    return np.stack([left, right], axis=1)


def normalize(x, peak=0.89):
    return x / max(1e-9, np.abs(x).max()) * peak


SOUNDS = {}

# Whoosh: band-passed noise sweeping up then down, panning across.
n = t(0.7)
w = bandsweep(0.7, 300, 3000) * envelope(len(n), 0.25, 0.4)
SOUNDS["whoosh"] = stereo(w, None) * np.stack([np.linspace(1.2, 0.6, len(n)), np.linspace(0.6, 1.2, len(n))], axis=1)

# Swish: short, bright, fast.
n = t(0.35)
SOUNDS["swish"] = stereo(bandsweep(0.35, 1500, 7000, 0.8) * envelope(len(n), 0.06, 0.25))

# Impact: low sine thump with a pitch drop plus a noise crack.
n = t(1.2)
freq = 90 * np.exp(-n * 3) + 38
thump = np.sin(2 * np.pi * np.cumsum(freq) / RATE) * np.exp(-n * 3.2)
crack = lowpass(rng.standard_normal(len(n)), 2500) * np.exp(-n * 30)
SOUNDS["impact"] = stereo(thump + 0.6 * crack)

# Riser: rising noise and tone into the cut.
n = t(2.0)
tone = np.sin(2 * np.pi * np.cumsum(np.geomspace(200, 1600, len(n))) / RATE) * 0.35
SOUNDS["riser"] = stereo((bandsweep(2.0, 400, 6000, 0.5) + tone) * (n / n[-1]) ** 2 * envelope(len(n), 0.0, 0.03))

# Pop: a quick pitched blip.
n = t(0.18)
SOUNDS["pop"] = stereo(np.sin(2 * np.pi * np.cumsum(np.geomspace(900, 300, len(n))) / RATE) * np.exp(-n * 35))

# Click: a dry UI tick.
n = t(0.06)
SOUNDS["click"] = stereo(lowpass(rng.standard_normal(len(n)), 5000) * np.exp(-n * 160))

# Shutter: two clicks with a mechanical rattle.
n = t(0.25)
sh = np.zeros(len(n))
for start in (0, int(RATE * 0.09)):
    seg = len(n) - start
    sh[start:] += lowpass(rng.standard_normal(seg), 6000) * np.exp(-np.arange(seg) / RATE * 90)
SOUNDS["shutter"] = stereo(sh)

# Ding: bell partials.
n = t(1.6)
bell = sum(a * np.sin(2 * np.pi * f * n) * np.exp(-n * d) for f, a, d in ((1318, 1, 2.2), (2637, 0.5, 3.5), (3951, 0.25, 5)))
SOUNDS["ding"] = stereo(bell * envelope(len(n), 0.002, 0.05))

# Bass drop: a long falling sub.
n = t(1.5)
SOUNDS["bass_drop"] = stereo(np.sin(2 * np.pi * np.cumsum(np.geomspace(160, 32, len(n))) / RATE) * envelope(len(n), 0.01, 0.6))

# Glitch: chopped bit-crushed noise and tones.
n = t(0.5)
g = np.zeros(len(n))
step = int(RATE * 0.03)
for i in range(0, len(n), step):
    part = np.arange(min(step, len(n) - i)) / RATE
    if rng.random() < 0.7:
        g[i:i + len(part)] = np.sign(np.sin(2 * np.pi * rng.uniform(200, 2000) * part)) * rng.uniform(0.3, 1)
g = np.round(g * 6) / 6
SOUNDS["glitch"] = stereo(g * envelope(len(n), 0.0, 0.08))

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for name, audio in SOUNDS.items():
        audio = normalize(audio)
        pcm = (audio * 32767).astype("<i2")
        temp = OUT / f"{name}.wav"
        with wave.open(str(temp), "wb") as handle:
            handle.setnchannels(2)
            handle.setsampwidth(2)
            handle.setframerate(RATE)
            handle.writeframes(pcm.tobytes())
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(temp), "-c:a", "aac", "-b:a", "128k", str(OUT / f"{name}.m4a")], check=True)
        temp.unlink()
        print(name, round(len(audio) / RATE, 2), "s")
