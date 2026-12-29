import test from 'node:test';
import assert from 'node:assert/strict';
import { engagementWindow, engagementDue } from '../backend/src/pushEngagement.js';
import { engagementCopy } from '../backend/src/pushEngagementCopy.js';

const at = (value) => Date.parse(`2026-12-29T${value}:00+05:30`);

const indiaWindow = (now) => engagementWindow(now, 'Asia/Kolkata');

test('local windows follow daylight saving, fractional offsets and local dates', () => {
  const local = (date, zone) => engagementWindow(Date.parse(date), zone);
  assert.equal(local('2026-07-01T16:00Z', 'America/New_York').period, 'daytime');
  assert.equal(local('2026-01-01T16:00Z', 'America/New_York'), null);
  assert.equal(local('2026-01-01T17:00Z', 'America/New_York').period, 'daytime');
  assert.equal(local('2026-01-01T13:15Z', 'Asia/Kathmandu').period, 'evening');
  assert.equal(local('2026-01-02T04:00Z', 'America/Los_Angeles').day, '2026-01-01');
  assert.equal(local('2026-01-01T13:15Z', 'unknown'), null);
});

test('engagement windows follow IST boundaries', () => {
  assert.equal(indiaWindow(at('11:59')), null);
  assert.equal(indiaWindow(at('12:00')).period, 'daytime');
  assert.equal(indiaWindow(at('14:59')).period, 'daytime');
  assert.equal(indiaWindow(at('15:00')), null);
  assert.equal(indiaWindow(at('18:59')), null);
  assert.equal(indiaWindow(at('19:00')).period, 'evening');
  assert.equal(indiaWindow(at('21:59')).period, 'evening');
  assert.equal(indiaWindow(at('22:00')), null);
  assert.equal(indiaWindow(at('02:00')), null);
});

test('randomized delivery remains stable across scheduler runs', () => {
  for (const time of ['12:00', '19:00']) {
    const window = indiaWindow(at(time));
    const times = new Set();

    for (let i = 0; i < 100; i++) {
      const account = `account-${i}`;
      const due = engagementDue(account, window);

      assert.ok(due >= window.start);
      assert.ok(due < window.end);
      assert.equal(due, engagementDue(account, window));

      times.add(due);
    }

    assert.ok(times.size > 50);
  }
});

test('both engagement pools contain 50 distinct pairs', (t) => {
  const random = t.mock.method(Math, 'random');
  const emoji = /\p{Extended_Pictographic}/u;

  for (const period of ['daytime', 'evening']) {
    const pairs = new Set();

    for (let i = 0; i < 50; i++) {
      random.mock.mockImplementation(() => (i + 0.5) / 50);

      const { title, body } = engagementCopy(period, `${period}-${i}`);

      assert.ok(title.trim());
      assert.ok(body.trim());
      assert.match(title, emoji);
      assert.match(body, emoji);

      pairs.add(JSON.stringify([title, body]));
    }

    assert.equal(pairs.size, 50);
  }
});

