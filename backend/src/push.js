import {count,health} from './admin/metrics.js';
import { movieCopy, onlineCopy, onlineVariant } from './pushCopy.js';
import { hashAuthToken } from './auth/services/security.js';
import webPush from 'web-push';
import { engagementCopy } from './pushEngagementCopy.js';
import { scheduleEngagement, canDeliverEngagement, engagementWindow } from './pushEngagement.js';
import { createHash } from 'node:crypto';
import { z } from 'zod/v3';
import { ensureAuthSchema, getAuthDb } from './database/db.js';
import { getClientAddress } from './auth/request.js';
import { consumeRateLimit } from './auth/services/rateLimit.js';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const run = (sql, ...args) => getAuthDb().execute({ sql, args });
export function pushKey() {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  return (VAPID_PRIVATE_KEY && VAPID_SUBJECT && VAPID_PUBLIC_KEY) || '';
}

// Only contact known browser push services. Subscription URLs are supplied by clients.
const registration = z.object({
  device: z.string().uuid(),
  timeZone: z.string().min(1).max(80).optional(),
  roomKey: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  subscription: z.object({
    endpoint: z
      .string()
      .max(2048)
      .url()
      .refine((value) => {
        if (!URL.canParse(value)) return false;
        const u = new URL(value);
        return (
          u.protocol === 'https:' &&
          !u.port &&
          !u.username &&
          !u.password &&
          /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(
            u.hostname,
          )
        );
      }),
    keys: z.object({
      auth: z.string().regex(/^[a-zA-Z0-9_-]{22}$/),
      p256dh: z.string().regex(/^[a-zA-Z0-9_-]{87}$/),
    }),
  }),
});

export async function registerPush(req, res, session) {
  if (!pushKey()) return res.status(503).json({ error: 'Push unavailable' });
  await ensureAuthSchema();
  const limit = await consumeRateLimit({
    scope: 'push',
    identifier: session?.user.id || getClientAddress(req),
    limit: 60,
    windowSeconds: 60,
  });
  if (!limit.allowed) return res.status(429).json({ error: 'Try again later' });
  if (req.body.action === 'push-remove' && z.string().uuid().safeParse(req.body.device).success) {
    await run('DELETE FROM push_devices WHERE device=?', hash(req.body.device));
    return res.json({ ok: true });
  }
  const data = registration.safeParse(req.body);
  if (!data.success) return res.status(400).json({ error: 'Invalid subscription' });
  const { subscription, roomKey, device } = data.data;
  const key = hash(device);
  // A device secret is required to update an existing endpoint.
  let zone;
  if (data.data.timeZone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: data.data.timeZone });
      zone = data.data.timeZone;
    } catch {
      // A missing or unsupported zone must not disable ordinary pushes.
    }
  }
  await getAuthDb().batch([{
    sql: `INSERT INTO push_devices(endpoint,device,subscription,session,room_key,updated)
    VALUES(?,?,?,?,?,?) ON CONFLICT(device) DO UPDATE SET endpoint=excluded.endpoint,
    subscription=excluded.subscription,session=excluded.session,room_key=excluded.room_key,updated=excluded.updated`,
    args: [subscription.endpoint, key, JSON.stringify(subscription), session?.sessionId ?? null, roomKey, Date.now()],
  }, zone ? {
    sql: 'INSERT INTO push_time_zones(device,zone) VALUES(?,?) ON CONFLICT(device) DO UPDATE SET zone=excluded.zone',
    args: [key, zone],
  } : {
    sql: 'DELETE FROM push_time_zones WHERE device=?', args: [key],
  }], 'write');
  return res.json({ ok: true });
}

const sessions = `LEFT JOIN auth_sessions s ON d.session=s.id AND s.revoked_at IS NULL
  AND s.expires_at>unixepoch() LEFT JOIN auth_users u ON u.id=s.user_id AND u.deleted_at IS NULL`;

const hour = 3600000;
export function invitation(title, preferred = '', remaining = null, device = '') {
  if (remaining !== null) {
    const minutes = Math.ceil(remaining / 60000);
    const left =
      minutes > 60
        ? Math.ceil(minutes / 60) + ' hours'
        : minutes + (minutes === 1 ? ' minute' : ' minutes');
    return {
      title: '⏳ Last call for “' + title + '”',
      body: 'This invite rides off in ' + left + '. Still in? Say hey in INFLIX World 🤠',
    };
  }
  return movieCopy(title, preferred, device);
}

