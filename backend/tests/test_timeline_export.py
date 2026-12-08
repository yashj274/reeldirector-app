"""Exports from the segment/text-item editor, plus legacy payload compatibility."""
import asyncio
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import render_text
import server

JOB = {'id': 'j', 'worker_id': 'w'}


def project(**extra):
    return {'id': 'p', 'user_id': 'u', 'title': 'Test', 'style': 'original',
            'storyboard': [{'on_screen_text': 'Opening line'}, {'on_screen_text': 'Second'}],
            'clips': [{'shot_index': 0, 'video_storage_path': 'u/p/a.mp4', 'duration_seconds': 4},
                      {'shot_index': 1, 'video_storage_path': 'u/p/b.mp4', 'duration_seconds': 4}],
            **extra}


def fake_supabase():
    client = Mock()
    client.storage.from_.return_value.upload = AsyncMock()
    return client


def write_output(*args, **kwargs):
    Path(args[1]).write_bytes(b'video')


async def run_mocked_export(body, doc, render=None):
    """Run the worker side of an export with FFmpeg replaced by recorders."""
    normalize = Mock(side_effect=write_output)
    remux = Mock(side_effect=write_output)
    render = render or Mock(side_effect=write_output)
    downloads = AsyncMock(side_effect=lambda path, target, *_: Path(target).write_bytes(b'src'))
    job = {**JOB, 'payload': {'project': doc}}
    with patch.object(server, 'download_media_file', downloads), \
         patch.object(server, '_normalize_video_clip', normalize), \
         patch.object(server, '_run_video_remux', remux), \
         patch.object(server, '_run_video_render', render), \
         patch.object(server.render_jobs, 'report', AsyncMock()), \
         patch.object(server, 'get_supabase', return_value=fake_supabase()), \
         patch.object(server, 'signed_media_url', AsyncMock(return_value='https://signed.test/x')):
        result = await server._export_project('p', body, {'id': 'u'}, job=job)
    return SimpleNamespace(result=result, normalize=normalize, remux=remux, render=render, downloads=downloads)


