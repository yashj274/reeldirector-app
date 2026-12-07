"""Editor part 2: transitions, filter strength, text styles and animations, audio fades.

The preview draws these in the app (frontend/src/editor/*.ts); these tests check the
export follows the same numbers, and render real frames where the result is visual.
"""
import asyncio
import re
import subprocess
import sys
import tempfile
import unittest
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
        self.assertEqual(ts_number('transitions.ts', 'ZOOM_AMOUNT'), render_transitions.ZOOM_AMOUNT)
        self.assertEqual(ts_number('transitions.ts', 'WHIP_BLUR'), render_transitions.WHIP_BLUR)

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
    def test_halves_are_shared_by_both_clips_and_limited_by_the_shorter_one(self):
        plan = render_transitions.clip_transitions(
            [2.0, 0.6, 3.0], [None, {'type': 'fade', 'duration': 1.0}, {'type': 'slide', 'duration': 0.5}])
        self.assertEqual(plan[0], {'in': None, 'out': {'type': 'fade', 'half': 0.3}})
        self.assertEqual(plan[1], {'in': {'type': 'fade', 'half': 0.3}, 'out': {'type': 'slide', 'half': 0.25}})
        self.assertEqual(plan[2], {'in': {'type': 'slide', 'half': 0.25}, 'out': None})

    def test_segments_carry_transitions_strength_and_look_to_each_clip(self):
        body = server.ExportIn(look_intensity=0.4, editing_style='warm', segments=[
            {'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2, 'filter_preset': 'mono', 'filter_intensity': 0.5},
            {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 4, 'playback_rate': 2,
             'transition_in': {'type': 'zoom', 'duration': 0.8}},
        ])
        run = asyncio.run(run_mocked_export(body, project()))
        first, second = (call.kwargs for call in run.normalize.call_args_list)
        self.assertEqual(first['filter_intensity'], 0.5)
        self.assertEqual(first['look_intensity'], 0.4)
        self.assertEqual(first['transition'], {'in': None, 'out': {'type': 'zoom', 'half': 0.4}})
        self.assertEqual(second['transition'], {'in': {'type': 'zoom', 'half': 0.4}, 'out': None})

    def test_bad_transitions_and_strengths_are_refused(self):
        for segment in ({'transition_in': {'type': 'spin', 'duration': 0.5}},
                        {'transition_in': {'type': 'fade', 'duration': 9}},
                        {'filter_intensity': 1.5}):
            body = server.ExportIn(segments=[
                {'shot_index': 0, 'trim_start_seconds': 0, 'trim_end_seconds': 2},
                {'shot_index': 1, 'trim_start_seconds': 0, 'trim_end_seconds': 2, **segment}])
            with self.subTest(segment=segment), self.assertRaises(HTTPException) as raised:
                asyncio.run(run_mocked_export(body, project()))
            self.assertEqual(raised.exception.status_code, 400)

    def test_filter_strings(self):
        both = {'in': {'type': 'whip', 'half': 0.15}, 'out': {'type': 'fade', 'half': 0.3}}
        graph = render_transitions.video_filter(both, 2.0, 720, 1280, 30)
        self.assertIn("pad=2160:1280:720:0:black,crop=720:1280:x='720-720*(pow(1-clip(t/0.1500,0,1),2))'", graph)
        self.assertIn("gblur=sigma=8.64:enable='lt(t,0.1500)'", graph)
        self.assertIn('fade=t=out:st=1.7000:d=0.3000', graph)
        self.assertEqual(render_transitions.video_filter({'in': None, 'out': None}, 2.0, 720, 1280, 30), '')


def mean_luma(ffmpeg, video, at, crop=None):
    """Average brightness (0-255) of one frame, optionally of a crop 'w:h:x:y'."""
    graph = f"{'crop=' + crop + ',' if crop else ''}scale=1:1:flags=area,format=gray"
    raw = subprocess.run([ffmpeg, '-v', 'error', '-ss', f'{at:.3f}', '-i', str(video), '-frames:v', '1',
                          '-vf', graph, '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    return raw[0]


class RealTransitionRenderTests(unittest.TestCase):
    """Render with FFmpeg and compare frames with the preview's formulas."""

    @classmethod
    def setUpClass(cls):
        cls.ffmpeg = server._ffmpeg_executable()
        cls.folder = tempfile.TemporaryDirectory()
        cls.source = Path(cls.folder.name) / 'grey.mp4'
        # Flat grey with a white right half, so the slide's position is measurable.
        subprocess.run([cls.ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=360x640:r=30:d=3',
                        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-filter_complex',
                        '[0:v]drawbox=x=180:y=0:w=180:h=640:color=white:t=fill[v]', '-map', '[v]', '-map', '1:a',
                        '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(cls.source)], check=True)

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    def render(self, transition, name):
        output = Path(self.folder.name) / name
        server._normalize_video_clip(self.source, output, 360, 640, 30, 0, 2, transition=transition)
        return output

    def test_fade_follows_the_preview_curve(self):
        video = self.render({'in': {'type': 'fade', 'half': 0.5}, 'out': {'type': 'fade', 'half': 0.5}}, 'fade.mp4')
        full = mean_luma(self.ffmpeg, video, 1.0)
        self.assertLess(mean_luma(self.ffmpeg, video, 0.0), 8)
        # Preview opacity at 0.25 s into a 0.5 s fade-in is 0.5 (linear).
        self.assertAlmostEqual(mean_luma(self.ffmpeg, video, 0.25) / full, 0.5, delta=0.1)
        self.assertAlmostEqual(mean_luma(self.ffmpeg, video, 1.75) / full, 0.5, delta=0.1)

    def test_slide_moves_the_frame_as_the_preview_does(self):
        video = self.render({'in': {'type': 'slide', 'half': 0.5}, 'out': None}, 'slide.mp4')
        # Preview: dx = (1 - p)^2 of the width. At p = 0.5 the clip's left edge is 25% in,
        # so the left quarter of the frame is black and the next quarter shows the grey half.
        frame_time = 0.5 * 0.5
        self.assertLess(mean_luma(self.ffmpeg, video, frame_time, '80:640:0:0'), 10)
        self.assertGreater(mean_luma(self.ffmpeg, video, frame_time, '60:640:100:0'), 90)
        self.assertGreater(mean_luma(self.ffmpeg, video, 1.0, '80:640:0:0'), 90)

    def test_zoom_scales_about_the_centre_as_the_preview_does(self):
        source = Path(self.folder.name) / 'left.mp4'
        subprocess.run([self.ffmpeg, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=360x640:r=30:d=3',
                        '-vf', 'drawbox=x=0:y=0:w=90:h=640:color=white:t=fill', '-t', '3', '-c:v', 'libx264',
                        '-pix_fmt', 'yuv420p', str(source)], check=True)
        output = Path(self.folder.name) / 'zoom.mp4'
        server._normalize_video_clip(source, output, 360, 640, 30, 0, 2,
                                     transition={'in': None, 'out': {'type': 'zoom', 'half': 0.5}})
        # Preview scale at the last frame (t = 59/30): 1 + 0.4 * p^2 with p = 0.93, about 1.35, so
        # the white quarter's edge (x = 90) moves to 180 - 90 * 1.35 = 59 px: column 64-76 turns grey.
        self.assertGreater(mean_luma(self.ffmpeg, output, 1.0, '12:640:64:0'), 200)
        self.assertLess(mean_luma(self.ffmpeg, output, 1.95, '12:640:64:0'), 160)
        self.assertGreater(mean_luma(self.ffmpeg, output, 1.95, '12:640:40:0'), 200)

    def test_whip_blurs_while_it_slides(self):
        whip = self.render({'in': {'type': 'whip', 'half': 0.3}, 'out': None}, 'whip.mp4')
        # The hard grey/white edge is smeared during the whip and sharp afterwards.
        sharp = mean_luma(self.ffmpeg, whip, 1.0, '4:640:176:0')
        self.assertLess(abs(sharp - 128), 40)
        self.assertGreater(whip.stat().st_size, 0)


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
