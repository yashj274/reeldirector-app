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


# ---------------- Styles (per-pixel looks on the whole clip) ----------------
# The preview draws the same pictures with the GPU shaders in frontend/src/editor/glTransitions.ts
# (STYLE_BODIES); tests/test_fx_parity.py compares them.
STYLES = {"rgb_split", "mirror", "mirror_v", "kaleido", "pixelate", "grain", "vhs",
          "prism", "light_leak", "noir", "duotone", "posterize", "invert", "glitch", "film_burn"}


def style_of(effect: Any) -> Optional[str]:
    effect = clean(effect)
    style = EFFECTS[effect["id"]].get("style") if effect else None
    return style if style in STYLES else None


LUMA = "0.2126:0.7152:0.0722"


GLOWS = {  # style: (centre uv, radius, strength, colour) — the shaders' numbers
    "light_leak": ((1.0, 0.0), 0.85, 0.85, (1.0, 0.55, 0.2)),
    "film_burn": ((0.0, 0.75), 0.8, 0.95, (1.0, 0.35, 0.08)),
}


def _light_leak_image(width: int, height: int, path: Path, style: str = "light_leak") -> None:
    """The shader's glow: colour * (1 - smoothstep(0, radius, d)) * strength around a centre."""
    import cv2
    import numpy as np
    (cx, cy), radius, strength, colour = GLOWS[style]
    asp = width / height
    ys, xs = np.mgrid[0:height, 0:width]
    u = ((xs + 0.5) / width - cx) * asp
    v = (ys + 0.5) / height - cy
    d = np.sqrt(u * u + v * v) / math.hypot(asp, 1.0)
    t = np.clip(d / radius, 0, 1)
    g = (1 - t * t * (3 - 2 * t)) * strength
    rgb = np.stack([g * colour[0], g * colour[1], g * colour[2]], axis=-1)
    cv2.imwrite(str(path), cv2.cvtColor(np.round(rgb * 255).astype(np.uint8), cv2.COLOR_RGB2BGR))


def style_filter(style: Optional[str], width: int, height: int, work: Optional[Path] = None) -> str:
    """Filtergraph text for a style at width x height (one input, one output), or ''.
    `work` is where a style can write a helper image (light leak)."""
    half_w, half_h = width // 2, height // 2
    if style == "rgb_split":
        k = max(1, round(0.012 * width))
        return f"rgbashift=rh=-{k}:bh={k}:edge=smear"
    if style == "mirror":
        return (f"split[sa][sb];[sa]crop={half_w}:{height}:0:0[sl];[sb]crop={half_w}:{height}:0:0,hflip[sr];"
                f"[sl][sr]hstack,scale={width}:{height}")
    if style == "mirror_v":
        return (f"split[sa][sb];[sa]crop={width}:{half_h}:0:0[st];[sb]crop={width}:{half_h}:0:0,vflip[sd];"
                f"[st][sd]vstack,scale={width}:{height}")
    if style == "kaleido":
        return (f"crop={half_w}:{half_h}:0:0,split[ka][kb];[kb]hflip[kc];[ka][kc]hstack,split[kd][ke];[ke]vflip[kf];"
                f"[kd][kf]vstack,scale={width}:{height}")
    if style == "pixelate":
        rows = max(1, int(48 * height / width + 0.5))
        return f"scale=48:{rows}:flags=neighbor,scale={width}:{height}:flags=neighbor"
    if style == "grain":
        return "noise=alls=18:allf=t+u"
    if style == "prism":
        # Red sampled from a frame 2.5% larger, blue from one 2.5% smaller (black around it), green as is.
        big_w, big_h = round(width * 1.025), round(height * 1.025)
        small_w, small_h = round(width / 1.025) // 2 * 2, round(height / 1.025) // 2 * 2
        return (f"format=rgb24,split=3[pa][pb][pc];"
                f"[pa]lutrgb=g=0:b=0,scale={big_w}:{big_h},crop={width}:{height}[pr];"
                f"[pb]lutrgb=r=0:b=0[pg];"
                f"[pc]lutrgb=r=0:g=0,scale={small_w}:{small_h},pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black[pbl];"
                f"[pr][pg]blend=all_mode=addition[prg];[prg][pbl]blend=all_mode=addition")
    if style in GLOWS:
        path = (work or Path("/tmp")) / f"{style}_{width}x{height}.png"
        if not path.exists():
            _light_leak_image(width, height, path, style)
        escaped = str(path).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
        return f"format=rgb24[lm];movie='{escaped}',format=rgb24[lg];[lm][lg]blend=all_mode=screen"
    if style == "noir":
        curve = "clip(255*((val/255-0.5)*1.35+0.5),0,255)"
        return (f"format=rgb24,colorchannelmixer={LUMA}:0:{LUMA}:0:{LUMA}:0,"
                f"lutrgb=r='{curve}':g='{curve}':b='{curve}'")
    if style == "duotone":
        low, high = (0.16, 0.08, 0.45), (1.0, 0.62, 0.32)
        parts = ":".join(f"{c}='clip(255*({lo}+({hi}-{lo})*val/255),0,255)'" for c, lo, hi in zip("rgb", low, high))
        return f"format=rgb24,colorchannelmixer={LUMA}:0:{LUMA}:0:{LUMA}:0,lutrgb={parts}"
    if style == "posterize":
        curve = "floor(val/255*3.999)/3*255"
        return f"format=rgb24,lutrgb=r='{curve}':g='{curve}':b='{curve}'"
    if style == "invert":
        return "negate"
    if style == "glitch":
        k = max(1, round(0.015 * width))
        chain = [f"format=rgb24,rgbashift=rh=-{k}:bh={k}:edge=smear,split=3[g0][g1][g2]"]
        last = "g0"
        for index, (top, bottom, shift) in enumerate(((0.30, 0.36, 0.06), (0.62, 0.66, -0.04))):
            y0 = math.floor(top * height - 0.5) + 1
            rows = math.ceil(bottom * height - 0.5) - y0
            offset = round(abs(shift) * width)
            crop_x, at_x = (offset, 0) if shift > 0 else (0, offset)
            chain.append(f"[g{index + 1}]crop={width - offset}:{rows}:{crop_x}:{y0}[t{index}];"
                         f"[{last}][t{index}]overlay={at_x}:{y0}:format=gbrp[o{index}]")
            last = f"o{index}"
        return ";".join(chain).rsplit(f"[{last}]", 1)[0] + ",format=rgb24"
    if style == "vhs":
        k = max(1, round(0.006 * width))
        return f"rgbashift=rh=-{k}:bh={k}:edge=smear,drawgrid=w=iw:h=4:t=1:c=black@0.25,noise=alls=8:allf=t+u"
    return ""