class SegmentExportTests(unittest.TestCase):
    def test_duplicated_segments_download_once_and_keep_their_own_settings(self):
        body = server.ExportIn(original_volume=0.8, segments=[
            {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 2, 'volume': 0.5},
            {'shot_index': 0, 'trim_start_seconds': 1, 'trim_end_seconds': 3, 'playback_rate': 2,
             'filter_preset': 'warm', 'brightness': 0.9},
            {'shot_index': 1, 'trim_start_seconds': 2, 'trim_end_seconds': 4, 'volume': 0},
        ])
        run = asyncio.run(run_mocked_export(body, project()))
        self.assertEqual(run.downloads.await_count, 2)
        calls = [call.args for call in run.normalize.call_args_list]
        self.assertEqual([(c[5], c[6], c[7], c[9], c[17]) for c in calls],
                         [(0, 2, 'original', 0.0, 1.0), (1, 3, 'warm', 0.5, 2.0), (2, 4, 'original', 0.0, 1.0)])
        # Remux path: each segment's own level times the clip-audio level.
        self.assertEqual([c[19] for c in calls], [0.5 * 0.8, 1.0 * 0.8, 0.0])
        run.remux.assert_called_once()
        self.assertEqual(run.result['duration_seconds'], 5.0)
        self.assertEqual(run.result['clip_order'], [1, 0])
        self.assertEqual([s['volume'] for s in run.result['clip_segments']], [0.5, 1.0, 0.0])
        self.assertEqual(run.result['clip_segments'][1]['playback_rate'], 2.0)

    def test_segment_volume_is_not_double_applied_when_mixing(self):
        body = server.ExportIn(original_volume=0.8, segments=[
            {'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2, 'volume': 0.25}],
            text_items=[{'text': 'Hi', 'start': 0, 'duration': 1}])
        run = asyncio.run(run_mocked_export(body, project()))
        self.assertEqual(run.normalize.call_args.args[19], 0.25)
        run.remux.assert_not_called()
        self.assertEqual(run.render.call_args.args[13], 0.8)  # final mix still applies original_volume

    def test_text_items_replace_title_and_shot_captions(self):
        body = server.ExportIn(
            title_text='Legacy title', captions_enabled=True,
            segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 4}],
            text_items=[
                {'kind': 'title', 'text': '  Big   launch ', 'start': 0.5, 'duration': 2, 'x': 25, 'y': 10,
                 'font': 'anton', 'color': 'gold', 'animation': 'pop'},
                {'kind': 'caption', 'text': 'Runs past the end', 'start': 3, 'duration': 5, 'size': 'large'},
                {'kind': 'caption', 'text': '   ', 'start': 0, 'duration': 1},
                {'kind': 'title', 'text': 'After the end', 'start': 9, 'duration': 1},
            ])
        run = asyncio.run(run_mocked_export(body, project()))
        self.assertIsNone(run.normalize.call_args.args[10])  # no per-shot caption burned in
        args, kwargs = run.render.call_args
        self.assertEqual(args[7], '')  # legacy title suppressed
        items = kwargs['text_items']
        self.assertEqual([(i['text'], i['start'], i['end']) for i in items],
                         [('Big launch', 0.5, 2.5), ('Runs past the end', 3.0, 4.0)])
        self.assertTrue(run.result['captions'])
        self.assertFalse(run.result['title_overlay'])

        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'text.ass'
            render_text.write_text_items(path, 720, 1280, items)
            ass = path.read_text()
        # Fontsize is the em times the font's libass line height (Anton 1.733, Inter 1.43), so glyphs match the preview.
        self.assertIn('Style: Text1,Anton,72.4,&H0069C8F5', ass)  # title medium: 5.8% of 720
        self.assertIn('Style: Text2,Inter,63.8,&H00FFFFFF,&H00FFFFFF,&H61000000', ass)  # caption large 6.2% + box
        # Each item draws on layers 2n (shadow) and 2n+1 (text): the in animation, then the hold.
        self.assertIn('Dialogue: 1,0:00:00.50,0:00:00.95,Text1,,0,0,0,,{\\pos(180,128)\\fscx65', ass)
        self.assertIn('Dialogue: 1,0:00:00.95,0:00:02.50,Text1,,0,0,0,,{\\pos(180,128)}Big launch', ass)
        self.assertIn('Dialogue: 3,0:00:03.00,0:00:03.45,Text2,,0,0,0,,{\\pos(360,1075)\\fad(450,0)}', ass)

    def test_segments_without_text_items_keep_shot_captions_per_segment(self):
        body = server.ExportIn(
            captions_enabled=True,
            caption_edits=[{'shot_index': 0, 'start_seconds': 0.5, 'end_seconds': 1.5, 'position_y': 70}],
            segments=[{'shot_index': 0, 'trim_start_seconds': 2, 'trim_end_seconds': 3},
                      {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 2}])
        run = asyncio.run(run_mocked_export(body, project()))
        first, second = (call.args for call in run.normalize.call_args_list)
        self.assertIsNotNone(first[10])
        self.assertEqual((first[11], first[12], first[14]), (0.5, 1.0, 70))
        self.assertEqual((second[11], second[12]), (0.0, 2.0))

    def test_audio_items_place_tracks_and_drop_missing_roles(self):
        doc = project(soundtrack={'storage_path': 'u/p/music.m4a'}, voiceover={'storage_path': 'u/p/voice.m4a'})
        body = server.ExportIn(
            music_volume=0.25, voiceover_volume=1,
            segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 4}],
            audio_items=[{'role': 'music', 'start': 1, 'duration': 10, 'in_point': 2.5, 'volume': 0.6}])
        run = asyncio.run(run_mocked_export(body, doc))
        args, kwargs = run.render.call_args
        self.assertIsNotNone(args[4])  # soundtrack downloaded
        self.assertIsNone(args[13 + 1])  # voiceover not mixed: absent from audio_items
        self.assertEqual(args[12], 0.6)
        self.assertEqual(kwargs['music_timing'], {'start': 1.0, 'duration': 3.0, 'in_point': 2.5, 'volume': 0.6})
        self.assertIsNone(kwargs['voiceover_timing'])
        self.assertEqual(run.result['music_volume'], 0.6)
        self.assertIsNone(run.result['voiceover'])

    def test_validation_errors(self):
        segment = {'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2}
        cases = [
            ({'segments': [{**segment, 'playback_rate': 3}]}, 'unsupported playback speed'),
            ({'segments': [{**segment, 'volume': 1.5}]}, 'volume must be between'),
            ({'segments': [{**segment, 'shot_index': 7}]}, 'no recorded video'),
            ({'segments': [{**segment, 'trim_end_seconds': 9}]}, 'beyond the saved clip'),
            ({'segments': [{**segment, 'trim_end_seconds': float('nan')}]}, 'invalid number'),
            ({'segments': [{**segment, 'filter_preset': 'neon'}]}, 'unsupported filter'),
            ({'segments': []}, 'at least one clip'),
            ({'segments': [segment] * 101}, 'at most 100'),
            ({'text_items': [{'text': 'x', 'start': 0, 'duration': 0.05}]}, 'at least 0.1 seconds'),
            ({'text_items': [{'text': 'x', 'start': 0, 'duration': 1, 'x': 120}]}, 'outside the video frame'),
            ({'text_items': [{'text': 'x', 'start': 0, 'duration': 1, 'font': 'comic'}]}, 'supported text font'),
            (None, None),
            ({'audio_items': [{'role': 'drums'}]}, 'a voiceover or a sound effect'),
            ({'audio_items': [{'role': 'music'}, {'role': 'music'}]}, 'at most one music'),
            ({'audio_items': [{'role': 'music', 'volume': 2}]}, 'between 0 and 100'),
            ({'audio_items': [{'role': 'music', 'start': -1}]}, 'invalid time'),
        ]
        cases[11] = ({'text_items': [{'text': 'x', 'start': 0, 'duration': 1}] * 31}, 'at most 30')
        for payload, message in cases:
            with self.subTest(message=message):
                with patch.object(server, 'fetch_project', AsyncMock(return_value=project())):
                    with self.assertRaises(server.HTTPException) as caught:
                        asyncio.run(server._export_project('p', server.ExportIn(**payload), {'id': 'u'}))
                self.assertEqual(caught.exception.status_code, 400)
                self.assertIn(message, caught.exception.detail)

    def test_new_fields_survive_the_job_queue_round_trip(self):
        body = server.ExportIn(
            segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2, 'volume': 0.3}],
            text_items=[{'kind': 'caption', 'text': 'Hi', 'start': 0, 'duration': 1, 'x': 20}],
            audio_items=[{'role': 'voiceover', 'start': 0.5}])
        enqueue = AsyncMock(return_value={'job_id': 'j', 'status': 'QUEUED'})
        with patch.object(server, 'fetch_project', AsyncMock(return_value=project())), \
             patch.object(server, 'get_supabase', return_value=Mock()), \
             patch.object(server.render_jobs, 'enqueue', enqueue):
            asyncio.run(server._export_project('p', body, {'id': 'u'}))
        options = enqueue.await_args.args[2]
        self.assertEqual(server.ExportIn(**options), body)
        self.assertEqual(options['segments'][0]['volume'], 0.3)

    def test_legacy_payload_is_unchanged(self):
        body = server.ExportIn(
            original_volume=0.7, captions_enabled=True, clip_order=[1, 0],
            clip_edits=[{'shot_index': 0, 'trim_start_seconds': 1, 'trim_end_seconds': 3, 'playback_rate': 2,
                         'filter_preset': 'film', 'brightness': 0.2}],
            clip_splits={'0': [2]},
            caption_edits=[{'shot_index': 0, 'start_seconds': 0.2, 'end_seconds': 0.8}])
        self.assertIsNone(body.dict()['segments'])
        run = asyncio.run(run_mocked_export(body, project()))
        calls = [call.args[4:] for call in run.normalize.call_args_list]
        self.assertEqual(calls, [
            (30, 0, 4, 'original', 'fill', 0.0, calls[0][6], 0, 4.0, 50.0, 84.0, 'medium', 'sans', 1.0, 'original', 0.7),
            (30, 1, 2, 'film', 'fill', 0.2, calls[1][6], 0.2, 0.5, 50.0, 84.0, 'medium', 'sans', 2.0, 'original', 0.7),
            (30, 2, 3, 'film', 'fill', 0.2, calls[2][6], 0, 0.30000000000000004, 50.0, 84.0, 'medium', 'sans', 2.0,
             'original', 0.7),
        ])
        self.assertTrue(all(call[6] is not None for call in calls))
        run.remux.assert_called_once()
        self.assertEqual(run.result['clip_order'], [1, 0])
        self.assertEqual(run.result['clip_segments'], [
            {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 4, 'playback_rate': 1.0},
            {'shot_index': 0, 'trim_start_seconds': 1.0, 'trim_end_seconds': 2.0, 'playback_rate': 2.0},
            {'shot_index': 0, 'trim_start_seconds': 2.0, 'trim_end_seconds': 3.0, 'playback_rate': 2.0},
        ])
        self.assertEqual(run.result['duration_seconds'], 5.0)
        self.assertNotIn('text_items', run.result)

        title = server.ExportIn(title_text='Hello', music_volume=0.3)
        run = asyncio.run(run_mocked_export(title, project(soundtrack={'storage_path': 'u/p/m.m4a'})))
        args, kwargs = run.render.call_args
        self.assertEqual((args[7], args[12]), ('Hello', 0.3))
        self.assertEqual(kwargs, {})


