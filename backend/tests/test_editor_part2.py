"""Editor part 2: transitions, filter strength, text styles and animations, audio fades.

The preview draws these in the app (frontend/src/editor/*.ts); these tests check the
export follows the same numbers, and render real frames where the result is visual.
"""
import asyncio
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import unittest.mock
from unittest.mock import AsyncMock, patch
from pathlib import Path

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import render_filters
import render_text
import render_transitions
import server
from test_timeline_export import project, run_mocked_export

FRONTEND = Path(__file__).resolve().parents[2] / 'frontend' / 'src' / 'editor'


def ts_number(file, name):
    match = re.search(rf'export const {name} = ([0-9.]+);', (FRONTEND / file).read_text())
    assert match, f'{name} not found in {file}'
    return float(match.group(1))


class ParityTests(unittest.TestCase):
    """Constants the preview and the export must share."""

    def test_transition_constants_match_the_preview(self):
        self.assertEqual(ts_number('transitions.ts', 'MIN_TRANSITION'), render_transitions.MIN_SECONDS)
        self.assertEqual(ts_number('transitions.ts', 'MAX_TRANSITION'), render_transitions.MAX_SECONDS)
        ids = re.findall(r"\{ id: '([a-z_]+)', label:", (FRONTEND / 'transitions.ts').read_text())
        self.assertEqual(tuple(ids), render_transitions.TYPES)

    @unittest.skipUnless(shutil.which('node'), 'needs Node to run the preview code')
    def test_every_transition_frame_matches_the_preview(self):
        """Run the app's transitionFrame() and compare it with the export's, value by value."""
        script = (
            "import { transitionFrame, TRANSITION_TYPES } from './transitions.ts';"
            "const out = {}; for (const id of TRANSITION_TYPES) out[id] = Array.from({ length: 21 }, (_, i) => transitionFrame(id, i / 20));"
            "console.log(JSON.stringify(out));"
        )
        result = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', script],
                                cwd=FRONTEND, capture_output=True, text=True, check=True)
        preview = json.loads(result.stdout)
        for kind, frames in preview.items():
            for step, expected in enumerate(frames):
                actual = render_transitions.transition_frame(kind, step / 20)
                with self.subTest(kind=kind, p=step / 20):
                    for layer in ('a', 'b'):
                        for key, value in expected[layer].items():
                            self.assertAlmostEqual(actual[layer][key], value, places=4, msg=f'{layer}.{key}')
                    self.assertEqual(actual['mask'].get('kind'), expected['mask']['kind'])
                    self.assertAlmostEqual(actual['mask'].get('amount', 0), expected['mask'].get('amount', 0), places=4)
                    self.assertEqual(actual['mask'].get('from'), expected['mask'].get('from'))
                    self.assertEqual(bool(actual['wash']), bool(expected['wash']))
                    if expected['wash']:
                        self.assertEqual(actual['wash']['color'], expected['wash']['color'])
                        self.assertAlmostEqual(actual['wash']['alpha'], expected['wash']['alpha'], places=4)

    def test_text_constants_match_the_preview(self):
        self.assertEqual(ts_number('textAnim.ts', 'ANIMATION_SECONDS'), render_text.ANIMATION_SECONDS)
        self.assertEqual(ts_number('textAnim.ts', 'SLIDE_OFFSET'), render_text.SLIDE_OFFSET)
        self.assertEqual(ts_number('textAnim.ts', 'POP_SCALE') * 100, render_text.POP_SCALE)
        self.assertEqual(ts_number('textAnim.ts', 'POP_FADE'), render_text.POP_FADE)
        self.assertEqual(ts_number('textEffects.ts', 'OUTLINE_WIDTH'), render_text.OUTLINE_WIDTH)
        self.assertEqual(ts_number('textEffects.ts', 'SHADOW_OFFSET'), render_text.SHADOW_OFFSET)
        self.assertEqual(ts_number('textEffects.ts', 'SHADOW_BLUR'), render_text.SHADOW_BLUR)
        self.assertEqual(round((1 - ts_number('textEffects.ts', 'SHADOW_OPACITY')) * 255), int(render_text.SHADOW_ALPHA, 16))

    def test_filter_strength_matches_the_preview_formula(self):
        self.assertEqual(render_filters.scaled_css('hue-rotate(9deg) saturate(1.06)', 0.5), 'hue-rotate(4.5deg) saturate(1.03)')
        self.assertEqual(render_filters.scaled_css('sepia(0.24) contrast(0.92)', 0.25), 'sepia(0.06) contrast(0.98)')
        self.assertEqual(render_filters.filter_for('mono', 1), render_filters.FILTERS['mono'])
        self.assertEqual(render_filters.filter_for('mono', 0), '')
        self.assertEqual(render_filters.filter_for('original', 0.5), '')


