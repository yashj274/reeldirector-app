"""Keyframed zoom and position for the export. Mirrors frontend/src/editor/motion.ts.

Keys: [{t, scale, x, y}] with t a share (0..1) of the clip's length on the timeline.
Applied while each clip is prepared: a per-frame crop of the view, scaled back to the
reel's size, so the move matches the preview frame for frame.
"""
import math
from pathlib import Path
from typing import Any, Dict, List, Optional

MAX_SCALE = 3.0


def _round(value: float) -> float:
    return math.floor(value * 10000 + 0.5) / 10000


def pan_limit(scale: float) -> float:
    return max(0.0, (1 - 1 / max(1.0, scale)) / 2)


def clean(keys: Any) -> Optional[List[Dict[str, float]]]:
    if not isinstance(keys, list) or not keys:
        return None
    out = []
    for key in keys[:24]:
        if not isinstance(key, dict):
            return None
        try:
            t, scale, x, y = (float(key.get(name, default)) for name, default in (("t", 0), ("scale", 1), ("x", 0), ("y", 0)))
        except (TypeError, ValueError):
            return None
        if not all(math.isfinite(value) for value in (t, scale, x, y)):
            return None
        scale = min(MAX_SCALE, max(1.0, scale))
        limit = pan_limit(scale)
        out.append({"t": _round(min(1.0, max(0.0, t))), "scale": _round(scale),
                    "x": _round(min(limit, max(-limit, x))), "y": _round(min(limit, max(-limit, y)))})
    out.sort(key=lambda key: key["t"])
    unique = [key for index, key in enumerate(out) if index == 0 or key["t"] - out[index - 1]["t"] > 1e-3]
    if not any(key["scale"] != 1 or key["x"] != 0 or key["y"] != 0 for key in unique):
        return None
    return unique


def motion_at(keys: Optional[List[Dict[str, float]]], u: float) -> Dict[str, float]:
    if not keys:
        return {"scale": 1.0, "x": 0.0, "y": 0.0}
    t = min(1.0, max(0.0, u))
    first, last = keys[0], keys[-1]
    if t <= first["t"]:
        return {k: first[k] for k in ("scale", "x", "y")}
    if t >= last["t"]:
        return {k: last[k] for k in ("scale", "x", "y")}
    index = next(i for i, key in enumerate(keys) if key["t"] >= t)
    a, b = keys[index - 1], keys[index]
    k = (t - a["t"]) / max(1e-6, b["t"] - a["t"])
    k = k * k * (3 - 2 * k)
    return {name: a[name] + (b[name] - a[name]) * k for name in ("scale", "x", "y")}


def crop_filter(keys: List[Dict[str, float]], duration: float, fps: int, width: int, height: int, commands_file: Path) -> str:
    """Filters (after the clip is framed at width x height and fps) that apply the move."""
    lines = []
    frames = max(1, int(math.ceil(duration * fps)) + 1)
    for index in range(frames + 1):
        state = motion_at(keys, (index / fps) / max(0.01, duration))
        w = max(2, int(round(width / state["scale"] / 2)) * 2)
        h = max(2, int(round(height / state["scale"] / 2)) * 2)
        x = min(width - w, max(0, int(round((0.5 + state["x"]) * width - w / 2))))
        y = min(height - h, max(0, int(round((0.5 + state["y"]) * height - h / 2))))
        at = max(0.0, (index - 0.5) / fps)
        lines.append(f"{at:.4f} crop@move w {w}, crop@move h {h}, crop@move x {x}, crop@move y {y};")
    commands_file.write_text("\n".join(lines) + "\n")
    path = commands_file.as_posix().replace(":", "\\:").replace("'", "\\'")
    first = motion_at(keys, 0)
    w0 = max(2, int(round(width / first["scale"] / 2)) * 2)
    h0 = max(2, int(round(height / first["scale"] / 2)) * 2)
    return (f"sendcmd=f='{path}',crop@move=w={w0}:h={h0}:x=(iw-ow)/2:y=(ih-oh)/2:exact=1,"
            f"scale={width}:{height}:flags=bicubic,setsar=1")
