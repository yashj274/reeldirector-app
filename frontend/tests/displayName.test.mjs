import test from 'node:test';
import assert from 'node:assert/strict';
import { displayFirstName } from '../src/displayName.ts';

test('greets by the first word of the profile name', () => {
  assert.equal(displayFirstName({ email: 'a@b.com', user_metadata: { name: 'Priya Shah' } }), 'Priya');
  assert.equal(displayFirstName({ email: 'yash@b.com', user_metadata: { full_name: 'Yash Jain' } }), 'Yash');
  assert.equal(displayFirstName({ email: 'x@b.com', user_metadata: { display_name: 'Sam', name: 'Samuel' } }), 'Sam');
});

test('never greets by an email or a piece of one', () => {
  assert.equal(displayFirstName({ email: 'yashwanth99@gmail.com', user_metadata: { name: 'yashw' } }), null);
  assert.equal(displayFirstName({ email: 'yashw@gmail.com', user_metadata: { name: 'yashw' } }), null);
  assert.equal(displayFirstName({ email: 'yashw@gmail.com', user_metadata: { name: 'yashw@gmail.com' } }), null);
  assert.equal(displayFirstName({ email: 'a@b.com', user_metadata: {} }), null);
  assert.equal(displayFirstName(null), null);
});
