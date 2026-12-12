"""'Edit for me': the AI plan is made safe to build from, and premium styles need Pro to export."""
import asyncio
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import edit_for_me
import server

USER = {"id": "user-1", "email": "u@example.com", "plan": "free", "is_admin": False}
PRO = {**USER, "plan": "pro"}
CLIPS = [{"shot_index": 0, "duration": 6.0}, {"shot_index": 1, "duration": 3.0}, {"shot_index": 2, "duration": 8.0}]


def call(method, url, user, **kwargs):
    async def run():
        server.app.dependency_overrides[server.current_user] = lambda: user
        try:
            transport = httpx.ASGITransport(app=server.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                return await client.request(method, url, **kwargs)
        finally:
            server.app.dependency_overrides.pop(server.current_user, None)
    return asyncio.run(run())


class PlanTests(unittest.TestCase):
    def test_good_plan_is_kept(self):
        plan = edit_for_me.normalize_plan({
            "category": "party", "music_mood": "Energetic", "order": [2, 0, 1],
            "clips": [
                {"shot_index": 2, "best_start": 1, "best_end": 5, "peak": 3, "energy": "high", "caption": "The cake arrives"},
                {"shot_index": 0, "best_start": 0.5, "best_end": 4, "peak": 2, "energy": "mid", "caption": ""},
                {"shot_index": 1, "best_start": 0, "best_end": 3, "peak": 1, "energy": "low", "caption": ""},
            ],
            "titles": {"clean": "Riya turns 30", "hype": "LET'S GO"}, "summary": "A party reel.",
        }, CLIPS, "Birthday")
        self.assertEqual(plan["order"], [2, 0, 1])
        self.assertEqual(plan["clips"][0], {"shot_index": 2, "best_start": 1.0, "best_end": 5.0, "peak": 3.0,
                                            "energy": "high", "caption": "The cake arrives", "text_zone": "bottom",
                                            "drop": False})
        self.assertEqual(plan["titles"]["hype"], "LET'S GO")
        self.assertEqual(plan["titles"]["luxury"], "Birthday", "missing titles fall back to the reel title")
        self.assertEqual(set(plan["titles"]), set(edit_for_me.STYLES))
        self.assertTrue(plan["ai"])

    def test_bad_plan_is_repaired(self):
        plan = edit_for_me.normalize_plan({
            "category": "space", "music_mood": "Jazz", "order": [1, 1, 9, "x"],
            "clips": [
                {"shot_index": 1, "best_start": 2.8, "best_end": 2.9, "energy": "extreme", "caption": "one two three four five six seven eight"},
                {"shot_index": 2, "best_start": -4, "best_end": 99, "peak": 50, "caption": "Second caption"},
                {"shot_index": 0, "caption": "Third caption"},
            ],
        }, CLIPS)
        self.assertEqual(plan["order"], [1, 0, 2], "each clip once; dropped clips are added")
        first = plan["clips"][0]
        self.assertEqual((first["best_start"], first["best_end"]), (0.0, 3.0), "too-short part keeps the whole clip")
        self.assertEqual(first["energy"], "mid")
        self.assertEqual(first["caption"], "one two three four five six")
        last = plan["clips"][2]
        self.assertEqual((last["best_start"], last["best_end"], last["peak"]), (0.0, 8.0, 8.0))
        self.assertEqual(sum(1 for clip in plan["clips"] if clip["caption"]), 2, "captions on at most half")
        self.assertEqual((plan["category"], plan["music_mood"]), ("other", "Upbeat"))

    def test_repeats_dropped_but_never_too_many(self):
        clips = [{"shot_index": index, "duration": 4.0} for index in range(6)]
        plan = edit_for_me.normalize_plan({
            "order": [0, 1, 2, 3, 4, 5],
            "clips": [{"shot_index": index, "drop": True, "text_zone": "top" if index else "left"} for index in range(6)],
        }, clips)
        self.assertFalse(plan["clips"][0]["drop"], "the opening clip stays")
        self.assertEqual(sum(clip["drop"] for clip in plan["clips"]), 2, "a third at most")
        self.assertEqual(plan["clips"][0]["text_zone"], "bottom")
        self.assertEqual(plan["clips"][1]["text_zone"], "top")

    def test_frames_are_limited(self):
        frame = lambda t: {"time": t, "image": "A" * 500}
        many = {shot: [frame(t) for t in range(6)] for shot in range(20)}
        picked = edit_for_me.pick_frames(many)
        self.assertLessEqual(sum(len(value) for value in picked.values()), edit_for_me.MAX_FRAMES_TOTAL)
        few = edit_for_me.pick_frames({0: [frame(t) for t in range(6)]})
        self.assertEqual([f["time"] for f in few[0]], [0, 2, 5], "first, middle, last")
        self.assertEqual(edit_for_me.pick_frames({0: [{"time": 0, "image": "tiny"}]})[0], [])


PROJECT = {
    "id": "p1", "title": "Riya's birthday", "purpose": "A birthday party at home",
    "clips": [
        {"shot_index": 0, "duration_seconds": 6, "video_storage_path": "user-1/p1/a.mp4"},
        {"shot_index": 1, "duration_seconds": 3, "video_storage_path": "user-1/p1/b.mp4"},
    ],
}


class EndpointTests(unittest.TestCase):
    def test_one_ai_call_with_the_sent_frames(self):
        reply = json.dumps({"order": [1, 0], "clips": [], "titles": {}, "summary": "ok"})
        chat = AsyncMock(return_value=reply)
        with patch.object(server, "fetch_project", AsyncMock(return_value=PROJECT)), \
                patch.object(server, "ai_configured", return_value=True), patch.object(server, "chat_once", chat), \
                patch.object(server, "_read_clips", AsyncMock(return_value={})):
            response = call("POST", "/api/projects/p1/edit-for-me", USER, json={"clips": [
                {"shot_index": 0, "frames": [{"time": 1, "image": "B" * 400}, {"time": 3, "image": "C" * 400}]},
                {"shot_index": 1, "frames": [{"time": 1, "image": "D" * 400}]},
            ]})
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["order"], [1, 0])
        self.assertFalse(body["premium_allowed"])
        self.assertEqual(chat.await_count, 1)
        self.assertEqual(len(chat.await_args.args[2]), 3, "three frames sent")
        self.assertEqual(chat.await_args.kwargs["task"], "auto_edit")

    def test_ai_failure_still_gives_a_plan(self):
        with patch.object(server, "fetch_project", AsyncMock(return_value=PROJECT)), \
                patch.object(server, "ai_configured", return_value=True), \
                patch.object(server, "chat_once", AsyncMock(side_effect=RuntimeError("busy"))), \
                patch.object(server, "_read_clips", AsyncMock(return_value={})):
            response = call("POST", "/api/projects/p1/edit-for-me", PRO, json={})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["ai"])
        self.assertTrue(response.json()["premium_allowed"])
        self.assertEqual(response.json()["order"], [0, 1])

    def test_premium_style_export_needs_pro(self):
        response = call("POST", "/api/projects/p1/export", USER, json={"auto_style": "cinematic"})
        self.assertEqual(response.status_code, 402)

    def test_premium_switch_opens_it_for_everyone(self):
        self.assertFalse(server.premium_edits_allowed(USER))
        self.assertTrue(server.premium_edits_allowed(PRO))
        self.assertTrue(server.premium_edits_allowed({**USER, "is_admin": True}))
        with patch.dict("os.environ", {"PREMIUM_EDITS_FOR_ALL": "1"}):
            self.assertTrue(server.premium_edits_allowed(USER))


