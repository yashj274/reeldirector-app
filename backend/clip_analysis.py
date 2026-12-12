"""Read a clip cheaply for the AI editor ("Edit for me").

Idea from browser-use/video-use: the AI does not watch the video, it reads it.
For each clip we make
- one filmstrip image: 6 moments side by side, or 12 in two rows for clips longer than
  15 s (one small image instead of several big ones: more moments for fewer tokens), and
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

STRIP_FRAMES = 6          # one row
STRIP_FRAMES_LONG = 12    # two rows of 6, for clips longer than LONG_CLIP seconds
LONG_CLIP = 15.0
STRIP_FRAME_WIDTH = 160
MAX_KEYFRAMES = 600       # keyframe images written per clip, whatever the clip holds
MAX_LEVEL_SECONDS = 900   # sound decoded per clip (15 min at 8 kHz mono float = 29 MB)
STEP = 0.1  # seconds per sound level reading
RATE = 8000


def _run(cmd: List[str], timeout: float) -> subprocess.CompletedProcess:
    return ffmpeg_safety.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)


def frames_for(duration: float) -> int:
    """How many moments the AI sees: longer clips get two rows."""
    return STRIP_FRAMES_LONG if duration > LONG_CLIP else STRIP_FRAMES


def _duration(text: str) -> float:
    match = re.search(r"Duration:\s*(\d+):(\d+):([0-9.]+)", text)
    return int(match.group(1)) * 3600 + int(match.group(2)) * 60 + float(match.group(3)) if match else 0.0


def _pick(count: int, wanted: int) -> List[int]:
    if count <= wanted:
        return list(range(count))
    return [round(index * (count - 1) / (wanted - 1)) for index in range(wanted)]


def filmstrip(ffmpeg: str, video: Path, frames: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """Moments evenly spread through the clip in one JPEG (base64), with their times.

    Keyframes only (cheap). A short clip that has fewer keyframes than wanted (phones often
    store one every 1 - 2 s) is sampled evenly instead, so every clip shows enough moments.
    """
    with tempfile.TemporaryDirectory() as folder:
        out = _run([ffmpeg, "-v", "info", "-nostdin", "-skip_frame", "nokey", "-i", str(video), "-an",
                    "-vf", f"scale={STRIP_FRAME_WIDTH}:-2,showinfo", "-fps_mode", "passthrough", "-q:v", "5",
                    "-frames:v", str(MAX_KEYFRAMES), str(Path(folder) / "k%04d.jpg")], timeout=60)
        log = out.stderr.decode("utf-8", "ignore")
        duration = _duration(log)
        wanted = frames or frames_for(duration)
        files = sorted(Path(folder).glob("k*.jpg"))
        times = [float(value) for value in re.findall(r"pts_time:\s*([0-9.]+)", log)]
        if len(files) < wanted and 0 < duration <= 60:
            for path in files:
                path.unlink(missing_ok=True)
            rate = wanted / duration
            even = _run([ffmpeg, "-v", "info", "-nostdin", "-i", str(video), "-an",
                         "-vf", f"fps={rate:.4f},scale={STRIP_FRAME_WIDTH}:-2,showinfo", "-q:v", "5",
                         str(Path(folder) / "e%04d.jpg")], timeout=60)
            even_files = sorted(Path(folder).glob("e*.jpg"))
            if even_files:
                files = even_files
                times = [float(value) for value in re.findall(r"pts_time:\s*([0-9.]+)", even.stderr.decode("utf-8", "ignore"))]
        if not files:
            return None
        times = (times + [0.0] * len(files))[:len(files)]
        # Two rows only when there are enough moments to fill them.
        rows = 2 if wanted > STRIP_FRAMES and len(files) >= STRIP_FRAMES_LONG else 1
        picks = _pick(len(files), STRIP_FRAMES * rows if rows == 2 else min(wanted, STRIP_FRAMES))
        chosen = [files[index] for index in picks]
        strip = Path(folder) / "strip.jpg"
        inputs: List[str] = []
        for path in chosen:
            inputs += ["-i", str(path)]
        count = len(chosen)
        if count == 1:
            graph = "[0:v]null"
        elif rows == 2:
            half = count // 2
            top = "".join(f"[{index}:v]" for index in range(half)) + f"hstack=inputs={half}[top];"
            bottom = "".join(f"[{index}:v]" for index in range(half, count)) + f"hstack=inputs={count - half}[bottom];"
            graph = top + bottom + "[top][bottom]vstack=inputs=2"
        else:
            graph = "".join(f"[{index}:v]" for index in range(count)) + f"hstack=inputs={count}"
        made = _run([ffmpeg, "-v", "error", "-nostdin", *inputs, "-filter_complex", graph, "-frames:v", "1", "-q:v", "5",
                     str(strip)], timeout=30)
        if made.returncode != 0 or not strip.is_file():
            return None
        return {"image": base64.b64encode(strip.read_bytes()).decode("ascii"),
                "times": [round(times[index], 2) for index in picks], "rows": rows}


def levels(ffmpeg: str, video: Path) -> Optional[np.ndarray]:
    """Sound level (dBFS) every 0.1 s, or None when the clip has no sound."""
    # At most MAX_LEVEL_SECONDS of sound is decoded, so a crafted clip cannot fill memory.
    out = _run([ffmpeg, "-v", "error", "-nostdin", "-i", str(video), "-vn", "-ac", "1", "-ar", str(RATE),
                "-t", str(MAX_LEVEL_SECONDS), "-f", "f32le", "-"], timeout=60)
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
