import { createHash } from 'node:crypto';
import { ensureAuthSchema, getAuthDb } from './database/db.js';

const HOUR = 3600000;
const MINUTE = 60000;
const IST = 330 * MINUTE;

export function engagementWindow(now = Date.now()) {
  const local = new Date(now + IST);
  const day = local.toISOString().slice(0, 10);
  const midnight = Date.parse(day + 'T00:00:00Z') - IST;
  const hour = local.getUTCHours();

  if (hour >= 12 && hour < 15) {
    return {
      day,
      period: 'daytime',
      start: midnight + 12 * HOUR,
      end: midnight + 15 * HOUR,
    };
  }

  if (hour >= 19 && hour < 22) {
    return {
      day,
      period: 'evening',
      start: midnight + 19 * HOUR,
      end: midnight + 22 * HOUR,
    };
  }

  return null;
}

export function engagementDue(account, window) {
  const seed = createHash('sha256')
    .update(`${account}:${window.day}:${window.period}`)
    .digest()
    .readUInt32BE(0);

  return window.start +
    (seed % Math.floor((window.end - window.start) / MINUTE)) * MINUTE;
}

export async function engagementPreference(account, enabled) {
  await ensureAuthSchema();
  const db = getAuthDb();

  if (typeof enabled === 'boolean') {
    await db.execute({
      sql: `INSERT INTO push_engagement_preferences(account,enabled)
        VALUES(?,?) ON CONFLICT(account)
        DO UPDATE SET enabled=excluded.enabled`,
      args: [account, enabled ? 1 : 0],
    });
  }

  const { rows } = await db.execute({
    sql: 'SELECT enabled FROM push_engagement_preferences WHERE account=?',
    args: [account],
  });

  return { enabled: Number(rows[0]?.enabled) === 1 };
}

export async function scheduleEngagement(now = Date.now()) {
  const window = engagementWindow(now);

  if (!window ||
      !process.env.VAPID_PUBLIC_KEY ||
      !process.env.VAPID_PRIVATE_KEY ||
      !process.env.VAPID_SUBJECT) return 0;

  await ensureAuthSchema();

  const db = getAuthDb();
  const seconds = Math.floor(now / 1000);

  const sql = `
    SELECT d.device,u.id AS account
    FROM push_devices d
    JOIN auth_sessions s ON s.id=d.session
    JOIN auth_users u ON u.id=s.user_id
    JOIN push_engagement_preferences p ON p.account=u.id
    WHERE p.enabled=1
      AND u.deleted_at IS NULL
      AND u.email_verified_at IS NOT NULL
      AND s.revoked_at IS NULL
      AND s.expires_at>?
      AND d.updated>?
      AND NOT EXISTS (
        SELECT 1 FROM auth_sessions a
        WHERE a.user_id=u.id
          AND a.revoked_at IS NULL
          AND a.expires_at>?
          AND a.last_seen_at>?
      )
      AND NOT EXISTS (
        SELECT 1 FROM world_profiles w
        WHERE w.user=u.id AND w.seen>?
      )
      AND NOT EXISTS (
        SELECT 1 FROM push_engagement_history h
        WHERE h.account=u.id
          AND ((h.day=? AND h.period=?) OR h.queued>?)
      )
      AND NOT EXISTS (
        SELECT 1 FROM push_jobs j
        JOIN push_devices other ON other.device=j.device
        JOIN auth_sessions a ON a.id=other.session
        WHERE a.user_id=u.id AND j.expires>?
      )
    ORDER BY d.updated DESC,d.device
  `;

  const args = [
    seconds,
    now - 90 * 24 * HOUR,
    seconds,
    seconds - 2 * 3600,
    now - 15 * MINUTE,
    window.day,
    window.period,
    now - 6 * HOUR,
    now,
  ];

  const candidates = await db.execute({ sql, args });

  if (!candidates.rows.some(row =>
    engagementDue(row.account, window) <= now
  )) return 0;

  const tx = await db.transaction('write');
  const query = (sql, ...args) => tx.execute({ sql, args });
  let queued = 0;

  try {
    const { rows } = await query(sql, ...args);
    const accounts = new Set();

    for (const row of rows) {
      if (accounts.has(row.account)) continue;
      accounts.add(row.account);

      if (engagementDue(row.account, window) > now) continue;

      const claim = await query(
        `INSERT OR IGNORE INTO push_engagement_history
         (account,day,period,queued) VALUES(?,?,?,?)`,
        row.account, window.day, window.period, now,
      );

      if (!claim.rowsAffected) continue;

      await query(
        `INSERT INTO push_jobs(device,event,payload,due,expires)
         VALUES(?,?,?,?,?)`,
        row.device,
        `engagement:${row.account}:${window.day}:${window.period}`,
        JSON.stringify({
          kind: 'engagement',
          account: row.account,
          period: window.period,
        }),
        now,
        Math.min(window.end, now + 15 * MINUTE),
      );

      if (++queued >= 50) break;
    }

    await tx.commit();
    return queued;
  } finally {
    tx.close();
  }
}

export async function canDeliverEngagement(account, now = Date.now()) {
  if (!account) return false;

  const seconds = Math.floor(now / 1000);
  const { rows } = await getAuthDb().execute({
    sql: `
      SELECT 1 FROM push_engagement_preferences p
      WHERE p.account=? AND p.enabled=1
      AND NOT EXISTS (
        SELECT 1 FROM auth_sessions s
        WHERE s.user_id=p.account
          AND s.revoked_at IS NULL
          AND s.expires_at>?
          AND s.last_seen_at>?
      )
      AND NOT EXISTS (
        SELECT 1 FROM world_profiles w
        WHERE w.user=p.account AND w.seen>?
      )
    `,
    args: [
      account,
      seconds,
      seconds - 2 * 3600,
      now - 15 * MINUTE,
    ],
  });

  return rows.length > 0;
}