class TransitionPlanTests(unittest.TestCase):
    def test_overlaps_are_whole_frames_and_limited_by_the_shorter_clip(self):
        joints = render_transitions.plan_joints(
            [2.0, 0.6, 3.0, 1.0], [None, {'type': 'dissolve', 'duration': 1.0}, {'type': 'push_left', 'duration': 0.5}, None], 30)
        self.assertEqual(joints[0], None)
        self.assertEqual(joints[1], {'type': 'dissolve', 'frames': 9, 'overlap': 0.3})
        self.assertEqual(joints[2], {'type': 'push_left', 'frames': 9, 'overlap': 0.3})
        self.assertEqual(joints[3], None)
        self.assertAlmostEqual(render_transitions.reel_length([2.0, 0.6, 3.0, 1.0], joints), 6.0)
        # Keyframes where clip 2's plain part starts and clip 1's ends.
        self.assertEqual(render_transitions.keyframe_times(1, 0.6, joints, 30), [0.3, 0.3])
        self.assertEqual(render_transitions.keyframe_times(3, 1.0, joints, 30), [])

    def test_old_names_still_export(self):
        self.assertEqual(render_transitions.normalize({'type': 'fade', 'duration': 0.5}), {'type': 'dissolve', 'duration': 0.5})
        self.assertEqual(render_transitions.normalize({'type': 'zoom', 'duration': 9})['duration'], 1.5)
        self.assertIsNone(render_transitions.normalize({'type': 'tornado', 'duration': 0.5}))
        self.assertIsNone(render_transitions.normalize({'type': 'none'}))

    def test_segments_carry_keyframes_and_the_reel_gets_shorter(self):
        body = server.ExportIn(look_intensity=0.4, editing_style='warm', segments=[
            {'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2, 'filter_preset': 'mono', 'filter_intensity': 0.5},
            {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 4, 'playback_rate': 2,
             'transition_in': {'type': 'spin', 'duration': 0.8}},
        ])
        joined = []
        def join(ffmpeg, clips, durations, joints, *rest):
            joined.append(joints)
            output = Path(rest[-2]) / 'joined.mp4'
            output.write_bytes(b'mp4')
            return output
        with unittest.mock.patch.object(server.render_transitions, 'join_clips', side_effect=join):
            run = asyncio.run(run_mocked_export(body, project()))
        first, second = (call.kwargs for call in run.normalize.call_args_list)
        self.assertEqual(first['filter_intensity'], 0.5)
        self.assertEqual(first['look_intensity'], 0.4)
        self.assertEqual(first['keyframes'], [1.2])
        self.assertEqual(second['keyframes'], [0.8])
        self.assertEqual(joined[0][1], {'type': 'spin', 'frames': 24, 'overlap': 0.8})
        self.assertEqual(run.result['duration_seconds'], 3.2)

    def test_bad_transitions_and_strengths_are_refused(self):
        for segment in ({'transition_in': {'type': 'tornado', 'duration': 0.5}},
                        {'transition_in': {'type': 'dissolve', 'duration': 'long'}},
                        {'filter_intensity': 1.5}):
            body = server.ExportIn(segments=[
                {'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2},
                {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 2, **segment}])
            with self.subTest(segment=segment), self.assertRaises(HTTPException) as raised:
                asyncio.run(run_mocked_export(body, project()))
            self.assertEqual(raised.exception.status_code, 400)


def mean_luma(ffmpeg, video, at, crop=None):
    """Average brightness (0-255) of one frame, optionally of a crop 'w:h:x:y'."""
    graph = f"{'crop=' + crop + ',' if crop else ''}scale=1:1:flags=area,format=gray"
    raw = subprocess.run([ffmpeg, '-v', 'error', '-ss', f'{at:.3f}', '-i', str(video), '-frames:v', '1',
                          '-vf', graph, '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    return raw[0]


def frame_count(ffmpeg, video):
    probe = subprocess.run([ffmpeg, '-i', str(video), '-map', '0:v:0', '-f', 'null', '-'],
                           capture_output=True, text=True)
    frames = re.findall(r'frame=\s*(\d+)', probe.stderr)
    return int(frames[-1]) if frames else None


class RealTransitionRenderTests(unittest.TestCase):
    """Join real clips with FFmpeg and compare the frames with the preview's maths."""

    @classmethod
    def setUpClass(cls):
        cls.ffmpeg = server._ffmpeg_executable()
        cls.folder = tempfile.TemporaryDirectory()
        folder = Path(cls.folder.name)
        cls.dark = folder / 'dark.mp4'
        cls.light = folder / 'light.mp4'
        for path, colour, tone in ((cls.dark, 'black', 440), (cls.light, 'white', 880)):
            subprocess.run([cls.ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c={colour}:s=360x640:r=30:d=3',
                            '-f', 'lavfi', '-i', f'sine=frequency={tone}:sample_rate=48000', '-t', '3',
                            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(path)], check=True)

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    def join(self, kind, name, overlap=0.6):
        work = Path(self.folder.name) / name
        work.mkdir()
        joints = render_transitions.plan_joints([2.0, 2.0], [None, {'type': kind, 'duration': overlap}], 30)
        clips = []
        for index, source in enumerate((self.dark, self.light)):
            clip = work / f'clip-{index}.mp4'
            server._normalize_video_clip(source, clip, 360, 640, 30, 0, 2,
                                         keyframes=render_transitions.keyframe_times(index, 2.0, joints, 30))
            clips.append(clip)
        return render_transitions.join_clips(self.ffmpeg, clips, [2.0, 2.0], joints, 360, 640, 30, work, server.INTERMEDIATE_ENCODE)

    def test_dissolve_overlaps_and_follows_the_preview_curve(self):
        video = self.join('dissolve', 'dissolve')
        # 2 s + 2 s with a 0.6 s overlap: 3.4 s, 102 frames.
        self.assertEqual(frame_count(self.ffmpeg, video), 102)
        self.assertLess(mean_luma(self.ffmpeg, video, 1.0), 25)
        self.assertGreater(mean_luma(self.ffmpeg, video, 2.5), 230)
        # Middle of the overlap (1.4 s → 2.0 s): about half way between black and white.
        middle = mean_luma(self.ffmpeg, video, 1.7)
        self.assertGreater(middle, 90)
        self.assertLess(middle, 170)

    def test_intro_from_black_keeps_the_length_and_fades_in(self):
        work = Path(self.folder.name) / 'intro'
        work.mkdir()
        joints = render_transitions.plan_joints([2.0, 2.0], [{'type': 'dissolve', 'duration': 0.6}, None], 30)
        self.assertEqual((joints[0]['frames'], joints[0]['overlap']), (18, 0.0))
        self.assertEqual(render_transitions.reel_length([2.0, 2.0], joints), 4.0)
        clips = []
        for index, source in enumerate((self.light, self.dark)):
            clip = work / f'clip-{index}.mp4'
            server._normalize_video_clip(source, clip, 360, 640, 30, 0, 2,
                                         keyframes=render_transitions.keyframe_times(index, 2.0, joints, 30))
            clips.append(clip)
        video = render_transitions.join_clips(self.ffmpeg, clips, [2.0, 2.0], joints, 360, 640, 30, work, server.INTERMEDIATE_ENCODE)
        self.assertEqual(frame_count(self.ffmpeg, video), 120, 'the reel keeps its 4 s')
        self.assertLess(mean_luma(self.ffmpeg, video, 0.0), 40, 'starts from black')
        middle = mean_luma(self.ffmpeg, video, 0.3)
        self.assertGreater(middle, 90)
        self.assertLess(middle, 170)
        self.assertGreater(mean_luma(self.ffmpeg, video, 1.0), 230, 'then the (white) clip')

    def test_push_moves_both_clips_as_the_preview_does(self):
        video = self.join('push_left', 'push')
        # Half way, A has moved half a frame left and B fills the right half.
        self.assertLess(mean_luma(self.ffmpeg, video, 1.7, '120:640:20:0'), 40)
        self.assertGreater(mean_luma(self.ffmpeg, video, 1.7, '120:640:220:0'), 215)

    def test_wipe_circle_and_black_fade(self):
        wipe = self.join('wipe_right', 'wipe')
        self.assertGreater(mean_luma(self.ffmpeg, wipe, 1.7, '100:640:20:0'), 215)  # B comes in from the left
        self.assertLess(mean_luma(self.ffmpeg, wipe, 1.7, '100:640:240:0'), 40)
        circle = self.join('circle', 'circle')
        self.assertGreater(mean_luma(self.ffmpeg, circle, 1.7, '40:40:160:300'), 215)  # centre first
        self.assertLess(mean_luma(self.ffmpeg, circle, 1.7, '30:30:0:0'), 40)  # corners last
        black = self.join('white', 'white')
        self.assertGreater(mean_luma(self.ffmpeg, black, 1.69), 235)

    def test_sound_crossfades_and_lasts_as_long_as_the_picture(self):
        video = self.join('dissolve', 'sound')
        probe = subprocess.run([self.ffmpeg, '-v', 'error', '-i', str(video), '-map', '0:a:0', '-f', 'null', '-'],
                               capture_output=True, text=True)
        self.assertEqual(probe.returncode, 0, probe.stderr)
        stats = subprocess.run([self.ffmpeg, '-i', str(video), '-map', '0:a:0', '-af', 'astats', '-f', 'null', '-'],
                               capture_output=True, text=True).stderr
        duration = re.findall(r'time=(\d+):(\d+):([\d.]+)', stats)[-1]
        seconds = int(duration[0]) * 3600 + int(duration[1]) * 60 + float(duration[2])
        self.assertAlmostEqual(seconds, 3.4, delta=0.06)

    def test_every_transition_renders(self):
        for kind in render_transitions.TYPES:
            with self.subTest(kind=kind):
                video = self.join(kind, f'all-{kind}', overlap=0.3)
                self.assertEqual(frame_count(self.ffmpeg, video), 111)


class TextStyleTests(unittest.TestCase):
    def ass(self, **item):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'text.ass'
            render_text.write_text_items(path, 720, 1280, [{
                'kind': 'title', 'text': 'Hello', 'start': 1, 'end': 3, 'x': 50, 'y': 50, **item}])
            return path.read_text()

    def test_effects(self):
        self.assertIn(',1,2.9,0,5,0,0,0,1', self.ass(effect='outline', font='inter'))  # 7% of a 42 px font
        shadow = self.ass(effect='shadow', font='inter', animation='none')
        self.assertIn('Style: Text1Shadow,Inter,59.7,&H59000000', shadow)  # a 41.76 px em; Inter's line is 1.43 em
        self.assertIn('Dialogue: 0,0:00:01.00,0:00:03.00,Text1Shadow,,0,0,0,,{\\pos(360,642)\\blur2.5}Hello', shadow)
        self.assertIn('Dialogue: 1,0:00:01.00,0:00:03.00,Text1,,0,0,0,,{\\pos(360,640)}Hello', shadow)
        self.assertIn('&HB8000000', self.ass())  # no effect: titles keep the light box
        self.assertIn(',3,9,0,5,', self.ass(effect='soft'))
        self.assertIn(',1,0,0,5,', self.ass(effect='none'))

    def test_wrapping_measures_the_font(self):
        # Anton is narrow: the title fits on one line in the preview, so it must in the export too.
        self.assertEqual(render_text.wrap_text('Morning coffee ritual', 79.92, 972, 2, 'anton'), 'Morning coffee ritual')
        self.assertEqual(render_text.wrap_text('Morning coffee ritual', 79.92, 700, 2, 'inter'), 'Morning coffee\nritual')
        self.assertEqual(render_text.wrap_text('Supercalifragilistic', 80, 400, 3, 'inter'), 'Supercali\nfragilistic')

    def test_libass_draws_text_at_the_preview_size(self):
        """The drawn width of a word matches its width at the preview's CSS font-size."""
        ffmpeg = server._ffmpeg_executable()
        for font in ('inter', 'anton'):
            with self.subTest(font=font), tempfile.TemporaryDirectory() as folder:
                path, frame = Path(folder) / 'text.ass', Path(folder) / 'frame.gray'
                render_text.write_text_items(path, 720, 1280, [{'kind': 'title', 'text': 'Morning', 'start': 0, 'end': 2,
                                                                'x': 50, 'y': 50, 'font': font, 'size': 'large',
                                                                'effect': 'none', 'animation': 'none'}])
                subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=720x1280:r=1:d=1',
                                '-vf', f"ass=filename='{server._escape_filter_path(path)}':fontsdir='{server._escape_filter_path(render_text.FONT_DIR)}'",
                                '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', str(frame)], check=True)
                pixels = frame.read_bytes()
                columns = [x for x in range(720) if any(pixels[y * 720 + x] > 128 for y in range(500, 780))]
                drawn = columns[-1] - columns[0]
                expected = render_text.text_width('Morning', font, 720 * .074)
                # Side bearings of the first and last letters make the ink a little narrower than the advances.
                self.assertAlmostEqual(drawn / expected, 1, delta=.08, msg=f'{font}: drew {drawn}px, preview {expected:.0f}px')

    def test_out_animations(self):
        ass = self.ass(animation='fade', animation_out='slide-down')
        self.assertIn('0:00:01.00,0:00:01.45,Text1,,0,0,0,,{\\pos(360,640)\\fad(450,0)}', ass)
        self.assertIn('0:00:01.45,0:00:02.55,Text1,,0,0,0,,{\\pos(360,640)}', ass)
        self.assertIn('0:00:02.55,0:00:03.00,Text1,,0,0,0,,{\\move(360,640,360,681,0,450)\\fad(0,450)}', ass)
        short = self.ass(animation='pop', animation_out='pop', end=1.5)  # 0.5 s: each animation gets half
        self.assertIn('{\\pos(360,640)\\t(0,250,\\fscx65\\fscy65)\\fad(0,100)}', short)

    def test_libass_accepts_every_style_and_animation(self):
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'all.ass'
            items = [{'kind': 'title', 'text': f'{effect} {anim}', 'start': 0, 'end': 2, 'x': 50, 'y': 20 + 8 * index,
                      'effect': effect, 'animation': anim, 'animation_out': out}
                     for index, (effect, anim, out) in enumerate(zip(render_text.EFFECTS, render_text.TEXT_ANIMATIONS,
                                                                     render_text.OUT_ANIMATIONS * 2))]
            render_text.write_text_items(path, 360, 640, items)
            result = subprocess.run([
                ffmpeg, '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=360x640:r=10:d=2',
                '-vf', f"ass=filename='{server._escape_filter_path(path)}':fontsdir='{server._escape_filter_path(render_text.FONT_DIR)}'",
                '-f', 'null', '-'], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)


class AudioFadeTests(unittest.TestCase):
    def test_fades_are_limited_to_half_the_span_and_filtered(self):
        doc = project(soundtrack={'storage_path': 'u/p/music.m4a'})
        body = server.ExportIn(segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 4}],
                               audio_items=[{'role': 'music', 'start': 1, 'duration': 10, 'volume': 0.5,
                                             'fade_in': 1, 'fade_out': 4}])
        run = asyncio.run(run_mocked_export(body, doc))
        timing = run.render.call_args.kwargs['music_timing']
        self.assertEqual(timing, {'start': 1.0, 'duration': 3.0, 'in_point': 0.0, 'volume': 0.5,
                                  'fade_in': 1.0, 'fade_out': 1.5})
        self.assertEqual(server._audio_timing_filter(timing),
                         'atrim=start=0.000,asetpts=PTS-STARTPTS,atrim=duration=3.000,'
                         'afade=t=in:st=0:d=1.000,afade=t=out:st=1.500:d=1.500,adelay=1000:all=1,')

    def test_long_fades_are_refused(self):
        body = server.ExportIn(segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 4}],
                               audio_items=[{'role': 'music', 'fade_in': 6}])
        with self.assertRaises(HTTPException):
            asyncio.run(run_mocked_export(body, project(soundtrack={'storage_path': 'u/p/music.m4a'})))


