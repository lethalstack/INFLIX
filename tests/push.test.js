import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { ensureAuthSchema, getAuthDb, closeAuthDb } from '../backend/src/database/db.js';
import { partyReceipt, registerPush, deliverBatch, scheduleReminders, queueRoom } from '../backend/src/push.js';
import { worldAction } from '../backend/src/world/service.js';

test('alerts target the right devices, skip edits and reads, and retire expired subscriptions', async (t) => {
  Object.assign(process.env, {
    TURSO_DATABASE_URL: 'file:' + mkdtempSync(tmpdir() + '/push-') + '/test.db',
    TURSO_AUTH_TOKEN: 'test',
    AUTH_TOKEN_PEPPER: randomUUID(),
    VAPID_PUBLIC_KEY: 'mock',
    VAPID_PRIVATE_KEY: 'mock',
    VAPID_SUBJECT: 'https://inflix.live',
  });
  await ensureAuthSchema();
  t.after(closeAuthDb);
  const sql = (sql, ...args) => getAuthDb().execute({ sql, args });
  const act = (user, action, id = '', data = {}) => worldAction(user, { action, id, ...data });
  const endpoint = (id) => 'https://fcm.googleapis.com/fcm/send/' + id;
  const devices = ['a', 'b', 'c', 'guest'];
  for (const id of devices) {
    const guest = id === 'guest';
    if (!guest) {
      await sql(
        'INSERT INTO auth_users(id,email,display_name,created_at,updated_at) VALUES(?,?,?,0,0)',
        id,
        id + '@example.test',
        id,
      );
      await sql(
        'INSERT INTO auth_sessions(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,unixepoch()+3600,0)',
        id,
        id,
        id,
      );
    }
    const roomKey = createHash('sha256')
      .update('ABCDEF:' + id)
      .digest('hex');
    const subscription = {
      endpoint: endpoint(id),
      keys: { auth: 'a'.repeat(22), p256dh: 'b'.repeat(87) },
    };
    const req = { body: { device: randomUUID(), subscription, roomKey }, headers: {} };
    const result = await registerPush(
      req,
      { json: (data) => data },
      guest ? null : { sessionId: id, user: { id } },
    );
    assert.equal(result.ok, true);
  }
  const delivered = [];
  const send = async (sub, payload) => delivered.push([sub.endpoint, JSON.parse(payload)]);
  const post = { title: 'Triplar', genre: 'Action', language: 'English', invitation: 'Tonight?' };
  await act('a', 'save', '', post);
  const id = (await act('b', 'view', '', { section: 'Discovery' })).posts[0].id;
  await deliverBatch(send);
  assert.deepEqual(delivered.map(([url]) => url).sort(), devices.slice(1).map(endpoint));
  assert.match(delivered[0][1].body, /Triplar/);
  await act('a', 'save', id, post);
  await scheduleReminders();
  assert.equal(await deliverBatch(send), 0);
  await sql('UPDATE world_posts SET expires_at=? WHERE id=?', Date.now() + 10800000, id);
  await scheduleReminders();
  delivered.length = 0;
  await deliverBatch(send);
  assert.deepEqual(delivered.map(([url]) => url).sort(), devices.slice(1).map(endpoint));
  assert.match(delivered[0][1].title, /Triplar/);
  assert.match(delivered[0][1].body, /3 hours/);
  await scheduleReminders();
  assert.equal(await deliverBatch(send), 0);
  await act('b', 'interest', id);
  const pair = (await act('a', 'view', '', { section: 'Requests' })).requests[0].id;
  await act('a', 'accept', pair);
  await act('a', 'profile', '', { name: 'Rakesh', visible: true });
  await sql("UPDATE world_profiles SET seen=0 WHERE user='a'");
  delivered.length = 0;
  await act('a', 'heartbeat');
  await deliverBatch(send);
  assert.deepEqual(
    delivered.map(([url]) => url),
    [endpoint('b')],
  );
  assert.match(delivered[0][1].title, /Rakesh is online/);
  delivered.length = 0;
  await act('a', 'party', '', { receipt: partyReceipt('b') });
  assert.equal(await deliverBatch(send), 0);
  const receipt = partyReceipt('a');
  await act('a', 'party', '', { receipt });
  await deliverBatch(send);
  assert.deepEqual(delivered.map(([url]) => url), [endpoint('b')]);
  assert.equal(delivered[0][1].kind, 'party');
  assert.match(delivered[0][1].title, /Rakesh/);
  assert.equal(delivered[0][1].user, undefined);
  await act('a', 'party', '', { receipt });
  assert.equal(await deliverBatch(send), 0);
  await sql("UPDATE world_profiles SET seen=0 WHERE user='a'");
  await act('a', 'heartbeat');
  assert.equal(await deliverBatch(send), 0);
  await act('b', 'profile', '', { name: 'Hidden', visible: false });
  await sql("UPDATE world_profiles SET seen=0 WHERE user='b'");
  await act('b', 'heartbeat');
  assert.equal(await deliverBatch(send), 0);
  await act('a', 'send', pair, { body: 'private text' });
  delivered.length = 0;
  const queuedAt = Date.now();
  assert.equal(
    await deliverBatch(async () => {
      throw Object.assign(Error('Temporary failure'), { statusCode: 503 });
    }),
    1,
  );
  const retry = (await sql('SELECT attempts,due FROM push_jobs')).rows[0];
  assert.equal(retry.attempts, 1);
  assert.ok(retry.due > queuedAt);
  await sql('UPDATE push_jobs SET due=0');
  await deliverBatch(send);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0][0], endpoint('b'));
  assert.match(delivered[0][1].title, /Rakesh/);
  assert.doesNotMatch(JSON.stringify(delivered), /private text/);
  await act('a', 'send', pair, { body: 'read immediately' });
  const through = (await act('b', 'view', pair, { section: 'Connections' })).messages.at(-1).id;
  await act('b', 'read', pair, { through });
  await deliverBatch(send);
  await act('a', 'send', pair, { body: 'signed out' });
  await sql("UPDATE auth_sessions SET revoked_at=1 WHERE id='b'");
  await deliverBatch(send);
  assert.equal(delivered.length, 1);
  await queueRoom(
    'ABCDEF',
    [
      { id: 'a', token: 'a' },
      { id: 'guest', token: 'guest' },
    ],
    { personId: 'a', at: Date.now(), id: randomUUID() },
  );
  await deliverBatch(async (sub) => {
    assert.equal(sub.endpoint, endpoint('guest'));
    throw Object.assign(Error('expired'), { statusCode: 410 });
  });
  assert.equal((await sql('SELECT count(*) AS n FROM push_devices')).rows[0].n, 3);

  await act('a', 'save', '', { ...post, title: 'Moon', preferred: 'Tonight' });
  delivered.length = 0;
  await deliverBatch(send);
  assert.match(delivered[0][1].body, /Moon” tonight/);
  await sql("UPDATE world_posts SET expires_at=? WHERE title='Moon'", Date.now() + 7200000);
  await scheduleReminders();
  await sql("UPDATE world_posts SET closed=1 WHERE title='Moon'");
  delivered.length = 0;
  assert.ok((await deliverBatch(send)) > 0);
  assert.equal(delivered.length, 0);
});

test('closed app shows World alerts and opens Connections when tapped', async () => {
  const { runInNewContext } = await import('node:vm');
  const { readFileSync } = await import('node:fs');
  const listeners = {};
  let shown, opened;
  const self = {
    addEventListener: (name, fn) => {
      listeners[name] = fn;
    },
    clients: {
      matchAll: async () => [],
      openWindow: async (url) => {
        opened = url;
      },
    },
    registration: {
      showNotification: async (title, options) => {
        shown = { title, ...options };
      },
    },
  };
  runInNewContext(
    readFileSync(new URL('../frontend/public/stream-sw.js', import.meta.url), 'utf8'),
    { self },
  );
  for (const kind of ['direct', 'online', 'party']) {
    let task;
    const waitUntil = (promise) => {
      task = promise;
    };
    listeners.push({
      data: { json: () => ({ kind, title: kind, body: 'Tap to chat' }) },
      waitUntil,
    });
    await task;
    assert.equal(shown.title, kind);
    opened = null;
    listeners.notificationclick({ notification: { ...shown, close() {} }, waitUntil });
    await task;
    assert.equal(opened, '/#alert-direct');
  }
});
