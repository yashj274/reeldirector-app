"""Clip transitions for the FFmpeg export.

Mirrors frontend/src/editor/transitions.ts: a transition of length d at the joint
between clips A and B plays over the last d/2 of A and the first d/2 of B. Clips do
not overlap, so the reel's length and the timing of text, B-roll and music never
change. Each side is drawn on its own clip while that clip is normalized.
"""
from typing import Any, Dict, List, Optional

TYPES = ("fade", "slide", "zoom", "whip")
MIN_SECONDS, MAX_SECONDS = 0.1, 2.0
ZOOM_AMOUNT = 0.4
WHIP_BLUR = 0.012  # gaussian sigma as a fraction of the frame width


def joint_half(duration: float, before: float, after: float) -> float:
    return round(max(0.0, min(duration / 2, before / 2, after / 2)), 3)


def clip_transitions(durations: List[float], transitions_in: List[Optional[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    """For each clip: {'in': {'type', 'half'} | None, 'out': ... | None}."""
    result: List[Dict[str, Any]] = [{"in": None, "out": None} for _ in durations]
    for index in range(1, len(durations)):
        joint = transitions_in[index]
        if not joint or joint.get("type") not in TYPES:
            continue
        half = joint_half(float(joint["duration"]), durations[index - 1], durations[index])
        if half < 0.02:
            continue
        result[index]["in"] = {"type": joint["type"], "half": half}
        result[index - 1]["out"] = {"type": joint["type"], "half": half}
    return result


def _progress_in(half: float, time: str) -> str:
    return f"clip({time}/{half:.4f},0,1)"


def _progress_out(half: float, duration: float, time: str) -> str:
    return f"clip(({time}-{duration - half:.4f})/{half:.4f},0,1)"


def video_filter(transition: Dict[str, Any], duration: float, width: int, height: int, fps: int) -> str:
    """FFmpeg filters (comma separated, possibly empty) that draw one clip's transitions.

    `duration` is the clip's length on the timeline. Input frames start at t=0.
    """
    entering, leaving = transition.get("in"), transition.get("out")
    filters: List[str] = []
    zoom_terms = []
    if entering and entering["type"] == "zoom":
        zoom_terms.append(f"pow(1-{_progress_in(entering['half'], 'it')},2)")
    if leaving and leaving["type"] == "zoom":
        zoom_terms.append(f"pow({_progress_out(leaving['half'], duration, 'it')},2)")
    if zoom_terms:
        filters.append(
            f"zoompan=z='1+{ZOOM_AMOUNT}*({'+'.join(zoom_terms)})':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2'"
            f":d=1:s={width}x{height}:fps={fps}"
        )
    slide_terms = []
    if entering and entering["type"] in {"slide", "whip"}:
        slide_terms.append(f"pow(1-{_progress_in(entering['half'], 't')},2)")
    if leaving and leaving["type"] in {"slide", "whip"}:
        slide_terms.append(f"-pow({_progress_out(leaving['half'], duration, 't')},2)")
    if slide_terms:
        # Black | clip | black, then a frame-sized window that moves with the slide.
        filters.append(f"pad={3 * width}:{height}:{width}:0:black,"
                       f"crop={width}:{height}:x='{width}-{width}*({'+'.join(slide_terms)})':y=0")
    blur_windows = []
    if entering and entering["type"] == "whip":
        blur_windows.append(f"lt(t,{entering['half']:.4f})")
    if leaving and leaving["type"] == "whip":
        blur_windows.append(f"gte(t,{duration - leaving['half']:.4f})")
    if blur_windows:
        filters.append(f"gblur=sigma={WHIP_BLUR * width:.2f}:enable='{'+'.join(blur_windows)}'")
    if entering and entering["type"] == "fade":
        filters.append(f"fade=t=in:st=0:d={entering['half']:.4f}")
    if leaving and leaving["type"] == "fade":
        filters.append(f"fade=t=out:st={duration - leaving['half']:.4f}:d={leaving['half']:.4f}")
    return ",".join(filters)
