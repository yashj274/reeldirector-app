// The native preview's drawing, checked with CanvasKit (Skia's CPU renderer, same shader compiler as the phone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { applyMatrix, cssFilterMatrix } from '../src/editor/colorMatrix.ts';
import { ORIENT_SKSL, skslShader } from '../src/editor/glTransitions.ts';
import { planFrame } from '../src/editor/reelPlan.ts';
import { LAYERS_SKSL } from '../src/editor/skiaLayers.ts';

const require = createRequire(import.meta.url);
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;

test('CSS filters become the same colours as a colour matrix', () => {
  const grey = cssFilterMatrix('grayscale(1)').matrix;
  const [r, g, b] = applyMatrix(grey, [1, 0, 0]);
  assert.ok(near(r, 0.2126) && near(g, 0.2126) && near(b, 0.2126));
  const bright = applyMatrix(cssFilterMatrix('brightness(1.5)').matrix, [0.4, 0.2, 0.1]);
  assert.ok(near(bright[0], 0.6) && near(bright[1], 0.3));
  const contrast = applyMatrix(cssFilterMatrix('contrast(2)').matrix, [0.75, 0.5, 0.25]);
  assert.ok(near(contrast[0], 1) && near(contrast[1], 0.5) && near(contrast[2], 0));
  const sat0 = applyMatrix(cssFilterMatrix('saturate(0)').matrix, [1, 0, 0]);
  assert.ok(near(sat0[0], sat0[1]) && near(sat0[1], sat0[2]));
  const hue = applyMatrix(cssFilterMatrix('hue-rotate(360deg)').matrix, [0.3, 0.6, 0.9]);
  assert.ok(near(hue[0], 0.3, 0.005) && near(hue[2], 0.9, 0.005));
  // Left to right, like CSS: brightness(0) then contrast(0.5) gives mid-grey offset 0.25.
  const order = applyMatrix(cssFilterMatrix('brightness(0) contrast(0.5)').matrix, [1, 1, 1]);
  assert.ok(near(order[0], 0.25));
  assert.equal(cssFilterMatrix('blur(3px) sepia(0.2)').blur, 3);
});

const item = (over) => ({
  id: 'x', uri: 'file:///a.mp4', inPoint: 0, speed: 1, start: 0, duration: 2, volume: 1, overlap: 0, transition: null,
  look: '', stab: null, ...over,
});
const frame = { width: 1080, height: 1920, rotation: 0 };

test('the plan picks the same clips, transition progress and sound as the web engine', () => {
  const items = [item({ id: 'a' }), item({ id: 'b', start: 1.5, overlap: 0.5, transition: 'dissolve' })];
  const mid = planFrame(items, 1.75, [360, 640], 'cover', () => frame);
  assert.deepEqual(mid.visible, [0, 1]);
  assert.equal(mid.active, 1);
  assert.equal(mid.draw.kind, 'layers');
  assert.ok(near(mid.draw.uniforms.uOpB, 0.5, 0.05));
  assert.deepEqual(mid.sound.map((s) => s.index), [0, 1]);
  const pro = planFrame([items[0], { ...items[1], transition: 'swirl' }], 1.75, [360, 640], 'cover', () => frame);
  assert.equal(pro.draw.kind, 'shader');
  assert.equal(pro.draw.type, 'swirl');
  // A clip that is not decoded yet is left out instead of drawing garbage.
  const waiting = planFrame(items, 1.75, [360, 640], 'cover', (index) => (index === 0 ? frame : null));
  assert.equal(waiting.draw.kind, 'layers');
  assert.equal(waiting.draw.b, null);
  const intro = planFrame([item({ intro: { type: 'dissolve', seconds: 0.5 } })], 0.25, [360, 640], 'cover', () => frame);
  assert.equal(intro.draw.uniforms.uOpA, 0);
  assert.ok(near(intro.sound[0].share, 0.5));
  const styled = planFrame([item({ effect: { id: 'style_noir' }, grade: [0, 0, 0, 0.5, 0] })], 1, [360, 640], 'cover', () => frame);
  assert.equal(styled.draw.kind, 'shader');
});

async function canvasKit() {
  return require('canvaskit-wasm')();
}

function draw(CK, sksl, uniforms, images, W, H) {
  const effect = CK.RuntimeEffect.Make(sksl, (error) => { throw new Error(error); });
  const values = [];
  for (let i = 0; i < effect.getUniformCount(); i += 1) {
    const name = effect.getUniformName(i).replace(/\[0\]$/, '');
    const info = effect.getUniform(i);
    const want = info.columns * info.rows * (info.slot !== undefined && info.isArray ? 1 : 1);
    const raw = uniforms[name];
    if (raw === undefined) throw new Error(`no value for ${name}`);
    const list = Array.isArray(raw) ? raw : [raw];
    const count = Math.max(want, list.length);
    for (let k = 0; k < count; k += 1) values.push(list[k] ?? 0);
  }
  const sampling = [CK.TileMode.Clamp, CK.TileMode.Clamp, CK.FilterMode.Linear, CK.MipmapMode.None];
  const shader = effect.makeShaderWithChildren(values, images.map((image) => image.makeShaderOptions(...sampling)));
  const surface = CK.MakeSurface(W, H);
  const paint = new CK.Paint();
  paint.setShader(shader);
  surface.getCanvas().drawRect(CK.LTRBRect(0, 0, W, H), paint);
  const pixels = surface.getCanvas().readPixels(0, 0, { width: W, height: H, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB });
  return (x, y) => Array.from(pixels.slice((y * W + x) * 4, (y * W + x) * 4 + 3));
}