class CreatomateTimelineTests(unittest.TestCase):
    def test_segments_text_items_and_audio_items(self):
        doc = project(soundtrack={'storage_path': 'u/p/music.m4a'}, voiceover={'storage_path': 'u/p/voice.m4a'})
        body = server.ExportIn(
            render_provider='creatomate', original_volume=0.5, title_text='Ignored',
            segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2, 'volume': 0.5},
                      {'shot_index': 0, 'trim_start_seconds': 1, 'trim_end_seconds': 3, 'playback_rate': 2}],
            text_items=[{'kind': 'caption', 'text': 'Hello', 'start': 1, 'duration': 1, 'x': 30, 'y': 60}],
            audio_items=[{'role': 'voiceover', 'start': 0.5, 'in_point': 1, 'volume': 0.4}])
        response = [{'id': 'render_12345678', 'status': 'planned'}]
        with patch.object(server, 'fetch_project', AsyncMock(return_value=doc)), \
             patch.object(server, 'CREATOMATE_API_KEY', 'k'), \
             patch.object(server, 'signed_media_url', AsyncMock(side_effect=lambda path, *_: 'https://s/' + path)), \
             patch.object(server, 'provider_json', AsyncMock(return_value=response)) as submit, \
             patch.object(server, 'patch_project', AsyncMock()):
            asyncio.run(server._export_project('p', body, {'id': 'u'}))
        script = submit.await_args.args[3]
        videos = [e for e in script['elements'] if e['type'] == 'video']
        self.assertEqual([(v['time'], v['duration'], v['trim_start'], v['speed'], v['volume']) for v in videos],
                         [(0, 2, 0, '100.0%', '25.0%'), (2, 1, 1, '200.0%', '50.0%')])
        self.assertEqual(script['duration'], 3)
        texts = [e for e in script['elements'] if e['type'] == 'text']
        self.assertEqual([(t['text'], t['time'], t['x'], t['y']) for t in texts], [('Hello', 1, '30.00%', '60.00%')])
        audio = [e for e in script['elements'] if e['type'] == 'audio']
        self.assertEqual([(a['name'], a['time'], a['duration'], a['trim_start'], a['volume']) for a in audio],
                         [('Voiceover', 0.5, 2.5, 1, '40.0%')])


