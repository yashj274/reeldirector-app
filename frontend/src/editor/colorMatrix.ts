// The web preview colours clips with CSS filters (looks.ts presetCss / adjustCss, PreviewStage clipCss).
// The native Skia preview cannot use CSS, so the same filter string becomes one 4×5 colour matrix
// (Skia's ColorMatrix: rows r, g, b, a; columns r, g, b, a, offset; offsets in 0 – 1), using the
// W3C filter-effects formulas. Filters apply left to right, like CSS. blur() is not a colour
// operation and is returned separately (in px).
export type ColorMatrix = number[]; // 20 values

export const IDENTITY_MATRIX: ColorMatrix = [
  1, 0, 0, 0, 0,
  0, 1, 0, 0, 0,
  0, 0, 1, 0, 0,
  0, 0, 0, 1, 0,
];

/** a · b (apply b first, then a), both 4×5. */
export function multiply(a: ColorMatrix, b: ColorMatrix): ColorMatrix {
  const out: number[] = new Array(20).fill(0);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      let sum = col === 4 ? a[row * 5 + 4] : 0;
      for (let k = 0; k < 4; k += 1) sum += a[row * 5 + k] * b[k * 5 + col];
      out[row * 5 + col] = sum;
    }
  }
  return out;
}

const rgb = (m: number[]): ColorMatrix => [
  m[0], m[1], m[2], 0, m[9] ?? 0,
  m[3], m[4], m[5], 0, m[10] ?? 0,
  m[6], m[7], m[8], 0, m[11] ?? 0,
  0, 0, 0, 1, 0,
];

function saturate(s: number) {
  return rgb([
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ]);
}

function hueRotate(degrees: number) {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return rgb([
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ]);
}

function sepia(amount: number) {
  const k = 1 - Math.min(1, Math.max(0, amount));
  return rgb([
    0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k,
    0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k,
    0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k,
  ]);
}

function grayscale(amount: number) {
  const k = 1 - Math.min(1, Math.max(0, amount));
  return rgb([
    0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k,
    0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k,
    0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k,
  ]);
}

const linear = (slope: number, offset: number) =>
  rgb([slope, 0, 0, 0, slope, 0, 0, 0, slope, offset, offset, offset]);

function parseAmount(raw: string, fallback: number) {
  const text = raw.trim();
  if (!text) return fallback;
  const value = parseFloat(text);
  if (!Number.isFinite(value)) return fallback;
  return text.endsWith('%') ? value / 100 : value;
}

function parseAngle(raw: string) {
  const text = raw.trim();
  const value = parseFloat(text);
  if (!Number.isFinite(value)) return 0;
  if (text.endsWith('rad')) return (value * 180) / Math.PI;
  if (text.endsWith('turn')) return value * 360;
  return value; // deg (or a bare number)
}

/** CSS filter string → colour matrix (+ any blur radius in px). Unknown functions are skipped. */
export function cssFilterMatrix(css: string | null | undefined): { matrix: ColorMatrix; blur: number } {
  let matrix = IDENTITY_MATRIX;
  let blur = 0;
  if (!css || css === 'none') return { matrix, blur };
  const pattern = /([a-z-]+)\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(css))) {
    const [, name, arg] = match;
    let step: ColorMatrix | null = null;
    if (name === 'brightness') step = linear(Math.max(0, parseAmount(arg, 1)), 0);
    else if (name === 'contrast') { const c = Math.max(0, parseAmount(arg, 1)); step = linear(c, 0.5 - 0.5 * c); }
    else if (name === 'saturate') step = saturate(Math.max(0, parseAmount(arg, 1)));
    else if (name === 'grayscale') step = grayscale(parseAmount(arg, 1));
    else if (name === 'sepia') step = sepia(parseAmount(arg, 1));
    else if (name === 'hue-rotate') step = hueRotate(parseAngle(arg));
    else if (name === 'invert') { const k = Math.min(1, Math.max(0, parseAmount(arg, 1))); step = linear(1 - 2 * k, k); }
    else if (name === 'opacity') { step = [...IDENTITY_MATRIX]; step[18] = Math.min(1, Math.max(0, parseAmount(arg, 1))); }
    else if (name === 'blur') blur += Math.max(0, parseFloat(arg) || 0);
    if (step) matrix = multiply(step, matrix);
  }
  return { matrix, blur };
}

/** Apply a matrix to one colour (0 – 1 channels); used by tests and the native fallbacks. */
export function applyMatrix(matrix: ColorMatrix, [r, g, b, a = 1]: number[]) {
  return [0, 1, 2, 3].map((row) =>
    matrix[row * 5] * r + matrix[row * 5 + 1] * g + matrix[row * 5 + 2] * b + matrix[row * 5 + 3] * a + matrix[row * 5 + 4]);
}

/** For a shader uniform: the four rows (r, g, b, a weights) and the offsets, as plain vec4s. */
export function shaderMatrix(matrix: ColorMatrix) {
  const row = (r: number) => [matrix[r * 5], matrix[r * 5 + 1], matrix[r * 5 + 2], matrix[r * 5 + 3]];
  return { m: [...row(0), ...row(1), ...row(2), ...row(3)], o: [matrix[4], matrix[9], matrix[14], matrix[19]] };
}
