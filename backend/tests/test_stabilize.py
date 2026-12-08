"""Stabilizing recorded takes: the endpoint's checks, and a real shaky clip made steady."""
import asyncio
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import render_stabilize
import server
from test_timeline_export import fake_supabase, project

USER = {'id': 'u'}


def call(path, doc=None):
    return server.stabilize_clip(server.StabilizeIn(project_id='p', video_storage_path=path), user=USER)


class StabilizeEndpointTests(unittest.TestCase):
    def test_foreign_paths_are_refused_before_any_work(self):
        fetch = AsyncMock(return_value=project())
        with patch.object(server, 'fetch_project', fetch):
            for path in ('other/p/a.mp4', 'u/p/../x/a.mp4', 'u/q/a.mp4'):
                with self.subTest(path=path), self.assertRaises(HTTPException) as raised:
                    asyncio.run(call(path))
                self.assertEqual(raised.exception.status_code, 400)
        fetch.assert_not_awaited()

    def test_a_clip_that_is_not_in_the_project_is_refused(self):
        with patch.object(server, 'fetch_project', AsyncMock(return_value=project())), \
             self.assertRaises(HTTPException) as raised:
            asyncio.run(call('u/p/gone.mp4'))
        self.assertEqual(raised.exception.status_code, 404)

    def test_stabilized_copy_is_uploaded_next_to_the_original(self):
        supabase = fake_supabase()
        def fake_stabilize(ffmpeg, source, output, work, **_):
            output.write_bytes(b'steady')
            return {'duration': 4.0}
        with patch.object(server, 'fetch_project', AsyncMock(return_value=project())), \
             patch.object(server, 'download_media_file', AsyncMock(side_effect=lambda path, target, *_: Path(target).write_bytes(b'src'))), \
             patch.object(server.render_stabilize, 'stabilize', side_effect=fake_stabilize), \
             patch.object(server, 'get_supabase', return_value=supabase), \
             patch.object(server, 'signed_media_url', AsyncMock(return_value='https://signed.test/s')):
            result = asyncio.run(call('u/p/a.mp4'))
        self.assertRegex(result['storage_path'], r'^u/p/a-steady-[0-9a-f]{8}\.mp4$')
        self.assertEqual(result['url'], 'https://signed.test/s')
        self.assertEqual(supabase.storage.from_.return_value.upload.await_args.args[0], result['storage_path'])

    def test_failures_leave_the_original_alone(self):
        with patch.object(server, 'fetch_project', AsyncMock(return_value=project())), \
             patch.object(server, 'download_media_file', AsyncMock(side_effect=lambda path, target, *_: Path(target).write_bytes(b'src'))), \
             patch.object(server.render_stabilize, 'stabilize', side_effect=RuntimeError('boom')), \
             self.assertRaises(HTTPException) as raised:
            asyncio.run(call('u/p/a.mp4'))
        self.assertEqual(raised.exception.status_code, 502)


def shake(path):
    """Average frame-to-frame change in camera velocity (pixels), measured with phase correlation."""
    import cv2
    import numpy as np
    capture, previous, moves = cv2.VideoCapture(str(path)), None, []
    while True:
        ok, frame = capture.read()
        if not ok:
            break
        grey = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32)
        height, width = grey.shape
        grey = grey[height // 4: 3 * height // 4, width // 4: 3 * width // 4]
        if previous is not None:
            moves.append(cv2.phaseCorrelate(previous, grey)[0])
        previous = grey
    moves = np.array(moves)
    return float(np.mean(np.abs(np.diff(moves, axis=0)))), float(np.ptp(np.cumsum(moves[:, 0])))


class RealStabilizationTests(unittest.TestCase):
    def test_shake_is_removed_and_a_slow_pan_is_kept(self):
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'mandelbrot=s=960x540:start_scale=1.5',
                            '-frames:v', '1', str(work / 'still.png')], check=True)
            # A 30 px/s pan with hand-shake on top, and a sound track.
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-loop', '1', '-framerate', '30', '-i', str(work / 'still.png'),
                            '-f', 'lavfi', '-i', 'sine=d=3', '-t', '3', '-vf',
                            "crop=720:404:x='80+30*sin(t*13)+20*sin(t*29)+30*t':y='60+25*cos(t*11)+15*sin(t*23)',format=yuv420p",
                            '-c:v', 'libx264', '-c:a', 'aac', '-shortest', str(work / 'shaky.mp4')], check=True)
            result = render_stabilize.stabilize(ffmpeg, work / 'shaky.mp4', work / 'steady.mp4', work)
            before, _ = shake(work / 'shaky.mp4')
            after, pan = shake(work / 'steady.mp4')
            self.assertLess(after, before * 0.15, f'shake {before:.2f} → {after:.2f}')
            self.assertGreater(pan, 40, 'the intended pan is kept')
            info = render_stabilize.probe(ffmpeg, work / 'steady.mp4')
            self.assertAlmostEqual(info['duration'], 3.0, delta=0.1)
            self.assertEqual(info['audio'], 1.0)
            self.assertAlmostEqual(result['duration'], 3.0, delta=0.1)


if __name__ == '__main__':
    unittest.main()
