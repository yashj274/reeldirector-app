"""Video stabilization for recorded takes (a web app cannot use the iPhone camera's own
stabilizer, so shaky handheld takes are smoothed here).

Built to be cheap enough for a small server:
  1. analyze(): decode the take at a tiny size (144 px wide, 30 fps), measure how the
     picture moves between frames with phase correlation, smooth that camera path, and
     keep the difference: the shake. The result is a short list of per-frame offsets.
  2. The app's preview shifts the clip by those offsets as it plays (CSS), and the
     export crops the same offsets while it encodes the clip anyway (crop_filter). So
     stabilizing never re-encodes or stores a second copy of the video.
Intended movement (a pan, a walk) survives because only the fast part of the motion,
the shake, is removed. A slight fixed zoom hides the moving edges, as phone cameras do.
"""
import math
import re
import subprocess
import ffmpeg_safety
from pathlib import Path
from typing import Any, Dict, List, Optional

ANALYSIS_FPS = 30
ANALYSIS_WIDTH = 144
SMOOTHING_SECONDS = 0.5   # gaussian sigma of the smoothed camera path
MAX_ZOOM = 1.15           # never crop more than this to hide the edges
MAX_SECONDS = 90


def probe(ffmpeg: str, source: Path) -> Dict[str, Any]:
    info = ffmpeg_safety.run([ffmpeg, "-hide_banner", "-i", str(source)], stdout=subprocess.DEVNULL,
                          stderr=subprocess.PIPE, timeout=30).stderr.decode(errors="replace")
    # Anchored to FFmpeg's own lines, so container metadata (a title tag holding "Duration: ...")
    # cannot stand in for them.
    duration = re.search(r"^\s*Duration: (\d+):(\d+):([\d.]+)", info, re.M)
    size = re.search(r"^\s*Stream #\d+:\d+\S*: Video: .*?, (\d{2,5})x(\d{2,5})", info, re.M)
    rotation = re.search(r"rotation of (-?[\d.]+)|rotate\s*:\s*(-?\d+)", info)
    width, height = (int(size.group(1)), int(size.group(2))) if size else (None, None)
    if rotation and width and abs(float(rotation.group(1) or rotation.group(2))) % 180 == 90:
        width, height = height, width  # FFmpeg turns the picture upright before filters
    return {
        "duration": int(duration.group(1)) * 3600 + int(duration.group(2)) * 60 + float(duration.group(3)) if duration else None,
        "width": width, "height": height,
        "audio": bool(re.search(r"Stream #\d+:\d+.*Audio:", info)),
    }


def _gaussian_smooth(values, sigma: float):
    import numpy as np

    radius = max(1, int(math.ceil(3 * sigma)))
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    padded = np.pad(values, (radius, radius), mode="reflect" if len(values) > radius else "edge")
    return np.convolve(padded, kernel, mode="valid")


