"""Pro transitions: the preview's WebGL shaders and the export's NumPy code draw the same frames.

Renders every shader in headless Chrome (SwiftShader) and compares it with render_fx.
Skips where Node, Playwright or Chrome is not installed.
"""
import base64
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import render_fx
import render_transitions

FRONTEND = Path(__file__).resolve().parents[2] / 'frontend'
CHROME = shutil.which('google-chrome') or shutil.which('chromium')
JS = """async ([S, ua, ub, W, H, glitch]) => {
  const load = (u) => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = u; });
  const [ia, ib] = [await load(ua), await load(ub)];
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const gl = c.getContext('webgl', { preserveDrawingBuffer: true });
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
  const tex = [ia, ib].map((img, u) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); return t; });
  const sh = (k, s) => { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const out = {};
  for (const [name, src] of Object.entries(S.f)) {
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, S.v)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, src)); gl.linkProgram(prog); gl.useProgram(prog);
    const at = (n) => gl.getUniformLocation(prog, n);
    out[name] = {};
    for (const p of [0.3, 0.5, 0.7]) {
      gl.uniform1i(at('uA'), 0); gl.uniform1i(at('uB'), 1); gl.uniform2f(at('uFitA'), 1, 1); gl.uniform2f(at('uFitB'), 1, 1);
      gl.uniform1f(at('p'), p); gl.uniform1f(at('asp'), W / H); gl.uniform1f(at('H'), H);
      const g = glitch[String(p)]; gl.uniform1fv(at('uOff[0]'), new Float32Array(g.offsets)); gl.uniform1fv(at('uShow[0]'), new Float32Array(g.showB));
      const loc = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.viewport(0, 0, W, H); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      out[name][p] = c.toDataURL('image/png');
    }
  }
  return out;
}"""


