import { getAuthDb } from '../database/db.js';
import { audit, owner, run } from './auth.js';
import { moderationCommands } from '../world/moderation.js';

const day = "date('now','+330 minutes')";
const list = async (sql, ...args) => (await run(sql, ...args)).rows;
const one = async (sql, ...args) => (await list(sql, ...args))[0];
const reported = "(message LIKE '[World report] %' OR message LIKE '[IZO report] %')";
export async function dashboard({ section, offset = 0, query = '' }) {
  const start = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
  const term = typeof query === 'string' ? query.trim().slice(0, 100) : '';
  const page = async (sql, ...args) => {
    const rows = await list(sql + ' LIMIT 31 OFFSET ?', ...args, start);
    return { rows: rows.slice(0, 30), more: rows.length > 30 };
  };
  switch (section) {
    case 'Overview':
      return {
        stats: await one(`SELECT (SELECT count(*) FROM auth_users WHERE deleted_at IS NULL) AS Accounts,
 (SELECT count(distinct account) FROM admin_activity WHERE seen>unixepoch()-180) AS "Online now",
 (SELECT count(*) FROM admin_activity WHERE day=${day}) AS "Active today",
 (SELECT count(distinct account) FROM admin_activity WHERE seen>unixepoch()-604800) AS "7 days",
 (SELECT count(distinct account) FROM admin_activity WHERE seen>unixepoch()-2592000) AS "30 days",
 (SELECT count(*) FROM admin_activity a JOIN auth_users u ON u.id=a.account WHERE a.day=${day} AND date(u.created_at,'unixepoch','+330 minutes')<a.day) AS "Returning today",
 (SELECT count(*) FROM auth_users WHERE deleted_at IS NULL AND date(created_at,'unixepoch','+330 minutes')=${day}) AS "New today",
 (SELECT count(distinct room) FROM admin_visits WHERE seen>unixepoch()-125) AS "Live rooms",
 (SELECT count(*) FROM feedback WHERE status!='resolved' AND ${reported}) AS "Open reports"`),
        trend:
          await list(`WITH RECURSIVE days(d) AS (SELECT date('now','+330 minutes','-6 days') UNION ALL SELECT date(d,'+1 day') FROM days WHERE d<${day})
 SELECT d,(SELECT count(*) FROM admin_activity WHERE day=d) active,(SELECT count(*) FROM auth_users WHERE deleted_at IS NULL AND date(created_at,'unixepoch','+330 minutes')=d) registrations FROM days`),
        rows: await list(
          'SELECT display_name AS Name,created_at AS Joined FROM auth_users WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 6',
        ),
      };
    case 'Users':
      return page(
        `SELECT u.id,u.display_name AS Name,u.email AS Email,u.created_at AS Joined,
 max(coalesce((SELECT max(seen) FROM admin_activity WHERE account=u.id),0),coalesce((SELECT max(last_seen_at) FROM auth_sessions WHERE user_id=u.id),0)) AS "Last seen",
 (SELECT count(*) FROM admin_visits WHERE account=u.id AND host=1) AS Created,
 (SELECT count(*) FROM admin_visits WHERE account=u.id AND host=0) AS "Rooms joined",
 (SELECT count(*) FROM push_devices d JOIN auth_sessions s ON s.id=d.session WHERE s.user_id=u.id AND s.expires_at>unixepoch() AND s.revoked_at IS NULL) Devices,
 (SELECT group_concat(category,', ') FROM email_preferences WHERE user=u.id) AS "Email topics",
 CASE WHEN w.account IS NOT NULL THEN 'Suspended' WHEN email_verified_at IS NULL THEN 'Unverified' ELSE 'Active' END AS "World access"
 FROM auth_users u LEFT JOIN world_suspensions w ON u.id=w.account WHERE u.deleted_at IS NULL AND
 (instr(lower(u.email),lower(?)) OR instr(lower(u.display_name),lower(?))) ORDER BY u.created_at DESC,u.id`,
        term,
        term,
      );
    case 'Rooms':
      return {
        stats:
          await one(`SELECT count(*) AS "Rooms tracked",count(*) FILTER(WHERE date(started,'unixepoch','+330 minutes')=${day}) AS "Created today",
 (SELECT count(*) FROM admin_visits WHERE seen>unixepoch()-125) AS "Live participants",coalesce(round(avg(watched)/60,1),0) AS "Avg. play min" FROM admin_rooms`),
        platforms: await list(
          "SELECT platform AS Platform,count(*) AS Rooms FROM admin_rooms WHERE platform!='Idle' GROUP BY platform ORDER BY Rooms DESC",
        ),
        ...(await page(
          `SELECT substr(r.id,1,8) AS Room,started AS Started,count(v.visitor) FILTER(WHERE v.seen>unixepoch()-125) AS Online,count(v.visitor) AS Participants,round((last_seen-started)/60.0,1) AS "Duration min",round(watched/60.0,1) AS "Play min",platform AS Platform FROM admin_rooms r LEFT JOIN admin_visits v ON r.id=v.room GROUP BY r.id ORDER BY Online DESC,last_seen DESC`,
        )),
      };
    case 'World':
      return {
        stats:
          await one(`SELECT count(*) AS "Retained posts",count(*) FILTER(WHERE closed=0 AND expires_at>unixepoch()*1000) AS "Active posts",
 (SELECT count(*) FROM world_requests WHERE status='Pending') AS Pending,
 (SELECT count(*) FROM world_connections WHERE active=1) AS Connections,
 (SELECT count(*) FROM world_blocks) AS Blocks,
 (SELECT count(*) FROM world_suspensions) AS Suspensions FROM world_posts`),
        ...(await page(
          'SELECT id,title AS Title,genre AS Genre,language AS Language,created_at/1000 AS Posted FROM world_posts WHERE closed=0 AND expires_at>unixepoch()*1000 ORDER BY created_at DESC',
        )),
      };
    case 'Reports':
    case 'Support': {
      const result = await page(
        `SELECT id,category AS Category,status AS Status,created_at AS Received,email AS Contact,message AS Message FROM feedback WHERE ${section === 'Reports' ? reported : 'NOT ' + reported} ORDER BY status='resolved',created_at DESC`,
      );
      for (const row of result.rows) {
        if (section === 'Reports') {
          row.Category = row.Message.startsWith('[IZO') ? 'IZO' : 'World';
          try {
            const data = JSON.parse(row.Message.slice(row.Message.indexOf(']') + 1));
            row.Message = JSON.stringify(data, null, 2);
            if (row.Category === 'World' && ['post', 'message'].includes(data.kind)) {
              row.item = data.id;
              row.kind = data.kind;
            }
          } catch {
            /* Truncated evidence is still readable. */
          }
        } else if (row.Message.startsWith('[Child safety]')) row.Category = 'Child safety';
        else if (row.Message.startsWith('[Copyright report]')) row.Category = 'Copyright';
      }
      return result;
    }
    case 'Notifications':
      return {
        stats:
          await one(`SELECT (SELECT count(*) FROM push_devices) Devices,(SELECT count(*) FROM push_time_zones) AS "With time zone",
 (SELECT count(distinct user) FROM email_preferences WHERE category!='promotions') Subscribers,
 (SELECT count(*) FROM email_suppressions) Suppressed,
 (SELECT count(*) FROM push_jobs) AS "Push queue",
 (SELECT count(*) FROM push_engagement_history WHERE day=${day}) AS "Reminders queued today"`),
        rows: await list(`SELECT 'Email' AS Channel,category AS Type,state AS Outcome,count(*) AS Total,min(CASE WHEN state='pending' THEN due/1000 END) AS "Next attempt" FROM email_jobs GROUP BY category,state
 UNION ALL SELECT 'Push','All',substr(metric,6),sum(total),NULL FROM admin_counts WHERE metric LIKE 'push:%' AND day=${day} GROUP BY metric
 UNION ALL SELECT 'Push','All','queued',count(*),min(due)/1000 FROM push_jobs HAVING count(*)>0`),
      };
    case 'Health':
      return {
        rows: [
          { Service: 'Turso', Status: 'Connected', Checked: Math.floor(Date.now() / 1000) },
          ...(await list(
            "SELECT service AS Service,CASE WHEN checked<unixepoch()-420 THEN 'Stale' ELSE status END AS Status,checked AS Checked FROM admin_health ORDER BY service",
          )),
        ],
        issues: await list(
          "SELECT day AS Day,metric AS Event,total AS Count FROM admin_counts WHERE metric LIKE 'error:%' ORDER BY day DESC LIMIT 30",
        ),
      };
    case 'Activity':
      return page(
        'SELECT at AS Time,action AS Action,target AS Reference FROM admin_audit ORDER BY id DESC',
      );
    default:
      return null;
  }
}

