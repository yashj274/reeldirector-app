import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { GL_STYLE_TYPES, GL_TYPES, skslShader } from '../src/editor/glTransitions.ts';

const require = createRequire(import.meta.url);

test('every transition and style shader compiles as SkSL for the native Skia preview', async () => {
  const CanvasKitInit = require('canvaskit-wasm');
  const CanvasKit = await CanvasKitInit();
  const types = [...GL_TYPES, ...GL_STYLE_TYPES];
  assert.ok(types.length >= 35); // 21 pro transitions + 16 clip styles
  for (const type of types) {
    const errors = [];
    const effect = CanvasKit.RuntimeEffect.Make(skslShader(type), (error) => errors.push(error));
    assert.ok(effect, `${type}: ${errors.join(' ')}`);
    effect.delete();
  }
});
