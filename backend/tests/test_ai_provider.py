"""Tests for the Claude AI provider, its Gemini fallback, and the offline storyboard."""
import asyncio
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import anthropic
import httpx2

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


def claude_reply(text="ready", stop_reason="end_turn", model="claude-haiku-5-5"):
    return {
        "id": "msg_test", "type": "message", "role": "assistant", "model": model,
        "content": [{"type": "text", "text": text}] if text else [],
        "stop_reason": stop_reason, "stop_sequence": None,
        "usage": {"input_tokens": 10, "output_tokens": 5},
    }


class RecordingClaude:
    """A real Anthropic SDK client whose HTTP requests are captured instead of sent."""

    def __init__(self, *responses):
        self.requests = []
        self.responses = list(responses) or [(200, claude_reply())]

    def handler(self, request):
        self.requests.append(request)
        status, body = self.responses.pop(0) if len(self.responses) > 1 else self.responses[0]
        return httpx2.Response(status, json=body)

    def client(self):
        return anthropic.Anthropic(
            api_key="test-key",
            http_client=anthropic.DefaultHttpxClient(transport=httpx2.MockTransport(self.handler)),
        )

    def body(self, index=-1):
        return json.loads(self.requests[index].content)


class ClaudeProviderTests(unittest.TestCase):
    def send(self, recorder, *args, **kwargs):
        with patch.object(server, "ANTHROPIC_API_KEY", "test-key"), \
             patch.object(server, "_claude_client", recorder.client()):
            return server._send_claude_response(*args, **kwargs)

    def test_tasks_use_haiku_for_live_calls_and_sonnet_for_planning(self):
        for task in ("director", "clip_quality", "recommendations"):
            self.assertEqual(server.claude_model_for(task), "claude-haiku-5-5")
        for task in ("storyboard", "scan", "regenerate", "auto_edit", "translation", None):
            self.assertEqual(server.claude_model_for(task), "claude-sonnet-5-5")

    def test_live_call_sends_images_as_base64_blocks_to_haiku(self):
        recorder = RecordingClaude()
        text = self.send(
            recorder, "director system", "where should I stand?",
            ["data:image/png;base64,aGVs\nbG8=", "", "/9j/4AAQ"],
            task="director", model="gemini-3.5-flash-lite", max_output_tokens=256,
            thinking_level="minimal", max_attempts=1, timeout=(5, 15),
        )
        self.assertEqual(text, "ready")
        request = recorder.requests[0]
        self.assertEqual(request.url.path, "/v1/messages")
        self.assertNotIn("anthropic-beta", request.headers)
        body = recorder.body()
        self.assertEqual(body["model"], "claude-haiku-5-5")
        self.assertEqual(body["max_tokens"], 256)
        self.assertEqual(body["system"], "director system")
        self.assertEqual(body["thinking"], {"type": "disabled"})
        self.assertEqual(body["output_config"], {"effort": "low"})
        content = body["messages"][0]["content"]
        self.assertEqual(content[0], {"type": "image", "source": {
            "type": "base64", "media_type": "image/png", "data": "aGVsbG8="}})
        self.assertEqual(content[1]["source"]["media_type"], "image/jpeg")
        self.assertEqual(content[1]["source"]["data"], "/9j/4AAQ")
        self.assertEqual(content[2], {"type": "text", "text": "where should I stand?"})
        self.assertEqual(len(content), 3)

    def test_scan_uses_sonnet_without_thinking_and_with_refusal_fallback(self):
        recorder = RecordingClaude((200, claude_reply('{"summary":"A cafe"}', model="claude-sonnet-5-5")))
        text = self.send(recorder, "scan system", "analyze", ["aGVsbG8="], task="scan",
                         max_output_tokens=512, max_attempts=2, timeout=(5, 20))
        self.assertEqual(text, '{"summary":"A cafe"}')
        request = recorder.requests[0]
        self.assertIn(server.CLAUDE_FALLBACK_BETA, request.headers["anthropic-beta"])
        body = recorder.body()
        self.assertEqual(body["model"], "claude-sonnet-5-5")
        self.assertEqual(body["thinking"], {"type": "between_tools"})
        self.assertEqual(body["fallbacks"], "default")
        self.assertEqual(body["max_tokens"], 512)

    def test_storyboard_thinks_with_extra_token_room(self):
        recorder = RecordingClaude((200, claude_reply("{}", model="claude-sonnet-5-5")))
        self.send(recorder, "storyboard system", "plan it", task="storyboard", max_output_tokens=4096)
        body = recorder.body()
        self.assertEqual(body["thinking"], {"type": "adaptive"})
        self.assertEqual(body["output_config"], {"effort": "medium"})
        self.assertEqual(body["max_tokens"], 4096 + server.CLAUDE_THINKING_HEADROOM)
        self.assertEqual(body["messages"][0]["content"], [{"type": "text", "text": "plan it"}])

    def test_transient_overload_is_retried_up_to_max_attempts(self):
        overloaded = (529, {"type": "error", "error": {"type": "overloaded_error", "message": "busy"}})
        recorder = RecordingClaude(overloaded, (200, claude_reply("ok")))
        self.assertEqual(self.send(recorder, "s", "p", task="director", max_attempts=2), "ok")
        self.assertEqual(len(recorder.requests), 2)

        recorder = RecordingClaude(overloaded)
        with self.assertRaises(anthropic.APIStatusError):
            self.send(recorder, "s", "p", task="director", max_attempts=1)
        self.assertEqual(len(recorder.requests), 1)

    def test_refusal_and_empty_replies_raise(self):
        with self.assertRaisesRegex(RuntimeError, "declined"):
            self.send(RecordingClaude((200, claude_reply("", stop_reason="refusal"))), "s", "p", task="director")
        with self.assertRaisesRegex(RuntimeError, "no text"):
            self.send(RecordingClaude((200, claude_reply("", stop_reason="max_tokens"))), "s", "p", task="director")

    def test_missing_key_raises(self):
        with patch.object(server, "ANTHROPIC_API_KEY", ""):
            with self.assertRaisesRegex(RuntimeError, "ANTHROPIC_API_KEY"):
                server._send_claude_response("s", "p")

    def test_chat_once_prefers_claude_and_falls_back_to_gemini(self):
        calls = []

        def fake_claude(system, prompt, images, **options):
            calls.append(("claude", options))
            return "from claude"

        def fake_gemini(system, prompt, images, **options):
            calls.append(("gemini", options))
            return "from gemini"

        with patch.object(server, "_send_claude_response", fake_claude), \
             patch.object(server, "_send_gemini_response", fake_gemini):
            with patch.object(server, "ANTHROPIC_API_KEY", "a"), patch.object(server, "GEMINI_API_KEY", "g"):
                self.assertEqual(server.ai_provider(), "claude")
                self.assertEqual(asyncio.run(server.chat_once("s", "p", task="scan", max_attempts=2)), "from claude")
            with patch.object(server, "ANTHROPIC_API_KEY", ""), patch.object(server, "GEMINI_API_KEY", "g"):
                self.assertEqual(server.ai_provider(), "gemini")
                self.assertEqual(asyncio.run(server.chat_once("s", "p", task="scan", max_attempts=2)), "from gemini")
            with patch.object(server, "ANTHROPIC_API_KEY", ""), patch.object(server, "GEMINI_API_KEY", ""):
                self.assertFalse(server.ai_configured())

        self.assertEqual(calls[0], ("claude", {"task": "scan", "max_attempts": 2}))
        # Gemini does not take the task option.
        self.assertEqual(calls[1], ("gemini", {"max_attempts": 2}))

    def test_recommendations_work_with_only_claude_configured(self):
        valid = '{"shoot_type":"food","style":"minimal","mood":"Warm"}'
        captured = {}

        async def fake_chat(system, prompt, images=None, **options):
            captured.update(options)
            return valid

        with patch.object(server, "ANTHROPIC_API_KEY", "a"), patch.object(server, "GEMINI_API_KEY", ""), \
             patch.object(server, "chat_once", fake_chat):
            result = asyncio.run(server.recommend_project_settings(
                server.ProjectRecommendationIn(title="Cafe", purpose="Our new cafe opening in the city"),
                user={"id": "u"},
            ))
        self.assertEqual(result["shoot_type"], "food")
        self.assertEqual(captured["task"], "recommendations")


