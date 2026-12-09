"""AI reference library: breakdowns of proven professional reels.

The library stores *structured breakdowns* (hook, shot pattern, pacing, why it works),
not the videos themselves. Storyboard generation retrieves the few closest
breakdowns for a project and gives them to the AI as patterns to adapt, never to copy.

Sources are all permitted ones: curated links with the admin's own notes, frames
from reels the admin uploads (their own or with the creator's consent), Pexels
(official API, free licence) and the admin's own Instagram creator account through
the official Instagram Graph API. Nothing here scrapes or logs in to any site.

Everything in this module is pure (no network, no database) so it can be tested.
"""
from __future__ import annotations

import re
from typing import Any, Dict, Iterable, List, Optional

SOURCES = {"curated", "upload", "pexels", "instagram", "user"}
PURPOSES = {"hook", "detail", "action", "hero", "cta", "transition", "broll"}
MOVEMENTS = {
    "static", "pan_left", "pan_right", "tilt_up", "tilt_down", "dolly_in", "dolly_out",
    "tracking", "orbit", "reveal", "handheld",
}
MAX_SHOTS = 16
MAX_FRAMES = 8

BREAKDOWN_SYSTEM = (
    "You are a senior short-form video director who studies professional Instagram Reels, "
    "TikToks and YouTube Shorts. You turn one reference reel into a reusable, structured "
    "breakdown that teaches another creator WHY it works and HOW to film the same pattern "
    "on a phone. Describe patterns and techniques, never copy captions, music, faces, logos "
    "or personal details. Return only JSON."
)

BREAKDOWN_SCHEMA = """Return JSON with exactly these keys:
{
  "title": "short descriptive name of the pattern (not the creator's caption)",
  "category": "one of: wedding, travel, food, fashion, gym, product, real_estate, cafe, restaurant, event, documentary, business, lifestyle, daily_vlog, social_media, cinematic, or a short new snake_case category",
  "style": "one of: cinematic, fast_pace, minimal, editorial, luxury, action",
  "mood": "one word such as Cinematic, Energetic, Warm, Emotional, Calm, Bold, Playful, Luxurious",
  "duration_seconds": number,
  "hook": "what happens in the first 1-2 seconds and why it stops the scroll",
  "pacing": "how cut length and rhythm change through the reel",
  "music": "type of music/sound and how edits follow it (no song names)",
  "text_style": "how on-screen text is used, or empty",
  "why_it_works": "2-3 sentences on the core technique another creator can reuse",
  "shots": [
    {"purpose": "hook|detail|action|hero|cta|transition|broll", "movement": "static|pan_left|pan_right|tilt_up|tilt_down|dolly_in|dolly_out|tracking|orbit|reveal|handheld",
     "duration_seconds": number, "framing": "e.g. extreme close-up, low angle wide", "note": "what the shot shows and the technique, 20 words max"}
  ],
  "tags": ["5-10 short lowercase keywords about subject, setting and technique"]
}"""


