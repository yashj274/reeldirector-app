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


def _curve(keys: List[Dict[str, float]], name: str, u: str) -> str:
    """FFmpeg expression for motion_at(keys, u)[name]: the same smoothstep between keys."""
    expr = f"{keys[-1][name]:.5f}"
    for a, b in reversed(list(zip(keys, keys[1:]))):
        span = max(1e-6, b["t"] - a["t"])
        k = f"clip(({u}-{a['t']:.5f})/{span:.6f},0,1)"
        segment = f"({a[name]:.5f}+({b[name] - a[name]:.5f})*{k}*{k}*(3-2*{k}))"
        expr = f"if(lt({u},{b['t']:.5f}),{segment},{expr})"
    return expr


def crop_filter(keys: List[Dict[str, float]], duration: float, fps: int, width: int, height: int, commands_file: Path) -> str:
    """Filter (after the clip is framed at width x height and fps) that applies the move.

    Uses `perspective` with per-frame expressions: the output size never changes. (The
    earlier crop-size commands stalled FFmpeg 6 whenever a move zoomed back out.)
    `commands_file` is kept for the call sites; nothing is written to it.
    """
    del commands_file
    u = f"clip(on/{max(0.01, duration) * fps:.6f},0,1)"
    scale, x, y = (_curve(keys, name, u) for name in ("scale", "x", "y"))
    left = f"(W*(0.5+{x})-W/(2*{scale}))"
    right = f"(W*(0.5+{x})+W/(2*{scale}))"
    top = f"(H*(0.5+{y})-H/(2*{scale}))"
    bottom = f"(H*(0.5+{y})+H/(2*{scale}))"
    return (f"perspective=x0='{left}':y0='{top}':x1='{right}':y1='{top}':x2='{left}':y2='{bottom}':"
            f"x3='{right}':y3='{bottom}':interpolation=linear:sense=source:eval=frame,setsar=1")
