"""Regressions for the security audit of 12 Dec 2026 (Cloudflare security-audit skill, unit review).

Users can write their own project row through Supabase (RLS), so any storage path read from it is
untrusted: the server may sign or delete it with the service role only inside the user's own project.
"""
import asyncio
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402
import render_worker  # noqa: E402


def storage_client():
    client = Mock()
    client.rpc.return_value.execute = AsyncMock(return_value=SimpleNamespace(data=True))
    client.storage.from_.return_value.remove = AsyncMock()
    query = Mock()
    query.eq.return_value = query
    query.execute = AsyncMock(return_value=SimpleNamespace(data=[{'id': 'j'}]))
    client.table.return_value.update.return_value = query
    return client


class OwnedExportPathTests(unittest.TestCase):
    def test_only_this_projects_export_folder_counts(self):
        ok = server.owned_export_path
        self.assertTrue(ok('u/p/exports/a.mp4', 'u', 'p'))
        for bad in ['music-library/catalog.json', 'v/p/exports/a.mp4', 'u/q/exports/a.mp4', 'u/p/clips/a.mp4',
                    'u/p/exports/../../v/x.mp4', 'u/p/exports/%2e%2e/x.mp4', 'u/p/exports/', None, 42]:
            self.assertFalse(ok(bad, 'u', 'p'), bad)
        self.assertFalse(ok('u/p/exports/a.mp4', '', 'p'))


class WorkerDeleteTests(unittest.TestCase):
    def run_job(self, old_path):
        async def run():
            client = storage_client()
            job = {'id': 'j', 'worker_id': 'w', 'project_id': 'p', 'user_id': 'u', 'attempts': 1,
                   'payload': {'options': {}, 'project': {'export': {'storage_path': old_path}}}}
            with patch.object(server, 'get_supabase', return_value=client), \
                 patch.object(server, '_export_project', AsyncMock(return_value={'storage_path': 'u/p/exports/new.mp4'})):
                await render_worker.process(job)
            return [call.args[0] for call in client.storage.from_.return_value.remove.call_args_list]
        return asyncio.run(run())

    def test_a_planted_path_is_never_deleted(self):
        for planted in ['music-library/catalog.json', 'victim/vp/exports/x.mp4', 'u/p/exports/../../v/x.mp4']:
            self.assertEqual(self.run_job(planted), [], planted)

    def test_the_users_own_previous_export_is_still_cleaned_up(self):
        self.assertEqual(self.run_job('u/p/exports/old.mp4'), [['u/p/exports/old.mp4']])


class CreatomateStatusTests(unittest.TestCase):
    def status(self, path):
        async def run():
            doc = {'id': 'p', 'creatomate_render_job': {'id': 'job1', 'status': 'COMPLETED'},
                   'export': {'storage_path': path}}
            signer = AsyncMock(side_effect=lambda p, *_: 'https://signed/' + p)
            with patch.object(server, 'CREATOMATE_API_KEY', 'k'), \
                 patch.object(server, 'fetch_project', AsyncMock(return_value=doc)), \
                 patch.object(server, 'signed_media_url', signer):
                out = await server.get_creatomate_render_status('p', 'job1', user={'id': 'u'})
            return out, signer
        return asyncio.run(run())

    def test_a_planted_export_path_is_not_signed(self):
        out, signer = self.status('victim/vp/exports/x.mp4')
        signer.assert_not_called()
        self.assertNotIn('url', out['export'])

    def test_the_users_own_export_is_signed(self):
        out, signer = self.status('u/p/exports/a.mp4')
        self.assertEqual(out['export']['url'], 'https://signed/u/p/exports/a.mp4')


if __name__ == '__main__':
    unittest.main()


class ServerOnlyEventTests(unittest.TestCase):
    def test_app_cannot_send_alert_or_server_health_events(self):
        import analytics
        sent = [{"name": n, "props": {"kind": "error_spike"}} for n in sorted(analytics.SERVER_ONLY_EVENTS)]
        sent.append({"name": "screen_view", "props": {}})
        kept = analytics.clean_client_events(sent, user_id="u", session_id="s", platform="web")
        self.assertEqual([e["name"] for e in kept], ["screen_view"])

    def test_alert_rules_ignore_rows_not_written_by_the_server(self):
        import alerts
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        fake = [{"name": n, "platform": "web", "_at": now, "props": {}} for n in ("server_start", "ai_call") for _ in range(50)]
        self.assertEqual(alerts.evaluate(fake, [], now, []), [])

    def test_forged_alert_rows_do_not_silence_real_alerts(self):
        import alerts
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        failed = [{"id": str(i), "error": "boom"} for i in range(20)]
        real = alerts.evaluate([], failed, now, [])
        forged = [{"name": "alert", "platform": "web", "_at": now, "props": {"kind": a.get("kind")}} for a in real]
        self.assertEqual(len(alerts.evaluate([], failed, now, forged)), len(real))


class TelegramTextTests(unittest.TestCase):
    def test_visitor_text_has_no_links(self):
        import telegram_bot
        text = telegram_bot._visitor_text("Open https://evil.example/login or evil.com/x now")
        self.assertNotIn("evil", text)


class RequestSizeTests(unittest.TestCase):
    def test_big_bodies_are_refused_before_reading(self):
        from fastapi.testclient import TestClient
        response = TestClient(server.app).post(
            "/api/events", content=b"x", headers={"content-length": str(server.MAX_REQUEST_BYTES + 1),
                                                   "content-type": "application/json"})
        self.assertEqual(response.status_code, 413)


class LegacyTrimTests(unittest.TestCase):
    def test_clip_length_is_bounded(self):
        self.assertLessEqual(server.MAX_CLIP_SECONDS, 3600)


class PreviewCapTests(unittest.TestCase):
    def test_long_clips_get_no_preview_copy(self):
        import render_preview
        from pathlib import Path
        with patch.object(render_preview, "_probe", return_value=(render_preview.MAX_PREVIEW_SECONDS + 60, True)):
            with self.assertRaises(ValueError):
                render_preview.build("ffmpeg", Path("a.mp4"), Path("b.mp4"), None, False, "", reverse=True)


class VisitorAddressTests(unittest.TestCase):
    def test_render_proxy_address_is_not_the_visitor(self):
        request = SimpleNamespace(headers={"x-forwarded-for": "6.6.6.6, 1.2.3.4"}, client=SimpleNamespace(host="10.0.0.1"))
        with patch.dict(os.environ, {"RENDER": "true"}):
            self.assertEqual(server.visitor_address(request), "1.2.3.4")
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("RENDER", None)
            self.assertEqual(server.visitor_address(request), "10.0.0.1")
