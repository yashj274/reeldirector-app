// Pro transitions drawn per pixel (zoom blur, glitch, 3D cube, light leaks, …).
// No React imports: tests run this in Node.
//
// The preview runs these as WebGL fragment shaders (glRenderer.ts). The export runs the
// same maths with NumPy/OpenCV (backend/render_fx.py). Coordinates: uv in [0, 1], origin
// top-left, y down; `asp` is the frame's width / height. A(uv) and B(uv) read the outgoing
// and incoming clips (black outside the frame).

export type GlTransitionType =
  | 'zoom_blur' | 'whip_blur' | 'spin_blur'
  | 'cube' | 'flip'
  | 'light_leak' | 'film_burn' | 'flare'
  | 'rgb_split' | 'glitch' | 'vhs'
  | 'ripple' | 'swirl' | 'wave' | 'fisheye'
  | 'split' | 'feather' | 'clock' | 'diamond' | 'datamosh' | 'morph'
  // Clip styles (Effects → Styles): one clip, the whole clip; `p` = seconds into the clip.
  | 'style_none' | 'style_rgb_split' | 'style_mirror' | 'style_mirror_v' | 'style_kaleido' | 'style_pixelate' | 'style_grain' | 'style_vhs'
  | 'style_prism' | 'style_light_leak' | 'style_noir' | 'style_duotone' | 'style_posterize' | 'style_invert' | 'style_glitch' | 'style_film_burn';

export const GLITCH_BANDS = 20;
export const GLITCH_STEPS = 14;

/** mulberry32: a tiny seeded generator, identical in Python, so glitches match the export. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Per-band offsets and which bands already show clip B, for the glitch at progress p. */
export function glitchBands(p: number) {
  const step = Math.min(GLITCH_STEPS - 1, Math.floor(Math.max(0, Math.min(1, p)) * GLITCH_STEPS));
  const jumpy = seeded(1000 + step * 7919);
  const order = seeded(42);
  const bump = Math.sin(Math.PI * Math.max(0, Math.min(1, p)));
  const offsets: number[] = [];
  const showB: number[] = [];
  for (let band = 0; band < GLITCH_BANDS; band += 1) {
    const r1 = jumpy();
    const r2 = jumpy();
    offsets.push(r1 > 0.5 ? (r2 - 0.5) * 0.32 * bump : 0);
    showB.push(order() < p ? 1 : 0);
  }
  return { offsets, showB };
}