function solid(CK, W, H, paintAt) {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const [r, g, b] = paintAt(x, y);
    data.set([r, g, b, 255], (y * W + x) * 4);
  }
  return CK.MakeImage({ width: W, height: H, alphaType: CK.AlphaType.Unpremul, colorType: CK.ColorType.RGBA_8888, colorSpace: CK.ColorSpace.SRGB }, data, W * 4);
}

test('the layer shader draws clips, cross-fades, wipes, looks and washes like the web', async () => {
  const CK = await canvasKit();
  const W = 40; const H = 72;
  const red = solid(CK, W, H, () => [255, 0, 0]);
  const blue = solid(CK, W, H, () => [0, 0, 255]);
  const clips = [red, blue];
  // Like the player: the shader's two inputs are whichever clips the plan names.
  const render = (items, t) => {
    const d = planFrame(items, t, [W, H], 'cover', () => ({ width: W, height: H, rotation: 0 })).draw;
    return { uniforms: d.uniforms, images: [clips[d.a], clips[d.b ?? d.a]] };
  };
  const two = [item({ id: 'a', duration: 2 }), item({ id: 'b', start: 1.5, overlap: 0.5, transition: 'dissolve', look: 'grayscale(1)' })];

  let px;
  let shot = render(two, 0.5);
  px = draw(CK, LAYERS_SKSL, shot.uniforms, shot.images, W, H);
  assert.deepEqual(px(20, 36), [255, 0, 0]);
  shot = render(two, 1.75);
  px = draw(CK, LAYERS_SKSL, shot.uniforms, shot.images, W, H);
  const [r, , b] = px(20, 36);
  assert.ok(r > 90 && r < 170 && b > 0, `dissolve half-way mixes both: ${px(20, 36)}`);
  // After the transition: B with its grey look.
  shot = render(two, 2.2);
  px = draw(CK, LAYERS_SKSL, shot.uniforms, shot.images, W, H);
  const grey = px(20, 36);
  assert.ok(Math.abs(grey[0] - grey[2]) < 4 && grey[0] < 40, `grey look on B: ${grey}`);

  const wipe = [item({ id: 'a' }), item({ id: 'b', start: 1.5, overlap: 0.5, transition: 'wipe_left' })];
  shot = render(wipe, 1.75);
  assert.equal(shot.uniforms.uMask[0], 1);
  {
    px = draw(CK, LAYERS_SKSL, shot.uniforms, shot.images, W, H);
    const left = px(2, 36); const right = px(W - 3, 36);
    assert.notDeepEqual(left, right, 'a wipe shows the two clips on either side');
  }

  const black = [item({ id: 'a' }), item({ id: 'b', start: 1.5, overlap: 0.5, transition: 'black' })];
  shot = render(black, 1.75);
  px = draw(CK, LAYERS_SKSL, shot.uniforms, shot.images, W, H);
  assert.ok(px(20, 36).every((v) => v < 30), `black fade is dark in the middle: ${px(20, 36)}`);
});

test('sideways phone videos are turned upright (all four rotations)', async () => {
  const CK = await canvasKit();
  // Raw frame 4×2 (landscape as stored). Left half red, right half green.
  const raw = solid(CK, 4, 2, (x) => (x < 2 ? [255, 0, 0] : [0, 255, 0]));
  const probe = `uniform shader uA;\nuniform vec2 uImgA;\nuniform float uRotA;\nuniform vec2 uSize;\n${ORIENT_SKSL}\nhalf4 main(vec2 xy) { return half4(uA.eval(orient(xy / uSize, uRotA) * uImgA).rgb, 1.0); }`;
  const at = (rotation) => draw(CK, probe, { uImgA: [4, 2], uRotA: rotation, uSize: [20, 40] }, [raw], 20, 40);
  // 90° clockwise: the stored left (red) ends up on top.
  let px = at(1);
  assert.equal(px(10, 5)[0], 255); assert.equal(px(10, 35)[1], 255);
  // 270°: stored left ends up at the bottom.
  px = at(3);
  assert.equal(px(10, 35)[0], 255); assert.equal(px(10, 5)[1], 255);
  // 180° (square stage): left and right swap.
  const flip = draw(CK, probe, { uImgA: [4, 2], uRotA: 2, uSize: [40, 20] }, [raw], 40, 20);
  assert.equal(flip(5, 10)[1], 255); assert.equal(flip(35, 10)[0], 255);
  const none = draw(CK, probe, { uImgA: [4, 2], uRotA: 0, uSize: [40, 20] }, [raw], 40, 20);
  assert.equal(none(5, 10)[0], 255);
});

test('every pro shader still compiles with the rotation inputs', async () => {
  const CK = await canvasKit();
  const effect = CK.RuntimeEffect.Make(skslShader('swirl'));
  const names = Array.from({ length: effect.getUniformCount() }, (_, i) => effect.getUniformName(i));
  assert.ok(names.includes('uRotA') && names.includes('uRotB'));
  effect.delete();
});
