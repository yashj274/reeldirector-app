import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mediaContentType } from '../src/mediaTypes.ts';

test('picker labels that are already media types are kept', () => {
  assert.equal(mediaContentType('audio', 'audio/x-m4a', 'song.m4a'), 'audio/x-m4a');
  assert.equal(mediaContentType('video', 'video/webm;codecs=vp9', 'take.webm'), 'video/webm');
  assert.equal(mediaContentType('image', 'image/png', 'a.png'), 'image/png');
});

test('unknown or empty labels become a media type the bucket accepts', () => {
  assert.equal(mediaContentType('audio', 'application/octet-stream', 'My Song.MP3'), 'audio/mpeg');
  assert.equal(mediaContentType('audio', '', 'beat.m4a'), 'audio/mp4');
  assert.equal(mediaContentType('audio', undefined, 'track.mp4'), 'audio/mp4');
  assert.equal(mediaContentType('video', 'application/octet-stream', 'IMG_1234.MOV'), 'video/quicktime');
  assert.equal(mediaContentType('image', null, 'photo.HEIC'), 'image/heic');
  assert.equal(mediaContentType('audio', 'text/html', 'page.html'), 'audio/mpeg');
  for (const kind of ['video', 'audio', 'image']) {
    assert.ok(mediaContentType(kind, 'application/octet-stream', 'noextension').startsWith(`${kind}/`));
  }
});