if __name__ == "__main__":
    unittest.main()


import base64
import subprocess
import tempfile

import numpy as np

import clip_analysis


class ClipReadingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        cls.ffmpeg = server._ffmpeg_executable()
        cls.clip = Path(cls.folder.name) / "clip.mp4"
        # 6 s, keyframe every second; sound: quiet hum, a loud burst at 2-3 s, silence at 4-4.6 s.
        sound = ("aevalsrc='if(between(t,2,3),0.8*sin(2*PI*600*t),if(between(t,4,4.6),0,0.05*sin(2*PI*200*t)))'"
                 ":s=48000:d=6")
        subprocess.run([cls.ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=720x1280:r=30:d=6",
                        "-f", "lavfi", "-i", sound, "-c:v", "libx264", "-g", "30", "-preset", "ultrafast",
                        "-c:a", "aac", "-shortest", str(cls.clip)], check=True)

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    def test_filmstrip_is_one_small_image_of_six_moments(self):
        strip = clip_analysis.filmstrip(self.ffmpeg, self.clip)
        self.assertEqual(len(strip["times"]), 6)
        self.assertEqual(strip["times"][0], 0.0)
        self.assertGreater(strip["times"][-1], 4.5)
        probe = subprocess.run([self.ffmpeg, "-i", "pipe:0", "-f", "null", "-"], input=base64.b64decode(strip["image"]),
                               capture_output=True).stderr.decode()
        self.assertIn("960x284", probe)

    def _make(self, name, seconds, gop):
        path = Path(self.folder.name) / name
        subprocess.run([self.ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=s=360x640:r=30:d={seconds}",
                        "-c:v", "libx264", "-g", str(gop), "-preset", "ultrafast", str(path)], check=True)
        return path

    def test_long_clips_get_twelve_moments_in_two_rows(self):
        strip = clip_analysis.filmstrip(self.ffmpeg, self._make("long.mp4", 24, 30))
        self.assertEqual(strip["rows"], 2)
        self.assertEqual(len(strip["times"]), 12)
        self.assertGreater(strip["times"][-1], 20)
        probe = subprocess.run([self.ffmpeg, "-i", "pipe:0", "-f", "null", "-"], input=base64.b64decode(strip["image"]),
                               capture_output=True).stderr.decode()
        self.assertIn("960x568", probe)

    def test_short_clip_with_few_keyframes_is_sampled_evenly(self):
        # One keyframe for the whole clip (as some phones store short clips): still six moments.
        strip = clip_analysis.filmstrip(self.ffmpeg, self._make("short.mp4", 4, 300))
        self.assertEqual(len(strip["times"]), 6)
        self.assertGreater(strip["times"][-1], 2.5)

    def test_reading_time_grows_with_the_clips_but_stays_capped(self):
        self.assertEqual(server.EDIT_FOR_ME_READ_MAX, 45.0)
        self.assertLessEqual(server.EDIT_FOR_ME_READ_SECONDS + server.EDIT_FOR_ME_READ_PER_CLIP * 20, 60)

    def test_sound_profile_finds_the_loud_moment_and_quiet_cut_points(self):
        profile = clip_analysis.sound_profile(clip_analysis.levels(self.ffmpeg, self.clip))
        self.assertTrue(profile["loud"])
        start, end = profile["loud"][0]
        self.assertAlmostEqual(start, 2.0, delta=0.25)
        self.assertAlmostEqual(end, 3.0, delta=0.25)
        self.assertTrue(any(4.0 <= t <= 4.6 for t in profile["quiet"]), profile["quiet"])
        self.assertIn("loud at 2", clip_analysis.describe(profile))
        self.assertEqual(clip_analysis.sound_profile(np.full(50, -90.0))["sound"], "silent")

    def test_plan_gets_cut_points(self):
        plan = edit_for_me.with_cut_points(edit_for_me.fallback_plan(CLIPS), {0: {"audio": {"quiet": [1.5, 4.2]}}})
        self.assertEqual(plan["clips"][0]["cut_points"], [1.5, 4.2])
        self.assertEqual(plan["clips"][1]["cut_points"], [])

    def test_export_clip_sound_fades_at_both_edges(self):
        self.assertEqual(server._edge_fades(None), "afade=t=in:st=0:d=0.03,")
        self.assertIn("afade=t=out:st=1.970", server._edge_fades(2.0))