// Claim each post and enqueue its current audience in one transaction across workers.
export async function scheduleReminders(now = Date.now()) {
  if (!pushKey()) return;
  const due = `SELECT id,owner,expires_at FROM world_posts p
    WHERE closed=0 AND expires_at>? AND expires_at<=?
    AND NOT EXISTS(SELECT 1 FROM world_post_reminders WHERE post=p.id)
    ORDER BY expires_at LIMIT 50`;
  const times = [now, now + 3 * hour];
  if (!(await run(due, ...times)).rows.length) return;
  const tx = await getAuthDb().transaction('write');
  const query = (sql, ...args) => tx.execute({ sql, args });
  try {
    for (const post of (await query(due, ...times)).rows) {
      await query('INSERT INTO world_post_reminders(post) VALUES(?)', post.id);
      await queueWorld(query, post.owner, { kind: 'post', id: post.id, reminder: true }, null, now);
    }
    await tx.commit();
  } finally {
    tx.close();
  }
}

// Queue in the same transaction as the new post/message. No chat text is stored here.
export async function queueWorld(runQuery, author, event, target, now) {
  if (!pushKey()) return;
  const direct = event.kind === 'direct';
  await runQuery(
    `INSERT OR IGNORE INTO push_jobs(device,event,payload,due,expires)
    SELECT d.device,?,?,?,? FROM push_devices d ${sessions}
    WHERE ${direct ? 'u.id=?' : '(u.id IS NULL OR u.id<>?)'}`,
    (event.reminder ? 'reminder' : event.kind) + ':' + event.id,
    JSON.stringify(event),
    now,
    now + (direct ? 86400000 : 1800000),
    direct ? target : author,
  );
}

// Only the creator receives this short-lived receipt. No room code travels to World.
export function partyReceipt(account, at = Date.now()) {
  if (typeof account !== 'string' || !account || account.length > 128 ||
      Buffer.byteLength(process.env.AUTH_TOKEN_PEPPER || '') < 32) return;
  return { at, signature: hashAuthToken(JSON.stringify(['party', account, at])) };
}

export async function queueParty(query, user, receipt, now) {
  if (!pushKey() || !Number.isSafeInteger(receipt?.at) ||
      Math.abs(now - receipt.at) > 60000) return;
  const expected = partyReceipt(user, receipt.at);
  if (!expected || receipt.signature !== expected.signature) return;
  const profile = await query('SELECT visible FROM world_profiles WHERE user=?', user);
  if (!profile.rows[0]?.visible) return;
  const claim = await query(
    `INSERT INTO world_party_alerts(user,sent) VALUES(?,?)
     ON CONFLICT(user) DO UPDATE SET sent=excluded.sent WHERE sent<=?`,
    user, now, now - 10 * 60000,
  );
  if (claim.rowsAffected) await queueFriends(query, user, now, 'party');
}

// One transition across tabs and devices. A brief network drop should not page friends again.
export async function queueOnline(query, user, now, seen) {
  const claim = await query(
    `INSERT INTO world_online_alerts(user,sent) VALUES(?,?)
    ON CONFLICT(user) DO UPDATE SET sent=excluded.sent WHERE sent<=?`,
    user,
    now,
    now - hour,
  );
  if (!claim.rowsAffected || !pushKey()) return;
  await queueFriends(query, user, now, 'online', onlineVariant(now, seen));
}

async function queueFriends(query, user, now, kind, variant = Math.floor(Math.random() * 3)) {
  await query(
    `INSERT OR IGNORE INTO push_jobs(device,event,payload,due,expires)
    SELECT d.device,?,?,?,? FROM push_devices d ${sessions}
    JOIN world_connections c ON c.active=1 AND ((c.a=? AND c.b=u.id) OR (c.b=? AND c.a=u.id))`,
    kind + ':' + user + ':' + now,
    JSON.stringify({ kind, user, variant }),
    now,
    now + 90000,
    user,
    user,
  );
}

export function queueRoom(code, people, message) {
  if (!pushKey()) return;
  const keys = Array.from(people)
    .filter((p) => p.id !== message.personId)
    .map((p) => hash(code + ':' + p.token));
  if (!keys.length) return;
  const payload = {
    kind: 'room',
    id: message.id,
    title: '💬 New room message',
    body: 'Jump back into your watch room to catch up.',
  };
  return ensureAuthSchema()
    .then(() =>
      run(
        `INSERT OR IGNORE INTO push_jobs(device,event,payload,due,expires)
    SELECT device,?,?,?,? FROM push_devices WHERE room_key IN (${keys.map(() => '?').join(',')})`,
        'room:' + message.id,
        JSON.stringify({ ...payload, keys }),
        message.at,
        message.at + 90000,
        ...keys,
      ),
    )
    .then(() => started && wakePush())
    .catch(() => console.warn('Room notification queue unavailable'));
}

