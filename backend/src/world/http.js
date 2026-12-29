import { pushKey, registerPush, startPush, wakePush } from '../push.js';
import { streamWorld, notifyWorld } from './live.js';
import { engagementPreference } from '../pushEngagement.js';
import { lookupPosters } from './posters.js';
import { ensureAuthSchema } from '../database/db.js';
import { readSessionCookie } from '../auth/cookies.js';
import { getSession } from '../auth/services/sessions.js';
import { consumeRateLimit } from '../auth/services/rateLimit.js';
import { isAllowedAuthOrigin } from '../auth/origin.js';
import { worldAction, WorldError, cleanWorld } from './service.js';

export async function worldHandler(req, res, { defer } = {}) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    if (
      req.method === 'GET' &&
      process.env.CRON_SECRET &&
      req.headers.authorization === 'Bearer ' + process.env.CRON_SECRET
    ) {
      await ensureAuthSchema();
      await cleanWorld();
      await (await import('../auth/delete.js')).drainDeletionWork(req.app?.locals?.aiSessions);
      return res.json({ ok: true });
    }
    if (req.method !== 'POST' || !isAllowedAuthOrigin(req))
      return res.status(403).json({ error: 'Request unavailable.' });
    if (req.body?.action === 'push-key') return res.json({ key: pushKey() });
    const token = readSessionCookie(req.headers.cookie);
    const session = token && (await getSession(token));
    if (['push-register', 'push-remove'].includes(req.body?.action)) return await registerPush(req, res, session);
    if (!session || session.user.id !== req.body?.account)
      return res.status(401).json({ error: 'Sign in again to continue.' });
    const read = ['unread', 'view', 'heartbeat', 'listen', 'posters'].includes(req.body.action);
    const rate = await consumeRateLimit({
      scope: read ? 'world:read:' + req.body.action : 'world:write',
      identifier: session.user.id,
      limit: read ? 100 : 40,
      windowSeconds: 60,
    });
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Please pause for a moment.' });
    }
    const { action, section, title } = req.body;
    const user = session.user.id;
    if (action === 'push-engagement') {
      const enabled = req.body.enabled;
      if (enabled !== undefined && typeof enabled !== 'boolean')
        return res.status(400).json({ error: 'Invalid preference.' });
      return res.json(await engagementPreference(user, enabled));
    }
    if (action === 'listen') return streamWorld(res, user, section);
    if (action === 'posters') return res.json({ items: await lookupPosters(title) });
    const { audience, ...result } = await worldAction(user, req.body);
    if (action === 'party' || action === 'send' || action === 'save' || (action === 'heartbeat' && audience)) {
      const delivery = wakePush();
      if (defer) defer(delivery);
    }
    if (audience) await notifyWorld(audience.users, audience.sections);
    return res.json(result);
  } catch (error) {
    if (error instanceof WorldError) return res.status(409).json({ error: error.message });
    console.error('World request failed', error.code);
    return res.status(503).json({ error: 'World is temporarily unavailable.' });
  }
}

export function scheduleWorldCleanup() {
  if (!process.env.TURSO_DATABASE_URL) return;
  startPush();
  setInterval(
    () =>
      ensureAuthSchema()
        .then(() => cleanWorld())
        .then(async () => (await import('../auth/delete.js')).drainDeletionWork())
        .catch(() => console.error('World cleanup failed')),
    300000,
  ).unref();
}