if __name__ == '__main__':
    unittest.main()


class MotionTests(unittest.TestCase):
    def test_python_matches_the_app(self):
        import render_motion
        keys = render_motion.clean([{'t': 1, 'scale': 1.25, 'x': 0, 'y': 0}, {'t': 0, 'scale': 1, 'x': 0, 'y': 0}])
        self.assertEqual([k['t'] for k in keys], [0, 1], 'sorted')
        self.assertEqual(render_motion.motion_at(keys, 0.5)['scale'], 1.125)
        self.assertIsNone(render_motion.clean([{'t': 0, 'scale': 1, 'x': 0, 'y': 0}]))
        self.assertIsNone(render_motion.clean([{'t': 'x'}]))
        clamped = render_motion.clean([{'t': 0, 'scale': 9, 'x': 5, 'y': 0}])
        self.assertEqual(clamped[0]['scale'], 3.0)
        self.assertAlmostEqual(clamped[0]['x'], 1 / 3, places=3)

    def test_segments_carry_motion_and_smooth_slow_motion(self):
        body = server.ExportIn(segments=[
            {'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2, 'playback_rate': 0.5, 'smooth_slow_motion': True,
             'motion': [{'t': 0, 'scale': 1, 'x': 0, 'y': 0}, {'t': 1, 'scale': 1.5, 'x': 0, 'y': 0}]},
            {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 2}])
        run = asyncio.run(run_mocked_export(body, project()))
        first, second = (call.kwargs for call in run.normalize.call_args_list)
        self.assertEqual(first['motion'][1]['scale'], 1.5)
        self.assertTrue(first['smooth_slow_motion'])
        self.assertIsNone(second['motion'])
        self.assertFalse(second['smooth_slow_motion'])

    def test_real_move_and_smooth_slow_motion_render(self):
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=2',
                            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(work / 'src.mp4')], check=True)
            server._normalize_video_clip(work / 'src.mp4', work / 'moved.mp4', 180, 320, 30, 0, 1.5,
                                         motion=[{'t': 0, 'scale': 1, 'x': 0, 'y': 0}, {'t': 1, 'scale': 2, 'x': 0, 'y': 0}])
            self.assertIn('180x320', subprocess.run([ffmpeg, '-i', str(work / 'moved.mp4')], capture_output=True, text=True).stderr)
            server._normalize_video_clip(work / 'src.mp4', work / 'slow.mp4', 180, 320, 30, 0, 1, playback_rate=0.5,
                                         smooth_slow_motion=True)
            frames = re.findall(r'frame=\s*(\d+)', subprocess.run([ffmpeg, '-i', str(work / 'slow.mp4'), '-f', 'null', '-'],
                                                                 capture_output=True, text=True).stderr)
            self.assertEqual(int(frames[-1]), 60)