def shaders(names='GL_TYPES'):
    script = (f"import {{ {names}, fragmentShader, VERTEX_SHADER }} from './src/editor/glTransitions.ts';"
              f"console.log(JSON.stringify({{ v: VERTEX_SHADER, f: Object.fromEntries({names}.map(t => [t, fragmentShader(t)])) }}));")
    out = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', script],
                         cwd=FRONTEND, capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def frames(width, height):
    a = np.zeros((height, width, 3), np.uint8)
    yy, xx = np.mgrid[0:height, 0:width]
    a[..., 0] = (xx * 255 // width).astype(np.uint8)
    a[..., 1] = ((yy // 20) % 2 * 200).astype(np.uint8)
    a[..., 2] = 90
    b = np.zeros_like(a)
    b[..., 0] = 40
    b[..., 1] = (yy * 255 // height).astype(np.uint8)
    b[..., 2] = ((xx // 15 + yy // 15) % 2 * 230).astype(np.uint8)
    return a, b


class Parity(unittest.TestCase):
    def test_types_match(self):
        self.assertEqual(render_fx.TYPES, render_transitions.PRO_TYPES)

    def test_every_effect_starts_on_a_and_ends_on_b(self):
        a, b = frames(90, 160)
        for kind in render_fx.TYPES:
            with self.subTest(kind=kind):
                self.assertLess(np.abs(render_fx.composite(kind, a, b, 0.0).astype(int) - a).mean(), 2)
                self.assertLess(np.abs(render_fx.composite(kind, a, b, 1.0).astype(int) - b).mean(), 2)

    @unittest.skipUnless(CHROME and shutil.which('node'), 'needs Chrome and Node')
    def test_preview_shaders_draw_what_the_export_draws(self):
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            self.skipTest('needs Playwright')
        W, H = 180, 320
        a, b = frames(W, H)
        url = lambda img: 'data:image/png;base64,' + base64.b64encode(cv2.imencode('.png', cv2.cvtColor(img, cv2.COLOR_RGB2BGR))[1]).decode()
        glitch = {str(p): render_fx.glitch_bands(p) for p in (0.3, 0.5, 0.7)}
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            page = browser.new_page()
            page.goto('about:blank')
            rendered = page.evaluate(JS, [shaders(), url(a), url(b), W, H, glitch])
            browser.close()
        for kind in render_fx.TYPES:
            for p in (0.3, 0.5, 0.7):
                raw = base64.b64decode(rendered[kind][str(p)].split(',', 1)[1])
                gpu = cv2.cvtColor(cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB).astype(int)
                diff = np.abs(gpu - render_fx.composite(kind, a, b, p).astype(int))
                # The blur effects are drawn at half size in the export (they are blurred anyway).
                loose = kind in ('zoom_blur', 'whip_blur', 'spin_blur')
                with self.subTest(kind=kind, p=p):
                    self.assertLess(diff.mean(), 9 if loose else 3)
                    self.assertLess((diff.max(axis=2) > 40).mean(), 0.15 if loose else 0.02)


    @unittest.skipUnless(shutil.which('node') and (FRONTEND / 'node_modules/canvaskit-wasm').exists(), 'needs Node and canvaskit-wasm')
    def test_native_skia_shaders_draw_what_the_export_draws(self):
        """The native app's Skia preview (the same shaders as SkSL, drawn by CanvasKit) vs the export."""
        import tempfile
        W, H = 180, 320
        a, b = frames(W, H)
        ps = (0.3, 0.5, 0.7)
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            for name, img in (('a', a), ('b', b)):
                rgba = np.dstack([img, np.full((H, W), 255, np.uint8)])
                (work / f'{name}.rgba').write_bytes(rgba.tobytes())
            job = {'types': list(render_fx.TYPES), 'a': str(work / 'a.rgba'), 'b': str(work / 'b.rgba'), 'W': W, 'H': H, 'ps': ps,
                   'glitch': {str(p): render_fx.glitch_bands(p) for p in ps}, 'out': str(work / 'out.json')}
            (work / 'job.json').write_text(json.dumps(job))
            subprocess.run(['node', '--experimental-strip-types', '--no-warnings', 'tests/tools/skslRender.mjs', str(work / 'job.json')],
                           cwd=FRONTEND, check=True, capture_output=True, timeout=600)
            rendered = json.loads((work / 'out.json').read_text())
        for kind in render_fx.TYPES:
            for p in ps:
                skia = np.frombuffer(base64.b64decode(rendered[kind][str(p)]), np.uint8).reshape(H, W, 4)[..., :3].astype(int)
                diff = np.abs(skia - render_fx.composite(kind, a, b, p).astype(int))
                loose = kind in ('zoom_blur', 'whip_blur', 'spin_blur')
                with self.subTest(kind=kind, p=p):
                    self.assertLess(diff.mean(), 9 if loose else 3)
                    self.assertLess((diff.max(axis=2) > 40).mean(), 0.15 if loose else 0.02)

    @unittest.skipUnless(CHROME and shutil.which('node'), 'needs Chrome and Node')
    def test_clip_styles_match_ffmpeg(self):
        """Effects → Styles: the preview shader and the export's FFmpeg filters draw the same picture."""
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            self.skipTest('needs Playwright')
        import os
        import tempfile
        import render_effects
        W, H = 180, 320
        a, _b = frames(W, H)
        url = lambda img: 'data:image/png;base64,' + base64.b64encode(cv2.imencode('.png', cv2.cvtColor(img, cv2.COLOR_RGB2BGR))[1]).decode()
        glitch = {str(p): render_fx.glitch_bands(p) for p in (0.3, 0.5, 0.7)}
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            page = browser.new_page()
            page.goto('about:blank')
            rendered = page.evaluate(JS, [shaders('GL_STYLE_TYPES'), url(a), url(a), W, H, glitch])
            browser.close()
        with tempfile.TemporaryDirectory() as folder:
            source = os.path.join(folder, 'a.png')
            cv2.imwrite(source, cv2.cvtColor(a, cv2.COLOR_RGB2BGR))
            for style in sorted(render_effects.STYLES):
                raw = base64.b64decode(rendered[f'style_{style}']['0.5'].split(',', 1)[1])
                gpu = cv2.cvtColor(cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB).astype(int)
                out = os.path.join(folder, f'{style}.png')
                subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-i', source, '-vf',
                                'format=rgb24,' + render_effects.style_filter(style, W, H) + ',format=rgb24', '-frames:v', '1', out], check=True)
                export = cv2.cvtColor(cv2.imread(out), cv2.COLOR_BGR2RGB).astype(int)
                diff = np.abs(gpu - export)
                noisy = style in ('grain', 'vhs')  # random grain differs pixel by pixel, not on average
                with self.subTest(style=style):
                    self.assertEqual(gpu.shape, export.shape)
                    self.assertLess(diff.mean(), 14 if noisy else 3)
                    if not noisy:
                        # Pixelate: FFmpeg's nearest pixel inside a block can sit one pixel off the
                        # shader's block centre, which shows only on sharp stripes.
                        self.assertLess((diff.max(axis=2) > 40).mean(), 0.06 if style == 'pixelate' else 0.03)


    @unittest.skipUnless(CHROME and shutil.which('node'), 'needs Chrome and Node')
    def test_adjust_grade_matches_ffmpeg(self):
        """Adjust → tint, highlights, shadows, vignette, sharpen: the shader vs FFmpeg's twins."""
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            self.skipTest('needs Playwright')
        import os
        import tempfile
        import render_filters
        W, H = 180, 320
        a, _b = frames(W, H)
        url = 'data:image/png;base64,' + base64.b64encode(cv2.imencode('.png', cv2.cvtColor(a, cv2.COLOR_RGB2BGR))[1]).decode()
        cases = {
            'tint': {'tint': 60}, 'cool_tint': {'tint': -50}, 'highlights': {'highlights': -60}, 'shadows': {'shadows': 70},
            'vignette': {'vignette': 80}, 'mix': {'tint': 30, 'shadows': 40, 'highlights': 30, 'vignette': 50},
            'sharpen': {'sharpen': 60},
            'hsl_blue': {'hsl': {'blue': [0, -100, 0]}},
            'hsl_mix': {'hsl': {'red': [40, 30, -20], 'green': [-30, 0, 40], 'purple': [20, 50, 10]}},
            'hsl_and_grade': {'hsl': {'yellow': [-25, 60, 0]}, 'tint': 20, 'vignette': 40},
            'wheels': {'wheels': {'shadows': [200, 80], 'midtones': [320, 40], 'highlights': [35, 70]}},
            'wheels_hsl': {'wheels': {'shadows': [180, 60]}, 'hsl': {'orange': [10, 40, 0]}, 'shadows': 30},
            'curves_s': {'curves': {'rgb': [-60, 0, 60]}},
            'curves_mix': {'curves': {'rgb': [30, 20, -20], 'red': [0, 40, 0], 'blue': [80, -30, -50]}, 'wheels': {'highlights': [35, 50]}},
        }
        grades = {name: render_filters.grade_values(adj) for name, adj in cases.items()}
        hsls = {name: render_filters.hsl_values(adj.get('hsl')) or [0] * 24 for name, adj in cases.items()}
        wheels = {name: render_filters.wheel_values(adj.get('wheels')) or [0] * 6 for name, adj in cases.items()}
        curves = {name: render_filters.curve_values(adj.get('curves')) or [0] * 12 for name, adj in cases.items()}
        js = JS.replace("for (const p of [0.3, 0.5, 0.7]) {", "for (const p of [0.5]) {").replace(
            "gl.uniform1f(at('H'), H);",
            "gl.uniform1f(at('H'), H); const gv = window.__grade || [0,0,0,0,0]; gl.uniform4f(at('uGrade'), gv[0], gv[1], gv[2], gv[3]); gl.uniform1f(at('uSharp'), gv[4]); gl.uniform1fv(at('uHsl[0]'), new Float32Array(window.__hsl || new Array(24).fill(0))); gl.uniform1fv(at('uWheels[0]'), new Float32Array(window.__wheels || new Array(6).fill(0))); gl.uniform1fv(at('uCurves[0]'), new Float32Array(window.__curves || new Array(12).fill(0)));")
        source = shaders('GL_STYLE_TYPES')
        none = {'v': source['v'], 'f': {'style_none': source['f']['style_none']}}
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            page = browser.new_page()
            page.goto('about:blank')
            rendered = {}
            glitch = {'0.5': render_fx.glitch_bands(0.5)}
            for name, values in grades.items():
                page.evaluate(f'window.__grade = {json.dumps(values)}; window.__hsl = {json.dumps(hsls[name])}; window.__wheels = {json.dumps(wheels[name])}; window.__curves = {json.dumps(curves[name])}')
                rendered[name] = page.evaluate(js, [none, url, url, W, H, glitch])['style_none']['0.5']
            browser.close()
        with tempfile.TemporaryDirectory() as folder:
            image = os.path.join(folder, 'a.png')
            cv2.imwrite(image, cv2.cvtColor(a, cv2.COLOR_RGB2BGR))
            for name, adj in cases.items():
                raw = base64.b64decode(rendered[name].split(',', 1)[1])
                gpu = cv2.cvtColor(cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB).astype(int)
                out = os.path.join(folder, f'{name}.png')
                graph = 'format=rgb24,' + render_filters.grade_filter(adj, W, H, os.path.join(folder, f'{name}.mask.png')) + ',format=rgb24'
                subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-i', image, '-filter_complex', graph, '-frames:v', '1', out], check=True)
                export = cv2.cvtColor(cv2.imread(out), cv2.COLOR_BGR2RGB).astype(int)
                diff = np.abs(gpu - export)
                with self.subTest(adjust=name):
                    # Sharpen: FFmpeg's unsharp kernel differs a little from the shader's.
                    self.assertLess(diff.mean(), 6 if name == 'sharpen' else 2.5)


if __name__ == '__main__':
    unittest.main()
