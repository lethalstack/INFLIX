import test from 'node:test';
import assert from 'node:assert/strict';
import ice from '../api/ice.js';

async function configuration() {
  let result;
  await ice(
    {},
    {
      setHeader(name, value) {
        assert.equal(name, 'Cache-Control');
        assert.equal(value, 'no-store');
      },
      json(data) {
        result = data;
      },
    },
  );
  return result.iceServers;
}

test('ICE endpoint handles STUN, future TURN credentials and provider outage without exposing secrets', async (t) => {
  const names = ['CLOUDFLARE_TURN_KEY_ID', 'CLOUDFLARE_TURN_API_TOKEN', 'ICE_SERVERS_JSON'];
  const previous = names.map((name) => process.env[name]);
  t.after(() =>
    names.forEach((name, i) => {
      if (previous[i] === undefined) delete process.env[name];
      else process.env[name] = previous[i];
    }),
  );
  names.forEach((name) => delete process.env[name]);
  const relay = { urls: ['turn:relay.invalid:3478'], username: 'temp', credential: 'short-lived' };
  let fail = false;
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.equal(JSON.parse(options.body).ttl, 86400);
    if (fail) throw Error('test-token');
    return Response.json({
      iceServers: [{ ...relay, urls: [...relay.urls, 'turn:relay.invalid:53?transport=udp'] }],
    });
  });
  const logs = t.mock.method(console, 'error', () => {});
  assert.deepEqual(await configuration(), [{ urls: 'stun:stun.l.google.com:19302' }]);
  assert.equal(fetchMock.mock.callCount(), 0);
  process.env.CLOUDFLARE_TURN_KEY_ID = 'test-key';
  process.env.CLOUDFLARE_TURN_API_TOKEN = 'test-token\n';
  assert.deepEqual(await configuration(), [relay]);
  fail = true;
  const fallback = [{ urls: 'stun:backup.invalid' }];
  process.env.ICE_SERVERS_JSON = JSON.stringify(fallback);
  assert.deepEqual(await configuration(), fallback);
  assert.doesNotMatch(logs.mock.calls.flatMap((c) => c.arguments).join(' '), /test-token/);
});
