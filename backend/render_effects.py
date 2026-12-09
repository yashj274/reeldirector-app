"""Clip effects in the export: per-frame blur, flash, black & white and spin.

Mirrors fxAt() in frontend/src/editor/effects.ts and reads the same data
(effects_data.json, written by tools/effect_presets.py). Zooms and fades arrive from the app
already as motion keys and fade lengths; this module adds the rest. Every filter keeps the
frame size constant (sendcmd changes values only), which FFmpeg 6 needs.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List, Optional

EFFECTS: Dict[str, Dict[str, Any]] = {e["id"]: e for e in json.loads((Path(__file__).with_name("effects_data.json")).read_text())}
DEFAULT_SECONDS, MIN_SECONDS, MAX_SECONDS = 0.6, 0.2, 2.0


def clean(effect: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(effect, dict) or effect.get("id") not in EFFECTS:
        return None
    try:
        duration = float(effect.get("duration") or DEFAULT_SECONDS)
    except (TypeError, ValueError):
        duration = DEFAULT_SECONDS
    return {"id": effect["id"], "duration": duration if math.isfinite(duration) else DEFAULT_SECONDS}


def effect_seconds(effect: Dict[str, Any], clip_seconds: float) -> float:
    wanted = min(MAX_SECONDS, max(MIN_SECONDS, float(effect.get("duration") or DEFAULT_SECONDS)))
    return min(wanted, max(0.05, clip_seconds / 2))


def curve_at(keys: Optional[List[List[float]]], u: float, rest: float) -> float:
    if not keys:
        return rest
    t = min(1.0, max(0.0, u))
    if t <= keys[0][0]:
        return keys[0][1]
    if t >= keys[-1][0]:
        return keys[-1][1]
    index = next(i for i, key in enumerate(keys) if key[0] >= t)
    a, b = keys[index - 1], keys[index]
    k = (t - a[0]) / max(1e-6, b[0] - a[0])
    return a[1] + (b[1] - a[1]) * k * k * (3 - 2 * k)


def has_fx(effect: Optional[Dict[str, Any]]) -> bool:
    data = EFFECTS.get((effect or {}).get("id", ""))
    return bool(data and any(data.get(name) for name in ("blur", "bright", "gray", "rotate")))


def fx_at(effect: Dict[str, Any], local: float, clip_seconds: float) -> Dict[str, float]:
    data = EFFECTS[effect["id"]]
    length = clip_seconds if data["span"] == "whole" else effect_seconds(effect, clip_seconds)
    start = clip_seconds - length if data["span"] == "out" else 0.0
    u = (local - start) / max(1e-6, length)
    return {
        "blur": max(0.0, curve_at(data.get("blur"), u, 0)),
        "bright": min(4.0, max(0.0, curve_at(data.get("bright"), u, 1))),
        "gray": min(1.0, max(0.0, curve_at(data.get("gray"), u, 0))),
        "rotate": curve_at(data.get("rotate"), u, 0),
    }


def _mixer(gray: float, bright: float) -> List[float]:
    """CSS grayscale(gray) then brightness(bright), as colorchannelmixer rows (rr rg rb gr …)."""
    k = 1 - gray
    rows = [
        [0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k],
        [0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k],
        [0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k],
    ]
    return [value * bright for row in rows for value in row]


MIXER_KEYS = ["rr", "rg", "rb", "gr", "gg", "gb", "br", "bg", "bb"]


def fx_filter(effect: Any, clip_seconds: float, fps: int, width: int, commands_file: Path) -> str:
    """Filters (after the clip is framed and moved) for the effect's per-frame look, or ''."""
    effect = clean(effect)
    if not effect or not has_fx(effect) or clip_seconds <= 0:
        return ""
    data = EFFECTS[effect["id"]]
    use_mix = bool(data.get("bright") or data.get("gray"))
    use_blur = bool(data.get("blur"))
    use_rotate = bool(data.get("rotate"))
    lines = []
    for index in range(int(math.ceil(clip_seconds * fps)) + 2):
        state = fx_at(effect, index / fps, clip_seconds)
        parts = []
        if use_rotate:
            parts.append(f"rotate@fx a {math.radians(state['rotate']):.6f}")
        if use_mix:
            # colorchannelmixer takes at most 2: split the brightness over two mixers
            # (clipping between them gives the same result as one).
            first = min(2.0, state["bright"])
            second = state["bright"] / first if first > 0 else 1.0
            for key, value in zip(MIXER_KEYS, _mixer(state["gray"], first)):
                parts.append(f"colorchannelmixer@fx {key} {value:.5f}")
            for key in ("rr", "gg", "bb"):
                parts.append(f"colorchannelmixer@fx2 {key} {second:.5f}")
        if use_blur:
            parts.append(f"gblur@fx sigma {state['blur'] / 100 * width:.3f}")
        lines.append(f"{max(0.0, (index - 0.5) / fps):.4f} {', '.join(parts)};")
    commands_file.write_text("\n".join(lines) + "\n")
    path = commands_file.as_posix().replace(":", "\\:").replace("'", "\\'")
    chain = [f"sendcmd=f='{path}'"]
    if use_rotate:
        chain.append("rotate@fx=a=0:fillcolor=black")
    if use_mix:
        chain += ["format=rgb24", "colorchannelmixer@fx", "colorchannelmixer@fx2"]
    if use_blur:
        chain.append("gblur@fx=sigma=0")
    return ",".join(chain)
