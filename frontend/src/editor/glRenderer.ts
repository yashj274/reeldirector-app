// Web only: draws a pro transition between two <video>/<img> sources onto a canvas.
import { IDENTITY, type MotionState } from './motion';
import { fragmentShader, glitchBands, isGlType, VERTEX_SHADER, type GlTransitionType } from './glTransitions';

type Source = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

function sourceSize(source: Source) {
  if (source instanceof HTMLVideoElement) return { width: source.videoWidth, height: source.videoHeight };
  if (source instanceof HTMLImageElement) return { width: source.naturalWidth, height: source.naturalHeight };
  return { width: source.width, height: source.height };
}

/** How much of the source the frame shows on each axis (object-fit cover/contain). */
export function fitScale(sourceWidth: number, sourceHeight: number, width: number, height: number, fit: 'cover' | 'contain') {
  if (!sourceWidth || !sourceHeight) return [1, 1];
  const frame = width / height;
  const media = sourceWidth / sourceHeight;
  return fit === 'cover'
    ? [Math.min(1, frame / media), Math.min(1, media / frame)]
    : [Math.max(1, frame / media), Math.max(1, media / frame)];
}

const HSL_NONE: readonly number[] = new Array(24).fill(0);
const WHEELS_NONE: readonly number[] = new Array(6).fill(0);
const CURVES_NONE: readonly number[] = new Array(12).fill(0);

export class GlCompositor {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private programs = new Map<GlTransitionType, WebGLProgram>();
  private textures: WebGLTexture[] = [];

  constructor(canvas?: HTMLCanvasElement) {
    this.canvas = canvas || document.createElement('canvas');
    this.gl = (this.canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false })
      || this.canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    const gl = this.gl;
    if (!gl) return;
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (let unit = 0; unit < 2; unit += 1) {
      const texture = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      this.textures.push(texture);
    }
  }

  get ready() { return !!this.gl; }

  private program(type: GlTransitionType) {
    const gl = this.gl!;
    const cached = this.programs.get(type);
    if (cached) return cached;
    const compile = (kind: number, source: string) => {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Transition shader ${type}: ${gl.getShaderInfoLog(shader)}`);
      return shader;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentShader(type)));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Transition program ${type}: ${gl.getProgramInfoLog(program)}`);
    this.programs.set(type, program);
    return program;
  }

  /** Draw one frame. Returns false if WebGL is unavailable or a source cannot be read. */
  draw(
    type: string, progress: number, a: Source | null, b: Source | null, width: number, height: number, fit: 'cover' | 'contain',
    motion: [MotionState, MotionState] = [IDENTITY, IDENTITY],
    /** Adjust: [tint, highlights, shadows, vignette, sharpen], each -1 – 1 (vignette, sharpen 0 – 1). */
    grade: readonly number[] = [0, 0, 0, 0, 0],
    /** Adjust → HSL: 8 colours × [hue, saturation, lightness], each -1 – 1. */
    hsl: readonly number[] = HSL_NONE,
    /** Adjust → colour wheels: [shadow hue, amount, mid hue, amount, highlight hue, amount], 0 – 1. */
    wheels: readonly number[] = WHEELS_NONE,
    /** Adjust → curves: RGB, red, green, blue × 3 point offsets, each -0.25 – 0.25. */
    curves: readonly number[] = CURVES_NONE,
  ) {
    const gl = this.gl;
    if (!gl || !isGlType(type)) return false;
    const pixelWidth = Math.max(1, Math.round(width));
    const pixelHeight = Math.max(1, Math.round(height));
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    const program = this.program(type);
    gl.useProgram(program);
    const fits: number[][] = [];
    try {
      [a, b].forEach((source, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[unit]);
        const size = source ? sourceSize(source) : { width: 0, height: 0 };
        if (source && size.width) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        fits.push(fitScale(size.width, size.height, width, height, fit));
      });
    } catch {
      return false; // a frame from another origin without CORS: the caller falls back to plain layers
    }
    const at = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform1i(at('uA'), 0);
    gl.uniform1i(at('uB'), 1);
    gl.uniform2f(at('uFitA'), fits[0][0], fits[0][1]);
    gl.uniform2f(at('uFitB'), fits[1][0], fits[1][1]);
    gl.uniform3f(at('uMotA'), motion[0].scale - 1, motion[0].x, motion[0].y);
    gl.uniform3f(at('uMotB'), motion[1].scale - 1, motion[1].x, motion[1].y);
    gl.uniform1f(at('p'), progress);
    gl.uniform1f(at('asp'), width / height);
    gl.uniform1f(at('H'), height);
    gl.uniform4f(at('uGrade'), grade[0] || 0, grade[1] || 0, grade[2] || 0, grade[3] || 0);
    gl.uniform1f(at('uSharp'), grade[4] || 0);
    gl.uniform1fv(at('uHsl[0]'), new Float32Array(hsl.length === 24 ? hsl : HSL_NONE));
    gl.uniform1fv(at('uWheels[0]'), new Float32Array(wheels.length === 6 ? wheels : WHEELS_NONE));
    gl.uniform1fv(at('uCurves[0]'), new Float32Array(curves.length === 12 ? curves : CURVES_NONE));
    if (type === 'glitch') {
      const bands = glitchBands(progress);
      gl.uniform1fv(at('uOff[0]'), new Float32Array(bands.offsets));
      gl.uniform1fv(at('uShow[0]'), new Float32Array(bands.showB));
    }
    const position = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
}

let shared: GlCompositor | null = null;
/** One small offscreen renderer for gallery tiles. */
export function sharedCompositor() {
  if (!shared && typeof document !== 'undefined') shared = new GlCompositor();
  return shared;
}
