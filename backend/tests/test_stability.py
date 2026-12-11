"""Tests for AI timeouts, safe project writes, AI rate limits, CORS and media checks."""
import asyncio
import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class FakeProjectsTable:
    """Just enough of the Supabase query builder for patch_project."""

    def __init__(self, store):
        self.store = store
        self.filters = {}
        self.payload = None

    def select(self, _columns):
        self.payload = None
        return self

    def update(self, payload):
        self.payload = payload
        return self

    def eq(self, column, value):
        self.filters[column] = value
        return self

    def maybe_single(self):
        return self

    async def execute(self):
        row = self.store["row"]
        if self.payload is None:
            return SimpleNamespace(data={"data": row["data"], "updated_at": row["updated_at"]})
        hook = self.store.pop("before_update", None)
        if hook:
            hook(self.store)
            row = self.store["row"]
        if self.filters.get("updated_at") not in (None, row["updated_at"]):
            return SimpleNamespace(data=[])
        row.update(self.payload)
        self.store["writes"] += 1
        return SimpleNamespace(data=[row])


class FakeSupabase:
    """`before_update` simulates another save landing between our read and our write."""

    def __init__(self, store, before_update=None):
        self.store = store
        if before_update:
            store["before_update"] = before_update

    def table(self, _name):
        return FakeProjectsTable(self.store)


def project_store():
    return {
        "writes": 0,
        "row": {
            "updated_at": "2026-12-01T10:00:00+00:00",
            "data": {"id": "p", "user_id": "u", "title": "Cafe", "edit_json": {"tracks": []},
                     "updated_at": "2026-12-01T10:00:00+00:00"},
        },
    }


class SafeProjectWriteTests(unittest.TestCase):
    def test_backend_write_keeps_app_edit_made_in_between(self):
        store = project_store()

        def app_saves_meanwhile(current):
            current["row"] = {
                "updated_at": "2026-12-01T10:00:05+00:00",
                "data": {**current["row"]["data"], "edit_json": {"tracks": ["app edit"]}},
            }

        with patch.object(server, "supabase", FakeSupabase(store, app_saves_meanwhile)):
            saved = asyncio.run(server.patch_project("p", "u", lambda _current: {"scene_map": {"summary": "Cafe"}}))

        row = store["row"]
        self.assertEqual(store["writes"], 1)
        self.assertEqual(row["data"]["edit_json"], {"tracks": ["app edit"]})
        self.assertEqual(row["data"]["scene_map"], {"summary": "Cafe"})
        self.assertEqual(row["data"]["updated_at"], row["updated_at"])
        self.assertGreater(row["updated_at"], "2026-12-01T10:00:05+00:00")
        self.assertEqual(saved, row["data"])

    def test_mutation_is_reapplied_to_the_latest_copy(self):
        store = project_store()
        store["row"]["data"]["clips"] = [{"shot_index": 0}, {"shot_index": 1}]

        def app_records_clip(current):
            data = current["row"]["data"]
            current["row"] = {
                "updated_at": "2026-12-01T10:00:05+00:00",
                "data": {**data, "clips": data["clips"] + [{"shot_index": 2}]},
            }

        def drop_shot_one(current):
            return {"clips": [clip for clip in current["clips"] if clip["shot_index"] != 1]}

        with patch.object(server, "supabase", FakeSupabase(store, app_records_clip)):
            asyncio.run(server.patch_project("p", "u", drop_shot_one))

        self.assertEqual(store["row"]["data"]["clips"], [{"shot_index": 0}, {"shot_index": 2}])

    def test_gives_up_with_conflict_when_project_keeps_changing(self):
        store = project_store()

        class AlwaysStale(FakeSupabase):
            def table(self, _name):
                self.store["before_update"] = lambda current: current["row"].update(
                    updated_at=server._next_revision(current["row"]["updated_at"]))
                return FakeProjectsTable(self.store)

        with patch.object(server, "supabase", AlwaysStale(store)):
            with self.assertRaises(HTTPException) as raised:
                asyncio.run(server.patch_project("p", "u", lambda _current: {"status": "x"}))
        self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(store["writes"], 0)

    def test_no_changes_means_no_write(self):
        store = project_store()
        with patch.object(server, "supabase", FakeSupabase(store)):
            asyncio.run(server.patch_project("p", "u", lambda _current: None))
        self.assertEqual(store["writes"], 0)


