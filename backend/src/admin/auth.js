import { OAuth2Client } from 'google-auth-library';
import { TOTP } from 'otpauth';
import { randomBytes } from 'node:crypto';
import { getAuthDb } from '../database/db.js';
import { hashAuthToken } from '../auth/services/security.js';
import { consumeRateLimit } from '../auth/services/rateLimit.js';
import { getClientAddress } from '../auth/request.js';

export const owner = 'inflixclub@gmail.com';
const google = new OAuth2Client();
const fresh = () => randomBytes(32).toString('base64url');
const cookie = (req, key) =>
  req.headers.cookie
    ?.split(/;\s*/)
    .find((x) => x.startsWith(key + '='))
    ?.slice(key.length + 1);
const set = (name, value, ttl) =>
  name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + ttl;
const sid = '__Host-inflix-admin',
  challenge = '__Host-inflix-challenge';
export const run = (sql, ...args) => getAuthDb().execute({ sql, args });
export const audit = (action, target = '') => ({
  sql: 'INSERT INTO admin_audit(at,action,target) VALUES(unixepoch(),?,?)',
  args: [action, target],
});
export function configured() {
  return !!(
    process.env.GOOGLE_CLIENT_ID &&
    /^[A-Z2-7]{32}$/.test(process.env.ADMIN_TOTP_SECRET || '') &&
    Buffer.byteLength(process.env.AUTH_TOKEN_PEPPER || '') >= 32
  );
}
export function begin(res) {
  const nonce = fresh();
  res.setHeader('Set-Cookie', set(challenge, nonce, 300));
  return res.json({ nonce, clientId: process.env.GOOGLE_CLIENT_ID });
}
export async function login(
  req,
  res,
  verify = async (credential) =>
    (
      await google.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID })
    ).getPayload(),
) {
  const nonce = cookie(req, challenge);
  const { credential, code } = req.body;
  const deny = (reason) => {
    console.warn('[ADMIN AUTH] Login rejected:', reason);
    return res.status(403).json({ error: 'Verify the owner account and use a fresh authenticator code.' });
  };
  if (
    !nonce ||
    typeof credential !== 'string' ||
    credential.length > 10000 ||
    typeof code !== 'string' ||
    !/^\d{6}$/.test(code)
  )
    return deny('missing_challenge_or_invalid_input');
  const allowed = async (scope, identifier, limit) =>
    (await consumeRateLimit({ scope, identifier, limit, windowSeconds: 300 })).allowed;
  if (!(await allowed('admin-google', getClientAddress(req), 20))) return deny('google_rate_limit');
  let user;
  try {
    user = await verify(credential);
  } catch {
    return deny('google_token_verification_failed');
  }
  const now = Date.now();
  if (
    user?.email !== owner ||
    user.email_verified !== true ||
    !user.sub ||
    user.nonce !== nonce ||
    !Number.isFinite(user.iat) ||
    Math.abs(now - user.iat * 1000) > 300000
  )
    return deny(
      'google_identity_validation: ' + JSON.stringify({
        emailMatches: user?.email === owner,
        receivedEmail: user?.email === owner ? '[matches]' : user?.email,
        expectedEmail: owner,
        emailVerified: user?.email_verified === true,
        subjectPresent: !!user?.sub,
        noncePresent: !!user?.nonce,
        nonceMatches: user?.nonce === nonce,
        issuedAtValid: Number.isFinite(user?.iat),
        tokenFresh: Math.abs(now - user?.iat * 1000) <= 300000
      })
    );
  if (!(await allowed('admin-second', owner, 8))) return deny('authenticator_rate_limit');
  const delta = new TOTP({ secret: process.env.ADMIN_TOTP_SECRET }).validate({
    token: code,
    window: 1,
    timestamp: now,
  });
  if (delta === null) return deny('authenticator_code_mismatch');
  const step = Math.floor(now / 30000) + delta;
  // First successful Google + authenticator login pins the immutable Google subject.
  const tx = await getAuthDb().transaction('write');
  const token = fresh();
  try {
    const claim = await tx.execute({
      sql: `INSERT INTO admin_owner VALUES(1,?,?)
 ON CONFLICT(singleton) DO UPDATE SET last_step=excluded.last_step
 WHERE subject=excluded.subject AND last_step<excluded.last_step`,
      args: [user.sub, step],
    });
    if (!claim.rowsAffected) {
      await tx.rollback();
      return deny('subject_mismatch_or_code_replay');
    }
    await tx.execute(
      'DELETE FROM admin_sessions WHERE touched<=unixepoch()-900 OR issued<=unixepoch()-28800',
    );
    await tx.execute({
      sql: 'INSERT INTO admin_sessions VALUES(?,?,unixepoch(),unixepoch())',
      args: [hashAuthToken(token), user.sub],
    });
    await tx.execute(audit('login'));
    await tx.commit();
  } finally {
    tx.close();
  }
  res.setHeader('Set-Cookie', [set(sid, token, 28800), set(challenge, '', 0)]);
  return res.json({ ok: true });
}
export async function authorize(req, res) {
  const token = cookie(req, sid);
  if (!token || !/^[\w-]{43}$/.test(token)) return false;
  const digest = hashAuthToken(token);
  if (req.body.action === 'logout') {
    await run('DELETE FROM admin_sessions WHERE digest=?', digest);
    res.setHeader('Set-Cookie', set(sid, '', 0));
    return true;
  }
  const where =
    ' WHERE digest=? AND subject=(SELECT subject FROM admin_owner WHERE singleton=1) AND touched>unixepoch()-900 AND issued>unixepoch()-28800';
  const query =
    req.body.passive === true
      ? 'SELECT 1 FROM admin_sessions' + where
      : 'UPDATE admin_sessions SET touched=unixepoch()' + where + ' RETURNING 1';
  return (await run(query, digest)).rows.length === 1;
}
