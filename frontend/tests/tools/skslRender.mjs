// Renders shaders with CanvasKit (Skia's CPU raster) the way the native Skia preview will:
// node --experimental-strip-types tests/tools/skslRender.mjs <job.json>
// job: { types, a, b (raw RGBA files), W, H, ps, glitch: {p: {offsets, showB}}, out }
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { skslShader } from '../../src/editor/glTransitions.ts';

const require = createRequire(import.meta.url);
const job = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const CK = await require('canvaskit-wasm')();
const { W, H } = job;
const image = (file) => CK.MakeImage({ width: W, height: H, alphaType: CK.AlphaType.Unpremul, colorType: CK.ColorType.RGBA_8888, colorSpace: CK.ColorSpace.SRGB },
  readFileSync(file), W * 4);
const [ia, ib] = [image(job.a), image(job.b)];
const surface = CK.MakeSurface(W, H);
const results = {};
for (const type of job.types) {
  const effect = CK.RuntimeEffect.Make(skslShader(type));
  results[type] = {};
  for (const p of job.ps) {
    const g = job.glitch[String(p)];
    const named = { uImgA: [W, H], uImgB: [W, H], uSize: [W, H], uRotA: [0], uRotB: [0], uFitA: [1, 1], uFitB: [1, 1], uMotA: [0, 0, 0], uMotB: [0, 0, 0],
      p: [p], asp: [W / H], H: [H], uOff: g.offsets, uShow: g.showB, uGrade: [0, 0, 0, 0], uSharp: [0],
      uHsl: new Array(24).fill(0), uWheels: new Array(6).fill(0), uCurves: new Array(12).fill(0) };
    const uniforms = [];
    for (let i = 0; i < effect.getUniformCount(); i += 1) {
      const name = effect.getUniformName(i).replace(/\[0\]$/, '');
      const info = effect.getUniform(i);
      const want = info.columns * info.rows;
      const values = named[name];
      if (!values) throw new Error(`no value for uniform ${name}`);
      for (let k = 0; k < want; k += 1) uniforms.push(values[k] ?? 0);
    }
    const sampling = [CK.TileMode.Clamp, CK.TileMode.Clamp, CK.FilterMode.Linear, CK.MipmapMode.None];
    const shader = effect.makeShaderWithChildren(uniforms, [ia.makeShaderOptions(...sampling), ib.makeShaderOptions(...sampling)]);
    const paint = new CK.Paint();
    paint.setShader(shader);
    const canvas = surface.getCanvas();
    canvas.drawRect(CK.LTRBRect(0, 0, W, H), paint);
    const pixels = canvas.readPixels(0, 0, { width: W, height: H, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB });
    results[type][p] = Buffer.from(pixels).toString('base64');
    shader.delete(); paint.delete();
  }
  effect.delete();
}
writeFileSync(job.out, JSON.stringify(results));