class SoundTests(unittest.TestCase):
    def test_library_is_served(self):
        self.assertGreaterEqual(len(server.SFX_NAMES), 10)
        response = asyncio.run(server.sound_effect('whoosh.m4a'))
        self.assertTrue(str(response.path).endswith('whoosh.m4a'))
        with self.assertRaises(HTTPException):
            asyncio.run(server.sound_effect('../server.py'))

    def test_sound_effects_and_voice_cleanup_reach_the_mix(self):
        body = server.ExportIn(clean_voice=True, segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2}],
                               audio_items=[{'role': 'sfx', 'sfx': 'whoosh', 'start': 1.2, 'volume': 0.8},
                                            {'role': 'sfx', 'sfx': 'impact', 'start': 0.1}])
        run = asyncio.run(run_mocked_export(body, project()))
        kwargs = run.render.call_args.kwargs
        self.assertEqual([round(i['start'], 2) for i in kwargs['sfx_items']], [1.2, 0.1])
        self.assertTrue(kwargs['clean_voice'])
        run.remux.assert_not_called()
        bad = server.ExportIn(segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2}],
                              audio_items=[{'role': 'sfx', 'sfx': 'nope', 'start': 0}])
        with self.assertRaises(HTTPException):
            asyncio.run(run_mocked_export(bad, project()))

    def test_real_mix_with_effects_and_cleanup(self):
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=180x320:r=30:d=2',
                            '-f', 'lavfi', '-i', 'anoisesrc=d=2:a=0.05', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
                            '-c:a', 'aac', str(work / 'clip.mp4')], check=True)
            (work / 'clips.txt').write_text("file 'clip.mp4'\n")
            server._run_video_render(work / 'clips.txt', work / 'out.mp4', 180, 320, None, 30, 'original',
                                     sfx_items=[{'file': server.SFX_DIR / 'impact.m4a', 'start': 1.0, 'volume': 1.0}], clean_voice=True)
            levels = subprocess.run([ffmpeg, '-i', str(work / 'out.mp4'), '-af', 'astats=metadata=1:reset=0,ametadata=print:key=lavfi.astats.Overall.Peak_level',
                                     '-f', 'null', '-'], capture_output=True, text=True).stderr
            self.assertIn('Audio', subprocess.run([ffmpeg, '-i', str(work / 'out.mp4')], capture_output=True, text=True).stderr)
            peaks = [float(v) for v in re.findall(r'Peak_level=(-?[\d.]+)', levels)]
            self.assertGreater(max(peaks), -6, 'the impact is in the mix')


