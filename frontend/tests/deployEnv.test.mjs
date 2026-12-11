import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataConfig } from '../src/deployEnv.ts';

const REAL = { supabaseUrl: 'https://real.supabase.co', supabaseKey: 'sb_publishable_real' };
const extra = { backendUrl: 'https://reeldirector-api.onrender.com', supabaseUrl: REAL.supabaseUrl };

test('production and phone builds use the real data', () => {
  const config = dataConfig({ ...extra, deployEnv: 'production' }, REAL);
  assert.deepEqual(config, { isPreview: false, supabaseUrl: REAL.supabaseUrl, supabaseKey: REAL.supabaseKey, apiUrl: extra.backendUrl });
  assert.equal(dataConfig(extra, REAL).isPreview, false);
});

test('a preview build never connects to the real data, even when the real values are present', () => {
  const config = dataConfig({ ...extra, deployEnv: 'preview' }, REAL);
  assert.deepEqual(config, { isPreview: true, supabaseUrl: '', supabaseKey: '', apiUrl: '' });
});

test('a preview build uses separate preview resources when they are set', () => {
  const config = dataConfig({ ...extra, deployEnv: 'preview', previewSupabaseUrl: 'https://preview.supabase.co', previewSupabaseKey: 'k', previewApiUrl: 'https://preview-api' }, REAL);
  assert.equal(config.supabaseUrl, 'https://preview.supabase.co');
  assert.equal(config.apiUrl, 'https://preview-api');
});
