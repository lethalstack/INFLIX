// Operator-only. Never mount this on an HTTP route.
import { getAuthDb } from '../database/db.js';

export async function moderate(action, id) {
  const db = getAuthDb();
  if (action === 'queue')
    return (
      await db.execute(
        "SELECT id,category,created_at,status FROM feedback WHERE status<>'resolved' ORDER BY created_at LIMIT 100",
      )
    ).rows;
  if (!id) throw Error('An identifier is required.');
  if (action === 'review')
    return (await db.execute({sql:'SELECT message FROM feedback WHERE id=?',args:[id]})).rows;
  return (await db.batch(moderationCommands(action,id), 'write')).map((r) => r.rowsAffected);
}

export function moderationCommands(action,id) {
  const exec = (sql, ...args) => ({ sql, args });
  const commands = {
    resolve: [exec("UPDATE feedback SET status='resolved' WHERE id=?", id)],
    close: [exec("UPDATE world_posts SET closed=1,poster=NULL,invitation='—' WHERE id=?", id)],
    remove: [exec('DELETE FROM world_messages WHERE id=?', id)],
    restore: [exec('DELETE FROM world_suspensions WHERE account=?', id)],
    suspend: [
      exec('INSERT OR IGNORE INTO world_suspensions VALUES(?,?)', id, Date.now()),
      exec("UPDATE world_posts SET closed=1,poster=NULL,invitation='—' WHERE owner=?", id),
      exec("UPDATE world_requests SET status='Cancelled' WHERE sender=? AND status='Pending'", id),
      exec('UPDATE world_connections SET active=0 WHERE ? IN(a,b)', id),
      exec('DELETE FROM world_profiles WHERE user=?', id),
    ],
  };
  if (!Object.hasOwn(commands, action)) throw Error('Unknown moderation action');
  return commands[action];
}
