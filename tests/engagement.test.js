import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { ensureAuthSchema, getAuthDb, closeAuthDb } from '../backend/src/database/db.js';
import { preferences, emailHandler } from '../backend/src/engagement/http.js';
import { checkDelivery, mailTick, mailConfig } from '../backend/src/engagement/worker.js';
import { worldAction } from '../backend/src/world/service.js';
import { deliverBatch } from '../backend/src/push.js';

const config = { origin: 'https://inflix.example', key: 'test', from: 'hello@inflix.example' };
const day = 86400000;
const now = Date.now();
const sql = (sql, ...args) => getAuthDb().execute({ sql, args });
const opt = (user, category, enabled = true) =>
  preferences(user, { category, enabled }, now - day * 8);
const post = {
  action: 'save',
  acceptTerms: true,
  title: 'Jersey <b>',
  genre: 'Action',
  language: 'English',
  invitation: 'Come over',
};
const calls = [];
const send = async (url, init) => {
  calls.push(JSON.parse(init.body));
  return Response.json({ id: 'receipt' });
};
test.before(async () => {
  Object.assign(process.env, {
    TURSO_DATABASE_URL: 'file:' + mkdtempSync(tmpdir() + '/email-') + '/test.db',
    TURSO_AUTH_TOKEN: 'test',
    VAPID_PUBLIC_KEY: 'mock',
    VAPID_PRIVATE_KEY: 'mock',
    VAPID_SUBJECT: 'https://inflix.example',
    AUTH_TOKEN_PEPPER: randomUUID(),
  });
  await ensureAuthSchema();
});
test.after(closeAuthDb);
test.beforeEach(async () => {
  calls.length = 0;
  await sql('DELETE FROM push_jobs');
  await sql('DELETE FROM push_devices');
  await sql('DELETE FROM auth_users');
  for (const id of ['a', 'b', 'c'])
    await sql(
      'INSERT INTO auth_users(id,email,display_name,email_verified_at,created_at,updated_at) VALUES(?,?,?,?,0,0)',
      id,
      id + '@example.com',
      id,
      id === 'c' ? null : 1,
    );
});
test('one World post, independent push and verified opt-in email, no duplicates', async () => {
  assert.equal(mailConfig({}), null);
  assert.deepEqual(await preferences('b'), []);
  for (const id of ['a', 'b', 'c']) await opt(id, 'posts');
  await sql(
    "INSERT INTO auth_sessions(id,user_id,token_hash,expires_at,created_at) VALUES('s','b','t',unixepoch()+3600,0)",
  );
  await sql(
    "INSERT INTO push_devices(endpoint,device,session,subscription,updated) VALUES('e','d','s','{}',0)",
  );
  await worldAction('a', post, () => now);
  const push = [];
  await deliverBatch(async (_, body) => push.push(JSON.parse(body)));
  assert.equal(push.length, 1);
  assert.equal(push[0].kind, 'post');
  await Promise.all([mailTick(config, send, now), mailTick(config, send, now)]);
  await mailTick(config, send, now + 60000);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].to, ['b@example.com']);
  assert.match(calls[0].html, /Jersey &lt;b&gt;/);
  assert.match(calls[0].text, /Jersey <b>/);
  assert.equal(await deliverBatch(send), 0);
  await worldAction('a', { ...post, title: 'Next' }, () => now + 1000);
  assert.equal(await mailTick(config, send, now + 90000), undefined);
});
test('temporary failures retry with same key and unsubscribe stops retry', async () => {
  await opt('b', 'posts');
  await worldAction('a', post, () => now);
  const keys = [];
  const fail = async (url, init) => {
    keys.push(init.headers['Idempotency-Key']);
    calls.push(JSON.parse(init.body));
    return new Response('', { status: 429 });
  };
  assert.equal(await mailTick(config, fail, now), 'pending');
  assert.equal(await mailTick(config, fail, now + 60000), 'pending');
  assert.equal(keys[0], keys[1]);
  const url = calls[0].headers['List-Unsubscribe'].slice(1, -1);
  const response = { setHeader() {}, end() {} };
  await emailHandler({ method: 'GET', url }, response);
  assert.deepEqual(await preferences('b'), ['posts']);
  await emailHandler({ method: 'POST', url }, response);
  assert.deepEqual(await preferences('b'), []);
  assert.equal(await mailTick(config, send, now + 300000), 'skipped');
  assert.equal(calls.length, 2);
});
test('pending requests and unread room invitations only', async () => {
  await opt('a', 'invites');
  await worldAction('a', post, () => now);
  const id = (await sql('SELECT id FROM world_posts')).rows[0].id;
  await worldAction('b', { action: 'interest', id }, () => now);
  assert.equal(await mailTick(config, send, now), 'accepted');
  assert.match(calls[0].html, /#alert-requests/);
  const pair = (await sql('SELECT id FROM world_requests')).rows[0].id;
  await worldAction('a', { action: 'accept', id: pair }, () => now);
  await opt('b', 'invites');
  await worldAction('a', { action: 'send', id: pair, body: 'hello' }, () => now);
  assert.equal(await mailTick(config, send, now), undefined);
  await worldAction('a', { action: 'send', id: pair, room: 'ABCDEF' }, () => now);
  assert.equal(await mailTick(config, send, now), 'accepted');
  assert.match(calls[1].html, /#alert-direct/);
  assert.doesNotMatch(calls[1].html, /ABCDEF/);
});
test('weekly summary respects hidden posts and skips empty weeks', async () => {
  await opt('b', 'digest');
  assert.equal(await mailTick(config, send, now), undefined);
  await worldAction('a', post, () => now);
  await sql("INSERT INTO world_hidden SELECT 'b',id FROM world_posts");
  assert.equal(await mailTick(config, send, now), undefined);
  await worldAction('a', { ...post, title: 'Next' }, () => now);
  assert.equal(await mailTick(config, send, now), 'accepted');
  assert.match(calls[0].text, /1 watch invitation/);
});
test('a later bounce suppresses future optional mail without changing consent', async () => {
  await opt('b', 'posts');
  await worldAction('a', post, () => now);
  await mailTick(config, send, now);
  await checkDelivery(
    { ...config, statusKey: 'test' },
    async () => Response.json({ last_event: 'bounced' }),
    now + 700000,
  );
  await worldAction('a', { ...post, title: 'Second' }, () => now + day + 1);
  assert.equal(await mailTick(config, send, now + day + 2), undefined);
  assert.deepEqual(await preferences('b'), ['posts']);
  assert.equal(calls.length, 1);
});
test('friend posts take priority, ordinary presence never triggers email', async () => {
  await opt('b', 'friends');
  await worldAction('a', post, () => now);
  const id = (await sql('SELECT id FROM world_posts')).rows[0].id;
  await worldAction('b', { action: 'interest', id }, () => now);
  const pair = (await sql('SELECT id FROM world_requests')).rows[0].id;
  await worldAction('a', { action: 'accept', id: pair }, () => now);
  await worldAction('a', { action: 'close', id }, () => now);
  await worldAction('a', { action: 'profile', name: 'Alex', visible: true }, () => now);
  await worldAction('a', { action: 'heartbeat' }, () => now + 1000);
  assert.equal(await mailTick(config, send, now + day), undefined);
  await opt('b', 'posts');
  await worldAction('a', { ...post, title: 'Next' }, () => now + day);
  assert.equal(await mailTick(config, send, now + day), 'accepted');
  assert.match(calls[0].subject, /friend/);
  assert.match(calls[0].text, /Next/);
  assert.equal(await mailTick(config, send, now + day + 1), undefined);
});

test('Railway runner starts only when configured and sends a real queued event to a stub', async (t) => {
  const { startEngagement } = await import('../backend/src/engagement/runner.js');
  assert.equal(startEngagement({}), undefined);
  assert.throws(() => startEngagement({ ENGAGEMENT_ENABLED: 'true' }));
  await opt('b', 'posts');
  await worldAction('a', post);
  t.mock.method(globalThis, 'fetch', send);
  const stop = startEngagement({
    ENGAGEMENT_ENABLED: 'true',
    RESEND_API_KEY: config.key,
    ENGAGEMENT_FROM: config.from,
    ENGAGEMENT_ORIGIN: config.origin,
  });
  t.after(stop);
  for (let i = 0; i < 100; i++) {
    if ((await sql("SELECT id FROM email_jobs WHERE state='accepted'")).rows.length) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].to, ['b@example.com']);
});

test('one notification switch controls optional email without opting into promotions', async () => {
  await opt('b', 'all', false);
  assert.deepEqual((await opt('b', 'all')).sort(), ['digest', 'friends', 'invites', 'posts']);
  assert.deepEqual(await opt('b', 'all', false), []);
});

test('friends receive a fresh visible online transition once, with email independent of push', async () => {
  await worldAction('a', post, () => now);
  const id = (await sql('SELECT id FROM world_posts')).rows[0].id;
  await worldAction('b', { action: 'interest', id }, () => now);
  const pair = (await sql('SELECT id FROM world_requests')).rows[0].id;
  await worldAction('a', { action: 'accept', id: pair }, () => now);
  await opt('b', 'friends');
  await worldAction('a', { action: 'profile', name: 'Alex', visible: true }, () => now - 120000);
  await sql("UPDATE world_profiles SET seen=? WHERE user='b'", now - 120000);
  const key = process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PUBLIC_KEY;
  try {
    await worldAction('a', { action: 'heartbeat' }, () => now + 1);
  } finally {
    process.env.VAPID_PUBLIC_KEY = key;
  }
  await sql('UPDATE world_posts SET closed=1');
  await sql("UPDATE world_profiles SET visible=0 WHERE user='a'");
  await mailTick(config, send, now + 2);
  assert.equal(calls.length, 0);
  await sql("UPDATE world_profiles SET visible=1 WHERE user='a'");
  assert.equal(await mailTick(config, send, now + 3), 'accepted');
  assert.match(calls[0].subject, /came online/);
  await sql("UPDATE world_online_alerts SET sent=? WHERE user='a'", now + 4);
  await mailTick(config, send, now + 5);
  assert.equal(calls.length, 1);
});

test('confirmed moderation notice only targets the reported author and cannot repeat', async () => {
  const { warnAuthor } = await import('../backend/src/admin/warnings.js');
  await worldAction('a', post, () => now);
  const id = (await sql('SELECT id FROM world_posts')).rows[0].id;
  await worldAction(
    'b',
    { action: 'report', kind: 'post', id, reason: 'private reason' },
    () => now,
  );
  const report = (await sql("SELECT id FROM feedback WHERE message LIKE '[World report] %'"))
    .rows[0].id;
  const input = { id: report, message: 'Please remove <b>this post</b>.', to: 'other@example.com' };
  const warn = (confirm) =>
    warnAuthor({ ...input, confirm }, send, {
      RESEND_API_KEY: 'test',
      RESEND_FROM_EMAIL: config.from,
    });
  assert.ok(await warn(false));
  assert.equal(calls.length, 0);
  assert.equal(await warn(true), null);
  assert.deepEqual(calls[0].to, ['a@example.com']);
  assert.doesNotMatch(calls[0].html, /private reason|<b>this/);
  assert.ok(await warn(true));
  assert.equal(calls.length, 1);
});

test('hangout reminders respect the weekly digest budget and disabled reminders', async () => {
  await opt('b', 'digest');
  await sql("INSERT INTO push_engagement_history VALUES('b','2026-01-01','daytime',?)", now);
  await sql("INSERT INTO push_engagement_preferences(account,enabled) VALUES('b',0)");
  assert.equal(await mailTick(config, send, now), undefined);
  await sql("UPDATE push_engagement_preferences SET enabled=1 WHERE account='b'");
  assert.equal(await mailTick(config, send, now), 'accepted');
  assert.match(calls[0].subject, /watch party/);
  await sql('UPDATE push_engagement_history SET queued=?', now + 2 * day);
  assert.equal(await mailTick(config, send, now + 2 * day), undefined);
});

test('a burst of post pushes consumes at most three device slots in an hour', async () => {
  await sql("INSERT INTO push_devices(endpoint,device,subscription,updated) VALUES('e','d','{}',0)");
  await worldAction('a', post, () => now);
  for (let i = 1; i <= 4; i++) {
    await sql(`INSERT INTO push_jobs(device,event,payload,due,expires)
      SELECT device,?,payload,due,expires FROM push_jobs ORDER BY id LIMIT 1`, 'post:' + i);
  }
  const delivered = [];
  await deliverBatch(async (_, body) => delivered.push(body));
  assert.equal(delivered.length, 3);
});