async function deliver(job, send) {
  const event = JSON.parse(job.payload);
  const {
    rows: [device],
  } = await run(
    `SELECT d.subscription,d.room_key,u.id AS account,z.zone FROM push_devices d
    LEFT JOIN push_time_zones z ON z.device=d.device
    ${sessions} WHERE d.device=?`,
    job.device,
  );
  if (!device) return;
  if (event.kind === 'engagement') {
    if (device.account !== event.account ||
        job.expires <= Date.now() ||
        engagementWindow(Date.now(), device.zone)?.period !== event.period ||
        !(await canDeliverEngagement(device.account))) return;

    // Older jobs may predate storing the selected message for retries.
    if (!event.title || !event.body) Object.assign(event, engagementCopy(event.period, job.device));
    delete event.account;
    delete event.period;
  } else if (event.kind === 'online' || event.kind === 'party') {
    const {
      rows: [friend],
    } = await run(
      `SELECT p.details,p.seen FROM world_profiles p
      JOIN auth_users f ON f.id=p.user AND f.deleted_at IS NULL
      JOIN world_connections c ON c.active=1 AND ((c.a=p.user AND c.b=?) OR (c.b=p.user AND c.a=?))
      WHERE p.user=? AND p.visible=1 AND p.seen>?`,
      device.account,
      device.account,
      event.user,
      event.kind === 'party' ? -1 : Date.now() - 90000,
    );
    if (!friend) return;
    const name = JSON.parse(friend.details).name || 'A friend';
    [event.title, event.body] = event.kind === 'party' ? [
      [name + ' created a room 🍿', 'Say hi and ask to join movie night!'],
      ['🎬 ' + name + ' started a watch party', 'Pop into Connections and ask for an invite.'],
      ['✨ New room from ' + name, 'Time for a movie? Send a wave and join the fun.'],
    ][event.variant ?? 0] : onlineCopy(name, event.variant ?? 0, job.device);
    delete event.variant;
    delete event.user;
  } else if (event.kind === 'direct') {
    const check = await run(
      `SELECT p.details,m.expires_at FROM world_messages m JOIN world_connections c ON c.id=m.connection
      LEFT JOIN world_profiles p ON p.user=m.sender
      WHERE m.id=? AND c.active=1 AND ? IN(c.a,c.b) AND m.sender<>? AND m.expires_at>?
      AND NOT EXISTS(SELECT 1 FROM world_reads WHERE message=m.id)`,
      event.id,
      device.account,
      device.account,
      Date.now(),
    );
    if (!check.rows.length) return;
    const name = JSON.parse(check.rows[0].details || '{}').name;
    if (name) event.title = '💬 ' + name + ' · INFLIX World';
    job.expires = Math.min(job.expires, check.rows[0].expires_at);
  } else if (event.kind === 'room') {
    if (!event.keys.includes(device.room_key)) return;
    delete event.keys;
  } else {
    const check = await run(
      `SELECT title,preferred,expires_at FROM world_posts p WHERE id=? AND closed=0 AND expires_at>? AND owner IS NOT ?
       AND NOT EXISTS(SELECT 1 FROM world_blocks WHERE p.owner IN(blocker,blocked) AND ? IN(blocker,blocked))
       AND NOT EXISTS(SELECT 1 FROM world_hidden WHERE post=p.id AND user=?)`,
      event.id,
      Date.now(),
      device.account,
      device.account,
      device.account,
    );
    if (!check.rows.length) return;
    const post = check.rows[0];
    job.expires = Math.min(job.expires, post.expires_at);
    const remaining = post.expires_at - Date.now();
    if (remaining <= 0) return;
    Object.assign(event, invitation(post.title, post.preferred, event.reminder ? remaining : null, job.device));
    if (event.reminder) {
      const variant = parseInt(hash(event.id).slice(0, 2), 16) % 3;
      event.title = ['⏳ Last call for', '⏰ Still up for', '🌙 One more chance to catch'][variant] + ' “' + post.title + '”';
    }
  }
  // Reserve once per event across workers. Retries reuse the original slot.
  if (event.kind === 'online' || event.kind === 'post') {
    const now = Date.now();
    await run('DELETE FROM push_bursts WHERE device=? AND at<=?', job.device, now-hour);
    const slot = await run(
      `INSERT OR IGNORE INTO push_bursts(device,kind,event,at)
       SELECT ?,?,?,? WHERE (SELECT count(*) FROM push_bursts WHERE device=? AND kind=?)<3`,
      job.device,event.kind,job.event,now,job.device,event.kind);
    if (!slot.rowsAffected && !(await run(
      'SELECT 1 FROM push_bursts WHERE device=? AND kind=? AND event=?',
      job.device,event.kind,job.event)).rows.length) return 'rate limited';
  }
  const subscription = JSON.parse(device.subscription);
  try {
    await send(subscription, JSON.stringify(event), {
      TTL: Math.max(1, Math.ceil((job.expires - Date.now()) / 1000)),
      urgency: ['post', 'engagement'].includes(event.kind) ? 'normal' : 'high',
      timeout: 8000,
      vapidDetails: {
        subject: process.env.VAPID_SUBJECT,
        publicKey: pushKey(),
        privateKey: process.env.VAPID_PRIVATE_KEY,
      },
    });
    return 'accepted';
  } catch (error) {
    if ([404, 410].includes(error.statusCode))
      await run(
        'DELETE FROM push_devices WHERE device=? AND endpoint=?',
        job.device,
        subscription.endpoint,
      );
    else if (event.kind === 'engagement' && error.statusCode >= 400 &&
             error.statusCode < 500 && ![408, 425, 429].includes(error.statusCode)) {
      console.warn('Engagement push rejected', error.statusCode);
    } else throw error;
    return [404,410].includes(error.statusCode)?'expired subscription':'rejected';
  }
}

