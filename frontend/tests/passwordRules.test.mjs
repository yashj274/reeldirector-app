import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwordProblem } from '../src/passwordRules.ts';

test('weak passwords are refused, decent ones pass', () => {
  for (const weak of ['short', '1234567', 'password', 'Password', '12345678', 'aaaaaaaaaa', 'qwerty123']) {
    assert.ok(passwordProblem(weak), weak);
  }
  assert.ok(passwordProblem('yashjain2026', 'yashjain@example.com'), 'email name');
  assert.equal(passwordProblem('mango rain 42 jump'), null);
  assert.equal(passwordProblem('Tr1cky-Cat-9', 'yash@example.com'), null);
});