def _text(value: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _number(value: Any, low: float, high: float, default: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if number != number:  # NaN
        return default
    return round(max(low, min(high, number)), 1)


def slug(value: Any, default: str = "social_media") -> str:
    out = re.sub(r"[^a-z0-9]+", "_", str(value or "").lower()).strip("_")[:40]
    return out or default


def normalise_breakdown(raw: Any, fallback: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Clean an AI breakdown into the stored shape. Raises ValueError if unusable."""
    fallback = fallback or {}
    if not isinstance(raw, dict):
        raise ValueError("breakdown is not an object")
    shots_in = raw.get("shots") if isinstance(raw.get("shots"), list) else []
    shots: List[Dict[str, Any]] = []
    for shot in shots_in[:MAX_SHOTS]:
        if not isinstance(shot, dict):
            continue
        purpose = slug(shot.get("purpose"), "detail")
        movement = slug(shot.get("movement"), "static")
        shots.append({
            "purpose": purpose if purpose in PURPOSES else "detail",
            "movement": movement if movement in MOVEMENTS else "handheld",
            "duration_seconds": _number(shot.get("duration_seconds"), 0.3, 20, 2.0),
            "framing": _text(shot.get("framing"), 80),
            "note": _text(shot.get("note"), 160),
        })
    if not shots:
        raise ValueError("breakdown has no shots")
    total = _number(raw.get("duration_seconds"), 3, 180, sum(s["duration_seconds"] for s in shots))
    tags = raw.get("tags") if isinstance(raw.get("tags"), list) else []
    style = slug(raw.get("style"), "cinematic")
    return {
        "title": _text(raw.get("title") or fallback.get("title") or "Reference reel", 120),
        "category": slug(raw.get("category") or fallback.get("category")),
        "style": style if style in {"cinematic", "fast_pace", "minimal", "editorial", "luxury", "action"} else "cinematic",
        "mood": _text(raw.get("mood") or "Cinematic", 24).split(" ")[0].capitalize() or "Cinematic",
        "duration_seconds": total,
        "shot_count": len(shots),
        "breakdown": {
            "hook": _text(raw.get("hook"), 300),
            "pacing": _text(raw.get("pacing"), 300),
            "music": _text(raw.get("music"), 200),
            "text_style": _text(raw.get("text_style"), 200),
            "why_it_works": _text(raw.get("why_it_works"), 500),
            "shots": shots,
        },
        "tags": sorted({slug(tag, "") for tag in tags if slug(tag, "")})[:12],
    }


def breakdown_prompt(*, title: str = "", category: str = "", notes: str = "", source: str = "curated",
                     source_url: str = "", metrics: Optional[Dict[str, Any]] = None, frame_count: int = 0) -> str:
    parts = [f"Source: {source}."]
    if source_url:
        parts.append(f"Link: {source_url}")
    if title:
        parts.append(f"Admin's name for it: {title}")
    if category:
        parts.append(f"Suggested category: {category}")
    if metrics:
        shown = ", ".join(f"{k}: {v}" for k, v in metrics.items() if v not in (None, ""))
        if shown:
            parts.append(f"Performance: {shown}")
    if notes:
        parts.append(f"What happens in the reel (admin's notes or caption):\n{notes[:3000]}")
    if frame_count:
        parts.append(
            f"{frame_count} frames from the reel are attached in time order, evenly spaced from start to end. "
            "Use them to judge framing, movement between frames, colour, lighting and pacing."
        )
    else:
        parts.append("No frames are attached: rely on the notes, and keep the breakdown to what they support.")
    parts.append(BREAKDOWN_SCHEMA)
    return "\n".join(parts)


_STOP = {
    "a", "an", "the", "and", "or", "for", "of", "to", "in", "on", "at", "with", "my", "our", "your",
    "is", "it", "this", "that", "be", "reel", "video", "short", "clip", "make", "want", "show",
}


def keywords(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(w) > 2 and w not in _STOP}


def _ref_words(ref: Dict[str, Any]) -> set[str]:
    breakdown = ref.get("breakdown") if isinstance(ref.get("breakdown"), dict) else {}
    tags = {word for tag in (ref.get("tags") or []) for word in str(tag).split("_") if word}
    return tags | keywords(str(ref.get("title") or "")) | keywords(str(breakdown.get("why_it_works") or ""))


def score_reference(ref: Dict[str, Any], *, category: str, style: str, mood: str, words: set[str]) -> float:
    score = 0.0
    if slug(ref.get("category")) == slug(category):
        score += 5
    if ref.get("style") == style:
        score += 2
    if str(ref.get("mood") or "").lower() == str(mood or "").lower():
        score += 1
    score += 1.5 * len(words & _ref_words(ref))
    score += min(float(ref.get("uses") or 0), 50) * 0.01  # tiny tie-break toward proven ones
    return score


def pick_references(refs: Iterable[Dict[str, Any]], *, category: str, style: str, mood: str,
                    text: str, limit: int = 3, min_score: float = 3.0) -> List[Dict[str, Any]]:
    words = keywords(text)
    scored = [
        (score_reference(ref, category=category, style=style, mood=mood, words=words), index, ref)
        for index, ref in enumerate(refs)
        if ref.get("active", True) and isinstance(ref.get("breakdown"), dict)
        # A reference from another category must share at least two real keywords with the idea.
        and (slug(ref.get("category")) == slug(category) or len(words & _ref_words(ref)) >= 2)
    ]
    scored.sort(key=lambda item: (-item[0], item[1]))
    return [ref for score, _index, ref in scored if score >= min_score][:limit]


def references_prompt(refs: List[Dict[str, Any]]) -> str:
    """Compact text block for the storyboard prompt."""
    if not refs:
        return ""
    lines = [
        "PROVEN REFERENCE PATTERNS from professional reels in this category. Learn the hook, pacing and "
        "shot progression; adapt them to THIS creator's story and location. Never copy them literally, "
        "never mention them, and never add subjects the creator or scan does not support."
    ]
    for number, ref in enumerate(refs, 1):
        b = ref.get("breakdown") or {}
        shots = b.get("shots") or []
        pattern = " → ".join(
            f"{s.get('purpose')}/{s.get('movement')}/{s.get('duration_seconds')}s" for s in shots[:10]
        )
        lines.append(
            f"{number}. {ref.get('title')} ({ref.get('style')}, {ref.get('duration_seconds')}s, {len(shots)} shots). "
            f"Hook: {b.get('hook', '')} Pacing: {b.get('pacing', '')} Why it works: {b.get('why_it_works', '')} "
            f"Shot pattern: {pattern}"
        )
    return "\n".join(lines)


def library_summary(refs: List[Dict[str, Any]]) -> Dict[str, Any]:
    by_category: Dict[str, int] = {}
    by_source: Dict[str, int] = {}
    active = 0
    uses = 0
    for ref in refs:
        if ref.get("active", True):
            active += 1
        by_category[slug(ref.get("category"))] = by_category.get(slug(ref.get("category")), 0) + 1
        source = str(ref.get("source") or "curated")
        by_source[source] = by_source.get(source, 0) + 1
        uses += int(ref.get("uses") or 0)
    return {
        "total": len(refs), "active": active, "uses": uses,
        "by_category": dict(sorted(by_category.items(), key=lambda item: -item[1])),
        "by_source": by_source,
    }


def studio_context(refs: List[Dict[str, Any]], question: str, limit: int = 6) -> str:
    """Library context for the admin's AI Studio chat."""
    summary = library_summary(refs)
    words = keywords(question)
    ranked = sorted(
        refs,
        key=lambda ref: -score_reference(ref, category="", style="", mood="", words=words),
    )[:limit]
    lines = [
        f"Library: {summary['total']} references ({summary['active']} active), used {summary['uses']} times in storyboards.",
        "By category: " + ", ".join(f"{k} {v}" for k, v in summary["by_category"].items()) if summary["by_category"] else "By category: none yet",
    ]
    for ref in ranked:
        b = ref.get("breakdown") or {}
        lines.append(
            f"- [{ref.get('category')}/{ref.get('style')}] {ref.get('title')}: {b.get('why_it_works', '')} "
            f"Hook: {b.get('hook', '')} ({len(b.get('shots') or [])} shots, {ref.get('duration_seconds')}s, used {ref.get('uses') or 0}x)"
        )
    return "\n".join(lines)


STUDIO_SYSTEM = (
    "You are the AI Studio assistant, talking to the app's admin. You know the app's "
    "reference library of professional reel breakdowns (given below) and how the AI director uses it "
    "to plan storyboards. Answer clearly and briefly. Suggest which categories need more references, "
    "spot patterns across them (hooks, pacing, shot counts) and propose concrete improvements. "
    "If the library cannot answer something, say so. Plain text, no JSON."
)


def shot_technique(refs: List[Dict[str, Any]], shot: Dict[str, Any], limit: int = 2) -> str:
    """How pros film this kind of shot, from the project's references: the reference shots
    with the same role (and ideally the same camera move). Short text for the live
    director and the clip rater; empty when nothing fits."""
    purpose = slug(shot.get("purpose"), "")
    movement = slug(shot.get("camera_movement"), "")
    matches: List[tuple] = []
    for ref in refs:
        b = ref.get("breakdown") if isinstance(ref.get("breakdown"), dict) else {}
        for s in b.get("shots") or []:
            score = (2 if s.get("purpose") == purpose else 0) + (1 if movement and s.get("movement") == movement else 0)
            if score:
                matches.append((-score, len(matches), s, ref))
    matches.sort(key=lambda item: item[:2])
    lines = []
    for _score, _index, s, ref in matches[:limit]:
        b = ref.get("breakdown") or {}
        lines.append(
            f"- {s.get('framing')}, {str(s.get('movement')).replace('_', ' ')}, about {s.get('duration_seconds')}s: "
            f"{s.get('note')} (from a '{ref.get('title')}' reel; pacing: {_text(b.get('pacing'), 140)})"
        )
    return "\n".join(lines)
