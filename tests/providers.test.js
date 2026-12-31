import { test } from 'node:test';
import assert from 'node:assert/strict';
import { providerDiscovery } from '../backend/src/providers.js';
import { playProvider } from '../backend/src/rooms.js';

test('Vimeo only exposes public embeddable results and safe thumbnails', async (t) => {
  process.env.VIMEO_ACCESS_TOKEN = 'fixture';
  const video = {
    uri: '/videos/1234567',
    name: 'Ocean',
    status: 'available',
    duration: 91,
    privacy: { view: 'anybody', embed: 'public' },
    pictures: { sizes: [{ width: 300, link: 'https://i.vimeocdn.com/image.jpg' }] },
  };
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      data: [video, { ...video, privacy: { view: 'anybody', embed: 'whitelist' } }],
      paging: { next: '/next' },
    }),
  );
  const result = await providerDiscovery()({ mode: 'vimeo', q: 'blue & green' });
  assert.equal(result.items.length, 1);
  assert.equal(result.next, 2);
  assert.equal(result.items[0].duration, 'PT0H1M31S');
  assert.equal(result.items[0].url, 'https://vimeo.com/1234567');
  assert.equal(result.items[0].thumbnail, 'https://i.vimeocdn.com/image.jpg');
  assert.equal(new URL(mock.mock.calls[0].arguments[0]).searchParams.get('query'), 'blue & green');
});
test('Twitch uses one app token for streams, channels and public VODs', async (t) => {
  process.env.TWITCH_CLIENT_ID = 'client';
  process.env.TWITCH_CLIENT_SECRET = 'secret';
  const browse = providerDiscovery();
  const mock = t.mock.method(globalThis, 'fetch', async (url) => {
    const path = new URL(url).pathname;
    if (path === '/oauth2/token')
      return Response.json({ access_token: 'fixture', expires_in: 3600 });
    const data =
      path === '/helix/streams'
        ? [{ user_id: '32', user_login: 'live', title: 'Live' }]
        : path === '/helix/search/channels'
          ? [{ id: '12', broadcaster_login: 'demo', is_live: false }]
          : [
              {
                id: '321',
                viewable: 'public',
                duration: '1m2s',
                title: 'One',
                thumbnail_url: 'https://static-cdn.jtvnw.net/%{width}x%{height}.jpg',
              },
              { id: '322', viewable: 'private' },
            ];
    return Response.json({ data });
  });
  assert.equal((await browse({ mode: 'twitch' })).items[0].live, true);
  const result = await browse({ mode: 'twitch', q: 'demo' });
  assert.equal(result.items[0].offline, true);
  const vod = await browse({ mode: 'vod', channel: result.items[0].channelId });
  assert.equal(vod.items.length, 1);
  assert.equal(vod.items[0].url, 'https://www.twitch.tv/videos/321');
  assert.match(vod.items[0].thumbnail, /320x180/);
  assert.equal(mock.mock.calls.length, 4);
  assert.equal(new URL(mock.mock.calls[3].arguments[0]).searchParams.get('user_id'), '12');
});
test('play now reuses queued items and rejects unrelated URLs', () => {
  const room = { people: new Map(), playlist: [] };
  for (const url of [
    'https://vimeo.com/1234567',
    'https://www.twitch.tv/videos/321',
    'https://www.twitch.tv/demo',
  ]) {
    const data = { title: 'Demo', url };
    playProvider(room, 'host', data);
    playProvider(room, 'host', data);
    assert.equal(room.playback.playing, true);
    assert.equal(room.currentId, room.playlist.at(-1).id);
  }
  assert.equal(room.playlist.length, 3);
  assert.throws(() => playProvider(room, 'host', { title: 'Demo', url: 'https://other.test/' }));
});