class AiRateLimitTests(unittest.TestCase):
    def setUp(self):
        server._ai_request_log.clear()

    def tearDown(self):
        server._ai_request_log.clear()

    def test_bucket_limit_returns_429_with_retry_after_then_recovers(self):
        limit, window = server.AI_RATE_LIMITS["scan"]
        for _ in range(limit):
            server.check_ai_rate_limit("user-a", "scan", now=100.0)
        with self.assertRaises(HTTPException) as raised:
            server.check_ai_rate_limit("user-a", "scan", now=101.0)
        self.assertEqual(raised.exception.status_code, 429)
        self.assertGreater(int(raised.exception.headers["Retry-After"]), 0)
        # Another user and another feature are unaffected.
        server.check_ai_rate_limit("user-b", "scan", now=101.0)
        server.check_ai_rate_limit("user-a", "director", now=101.0)
        # The window slides.
        server.check_ai_rate_limit("user-a", "scan", now=100.0 + window + 1)

    def test_daily_cap_applies_across_features(self):
        with patch.object(server, "AI_DAILY_LIMIT", 3):
            server.check_ai_rate_limit("user-a", "scan", now=10.0)
            server.check_ai_rate_limit("user-a", "director", now=10.0)
            server.check_ai_rate_limit("user-a", "storyboard", now=10.0)
            with self.assertRaises(HTTPException):
                server.check_ai_rate_limit("user-a", "clip_quality", now=10.0)

    def test_ai_endpoints_use_the_limiter(self):
        limited = {
            "/api/projects/recommendations", "/api/projects/{pid}/storyboard", "/api/scan",
            "/api/director/instruct", "/api/clips/quality", "/api/projects/{pid}/auto-edit",
            "/api/projects/{pid}/storyboard/regenerate",
        }
        found = set()
        for route in list(server.app.routes) + list(server.api.routes):
            if getattr(route, "path", None) in limited and "POST" in getattr(route, "methods", ()):
                names = {dep.call.__qualname__ for dep in route.dependant.dependencies}
                if any(name.startswith("ai_rate_limit") for name in names):
                    found.add(route.path)
        self.assertEqual(found, limited)


class AiTimeoutTests(unittest.TestCase):
    def test_scan_gets_longer_timeout_and_one_retry(self):
        ai = AsyncMock(return_value='{"summary": "A cafe"}')
        with patch.object(server, "chat_once", ai):
            asyncio.run(server.scan_environment(server.SceneScanIn(image_base64="aGVsbG8="), user={"id": "u"}))
        self.assertGreaterEqual(ai.await_args.kwargs["timeout"][1], 20)
        self.assertEqual(ai.await_args.kwargs["max_attempts"], 2)

    def test_scan_sends_up_to_eight_frames_in_one_request(self):
        ai = AsyncMock(return_value='{"summary": "A cafe"}')
        frames = [f"frame{i}" for i in range(10)]
        with patch.object(server, "chat_once", ai):
            asyncio.run(server.scan_environment(server.SceneScanIn(frames=frames), user={"id": "u"}))
        self.assertEqual(ai.await_count, 1)
        self.assertEqual(ai.await_args.args[2], frames[:8])
        self.assertEqual(ai.await_args.kwargs["task"], "scan")

    def test_scan_result_lists_are_cleaned_and_bounded(self):
        raw = json.dumps({
            "summary": "A bakery",
            "camera_positions": [{"position": f"Spot {i}", "aim": "Counter", "why": "Clean light"} for i in range(8)]
            + [{"aim": "no position"}],
            "light_sources": ["Window", {"source": "Pendant lamp", "direction": "overhead", "quality": "warm"}, 7],
            "problem_areas": [{"issue": "Mixed light", "fix": "Turn off the pendant"}, "not an object"],
            "best_backgrounds": "brick wall",
            "subjects": ["Baker", "", None, "  Bread  "],
        })
        with patch.object(server, "chat_once", AsyncMock(return_value=raw)):
            data = asyncio.run(server.scan_environment(server.SceneScanIn(frames=["a"]), user={"id": "u"}))
        self.assertEqual(len(data["camera_positions"]), 5)
        self.assertEqual(data["camera_positions"][0], {"position": "Spot 0", "aim": "Counter", "why": "Clean light"})
        self.assertEqual(data["light_sources"][0], {"source": "Window", "direction": "", "quality": ""})
        self.assertEqual(len(data["light_sources"]), 2)
        self.assertEqual(data["problem_areas"][1]["issue"], "not an object")
        self.assertEqual(data["best_backgrounds"], [])
        self.assertEqual(data["subjects"], ["Baker", "Bread"])
        self.assertTrue(data["ai_generated"])

    def test_director_read_timeout_is_longer_than_eight_seconds(self):
        async def fake_project(*_args):
            return {"storyboard": [{"title": "Wide", "description": "d", "camera_movement": "static",
                                    "shot_size": "wide", "direction": "Hold steady."}]}

        ai = AsyncMock(return_value='{"instruction": "Hold", "ready": false, "confidence": 50}')
        with patch.object(server, "fetch_project", fake_project), patch.object(server, "chat_once", ai):
            asyncio.run(server.director_instruct(
                server.DirectorInstructionIn(project_id="p", shot_index=0), user={"id": "u"}))
        self.assertGreater(ai.await_args.kwargs["timeout"][1], 8)


