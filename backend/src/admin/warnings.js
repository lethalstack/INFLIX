import { z } from 'zod/v3';
import { getAuthDb } from '../database/db.js';
import { escape } from '../engagement/template.js';
import { audit } from './auth.js';

// Resolve the recipient from the reported post, never from form input or reporter contact.
export async function warnAuthor({ id, confirm, message }, send = fetch, env = process.env) {
  const from = env.RESEND_FROM_EMAIL;
  if (!from || !env.RESEND_API_KEY) return 'Email sender is not configured.';
  if (
    confirm !== true ||
    typeof id !== 'string' ||
    typeof message !== 'string' ||
    message.includes('[specific rule]') ||
    message.trim().length < 10 ||
    message.length > 1500
  )
    return 'Enter a warning of 10 to 1,500 characters.';
  const db = getAuthDb();
  const tx = await db.transaction('write');
  let author;
  try {
    const report = (
      await tx.execute({
        sql: "SELECT message FROM feedback WHERE id=? AND status!='resolved'",
        args: [id],
      })
    ).rows[0];
    const prefix = '[World report] ';
    if (!report?.message.startsWith(prefix)) return 'Open post report required.';
    let data;
    try {
      data = JSON.parse(report.message.slice(prefix.length));
    } catch {
      return 'Incomplete report.';
    }
    if (
      data?.kind !== 'post' ||
      typeof data.id !== 'string' ||
      typeof data.evidence?.target !== 'string'
    )
      return 'A reported post is required.';
    author = (
      await tx.execute({
        sql: `SELECT u.email,u.id,p.title FROM world_posts p
      JOIN auth_users u ON u.id=p.owner WHERE p.id=? AND u.id=? AND p.title=?
      AND u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM email_suppressions WHERE user=u.id)`,
        args: [data.id, data.evidence.target, data.evidence.title ?? null],
      })
    ).rows[0];
    if (!author || !z.string().email().safeParse(author.email).success)
      return 'Post or verified recipient unavailable.';
    const claim = await tx.execute({
      sql: `INSERT OR IGNORE INTO admin_warnings
      SELECT ?,?,?,unixepoch(),'pending' WHERE NOT EXISTS(
      SELECT 1 FROM admin_warnings WHERE recipient=? AND at>unixepoch()-86400)`,
      args: [id, data.id, author.id, author.id],
    });
    if (!claim.rowsAffected) return 'Already reviewed or author warned within 24 hours.';
    await tx.execute(audit('warning requested', id));
    await tx.commit();
  } finally {
    tx.close();
  }
  const subject = 'Community guidelines notice from INFLIX';
  const text =
    'Regarding your World post “' +
    author.title +
    '”\n\n' +
    message.trim() +
    '\n\nINFLIX Community Team';
  let state = 'unconfirmed';
  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'warning/' + id,
      },
      body: JSON.stringify({
        from,
        to: [author.email],
        subject,
        text,
        html: `<div style="background:#101116;color:white;padding:28px;font:16px/1.6 Arial"><b style="color:#ff3854;letter-spacing:3px">INFLIX</b><h2>Community guidelines notice</h2><div style="white-space:pre-wrap">${escape(text)}</div></div>`,
      }),
    });
    if (response.ok && (await response.json()).id) state = 'accepted';
    else if (response.status >= 400 && response.status < 500) state = 'rejected';
  } catch {
    /* An ambiguous transport failure must not trigger another email. */
  }
  await db.batch(
    [
      { sql: 'UPDATE admin_warnings SET state=? WHERE report=?', args: [state, id] },
      audit('warning ' + state, id),
    ],
    'write',
  );
  return state === 'accepted'
    ? null
    : 'Email ' + state + '. Check Resend before taking further action.';
}
