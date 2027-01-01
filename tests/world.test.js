import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { ensureAuthSchema, getAuthDb, closeAuthDb } from '../backend/src/database/db.js';
import { worldAction, cleanWorld } from '../backend/src/world/service.js';
process.env.TURSO_DATABASE_URL = 'file:' + mkdtempSync(tmpdir() + '/world-') + '/test.db';
process.env.TURSO_AUTH_TOKEN = 'test';
test('World: ownership, isolated pairs, hide, expiry and reconnection', async (t) => {
  await ensureAuthSchema();
  const db = getAuthDb();
  t.after(closeAuthDb);
  for (const u of ['a', 'b', 'c', 'd'])
    await db.execute({
      sql: 'INSERT INTO auth_users(id,email,display_name,created_at,updated_at) VALUES(?,?,?,0,0)',
      args: [u, u + '@test.com', u],
    });
  let now = 1000;
  const act = (user, action, id = '', data = {}) =>
    worldAction(user, { acceptTerms:true, action, id, ...data }, () => now);
  const view = (user, section, id) => act(user, 'view', id, { section, sent: user !== 'a' });
  const post = { title: 'Moon', genre: 'Drama', language: 'English', invitation: 'Tonight?' };
  await assert.rejects(act('a', 'save', '', { ...post, invitation: 'x'.repeat(201) }));
  await assert.rejects(act('a', 'profile', '', { name: 'Alex', bio: 'alex@example.com' }));
  for (const social of ['javascript:alert(1)', 'https://name:secret@example.com', 'invalid'])
    await assert.rejects(act('a', 'profile', '', { name: 'Alex', social }));
  await act('a', 'profile', '', { name: 'Alex', country: 'IN', visible: false,
    social: 'https://instagram.com/alex', social2: 'https://discord.gg/example' });
  const video = { ...post, video: '1', title: 'Space facts', genre: 'YouTube',
    poster: 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg' };
  await assert.rejects(act('a', 'save', '', { ...video, poster: 'https://bad.example/image.jpg' }));
  await act('a', 'save', '', video);
  const shared = (await view('b', 'Discovery')).posts[0];
  assert.equal(shared.video, 1);
  assert.equal(shared.poster, video.poster);
  await act('a', 'save', shared.id, { ...video, poster: '' });
  assert.equal((await view('b', 'Discovery')).posts[0].poster, null);
  await act('a', 'close', shared.id);
  await act('a', 'save', '', post);
  await assert.rejects(act('a', 'save', '', post));
  const id = (await view('b', 'Discovery')).posts[0].id;
  const author = (await view('b', 'Discovery')).people.a;
  assert.equal(author.seen, null);
  assert.equal(author.social, 'https://instagram.com/alex');
  assert.equal(author.social2, 'https://discord.gg/example');
  await assert.rejects(act('b', 'close', id));
  await assert.rejects(act('b', 'save', id, post));
  await act('d', 'interest', id);
  await act('d', 'cancel', (await view('d', 'Requests')).requests[0].id);
  await act('d', 'interest', id);
  const pending = (await view('d', 'Requests')).requests.find((r) => r.status === 'Pending');
  await act('a', 'decline', pending.id);
  assert.equal((await view('d', 'Connections')).connections.length, 0);
  await act('d', 'clearRequests', '', {scope:'incoming'});
  assert.equal((await view('d','Requests')).requests.length, 2);
  await act('d', 'clearRequests', '', {scope:'both'});
  assert.equal((await view('d','Requests')).requests.length, 0);
  assert.equal((await view('a','Requests')).requests.length, 2);
  await act('d', 'hide', id);
  assert.equal((await view('d', 'Discovery')).posts.length, 0);
  for (const u of ['b', 'c']) await act(u, 'interest', id);
  await assert.rejects(act('b', 'interest', id));
  const requests = (await view('a', 'Requests')).requests;
  const pair = requests.find((r) => r.sender === 'b').id;
  await assert.rejects(act('b', 'accept', pair));
  await assert.rejects(act('a', 'send', pair, { body: 'Hi' }));
  const attempts = await Promise.allSettled([act('a', 'accept', pair), act('a', 'accept', pair)]);
  assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
  await act('a', 'accept', requests.find((r) => r.sender === 'c').id);
  assert.equal((await view('a', 'Connections')).connections.length, 2);
  await assert.rejects(act('a', 'accept', pair));
  await act('a', 'send', pair, { body: 'First' });
  now += 500;
  await act('b', 'send', pair, { body: 'Second' });
  await assert.rejects(act('c', 'send', pair, { body: 'Third' }));
  assert.equal((await view('c', 'Connections', pair)).messages, undefined);
  const thread = await view('b', 'Connections', pair);
  assert.equal(thread.connections[0].preview, 'Second');
  assert.equal(thread.connections[0].unread, 1);
  assert.equal((await act('b', 'unread')).unread, 1);
  await act('a', 'send', pair, { body: 'Another message' });
  assert.equal((await act('b', 'unread')).unread, 2);
  assert.equal((await act('c', 'unread')).unread, 0);
  const through = thread.messages.at(-1).id;
  await assert.rejects(act('c', 'read', pair, { through }));
  await act('b', 'read', pair, { through });
  assert.equal((await act('b', 'unread')).unread, 1);
  await act('b', 'read', pair, { through: (await view('b', 'Connections', pair)).messages.at(-1).id });
  assert.equal((await act('b', 'unread')).unread, 0);
  assert.equal((await view('b', 'Connections')).connections[0].unread, 0);
  assert.equal((await view('a', 'Connections')).connections[0].unread, 1);
  now += 86400000 - 500;
  assert.deepEqual(
    (await view('b', 'Connections', pair)).messages.map((m) => m.body),
    ['Second', 'Another message'],
  );
  await assert.rejects(act('d', 'interest', id));
  await cleanWorld(now);
  assert.equal((await db.execute('SELECT * FROM world_messages')).rows.length, 2);
  const react = {messageId: through, emoji:'😂'};
  await assert.rejects(act('c','react',pair,react));
  await assert.rejects(act('a','react',pair,{...react,emoji:'bad'}));
  await act('a','react',pair,react);
  assert.deepEqual((await view('b','Connections',pair)).messages[0].reactions, {a:'😂'});
  await act('a','react',pair,{...react,emoji:null});
  assert.deepEqual((await view('b','Connections',pair)).messages[0].reactions, {});
  await assert.rejects(act('c','clearChat',pair));
  await act('b','clearChat',pair);
  assert.equal((await view('b','Connections',pair)).messages.length,0);
  assert.equal((await view('b','Connections',pair)).connections[0].preview,null);
  assert.equal((await view('a','Connections',pair)).messages.length,2);
  await act('a','send',pair,{body:'Fresh'});
  assert.deepEqual((await view('b','Connections',pair)).messages.map(m=>m.body),['Fresh']);
  await act('b', 'remove', pair);
  await assert.rejects(act('a', 'send', pair, { body: 'No' }));
  await act('a', 'save', '', post);
  await act('b', 'interest', (await view('b', 'Discovery')).posts[0].id);
  const next = (await view('a', 'Requests')).requests[0].id;
  await act('a', 'accept', next);
  assert.deepEqual((await view('b', 'Connections', next)).messages, []);
});

test('World rejects guest access before reading data', async () => {
  const { worldHandler } = await import('../backend/src/world/http.js');
  const res = {
    setHeader() {},
    status(code) {
      this.code = code;
      return this;
    },
    json() {},
  };
  await worldHandler(
    {
      method: 'POST',
      protocol: 'http',
      headers: { origin: 'http://localhost', host: 'localhost' },
      body: { action: 'view', section: 'Discovery' },
    },
    res,
  );
  assert.equal(res.code, 401);
});

test('World poster lookup filters unrelated results and untrusted images', async () => {
  const { lookupPosters, validPoster } = await import('../backend/src/world/posters.js');
  const poster = 'https://m.media-amazon.com/images/M/example123._V1_.jpg';
  const results = await lookupPosters('Test Example', async () => ({
    ok: true,
    json: async () => ({
      d: [
        { l: 'Test Example', qid: 'movie', y: 2005, i: { imageUrl: poster } },
        { l: 'Test Example', qid: 'tvMiniSeries', y: 2020, i: { imageUrl: poster } },
        { l: 'Other', qid: 'person', i: { imageUrl: poster } },
        { l: 'Invalid', qid: 'movie', i: { imageUrl: 'https://example.org/test.jpg' } },
      ],
    }),
  }));
  assert.deepEqual(
    results.map((x) => x.type),
    ['Movie', 'Series'],
  );
  assert.ok(results.every((x) => validPoster(x.poster)));
  assert.equal(validPoster('https://m.media-amazon.com.example.org/images/M/example.jpg'), false);
});
