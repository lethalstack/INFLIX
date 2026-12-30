import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discovery } from '../backend/src/youtube.js';
import { playDiscovery } from '../backend/src/rooms.js';

test('autoplay checks the host, tail and paused revision before starting once', () => {
  const room = {
    people: new Map(),
    playlist: [{ id: 'last' }],
    hostId: 'host',
    currentId: 'last',
    playback: { playing: false, updatedAt: 123 },
  };
  const data = { video: 'abcdefghijk', title: 'Next', after: { id: 'last', revision: 123 } };
  assert.throws(() => playDiscovery(room, 'guest', data), /cancelled/);
  room.playlist.push({ id: 'manual' });
  assert.throws(() => playDiscovery(room, 'host', data), /cancelled/);
  room.playlist.pop();
  assert.throws(
    () => playDiscovery(room, 'host', { ...data, after: { id: 'last', revision: 124 } }),
    /cancelled/,
  );
  playDiscovery(room, 'host', data);
  assert.equal(room.playback.playing, true);
  assert.equal(room.currentId, room.playlist[1].id);
  assert.throws(() => playDiscovery(room, 'host', data), /cancelled/);
  assert.equal(room.playlist.length, 2);
});

test('discovery shares requests, filters the source and handles disabled comments', async (t) => {
  const old = process.env.YOUTUBE_API_KEY;
  delete process.env.YOUTUBE_API_KEY;
  t.after(() => {
    if (old === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = old;
  });
  const browse = discovery();
  const args = { mode: 'related', id: 'abcdefghijk' };
  await assert.rejects(browse(args), /set up/);
  process.env.YOUTUBE_API_KEY = 'fixture';
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls++;
    if (url.includes('commentThreads'))
      return Response.json(
        { error: { errors: [{ reason: 'commentsDisabled' }] } },
        { status: 403 },
      );
    if (url.includes('/search?'))
      return Response.json({
        items: [args.id, '12345678901'].map((videoId) => ({ id: { videoId } })),
      });
    return Response.json({
      items: [
        {
          id: '12345678901',
          snippet: { title: 'Test' },
          status: { embeddable: true },
          contentDetails: { duration: 'PT2M' },
        },
      ],
    });
  });
  const [first, second] = await Promise.all([browse(args), discovery()(args)]);
  assert.deepEqual(first, second);
  assert.equal(first.items[0].id, '12345678901');
  for (let i = 0; i < 20; i++) assert.deepEqual(await browse(args), first);
  assert.equal(calls, 3);
  await assert.rejects(browse({ ...args, mode: 'comments', order: 'time' }), /turned off/);
});

test('related videos fall back to channel uploads when search quota runs out', async (t) => {
  const old = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = 'fixture';
  t.after(() => {
    if (old === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = old;
  });
  let searches = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('/search?')) {
      searches++;
      return Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 });
    }
    if (url.includes('/channels?'))
      return Response.json({
        items: [{ contentDetails: { relatedPlaylists: { uploads: 'playlist' } } }],
      });
    if (url.includes('/playlistItems?'))
      return Response.json({ items: [{ contentDetails: { videoId: 'nextVideo01' } }] });
    return Response.json({
      items: [
        {
          id: 'nextVideo01',
          snippet: { title: 'Channel fixture', channelId: 'channel' },
          status: { embeddable: true },
          contentDetails: { duration: 'PT2M' },
        },
      ],
    });
  });
  const browse = discovery();
  for (const mode of ['channel', 'related']) {
    const result = await browse({ mode, id: 'sourceVid01' });
    assert.equal(result.items[0].id, 'nextVideo01');
  }
  assert.equal(searches, 1);
  await assert.rejects(browse({ mode: 'search', q: 'new query' }), /limit reached/);
});
