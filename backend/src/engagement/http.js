import { randomBytes } from 'node:crypto';
import { ensureAuthSchema, getAuthDb } from '../database/db.js';
import { getSession } from '../auth/services/sessions.js';
import { readSessionCookie } from '../auth/cookies.js';
import { isAllowedAuthOrigin } from '../auth/origin.js';

const categories = ['posts', 'invites', 'friends', 'digest', 'promotions'];

export async function preferences(user, change, now = Date.now()) {
  const db = getAuthDb();
  if (change) {
    const { category, enabled } = change;
    if (category === 'all') {
      // A general notification opt-in never grants marketing consent.
      if (enabled) {
        await db.batch(
          categories
            .filter((id) => id !== 'promotions')
            .map((id) => ({
              sql: 'INSERT OR IGNORE INTO email_preferences(user,category,since,stop_token) VALUES(?,?,?,?)',
              args: [user, id, now, randomBytes(32).toString('hex')],
            })),
          'write',
        );
      } else {
        await db.execute({ sql: 'DELETE FROM email_preferences WHERE user=?', args: [user] });
      }
    } else if (enabled) {
      await db.execute({
        sql: 'INSERT OR IGNORE INTO email_preferences(user,category,since,stop_token) VALUES(?,?,?,?)',
        args: [user, category, now, randomBytes(32).toString('hex')],
      });
    } else {
      await db.execute({
        sql: 'DELETE FROM email_preferences WHERE user=? AND category=?',
        args: [user, category],
      });
    }
  }
  const { rows } = await db.execute({
    sql: 'SELECT category FROM email_preferences WHERE user=?',
    args: [user],
  });
  return rows.map((row) => row.category);
}

export async function emailHandler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const stop = new URL(req.url, 'https://localhost').searchParams.get('unsubscribe');
    if (stop !== null) {
      if (!/^[a-f0-9]{64}$/.test(stop)) return res.status(400).end();
      // Mail scanners can follow links. Only a POST changes a preference.
      if (req.method === 'POST') {
        await ensureAuthSchema();
        await getAuthDb().execute({
          sql: 'DELETE FROM email_preferences WHERE stop_token=?',
          args: [stop],
        });
      } else if (req.method !== 'GET') return res.status(405).end();
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>INFLIX email</title>
      <body style="background:#101115;color:white;text-align:center;font:16px system-ui;padding:12vh 20px"><b style="letter-spacing:5px">INFLIX</b>
      ${req.method === 'GET' ? '<h2>Stop this type of email?</h2><form method="post"><button style="border:0;border-radius:32px;padding:12px 24px;background:#ff2948;color:white;font:inherit">Unsubscribe</button></form>' : '<h2>Unsubscribe request processed.</h2>'}
      <p>Account and security emails stay on.</p></body>`);
    }
    if (req.method !== 'POST' || !isAllowedAuthOrigin(req)) return res.status(403).end();
    const token = readSessionCookie(req.headers.cookie);
    const session = token && (await getSession(token));
    if (!session || req.body?.account !== session.user.id) return res.status(401).end();
    const change = req.body.change;
    if (
      change !== undefined &&
      (![...categories, 'all'].includes(change?.category) || typeof change.enabled !== 'boolean')
    )
      return res.status(400).end();
    return res.json({ enabled: await preferences(session.user.id, change) });
  } catch {
    return res.status(503).json({ error: 'Email settings unavailable.' });
  }
}