def analyze(ffmpeg: str, source: Path) -> Dict[str, Any]:
    """Measure a take's shake. Returns {'fps', 'zoom', 'path': [[dx, dy], ...]} where each
    pair is how far to move that frame (fractions of the frame's width and height)."""
    import cv2
    import numpy as np

    info = probe(ffmpeg, source)
    if not info["duration"] or not info["width"]:
        raise ValueError("This clip could not be read")
    if info["duration"] > MAX_SECONDS:
        raise ValueError("Only clips up to 90 seconds can be stabilized")
    width = ANALYSIS_WIDTH
    # Very tall or very long pictures cannot blow up the buffer: height at most 4x the width,
    # and never more than MAX_SECONDS of frames, whatever the file claims.
    height = min(4 * width, max(16, int(round(width * info["height"] / info["width"] / 2)) * 2))
    raw = ffmpeg_safety.run(
        [ffmpeg, "-v", "error", "-threads", "1", "-skip_loop_filter", "all", "-flags2", "fast", "-i", str(source),
         "-vf", f"fps={ANALYSIS_FPS},scale={width}:{height}:flags=area,format=gray", "-t", str(MAX_SECONDS),
         "-f", "rawvideo", "-"],
        check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180,
    ).stdout
    frames = np.frombuffer(raw, np.uint8)[: (len(raw) // (width * height)) * width * height].reshape(-1, height, width)
    if len(frames) < 3:
        return {"fps": ANALYSIS_FPS, "zoom": 1.0, "path": []}

    window = cv2.createHanningWindow((width, height), cv2.CV_32F)
    moves = [(0.0, 0.0)]
    previous = frames[0].astype(np.float32)
    for frame in frames[1:]:
        current = frame.astype(np.float32)
        (dx, dy), response = cv2.phaseCorrelate(previous, current, window)
        # A weak match (a cut, a flash, a blank frame) is treated as no movement.
        moves.append((dx, dy) if response > 0.05 and abs(dx) < width / 4 and abs(dy) < height / 4 else (0.0, 0.0))
        previous = current
    moves = np.array(moves, dtype=np.float64)
    path = np.cumsum(moves, axis=0)  # where the scene has drifted to, in analysis pixels
    sigma = SMOOTHING_SECONDS * ANALYSIS_FPS
    smooth = np.stack([_gaussian_smooth(path[:, 0], sigma), _gaussian_smooth(path[:, 1], sigma)], axis=1)
    # Moving each frame by (smooth - path) puts the scene where the smooth path says it should be.
    correction = (smooth - path) / np.array([width, height])

    # Zoom just enough to keep the frame filled; past the cap, keep the biggest corrections in check.
    limit = (1 - 1 / MAX_ZOOM) / 2
    needed = float(np.max(np.abs(correction))) if len(correction) else 0.0
    if needed > limit:
        correction *= limit / needed
        needed = limit
    zoom = 1 / (1 - 2 * needed) if needed > 0 else 1.0
    return {
        "fps": ANALYSIS_FPS,
        "zoom": round(min(MAX_ZOOM, zoom * 1.004), 4),  # a hair extra so rounding never shows an edge
        "path": [[round(float(x), 5), round(float(y), 5)] for x, y in correction],
    }


def offset_at(stabilization: Dict[str, Any], source_seconds: float) -> List[float]:
    path = stabilization.get("path") or []
    if not path:
        return [0.0, 0.0]
    index = int(round(source_seconds * float(stabilization.get("fps") or ANALYSIS_FPS)))
    return path[max(0, min(len(path) - 1, index))]


def valid(stabilization: Any) -> Optional[Dict[str, Any]]:
    """A stored stabilization that is safe to use, or None."""
    if not isinstance(stabilization, dict):
        return None
    try:
        zoom = float(stabilization.get("zoom"))
        fps = float(stabilization.get("fps"))
        path = [[float(x), float(y)] for x, y in stabilization.get("path") or []]
    except (TypeError, ValueError):
        return None
    if not (1 <= zoom <= MAX_ZOOM + 1e-6) or not (1 <= fps <= 120) or not path or len(path) > MAX_SECONDS * 120:
        return None
    limit = (1 - 1 / zoom) / 2 + 1e-4
    if any(not (math.isfinite(x) and math.isfinite(y)) or abs(x) > limit or abs(y) > limit for x, y in path):
        return None
    return {"zoom": zoom, "fps": fps, "path": path}


def crop_filter(stabilization: Dict[str, Any], trim_start: float, duration: float, commands_file: Path) -> str:
    """FFmpeg filters that apply the stabilization to a clip cut from `trim_start` seconds.

    Placed first in the clip's filter chain, where timestamps start at 0 for `trim_start`.
    A small command file moves the crop window every frame; the crop keeps 1/zoom of the
    frame, so the rest of the chain scales it back up as usual.
    """
    zoom = stabilization["zoom"]
    fps = float(stabilization["fps"])
    lines = []
    first = int(math.floor(trim_start * fps))
    last = int(math.ceil((trim_start + duration) * fps)) + 1
    for index in range(first, last + 1):
        dx, dy = offset_at(stabilization, index / fps)
        # Half a frame early, so rounding never makes a command land after its frame.
        at = max(0.0, (index - 0.5) / fps - trim_start)
        # Moving the picture right by dx = moving the crop window left by dx.
        lines.append(f"{at:.4f} crop@stab x '(iw-ow)/2-({dx:.5f})*iw', crop@stab y '(ih-oh)/2-({dy:.5f})*ih';")
    commands_file.write_text("\n".join(lines) + "\n")
    path = commands_file.as_posix().replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
    return (f"sendcmd=f='{path}',"
            f"crop@stab=w=trunc(iw/{zoom:.4f}/2)*2:h=trunc(ih/{zoom:.4f}/2)*2:x=(iw-ow)/2:y=(ih-oh)/2:exact=1")
