import { warnAuthor } from './warnings.js';
import { ensureAuthSchema } from '../database/db.js';
import { authorize, begin, configured, login } from './auth.js';
import { change, dashboard } from './dashboard.js';

export async function adminHandler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const host = req.headers.host;
  const local =
    !process.env.VERCEL && process.env.NODE_ENV !== 'production' && host === 'localhost:5173';
  if (
    (!local && host !== 'admin.inflix.live') ||
    req.method !== 'POST' ||
    req.headers.origin !== 'https://' + host ||
    !req.headers['content-type']?.startsWith('application/json') ||
    req.headers['x-inflix-admin'] !== '1'
  )
    return res.status(403).json({ error: 'Access denied.' });
  if (!configured()) return res.status(503).json({ error: 'Owner sign-in is not configured.' });
  try {
    const action = req.body?.action;
    if (action === 'challenge') return begin(res);
    await ensureAuthSchema();
    if (action === 'login') return await login(req, res);
    if (!action || !(await authorize(req, res)))
      return res.status(401).json({ error: 'Sign in again.' });
    if (action === 'logout') return res.json({ ok: true });
    if (action === 'read') {
      const data = await dashboard(req.body);
      if (data) return res.json(data);
    }
    if (action === 'change' && req.body.operation === 'warn') {
      const error = await warnAuthor(req.body);
      return error ? res.status(400).json({ error }) : res.json({ ok: true });
    }
    if (action === 'change' && (await change(req.body))) return res.json({ ok: true });
    return res.status(400).json({ error: 'Action unavailable. Refresh and try again.' });
  } catch {
    return res.status(503).json({ error: 'Dashboard unavailable. Please retry.' });
  }
}