class ExtractAudioTests(unittest.TestCase):
    def test_clip_sound_reaches_the_mix_with_its_source_file(self):
        body = server.ExportIn(segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2, 'volume': 0}],
                               audio_items=[{'role': 'clip', 'shot_index': 0, 'start': 0.5, 'duration': 1.2, 'in_point': 0.3,
                                             'volume': 0.9, 'fade_out': 0.4}])
        run = asyncio.run(run_mocked_export(body, project()))
        sound = run.render.call_args.kwargs['sfx_items'][0]
        self.assertEqual((sound['shot_index'], sound['start'], sound['in_point'], sound['duration'], sound['fade_out']), (0, 0.5, 0.3, 1.2, 0.4))
        self.assertTrue(str(sound['file']))
        bad = server.ExportIn(segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2}],
                              audio_items=[{'role': 'clip', 'shot_index': 9, 'start': 0, 'duration': 1}])
        with self.assertRaises(HTTPException):
            asyncio.run(run_mocked_export(bad, project()))

    def test_real_mix_places_the_clip_sound(self):
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=180x320:r=30:d=2',
                            '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-t', '2', '-c:v', 'libx264',
                            '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(work / 'clip.mp4')], check=True)
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3:sample_rate=48000',
                            '-c:a', 'aac', str(work / 'take.m4a')], check=True)
            (work / 'clips.txt').write_text("file 'clip.mp4'\n")
            server._run_video_render(work / 'clips.txt', work / 'out.mp4', 180, 320, None, 30, 'original',
                                     sfx_items=[{'file': work / 'take.m4a', 'start': 1.0, 'volume': 1.0, 'in_point': 0.5, 'duration': 0.6}])
            def peak(start, length):
                text = subprocess.run([ffmpeg, '-ss', str(start), '-t', str(length), '-i', str(work / 'out.mp4'), '-af', 'volumedetect',
                                       '-f', 'null', '-'], capture_output=True, text=True).stderr
                return float(re.search(r'max_volume: (-?[\d.]+)', text).group(1))
            self.assertLess(peak(0.0, 0.9), -35, 'silent before the sound starts')
            self.assertGreater(peak(1.1, 0.4), -28, 'the clip sound plays at 1 s')
            self.assertLess(peak(1.75, 0.2), -35, 'and stops after 0.6 s')