@unittest.skipUnless(shutil.which('ffmpeg') or server.imageio_ffmpeg, 'FFmpeg is required')
class RealTimelineRenderTests(unittest.TestCase):
    def test_text_items_and_delayed_music_render(self):
        ffmpeg = server._ffmpeg_executable()

        def ff(*args):
            result = subprocess.run([ffmpeg, '-y', '-threads', '1', *args], capture_output=True)
            if result.returncode:
                self.fail(result.stderr.decode(errors='replace')[-3000:])

        def peak(output, start, length):
            result = subprocess.run([ffmpeg, '-ss', str(start), '-t', str(length), '-i', str(output),
                                     '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True)
            return float(re.search(r'max_volume: (-?[\d.]+|-inf) dB', result.stderr).group(1).replace('-inf', '-999'))

        with tempfile.TemporaryDirectory(prefix='reel-timeline-test-') as folder:
            temp = Path(folder)
            source, music = temp / 'source.mp4', temp / 'music.m4a'
            ff('-f', 'lavfi', '-i', 'color=c=blue:s=180x320:r=24:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(source))
            ff('-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', '-c:a', 'aac', str(music))
            first, second = temp / 'one.mp4', temp / 'two.mp4'
            server._normalize_video_clip(source, first, 180, 320, 24, 0, 1, audio_volume=1)
            server._normalize_video_clip(source, second, 180, 320, 24, 0, 1, playback_rate=.5, audio_volume=1)
            concat = temp / 'clips.txt'
            concat.write_text("file 'one.mp4'\nfile 'two.mp4'\nfile 'one.mp4'\n")
            output = temp / 'out.mp4'
            items = [{'kind': 'title', 'text': 'Hello', 'start': 0, 'end': 1.5, 'x': 50, 'y': 20, 'animation': 'typewriter'},
                     {'kind': 'caption', 'text': 'Caption', 'start': 2, 'end': 4, 'x': 50, 'y': 80, 'animation': 'fade'}]
            try:
                server._run_video_render(concat, output, 180, 320, music, 24, 'original', '', 'sans', 'bottom',
                                         'white', 'medium', 1.0, 0.8, None, 1, 'none', [], text_items=items,
                                         music_timing={'start': 1.5, 'duration': 1.5, 'in_point': 0.5})
            except subprocess.CalledProcessError as error:
                self.fail(error.stderr.decode(errors='replace')[-4000:])
            probe = subprocess.run([ffmpeg, '-i', str(output)], capture_output=True, text=True).stderr
            self.assertIn('00:00:04.', probe, probe)
            ff('-i', str(output), '-f', 'null', '-')
            self.assertLess(peak(output, 0.1, 1.2), -35)   # before the music starts
            self.assertGreater(peak(output, 1.7, 1.0), -30)  # music playing
            self.assertLess(peak(output, 3.2, 0.7), -35)   # after its duration ends


if __name__ == '__main__':
    unittest.main()