test('engagement scheduling respects account preferences and persistent limits', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const { ensureAuthSchema, getAuthDb, closeAuthDb } =
    await import('../backend/src/database/db.js');

  const { scheduleEngagement, engagementPreference, canDeliverEngagement } =
    await import('../backend/src/pushEngagement.js');

  const dir = mkdtempSync(join(tmpdir(), 'push-engagement-'));

  const env = {
    TURSO_DATABASE_URL: 'file:' + join(dir, 'test.db'),
    TURSO_AUTH_TOKEN: 'test',
    VAPID_PUBLIC_KEY: 'mock',
    VAPID_PRIVATE_KEY: 'mock',
    VAPID_SUBJECT: 'https://inflix.live',
  };

  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));

  Object.assign(process.env, env);

  t.after(() => {
    closeAuthDb();
    rmSync(dir, { recursive: true, force: true });

    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  await ensureAuthSchema();

  const sql = (sql, ...args) => getAuthDb().execute({ sql, args });

  const now = at('14:59');
  const seconds = Math.floor(now / 1000);

  for (const account of ['eligible', 'disabled', 'active']) {
    await sql(
      `INSERT INTO auth_users
       (id,email,display_name,created_at,updated_at,email_verified_at)
       VALUES(?,?,?,?,?,?)`,
      account,
      account + '@example.test',
      account,
      seconds,
      seconds,
      seconds,
    );

    await sql(
      `INSERT INTO auth_sessions
       (id,user_id,token_hash,expires_at,created_at,last_seen_at)
       VALUES(?,?,?,?,?,?)`,
      account,
      account,
      account,
      seconds + 86400,
      seconds - 86400,
      account === 'active' ? seconds : seconds - 10800,
    );

    await sql(
      `INSERT INTO push_devices
       (endpoint,device,subscription,session,updated)
       VALUES(?,?,?,?,?)`,
      'https://fcm.googleapis.com/fcm/send/' + account,
      account,
      '{}',
      account,
      now,
    );
  }

  await sql(
    `INSERT INTO push_devices
     (endpoint,device,subscription,session,updated)
     VALUES(?,?,?,?,?)`,
    'https://fcm.googleapis.com/fcm/send/second',
    'second-device',
    '{}',
    'eligible',
    now - 1000,
  );

  assert.equal(await scheduleEngagement(now), 0);
  await sql(
    "INSERT INTO push_time_zones(device,zone) SELECT device,'Asia/Kolkata' FROM push_devices",
  );
  assert.deepEqual(await engagementPreference('eligible'), { enabled: true });
  await engagementPreference('disabled', false);
  await engagementPreference('active', true);

  assert.equal(await scheduleEngagement(now), 1);

  const jobs = (await sql('SELECT device,payload FROM push_jobs')).rows;

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].device, 'eligible');
  assert.equal(JSON.parse(jobs[0].payload).kind, 'engagement');

  // Repeated scans must not schedule duplicate alerts.
  assert.equal(await scheduleEngagement(now), 0);

  // Exercise the real queue without contacting a push provider.
  const { deliverBatch } = await import('../backend/src/push.js');
  const clock = t.mock.method(Date, 'now', () => now);
  await sql(
    'UPDATE auth_sessions SET expires_at=max(expires_at,unixepoch()+86400) WHERE id=?',
    'eligible',
  );
  let sends = 0;
  const messages = [];
  const send = async (_, json) => {
    sends++;
    messages.push(json);
    const payload = JSON.parse(json);
    assert.equal(payload.kind, 'engagement');
    assert.ok(payload.title && payload.body);
    if (sends === 1)
      throw Object.assign(new Error('busy'), { statusCode: 503, headers: { 'retry-after': '5' } });
  };
  await deliverBatch(send);
  assert.equal(sends, 1);
  assert.equal((await sql('SELECT due FROM push_jobs')).rows[0].due, now + 5000);
  clock.mock.mockImplementation(() => now + 5000);
  await deliverBatch(send);
  assert.equal(sends, 2);
  assert.equal(messages[0], messages[1]);
  assert.equal((await sql('SELECT * FROM push_jobs')).rows.length, 0);
  clock.mock.restore();

  // Restarting the database connection preserves the claim.
  closeAuthDb();
  await ensureAuthSchema();

  assert.equal(await scheduleEngagement(now), 0);

  // Disable engagement before delivery.
  await engagementPreference('eligible', false);
  assert.equal(await canDeliverEngagement('eligible', now), false);

  await engagementPreference('eligible', true);
  assert.equal(await canDeliverEngagement('eligible', now), true);

  // A recent account visit suppresses delivery.
  await sql('UPDATE auth_sessions SET last_seen_at=? WHERE id=?', seconds, 'eligible');

  assert.equal(await canDeliverEngagement('eligible', now), false);

  await sql('UPDATE auth_sessions SET last_seen_at=0 WHERE id=?', 'eligible');

  await engagementPreference('active', false);

  // Evening cannot bypass the six-hour cooldown.
  assert.equal(await scheduleEngagement(at('20:00')), 0);

  // The evening window becomes eligible after six hours.
  assert.equal(await scheduleEngagement(at('21:59')), 1);

  // No third engagement notification on the same day.
  await sql('DELETE FROM push_jobs');
  assert.equal(await scheduleEngagement(at('21:59')), 0);

  const history = (
    await sql('SELECT period FROM push_engagement_history WHERE account=?', 'eligible')
  ).rows;

  assert.equal(history.length, 2);
});
