"""Clip transitions for the FFmpeg export.

Mirrors frontend/src/editor/transitions.ts exactly (a test compares the two value by
value). As in CapCut and Instagram Edits, a transition of length d OVERLAPS the two
clips: clip B starts d seconds before clip A ends, both are drawn while it plays, and
the reel is d seconds shorter.

How a reel with transitions is joined (join_clips):
  1. Every clip has already been normalized to the same size, frame rate and codec,
     with keyframes exactly where its overlaps begin and end.
  2. The part of each clip outside its overlaps is copied as is (no re-encode).
  3. Each overlap is drawn frame by frame: A's last frames and B's first frames are
     decoded side by side, composited here with OpenCV, and encoded.
  4. The sound is one continuous track: each clip's audio, crossfaded over each overlap.
Frames stream through pipes one at a time, so memory stays flat at 1080p.
"""
import math
import subprocess
import ffmpeg_safety
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

LAYER_TYPES = (
    "dissolve", "black", "white", "flash", "blur",
    "pull_in", "pull_out", "spin", "whip_left", "whip_right", "shake",
    "push_left", "push_right", "push_up", "push_down", "wipe_left", "wipe_right",
    "circle", "stretch_v", "stretch_h",
    "wipe_up", "oval", "blink", "flicker", "zoom_bounce", "slide_bounce", "oval_out", "reveal",
    "quick_pan", "pan_around", "scanner",
)
# Pro, drawn per pixel (render_fx.py)
PRO_TYPES = (
    "zoom_blur", "whip_blur", "spin_blur", "cube", "flip", "light_leak", "film_burn", "flare",
    "rgb_split", "glitch", "vhs", "ripple", "swirl", "wave", "fisheye", "split", "feather", "clock", "diamond", "datamosh", "morph",
)
TYPES = LAYER_TYPES + PRO_TYPES
LEGACY = {"fade": "dissolve", "slide": "push_left", "zoom": "pull_in", "whip": "whip_left"}
MIN_SECONDS, MAX_SECONDS = 0.2, 1.5


def _round(value: float) -> float:
    """JavaScript's Math.round(value * 10000) / 10000 (half rounds up, not to even)."""
    return math.floor(value * 10000 + 0.5) / 10000


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


