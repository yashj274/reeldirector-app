"""Preview copies of a clip with the export-only processing applied, so the editor (app
and web alike) shows what the export will: smooth slow motion and voice clean-up.

A preview copy keeps the clip's timing exactly (same length, same timestamps), so the
editor's trims and speed apply to it unchanged. It is smaller (540 px wide) to be quick
to make and to stream.
"""
import re
import subprocess
from pathlib import Path
from typing import Optional

PREVIEW_WIDTH = 540
SMOOTH_SPEEDS = (0.5, 0.75)


def preview_key(speed: Optional[float], clean_voice: bool) -> str:
    smooth = speed if speed in SMOOTH_SPEEDS else 1
    return f"s{smooth:g}_v{1 if clean_voice else 0}"


def build(ffmpeg: str, source: Path, output: Path, speed: Optional[float], clean_voice: bool, voice_filter: str) -> None:
    info = subprocess.run([ffmpeg, "-hide_banner", "-i", str(source)], stdout=subprocess.DEVNULL,
                          stderr=subprocess.PIPE, timeout=30).stderr.decode(errors="replace")
    fps_match = re.search(r"(\d+(?:\.\d+)?) fps", info)
    fps = min(60.0, float(fps_match.group(1))) if fps_match else 30.0
    has_audio = bool(re.search(r"Stream #\d+:\d+.*Audio:", info))
    video = f"scale={PREVIEW_WIDTH}:-2:flags=bicubic"
    if speed in SMOOTH_SPEEDS:
        # Enough real-looking frames that playing at `speed` still shows `fps` frames a second.
        target = min(120, round(fps / speed))
        video += f",minterpolate=fps={target}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1"
    command = [ffmpeg, "-y", "-v", "error", "-threads", "2", "-i", str(source), "-map", "0:v:0", "-vf", video + ",format=yuv420p",
               "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-movflags", "+faststart"]
    if has_audio:
        command += ["-map", "0:a:0", "-c:a", "aac", "-b:a", "128k"]
        if clean_voice:
            command += ["-af", voice_filter]
    command.append(str(output))
    subprocess.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=900)
