import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// moodFromTemplate lives in a React Native screen; evaluate just that function here.
const source = readFileSync(new URL('../src/screens/NewProjectScreen.tsx', import.meta.url), 'utf8');
const moods = source.match(/const MOODS = (\[[^\]]*\]);/)[1];
const body = source.match(/export function moodFromTemplate\(value: string \| undefined\): string \{([\s\S]*?)\n\}/)[1];
const moodFromTemplate = new Function('value', `const MOODS = ${moods};${body}`);

test('template moods map to one of the six app moods', () => {
  assert.equal(moodFromTemplate('Emotional • Romantic'), 'Emotional');
  assert.equal(moodFromTemplate('Adventure • Wide'), 'Energetic');
  assert.equal(moodFromTemplate('Warm • Macro'), 'Warm');
  assert.equal(moodFromTemplate('Bold • Editorial'), 'Energetic');
  assert.equal(moodFromTemplate('High Energy'), 'Energetic');
  assert.equal(moodFromTemplate('Luxury • Spacious'), 'Luxury');
  assert.equal(moodFromTemplate('Clean • Premium'), 'Minimal');
  assert.equal(moodFromTemplate('Fast • Bold'), 'Energetic');
  assert.equal(moodFromTemplate(undefined), 'Cinematic');
});
