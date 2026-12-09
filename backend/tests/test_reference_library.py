import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest  # noqa: E402

import reference_library as reflib  # noqa: E402


RAW = {
    "title": "Slow-reveal cafe opening",
    "category": "Cafe",
    "style": "cinematic",
    "mood": "warm and cosy",
    "duration_seconds": 18,
    "hook": "Steam rising from a cup in extreme close-up",
    "pacing": "Slow first, faster cuts on the beat",
    "why_it_works": "Texture first builds craving; people last builds trust.",
    "shots": [
        {"purpose": "hook", "movement": "dolly in", "duration_seconds": 2, "framing": "macro", "note": "steam"},
        {"purpose": "weird", "movement": "spin", "duration_seconds": 99, "note": "latte art"},
        "not a shot",
    ],
    "tags": ["Latte Art", "cafe", "  "],
}


def test_normalise_cleans_values():
    out = reflib.normalise_breakdown(RAW)
    assert out["category"] == "cafe"
    assert out["mood"] == "Warm"
    assert out["shot_count"] == 2
    first, second = out["breakdown"]["shots"]
    assert first["movement"] == "dolly_in"
    assert second["purpose"] == "detail" and second["movement"] == "handheld"
    assert second["duration_seconds"] == 20
    assert out["tags"] == ["cafe", "latte_art"]


def test_normalise_rejects_empty():
    with pytest.raises(ValueError):
        reflib.normalise_breakdown({"shots": []})
    with pytest.raises(ValueError):
        reflib.normalise_breakdown("nope")


def _ref(i, category, style="cinematic", tags=(), active=True, uses=0):
    clean = reflib.normalise_breakdown({**RAW, "title": f"{category} pattern {i}", "why_it_works": "Strong start.",
                                        "category": category, "style": style, "tags": list(tags)})
    return {**clean, "id": f"r{i}", "active": active, "uses": uses}


def test_pick_prefers_category_and_keywords():
    refs = [
        _ref(1, "gym", tags=["workout"]),
        _ref(2, "cafe", tags=["latte"]),
        _ref(3, "cafe", tags=["pastry", "opening"]),
        _ref(4, "cafe", tags=["opening"], active=False),
    ]
    picked = reflib.pick_references(refs, category="cafe", style="cinematic", mood="Warm",
                                    text="Opening day at our cafe with fresh pastry")
    assert [r["id"] for r in picked][:2] == ["r3", "r2"]
    assert all(r["id"] != "r4" for r in picked)
    assert all(r["id"] != "r1" for r in picked)


def test_pick_returns_nothing_when_unrelated():
    refs = [_ref(1, "gym", style="action", tags=["workout"])]
    assert reflib.pick_references(refs, category="wedding", style="luxury", mood="Emotional", text="sister wedding") == []


def test_prompt_and_summary():
    refs = [_ref(1, "cafe", uses=3), _ref(2, "gym", active=False)]
    text = reflib.references_prompt(refs[:1])
    assert "never copy" in text.lower() or "never copy them literally" in text
    assert "hook/dolly_in/2.0s" in text
    assert reflib.references_prompt([]) == ""
    summary = reflib.library_summary(refs)
    assert summary == {"total": 2, "active": 1, "uses": 3, "by_category": {"cafe": 1, "gym": 1}, "by_source": {"curated": 2}}
    assert "Library: 2 references" in reflib.studio_context(refs, "what about cafe hooks?")


def test_breakdown_prompt_mentions_frames():
    assert "4 frames" in reflib.breakdown_prompt(frame_count=4, notes="x")
    assert "No frames" in reflib.breakdown_prompt(notes="a reel")


class TestBuiltinLibrary:
    def test_seed_covers_every_category_with_clean_breakdowns(self):
        import reference_seed
        refs = reference_seed.builtin_references()
        assert len(refs) >= 48
        ids = [ref["id"] for ref in refs]
        assert len(ids) == len(set(ids))
        categories = {ref["category"] for ref in refs}
        for category in ("wedding", "travel", "food", "fashion", "gym", "product", "real_estate", "cafe",
                         "restaurant", "event", "documentary", "business", "lifestyle", "daily_vlog",
                         "social_media", "cinematic"):
            assert category in categories
        for ref in refs:
            assert reference_seed.is_builtin(ref["id"])
            assert ref["breakdown"]["hook"] and ref["breakdown"]["why_it_works"]
            assert ref["breakdown"]["shots"][0]["purpose"] == "hook"

    def test_storyboard_and_director_find_patterns(self):
        import reference_seed
        refs = reference_seed.builtin_references()
        picked = reflib.pick_references(refs, category="cafe", style="cinematic", mood="Cozy",
                                        text="latte art at our coffee shop")
        assert picked
        assert picked[0]["category"] == "cafe"
        hint = reflib.shot_technique(picked, {"purpose": "hook", "camera_movement": "static"})
        assert "macro" in hint
        assert reflib.shot_technique(picked, {"purpose": "nothing", "camera_movement": ""}) == ""


def test_overlay_opacity_is_clamped():
    import server
    assert server._overlay_opacity({"opacity": 0.4}) == 0.4
    assert server._overlay_opacity({"opacity": 7}) == 1.0
    assert server._overlay_opacity({"opacity": "x"}) == 1.0
    assert server._overlay_opacity({}) == 1.0


def test_adjust_css_matches_the_app_and_renders():
    import subprocess
    import render_filters as rf
    # The same expectations live in frontend/tests/editorPart2.test.mjs (adjustCss).
    assert rf.adjust_css({}) == ''
    assert rf.adjust_css({"contrast": 50, "saturation": -40, "warmth": 60, "fade": 30}) == \
        'contrast(1.25) saturate(0.6) sepia(0.21) contrast(0.895) brightness(1.024)'
    assert rf.adjust_css({"warmth": -50}) == 'hue-rotate(7deg)'
    assert rf.adjust_css({"contrast": 900, "fade": -5, "saturation": "x"}) == 'contrast(1.5)'
    graph = rf.adjust_filter({"contrast": 50, "saturation": -40, "warmth": 60, "fade": 30})
    run = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64:d=0.1', '-vf', graph, '-f', 'null', '-'])
    assert run.returncode == 0