class PreviewCopyTests(unittest.TestCase):
    def test_keys_and_real_preview(self):
        import render_preview
        self.assertEqual(render_preview.preview_key(0.5, False), 's0.5_v0')
        self.assertEqual(render_preview.preview_key(1, True), 's1_v1')
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=1', '-f', 'lavfi',
                            '-i', 'anoisesrc=d=1:a=0.05', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
                            str(work / 'src.mp4')], check=True)
            render_preview.build(ffmpeg, work / 'src.mp4', work / 'out.mp4', 0.5, True, server.VOICE_CLEANUP)
            info = subprocess.run([ffmpeg, '-i', str(work / 'out.mp4')], capture_output=True, text=True).stderr
            self.assertIn('60 fps', info)
            self.assertIn('540x960', info)
            self.assertIn('Audio', info)

    def test_endpoint_refuses_foreign_paths_and_empty_requests(self):
        with patch.object(server, 'fetch_project', AsyncMock(return_value=project())):
            for body in ({'video_storage_path': 'x/p/a.mp4', 'speed': 0.5}, {'video_storage_path': 'u/p/a.mp4'}):
                with self.subTest(body=body), self.assertRaises(HTTPException) as raised:
                    asyncio.run(server.clip_preview(server.ClipPreviewIn(project_id='p', **body), user={'id': 'u'}))
                self.assertEqual(raised.exception.status_code, 400)


class ScanDedupeTests(unittest.TestCase):
    def test_near_duplicate_scan_items_are_merged(self):
        key = next(k for k in server.SCAN_LIST_LIMITS if k not in server.SCAN_ITEM_FIELDS)
        data = {k: [] for k in server.SCAN_LIST_LIMITS}
        data[key] = ['wall-mounted wooden shelf', 'framed photo and small decor', 'person in brown hoodie',
                     'person in brown hoodie and glasses', 'wooden wall shelf', 'framed photo', 'laptop']
        self.assertEqual(server.normalize_scan(data)[key],
                         ['wall-mounted wooden shelf', 'framed photo and small decor', 'person in brown hoodie', 'laptop'])


class EffectRenderTests(unittest.TestCase):
    def test_zoom_back_out_and_fades_render(self):
        """A move that zooms back out used to stall FFmpeg 6 (crop size growing); effects fade to black."""
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=white:s=180x320:r=30:d=2',
                            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(work / 'src.mp4')], check=True)
            server._normalize_video_clip(work / 'src.mp4', work / 'out.mp4', 180, 320, 30, 0, 2.0, fade_in=0.5, fade_out=0.5,
                                         motion=[{'t': 0, 'scale': 1.35, 'x': 0, 'y': 0}, {'t': 0.25, 'scale': 1, 'x': 0, 'y': 0}])

            def luma(at):
                out = subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-ss', str(at), '-i', str(work / 'out.mp4'), '-frames:v', '1',
                                      '-vf', 'scale=1:1,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
                return out[0]
            self.assertLess(luma(0.0), 20)
            self.assertTrue(100 < luma(0.25) < 160)
            self.assertGreater(luma(1.0), 245)
            self.assertLess(luma(1.9), 80)


