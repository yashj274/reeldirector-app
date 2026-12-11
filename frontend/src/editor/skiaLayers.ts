// Native (Skia) twin of the web preview's layered <video> elements: one shader draws up to two
// clips, each moved, turned, scaled, blurred, coloured and faded the way transitions.ts says
// (layerCss / maskCss), with the wipe / circle / oval masks and the black / white wash on top.
// Plain clips (no transition) go through it too, so looks, keyframes, effects and fades match.
import { ORIENT_SKSL } from './glTransitions.ts';

/** One clip layer, everything in stage fractions / 0 – 1 except where noted. */
export type LayerUniforms = {
  img: [number, number];     // raw frame size from the decoder (px)
  rot: number;               // quarter turns to stand the frame upright
  fit: [number, number];     // glRenderer.fitScale for the upright size
  mot: [number, number, number]; // (zoom - 1, view x, view y), like uMotA
  lay: [number, number, number, number]; // x, y (share of the stage), sx, sy
  turn: number;              // radians, clockwise
  opacity: number;
  blur: number;              // px on the stage
  m: number[];               // colour matrix rows r, g, b, a (colorMatrix.shaderMatrix), 16 values
  o: number[];               // colour offset vec4
};

export const MASK_KIND = { none: 0, wipe: 1, circle: 2, oval: 3, oval_out: 4 } as const;
export const WIPE_FROM = { left: 0, right: 1, up: 2, down: 3 } as const;

