import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEmbedUrl, isValidRef } from './embed.ts';

test('références vidéo : formats acceptés et refusés', () => {
  assert.ok(isValidRef('youtube_video', 'fFlOTEiQ9x0'));
  assert.ok(!isValidRef('youtube_video', 'trop-court'));
  assert.ok(isValidRef('twitch_channel', 'esl_csgo'));
  assert.ok(!isValidRef('twitch_channel', 'a b'));
  assert.ok(isValidRef('twitch_video', '123456789'));
  assert.ok(!isValidRef('twitch_video', '12ab'));
  assert.ok(isValidRef('hls', 'https://exemple.com/flux.m3u8'));
  assert.ok(!isValidRef('hls', 'http://exemple.com/flux.m3u8'));
  assert.ok(!isValidRef('hls', 'https://x.com/"><script>'));
});

test('URL d’intégration officielle', () => {
  assert.equal(buildEmbedUrl('twitch_channel', 'esl_csgo', { parent: 'localhost' }), 'https://player.twitch.tv/?channel=esl_csgo&parent=localhost&autoplay=false');
  assert.equal(buildEmbedUrl('youtube_video', 'fFlOTEiQ9x0', { parent: 'x', start: 90 }), 'https://www.youtube-nocookie.com/embed/fFlOTEiQ9x0?rel=0&start=90');
  assert.match(buildEmbedUrl('twitch_video', '123456789', { parent: 'x', start: 3725 }) ?? '', /time=1h2m5s/);
});

test('référence invalide ou HLS : aucune URL d’iframe', () => {
  assert.equal(buildEmbedUrl('youtube_video', 'invalide', { parent: 'x' }), null);
  assert.equal(buildEmbedUrl('hls', 'https://exemple.com/a.m3u8', { parent: 'x' }), null);
});
