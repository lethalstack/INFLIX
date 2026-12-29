import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { ensureAuthSchema, getAuthDb, closeAuthDb } from '../backend/src/database/db.js';
import { authHandler } from '../backend/src/auth/http.js';
import { createSession, getSession } from '../backend/src/auth/services/sessions.js';
import { worldAction } from '../backend/src/world/service.js';
import { drainDeletionWork } from '../backend/src/auth/delete.js';
process.env.TURSO_DATABASE_URL = 'file:' + mkdtempSync(tmpdir() + '/safety-') + '/test.db';
process.env.TURSO_AUTH_TOKEN = 'test';
process.env.AUTH_TOKEN_PEPPER = 'a'.repeat(40);
process.env.APP_ORIGIN = 'https://inflix.test';
const run = (sql, ...args) => getAuthDb().execute({ sql, args });
const count = async (table) => Number((await run('SELECT count(*) AS n FROM ' + table)).rows[0].n);
async function init(t, ids) {
  await ensureAuthSchema();
  t.after(closeAuthDb);
  for (const id of ids)
    await run(
      'INSERT INTO auth_users(id,email,display_name,email_verified_at,created_at,updated_at) VALUES(?,?,?,1,1,1)',
      id,
      id + '@test.com',
      id,
    );
}
test('permanent deletion requires origin, current account, confirmation and recent authentication', async (t) => {
  await init(t, ['a', 'b']);
  const session = () => createSession({ userId: 'a' });
  const first = await session(),
    second = await session(),
    other = await createSession({ userId: 'b' });
  const request = async (
    token,
    account = 'a',
    confirm = 'DELETE',
    origin = process.env.APP_ORIGIN,
  ) => {
    const res = {
      code: 200,
      setHeader() {},
      status(n) {
        this.code = n;
        return this;
      },
      json(data) {
        this.body = data;
      },
    };
    await authHandler(
      {
        method: 'POST',
        params: { action: 'delete-account' },
        headers: { origin, cookie: 'inflix_session=' + token },
        body: { account, confirm },
        app: {
          locals: {
            aiSessions: {
              withSessionLock() {
                throw Error('offline');
              },
            },
          },
        },
      },
      res,
    );
    return res.code;
  };
  assert.equal(await request(first.token, 'b'), 403);
  assert.equal(await request(first.token, 'a', ''), 403);
  assert.equal(await request(first.token, 'a', 'DELETE', 'https://evil.test'), 403);
  await run('UPDATE auth_sessions SET created_at=1 WHERE id=?', first.sessionId);
  assert.equal(await request(first.token), 403);
  await run("INSERT INTO push_devices VALUES('endpoint','dev','{}',?,NULL,1)", first.sessionId);
  await run(
    "INSERT INTO push_jobs(device,event,payload,due,expires) VALUES('dev','event','{}',1,2)",
  );
  await run("INSERT INTO email_preferences VALUES('a','posts',1,'token')");
  await run("INSERT INTO private_owners VALUES('a','ABCDEF','member',1)");
  await run("INSERT INTO ai_conversations(id,user_id,created_at,updated_at) VALUES('ai','a',1,1)");
  await run("INSERT INTO world_profiles(user,seen) VALUES('a',1)");
  assert.equal(await request(second.token), 200);
  assert.equal(await getSession(first.token), null);
  assert.equal(await getSession(second.token), null);
  assert.equal(await request(second.token), 403);
  assert.equal((await getSession(other.token)).user.id, 'b');
  for (const table of [
    'push_devices',
    'push_jobs',
    'email_preferences',
    'world_profiles',
    'ai_conversations',
    'private_owners',
  ])
    assert.equal(await count(table), 0, table);
  assert.equal(await count('deletion_work'), 1);
  let removed;
  await drainDeletionWork({
    withSessionLock: (_, fn) => fn(),
    getSession: async () => null,
    deletePrivateSession: async (...args) => {
      removed = args;
    },
  });
  assert.deepEqual(removed, ['ABCDEF', 'member']);
  assert.equal(await count('deletion_work'), 0);
});
test('World terms, content restrictions, user and message reporting, bilateral blocking', async (t) => {
  await init(t, ['c', 'd', 'e']);
  const act = (user, action, id = '', fields = {}) => worldAction(user, { action, id, ...fields });
  const post = { title: 'Movie', genre: 'Drama', language: 'English', invitation: 'Tonight?' };
  await assert.rejects(act('c', 'save', '', post), /Accept/);
  await assert.rejects(
    act('c', 'save', '', { ...post, title: 'xvideos', acceptTerms: true }),
    /allowed/,
  );
  await act('c', 'save', '', { ...post, acceptTerms: true });
  const feed = (u) => act(u, 'view', '', { section: 'Discovery' });
  const id = (await feed('d')).posts[0].id;
  await act('d', 'report', id, { kind: 'post', reason: 'spam' });
  await act('d', 'report', 'c', { kind: 'user', reason: 'abuse' });
  await act('d', 'interest', id);
  const pair = (await run('SELECT id FROM world_requests')).rows[0].id;
  await act('c', 'accept', pair);
  await act('c', 'send', pair, { body: 'hello' });
  const msg = (await run('SELECT id FROM world_messages')).rows[0].id;
  await assert.rejects(act('e', 'report', msg, { kind: 'message', reason: 'spoof' }));
  await act('d', 'report', msg, { kind: 'message', reason: 'spam' });
  assert.equal(await count('feedback'), 3);
  await act('d', 'block', 'c');
  assert.equal((await feed('d')).posts.length, 0);
  assert.equal((await feed('e')).posts.length, 1);
  await assert.rejects(act('c', 'send', pair, { body: 'hi' }));
  await assert.rejects(act('d', 'interest', id));
  const blocked = async user => (await act(user, 'view', '', {section:'My Profile'})).blocked.map(x => x.id);
  assert.deepEqual(await blocked('d'), ['c']);
  assert.deepEqual(await blocked('e'), []);
  await assert.rejects(act('e', 'unblock', 'c'));
  await act('d', 'unblock', 'c');
  assert.deepEqual(await blocked('d'), []);
  assert.equal((await feed('d')).posts.length, 1);
  await assert.rejects(act('c', 'send', pair, {body:'hi'}));
});

