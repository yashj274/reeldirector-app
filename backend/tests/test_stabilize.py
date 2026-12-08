"""Stabilizing recorded takes: the endpoint's checks, and a real shaky clip made steady."""
import asyncio
import json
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
from test_timeline_export import fake_supabase, project, run_mocked_export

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

    def test_the_shake_path_is_returned_and_nothing_is_uploaded(self):
        supabase = fake_supabase()
        measured = {'fps': 30, 'zoom': 1.05, 'path': [[0.01, -0.01], [0.0, 0.0]]}
        with patch.object(server, 'fetch_project', AsyncMock(return_value=project())), \
             patch.object(server, 'download_media_file', AsyncMock(side_effect=lambda path, target, *_: Path(target).write_bytes(b'src'))), \
             patch.object(server.render_stabilize, 'analyze', return_value=measured), \
             patch.object(server, 'get_supabase', return_value=supabase):
            result = asyncio.run(call('u/p/a.mp4'))
        self.assertEqual(result, {'stabilization': measured})
        supabase.storage.from_.return_value.upload.assert_not_called()

    def test_failures_leave_the_original_alone(self):
        with patch.object(server, 'fetch_project', AsyncMock(return_value=project())), \
             patch.object(server, 'download_media_file', AsyncMock(side_effect=lambda path, target, *_: Path(target).write_bytes(b'src'))), \
             patch.object(server.render_stabilize, 'analyze', side_effect=RuntimeError('boom')), \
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


class StoredPathTests(unittest.TestCase):
    def test_only_sane_paths_are_used(self):
        good = {'fps': 30, 'zoom': 1.1, 'path': [[0.02, -0.03]]}
        self.assertEqual(render_stabilize.valid(good), {'fps': 30.0, 'zoom': 1.1, 'path': [[0.02, -0.03]]})
        for bad in (None, 'x', {**good, 'zoom': 2}, {**good, 'path': []}, {**good, 'path': [[0.2, 0]]},
                    {**good, 'path': [['a', 0]]}, {**good, 'fps': 0}):
            with self.subTest(bad=bad):
                self.assertIsNone(render_stabilize.valid(bad))

    def test_export_passes_the_path_only_for_stabilized_clips(self):
        steady = {'fps': 30, 'zoom': 1.05, 'path': [[0.01, 0.0]]}
        doc = project()
        doc['clips'][0].update(stabilized=True, stabilization=steady)
        doc['clips'][1].update(stabilized=False, stabilization=steady)
        body = server.ExportIn(segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2},
                                         {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 2}])
        run = asyncio.run(run_mocked_export(body, doc))
        first, second = (call.kwargs['stabilization'] for call in run.normalize.call_args_list)
        self.assertEqual(first, steady)
        self.assertIsNone(second)


class RealStabilizationTests(unittest.TestCase):
    def test_shake_is_removed_and_a_slow_pan_is_kept(self):
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'mandelbrot=s=900x1500:start_scale=1.2',
                            '-frames:v', '1', str(work / 'still.png')], check=True)
            # A portrait take: a 20 px/s pan with hand-shake on top, and a sound track.
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-loop', '1', '-framerate', '30', '-i', str(work / 'still.png'),
                            '-f', 'lavfi', '-i', 'sine=d=3', '-t', '3', '-vf',
                            "crop=720:1280:x='70+30*sin(t*13)+18*sin(t*29)+20*t':y='100+22*cos(t*11)+14*sin(t*23)',format=yuv420p",
                            '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', str(work / 'shaky.mp4')], check=True)
            measured = render_stabilize.analyze(ffmpeg, work / 'shaky.mp4')
            self.assertIsNotNone(render_stabilize.valid(measured))
            self.assertLess(len(json.dumps(measured)), 4000, 'small enough to keep on the clip')
            # The export applies it while preparing the clip (here from 0.5 s, as a trimmed clip would be).
            server._normalize_video_clip(work / 'shaky.mp4', work / 'steady.mp4', 720, 1280, 30, 0.5, 3.0,
                                         stabilization=measured)
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-ss', '0.5', '-i', str(work / 'shaky.mp4'), '-t', '2.5',
                            '-c:v', 'libx264', '-preset', 'ultrafast', str(work / 'cut.mp4')], check=True)
            before, _ = shake(work / 'cut.mp4')
            after, pan = shake(work / 'steady.mp4')
            self.assertLess(after, before * 0.25, f'shake {before:.2f} -> {after:.2f}')
            self.assertGreater(pan, 15, 'the intended pan is kept')


if __name__ == '__main__':
    unittest.main()
