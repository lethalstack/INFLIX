import { engagementCopy } from './pushEngagementCopy.js';
import { createHash } from 'node:crypto';
import { ensureAuthSchema, getAuthDb } from './database/db.js';

const HOUR = 3600000;
const MINUTE = 60000;
export function engagementWindow(now, timeZone) {
  if (!timeZone) return null;
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(now);
  } catch {
    return null;
  }
  const { year, month, day, hour, minute } = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  const h = Number(hour);
  const startHour = h >= 12 && h < 15 ? 12 : h >= 19 && h < 22 ? 19 : null;
  if (startHour === null) return null;
  const start =
    Math.floor(now / MINUTE) * MINUTE - Number(minute) * MINUTE - (h - startHour) * HOUR;
  return {
    day: [year, month, day].join('-'),
    period: startHour === 12 ? 'daytime' : 'evening',
    start,
    end: start + 3 * HOUR,
  };
}

export function engagementDue(account, window) {
  const seed = createHash('sha256')
    .update(`${account}:${window.day}:${window.period}`)
    .digest()
    .readUInt32BE(0);

  return window.start + (seed % Math.floor((window.end - window.start) / MINUTE)) * MINUTE;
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

  return { enabled: Number(rows[0]?.enabled ?? 1) === 1 };
}

export async function scheduleEngagement(now = Date.now()) {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT)
    return 0;

  await ensureAuthSchema();

  const db = getAuthDb();
  const seconds = Math.floor(now / 1000);

  const sql = `
    SELECT d.device,u.id AS account,z.zone
    FROM push_devices d
    JOIN auth_sessions s ON s.id=d.session
    JOIN auth_users u ON u.id=s.user_id
    JOIN push_time_zones z ON z.device=d.device
    LEFT JOIN push_engagement_preferences p ON p.account=u.id
    WHERE COALESCE(p.enabled,1)=1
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
          AND h.queued>?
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
    now - 6 * HOUR,
    now,
  ];

  const candidates = await db.execute({ sql, args });

  // Pick the most recently registered device before testing its local window.
  const windows = new Map();
  function* dueDevices(rows) {
    const seen = new Set();
    for (const row of rows) {
      if (seen.has(row.account)) continue;
      seen.add(row.account);
      if (!windows.has(row.zone)) windows.set(row.zone, engagementWindow(now, row.zone));
      const window = windows.get(row.zone);
      if (window && engagementDue(row.account, window) <= now) yield { row, window };
    }
  }
  if (dueDevices(candidates.rows).next().done) return 0;

  const tx = await db.transaction('write');
  const query = (sql, ...args) => tx.execute({ sql, args });
  let queued = 0;

  try {
    const { rows } = await query(sql, ...args);
    for (const { row, window } of dueDevices(rows)) {
      const claim = await query(
        `INSERT OR IGNORE INTO push_engagement_history
         (account,day,period,queued) VALUES(?,?,?,?)`,
        row.account,
        window.day,
        window.period,
        now,
      );

      if (!claim.rowsAffected) continue;

      await query(
        `INSERT INTO push_jobs(device,event,payload,due,expires)
         VALUES(?,?,?,?,?)`,
        row.device,
        `engagement:${row.account}:${window.day}:${window.period}`,
        JSON.stringify({
          kind: 'engagement',
          ...engagementCopy(window.period, row.device),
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
      SELECT 1 FROM auth_users u
      LEFT JOIN push_engagement_preferences p ON p.account=u.id
      WHERE u.id=? AND u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL AND COALESCE(p.enabled,1)=1
      AND NOT EXISTS (
        SELECT 1 FROM auth_sessions s
        WHERE s.user_id=u.id
          AND s.revoked_at IS NULL
          AND s.expires_at>?
          AND s.last_seen_at>?
      )
      AND NOT EXISTS (
        SELECT 1 FROM world_profiles w
        WHERE w.user=u.id AND w.seen>?
      )
    `,
    args: [account, seconds, seconds - 2 * 3600, now - 15 * MINUTE],
  });

  return rows.length > 0;
}
