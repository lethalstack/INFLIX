import { randomUUID } from 'node:crypto';
import { z } from 'zod/v3';
import { ensureAuthSchema, getAuthDb } from '../database/db.js';
import { renderEmail } from './template.js';

const day = 86400000;
const run = (sql, ...args) => getAuthDb().execute({ sql, args });

// Read committed World records independently of HTTP requests and push delivery.
// Reuse exactly these eligibility checks on every retry.
const candidates = `
WITH settings AS (
 SELECT e.*,u.email FROM email_preferences e JOIN auth_users u ON e.user=u.id
 WHERE u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL AND e.category!='promotions'
 AND NOT EXISTS(SELECT 1 FROM email_suppressions x WHERE x.user=e.user)
 AND (:recipient IS NULL OR e.user=:recipient)
), visible AS (
 SELECT s.*,p.title,p.id,p.created_at,p.owner FROM settings s JOIN world_posts p
 ON s.user<>p.owner AND p.closed=0 AND p.expires_at>:now AND p.created_at>=s.since
 WHERE s.category IN ('posts','friends','digest')
 AND NOT EXISTS(SELECT 1 FROM world_blocks WHERE p.owner IN(blocker,blocked) AND s.user IN(blocker,blocked))
 AND NOT EXISTS(SELECT 1 FROM world_hidden h WHERE h.user=s.user AND h.post=p.id)
), events AS (
 SELECT user,category,'room:'||m.id AS event,'' AS title,m.created_at AS at,0 AS priority
 FROM settings JOIN world_connections c ON user IN(c.a,c.b) AND c.active=1
 JOIN world_messages m ON m.connection=c.id AND m.sender<>user
 WHERE category='invites' AND m.room IS NOT NULL AND m.created_at>=since
 AND m.expires_at>:now AND m.created_at>:now-3600000
 AND NOT EXISTS(SELECT 1 FROM world_reads WHERE message=m.id)
 UNION ALL
 SELECT user,category,'request:'||r.id,p.title,r.created_at,1
 FROM settings JOIN world_posts p ON p.owner=user JOIN world_requests r ON r.post=p.id
 WHERE category='invites' AND r.status='Pending' AND r.created_at>=since
 AND p.closed=0 AND p.expires_at>:now
 AND NOT EXISTS(SELECT 1 FROM world_request_history_hidden h WHERE h.user=settings.user AND h.request=r.id)
 UNION ALL
 SELECT s.user,s.category,'online:'||a.user||':'||a.sent,
 coalesce(nullif(substr(json_extract(p.details,'$.name'),1,48),''),'A friend'),a.sent,2
 FROM settings s JOIN world_connections c ON c.active=1 AND s.user IN(c.a,c.b)
 JOIN world_online_alerts a ON a.user=CASE WHEN c.a=s.user THEN c.b ELSE c.a END
 JOIN world_profiles p ON p.user=a.user AND p.visible=1 AND p.seen>:now-90000
 JOIN auth_users f ON f.id=a.user AND f.deleted_at IS NULL
 WHERE s.category='friends' AND a.sent>=s.since AND a.sent>:now-90000
 AND NOT EXISTS(SELECT 1 FROM world_blocks WHERE a.user IN(blocker,blocked) AND s.user IN(blocker,blocked))
 AND NOT EXISTS(SELECT 1 FROM world_profiles me WHERE me.user=s.user AND me.seen>:now-90000)
 UNION ALL
 SELECT user,category,'post:'||id,title,created_at,CASE category WHEN 'friends' THEN 2 ELSE 4 END
 FROM visible WHERE category='posts' OR (category='friends' AND EXISTS(
 SELECT 1 FROM world_connections c WHERE active=1 AND visible.user IN(a,b) AND owner IN(a,b)))
 UNION ALL
 SELECT s.user,s.category,'hangout:'||h.queued,'',h.queued,5
 FROM settings s JOIN push_engagement_history h ON h.account=s.user
 WHERE s.category='digest' AND s.since<=:now-604800000 AND h.queued>:now-900000
 AND NOT EXISTS(SELECT 1 FROM push_engagement_preferences p WHERE p.account=s.user AND p.enabled=0)
 AND NOT EXISTS(SELECT 1 FROM world_profiles me WHERE me.user=s.user AND me.seen>:now-900000)
 AND NOT EXISTS(SELECT 1 FROM auth_sessions a WHERE a.user_id=s.user AND a.revoked_at IS NULL
   AND a.expires_at>:now/1000 AND a.last_seen_at>:now/1000-7200)
 UNION ALL
 SELECT user,category,'week:'||CAST(:now/604800000 AS INTEGER),
 count(*)||CASE count(*) WHEN 1 THEN ' watch invitation is' ELSE ' watch invitations are' END||
 ' still open this week. See what people picked.',max(created_at),3
 FROM visible WHERE category='digest' AND since<=:now-604800000 GROUP BY user,category
)
SELECT e.*,s.email,s.stop_token,s.since FROM events e JOIN settings s USING(user,category)
`;

