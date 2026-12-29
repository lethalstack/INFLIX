import test from 'node:test';
import assert from 'node:assert/strict';
import {
  engagementWindow,
  engagementDue,
} from '../backend/src/pushEngagement.js';
import {
  engagementCopy,
} from '../backend/src/pushEngagementCopy.js';

const at = value => Date.parse(`2026-12-29T${value}:00+05:30`);

test('engagement windows follow IST boundaries', () => {
  assert.equal(engagementWindow(at('11:59')), null);
  assert.equal(engagementWindow(at('12:00')).period, 'daytime');
  assert.equal(engagementWindow(at('14:59')).period, 'daytime');
  assert.equal(engagementWindow(at('15:00')), null);
  assert.equal(engagementWindow(at('18:59')), null);
  assert.equal(engagementWindow(at('19:00')).period, 'evening');
  assert.equal(engagementWindow(at('21:59')).period, 'evening');
  assert.equal(engagementWindow(at('22:00')), null);
  assert.equal(engagementWindow(at('02:00')), null);
});

test('randomized delivery remains stable across scheduler runs', () => {
  for (const time of ['12:00', '19:00']) {
    const window = engagementWindow(at(time));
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

test('both engagement pools contain 50 distinct pairs', t => {
  const random = t.mock.method(Math, 'random');
  const emoji = /\p{Extended_Pictographic}/u;

  for (const period of ['daytime', 'evening']) {
    const pairs = new Set();

    for (let i = 0; i < 50; i++) {
      random.mock.mockImplementation(() => (i + 0.5) / 50);

      const { title, body } =
        engagementCopy(period, `${period}-${i}`);

      assert.ok(title.trim());
      assert.ok(body.trim());
      assert.match(title, emoji);
      assert.match(body, emoji);

      pairs.add(JSON.stringify([title, body]));
    }

    assert.equal(pairs.size, 50);
  }
});

test('engagement scheduling respects account preferences and persistent limits', async t => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const {
    ensureAuthSchema,
    getAuthDb,
    closeAuthDb,
  } = await import('../backend/src/database/db.js');

  const {
    scheduleEngagement,
    engagementPreference,
    canDeliverEngagement,
  } = await import('../backend/src/pushEngagement.js');

  const dir = mkdtempSync(join(tmpdir(), 'push-engagement-'));

  const env = {
    TURSO_DATABASE_URL: 'file:' + join(dir, 'test.db'),
    TURSO_AUTH_TOKEN: 'test',
    VAPID_PUBLIC_KEY: 'mock',
    VAPID_PRIVATE_KEY: 'mock',
    VAPID_SUBJECT: 'https://inflix.live',
  };

  const previous = Object.fromEntries(
    Object.keys(env).map(key => [key, process.env[key]])
  );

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

  const sql = (sql, ...args) =>
    getAuthDb().execute({ sql, args });

  const now = at('14:59');
  const seconds = Math.floor(now / 1000);

  for (const account of ['eligible', 'disabled', 'active']) {
    await sql(
      `INSERT INTO auth_users
       (id,email,display_name,created_at,updated_at,email_verified_at)
       VALUES(?,?,?,?,?,?)`,
      account, account + '@example.test', account,
      seconds, seconds, seconds,
    );

    await sql(
      `INSERT INTO auth_sessions
       (id,user_id,token_hash,expires_at,created_at,last_seen_at)
       VALUES(?,?,?,?,?,?)`,
      account, account, account,
      seconds + 86400,
      seconds - 86400,
      account === 'active' ? seconds : seconds - 10800,
    );

    await sql(
      `INSERT INTO push_devices
       (endpoint,device,subscription,session,updated)
       VALUES(?,?,?,?,?)`,
      'https://fcm.googleapis.com/fcm/send/' + account,
      account, '{}', account, now,
    );
  }

  await sql(
    `INSERT INTO push_devices
     (endpoint,device,subscription,session,updated)
     VALUES(?,?,?,?,?)`,
    'https://fcm.googleapis.com/fcm/send/second',
    'second-device', '{}', 'eligible', now - 1000,
  );

  assert.deepEqual(
    await engagementPreference('disabled'),
    { enabled: false },
  );

  await engagementPreference('eligible', true);
  await engagementPreference('active', true);

  assert.equal(await scheduleEngagement(now), 1);

  const jobs = (await sql(
    'SELECT device,payload FROM push_jobs'
  )).rows;

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].device, 'eligible');
  assert.equal(JSON.parse(jobs[0].payload).kind, 'engagement');

  // Repeated scans must not schedule duplicate alerts.
  assert.equal(await scheduleEngagement(now), 0);

  // Simulate completion of the queued notification.
  await sql('DELETE FROM push_jobs');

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
  await sql(
    'UPDATE auth_sessions SET last_seen_at=? WHERE id=?',
    seconds, 'eligible',
  );

  assert.equal(await canDeliverEngagement('eligible', now), false);

  await sql(
    'UPDATE auth_sessions SET last_seen_at=0 WHERE id=?',
    'eligible',
  );

  await engagementPreference('active', false);

  // Evening cannot bypass the six-hour cooldown.
  assert.equal(await scheduleEngagement(at('20:00')), 0);

  // The evening window becomes eligible after six hours.
  assert.equal(await scheduleEngagement(at('21:59')), 1);

  // No third engagement notification on the same day.
  await sql('DELETE FROM push_jobs');
  assert.equal(await scheduleEngagement(at('21:59')), 0);

  const history = (await sql(
    'SELECT period FROM push_engagement_history WHERE account=?',
    'eligible',
  )).rows;

  assert.equal(history.length, 2);
});
