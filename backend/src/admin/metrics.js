import { ensureAuthSchema, getAuthDb } from '../database/db.js';
import { hashAuthToken } from '../auth/services/security.js';
export const enabled = () => process.env.ADMIN_METRICS_ENABLED === 'true';
const day = "date('now','+330 minutes')";
const stmt = (sql, ...args) => ({ sql, args });
async function record(commands) {
  if (!enabled()) return;
  await ensureAuthSchema();
  await getAuthDb().batch(commands, 'write');
}
const safe = (commands) =>
  record(commands).catch(() => console.warn('Operational measurement unavailable'));
export function count(metric) {
  if (enabled())
    void safe([
      stmt(
        `INSERT INTO admin_counts VALUES(${day},?,1) ON CONFLICT(day,metric) DO UPDATE SET total=total+1`,
        metric,
      ),
    ]);
}
export function health(service, status) {
  if (enabled())
    void safe([stmt('INSERT OR REPLACE INTO admin_health VALUES(?,?,unixepoch())', service, status)]);
}
export async function presence(user, body) {
  const commands = [
    stmt('INSERT OR IGNORE INTO admin_hours VALUES((unixepoch()+19800)/3600,?)', user),
    stmt('DELETE FROM admin_hours WHERE hour < (unixepoch()+19800)/3600-24'),
    stmt(
      `INSERT INTO admin_activity VALUES(?,${day},unixepoch()) ON CONFLICT(account,day) DO UPDATE SET seen=unixepoch()`,
      user,
    ),
  ];
  if (
    typeof body.proof === 'string' &&
    body.proof.length === 64 &&
    typeof body.visit === 'string' &&
    body.visit.length === 64 &&
    body.proof === hashAuthToken('visit:' + body.visit)
  ) {
    commands.push(
      stmt(
        'UPDATE admin_visits SET account=? WHERE visitor=? AND account IS NULL AND seen>unixepoch()-300',
        user,
        body.visit,
      ),
    );
  }
  await record(commands);
}
function source(room) {
  const item = room.playlist?.find((m) => m.id === room.currentId);
  if (!item) return 'Idle';
  let host = '';
  try {
    host = new URL(item.url).hostname;
  } catch {}
  for (const [platform, pattern] of [
    ['YouTube', /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/],
    ['Twitch', /(^|\.)twitch\.tv$/],
    ['Vimeo', /(^|\.)vimeo\.com$/],
    ['Facebook', /(^|\.)facebook\.com$/],
  ])
    if (pattern.test(host)) return platform;
  return host ? 'Other stream' : 'Local media';
}
const live = new Map();
export function trackState(room) {
  const current = live.get(room.metricId);
  if (current) {
    current.platform = source(room);
    current.playing = !!room.playback?.playing;
  }
}
export function visit(socket, room, host) {
  if (!enabled() || !room.metricId) return {};
  try {
    const id = room.metricId;
    const visitor = hashAuthToken(JSON.stringify([id, socket.data.personId]));
    const entry = live.get(id) || { sockets: new Map() };
    live.set(id, entry);
    entry.sockets.set(visitor, { socket, code: room.code });
    trackState(room);
    return record([
      stmt(
        'INSERT OR IGNORE INTO admin_rooms(id,started,last_seen) VALUES(?,unixepoch(),unixepoch())',
        id,
      ),
      stmt(
        'INSERT INTO admin_visits(room,visitor,host,seen) VALUES(?,?,?,unixepoch()) ON CONFLICT(room,visitor) DO UPDATE SET seen=unixepoch()',
        id,
        visitor,
        host ? 1 : 0,
      ),
    ]).then(() => {
      if (socket.connected) socket.emit('activity:receipt', { visit: visitor, proof: hashAuthToken('visit:' + visitor) });
    }).catch(() => console.warn('Room measurement unavailable'));
  } catch {
    return {};
  }
}
export async function sample() {
  const commands = [];
  for (const [id, entry] of live) {
    for (const [v, { socket, code }] of entry.sockets) {
      if (!socket.connected || !socket.rooms.has(code)) entry.sockets.delete(v);
      else
        commands.push(
          stmt('UPDATE admin_visits SET seen=unixepoch() WHERE room=? AND visitor=?', id, v),
        );
    }
    if (!entry.sockets.size) {
      live.delete(id);
      continue;
    }
    commands.push(
      stmt(
        'UPDATE admin_rooms SET watched=watched+min(60,max(0,unixepoch()-last_seen))*?,last_seen=unixepoch(),platform=? WHERE id=?',
        entry.playing ? 1 : 0,
        entry.platform,
        id,
      ),
    );
  }
  if (commands.length) await record(commands);
}
export function monitor(runtime) {
  if (!enabled()) return;
  let busy = false,
    cycles = 0;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      await sample();
      if (cycles++ % 5 === 0) {
        const redis = runtime?.redis;
        const state = redis
          ? await redis.ping().then(
              () => 'Ready',
              () => 'Unavailable',
            )
          : 'In memory';
        const commands = [
          ['Room server', 'Ready'],
          ['Redis', state],
          [
            'IZO provider',
            process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY ? 'Configured' : 'Check keys',
          ],
        ].map(([k, v]) => stmt('INSERT OR REPLACE INTO admin_health VALUES(?,?,unixepoch())', k, v));
        if (cycles % 60 === 1) {
          commands.push(
            stmt(`INSERT OR IGNORE INTO admin_daily(day,active,registrations)
            SELECT day,count(*),(SELECT count(*) FROM auth_users WHERE deleted_at IS NULL AND date(created_at,'unixepoch','+330 minutes')=a.day)
            FROM admin_activity a WHERE day<${day} GROUP BY day`),
          );
          commands.push(stmt('DELETE FROM admin_hours WHERE hour < (unixepoch()+19800)/3600-24'));
          for (const [table, field, days] of [
            ['admin_activity', 'seen', 31],
            ['admin_rooms', 'last_seen', 31],
            ['admin_audit', 'at', 90],
            ['admin_sessions', 'touched', 1],
          ])
            commands.push(
              stmt('DELETE FROM ' + table + ' WHERE ' + field + '<unixepoch()-?', days * 86400),
            );
        }
        await record(commands);
      }
    } catch {
      console.warn('Operational sampling unavailable');
    } finally {
      busy = false;
    }
  }
  void tick();
  setInterval(tick, 60000).unref();
}