async function schedule(now) {
  const db = getAuthDb();
  const { rows } = await db.execute({
    sql:
      candidates +
      `
    WHERE NOT EXISTS(SELECT 1 FROM email_jobs j WHERE j.user=e.user AND
      (j.state='pending' OR j.event=e.event OR j.accepted>:now-86400000
       OR (j.category=e.category AND e.category IN ('digest','friends') AND j.accepted>:now-604800000)))
    ORDER BY priority,at DESC LIMIT 200`,
    args: { now, recipient: null },
  });
  const batch = new Map();
  for (const row of rows) {
    if (batch.has(row.user)) continue;
    batch.set(row.user, {
      sql: `INSERT OR IGNORE INTO email_jobs(id,user,category,event,created,due)
      VALUES(?,?,?,?,?,?)`,
      args: [randomUUID(), row.user, row.category, row.event, now, now],
    });
  }
  if (batch.size) await db.batch([...batch.values()], 'write');
}

export function mailConfig(env = process.env) {
  if (env.ENGAGEMENT_ENABLED !== 'true') return null;
  const { RESEND_API_KEY: key, ENGAGEMENT_FROM: from, ENGAGEMENT_ORIGIN: origin } = env;
  if (
    !key ||
    !z.string().email().safeParse(from).success ||
    from.endsWith('@resend.dev') ||
    !origin?.startsWith('https://') ||
    new URL(origin).origin !== origin
  )
    throw Error('Configure a verified sending address and HTTPS origin.');
  return { key, from, origin, statusKey: env.ENGAGEMENT_STATUS_KEY };
}

export async function mailTick(config, send = fetch, now = Date.now()) {
  if (!config) return;
  await ensureAuthSchema();
  await run('DELETE FROM email_jobs WHERE created<?', now - 14 * day);
  await schedule(now);
  // A lease survives a crashed worker. Resend sees the same key on recovery.
  const { rows } = await run(
    `UPDATE email_jobs SET attempts=attempts+1,due=?
    WHERE id=(SELECT id FROM email_jobs WHERE state='pending' AND due<=? ORDER BY due LIMIT 1)
    RETURNING *`,
    now + 60000,
    now,
  );
  const job = rows[0];
  if (!job) return;
  const result = await getAuthDb().execute({
    sql:
      candidates +
      `
    WHERE e.event=:event AND e.category=:category AND s.since<=:created
    AND NOT EXISTS(SELECT 1 FROM email_jobs j WHERE j.user=e.user AND
      (j.accepted>:now-86400000 OR (j.category=e.category AND e.category IN ('friends','digest')
        AND j.accepted>:now-604800000)))`,
    args: {
      now,
      recipient: job.user,
      event: job.event,
      category: job.category,
      created: job.created,
    },
  });
  const row = result.rows[0];
  let state = 'skipped',
    provider = null;
  if (
    row &&
    job.created > now - day &&
    job.attempts <= 5 &&
    z.string().email().safeParse(row.email).success
  ) {
    const mail = renderEmail(row, config.origin, row.stop_token);
    try {
      const response = await send('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: 'Bearer ' + config.key,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'engagement/' + job.id,
        },
        body: JSON.stringify({ from: 'INFLIX <' + config.from + '>', to: [row.email], ...mail }),
      });
      if (response.ok) {
        provider = (await response.json()).id;
        state = provider ? 'accepted' : 'pending';
      } else {
        state =
          [408, 429].includes(response.status) || response.status >= 500 ? 'pending' : 'failed';
        console.warn('Engagement email provider status', response.status);
      }
    } catch {
      console.warn('Engagement email transport failed');
      state = 'pending';
    }
    if (state === 'pending' && job.attempts >= 5) state = 'failed';
  }
  await run(
    'UPDATE email_jobs SET state=?,accepted=?,provider_id=?,due=? WHERE id=? AND attempts=?',
    state,
    state === 'accepted' ? now : null,
    provider ?? null,
    now + (state === 'accepted' ? 600000 : 60000 * 4 ** (job.attempts - 1)),
    job.id,
    job.attempts,
  );
  return state;
}

// Optional read access lets the worker distinguish API acceptance from a
// later bounce. Never submit a second copy to compensate for a bounce.
export async function checkDelivery(config, request = fetch, now = Date.now()) {
  if (!config.statusKey) return;
  await ensureAuthSchema();
  const { rows } = await run(
    `UPDATE email_jobs SET due=? WHERE id=(
    SELECT id FROM email_jobs WHERE state='accepted' AND provider_id IS NOT NULL
    AND due<=? AND accepted>? ORDER BY due LIMIT 1) RETURNING *`,
    now + 3600000,
    now,
    now - 2 * day,
  );
  const job = rows[0];
  if (!job) return;
  const response = await request(
    'https://api.resend.com/emails/' + encodeURIComponent(job.provider_id),
    {
      headers: { Authorization: 'Bearer ' + config.statusKey },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) {
    console.warn('Engagement status lookup failed', response.status);
    return;
  }
  const { last_event: status } = await response.json();
  if (!['bounced', 'complained', 'suppressed', 'failed'].includes(status)) return;
  const statements = [{ sql: 'UPDATE email_jobs SET state=? WHERE id=?', args: [status, job.id] }];
  if (status !== 'failed')
    statements.push({
      sql: 'INSERT OR IGNORE INTO email_suppressions(user,reason,recorded) VALUES(?,?,?)',
      args: [job.user, status, now],
    });
  await getAuthDb().batch(statements, 'write');
}
