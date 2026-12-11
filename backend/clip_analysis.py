"""Read a clip cheaply for the AI editor ("Edit for me").

Idea from browser-use/video-use: the AI does not watch the video, it reads it.
For each clip we make
- one filmstrip image: up to 6 keyframes side by side (one small image instead of
  several big ones: more moments for fewer tokens), and
- a sound profile from the audio level every 0.1 s: where it is loud (cheers, laughter,
  speech, a drop) and where it is quiet. Quiet moments are safe places to cut, so a
  cut does not land in the middle of a word or a cheer.
Only keyframes are decoded and the sound is read at 8 kHz mono, so this stays cheap.
"""
from __future__ import annotations

import base64
import math
import re
import subprocess
import ffmpeg_safety
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

STRIP_FRAMES = 6
STRIP_FRAME_WIDTH = 160
STEP = 0.1  # seconds per sound level reading
RATE = 8000


def _run(cmd: List[str], timeout: float) -> subprocess.CompletedProcess:
    return ffmpeg_safety.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)


def filmstrip(ffmpeg: str, video: Path, frames: int = STRIP_FRAMES) -> Optional[Dict[str, Any]]:
    """Up to `frames` keyframes, evenly spread, side by side in one JPEG (base64) with their times."""
    with tempfile.TemporaryDirectory() as folder:
        out = _run([ffmpeg, "-v", "info", "-nostdin", "-skip_frame", "nokey", "-i", str(video), "-an",
                    "-vf", f"scale={STRIP_FRAME_WIDTH}:-2,showinfo", "-fps_mode", "passthrough", "-q:v", "5",
                    str(Path(folder) / "k%04d.jpg")], timeout=60)
        files = sorted(Path(folder).glob("k*.jpg"))
        times = [float(value) for value in re.findall(r"pts_time:\s*([0-9.]+)", out.stderr.decode("utf-8", "ignore"))]
        if not files:
            return None
        times = (times + [0.0] * len(files))[:len(files)]
        if len(files) > frames:
            picks = [round(index * (len(files) - 1) / (frames - 1)) for index in range(frames)]
        else:
            picks = list(range(len(files)))
        chosen = [files[index] for index in picks]
        strip = Path(folder) / "strip.jpg"
        inputs: List[str] = []
        for path in chosen:
            inputs += ["-i", str(path)]
        graph = "".join(f"[{index}:v]" for index in range(len(chosen))) + f"hstack=inputs={len(chosen)}" if len(chosen) > 1 else "null"
        made = _run([ffmpeg, "-v", "error", "-nostdin", *inputs, "-filter_complex", graph, "-frames:v", "1", "-q:v", "5",
                     str(strip)], timeout=30)
        if made.returncode != 0 or not strip.is_file():
            return None
        return {"image": base64.b64encode(strip.read_bytes()).decode("ascii"),
                "times": [round(times[index], 2) for index in picks]}


def levels(ffmpeg: str, video: Path) -> Optional[np.ndarray]:
    """Sound level (dBFS) every 0.1 s, or None when the clip has no sound."""
    out = _run([ffmpeg, "-v", "error", "-nostdin", "-i", str(video), "-vn", "-ac", "1", "-ar", str(RATE),
                "-f", "f32le", "-"], timeout=60)
    samples = np.frombuffer(out.stdout, dtype=np.float32)
    window = int(RATE * STEP)
    if out.returncode != 0 or samples.size < window:
        return None
    count = samples.size // window
    blocks = samples[:count * window].reshape(count, window)
    rms = np.sqrt(np.mean(blocks.astype(np.float64) ** 2, axis=1))
    return 20 * np.log10(np.maximum(rms, 1e-6))


def _runs(mask: np.ndarray) -> List[List[int]]:
    found, start = [], None
    for index, value in enumerate(list(mask) + [False]):
        if value and start is None:
            start = index
        elif not value and start is not None:
            found.append([start, index])
            start = None
    return found


def sound_profile(db: Optional[np.ndarray]) -> Dict[str, Any]:
    """Loud moments and quiet (cut-safe) points from the levels."""
    if db is None or db.size == 0 or float(np.max(db)) < -55:
        return {"sound": "silent", "loud": [], "quiet": []}
    median = float(np.median(db))
    loud_mask = (db > max(median + 6, -35))
    loud = [[round(a * STEP, 1), round(b * STEP, 1)] for a, b in _runs(loud_mask) if b - a >= 3]
    loud.sort(key=lambda span: -float(np.max(db[int(span[0] / STEP):int(span[1] / STEP)])))
    quiet_mask = db < min(median - 6, -30)
    quiet = [round((a + b) / 2 * STEP, 2) for a, b in _runs(quiet_mask) if b - a >= 2]
    steady = float(np.std(db)) < 3
    kind = "steady background sound" if steady else "varied sound (voices, cheers or music)"
    return {"sound": kind, "loud": sorted(loud[:3]), "quiet": quiet[:40]}


def describe(profile: Dict[str, Any]) -> str:
    """One line for the AI."""
    if profile["sound"] == "silent":
        return "no sound"
    parts = [profile["sound"]]
    if profile["loud"]:
        parts.append("loud at " + ", ".join(f"{a:.1f}-{b:.1f}s" for a, b in profile["loud"]))
    if profile["quiet"]:
        parts.append("quiet at " + ", ".join(f"{t:.1f}s" for t in profile["quiet"][:8]))
    return "; ".join(parts)


def analyze(ffmpeg: str, video: Path) -> Dict[str, Any]:
    result: Dict[str, Any] = {}
    try:
        result["strip"] = filmstrip(ffmpeg, video)
    except Exception:
        result["strip"] = None
    try:
        result["audio"] = sound_profile(levels(ffmpeg, video))
    except Exception:
        result["audio"] = None
    return result


def snap(time: float, points: List[float], within: float = 0.35) -> float:
    """The nearest quiet point within `within` seconds, else the time itself."""
    best = min(points, key=lambda point: abs(point - time), default=None)
    return best if best is not None and abs(best - time) <= within and math.isfinite(best) else time