export const LAYERS_SKSL = `uniform shader uA;
uniform shader uB;
uniform vec2 uSize;
uniform vec2 uImgA;
uniform vec2 uImgB;
uniform float uRotA;
uniform float uRotB;
uniform vec2 uFitA;
uniform vec2 uFitB;
uniform vec3 uMotA;
uniform vec3 uMotB;
uniform vec4 uLayA;
uniform vec4 uLayB;
uniform float uTurnA;
uniform float uTurnB;
uniform float uOpA;
uniform float uOpB;
uniform float uBlurA;
uniform float uBlurB;
uniform vec4 uRedA;
uniform vec4 uGreenA;
uniform vec4 uBlueA;
uniform vec4 uOffA;
uniform vec4 uRedB;
uniform vec4 uGreenB;
uniform vec4 uBlueB;
uniform vec4 uOffB;
uniform float uHasB;
uniform vec4 uMask;   // kind, amount, wipe side, 0
uniform vec4 uWash;   // r, g, b, alpha
${ORIENT_SKSL}
float inside(vec2 uv) { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }

// Stage pixel -> picture point (0 - 1) before the layer's move / turn / scale (CSS origin: centre).
vec2 unlayer(vec2 xy, vec4 lay, float turn) {
  vec2 c = uSize * 0.5;
  vec2 q = xy - c - lay.xy * uSize;
  float s = sin(-turn);
  float k = cos(-turn);
  q = vec2(q.x * k - q.y * s, q.x * s + q.y * k);
  q = q / max(abs(lay.zw), vec2(0.0001)) * sign(lay.zw + vec2(0.00001));
  return (q + c) / uSize;
}

vec3 sampleA(vec2 uv) {
  vec2 m = 0.5 + (uv - 0.5) / (1.0 + uMotA.x) + uMotA.yz;
  vec2 f = (m - 0.5) * uFitA + 0.5;
  return uA.eval(orient(clamp(f, 0.0, 1.0), uRotA) * uImgA).rgb * inside(f);
}
vec3 sampleB(vec2 uv) {
  vec2 m = 0.5 + (uv - 0.5) / (1.0 + uMotB.x) + uMotB.yz;
  vec2 f = (m - 0.5) * uFitB + 0.5;
  return uB.eval(orient(clamp(f, 0.0, 1.0), uRotB) * uImgB).rgb * inside(f);
}

// Soft blur: the centre plus two rings of 8 taps (radius in stage px).
vec3 blurA(vec2 uv, float r) {
  if (r < 0.5) return sampleA(uv);
  vec3 sum = sampleA(uv) * 0.2;
  vec2 px = vec2(r) / uSize;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398;
    vec2 d = vec2(cos(a), sin(a)) * px;
    sum += sampleA(uv + d * 0.5) * 0.06 + sampleA(uv + d) * 0.04;
  }
  return sum;
}
vec3 blurB(vec2 uv, float r) {
  if (r < 0.5) return sampleB(uv);
  vec3 sum = sampleB(uv) * 0.2;
  vec2 px = vec2(r) / uSize;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398;
    vec2 d = vec2(cos(a), sin(a)) * px;
    sum += sampleB(uv + d * 0.5) * 0.06 + sampleB(uv + d) * 0.04;
  }
  return sum;
}

vec3 tone(vec3 c, vec4 r, vec4 g, vec4 b, vec4 o) {
  vec4 v = vec4(c, 1.0);
  return clamp(vec3(dot(r, v), dot(g, v), dot(b, v)) + o.rgb, 0.0, 1.0);
}

float maskB(vec2 xy) {
  float kind = uMask.x;
  float amount = uMask.y;
  vec2 uv = xy / uSize;
  if (kind < 0.5) return 1.0;
  if (kind < 1.5) {
    float side = uMask.z;
    if (side < 0.5) return step(uv.x, amount);
    if (side < 1.5) return step(1.0 - amount, uv.x);
    if (side < 2.5) return step(uv.y, amount);
    return step(1.0 - amount, uv.y);
  }
  vec2 d = xy - uSize * 0.5;
  if (kind < 2.5) return step(length(d), amount * length(uSize) * 0.5);
  vec2 e = d / (uSize * 0.70710678);
  if (kind < 3.5) return step(length(e), amount);
  return step(1.0 - amount, length(e));
}

half4 main(vec2 xy) {
  vec3 col = vec3(0.0);
  vec2 ua = unlayer(xy, uLayA, uTurnA);
  float ina = inside(ua);
  col = mix(col, tone(blurA(ua, uBlurA), uRedA, uGreenA, uBlueA, uOffA), clamp(uOpA, 0.0, 1.0) * ina);
  if (uHasB > 0.5) {
    vec2 ub = unlayer(xy, uLayB, uTurnB);
    float inb = inside(ub) * maskB(xy);
    col = mix(col, tone(blurB(ub, uBlurB), uRedB, uGreenB, uBlueB, uOffB), clamp(uOpB, 0.0, 1.0) * inb);
  }
  col = mix(col, uWash.rgb, clamp(uWash.a, 0.0, 1.0));
  return half4(col, 1.0);
}
`;

/** Uniforms for LAYERS_SKSL by name (Skia matches them by name). */
export function layerUniforms(
  size: [number, number], a: LayerUniforms, b: LayerUniforms | null,
  mask: { kind: number; amount: number; side: number }, wash: [number, number, number, number],
) {
  const other = b || a;
  return {
    uSize: size,
    uImgA: a.img, uImgB: other.img, uRotA: a.rot, uRotB: other.rot, uFitA: a.fit, uFitB: other.fit,
    uMotA: a.mot, uMotB: other.mot, uLayA: a.lay, uLayB: other.lay, uTurnA: a.turn, uTurnB: other.turn,
    uOpA: a.opacity, uOpB: b ? b.opacity : 0, uBlurA: a.blur, uBlurB: other.blur,
    uRedA: a.m.slice(0, 4), uGreenA: a.m.slice(4, 8), uBlueA: a.m.slice(8, 12), uOffA: a.o,
    uRedB: other.m.slice(0, 4), uGreenB: other.m.slice(4, 8), uBlueB: other.m.slice(8, 12), uOffB: other.o,
    uHasB: b ? 1 : 0, uMask: [mask.kind, mask.amount, mask.side, 0], uWash: wash,
  };
}
