import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageOn, checkBirthDate, formatBirthInput, isAdultConfirmed, parseBirthDate } from '../src/ageGate.ts';

const today = new Date(Date.UTC(2026, 11, 11)); // 11 Dec 2026

test('18 exactly on the birthday, not a day before', () => {
  assert.equal(checkBirthDate('11/12/2008', today), 'adult');
  assert.equal(checkBirthDate('12/12/2008', today), 'child');
  assert.equal(ageOn(parseBirthDate('29/02/2000'), today), 26);
});

test('bad and future dates are refused', () => {
  for (const text of ['31/02/2000', '2000-01-01', '1/1/99', '', '00/10/1990']) assert.equal(checkBirthDate(text, today), 'invalid', text);
  assert.equal(checkBirthDate('01/01/2030', today), 'future');
  assert.equal(checkBirthDate('5.3.1990', today), 'adult');
});

test('typing helper and the stored confirmation', () => {
  assert.equal(formatBirthInput('05121995'), '05/12/1995');
  assert.equal(formatBirthInput('0512'), '05/12');
  assert.equal(formatBirthInput('05/1a2/19999'), '05/12/1999');
  assert.ok(isAdultConfirmed({ adult_confirmed_at: '2026-12-11T00:00:00Z' }));
  assert.ok(!isAdultConfirmed({}) && !isAdultConfirmed(null));
});
