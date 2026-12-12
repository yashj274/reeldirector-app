"""Preview copies of a clip with the export-only processing applied, so the editor (app
and web alike) shows what the export will: smooth slow motion and voice clean-up.

A preview copy keeps the clip's timing exactly (same length, same timestamps), so the
editor's trims and speed apply to it unchanged. It is smaller (540 px wide) to be quick
to make and to stream.
"""
import re
import subprocess
import ffmpeg_safety
from pathlib import Path
from typing import Optional, Sequence

PREVIEW_WIDTH = 540
SMOOTH_SPEEDS = (0.5, 0.75)


def preview_key(speed: Optional[float], clean_voice: bool, reverse: bool = False) -> str:
    smooth = speed if speed in SMOOTH_SPEEDS else 1
    return f"s{smooth:g}_v{1 if clean_voice else 0}" + ("_r1" if reverse else "")


MAX_PREVIEW_SECONDS = 300  # longest clip a preview copy is made for; the output is cut there too
REVERSE_CHUNK = 1.0  # seconds: FFmpeg's reverse filter holds a whole chunk in memory


def _probe(ffmpeg: str, source: Path):
    info = ffmpeg_safety.run([ffmpeg, "-hide_banner", "-i", str(source)], stdout=subprocess.DEVNULL,
                          stderr=subprocess.PIPE, timeout=30).stderr.decode(errors="replace")
    match = re.search(r"^\s*Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", info, re.M)
    duration = int(match.group(1)) * 3600 + int(match.group(2)) * 60 + float(match.group(3)) if match else 0.0
    return duration, bool(re.search(r"Stream #\d+:\d+.*Audio:", info))


def reverse_range(ffmpeg: str, source: Path, output: Path, start: float = 0.0, end: Optional[float] = None,
                  encode: Sequence[str] = ("-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p")) -> float:
    """Write source[start:end] played backwards (picture and sound) to output; returns its length.

    Reversed one second at a time and joined last-first, so memory stays at one second of
    frames however long the clip is (the whole clip at once would not fit a small server).
    """
    duration, has_audio = _probe(ffmpeg, source)
    end = duration if end is None or end <= 0 else min(end, duration or end)
    start = max(0.0, start)
    if end - start < 0.05:
        raise ValueError("Nothing to reverse")
    work = output.with_suffix(".chunks")
    work.mkdir(exist_ok=True)
    pieces = []
    at, index = start, 0
    while at < end - 1e-3:
        length = min(REVERSE_CHUNK, end - at)
        piece = work / f"r{index:04d}.mp4"
        command = [ffmpeg, "-nostdin", "-y", "-v", "error", "-ss", f"{at:.3f}", "-t", f"{length:.3f}", "-i", str(source),
                   "-map", "0:v:0", "-vf", "reverse,setpts=PTS-STARTPTS", *encode]
        if has_audio:
            command += ["-map", "0:a:0", "-af", "areverse,asetpts=PTS-STARTPTS", "-c:a", "aac", "-b:a", "128k", "-ar", "48000"]
        command.append(str(piece))
        ffmpeg_safety.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300)
        pieces.append(piece)
        at += length
        index += 1
    listing = work / "list.txt"
    listing.write_text("".join(f"file '{piece.name}'\n" for piece in reversed(pieces)))
    ffmpeg_safety.run([ffmpeg, "-nostdin", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy",
                    "-movflags", "+faststart", str(output)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300)
    for piece in pieces:
        piece.unlink(missing_ok=True)
    listing.unlink(missing_ok=True)
    work.rmdir()
    return end - start


def build(ffmpeg: str, source: Path, output: Path, speed: Optional[float], clean_voice: bool, voice_filter: str,
          reverse: bool = False) -> None:
    duration, _ = _probe(ffmpeg, source)
    if duration > MAX_PREVIEW_SECONDS:
        raise ValueError("Preview copies are made for clips up to 5 minutes")
    if reverse:
        # The copy plays backwards; the editor maps its trims (t -> length - t).
        forward = output.with_name(output.stem + "-forward.mp4")
        build(ffmpeg, source, forward, speed, clean_voice, voice_filter)
        reverse_range(ffmpeg, forward, output, encode=("-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p"))
        forward.unlink(missing_ok=True)
        return
    info = ffmpeg_safety.run([ffmpeg, "-hide_banner", "-i", str(source)], stdout=subprocess.DEVNULL,
                          stderr=subprocess.PIPE, timeout=30).stderr.decode(errors="replace")
    fps_match = re.search(r"(\d+(?:\.\d+)?) fps", info)
    fps = min(60.0, float(fps_match.group(1))) if fps_match else 30.0
    has_audio = bool(re.search(r"Stream #\d+:\d+.*Audio:", info))
    video = f"scale={PREVIEW_WIDTH}:-2:flags=bicubic"
    if speed in SMOOTH_SPEEDS:
        # Enough real-looking frames that playing at `speed` still shows `fps` frames a second.
        target = min(120, round(fps / speed))
        video += f",minterpolate=fps={target}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1"
    command = [ffmpeg, "-y", "-v", "error", "-threads", "2", "-i", str(source), "-t", str(MAX_PREVIEW_SECONDS), "-map", "0:v:0", "-vf", video + ",format=yuv420p",
               "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-movflags", "+faststart"]
    if has_audio:
        command += ["-map", "0:a:0", "-c:a", "aac", "-b:a", "128k"]
        if clean_voice:
            command += ["-af", voice_filter]
    command.append(str(output))
    ffmpeg_safety.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=900)