class FallbackStoryboardTests(unittest.TestCase):
    def all_text(self, script, shots):
        return " ".join([script, *(f"{s['title']} {s['description']} {s['direction']}" for s in shots)])

    def test_titles_never_paste_the_description_or_internal_values(self):
        purpose = "A cozy little coffee shop in Bandra known for latte art and fresh croissants every morning"
        for mode in ("auto", "manual"):
            script, shots = server.fallback_storyboard({
                "title": "Morning at Brew Lab", "purpose": purpose, "shoot_type": "cafe",
                "platform": "instagram_reel", "style": "fast_pace", "mood": "",
                "duration_mode": mode, "duration_seconds": 30,
            })
            server.normalise_storyboard(shots)
            text = self.all_text(script, shots)
            for shot in shots:
                self.assertNotIn("Bandra", shot["title"])
                self.assertNotIn("coffee shop", shot["title"].lower())
                self.assertNotIn("·", shot["title"])
                self.assertLessEqual(len(shot["title"]), 40)
            self.assertNotIn(purpose[:30], text)
            self.assertNotIn("instagram_reel", text)
            self.assertNotIn("fast_pace", text)
            self.assertIn("Instagram Reels", script)
            self.assertIn("fast-paced", script)

    def test_one_template_per_project(self):
        cases = [
            ({"shoot_type": "product", "purpose": "How our henna hair dye colours grey hair naturally"}, "product"),
            ({"shoot_type": "real_estate", "purpose": "A villa with a wedding lawn and a henna-coloured facade"}, "space"),
            ({"shoot_type": "wedding", "purpose": "My sister's mehndi night with music"}, "mehndi"),
            ({"shoot_type": "wedding", "purpose": "The reception dinner"}, "ceremony"),
            ({"shoot_type": "lifestyle", "purpose": "Our weekend trip to the mountains"}, "travel"),
            ({"shoot_type": "other", "purpose": "A birthday at the gym"}, "generic"),
            ({"shoot_type": "other", "purpose": "A birthday party at the gym"}, "celebration"),
            ({"shoot_type": "other", "purpose": "Just a calm morning routine at home"}, "generic"),
        ]
        templates = server.FALLBACK_TEMPLATES
        for doc, expected in cases:
            with self.subTest(doc=doc):
                self.assertEqual(server.fallback_template_key(doc), expected)
                _, shots = server.fallback_storyboard({**doc, "duration_seconds": 48})
                allowed = {shot[0] for shot in [templates[expected]["opening"], *templates[expected]["middle"],
                                                templates[expected]["closing"]]}
                for shot in shots:
                    self.assertIn(shot["title"], allowed)
                if expected != "mehndi":
                    self.assertNotIn("henna", self.all_text("", shots).lower())

    def test_story_has_opening_and_closing_at_any_length(self):
        for seconds in (5, 12, 30, 90):
            with self.subTest(seconds=seconds):
                _, shots = server.fallback_storyboard({"shoot_type": "travel", "purpose": "Goa",
                                                       "duration_seconds": seconds})
                normalised = server.normalise_storyboard(shots)
                self.assertEqual(shots[0]["title"], server.FALLBACK_TEMPLATES["travel"]["opening"][0])
                self.assertEqual(shots[-1]["title"], server.FALLBACK_TEMPLATES["travel"]["closing"][0])
                self.assertAlmostEqual(sum(s["duration_seconds"] for s in normalised), seconds, places=1)
                self.assertEqual(len({s["title"] for s in shots}), len(shots))

    def test_scan_elements_get_their_own_shots_once_each(self):
        _, shots = server.fallback_storyboard({
            "shoot_type": "food", "purpose": "Our new dessert menu", "duration_seconds": 36,
            "scene_map": {"summary": "A bright bakery counter", "focus_elements": [
                {"name": "glass display case", "position": "center"}, {"name": "glass display case"},
                {"name": "a cake stand"}, {"name": "x" * 60},
            ]},
        })
        titles = [shot["title"] for shot in shots]
        self.assertEqual(titles[1], "Glass display case close-up")
        self.assertEqual(titles[2], "A cake stand medium shot")
        self.assertEqual(sum("display case" in title for title in titles), 1)
        self.assertFalse(any("xxx" in title for title in titles))
        self.assertIn("the glass display case", shots[1]["direction"])

    def test_unreliable_scan_is_ignored(self):
        script, shots = server.fallback_storyboard({
            "shoot_type": "food", "purpose": "Lunch", "duration_seconds": 24,
            "scene_map": {"ai_generated": False, "summary": "Guessed scene", "focus_elements": [{"name": "oven"}]},
        })
        self.assertNotIn("Guessed", script)
        self.assertNotIn("oven", self.all_text("", shots).lower())


if __name__ == "__main__":
    unittest.main()