export async function change({ operation, id, confirm }) {
  if (confirm !== true || typeof id !== 'string' || !id || id.length > 128) return false;
  const db = getAuthDb();
  const tx = await db.transaction('write');
  try {
    const types = {
      suspend: 'SELECT id FROM auth_users WHERE id=? AND email<>? AND deleted_at IS NULL',
      restore: 'SELECT account FROM world_suspensions WHERE account=?',
      resolve: "SELECT id FROM feedback WHERE id=? AND status!='resolved'",
      close: 'SELECT id FROM world_posts WHERE id=? AND closed=0',
      remove:
        "SELECT id FROM world_messages WHERE id=? AND EXISTS(SELECT 1 FROM feedback WHERE message LIKE '[World report] %' AND json_valid(substr(message,16)) AND json_extract(substr(message,16),'$.kind')='message' AND json_extract(substr(message,16),'$.id')=world_messages.id)",
    };
    if (!Object.hasOwn(types, operation)) return false;
    const found = await tx.execute({
      sql: types[operation],
      args: operation === 'suspend' ? [id, owner] : [id],
    });
    if (!found.rows.length) return false;
    for (const command of moderationCommands(operation, id)) await tx.execute(command);
    await tx.execute(audit(operation, id));
    await tx.commit();
    return true;
  } finally {
    tx.close();
  }
}
