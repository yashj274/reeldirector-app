import test from 'node:test';
import assert from 'node:assert/strict';
import { nextUnfilmedShotIndex } from '../src/shotFlow.ts';
import { isClipProgress, isClipStartTime, shouldAdvanceOnEndEvent } from '../src/reelPlayback.ts';

test('finishing the last scene does not wrap to an earlier retake', () => {
  const storyboard = [
    { status: 'retake' },
    { status: 'captured' },
    { status: 'captured' },
    { status: 'captured' },
  ];
  const clips = [0, 1, 2, 3].map((shot_index) => ({ shot_index }));

  assert.equal(nextUnfilmedShotIndex(storyboard, clips, 3), -1);
});

test('advancing skips filmed and skipped scenes but preserves later retakes', () => {
  const storyboard = [
    { status: 'retake' },
    { status: 'captured' },
    { status: 'skipped' },
    { status: 'retake' },
  ];
  const clips = [0, 1, 3].map((shot_index) => ({ shot_index }));

  assert.equal(nextUnfilmedShotIndex(storyboard, clips, 0), 3);
});

test('advances when a loaded clip ends even if saved duration metadata is longer', () => {
  assert.equal(shouldAdvanceOnEndEvent(false, 3, 4, 3), false);
  assert.equal(shouldAdvanceOnEndEvent(true, 3, 4, 3), true);
});

test('does not count a stale outgoing timestamp as progress in the new clip', () => {
  assert.equal(isClipStartTime(4.6, 0, 3.4), false);
  assert.equal(isClipStartTime(0.12, 0, 3.4), true);
  assert.equal(isClipStartTime(2.5, 2.3, 3.4), true);
  assert.equal(isClipProgress(4.6, 0, 3.4), false);
  assert.equal(isClipProgress(1.2, 0, 3.4), true);
});


test('a delayed end event cannot stop an incoming clip that has just started', () => {
  assert.equal(shouldAdvanceOnEndEvent(true, 0.15, 4.5, 4.5), false);
  assert.equal(shouldAdvanceOnEndEvent(true, 4.5, 4.5, 4.5), true);
});

test('Keep always marks a shot captured, even when the AI said retake_required', async () => {
  const { shotStatusAfterRating } = await import('../src/shotFlow.ts');
  assert.equal(shotStatusAfterRating('retake_required', true), 'captured');
  assert.equal(shotStatusAfterRating('retake_required', false), 'retake');
  assert.equal(shotStatusAfterRating('retake_optional', false), 'captured');
  assert.equal(shotStatusAfterRating(undefined, false), 'captured');
});

test('project progress counts any shot with a clip and enables editing once a clip exists', async () => {
  const { shotProgress } = await import('../src/shotFlow.ts');
  const storyboard = [{ status: 'retake' }, { status: 'pending' }, { status: 'skipped' }, { status: 'pending' }];
  const progress = shotProgress(storyboard, [{ shot_index: 0 }]);
  assert.equal(progress.filmed, 1);
  assert.equal(progress.skipped, 1);
  assert.equal(progress.total, 4);
  assert.equal(progress.canEdit, true);
  assert.equal(shotProgress(storyboard, []).canEdit, false);
});