import { moderate } from '../backend/src/world/moderation.js';
import { aiHandler } from '../backend/src/ai/routes.js';
test('operator World suspension removes posts and stops publishing without disabling account deletion', async (t) => {
  await init(t, ['f']);
  const post = {
    action: 'save',
    title: 'Movie',
    genre: 'Drama',
    language: 'English',
    invitation: 'Tonight?',
    acceptTerms: true,
  };
  await worldAction('f', post);
  await moderate('suspend', 'f');
  await assert.rejects(worldAction('f', post), /suspended/);
  assert.equal(
    (await run("SELECT count(*) AS n FROM world_posts WHERE owner='f' AND closed=0")).rows[0].n,
    0,
  );
  assert.ok(await createSession({ userId: 'f' }));
  await moderate('restore', 'f');
  await worldAction('f', post);
});
test('IZO reports use visible stored assistant evidence, reject hidden replies and deduplicate retries', async (t) => {
  await init(t, []);
  const before = await count('feedback');
  async function report(mode, cursor) {
    const req = {
      headers: {},
      aiRoomCode: 'ABCDEF',
      aiParticipant: { id: 'member' },
      body: { mode, reportId: 'reply', content: 'forged' },
      aiSessions: {
        getParticipantVisibilityVersion: async () => cursor,
        getSession: async () => ({
          messages: [{ sequence: 2, id: 'reply', role: 'assistant', content: 'actual' }],
        }),
      },
    };
    const res = {
      statusCode: 200,
      status(n) {
        this.statusCode = n;
        return this;
      },
      setHeader() {},
      json() {},
    };
    await aiHandler(req, res);
    return res.statusCode;
  }
  assert.equal(await report('shared', 3), 404);
  assert.equal(await report('shared', 0), 200);
  assert.equal(await report('shared', 0), 200);
  assert.equal(await count('feedback'), before + 1);
  const evidence = (await run("SELECT message FROM feedback WHERE message LIKE '[IZO report]%'"))
    .rows[0].message;
  assert.match(evidence, /actual/);
  assert.doesNotMatch(evidence, /forged/);
});

test('signed-in private IZO replies match the sender on send, retry and reload', async t => {
  await init(t, ['izo-owner']);
  const {randomUUID} = await import('node:crypto');
  const {default: Redis} = await import('ioredis-mock');
  const {createAiSessionStore} = await import('../backend/src/ai/sessions.js');
  const {aiSessionHandler} = await import('../backend/src/ai/routes.js');
  const aiSessions = createAiSessionStore(new Redis());
  const id = randomUUID();
  const requestId = randomUUID();
  let calls = 0;
  const req = {
    aiAccount:'izo-owner', aiParticipant:{id,name:'Viewer'}, aiRoomCode:'ABC234', aiSessions,
    aiChatWithInflix: async () => { calls++; return 'Hello from IZO.'; },
    body:{mode:'private',requestId,question:'hello'}, query:{mode:'private'}
  };
  for (const handler of [aiHandler, aiHandler, aiSessionHandler]) {
    const res = {setHeader(){}, status(code){this.code=code; return this;}, json(body){this.body=body;}};
    await handler(req,res);
    assert.deepEqual(res.body.session.messages.map(m=>[m.authorParticipantId,m.requestId]),[[id,requestId],[id,requestId]]);
  }
  assert.equal(calls,1);
});
