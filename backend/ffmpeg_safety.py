"""Every FFmpeg run gets a short list of what it may open.

Uploaded "videos" come from strangers. A crafted file (for example a playlist dressed up as an
.mp4) can make FFmpeg read other files on the server or fetch network addresses. So each input
may only use local files and pipes (no http, ftp, data…), and may only be read as an ordinary
media format (no playlists such as HLS). `run` and `popen` are drop-in replacements for
subprocess.run / subprocess.Popen; commands that are not FFmpeg pass through unchanged.
"""
from __future__ import annotations

import os
import subprocess
from typing import Any, List, Sequence

ALLOWED_PROTOCOLS = "file,pipe,fd"
# Ordinary audio, video and image formats, FFmpeg's built-in test sources (lavfi), and the concat
# list format the server writes itself. Not allowed: playlists (hls, dash), network formats, etc.
ALLOWED_FORMATS = ",".join([
    "mov,mp4,m4a,3gp,3g2,mj2", "matroska,webm", "mp3", "aac", "wav", "ogg", "flac", "avi",
    "image2", "image2pipe", "mjpeg", "jpeg_pipe", "png_pipe", "webp_pipe", "gif", "gif_pipe", "bmp_pipe",
    "lavfi", "concat", "rawvideo", "f32le", "s16le", "ass", "srt",
    "mpegts",  # the server's own intermediate pieces (transitions are drawn into .ts files)
])


def _is_ffmpeg(cmd: Any) -> bool:
    if not isinstance(cmd, (list, tuple)) or not cmd:
        return False
    name = os.path.basename(str(cmd[0])).lower()
    return name.startswith("ffmpeg") or name.startswith("ffprobe")


def harden(cmd: Sequence[Any]) -> List[Any]:
    """Put the allow-lists in front of every input (-i) of an FFmpeg / ffprobe command."""
    if not _is_ffmpeg(cmd):
        return list(cmd) if isinstance(cmd, (list, tuple)) else cmd
    out: List[Any] = [cmd[0]]
    rest = list(cmd[1:])
    if os.path.basename(str(cmd[0])).lower().startswith("ffprobe") and "-i" not in rest:
        out += ["-protocol_whitelist", ALLOWED_PROTOCOLS, "-format_whitelist", ALLOWED_FORMATS]
    for index, part in enumerate(rest):
        if part == "-i" and index + 1 < len(rest):
            out += ["-protocol_whitelist", ALLOWED_PROTOCOLS, "-format_whitelist", ALLOWED_FORMATS]
        out.append(part)
    return out


def run(cmd: Any, *args: Any, **kwargs: Any) -> subprocess.CompletedProcess:
    return subprocess.run(harden(cmd), *args, **kwargs)


def popen(cmd: Any, *args: Any, **kwargs: Any) -> subprocess.Popen:
    return subprocess.Popen(harden(cmd), *args, **kwargs)
