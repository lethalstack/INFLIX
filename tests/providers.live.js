// Opt-in smoke checks: node --env-file=.env --test tests/providers.live.js
// Only public metadata is requested. Credentials and response bodies stay private.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { providerDiscovery } from '../backend/src/providers.js';

test('Vimeo live public search', async () => {
  const browse = providerDiscovery();
  const { items } = await browse({ mode: 'vimeo', q: 'nature' });
  assert.ok(items.length, 'Expected public embeddable Vimeo results');
  assert.ok(
    items.some((item) => item.title && item.thumbnail && item.url.startsWith('https://vimeo.com/')),
  );
});
test('Twitch live discovery, channel search and VOD lookup', async () => {
  const browse = providerDiscovery();
  const { items } = await browse({ mode: 'twitch' });
  assert.ok(items.some((item) => item.live && item.thumbnail));
  const { items: channels } = await browse({ mode: 'twitch', q: items[0].id });
  const channel = channels.find((item) => item.channelId === items[0].channelId);
  assert.ok(channel);
  const { items: videos } = await browse({ mode: 'vod', channel: channel.channelId });
  assert.ok(videos.every((item) => item.url.startsWith('https://www.twitch.tv/videos/')));
});