class ClipQualityOwnershipTests(unittest.TestCase):
    def test_foreign_media_path_is_rejected_before_ai_or_database(self):
        ai = AsyncMock()
        fetch = AsyncMock(return_value={"id": "p"})
        for path in ("someone-else/p/clip.mp4", "u/p/../other/clip.mp4", "u/other-project/clip.mp4"):
            with patch.object(server, "fetch_project", fetch), patch.object(server, "chat_once", ai):
                with self.assertRaises(HTTPException) as raised:
                    asyncio.run(server.clip_quality(server.ClipQualityIn(
                        project_id="p", shot_index=0, frame_base64="aGVsbG8=", duration_seconds=2,
                        video_storage_path=path,
                    ), user={"id": "u"}))
            self.assertEqual(raised.exception.status_code, 400)
        ai.assert_not_awaited()
        fetch.assert_not_awaited()

    def test_own_media_path_is_reviewed(self):
        ai = AsyncMock(return_value='{"overall_score": 80, "recommendation": "keep"}')
        with patch.object(server, "fetch_project", AsyncMock(return_value={"id": "p"})), \
             patch.object(server, "chat_once", ai):
            result = asyncio.run(server.clip_quality(server.ClipQualityIn(
                project_id="p", shot_index=0, frame_base64="aGVsbG8=", duration_seconds=2,
                video_storage_path="u/p/clips/0.mp4", frame_storage_path="u/p/frames/0.jpg",
            ), user={"id": "u"}))
        self.assertTrue(result["review_available"])


class CorsTests(unittest.TestCase):
    def preflight(self, origin):
        async def run():
            transport = httpx.ASGITransport(app=server.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                return await client.options("/api/scan", headers={
                    "Origin": origin, "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "authorization,content-type",
                })
        return asyncio.run(run())

    def test_web_app_origin_is_allowed(self):
        response = self.preflight("https://reeldirector-web.vercel.app")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["access-control-allow-origin"], "https://reeldirector-web.vercel.app")

    def test_other_origins_are_refused(self):
        response = self.preflight("https://evil.example")
        self.assertNotIn("access-control-allow-origin", response.headers)


if __name__ == "__main__":
    unittest.main()


