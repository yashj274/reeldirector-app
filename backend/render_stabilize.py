"""Video stabilization for recorded takes (the iPhone camera's stabilization is not
available to a web app, so shaky handheld takes are smoothed here after upload).

Two passes with vid.stab, which FFmpeg includes on the server:
  1. vidstabdetect measures how the camera moved between frames.
  2. vidstabtransform removes the jitter but keeps the intended movement (a pan, a walk,
     a push-in) by following a smoothed version of the camera path. A fixed zoom just
     large enough hides the moving edges, the same trade-off phone cameras make.
The picture keeps its size, frame rate and sound.
"""
import re
import subprocess
from pathlib import Path
from typing import Dict, Optional

# How strongly to smooth: the camera path is averaged over this many seconds either side.
SMOOTHING_SECONDS = 0.6
MAX_SECONDS = 60


def probe(ffmpeg: str, source: Path) -> Dict[str, Optional[float]]:
    info = subprocess.run([ffmpeg, "-hide_banner", "-i", str(source)], stdout=subprocess.DEVNULL,
                          stderr=subprocess.PIPE, timeout=30).stderr.decode(errors="replace")
    duration = re.search(r"Duration: (\d+):(\d+):([\d.]+)", info)
    fps = re.search(r"(\d+(?:\.\d+)?) fps", info)
    return {
        "duration": int(duration.group(1)) * 3600 + int(duration.group(2)) * 60 + float(duration.group(3)) if duration else None,
        "fps": float(fps.group(1)) if fps else None,
        "audio": 1.0 if re.search(r"Stream #\d+:\d+.*Audio:", info) else 0.0,
    }


def motion_summary(transforms: Path) -> Dict[str, float]:
    """How shaky the take was: the average frame-to-frame jitter in pixels (from vidstabdetect's log)."""
    shifts = []
    for line in transforms.read_text(errors="replace").splitlines():
        # Lines look like: Frame 12 (List 1 [(LM 3 -1 ...)]) — take each local motion's dx, dy.
        for dx, dy in re.findall(r"\(LM (-?\d+) (-?\d+)", line):
            shifts.append(abs(int(dx)) + abs(int(dy)))
    if not shifts:
        return {"jitter": 0.0}
    return {"jitter": sum(shifts) / len(shifts)}


def stabilize(ffmpeg: str, source: Path, output: Path, work: Path, *, threads: int = 2) -> Dict[str, float]:
    """Write a stabilized copy of `source` to `output`. Returns what was measured."""
    info = probe(ffmpeg, source)
    if not info["duration"]:
        raise ValueError("This clip could not be read")
    if info["duration"] > MAX_SECONDS:
        raise ValueError("Only clips up to a minute long can be stabilized")
    fps = info["fps"] or 30
    smoothing = max(6, int(round(SMOOTHING_SECONDS * fps)))
    transforms = work / "motion.trf"
    detect = (f"vidstabdetect=shakiness=6:accuracy=9:stepsize=6:mincontrast=0.2:show=0:"
              f"result='{transforms.as_posix()}'")
    subprocess.run([ffmpeg, "-y", "-v", "error", "-threads", str(threads), "-i", str(source), "-vf", detect, "-an", "-f", "null", "-"],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300)
    transform = (f"vidstabtransform=input='{transforms.as_posix()}':smoothing={smoothing}:optalgo=gauss:"
                 f"optzoom=1:maxangle=0.08:interpol=bicubic:crop=black,"
                 f"scale=trunc(iw/2)*2:trunc(ih/2)*2,unsharp=5:5:0.6:3:3:0.3,format=yuv420p")
    command = [ffmpeg, "-y", "-v", "error", "-threads", str(threads), "-i", str(source), "-map", "0:v:0",
               *(["-map", "0:a:0", "-c:a", "copy"] if info["audio"] else []),
               "-vf", transform, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-threads:v", str(threads),
               "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(output)]
    subprocess.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=600)
    return {"duration": info["duration"], **motion_summary(transforms)}
