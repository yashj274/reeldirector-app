"""Music library: built-in tracks are real, steady-tempo audio; the API lists, serves and manages them."""
import asyncio
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import music_library
import server

ADMIN = {"id": "admin-1", "email": "admin@example.com", "is_admin": True, "aal": "aal2"}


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


class BuiltinTracks(unittest.TestCase):
    def test_every_builtin_track_is_listed_playable_and_in_range(self):
        tracks = music_library.builtin_tracks()
        self.assertGreaterEqual(len(tracks), 16)
        self.assertEqual({track["mood"] for track in tracks} - set(music_library.MOODS), set())
        ffmpeg = server._ffmpeg_executable()
        for track in tracks:
            with self.subTest(track=track["id"]):
                path = music_library.builtin_file(track["id"])
                self.assertTrue(path and path.stat().st_size > 200_000)
                self.assertTrue(45 <= track["duration"] <= 90)
                raw = subprocess.run([ffmpeg, "-nostdin", "-v", "error", "-i", str(path), "-f", "f32le", "-"],
                                     capture_output=True, check=True).stdout
                audio = np.frombuffer(raw, np.float32)
                self.assertLess(np.abs(audio).max(), 0.99, "no clipping")
                self.assertGreater(np.sqrt((audio ** 2).mean()), 0.05, "not too quiet")

    def test_beats_follow_the_tempo(self):
        beats = music_library.beat_times(120, 2.0)
        self.assertEqual(beats, [0.0, 0.5, 1.0, 1.5, 2.0])
        self.assertEqual(music_library.beat_times(0, 10), [])

    def test_track_files_cannot_escape_the_folder(self):
        self.assertIsNone(music_library.builtin_file("../server"))
        self.assertIsNone(music_library.builtin_file("nope"))


class LibraryApi(unittest.TestCase):
    def setUp(self):
        server._custom_music_cache.update(at=0.0, tracks=[])

    def test_list_includes_builtin_and_custom_tracks(self):
        custom = [{"id": "custom-1", "title": "Rain", "mood": "Chill", "duration": 60, "storage_path": "music-library/custom-1.mp3",
                   "license": "CC0", "credit": ""}]
        with patch.object(server, "download_media", AsyncMock(return_value=json.dumps(custom).encode())), \
                patch.object(server, "signed_media_url", AsyncMock(return_value="https://signed/rain")):
            response = call("GET", "/api/music/library", {"id": "u1", "email": "u@example.com"})
        body = response.json()
        self.assertEqual(response.status_code, 200)
        ids = [track["id"] for track in body["tracks"]]
        self.assertIn("sunny_side", ids)
        rain = next(track for track in body["tracks"] if track["id"] == "custom-1")
        self.assertEqual(rain["url"], "https://signed/rain")
        self.assertNotIn("storage_path", rain, "storage paths stay private")

    def test_builtin_file_is_served(self):
        response = call("GET", "/api/music/file/sunny_side", {"id": "u1"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "audio/mp4")

    def test_only_admins_add_tracks_and_only_from_their_own_folder(self):
        body = {"storage_path": "admin-1/uploads/song.m4a", "title": "Song", "mood": "Chill", "license": "CC0"}
        with patch.object(server, "ADMIN_EMAILS", {"admin@example.com"}):
            self.assertEqual(call("POST", "/api/admin/music", {"id": "u1", "email": "u@example.com"}, json=body).status_code, 403)
            wrong = {**body, "storage_path": "someone-else/song.m4a"}
            self.assertEqual(call("POST", "/api/admin/music", ADMIN, json=wrong).status_code, 400)

    def test_admin_adds_and_removes_a_track(self):
        with tempfile.TemporaryDirectory() as folder:
            song = Path(folder) / "song.m4a"
            subprocess.run([server._ffmpeg_executable(), "-nostdin", "-v", "error", "-f", "lavfi", "-i", "sine=duration=3",
                            "-c:a", "aac", str(song)], check=True)
            audio = song.read_bytes()
        storage = AsyncMock()
        bucket = storage.storage.from_.return_value
        bucket.upload = AsyncMock()
        bucket.remove = AsyncMock()
        bucket.storage = None
        storage.storage.from_ = lambda name: bucket

        saved = {}

        async def fake_upload(path, data, options):
            saved[path] = data
        bucket.upload = AsyncMock(side_effect=fake_upload)

        async def fake_download(path):
            if path == music_library.CUSTOM_CATALOG:
                if path not in saved:
                    raise RuntimeError("no catalog yet")
                return saved[path]
            return audio

        body = {"storage_path": "admin-1/uploads/song.m4a", "title": "Song", "mood": "Chill", "license": "CC0", "bpm": 90}
        with patch.object(server, "ADMIN_EMAILS", {"admin@example.com"}), patch.object(server, "get_supabase", lambda: storage), \
                patch.object(server, "download_media", fake_download):
            response = call("POST", "/api/admin/music", ADMIN, json=body)
            self.assertEqual(response.status_code, 200, response.text)
            track = response.json()["track"]
            self.assertTrue(track["id"].startswith("custom-"))
            self.assertAlmostEqual(track["duration"], 3, delta=0.1)
            catalog = json.loads(bucket.upload.call_args_list[-1].args[1])
            self.assertEqual(catalog[0]["storage_path"].split("/")[0], "music-library")
            bucket.remove.assert_awaited_with(["admin-1/uploads/song.m4a"])
            removed = call("DELETE", f"/api/admin/music/{track['id']}", ADMIN)
            self.assertEqual(removed.status_code, 200)
            self.assertEqual(json.loads(bucket.upload.call_args_list[-1].args[1]), [])


if __name__ == "__main__":
    unittest.main()