class ClipRatingMergeTests(unittest.TestCase):
    def test_measured_and_ai_scores_are_combined(self):
        result = server.merge_clip_rating(
            {"sharpness_score": 90, "exposure_score": 80, "stability_score": 85},
            {"composition_score": 70, "framing_score": 75, "match_score": 80,
             "tips": ["Step left so the cup sits on the right third", "", "Tilt down a little", "extra"],
             "reason": "Good take.", "subject_visible": True},
        )
        self.assertEqual(result["blur_score"], 90)
        self.assertEqual(result["match_score"], 80)
        self.assertTrue(70 <= result["overall_score"] <= 90)
        self.assertEqual(result["tips"], ["Step left so the cup sits on the right third", "Tilt down a little"])
        self.assertEqual(result["recommendation"], "keep")

    def test_one_very_low_score_requires_a_retake(self):
        result = server.merge_clip_rating(
            {"sharpness_score": 15, "exposure_score": 90, "stability_score": 90},
            {"composition_score": 90, "framing_score": 90, "match_score": 90},
        )
        self.assertEqual(result["recommendation"], "retake_required")

    def test_without_measured_scores_the_ai_scores_decide(self):
        result = server.merge_clip_rating(None, {"composition_score": "60", "framing_score": 60, "match_score": 60})
        self.assertIsNone(result["blur_score"])
        self.assertEqual(result["overall_score"], 60)
        self.assertEqual(result["recommendation"], "retake_optional")

    def test_sampled_frames_and_measured_scores_reach_the_ai(self):
        ai = AsyncMock(return_value='{"composition_score": 80, "framing_score": 80, "match_score": 80, "tips": ["Hold still"]}')
        frames = [f"frame{i}" for i in range(8)]
        with patch.object(server, "fetch_project", AsyncMock(return_value={"id": "p", "storyboard": [{"title": "Cup", "camera_movement": "static"}]})), \
             patch.object(server, "chat_once", ai):
            result = asyncio.run(server.clip_quality(server.ClipQualityIn(
                project_id="p", shot_index=0, frames=frames, duration_seconds=4,
                local_rating={"sharpness_score": 70, "exposure_score": 70, "stability_score": 30},
            ), user={"id": "u"}))
        sent_frames = ai.await_args.args[2]
        self.assertEqual(sent_frames, frames[:server.MAX_QUALITY_FRAMES])
        self.assertEqual(ai.await_args.kwargs["task"], "clip_quality")
        self.assertIn('"stability_score": 30', ai.await_args.args[1])
        self.assertEqual(result["stability_score"], 30)
        self.assertTrue(result["review_available"])

    def test_rating_judges_against_the_live_directors_adapted_shot(self):
        ai = AsyncMock(return_value='{"composition_score": 80, "framing_score": 80, "match_score": 80}')
        shot = {"title": "Barista pours latte art", "description": "Close-up of the barista's hands",
                "shot_size": "close_up", "camera_movement": "static", "purpose": "show craft"}
        with patch.object(server, "fetch_project", AsyncMock(return_value={"id": "p", "storyboard": [shot]})), \
             patch.object(server, "chat_once", ai):
            asyncio.run(server.clip_quality(server.ClipQualityIn(
                project_id="p", shot_index=0, frames=["f"], duration_seconds=4,
                director_instruction="Frame the seated man's face",
            ), user={"id": "u"}))
        prompt = ai.await_args.args[1]
        self.assertIn("Frame the seated man's face", prompt)
        self.assertNotIn("Barista pours latte art", prompt, "the original subject must not be the target")
        self.assertIn("close_up", prompt)
        self.assertIn("live director", ai.await_args.args[0])

    def test_rating_uses_the_planned_shot_without_a_director_instruction(self):
        target = server.clip_review_target({"title": "Cup", "shot_size": "wide"}, None)
        self.assertEqual(target, {"planned_shot": {"title": "Cup", "shot_size": "wide"}})
        target = server.clip_review_target({"title": "Cup", "shot_size": "wide"}, "  Frame   the chair ")
        self.assertEqual(target["live_director_instruction"], "Frame the chair")
        self.assertNotIn("title", target["plan_for_size_movement_and_purpose"])

    def test_no_frames_is_rejected(self):
        with patch.object(server, "fetch_project", AsyncMock(return_value={"id": "p"})):
            with self.assertRaises(HTTPException) as raised:
                asyncio.run(server.clip_quality(server.ClipQualityIn(
                    project_id="p", shot_index=0, duration_seconds=2,
                ), user={"id": "u"}))
        self.assertEqual(raised.exception.status_code, 400)


class AccountDeletionTests(unittest.IsolatedAsyncioTestCase):
    async def test_deletes_media_tree_then_projects_then_user(self):
        import server
        uid = "11111111-2222-3333-4444-555555555555"
        tree = {
            uid: [{"name": "p1", "id": None}, {"name": "note.txt", "id": "f0"}],
            f"{uid}/p1": [{"name": "clips", "id": None}, {"name": "a.mp4", "id": "f1"}],
            f"{uid}/p1/clips": [{"name": "b.jpg", "id": "f2"}],
        }
        removed, calls = [], []

        class Bucket:
            async def list(self, path, options=None):
                return tree.get(path, [])

            async def remove(self, paths):
                removed.extend(paths)
                return []

        class Query:
            def __init__(self, table):
                self.table = table

            def delete(self):
                calls.append(f"delete:{self.table}")
                return self

            def eq(self, *_):
                return self

            async def execute(self):
                return type("R", (), {"data": []})()

        class Admin:
            async def delete_user(self, user_id):
                calls.append(f"user:{user_id}")

        class Client:
            storage = type("S", (), {"from_": staticmethod(lambda _b: Bucket())})()
            auth = type("A", (), {"admin": Admin()})()

            def table(self, name):
                return Query(name)

        with patch.object(server, "get_supabase", return_value=Client()):
            result = await server.delete_account(user={"id": uid})
        self.assertEqual(result, {"deleted": True, "files_removed": 3})
        self.assertEqual(sorted(removed), sorted([f"{uid}/note.txt", f"{uid}/p1/a.mp4", f"{uid}/p1/clips/b.jpg"]))
        self.assertEqual(calls, ["delete:projects", f"user:{uid}"])


class PlanSourceTests(unittest.TestCase):
    def test_plan_comes_only_from_app_metadata(self):
        import server
        tampered = SimpleNamespace(app_metadata={}, user_metadata={"plan": "pro"})
        self.assertEqual(server.account_plan(tampered), "free")
        granted = SimpleNamespace(app_metadata={"plan": "Pro"}, user_metadata={})
        self.assertEqual(server.account_plan(granted), "pro")
        self.assertEqual(server.account_plan(SimpleNamespace(app_metadata={"plan": "unlimited"})), "free")