const COMMON = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uA;
uniform sampler2D uB;
uniform vec2 uFitA;
uniform vec2 uFitB;
uniform vec3 uMotA; // clip keyframes: (zoom - 1, view x, view y); zero = none
uniform vec3 uMotB;
uniform float p;
uniform float asp;
uniform float H;
uniform float uOff[${GLITCH_BANDS}];
uniform float uShow[${GLITCH_BANDS}];
const float PI = 3.14159265358979;
float ease(float t) { t = clamp(t, 0.0, 1.0); return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0; }
float bump(float t) { return sin(PI * clamp(t, 0.0, 1.0)); }
float inside(vec2 uv) { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }
vec2 moved(vec2 uv, vec3 m) { return 0.5 + (uv - 0.5) / (1.0 + m.x) + m.yz; }
vec3 A(vec2 uv) { vec2 f = (moved(uv, uMotA) - 0.5) * uFitA + 0.5; return texture2D(uA, clamp(f, 0.0, 1.0)).rgb * inside(uv) * inside(f); }
vec3 B(vec2 uv) { vec2 f = (moved(uv, uMotB) - 0.5) * uFitB + 0.5; return texture2D(uB, clamp(f, 0.0, 1.0)).rgb * inside(uv) * inside(f); }
vec2 mirror(vec2 uv) { return 1.0 - abs(1.0 - mod(uv, 2.0)); }
vec3 AM(vec2 uv) { return A(mirror(uv)); }
vec3 BM(vec2 uv) { return B(mirror(uv)); }
vec3 screen(vec3 base, vec3 light) { return 1.0 - (1.0 - base) * (1.0 - clamp(light, 0.0, 1.0)); }
// Adjust → tint, highlights, shadows, vignette (all 0 = no change; transitions leave them at 0).
// The export's twins: render_filters.grade_filter (colorchannelmixer, lutrgb, a vignette mask).
uniform vec4 uGrade;
uniform float uSharp;
// Adjust → HSL: for 8 colours (red, orange, yellow, green, aqua, blue, purple, magenta) a hue shift,
// saturation and lightness change (-1 – 1). The export bakes the same maths into a 3D LUT
// (render_filters.hsl_lut). Each colour acts on hues within 45° of its centre, fading linearly.
uniform float uHsl[24];
vec3 rgb2hsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)); float mn = min(c.r, min(c.g, c.b)); float l = (mx + mn) * 0.5;
  float d = mx - mn; if (d < 1e-5) return vec3(0.0, 0.0, l);
  float s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
  float h = mx == c.r ? (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0) : mx == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  return vec3(h / 6.0, s, l);
}
float hue2rgb(float p, float q, float t) {
  t = fract(t); if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t; if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0; return p;
}
vec3 hsl2rgb(vec3 h) {
  if (h.y < 1e-5) return vec3(h.z);
  float q = h.z < 0.5 ? h.z * (1.0 + h.y) : h.z + h.y - h.z * h.y; float p = 2.0 * h.z - q;
  return vec3(hue2rgb(p, q, h.x + 1.0 / 3.0), hue2rgb(p, q, h.x), hue2rgb(p, q, h.x - 1.0 / 3.0));
}
vec3 hslAdjust(vec3 c) {
  vec3 h = rgb2hsl(c); float dh = 0.0; float ds = 0.0; float dl = 0.0; float any = 0.0;
  for (int i = 0; i < 8; i++) {
    float centre = i == 0 ? 0.0 : i == 1 ? 30.0 : i == 2 ? 60.0 : i == 3 ? 120.0 : i == 4 ? 180.0 : i == 5 ? 225.0 : i == 6 ? 270.0 : 315.0;
    float dist = abs(mod(h.x * 360.0 - centre + 540.0, 360.0) - 180.0);
    float w = clamp(1.0 - dist / 45.0, 0.0, 1.0);
    dh += w * uHsl[i * 3]; ds += w * uHsl[i * 3 + 1]; dl += w * uHsl[i * 3 + 2];
    any += abs(uHsl[i * 3]) + abs(uHsl[i * 3 + 1]) + abs(uHsl[i * 3 + 2]);
  }
  if (any < 1e-5) return c;
  h.x = fract(h.x + dh * 30.0 / 360.0);
  float sat = h.y; h.y = clamp(h.y * (1.0 + ds), 0.0, 1.0);
  h.z = clamp(h.z + dl * 0.25 * sat, 0.0, 1.0);
  return hsl2rgb(h);
}
// Adjust → colour wheels: shadows, midtones, highlights; each [hue 0 – 1, amount 0 – 1].
uniform float uWheels[6];
vec3 wheels(vec3 c) {
  if (uWheels[1] + uWheels[3] + uWheels[5] < 1e-5) return c;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float ws = (1.0 - l) * (1.0 - l); float wm = 1.0 - (2.0 * l - 1.0) * (2.0 * l - 1.0); float wh = l * l;
  vec3 cs = hsl2rgb(vec3(uWheels[0], 1.0, 0.5)); cs -= (cs.r + cs.g + cs.b) / 3.0;
  vec3 cm = hsl2rgb(vec3(uWheels[2], 1.0, 0.5)); cm -= (cm.r + cm.g + cm.b) / 3.0;
  vec3 ch = hsl2rgb(vec3(uWheels[4], 1.0, 0.5)); ch -= (ch.r + ch.g + ch.b) / 3.0;
  return clamp(c + 0.3 * (ws * uWheels[1] * cs + wm * uWheels[3] * cm + wh * uWheels[5] * ch), 0.0, 1.0);
}
// Adjust → curves: RGB, red, green, blue; each moves the points at 0.25 / 0.5 / 0.75 by -0.25 – 0.25.
// A smooth (Catmull-Rom) curve through (0,0), the three points and (1,1).
uniform float uCurves[12];
float curveAt(float x, float d0, float d1, float d2) {
  float y0 = 0.0; float y1 = 0.25 + d0; float y2 = 0.5 + d1; float y3 = 0.75 + d2; float y4 = 1.0;
  float s = clamp(x, 0.0, 1.0) * 4.0; float i = min(floor(s), 3.0); float t = s - i;
  float a; float b; float ma; float mb;
  if (i < 0.5) { a = y0; b = y1; ma = y1 - y0; mb = (y2 - y0) * 0.5; }
  else if (i < 1.5) { a = y1; b = y2; ma = (y2 - y0) * 0.5; mb = (y3 - y1) * 0.5; }
  else if (i < 2.5) { a = y2; b = y3; ma = (y3 - y1) * 0.5; mb = (y4 - y2) * 0.5; }
  else { a = y3; b = y4; ma = (y4 - y2) * 0.5; mb = y4 - y3; }
  float t2 = t * t; float t3 = t2 * t;
  return clamp((2.0 * t3 - 3.0 * t2 + 1.0) * a + (t3 - 2.0 * t2 + t) * ma + (-2.0 * t3 + 3.0 * t2) * b + (t3 - t2) * mb, 0.0, 1.0);
}
vec3 curves(vec3 c) {
  float any = 0.0;
  for (int i = 0; i < 12; i++) any += abs(uCurves[i]);
  if (any < 1e-5) return c;
  c = vec3(curveAt(c.r, uCurves[0], uCurves[1], uCurves[2]), curveAt(c.g, uCurves[0], uCurves[1], uCurves[2]), curveAt(c.b, uCurves[0], uCurves[1], uCurves[2]));
  return vec3(curveAt(c.r, uCurves[3], uCurves[4], uCurves[5]), curveAt(c.g, uCurves[6], uCurves[7], uCurves[8]), curveAt(c.b, uCurves[9], uCurves[10], uCurves[11]));
}
vec3 grade(vec3 c, vec2 uv) {
  c = hslAdjust(c);
  c = wheels(c);
  c = curves(c);
  c = clamp(c * vec3(1.0 + 0.08 * uGrade.x, 1.0 - 0.12 * uGrade.x, 1.0 + 0.08 * uGrade.x), 0.0, 1.0);
  c = clamp(c + uGrade.z * 0.35 * c * (1.0 - c) * (1.0 - c) + uGrade.y * 0.35 * c * c * (1.0 - c), 0.0, 1.0);
  float d = length((uv - 0.5) * vec2(asp, 1.0)) / length(vec2(asp, 1.0) * 0.5);
  return c * (1.0 - uGrade.w * smoothstep(0.35, 1.0, d));
}
`;

/** One body per transition: computes `vec3 col` from vUv. */
// Styles: the export makes the same picture with FFmpeg filters (backend/render_effects.py
// style_filter): rgbashift, crop/flip/stack, neighbour scaling, noise, drawgrid.
const GRAIN = `
    vec2 cell = floor(vUv * vec2(asp * H, H)) + floor(p * 30.0) * vec2(17.0, 31.0);
    float n = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453) * 2.0 - 1.0;`;
const STYLE_BODIES = {
  style_rgb_split: `
    float k = 0.012;
    col = vec3(A(clamp(vUv + vec2(k, 0.0), 0.0, 1.0)).r, A(vUv).g, A(clamp(vUv - vec2(k, 0.0), 0.0, 1.0)).b);`,
  style_mirror: `col = A(vec2(min(vUv.x, 1.0 - vUv.x), vUv.y));`,
  // No style: just the clip, with Adjust → Sharpen (an unsharp mask, like FFmpeg's unsharp).
  style_none: `
    col = A(vUv);
    if (uSharp > 0.0) {
      vec2 px = vec2(1.0 / (asp * H), 1.0 / H);
      vec3 avg = (A(vUv + vec2(px.x, 0.0)) + A(vUv - vec2(px.x, 0.0)) + A(vUv + vec2(0.0, px.y)) + A(vUv - vec2(0.0, px.y))) * 0.25;
      col += uSharp * 1.5 * (col - avg);
    }`,
  style_mirror_v: `col = A(vec2(vUv.x, min(vUv.y, 1.0 - vUv.y)));`,
  style_kaleido: `col = A(vec2(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));`,
  style_pixelate: `
    vec2 b = vec2(1.0 / 48.0, 1.0 / floor(48.0 / asp + 0.5));
    col = A((floor(vUv / b) + 0.5) * b);`,
  style_grain: `${GRAIN}
    col = A(vUv) + n * 18.0 / 255.0;`,
  style_prism: `
    float k = 0.025;
    col = vec3(A(0.5 + (vUv - 0.5) / (1.0 + k)).r, A(vUv).g, A(0.5 + (vUv - 0.5) / (1.0 - k)).b);`,
  // A warm glow from the top-right corner, screened over the clip (export: the same glow image, blend=screen).
  style_light_leak: `
    float d = length((vUv - vec2(1.0, 0.0)) * vec2(asp, 1.0)) / length(vec2(asp, 1.0));
    float g = 1.0 - smoothstep(0.0, 0.85, d);
    col = screen(A(vUv), vec3(1.0, 0.55, 0.2) * g * 0.85);`,
  style_noir: `
    float l = dot(A(vUv), vec3(0.2126, 0.7152, 0.0722));
    col = vec3(clamp((l - 0.5) * 1.35 + 0.5, 0.0, 1.0));`,
  style_duotone: `
    float l = dot(A(vUv), vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(0.16, 0.08, 0.45), vec3(1.0, 0.62, 0.32), l);`,
  style_posterize: `col = floor(A(vUv) * 3.999) / 3.0;`,
  style_invert: `col = 1.0 - A(vUv);`,
  // Two torn bands slid sideways over an RGB split (export: rgbashift, then the bands cropped and overlaid).
  style_glitch: `
    float s = 0.0;
    if (vUv.y > 0.30 && vUv.y < 0.36) s = 0.06; else if (vUv.y > 0.62 && vUv.y < 0.66) s = -0.04;
    vec2 q = vec2(clamp(vUv.x + s, 0.0, 1.0), vUv.y); float k = 0.015;
    col = vec3(A(clamp(q + vec2(k, 0.0), 0.0, 1.0)).r, A(q).g, A(clamp(q - vec2(k, 0.0), 0.0, 1.0)).b);`,
  // A red-orange burn from the left edge, screened over the clip (export: the same image, blend=screen).
  style_film_burn: `
    float d = length((vUv - vec2(0.0, 0.75)) * vec2(asp, 1.0)) / length(vec2(asp, 1.0));
    float g = 1.0 - smoothstep(0.0, 0.8, d);
    col = screen(A(vUv), vec3(1.0, 0.35, 0.08) * g * 0.95);`,
  style_vhs: `${GRAIN}
    float k = 0.006;
    col = vec3(A(clamp(vUv + vec2(k, 0.0), 0.0, 1.0)).r, A(vUv).g, A(clamp(vUv - vec2(k, 0.0), 0.0, 1.0)).b);
    if (mod(floor(vUv.y * H), 4.0) < 1.0) col *= 0.75;
    col += n * 8.0 / 255.0;`,
};

const BODIES: Record<GlTransitionType, string> = {
  ...STYLE_BODIES,
  zoom_blur: `
    float e = ease(p); float k = 0.3 * bump(p); float m = smoothstep(0.35, 0.65, p);
    vec2 c = vec2(0.5); vec3 a = vec3(0.0); vec3 b = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float s = 1.0 - k * float(i) / 8.0;
      a += A(c + (vUv - c) / (1.0 + 0.6 * e) * s);
      b += B(c + (vUv - c) / (1.6 - 0.6 * e) * s);
    }
    col = mix(a / 8.0, b / 8.0, m);`,
  whip_blur: `
    float e = ease(p); float L = 0.22 * bump(p); vec3 sum = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float s = vUv.x + e + L * (float(i) / 7.0 - 0.5);
      sum += s < 1.0 ? A(vec2(s, vUv.y)) : B(vec2(s - 1.0, vUv.y));
    }
    col = sum / 8.0;`,
  spin_blur: `
    float e = ease(p); float k = 0.5 * bump(p); float z = 1.0 + 1.0 * bump(p); float m = smoothstep(0.45, 0.55, p);
    vec2 q = (vUv - 0.5) * vec2(asp, 1.0) / z; vec3 a = vec3(0.0); vec3 b = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float d = k * float(i) / 8.0;
      float ta = -(e * PI - d); float tb = -((e - 1.0) * PI - d);
      vec2 ra = vec2(q.x * cos(ta) - q.y * sin(ta), q.x * sin(ta) + q.y * cos(ta));
      vec2 rb = vec2(q.x * cos(tb) - q.y * sin(tb), q.x * sin(tb) + q.y * cos(tb));
      a += AM(0.5 + ra / vec2(asp, 1.0)); b += BM(0.5 + rb / vec2(asp, 1.0));
    }
    col = mix(a / 8.0, b / 8.0, m);`,
  cube: `
    float phi = ease(p) * PI / 2.0; float z = 1.0 + 0.15 * bump(p); float d = 3.0;
    vec3 C = vec3(0.0, 0.0, 1.0 + d); vec3 dir = vec3((vUv.x * 2.0 - 1.0) * z, (vUv.y * 2.0 - 1.0) * z, -d);
    col = vec3(0.0); float best = 1e9;
    for (int face = 0; face < 2; face++) {
      float al = face == 0 ? -phi : PI / 2.0 - phi;
      vec3 n = vec3(sin(al), 0.0, cos(al)); vec3 u = vec3(cos(al), 0.0, -sin(al));
      float nd = dot(n, dir);
      if (nd < 0.0) {
        float t = (1.0 - dot(n, C)) / nd; vec3 P = C + t * dir;
        float x = dot(P, u); float y = P.y;
        if (t > 0.0 && t < best && abs(x) <= 1.0 && abs(y) <= 1.0) {
          best = t; vec2 st = vec2(x, y) * 0.5 + 0.5; float shade = 0.6 + 0.4 * cos(al);
          col = (face == 0 ? A(st) : B(st)) * shade;
        }
      }
    }`,
  flip: `
    float th = ease(p) * PI; float z = 1.0 + 0.25 * bump(p); float d = 3.0;
    float X = (vUv.x * 2.0 - 1.0) * z; float Y = (vUv.y * 2.0 - 1.0) * z;
    float a = th < PI / 2.0 ? th : th - PI;
    float den = d * cos(a) - X * sin(a);
    col = vec3(0.0);
    if (den > 0.0) {
      float x = X * d / den; float f = d / (d + x * sin(a)); float y = Y / f;
      if (abs(x) <= 1.0 && abs(y) <= 1.0) {
        vec2 st = vec2(x, y) * 0.5 + 0.5; float shade = 0.65 + 0.35 * abs(cos(a));
        col = (th < PI / 2.0 ? A(st) : B(st)) * shade;
      }
    }`,
  light_leak: `
    float e = ease(p); vec3 base = mix(A(vUv), B(vUv), smoothstep(0.3, 0.7, p));
    vec2 g = (vUv - vec2(-0.2 + 1.4 * e, 0.35)) * vec2(asp, 1.0);
    float glow = bump(p) * (exp(-dot(g, g) / (2.0 * 0.35 * 0.35)) + 0.25);
    col = screen(base, vec3(1.0, 0.55, 0.25) * glow * 1.2);`,
  film_burn: `
    float b = bump(p); vec3 base = mix(A(vUv), B(vUv), smoothstep(0.45, 0.55, p));
    float r = length((vUv - vec2(0.0, 1.0)) * vec2(asp, 1.0)); float R = 2.2 * b;
    float g = pow(b, 0.7) * smoothstep(R, R - 0.6, r);
    vec3 burn = mix(vec3(1.0, 0.45, 0.1), vec3(1.0), g * g);
    col = screen(base, burn * g);`,
  flare: `
    float e = ease(p); vec3 base = mix(A(vUv), B(vUv), smoothstep(0.35, 0.65, p));
    float fx = -0.1 + 1.2 * e; float dy = (vUv.y - 0.45) / 0.01; float dx = (vUv.x - fx) * asp / 0.6;
    vec2 h = (vUv - vec2(fx, 0.45)) * vec2(asp, 1.0);
    float light = (1.5 * exp(-dy * dy) * exp(-dx * dx) + exp(-dot(h, h) / (2.0 * 0.12 * 0.12))) * bump(p);
    col = screen(base, vec3(0.85, 0.9, 1.0) * light);`,
  rgb_split: `
    float k = 0.05 * bump(p); vec2 uv = 0.5 + (vUv - 0.5) / (1.0 + 0.06 * bump(p)); float m = smoothstep(0.45, 0.55, p);
    vec3 a = vec3(A(uv + vec2(k, 0.0)).r, A(uv).g, A(uv - vec2(k, 0.0)).b);
    vec3 b = vec3(B(uv + vec2(k, 0.0)).r, B(uv).g, B(uv - vec2(k, 0.0)).b);
    col = mix(a, b, m);`,
  glitch: `
    float band = floor(clamp(vUv.y, 0.0, 0.9999) * ${GLITCH_BANDS}.0); float off = 0.0; float show = 0.0;
    for (int i = 0; i < ${GLITCH_BANDS}; i++) { if (float(i) == band) { off = uOff[i]; show = uShow[i]; } }
    float k = 0.02 * bump(p); vec2 uv = vec2(vUv.x + off, vUv.y);
    vec3 a = vec3(A(uv + vec2(k, 0.0)).r, A(uv).g, A(uv - vec2(k, 0.0)).b);
    vec3 b = vec3(B(uv + vec2(k, 0.0)).r, B(uv).g, B(uv - vec2(k, 0.0)).b);
    col = show > 0.5 ? b : a;`,
  vhs: `
    float b = bump(p); float m = smoothstep(0.45, 0.55, p);
    float bar = fract(p * 2.0); float inBar = step(bar, vUv.y) * step(vUv.y, bar + 0.08);
    float jx = 0.012 * b * sin(vUv.y * 180.0 + p * 40.0) + 0.05 * b * inBar;
    vec2 uv = vec2(vUv.x + jx, vUv.y); float k = 0.006 * b;
    vec3 a = vec3(A(uv + vec2(k, 0.0)).r, A(uv).g, A(uv - vec2(k, 0.0)).b);
    vec3 c2 = vec3(B(uv + vec2(k, 0.0)).r, B(uv).g, B(uv - vec2(k, 0.0)).b);
    col = mix(a, c2, m) * (1.0 - 0.18 * b * (0.5 + 0.5 * sin(vUv.y * H * PI)));`,
  ripple: `
    float b = bump(p); vec2 q = (vUv - 0.5) * vec2(asp, 1.0); float d = max(length(q), 1e-4);
    vec2 offs = q / d * sin(d * 45.0 - p * 30.0) * 0.03 * b * (1.0 - 0.5 * smoothstep(0.0, 0.9, d));
    vec2 uv = 0.5 + (q / (1.0 + 0.12 * b) + offs) / vec2(asp, 1.0);
    col = mix(AM(uv), BM(uv), smoothstep(0.3, 0.7, p));`,
  swirl: `
    vec2 q = (vUv - 0.5) * vec2(asp, 1.0) / (1.0 + 0.5 * bump(p)); float d = length(q); float R = 0.9;
    float ang = d < R ? 3.0 * bump(p) * pow(1.0 - d / R, 2.0) : 0.0;
    vec2 r = vec2(q.x * cos(ang) - q.y * sin(ang), q.x * sin(ang) + q.y * cos(ang));
    vec2 uv = 0.5 + r / vec2(asp, 1.0);
    col = mix(AM(uv), BM(uv), smoothstep(0.4, 0.6, p));`,
  wave: `
    float b = bump(p);
    vec2 uv = vec2(vUv.x + sin(vUv.y * 14.0 + p * 10.0) * 0.06 * b, vUv.y + sin(vUv.x * 10.0 + p * 7.0) * 0.02 * b);
    col = mix(AM(uv), BM(uv), smoothstep(0.35, 0.65, p));`,
  fisheye: `
    vec2 q = (vUv - 0.5) * vec2(asp, 1.0); float d = min(length(q), 1.0);
    vec2 uv = 0.5 + q / (1.0 + 1.2 * bump(p) * 0.5 * (1.0 - d * d)) / vec2(asp, 1.0);
    col = mix(AM(uv), BM(uv), smoothstep(0.4, 0.6, p));`,
  split: `
    float i = floor(clamp(vUv.x, 0.0, 0.9999) * 3.0); float t = ease(clamp((p - i * 0.12) / 0.76, 0.0, 1.0));
    bool down = mod(i, 2.0) < 0.5;
    if (down) col = vUv.y < t ? B(vec2(vUv.x, vUv.y + 1.0 - t)) : A(vUv);
    else col = vUv.y > 1.0 - t ? B(vec2(vUv.x, vUv.y - (1.0 - t))) : A(vUv);`,
  feather: `
    float edge = -0.15 + 1.3 * ease(p); float s = (vUv.x + vUv.y) / 2.0;
    col = mix(A(vUv), B(vUv), 1.0 - smoothstep(edge - 0.12, edge + 0.12, s));`,
  clock: `
    float a = atan(vUv.x - 0.5, -(vUv.y - 0.5) / asp); a = a < 0.0 ? a + 2.0 * PI : a; float t = a / (2.0 * PI);
    float edge = ease(p) * 1.04 - 0.02;
    col = mix(A(vUv), B(vUv), 1.0 - smoothstep(edge - 0.01, edge + 0.01, t));`,
  diamond: `
    float dd = (abs(vUv.x - 0.5) * asp + abs(vUv.y - 0.5)) / (0.5 * asp + 0.5); float r = ease(p) * 1.05;
    col = mix(A(vUv), B(vUv), 1.0 - smoothstep(r - 0.02, r + 0.02, dd));`,
  // Blocks smear and flip from A to B one by one (a datamosh look). The block "random"
  // numbers are golden-ratio fractions, so the export (render_fx.py) gets the same ones.
  datamosh: `
    vec2 cell = floor(vUv * vec2(asp * 24.0, 24.0));
    float h1 = fract(cell.x * 0.6180339887 + cell.y * 0.7548776662);
    float h2 = fract(cell.x * 0.5698402910 + cell.y * 0.3247179572);
    vec2 off = vec2(h2 - 0.5, h1 - 0.5) * 0.12 * bump(p);
    col = p > 0.25 + 0.5 * h1 ? BM(vUv + off) : AM(vUv + off);`,
  // A grows a little, B settles from slightly smaller; bright areas turn into B first.
  morph: `
    float e = ease(p);
    vec2 ua = 0.5 + (vUv - 0.5) / (1.0 + 0.08 * e); vec2 ub = 0.5 + (vUv - 0.5) / (0.94 + 0.06 * e);
    vec3 a = AM(ua); float key = 0.15 + 0.7 * (1.0 - dot(a, vec3(0.2126, 0.7152, 0.0722)));
    col = mix(a, BM(ub), smoothstep(key - 0.15, key + 0.15, e));`,
};

/** Pro transitions (the parity test compares these with backend/render_fx.py). */
export const GL_TYPES = (Object.keys(BODIES) as GlTransitionType[]).filter((type) => !type.startsWith('style_'));
/** Clip styles (compared with FFmpeg's render_effects.style_filter). */
export const GL_STYLE_TYPES = Object.keys(STYLE_BODIES) as GlTransitionType[];

export function isGlType(type: string | null | undefined): type is GlTransitionType {
  return !!type && type in BODIES;
}

export const VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export function fragmentShader(type: GlTransitionType) {
  return `${COMMON}\nvoid main() {\n  vec3 col = vec3(0.0);\n${BODIES[type]}\n  col = grade(clamp(col, 0.0, 1.0), vUv);\n  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);\n}\n`;
}

/**
 * The same shader as SkSL for the native app's Skia preview (@shopify/react-native-skia,
 * RuntimeEffect): one source, so the phone draws exactly what the web preview and the export do.
 * Uniforms as in WebGL, plus uImgA / uImgB (each clip frame's size in pixels) and uSize (the
 * canvas size in pixels); uA / uB are image shaders of the two clips.
 */
/**
 * Phone videos are often stored sideways with a "rotate" flag; Skia hands over the stored (raw) frame.
 * orient() maps a point of the upright picture (0 – 1) to the raw frame. r = quarter turns clockwise
 * the raw frame must turn to stand upright (0, 1, 2, 3 for 0°, 90°, 180°, 270°).
 */
export const ORIENT_SKSL = `vec2 orient(vec2 f, float r) {
  if (r > 2.5) return vec2(1.0 - f.y, f.x);
  if (r > 1.5) return vec2(1.0 - f.x, 1.0 - f.y);
  if (r > 0.5) return vec2(f.y, 1.0 - f.x);
  return f;
}
`;

export function skslShader(type: GlTransitionType) {
  const common = COMMON
    .replace('precision highp float;\nvarying vec2 vUv;\nuniform sampler2D uA;\nuniform sampler2D uB;\n',
      `uniform shader uA;\nuniform shader uB;\nuniform vec2 uImgA;\nuniform vec2 uImgB;\nuniform vec2 uSize;\nuniform float uRotA;\nuniform float uRotB;\n${ORIENT_SKSL}`)
    .replace('texture2D(uA, clamp(f, 0.0, 1.0)).rgb', 'uA.eval(orient(clamp(f, 0.0, 1.0), uRotA) * uImgA).rgb')
    .replace('texture2D(uB, clamp(f, 0.0, 1.0)).rgb', 'uB.eval(orient(clamp(f, 0.0, 1.0), uRotB) * uImgB).rgb');
  return `${common}\nhalf4 main(float2 xy) {\n  vec2 vUv = xy / uSize;\n  vec3 col = vec3(0.0);\n${BODIES[type]}\n  col = grade(clamp(col, 0.0, 1.0), vUv);\n  return half4(clamp(col, 0.0, 1.0), 1.0);\n}\n`;
}
