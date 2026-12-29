import { del } from '@vercel/blob';
import { getAuthDb } from '../database/db.js';
import { deleteAiAttachmentRecords } from '../ai/cleanup.js';

export async function erase(session, body, now = Math.floor(Date.now() / 1000)) {
  if (!session || body.confirm !== 'DELETE' || body.account !== session.user.id) return false;
  const id = session.user.id;
  const db = getAuthDb();
  const tx = await db.transaction('write');
  const run = (sql, ...args) => tx.execute({ sql, args });
  try {
    if (
      !(
        await run(
          'SELECT 1 FROM auth_sessions WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>? AND created_at BETWEEN ? AND ?',
          session.sessionId,
          id,
          now,
          now - 600,
          now,
        )
      ).rows.length
    )
      return false;
    if (!Number((await run('PRAGMA foreign_keys')).rows[0].foreign_keys))
      throw Error('Cascades required');
    for (const row of (await run('SELECT room,participant FROM private_owners WHERE account=?', id))
      .rows)
      await run(
        'INSERT OR IGNORE INTO deletion_work VALUES(?,?)',
        JSON.stringify({ room: row.room, participant: row.participant }),
        now,
      );
    for (const row of (await run('SELECT blob_url FROM ai_attachments WHERE user_id=?', id)).rows)
      await run(
        'INSERT OR IGNORE INTO deletion_work VALUES(?,?)',
        JSON.stringify({ blob: row.blob_url }),
        now,
      );
    const sessions = 'SELECT id FROM auth_sessions WHERE user_id=?';
    await run(
      'DELETE FROM push_jobs WHERE device IN (SELECT device FROM push_devices WHERE session IN (' +
        sessions +
        '))',
      id,
    );
    await run('DELETE FROM push_devices WHERE session IN (' + sessions + ')', id);
    await run('UPDATE feedback SET email=NULL WHERE email=? COLLATE NOCASE', session.user.email);
    await run('DELETE FROM auth_users WHERE id=?', id);
    await tx.commit();
    return true;
  } finally {
    if (!tx.closed) await tx.rollback();
  }
}

// Persist attachment identifiers before removing the Redis list so retries survive a crash.
export async function drainDeletionWork(store) {
  const db = getAuthDb();
  for (const { task } of (
    await db.execute('SELECT task FROM deletion_work ORDER BY created LIMIT 50')
  ).rows) {
    try {
      const { blob, room, participant, attachment } = JSON.parse(task);
      if (blob)
        await del(blob, {
          token: process.env.AI_BLOB_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN,
        });
      else if (attachment) {
        if ((await deleteAiAttachmentRecords([attachment])).failed) throw Error();
      } else {
        const sessions =
          store || (await (await import('../ai/serverless.js')).getServerlessAiContext()).sessions;
        const scope = { roomCode: room, mode: 'private', participantId: participant };
        await sessions.withSessionLock(scope, async () => {
          const data = await sessions.getSession(scope);
          for (const msg of data?.messages || [])
            for (const id of msg.attachmentIds || []) {
              const record = JSON.stringify({ attachment: { ...scope, id } });
              await db.execute({
                sql: 'INSERT OR IGNORE INTO deletion_work VALUES(?,?)',
                args: [record, Math.floor(Date.now() / 1000)],
              });
            }
          await sessions.deletePrivateSession(room, participant);
        });
      }
      await db.execute({ sql: 'DELETE FROM deletion_work WHERE task=?', args: [task] });
    } catch {
      await db.execute({
        sql: 'UPDATE deletion_work SET created=? WHERE task=?',
        args: [Math.floor(Date.now() / 1000), task],
      });
      console.warn('Deferred account cleanup pending');
    }
  }
}
