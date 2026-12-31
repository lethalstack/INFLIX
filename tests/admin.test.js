import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { TOTP, Secret } from 'otpauth';
import { getAuthDb, ensureAuthSchema, closeAuthDb } from '../backend/src/database/db.js';
import { adminHandler } from '../backend/src/admin/http.js';
import { login, owner, run } from '../backend/src/admin/auth.js';
import { dashboard, change } from '../backend/src/admin/dashboard.js';
import { visit, trackState, sample, presence } from '../backend/src/admin/metrics.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
process.env.TURSO_DATABASE_URL = 'file:' + mkdtempSync(tmpdir() + '/admin-') + '/test.db';
process.env.TURSO_AUTH_TOKEN = 'local';
process.env.ADMIN_METRICS_ENABLED = 'true';
process.env.AUTH_TOKEN_PEPPER = randomBytes(32).toString('hex');
process.env.GOOGLE_CLIENT_ID = 'test';
process.env.ADMIN_TOTP_SECRET = new Secret({ size: 20 }).base32;
const origin = 'https://admin.inflix.live';
const req = (body, cookie = '') => ({
  method: 'POST',
  headers: {
    origin,
    host: 'admin.inflix.live',
    'content-type': 'application/json',
    'x-inflix-admin': '1',
    cookie,
  },
  body,
});
const res = () => ({
  code: 200,
  setHeader(k, v) {
    if (k === 'Set-Cookie') this.cookie = [v].flat()[0].split(';')[0];
  },
  status(code) {
    this.code = code;
    return this;
  },
  json(data) {
    this.data = data;
    return this;
  },
});
async function call(r) {
  const response = res();
  await adminHandler(r, response);
  return response;
}
test.before(async () => {
  await ensureAuthSchema();
});
test.after(closeAuthDb);
test('admin rejects missing second factor, cross-origin, normal sessions and wrong hosts', async () => {
  const r = req({ action: 'read', section: 'Users' }, 'inflix_session=normal');
  assert.equal((await call(r)).code, 401);
  r.headers.origin = 'https://www.inflix.live';
  assert.equal((await call(r)).code, 403);
  r.headers.host = 'www.inflix.live';
  assert.equal((await call(r)).code, 403);
  assert.equal((await call(req({ action: 'login' }))).code, 403);
});
test('verified Google owner, nonce, replay prevention, audit, idle expiry, logout and subject binding', async () => {
  const challenge = await call(req({ action: 'challenge' }));
  const { nonce } = challenge.data;
  const otp = new TOTP({ secret: process.env.ADMIN_TOTP_SECRET });
  const input = req({ action: 'login', credential: 'test', code: otp.generate() }, challenge.cookie);
  const verify = async (extra) =>
    login(input, res(), async () => ({
      email: owner,
      sub: 'one',
      email_verified: true,
      iat: Math.floor(Date.now() / 1000),
      nonce,
      ...extra,
    }));
  for (const wrong of [{ email: 'other@example.org' }, { nonce: 'other' }, { email_verified: false }])
    assert.equal((await verify(wrong)).code, 403);
  const session = await verify({});
  assert.equal(session.code, 200);
  assert.equal((await verify({})).code, 403);
  input.body.code = otp.generate({ timestamp: Date.now() + 30000 });
  assert.equal((await verify({ sub: 'other' })).code, 403);
  const read = req({ action: 'read', section: 'Overview' }, session.cookie);
  assert.equal((await call(read)).code, 200);
  await run('UPDATE admin_sessions SET touched=unixepoch()-901');
  assert.equal((await call(read)).code, 401);
  const second = await verify({});
  assert.equal(second.code, 200);
  await call(req({ action: 'logout' }, second.cookie));
  assert.equal((await call(req(read.body, second.cookie))).code, 401);
  assert.equal((await run('SELECT * FROM admin_sessions')).rows.length, 0);
});
test('review is isolated from private data, actions restricted and audited', async () => {
  for (const [id, email] of [
    ['u', 'user@example.org'],
    ['o', owner],
  ])
    await run(
      'INSERT INTO auth_users(id,email,display_name,created_at,updated_at,password_hash) VALUES(?,?,?,unixepoch(),unixepoch(),?)',
      id,
      email,
      'Guest',
      'PRIVATE-HASH',
    );
  await run(
    "INSERT INTO feedback(id,category,message,created_at) VALUES('t','bug','test',unixepoch()),('r','other','[IZO report] {}',unixepoch())",
  );
  for (const section of [
    'Overview',
    'Users',
    'Rooms',
    'World',
    'Support',
    'Reports',
    'Health',
    'Activity',
    'Notifications',
  ]) {
    const data = await dashboard({ section });
    assert.ok(data.rows);
    assert.ok(!JSON.stringify(data).includes('PRIVATE-HASH'));
    if (section === 'Support' || section === 'Reports') assert.equal(data.rows.length, 1);
  }
  assert.equal(await dashboard({ section: 'admin_sessions' }), null);
  const act = (operation, id, confirm = true) => change({ operation, id, confirm });
  assert.equal(await act('suspend', 'o'), false);
  assert.equal(await act('suspend', 'u', false), false);
  assert.equal(await act('remove', 'private'), false);
  assert.equal(await act('suspend', 'u'), true);
  assert.equal(await act('restore', 'u'), true);
  assert.equal(await act('resolve', 'r'), true);
  assert.equal(await act('resolve', 'r'), false);
  assert.equal((await run("select * from admin_audit where action='resolve'")).rows.length, 1);
});
test('room measurements deduplicate reconnects and require valid receipt for account attribution', async () => {
  let receipt;
  const socket = {
    data: { personId: 'guest' },
    emit: (_, r) => {
      receipt = r;
    },
    connected: true,
    rooms: new Set(['SECRET']),
  };
  const room = {
    code: 'SECRET',
    metricId: 'anonymous',
    playlist: [{ id: 'id', url: 'https://youtube.com/private' }],
    currentId: 'id',
    playback: { playing: true },
  };
  await visit(socket, room, true);
  await visit(socket, room, false);
  trackState(room);

  await sample();
  await presence('u', { ...receipt, proof: 'x'.repeat(64) });
  assert.equal((await run('SELECT account FROM admin_visits')).rows[0].account, null);
  await presence('u', receipt);
  const data = await dashboard({ section: 'Rooms' });
  assert.equal(data.rows[0].Participants, 1);
  assert.equal(data.rows[0].Platform, 'YouTube');
  assert.ok(!JSON.stringify(data).includes('SECRET'));
  assert.equal((await run('SELECT account FROM admin_visits')).rows[0].account, 'u');
  assert.equal((await dashboard({ section: 'Overview' })).stats['Online now'], 1);
  const user = async () => (await dashboard({ section: 'Users' })).rows.find(r=>r.id==='u');
  assert.equal((await user()).Online, 1);
  assert.equal((await dashboard({ section: 'Users' })).rows[0].id, 'u');
  assert.equal((await user()).Created, 1);
  await run("INSERT INTO admin_rooms(id,started,last_seen) VALUES('other',unixepoch(),unixepoch())");
  await run("INSERT INTO admin_visits VALUES('other','a',0,unixepoch(),'u'),('other','b',0,unixepoch(),'u'),('anonymous','c',0,unixepoch(),'u')");
  assert.equal((await user())['Rooms joined'], 1);
  await run("UPDATE admin_activity SET seen=unixepoch()-181 WHERE account='u'");
  assert.equal((await user()).Online, 0);
  await run("UPDATE auth_users SET created_at=unixepoch()-900 WHERE id='u'");
  assert.equal((await dashboard({ section: 'Users' })).rows[0].id, 'o');
  await run("UPDATE auth_users SET created_at=unixepoch()-600 WHERE id='o'");
  assert.equal((await dashboard({ section: 'Users' })).rows[0].id, 'u');
  assert.ok(getAuthDb());
});

test('room counters distinguish missing, delayed and current server samples', async () => {
  assert.equal((await dashboard({ section: 'Rooms' })).roomTracking, 'Missing');
  await run("INSERT OR REPLACE INTO admin_health VALUES('Room server','Ready',unixepoch()-600)");
  assert.equal((await dashboard({ section: 'Overview' })).roomTracking, 'Stale');
  await run("UPDATE admin_health SET checked=unixepoch() WHERE service='Room server'");
  assert.equal((await dashboard({ section: 'Rooms' })).roomTracking, 'Ready');
});

test('overview ranges use hourly buckets and keep archived daily totals', async () => {
  for (const [range, n] of [
    ['24h', 24],
    ['7d', 7],
    ['30d', 30],
  ]) {
    const data = await dashboard({ section: 'Overview', range });
    assert.equal(data.trend.length, n);
    assert.equal(data.trend.at(-1).active, 1);
  }
  await run("INSERT INTO admin_daily VALUES(date('now','+330 minutes','-40 days'),9,2)");
  const { trend } = await dashboard({ section: 'Overview', range: 'all' });
  assert.equal(trend.length, 41);
  assert.equal(trend[0].active, 9);
});
