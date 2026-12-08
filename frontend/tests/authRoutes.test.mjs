import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicRoute } from '../src/authRoutes.ts';

test('only sign-in, link handling and legal pages are public', () => {
  assert.equal(isPublicRoute([]), true);
  assert.equal(isPublicRoute(['(auth)', 'login']), true);
  assert.equal(isPublicRoute(['(auth)', 'reset-password']), true);
  assert.equal(isPublicRoute(['auth', 'callback']), true);
  assert.equal(isPublicRoute(['privacy']), true);
  assert.equal(isPublicRoute(['terms']), true);
  for (const route of [['(tabs)', 'dashboard'], ['project', '[id]'], ['project', '[id]', 'camera'], ['admin'], ['studio'], ['settings', 'language']]) {
    assert.equal(isPublicRoute(route), false, route.join('/'));
  }
});
