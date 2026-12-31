import { getAuthDb } from '../database/db.js';
import { audit, owner, run } from './auth.js';
import { moderationCommands } from '../world/moderation.js';

const day = "date('now','+330 minutes')";
const list = async (sql, ...args) => (await run(sql, ...args)).rows;
const one = async (sql, ...args) => (await list(sql, ...args))[0];
const reported = "(message LIKE '[World report] %' OR message LIKE '[IZO report] %')";
export async function dashboard(input) {
  const data = await readSection(input);
  if (!data || !['Overview', 'Rooms', 'Users', 'Health'].includes(input.section)) return data;
  const heartbeat = await one(
    "SELECT checked,unixepoch()-checked AS age FROM admin_health WHERE service='Room server'",
  );
  data.roomTracking = !heartbeat ? 'Missing' : heartbeat.age > 420 ? 'Stale' : 'Ready';
  if (input.section === 'Health' && !heartbeat)
    data.rows.push({ Service: 'Room server', Status: 'No heartbeat', Checked: null });
  return data;
}
async function trend(range) {
  if (range === '24h')
    return list(`WITH RECURSIVE hours(h) AS (
    SELECT (unixepoch()+19800)/3600-23 UNION ALL SELECT h+1 FROM hours WHERE h<(unixepoch()+19800)/3600)
    SELECT strftime('%Y-%m-%dT%H:00',h*3600,'unixepoch') d,
    (SELECT count(*) FROM admin_hours WHERE hour=h) active,
    (SELECT count(*) FROM auth_users WHERE deleted_at IS NULL AND created_at>=h*3600-19800 AND created_at<(h+1)*3600-19800) registrations FROM hours ORDER BY h`);
  const start =
    range === 'all'
      ? `(SELECT min(d) FROM (SELECT min(day) d FROM admin_daily UNION ALL SELECT min(day) FROM admin_activity UNION ALL SELECT date(min(created_at),'unixepoch','+330 minutes') FROM auth_users WHERE deleted_at IS NULL UNION ALL SELECT ${day}))`
      : `date(${day},'-${range === '30d' ? 29 : 6} days')`;
  return list(`WITH RECURSIVE days(d) AS (SELECT ${start} UNION ALL SELECT date(d,'+1 day') FROM days WHERE d<${day}),
    signups AS (SELECT date(created_at,'unixepoch','+330 minutes') registered,count(*) n FROM auth_users WHERE deleted_at IS NULL GROUP BY registered),
    activity AS (SELECT day,count(*) n FROM admin_activity GROUP BY day)
    SELECT d,coalesce(history.active,activity.n,0) active,coalesce(history.registrations,signups.n,0) registrations
    FROM days LEFT JOIN admin_daily history ON history.day=d LEFT JOIN signups ON registered=d LEFT JOIN activity ON activity.day=d ORDER BY d`);
}
async function readSection({ section, offset = 0, query = '', range = '7d' }) {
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
        trend: await trend(range),
        rows: await list(
          'SELECT display_name AS Name,created_at AS Joined FROM auth_users WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 6',
        ),
      };
    case 'Users':
      return page(
        `SELECT * FROM (SELECT u.id,lower(u.email)=? AS isOwner,u.display_name AS Name,u.email AS Email,u.created_at AS Joined,
 EXISTS(SELECT 1 FROM admin_activity WHERE account=u.id AND seen>unixepoch()-180) AS Online,
 max(coalesce((SELECT max(seen) FROM admin_activity WHERE account=u.id),0),coalesce((SELECT max(last_seen_at) FROM auth_sessions WHERE user_id=u.id),0)) AS "Last seen",
 (SELECT count(distinct room) FROM admin_visits JOIN admin_rooms ON room=admin_rooms.id WHERE account=u.id AND host=1 AND started>unixepoch()-2678400) AS Created,
 (SELECT count(distinct v.room) FROM admin_visits v WHERE v.account=u.id AND v.host=0 AND v.seen>unixepoch()-2678400 AND NOT EXISTS(SELECT 1 FROM admin_visits h WHERE h.room=v.room AND h.account=u.id AND h.host=1)) AS "Rooms joined",
 (SELECT count(*) FROM push_devices d JOIN auth_sessions s ON s.id=d.session WHERE s.user_id=u.id AND s.expires_at>unixepoch() AND s.revoked_at IS NULL) Devices,
 (SELECT group_concat(category,', ') FROM email_preferences WHERE user=u.id) AS "Email topics",
 CASE WHEN w.account IS NOT NULL THEN 'Suspended' WHEN email_verified_at IS NULL THEN 'Unverified' ELSE 'Active' END AS "World access"
 FROM auth_users u LEFT JOIN world_suspensions w ON u.id=w.account WHERE u.deleted_at IS NULL AND
 (instr(lower(u.email),lower(?)) OR instr(lower(u.display_name),lower(?))))
 ORDER BY Online DESC,max("Last seen",Joined) DESC,Joined DESC,id`,
        owner,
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
 (SELECT count(*) FROM world_requests q JOIN world_posts p ON p.id=q.post WHERE q.status='Pending' AND p.closed=0 AND p.expires_at>unixepoch()*1000) AS Pending,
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
        `SELECT id,(SELECT state FROM admin_warnings WHERE report=feedback.id) AS Warning,category AS Category,status AS Status,created_at AS Received,email AS Contact,message AS Message FROM feedback WHERE ${section === 'Reports' ? reported : 'NOT ' + reported} ORDER BY status='resolved',created_at DESC`,
      );
      for (const row of result.rows) {
        if (section === 'Reports') {
          row.Category = row.Message.startsWith('[IZO') ? 'IZO' : 'World';
          try {
            const data = JSON.parse(row.Message.slice(row.Message.indexOf(']') + 1));
            row.Message = JSON.stringify(data, null, 2);
            if (row.Category === 'World' && ['post', 'message'].includes(data.kind)) {
              if (data.kind === 'post') row.postTitle = data.evidence?.title;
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
          await one(`SELECT (SELECT count(*) FROM push_devices) Devices,
 (SELECT count(*) FROM push_devices d JOIN auth_sessions s ON s.id=d.session JOIN auth_users u ON u.id=s.user_id WHERE s.expires_at>unixepoch() AND s.revoked_at IS NULL AND u.deleted_at IS NULL) AS "Account-linked devices",
 (SELECT count(*) FROM push_time_zones) AS "With time zone",
 (SELECT count(distinct user) FROM email_preferences WHERE category!='promotions') Subscribers,
 (SELECT count(*) FROM email_suppressions) Suppressed,
 (SELECT count(*) FROM push_jobs) AS "Push queue",
 (SELECT count(*) FROM push_engagement_history WHERE day=${day}) AS "Reminders queued today"`),
        rows: await list(`SELECT 'Email' AS Channel,category AS Type,state AS Outcome,count(*) AS Total,min(CASE WHEN state='pending' THEN due/1000 END) AS "Next attempt" FROM email_jobs GROUP BY category,state
 UNION ALL SELECT 'Push','All',substr(metric,6),sum(total),NULL FROM admin_counts WHERE metric LIKE 'push:%' AND day=${day} GROUP BY metric
 UNION ALL SELECT 'Push','All','queued',queued,next_due FROM (SELECT count(*) AS queued,min(due)/1000 AS next_due FROM push_jobs) WHERE queued>0`),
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
      suspend: 'SELECT id FROM auth_users WHERE id=? AND lower(email)<>? AND deleted_at IS NULL',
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
