"""The music library: built-in tracks (made by make_music.py, owned by ReelDirector) plus tracks
the admin adds (stored in Supabase Storage under music-library/, listed in music-library/catalog.json).

Every track records where it came from and its licence, so the app can show credits when needed.
"""
import json
import re
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

MUSIC_DIR = Path(__file__).resolve().parent / "music"
CUSTOM_PREFIX = "music-library/"
CUSTOM_CATALOG = CUSTOM_PREFIX + "catalog.json"
MOODS = ["Upbeat", "Chill", "Cinematic", "Luxury", "Energetic", "Happy", "Emotional", "Business", "Travel",
         "Fashion", "Cafe", "Fitness", "Romantic", "Calm", "Dramatic", "Retro"]
BUILTIN_LICENSE = "Original music made for ReelDirector. Free to use in your reels; no credit needed."


def builtin_tracks() -> List[Dict[str, Any]]:
    path = MUSIC_DIR / "catalog.json"
    if not path.exists():
        return []
    tracks = []
    for entry in json.loads(path.read_text()):
        if (MUSIC_DIR / f"{entry['id']}.m4a").exists():
            tracks.append({**entry, "source": "builtin", "license": BUILTIN_LICENSE, "credit": ""})
    return tracks


def builtin_file(track_id: str) -> Optional[Path]:
    stem = track_id[:-4] if track_id.endswith(".m4a") else track_id
    if not re.fullmatch(r"[a-z0-9_]{1,40}", stem):
        return None
    path = MUSIC_DIR / f"{stem}.m4a"
    return path if path.exists() else None


def beat_times(bpm: float, duration: float, offset: float = 0.0) -> List[float]:
    """Every beat of a steady-tempo track (the built-in ones are exact)."""
    if not bpm or bpm <= 0:
        return []
    step = 60.0 / bpm
    count = int(max(0.0, duration - offset) / step) + 1
    return [round(offset + i * step, 3) for i in range(count) if offset + i * step <= duration]


def clean_custom(entry: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """A custom catalog entry with only known fields, or None if it is not usable."""
    path = str(entry.get("storage_path") or "")
    if not path.startswith(CUSTOM_PREFIX) or ".." in path:
        return None
    try:
        bpm = float(entry.get("bpm") or 0)
        duration = float(entry.get("duration") or 0)
    except (TypeError, ValueError):
        return None
    return {
        "id": str(entry.get("id") or "")[:60], "title": str(entry.get("title") or "Untitled")[:80],
        "mood": entry.get("mood") if entry.get("mood") in MOODS else "Upbeat",
        "bpm": round(bpm, 2) if 30 <= bpm <= 240 else 0, "duration": round(duration, 2),
        "storage_path": path, "source": "custom",
        "license": str(entry.get("license") or "")[:300], "credit": str(entry.get("credit") or "")[:200],
        "added_at": entry.get("added_at") or int(time.time()),
    }