class EndpointReadsClips(unittest.TestCase):
    def test_strip_and_sound_go_to_the_ai(self):
        read = {0: {"strip": {"image": "S" * 400, "times": [0, 1, 2]}, "audio": {"sound": "varied sound", "loud": [[1.0, 2.0]], "quiet": [3.1]}}}
        chat = AsyncMock(return_value=json.dumps({"order": [0, 1], "clips": []}))
        with patch.object(server, "fetch_project", AsyncMock(return_value=PROJECT)), \
                patch.object(server, "ai_configured", return_value=True), patch.object(server, "chat_once", chat), \
                patch.object(server, "_read_clips", AsyncMock(return_value=read)):
            response = call("POST", "/api/projects/p1/edit-for-me", USER, json={"clips": [
                {"shot_index": 0, "frames": [{"time": 1, "image": "B" * 400}]},
                {"shot_index": 1, "frames": [{"time": 1, "image": "D" * 400}]}]})
        self.assertEqual(response.status_code, 200, response.text)
        images = chat.await_args.args[2]
        self.assertEqual(images, ["S" * 400, "D" * 400], "the filmstrip replaces the clip's separate frames")
        prompt = json.loads(chat.await_args.args[1])
        self.assertIn("filmstrip", prompt["images_in_order"][0])
        self.assertIn("loud at 1.0-2.0s", prompt["clips"][0]["sound"])
        self.assertEqual(response.json()["clips"][0]["cut_points"], [3.1])


class HinglishTests(unittest.TestCase):
    def test_hinglish_is_a_language_and_its_labels_are_translated_in_roman_letters(self):
        self.assertIn("hinglish", server.LANGUAGE_NAMES)
        self.assertIn("Roman letters", server.LANGUAGE_NAMES["hinglish"])
        server.UI_TRANSLATION_CACHE.pop("hinglish", None)

        async def fake(system, prompt, *args, **kwargs):
            self.assertIn("Hinglish", prompt)
            source = json.loads(prompt.split("Source dictionary: ", 1)[1])
            return json.dumps({key: f"{value} (hinglish)" for key, value in source.items()})

        with patch.object(server, "chat_once", fake):
            response = call("GET", "/api/ui/translations/hinglish", USER)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["translations"]["new_reel"], "New Reel (hinglish)")
        server.UI_TRANSLATION_CACHE.pop("hinglish", None)

    def test_storyboard_understands_hinglish_descriptions(self):
        self.assertIn("Hinglish", server.STORYBOARD_SYSTEM)


class AgeCheckTests(unittest.TestCase):
    def test_projects_need_an_adult_account(self):
        response = call("POST", "/api/projects", {**USER, "adult_confirmed": False}, json={"title": "Cafe", "shoot_type": "food", "purpose": "Cafe reel"})
        self.assertEqual(response.status_code, 403)
        self.assertIn("18", response.json()["detail"])