class EffectFxTests(unittest.TestCase):
    def test_app_and_export_share_the_effect_data(self):
        import json
        import re as _re
        import render_effects
        ts = (Path(__file__).resolve().parents[2] / 'frontend/src/editor/effectsData.ts').read_text()
        data = json.loads(_re.search(r'EFFECT_DATA = (\[.*\]) as const', ts, _re.S).group(1))
        self.assertEqual({e['id']: e for e in data}, render_effects.EFFECTS)

    def test_fx_values_match_the_app(self):
        import render_effects as fx
        # The same numbers are asserted in frontend/tests/editorPart2.test.mjs (fxAt).
        state = fx.fx_at({'id': 'flash_in', 'duration': 0.5}, 0.25, 3)
        self.assertAlmostEqual(state['bright'], 2.5, places=6)
        self.assertAlmostEqual(fx.fx_at({'id': 'blur_out', 'duration': 1}, 2.5, 3)['blur'], 1.5, places=6)
        self.assertAlmostEqual(fx.fx_at({'id': 'spin_in', 'duration': 0.6}, 0.15, 3)['rotate'], -30 + 30 * 0.15625, places=6)
        self.assertEqual(fx.fx_at({'id': 'bw_pulse'}, 0.6, 3)['gray'], 1)
        self.assertIsNone(fx.clean({'id': 'nope'}))

    def test_flash_bw_blur_spin_render(self):
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=180x320:r=30:d=2',
                            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(work / 'src.mp4')], check=True)

            def pixel(name, at, fmt='gray'):
                return subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-ss', str(at), '-i', str(work / name), '-frames:v', '1',
                                       '-vf', f'scale=1:1,format={fmt}', '-f', 'rawvideo', '-'], capture_output=True).stdout

            subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x606060:s=180x320:r=30:d=2',
                            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(work / 'grey.mp4')], check=True)
            for effect in ('flash_in', 'bw_fade_in', 'blur_in', 'spin_in'):
                source = 'grey.mp4' if effect == 'flash_in' else 'src.mp4'
                server._normalize_video_clip(work / source, work / f'{effect}.mp4', 180, 320, 30, 0, 2.0,
                                             effect={'id': effect, 'duration': 0.6})
            self.assertGreater(pixel('flash_in.mp4', 0.0)[0], 240, 'starts near white')
            self.assertLess(pixel('flash_in.mp4', 1.0)[0], 110, 'back to the clip after the flash')
            r, g, b = pixel('bw_fade_in.mp4', 0.0, 'rgb24')
            self.assertLess(max(abs(r - g), abs(g - b)), 6, 'starts black & white')
            self.assertEqual(len(pixel('blur_in.mp4', 1.0)), 1)
            self.assertEqual(len(pixel('spin_in.mp4', 1.0)), 1)

    def test_every_style_exports(self):
        import render_effects
        ffmpeg = server._ffmpeg_executable()
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=180x320:r=30:d=1',
                            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(work / 'src.mp4')], check=True)
            for style in sorted(render_effects.STYLES):
                with self.subTest(style=style):
                    server._normalize_video_clip(work / 'src.mp4', work / f'{style}.mp4', 180, 320, 30, 0, 1.0,
                                                 effect={'id': f'style_{style}'})
                    probe = subprocess.run([ffmpeg, '-i', str(work / f'{style}.mp4')], capture_output=True, text=True).stderr
                    self.assertIn('180x320', probe)


class FontLibraryTests(unittest.TestCase):
    def test_app_fonts_and_export_fonts_match(self):
        import re as _re
        import render_text
        ts = (Path(__file__).resolve().parents[2] / 'frontend/src/editor/fonts.ts').read_text()
        app = dict(_re.findall(r"id: '([a-z0-9-]+)', label: '[^']+', renderFamily: '([^']+)'", ts))
        self.assertGreaterEqual(len(app), 33)
        self.assertEqual(set(app), set(render_text.FONTS))
        for font_id, family in app.items():
            with self.subTest(font=font_id):
                # The export names the file's own family, e.g. 'Manrope ExtraBold' for the app's 'Manrope'.
                self.assertTrue(render_text.FONTS[font_id][0].startswith(family), render_text.FONTS[font_id][0])
                self.assertTrue((render_text.FONT_DIR / render_text.FONTS[font_id][1]).exists())
                self.assertTrue(render_text.font_metrics(font_id))
        assets = (Path(__file__).resolve().parents[2] / 'frontend/src/editor/fontAssets.ts').read_text()
        for stem in _re.findall(r"expoFamily: \{ \d+: '([A-Za-z0-9_]+)' \}", ts):
            self.assertIn(f"{stem}: require(", assets)