export async function deliverBatch(send = webPush.sendNotification.bind(webPush)) {
  const now = Date.now();
  if (!(await run('SELECT 1 FROM push_jobs WHERE due<=? LIMIT 1', now)).rows.length) return 0;
  const { rows } = await run(
    `UPDATE push_jobs SET due=?,attempts=attempts+1 WHERE id IN
    (SELECT id FROM push_jobs WHERE due<=? ORDER BY expires, due LIMIT 24) RETURNING *`,
    now + 30000,
    now,
  );
  await Promise.all(
    rows.map(async (job) => {
      try {
        const result = job.expires > now ? await deliver(job, send) : 'expired';
        count('push:'+(result || 'skipped'));
      } catch (error) {
        const retryAfter = error?.headers?.['retry-after'];
        const current = Date.now();
        const waitUntil = retryAfter && !Number.isFinite(Number(retryAfter))
          ? Date.parse(retryAfter) : current + Number(retryAfter || 0) * 1000;
        const due = Math.max(current + 1000 * 2 ** job.attempts, waitUntil || 0);
        if (job.attempts < 5 && due < job.expires) {
          count('push:retry');
          await run(
            'UPDATE push_jobs SET due=? WHERE id=?',
            due,
            job.id,
          );
          return;
        }
        count('push:failed');
        console.warn('Push delivery exhausted retries');
      }
      await run('DELETE FROM push_jobs WHERE id=? AND event=?', job.id, job.event);
    }),
  );
  return rows.length;
}

let running,
  pending = false,
  started = false;
export async function wakePush() {
  if (!pushKey()) return;
  pending = true;
  // Concurrent serverless requests must all keep the drain alive.
  running ??= drain();
  return running;
}

async function drain() {
  try {
    await ensureAuthSchema();
    do {
      pending = false;
      while ((await deliverBatch()) === 24) {
        /* drain ready batches */
      }
    } while (pending);
  } catch {
    console.warn('Push worker unavailable');
  } finally {
    running = undefined;
  }
}

export function startPush() {
  if (started) return;
  if (!pushKey()) {
    console.warn('[INFLIX] Device notifications disabled. Check VAPID configuration.');
    return;
  }
  console.log('[INFLIX] Push and engagement scheduler started');
  started = true;
  // Also collect jobs committed by the serverless World API on the shared database.
  setInterval(wakePush, 2000).unref();
  const reminders = () =>
    ensureAuthSchema()
      .then(() => scheduleReminders())
      .then(wakePush)
      .catch(() => console.warn('World reminder scan unavailable'));
  setInterval(reminders, 60000).unref();
  void reminders();

  let engagementRunning = false;
  const engagement = async () => {
    if (engagementRunning) return;
    engagementRunning = true;
    try {
      await ensureAuthSchema();
      if (await scheduleEngagement()) await wakePush();
      health('Push scheduler','Running');
    } catch {
      count('error:push scan'); health('Push scheduler','Scan failed');
      console.warn('Push engagement scan unavailable');
    } finally {
      engagementRunning = false;
    }
  };
  setInterval(engagement, 60000).unref();
  void engagement();

  setInterval(
    () =>
      run('DELETE FROM push_devices WHERE updated<?', Date.now() - 90 * 86400000).catch(() => {}),
    86400000,
  ).unref();
  void wakePush();
}