def normalize(transition: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """A usable transition {'type', 'duration'} with current names, or None."""
    if not isinstance(transition, dict):
        return None
    kind = LEGACY.get(str(transition.get("type")), transition.get("type"))
    try:
        duration = float(transition.get("duration"))
    except (TypeError, ValueError):
        return None
    if kind not in TYPES or not math.isfinite(duration) or duration <= 0:
        return None
    return {"type": kind, "duration": min(MAX_SECONDS, max(MIN_SECONDS, duration))}


def joint_overlap(duration: float, before: float, after: float) -> float:
    """The overlap used at a joint: never more than half of either clip."""
    return _round(max(0.0, min(duration, before / 2, after / 2)))


# ------------------------------------------------------------------ the maths (keep in step with transitions.ts)

def ease(p: float) -> float:
    t = _clamp01(p)
    return 4 * t * t * t if t < 0.5 else 1 - math.pow(-2 * t + 2, 3) / 2


def _bump(p: float) -> float:
    return math.sin(math.pi * _clamp01(p))


def _window(p: float, start: float, end: float) -> float:
    return ease((_clamp01(p) - start) / (end - start))


def back_out(t: float) -> float:
    """easeOutBack, the twin of backOut() in transitions.ts."""
    c1 = 1.70158
    c3 = c1 + 1
    u = _clamp01(t) - 1
    return 1 + c3 * u * u * u + c1 * u * u


NONE = {"opacity": 1.0, "x": 0.0, "y": 0.0, "sx": 1.0, "sy": 1.0, "rot": 0.0, "blur": 0.0, "bright": 1.0}


def _frame(a: Dict[str, float], b: Dict[str, float], mask=None, wash=None) -> Dict[str, Any]:
    return {"a": {**NONE, **a}, "b": {**NONE, **b}, "mask": mask or {"kind": "none"}, "wash": wash}


def transition_frame(kind: str, progress: float) -> Dict[str, Any]:
    """How the outgoing layer A and the incoming layer B look at progress p (0 → 1)."""
    p = _clamp01(progress)
    e = ease(p)
    late = p >= 0.5
    r = _round
    if kind == "dissolve":
        return _frame({}, {"opacity": e})
    if kind in ("black", "white"):
        return _frame({}, {"opacity": 1 if late else 0}, wash={"color": kind, "alpha": r(ease(1 - abs(2 * p - 1)))})
    if kind == "flash":
        glow = math.pow(1 - abs(2 * p - 1), 1.6)
        return _frame({"bright": r(1 + 1.4 * glow)}, {"opacity": 1 if late else 0, "bright": r(1 + 1.4 * glow)},
                      wash={"color": "white", "alpha": r(0.85 * glow)})
    if kind == "blur":
        return _frame({"blur": r(0.035 * _window(p, 0, 0.6))},
                      {"opacity": _window(p, 0.25, 0.75), "blur": r(0.035 * (1 - _window(p, 0.4, 1)))})
    if kind == "pull_in":
        return _frame({"sx": r(1 + 0.6 * e), "sy": r(1 + 0.6 * e), "blur": r(0.03 * _bump(p))},
                      {"opacity": _window(p, 0.3, 0.7), "sx": r(1.6 - 0.6 * e), "sy": r(1.6 - 0.6 * e), "blur": r(0.03 * _bump(p))})
    if kind == "pull_out":
        return _frame({"sx": r(1 - 0.3 * e), "sy": r(1 - 0.3 * e), "blur": r(0.02 * _bump(p))},
                      {"opacity": _window(p, 0.3, 0.7), "sx": r(1.45 - 0.45 * e), "sy": r(1.45 - 0.45 * e), "blur": r(0.02 * _bump(p))})
    if kind == "spin":
        zoom = r(1 + 0.35 * _bump(p))
        return _frame({"rot": r(180 * e), "sx": zoom, "sy": zoom, "blur": r(0.025 * _bump(p))},
                      {"opacity": 1 if late else 0, "rot": r(-180 * (1 - e)), "sx": zoom, "sy": zoom, "blur": r(0.025 * _bump(p))})
    if kind in ("whip_left", "whip_right"):
        direction = -1 if kind == "whip_left" else 1
        return _frame({"x": r(direction * e), "blur": r(0.04 * _bump(p))}, {"x": r(-direction * (1 - e)), "blur": r(0.04 * _bump(p))})
    if kind == "shake":
        amount = _bump(p)
        zoom = r(1 + 0.12 * amount)
        jx = r(0.045 * amount * math.sin(2 * math.pi * 6 * p))
        jy = r(0.03 * amount * math.cos(2 * math.pi * 4.5 * p))
        return _frame({"x": jx, "y": jy, "sx": zoom, "sy": zoom, "blur": r(0.01 * amount)},
                      {"opacity": 1 if late else 0, "x": jx, "y": jy, "sx": zoom, "sy": zoom, "blur": r(0.01 * amount)})
    if kind == "push_left":
        return _frame({"x": r(-e)}, {"x": r(1 - e)})
    if kind == "push_right":
        return _frame({"x": r(e)}, {"x": r(e - 1)})
    if kind == "push_up":
        return _frame({"y": r(-e)}, {"y": r(1 - e)})
    if kind == "push_down":
        return _frame({"y": r(e)}, {"y": r(e - 1)})
    if kind == "wipe_left":
        return _frame({}, {}, mask={"kind": "wipe", "from": "right", "amount": r(e)})
    if kind == "wipe_right":
        return _frame({}, {}, mask={"kind": "wipe", "from": "left", "amount": r(e)})
    if kind == "circle":
        return _frame({}, {}, mask={"kind": "circle", "amount": r(e)})
    if kind == "oval":
        return _frame({}, {}, mask={"kind": "oval", "amount": r(e)})
    if kind == "wipe_up":
        return _frame({}, {}, mask={"kind": "wipe", "from": "down", "amount": r(e)})
    if kind == "blink":
        alpha = max(0.0, 1 - abs(p - 0.3) / 0.08, 1 - abs(p - 0.55) / 0.1)
        return _frame({}, {"opacity": 1 if p >= 0.55 else 0}, wash={"color": "black", "alpha": r(min(1.0, alpha))})
    if kind == "flicker":
        on = p >= 0.8 or math.floor(p * 8) % 2 == 1
        glow = r(1 + 0.3 * _bump(p))
        return _frame({"bright": glow}, {"opacity": 1 if on else 0, "bright": glow})
    if kind == "zoom_bounce":
        s = r(0.5 + 0.5 * back_out(p))
        return _frame({"sx": r(1 + 0.15 * e), "sy": r(1 + 0.15 * e)}, {"opacity": _window(p, 0, 0.25), "sx": s, "sy": s})
    if kind == "slide_bounce":
        return _frame({"x": r(-0.25 * e)}, {"x": r(1 - back_out(p))})
    if kind == "oval_out":
        return _frame({}, {}, mask={"kind": "oval_out", "amount": r(e)})
    if kind == "reveal":
        return _frame({"y": r(-e)}, {}, mask={"kind": "wipe", "from": "down", "amount": r(e)})
    if kind == "quick_pan":
        zoom = r(1.1 - 0.1 * e)
        return _frame({"x": r(-e), "blur": r(0.06 * _bump(p))}, {"x": r(1 - e), "sx": zoom, "sy": zoom, "blur": r(0.06 * _bump(p))})
    if kind == "pan_around":
        return _frame({"x": r(e), "rot": r(8 * e), "blur": r(0.035 * _bump(p))},
                      {"x": r(e - 1), "rot": r(-8 * (1 - e)), "blur": r(0.035 * _bump(p))})
    if kind == "scanner":
        glow = r(1 + 0.5 * _bump(p))
        return _frame({"bright": glow}, {"bright": glow}, mask={"kind": "wipe", "from": "up", "amount": r(e)})
    if kind == "stretch_v":
        return _frame({"sy": r(1 + 2 * e), "blur": r(0.015 * _bump(p))},
                      {"opacity": _window(p, 0.3, 0.7), "sy": r(3 - 2 * e), "blur": r(0.015 * _bump(p))})
    if kind == "stretch_h":
        return _frame({"sx": r(1 + 2 * e), "blur": r(0.015 * _bump(p))},
                      {"opacity": _window(p, 0.3, 0.7), "sx": r(3 - 2 * e), "blur": r(0.015 * _bump(p))})
    return _frame({}, {"opacity": e})


# ------------------------------------------------------------------ drawing one frame

def _draw_layer(image, fx: Dict[str, float], width: int, height: int):
    """One layer as the browser draws it: blur and brightness, then move/rotate/scale about the centre.

    Returns (picture, coverage) where coverage is None when the layer fills the frame.
    """
    import cv2
    import numpy as np

    picture = image
    sigma = fx["blur"] * width
    if sigma >= 0.6:
        # Blur a quarter-size copy: the same look for large blurs, many times faster.
        factor = 4 if sigma >= 4 else 1
        small = cv2.resize(picture, (width // factor, height // factor), interpolation=cv2.INTER_AREA) if factor > 1 else picture
        small = cv2.GaussianBlur(small, (0, 0), sigma / factor)
        picture = cv2.resize(small, (width, height), interpolation=cv2.INTER_LINEAR) if factor > 1 else small
    if abs(fx["bright"] - 1) > 1e-4:
        picture = cv2.convertScaleAbs(picture, alpha=fx["bright"], beta=0)
    moved = abs(fx["x"]) > 1e-4 or abs(fx["y"]) > 1e-4 or abs(fx["sx"] - 1) > 1e-4 or abs(fx["sy"] - 1) > 1e-4 or abs(fx["rot"]) > 1e-4
    if not moved:
        return picture, None
    angle = math.radians(fx["rot"])
    cos, sin = math.cos(angle), math.sin(angle)
    # CSS: translate(x, y) rotate(r) scale(sx, sy) about the centre, y pointing down.
    a, b = cos * fx["sx"], -sin * fx["sy"]
    c, d = sin * fx["sx"], cos * fx["sy"]
    cx, cy = width / 2, height / 2
    tx = cx + fx["x"] * width - (a * cx + b * cy)
    ty = cy + fx["y"] * height - (c * cx + d * cy)
    matrix = np.float32([[a, b, tx], [c, d, ty]])
    picture = cv2.warpAffine(picture, matrix, (width, height), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
    coverage = cv2.warpAffine(np.full((height, width), 255, np.uint8), matrix, (width, height), flags=cv2.INTER_LINEAR,
                              borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    return picture, coverage


def _mask(mask: Dict[str, Any], width: int, height: int):
    """Where clip B shows (uint8 0/255), or None when it shows everywhere."""
    import cv2
    import numpy as np

    kind = mask.get("kind")
    if kind == "none":
        return None
    amount = _clamp01(float(mask.get("amount", 1)))
    result = np.zeros((height, width), np.uint8)
    if kind == "wipe":
        side = mask.get("from")
        if side == "left":
            result[:, : round(amount * width)] = 255
        elif side == "right":
            result[:, round((1 - amount) * width):] = 255
        elif side == "up":
            result[: round(amount * height), :] = 255
        else:
            result[round((1 - amount) * height):, :] = 255
        return result
    if kind in ("oval", "oval_out"):
        size = amount if kind == "oval" else 1 - amount
        axes = (int(round(size * width * math.sqrt(0.5))), int(round(size * height * math.sqrt(0.5))))
        if axes[0] > 0 and axes[1] > 0:
            cv2.ellipse(result, (width // 2, height // 2), axes, 0, 0, 360, 255, -1, lineType=cv2.LINE_AA)
        return result if kind == "oval" else 255 - result
    radius = amount * math.hypot(width, height) / 2
    cv2.circle(result, (width // 2, height // 2), int(round(radius)), 255, -1, lineType=cv2.LINE_AA)
    return result


def composite(a_rgb, b_rgb, kind: str, progress: float, width: int, height: int):
    """The output frame (uint8 RGB) at progress p between frame a_rgb (clip A) and b_rgb (clip B)."""
    import numpy as np

    if kind in PRO_TYPES:
        import render_fx
        return render_fx.composite(kind, a_rgb, b_rgb, progress)

    state = transition_frame(kind, progress)
    a_picture, a_cover = _draw_layer(a_rgb, state["a"], width, height)
    out = a_picture.astype(np.float32)
    if a_cover is not None or state["a"]["opacity"] < 1:
        alpha_a = state["a"]["opacity"] * (a_cover.astype(np.float32) / 255 if a_cover is not None else 1.0)
        out = out * (alpha_a[..., None] if isinstance(alpha_a, np.ndarray) else alpha_a)

    if state["b"]["opacity"] > 0:
        b_picture, b_cover = _draw_layer(b_rgb, state["b"], width, height)
        alpha = np.full((height, width), state["b"]["opacity"], np.float32)
        if b_cover is not None:
            alpha *= b_cover.astype(np.float32) / 255
        mask = _mask(state["mask"], width, height)
        if mask is not None:
            alpha *= mask.astype(np.float32) / 255
        alpha = alpha[..., None]
        out = out * (1 - alpha) + b_picture.astype(np.float32) * alpha

    wash = state["wash"]
    if wash and wash["alpha"] > 0:
        colour = 255.0 if wash["color"] == "white" else 0.0
        out = out * (1 - wash["alpha"]) + colour * wash["alpha"]
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)


# ------------------------------------------------------------------ joining clips

def plan_joints(durations: Sequence[float], transitions_in: Sequence[Optional[Dict[str, Any]]], fps: int) -> List[Optional[Dict[str, Any]]]:
    """For each clip: the transition into it {'type', 'overlap', 'frames'} or None.

    Overlaps are whole frames, so every cut and keyframe lands exactly on a frame.
    """
    joints: List[Optional[Dict[str, Any]]] = [None] * len(durations)
    # The first clip can come in from black (an intro). It does not overlap anything,
    # so the reel keeps its length: overlap 0, and `frames` of the clip are drawn over black.
    intro = normalize(transitions_in[0]) if durations else None
    if intro:
        frames = int(round(joint_overlap(intro["duration"], durations[0], durations[0]) * fps))
        if frames >= 2:
            joints[0] = {"type": intro["type"], "frames": frames, "overlap": 0.0, "intro": True}
    for index in range(1, len(durations)):
        clean = normalize(transitions_in[index])
        if not clean:
            continue
        frames = int(round(joint_overlap(clean["duration"], durations[index - 1], durations[index]) * fps))
        if frames >= 2:
            joints[index] = {"type": clean["type"], "frames": frames, "overlap": frames / fps}
    return joints


def reel_length(durations: Sequence[float], joints: Sequence[Optional[Dict[str, Any]]]) -> float:
    return sum(durations) - sum(joint["overlap"] for joint in joints if joint)


def keyframe_times(index: int, duration: float, joints: Sequence[Optional[Dict[str, Any]]], fps: int) -> List[float]:
    """Where clip `index` needs keyframes so its plain part can be cut out without re-encoding."""
    times = []
    joint_in = joints[index] if index < len(joints) else None
    joint_out = joints[index + 1] if index + 1 < len(joints) else None
    if joint_in:
        times.append(joint_in["frames"] / fps)
    if joint_out:
        total = int(round(duration * fps))
        times.append((total - joint_out["frames"]) / fps)
    return times


def _frames(ffmpeg: str, source: Path, start: float, count: int, width: int, height: int):
    """Yield `count` RGB frames of `source` from `start` seconds, one at a time."""
    import numpy as np

    # One decoding thread: on a many-core host FFmpeg would otherwise reserve frame
    # buffers per core, and the small server's memory is shared with everything else.
    command = [ffmpeg, "-v", "error", "-threads", "1", "-ss", f"{max(0.0, start):.4f}", "-i", str(source), "-frames:v", str(count),
               "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    process = ffmpeg_safety.popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    size = width * height * 3
    last = None
    try:
        for _ in range(count):
            data = process.stdout.read(size) if process.stdout else b""
            if len(data) == size:
                last = np.frombuffer(data, np.uint8).reshape(height, width, 3)
            if last is None:
                last = np.zeros((height, width, 3), np.uint8)
            yield last  # a short clip repeats its last frame
    finally:
        if process.stdout:
            process.stdout.close()
        process.kill()
        process.wait()


def render_overlap(ffmpeg: str, clip_a: Optional[Path], a_duration: float, clip_b: Path, joint: Dict[str, Any],
                   width: int, height: int, fps: int, output: Path, encode: Sequence[str]) -> None:
    """Draw one transition into its own video piece (no sound). clip_a None: from black (intro)."""
    count = joint["frames"]
    total_a = int(round(a_duration * fps))
    encoder = ffmpeg_safety.popen(
        [ffmpeg, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}", "-r", str(fps),
         "-i", "-", *encode, "-an", "-f", "mpegts", str(output)],
        stdin=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    try:
        if clip_a is None:
            import numpy as np
            black = np.zeros((height, width, 3), np.uint8)
            tails = (black for _ in range(count))
        else:
            tails = _frames(ffmpeg, clip_a, (total_a - count) / fps + 0.25 / fps, count, width, height)
        heads = _frames(ffmpeg, clip_b, 0, count, width, height)
        for number, (frame_a, frame_b) in enumerate(zip(tails, heads)):
            # Frame k of n sits at progress (k + 0.5) / n: the overlap's own midpoints, as the preview samples it.
            progress = (number + 0.5) / count
            encoder.stdin.write(composite(frame_a, frame_b, joint["type"], progress, width, height).tobytes())
    finally:
        if encoder.stdin:
            encoder.stdin.close()
        error = encoder.stderr.read().decode("utf-8", "replace") if encoder.stderr else ""
        encoder.wait()
    if encoder.returncode:
        raise subprocess.CalledProcessError(encoder.returncode, "transition encode", stderr=error)


def join_clips(ffmpeg: str, clips: Sequence[Path], durations: Sequence[float], joints: Sequence[Optional[Dict[str, Any]]],
               width: int, height: int, fps: int, work: Path, encode: Sequence[str]) -> Path:
    """Join normalized clips with their transitions into one MP4 (video + one continuous sound track)."""
    pieces: List[Path] = []
    for index, clip in enumerate(clips):
        total = int(round(durations[index] * fps))
        skip = joints[index]["frames"] if joints[index] else 0
        keep = total - skip - (joints[index + 1]["frames"] if index + 1 < len(joints) and joints[index + 1] else 0)
        if skip:
            piece = work / f"joint-{index}.ts"
            before = clips[index - 1] if index else None  # the first clip's intro comes in from black
            render_overlap(ffmpeg, before, durations[index - 1] if index else 0.0, clip, joints[index], width, height, fps, piece, encode)
            pieces.append(piece)
        if keep > 0:
            piece = work / f"body-{index}.ts"
            # The clip has a keyframe exactly at `skip`, so this copy starts on that frame.
            ffmpeg_safety.run(
                [ffmpeg, "-y", "-v", "error", "-ss", f"{skip / fps + 0.25 / fps:.4f}", "-i", str(clip), "-frames:v", str(keep),
                 "-an", "-c:v", "copy", "-f", "mpegts", str(piece)],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300,
            )
            pieces.append(piece)

    listing = work / "joined.txt"
    listing.write_text("".join(f"file '{piece.name}'\n" for piece in pieces))

    # One continuous sound track: each clip's audio, crossfaded across each overlap.
    inputs: List[str] = []
    for clip in clips:
        inputs.extend(["-i", str(clip)])
    graph, current = [], "[0:a]"
    if joints and joints[0]:
        # Intro from black: the sound fades in with the picture.
        graph.append(f"[0:a]afade=t=in:st=0:d={joints[0]['frames'] / fps:.4f}[intro]")
        current = "[intro]"
    for index in range(1, len(clips)):
        label = f"[mix{index}]"
        if joints[index]:
            graph.append(f"{current}[{index}:a]acrossfade=d={joints[index]['overlap']:.4f}:c1=tri:c2=tri{label}")
        else:
            graph.append(f"{current}[{index}:a]concat=n=2:v=0:a=1{label}")
        current = label
    sound = work / "joined-audio.m4a"
    ffmpeg_safety.run(
        [ffmpeg, "-y", "-v", "error", *inputs, *(["-filter_complex", ";".join(graph), "-map", current] if graph else ["-map", "0:a"]),
         "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", str(sound)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300,
    )

    output = work / "joined.mp4"
    ffmpeg_safety.run(
        [ffmpeg, "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listing.name, "-i", sound.name,
         "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-shortest", "-movflags", "+faststart", output.name],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300, cwd=work,
    )
    return output