class ExactTextTests(unittest.TestCase):
    def test_exact_size_and_colour_reach_the_subtitles(self):
        import render_text
        styles, size, _ = render_text._style('T', 1080, 1920, 'anton', 'large', 'white', 'title', 'none', 12, '#FF4FD8')
        self.assertAlmostEqual(size, 1080 * 0.12)
        self.assertIn('&H00D84FFF', styles[0])  # BGR
        styles, size, _ = render_text._style('T', 1080, 1920, 'anton', 'large', 'white', 'title', 'none')
        self.assertAlmostEqual(size, 1080 * render_text.TITLE_SCALE['large'])
        self.assertTrue(render_text.is_dark_hex('#111111'))
        self.assertFalse(render_text.is_dark_hex('#FFB000'))
        self.assertIsNone(render_text.hex_bgr('pink'))

    def test_export_keeps_exact_text_fields(self):
        body = server.ExportIn(segments=[{'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2}],
                               text_items=[{'text': 'Groovy', 'start': 0, 'duration': 1.5, 'font': 'shrikhand', 'size': 'large',
                                            'color': 'gold', 'size_pct': 11, 'color_hex': '#ffb000'}])
        run = asyncio.run(run_mocked_export(body, project()))
        item = run.render.call_args.kwargs['text_items'][0]
        self.assertEqual((item['size_pct'], item['color_hex'], item['font']), (11.0, '#FFB000', 'shrikhand'))


class TextOpacityTests(unittest.TestCase):
    def test_opacity_fades_letters_box_and_shadow(self):
        import render_text
        self.assertEqual(render_text.fade_alpha('00', 0.5), '7F')
        self.assertEqual(render_text.fade_alpha('61', 1.0), '61')
        self.assertEqual(render_text.fade_alpha('00', 0.0), 'FF')
        box = render_text._style('T', 1080, 1920, 'inter', 'medium', 'white', 'title', 'box', None, None, 0.5)[0][0]
        self.assertIn('&H7FFFFFFF', box)
        shadow = render_text._style('T', 1080, 1920, 'inter', 'medium', 'white', 'title', 'shadow', None, None, 0.5)[0][0]
        self.assertIn('&HAC000000', shadow)  # 65% shadow at half opacity


@unittest.skipUnless(shutil.which('ffmpeg'), 'needs FFmpeg')
class FreezeFrameExportTests(unittest.TestCase):
    def test_freeze_holds_one_frame_for_its_length_and_is_silent(self):
        ffmpeg = shutil.which('ffmpeg')
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            source = work / 'moving.mp4'
            # A clip that changes every frame (moving test pattern) with a tone.
            subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x568:rate=30:duration=3',
                            '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-shortest',
                            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(source)], check=True)
            out = work / 'freeze.mp4'
            server._normalize_video_clip(source, out, 180, 320, 30, 1.0, 2.5, freeze=True)
            self.assertEqual(frame_count(ffmpeg, out), 45)  # 1.5 s at 30 fps
            frames = subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-i', str(out), '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
                                    check=True, capture_output=True).stdout
            size = 180 * 320
            first, last = frames[:size], frames[-size:]
            diff = sum(abs(a - b) for a, b in zip(first[::97], last[::97])) / len(first[::97])
            self.assertLess(diff, 2.0, 'the picture does not move')
            volume = subprocess.run([ffmpeg, '-nostdin', '-i', str(out), '-af', 'volumedetect', '-f', 'null', '-'],
                                    capture_output=True, text=True).stderr
            peak = float(re.search(r'max_volume: (-?[\d.]+) dB', volume).group(1))
            self.assertLess(peak, -35, 'no sound (the source has a loud tone)')  # silence here = a tiny AAC DC offset


@unittest.skipUnless(shutil.which('ffmpeg'), 'needs FFmpeg')
class ReverseExportTests(unittest.TestCase):
    def test_reverse_plays_the_used_part_backwards(self):
        import render_preview
        ffmpeg = shutil.which('ffmpeg')
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            source = work / 'moving.mp4'
            subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=180x320:rate=30:duration=3.4',
                            '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.4', '-shortest',
                            '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(source)], check=True)

            def frame(video, at):
                return subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-ss', f'{at:.4f}', '-i', str(video), '-frames:v', '1',
                                       '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], check=True, capture_output=True).stdout

            def diff(a, b):
                return sum(abs(x - y) for x, y in zip(a[::53], b[::53])) / len(a[::53])

            out = work / 'reversed.mp4'
            server._normalize_video_clip(source, out, 180, 320, 30, 0.5, 3.0, reverse=True)
            self.assertEqual(frame_count(ffmpeg, out), 75)  # 2.5 s
            # The first frame shown is the source's last used frame, the last one its first.
            self.assertLess(diff(frame(out, 0), frame(source, 2.9667)), 6)
            self.assertLess(diff(frame(out, 2.4), frame(source, 0.5667)), 6)  # frame 72 of 75
            self.assertGreater(diff(frame(out, 0), frame(source, 0.5)), 6, 'not just the forward clip')
            self.assertEqual(render_preview.preview_key(None, False, True), 's1_v0_r1')


@unittest.skipUnless(shutil.which('ffmpeg'), 'needs FFmpeg')
class FontResolutionTests(unittest.TestCase):
    def test_libass_draws_every_font_with_its_own_file(self):
        """A wrong family name makes libass fall back to Inter without any error."""
        import render_text
        try:
            from fontTools.ttLib import TTFont
        except ImportError:
            self.skipTest('needs fontTools')
        with tempfile.TemporaryDirectory() as folder:
            for font_id, (family, file_name, _bold) in render_text.FONTS.items():
                with self.subTest(font=font_id):
                    names = TTFont(render_text.FONT_DIR / file_name)['name']
                    postscript = names.getDebugName(6)
                    ass = Path(folder) / f'{font_id}.ass'
                    render_text.write_text_items(ass, 360, 640, [{'kind': 'title', 'text': 'Hello', 'start': 0, 'end': 1, 'font': font_id,
                                                                  'x': 50, 'y': 50, 'animation': 'none', 'effect': 'none'}])
                    log = subprocess.run(['ffmpeg', '-nostdin', '-v', 'verbose', '-f', 'lavfi', '-i', 'color=c=black:s=360x640:d=0.1', '-vf',
                                          f"ass={ass}:fontsdir={render_text.FONT_DIR}", '-frames:v', '1', '-f', 'null', '-'],
                                         capture_output=True, text=True).stderr
                    chosen = [line.split('-> ')[-1] for line in log.splitlines() if 'fontselect' in line]
                    self.assertTrue(chosen and chosen[0].startswith(postscript), f'{family} drew with {chosen[:1]}')
