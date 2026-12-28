import { test, expect, type Browser, type Page } from '@playwright/test';

const base = process.env.inflix_URL || '';

async function person(browser: Browser, name: string, url?: string, prepare?: (page: Page) => Promise<void>) {
  const context = await browser.newContext({
    permissions: ['camera', 'microphone'],
    ...(name === 'Deepa' ? {isMobile: true, hasTouch: true, viewport: {width:390,height:844}} : {}),
  });
  const page = await context.newPage();
  await prepare?.(page);
  if (url) {
    await page.goto(url);
    await page.getByLabel('Your name').fill(name);
    await page.getByRole('button', { name: 'Let me in' }).click();
  } else {
    await page.goto(`${base}/`);
    await page.getByRole('main').getByRole('button', { name: 'Let’s hang out', exact: true }).click();
    await page.getByLabel('Your name').fill(name);
    await page.getByRole('button', { name: 'Create my room' }).click();
    await expect(page).toHaveURL(/\/room\/[A-Z2-9]{6}$/);
  }
  await expect(page.getByRole('button', { name: 'Join with your microphone', exact: true })).toBeEnabled();
  return page;
}
async function joinWithCamera(page: Page) {
  await page.getByRole('button', { name: 'Join with your microphone', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mute microphone', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Turn camera on' }).click();
  await expect(page.getByRole('button', { name: 'Turn camera off' })).toBeVisible();
}
const tileVideo = (viewer: Page, name: string) =>
  viewer.locator('.person-tile').filter({ hasText: name }).locator('video');
async function expectCamera(viewer: Page, name: string) {
  await expect(tileVideo(viewer, name)).toHaveClass(/has-camera/, { timeout: 30_000 });
  await expect
    .poll(
      () =>
        tileVideo(viewer, name).evaluate(
          (el: HTMLVideoElement) => el.readyState >= 2 && el.videoWidth > 0 && !el.paused,
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
}

test('voice is heard with the camera off', async ({ browser }) => {
  const a = await person(browser, 'Asha');
  const b = await person(browser, 'Bina', a.url());
  for (const p of [a, b]) {
    await p.getByRole('button', { name: 'Join with your microphone', exact: true }).click();
    await expect(p.getByRole('button', { name: 'Mute microphone', exact: true })).toBeVisible();
  }
  for (const [viewer, name] of [
    [a, 'Bina'],
    [b, 'Asha'],
  ] as const)
    await expect
      .poll(
        () =>
          viewer
            .locator('.person-tile')
            .filter({ hasText: name })
            .locator('audio')
            .evaluate(
              (el: HTMLAudioElement) =>
                !el.paused &&
                (el.srcObject as MediaStream | null)
                  ?.getAudioTracks()
                  .some((t) => t.readyState === 'live') === true,
            ),
        { timeout: 30_000 },
      )
      .toBe(true);
  for (const p of [a, b]) await p.context().close();
});
// Hosting closes WebSockets every few minutes; calls must carry on through the reconnect.
// Needs a server that can drop every socket, such as tests/support/prod-like-server.js
// (inflix_DROP_URL=http://localhost:3001/api/test/drop-all).
test('calls and cameras survive the room connection dropping for everyone', async ({ browser }) => {
  test.skip(!process.env.inflix_DROP_URL, 'needs a server that can drop all sockets');
  const a = await person(browser, 'Asha');
  const b = await person(browser, 'Bina', a.url());
  for (const p of [a, b]) await joinWithCamera(p);
  await expectCamera(a, 'Bina');
  await expectCamera(b, 'Asha');
  await fetch(process.env.inflix_DROP_URL!, { method: 'POST' });
  for (const p of [a, b]) await expect(p.getByRole('button', { name: /^Turn camera (on|off)$/ })).toBeEnabled();
  await expect(a.locator('.call-audio-anchors .tile-top').filter({ hasText: /In the call|Speaking/ })).toHaveCount(2);
  await a.waitForTimeout(3000);
  await expectCamera(a, 'Bina');
  await expectCamera(b, 'Asha');
  await expect(a.getByRole('button', { name: 'Turn camera off' })).toBeVisible();
  await expect(b.locator('.person-tile').filter({ hasText: 'Asha' })).toContainText(
    /In the call|Speaking/,
  );
  for (const p of [a, b]) await p.context().close();
});
for (const how of ['closes the tab', 'leaves the room'] as const)
  test(`when one person ${how}, everyone else keeps their cameras`, async ({ browser }) => {
    const a = await person(browser, 'Asha');
    const b = await person(browser, 'Bina', a.url());
    const c = await person(browser, 'Chetan', a.url());
    await expect(a.getByText('3 online')).toBeVisible();
    for (const p of [a, b, c]) await joinWithCamera(p);
    await expect(a.locator('.call-audio-anchors .tile-top').filter({ hasText: /In the call|Speaking/ })).toHaveCount(3);
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
    await expectCamera(a, 'Chetan');

    if (how === 'leaves the room') {
      // Back asks first; leaving is a choice.
      await c.goBack();
      await c.getByRole('dialog').getByRole('button', { name: 'Leave room' }).click();
    } else await c.context().close();
    // A closed tab may not get to say goodbye; the server drops it from the call after 15 seconds.
    await expect(a.locator('.call-audio-anchors .tile-top').filter({ hasText: /In the call|Speaking/ })).toHaveCount(2, {
      timeout: 30_000,
    });
    // Give any delayed teardown time to happen before checking.
    await a.waitForTimeout(3000);
    await expectCamera(a, 'Asha');
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
    await expectCamera(b, 'Bina');
    await expect(a.getByRole('button', { name: 'Turn camera off' })).toBeVisible();
    await expect(b.getByRole('button', { name: 'Turn camera off' })).toBeVisible();
    for (const p of [a, b, c])
      await p
        .context()
        .close()
        .catch(() => {});
  });

test('Back keeps you in the room and the call, and asks before leaving', async ({ browser }) => {
  const a = await person(browser, 'Asha');
  const b = await person(browser, 'Bina', a.url());
  for (const p of [a, b]) await joinWithCamera(p);
  await expectCamera(a, 'Bina');
  const url = b.url();
  await b.goBack();
  await expect(b.getByRole('heading', { name: 'Heading out?' })).toBeVisible();
  expect(b.url()).toBe(url);
  await b.getByRole('button', { name: 'Stay a little longer' }).click();
  // Pressing Back again asks again, and nothing was interrupted meanwhile.
  await b.goBack();
  await expect(b.getByRole('heading', { name: 'Heading out?' })).toBeVisible();
  await expect(a.locator('.call-audio-anchors .tile-top').filter({ hasText: /In the call|Speaking/ })).toHaveCount(2);
  await expectCamera(a, 'Bina');
  await expectCamera(b, 'Asha');
  for (const p of [a, b]) await p.context().close();
});

test('four simultaneous callers receive all twelve audio and video paths', async ({ browser }) => {
  const seconds = Number(process.env.INFLIX_SOAK_SECONDS || 5);
  test.setTimeout(90000 + seconds * 1000);
  const host = await person(browser, 'Asha');
  const pages = [
    host,
    ...(await Promise.all(
      ['Bina', 'Chetan', 'Deepa'].map((name) => person(browser, name, host.url())),
    )),
  ];
  try {
    const start = Date.now();
    await Promise.all(pages.map(joinWithCamera));
    const sample = () =>
      Promise.all(
        pages.map((page) =>
          page.evaluate(async () => {
            const snapshot = await (window as any).inflixCallStats();
            return snapshot.peers.map((p: any) => ({
              state: p.connection,
              restarts: p.restarts,
              recreations: p.recreations,
              audio: p.media?.find((m: any) => m.kind === 'audio')?.packets || 0,
              video: p.media?.find((m: any) => m.kind === 'video')?.frames || 0,
            }));
          }),
        ),
      );
    await expect
      .poll(
        async () =>
          (await sample()).flat().filter((p) => p.state === 'connected' && p.audio && p.video)
            .length,
        { timeout: 30000 },
      )
      .toBe(12);
    console.log('All paths ready, ms including UI actions', Date.now() - start);
    let previous = (await sample()).flat();
    const end = Date.now() + seconds * 1000;
    let checks = 0;
    while (Date.now() < end) {
      await host.waitForTimeout(Math.max(2000, Math.min(15000, end - Date.now())));
      const current = (await sample()).flat();
      expect(current).toHaveLength(12);
      current.forEach((peer, i) => {
        expect(peer.state).toBe('connected');
        expect(peer.audio).toBeGreaterThan(previous[i].audio);
        expect(peer.video).toBeGreaterThan(previous[i].video);
      });
      previous = current;
      if (++checks % 4 === 0)
        console.log(
          'Healthy samples',
          checks,
          'elapsed seconds',
          Math.round((Date.now() - start) / 1000),
        );
    }
    expect(previous.every((p) => !p.restarts && !p.recreations)).toBeTruthy();
  } finally {
    await Promise.all(pages.map((p) => p.context().close()));
  }
});

const diagnostics = (p: Page) => p.evaluate(() => (window as any).inflixCallStats());

test('a rejected status cannot start a phantom call and transient rejection retries', async ({
  browser,
}) => {
  let rejected = 0;
  const p = await person(browser, 'Asha', undefined, async (page) => {
    await page.routeWebSocket(/socket\.io|api\/socket/, (route) => {
      const server = route.connectToServer();
      route.onMessage((message) => {
        const ack =
          typeof message === 'string' && /^42(\d+)\["call:status",\{"inCall":true/.exec(message);
        if (ack && rejected < 4) {
          rejected++;
          route.send('43' + ack[1] + '[{"ok":false,"error":"busy"}]');
        } else server.send(message);
      });
    });
  });
  try {
    const join = p.getByRole('button', { name: 'Join with your microphone', exact: true });
    await join.click();
    await expect.poll(() => rejected).toBe(3);
    await expect(join).toBeEnabled();
    expect(await diagnostics(p)).toMatchObject({
      active: false,
      registered: false,
      statusErrors: 3,
      peers: [],
    });
    await join.click();
    await expect.poll(async () => (await diagnostics(p)).registered).toBe(true);
    expect(rejected).toBe(4);
  } finally {
    await p.context().close();
  }
});

test('early ICE, duplicate hello, stale SDP and answerer-only ICE failure', async ({ browser }) => {
  let early = 0;
  let stale = '';
  let replayed = false;
  const prepare = async (page: Page) => {
    await page.addInitScript(() => {
      const Real = RTCPeerConnection;
      (window as any).connections = [];
      window.RTCPeerConnection = class extends Real {
        constructor(config?: RTCConfiguration) {
          super(config);
          (window as any).connections.push(this);
        }
      };
    });
    await page.routeWebSocket(/socket\.io|api\/socket/, (route) => {
      const server = route.connectToServer();
      let held = false;
      server.onMessage((message) => {
        if (typeof message === 'string' && message.startsWith('42["call:signal",')) {
          const data = JSON.parse(message.slice(2))[1];
          if (data.description?.type === 'offer') {
            if (!stale) {
              stale = message;
              held = true;
              setTimeout(() => {
                held = false;
                route.send(message);
              }, 450);
              return;
            }
            if (data.revision > JSON.parse(stale.slice(2))[1].revision) {
              route.send(message);
              route.send(stale);
              replayed = true;
              return;
            }
          }
          if (data.candidate && held) early++;
          if (data.description?.type === 'answer') {
            setTimeout(
              () =>
                route.send(
                  '42' + JSON.stringify(['call:signal', { from: data.from, revision: 0 }]),
                ),
              500,
            );
          }
        }
        route.send(message);
      });
    });
  };
  const a = await person(browser, 'Asha', undefined, prepare);
  const b = await person(browser, 'Bina', a.url(), prepare);
  try {
    await Promise.all([joinWithCamera(a), joinWithCamera(b)]);
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
    expect(early).toBeGreaterThan(0);
    const [offerer, answerer] = (await diagnostics(a)).peers[0].offerer ? [a, b] : [b, a];
    await answerer.waitForTimeout(800);
    expect((await diagnostics(offerer)).peers[0].recreations).toBe(0);
    await answerer.evaluate(() => {
      const pc = (window as any).connections.find(
        (p: RTCPeerConnection) => p.connectionState === 'connected',
      );
      Object.defineProperty(pc, 'iceConnectionState', { configurable: true, value: 'failed' });
      pc.dispatchEvent(new Event('iceconnectionstatechange'));
      delete pc.iceConnectionState;
    });
    await expect.poll(() => replayed, { timeout: 10000 }).toBe(true);
    for (const page of [a, b]) {
      await expect
        .poll(async () => (await diagnostics(page)).peers[0])
        .toMatchObject({
          connection: 'connected',
          signaling: 'stable',
          recreations: 0,
          negotiationErrors: 0,
          candidateErrors: 0,
        });
    }
    expect((await diagnostics(offerer)).peers[0].restarts).toBe(1);
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
  } finally {
    await Promise.all([a.context().close(), b.context().close()]);
  }
});

test('a lost offer recovers, camera replacement failure rebuilds only that pair, leave and rejoin cleanly', async ({
  browser,
}) => {
  let lost = false;
  const prepare = async (page: Page) => {
    await page.routeWebSocket(/socket\.io|api\/socket/, (route) => {
      const server = route.connectToServer();
      server.onMessage((message) => {
        if (
          !lost &&
          typeof message === 'string' &&
          message.startsWith('42["call:signal",') &&
          JSON.parse(message.slice(2))[1].description?.type === 'offer'
        ) {
          lost = true;
          return;
        }
        route.send(message);
      });
    });
  };
  const a = await person(browser, 'Asha', undefined, prepare);
  const b = await person(browser, 'Bina', a.url(), prepare);
  const pages = [a, b];
  try {
    await Promise.all(pages.map(joinWithCamera));
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
    expect(lost).toBe(true);
    const c = await person(browser, 'Chetan', a.url());
    pages.push(c);
    await joinWithCamera(c);
    await expectCamera(c, 'Asha');
    await expectCamera(c, 'Bina');
    const before = (await diagnostics(a)).peers.map((p: any) => p.recreations);
    await a.evaluate(() => {
      const original = RTCRtpSender.prototype.replaceTrack;
      RTCRtpSender.prototype.replaceTrack = function (track) {
        if (track?.kind === 'video') {
          RTCRtpSender.prototype.replaceTrack = original;
          return Promise.reject(new Error('simulated device failure'));
        }
        return original.call(this, track);
      };
    });
    await a.getByRole('button', { name: 'Turn camera off' }).click();
    await expect
      .poll(async () =>
        (await diagnostics(a)).peers.map((p: any, i: number) => p.recreations - before[i]),
      )
      .toEqual([1, 0]);
    await a.getByRole('button', { name: 'Turn camera on' }).click();
    await expectCamera(b, 'Asha');
    await expectCamera(c, 'Asha');
    await b.getByRole('button', { name: 'Leave call', exact: true }).click();
    await expect.poll(async () => (await diagnostics(b)).peers.length).toBe(0);
    await expect.poll(async () => (await diagnostics(a)).peers.length).toBe(1);
    await joinWithCamera(b);
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
    await expectCamera(b, 'Chetan');
    await expectCamera(c, 'Bina');
  } finally {
    await Promise.all(pages.map((p) => p.context().close()));
  }
});

test('a permanently unreachable peer exhausts its budget and does not spin', async ({
  browser,
}) => {
  const block = async (page: Page) => {
    await page.routeWebSocket(/socket\.io|api\/socket/, (route) => {
      const server = route.connectToServer();
      server.onMessage((message) => {
        if (typeof message === 'string' && message.startsWith('42["call:signal",')) return;
        route.send(message);
      });
    });
  };
  const a = await person(browser, 'Asha', undefined, block);
  const b = await person(browser, 'Bina', a.url(), block);
  try {
    await Promise.all([a, b].map(joinWithCamera));
    for (const page of [a, b]) {
      await expect
        .poll(async () => (await diagnostics(page)).peers[0], { timeout: 37000 })
        .toMatchObject({ attempts: 3, exhausted: true });
    }
    await a.waitForTimeout(1500);
    expect((await diagnostics(a)).peers[0].exhausted).toBe(true);
  } finally {
    await Promise.all([a.context().close(), b.context().close()]);
  }
});

test('late ICE settings reach the first connection without exposing credentials in diagnostics', async ({
  browser,
}) => {
  let resolve!: () => void;
  const ready = new Promise<void>((ok) => {
    resolve = ok;
  });
  const prepare = async (page: Page) => {
    await page.route('**/api/ice', async (route) => {
      await ready;
      await route.fulfill({
        json: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'turn:127.0.0.1:3478', username: 'test-user', credential: 'test-secret' },
            { urls: 'invalid' },
          ],
        },
      });
    });
    await page.addInitScript(() => {
      const Real = RTCPeerConnection;
      (window as any).configChecks = [];
      window.RTCPeerConnection = class extends Real {
        constructor(config?: RTCConfiguration) {
          (window as any).configChecks.push(
            config?.iceServers?.length === 2 && config.iceServers[1].username === 'test-user',
          );
          super(config);
        }
      };
    });
  };
  const a = await person(browser, 'Asha', undefined, prepare);
  const b = await person(browser, 'Bina', a.url(), prepare);
  try {
    await Promise.all([a, b].map(joinWithCamera));
    for (const page of [a, b])
      expect(await page.evaluate(() => (window as any).configChecks)).toEqual([]);
    resolve();
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
    for (const page of [a, b]) {
      expect(await page.evaluate(() => (window as any).configChecks)).toEqual([true]);
      expect(JSON.stringify(await diagnostics(page))).not.toMatch(
        /test-secret|test-user|127\.0\.0\.1|a=ice-|candidate:/,
      );
    }
  } finally {
    resolve();
    await Promise.all([a.context().close(), b.context().close()]);
  }
});

test('four staggered callers keep healthy links across a socket drop and device changes', async ({
  browser,
}) => {
  test.skip(!process.env.inflix_DROP_URL, 'requires isolated test server with socket controls');
  const a = await person(browser, 'Asha');
  const pages = [a];
  const names = ['Asha', 'Bina', 'Chetan', 'Deepa'];
  const connected = async (count: number) => {
    await expect
      .poll(async () =>
        Promise.all(
          pages.map(async (p) => {
            const report = await diagnostics(p);
            return report.registered
              ? report.peers.filter(
                  (peer: any) =>
                    peer.connection === 'connected' && !peer.restarts && !peer.recreations,
                ).length
              : -1;
          }),
        ),
      )
      .toEqual(pages.map(() => count - 1));
  };
  try {
    await joinWithCamera(a);
    for (const name of names.slice(1)) {
      const p = await person(browser, name, a.url());
      pages.push(p);
      await joinWithCamera(p);
      await connected(pages.length);
    }
    const response = await fetch(process.env.inflix_DROP_URL!, { method: 'POST' });
    expect((await response.json()).dropped).toBeGreaterThanOrEqual(4);
    await a.waitForTimeout(1800);
    await connected(4);
    await Promise.all(
      pages.map((p, i) =>
        p
          .getByRole('button', { name: i % 2 ? 'Mute microphone' : 'Turn camera off', exact: true })
          .click(),
      ),
    );
    await Promise.all(
      pages.map((p, i) =>
        p
          .getByRole('button', {
            name: i % 2 ? 'Unmute microphone' : 'Turn camera on',
            exact: true,
          })
          .click(),
      ),
    );
    await connected(4);
    await Promise.all(pages.map((p, i) => expectCamera(p, names[(i + 1) % 4])));
    const leaving = pages.pop()!;
    await leaving.getByRole('button', { name: 'Leave call', exact: true }).click();
    await connected(3);
    await leaving.context().close();
    await expectCamera(a, 'Bina');
  } finally {
    await Promise.all(pages.map((p) => p.context().close()));
  }
});

test('permission denial, ended microphone and blocked audio recover on a user gesture', async ({
  browser,
}) => {
  const a = await person(browser, 'Asha', undefined, async (page) => {
    await page.addInitScript(() => {
      const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      let reject = true;
      navigator.mediaDevices.getUserMedia = async (options) => {
        if (reject) {
          reject = false;
          throw new DOMException('denied', 'NotAllowedError');
        }
        const stream = await get(options);
        if (options?.audio) (window as any).micTrack = stream.getAudioTracks()[0];
        return stream;
      };
      const original = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (this instanceof HTMLAudioElement && this.srcObject && !(window as any).allowSound) {
          this.autoplay = false;
          this.pause();
          return Promise.reject(new DOMException('blocked', 'NotAllowedError'));
        }
        return original.call(this);
      };
    });
  });
  const b = await person(browser, 'Bina', a.url());
  try {
    const join = a.getByRole('button', { name: 'Join with your microphone', exact: true });
    await join.click();
    await expect(join).toBeEnabled();
    expect((await diagnostics(a)).active).toBe(false);
    await joinWithCamera(a);
    await joinWithCamera(b);
    await expect
      .poll(async () => (await diagnostics(a)).playback.some((m: any) => m.state === 'blocked'))
      .toBe(true);
    await a.evaluate(() => {
      (window as any).allowSound = true;
    });
    await a.locator('.watch-app').click({ position: { x: 2, y: 2 } });
    await expect
      .poll(async () =>
        (await diagnostics(a)).playback.some((m: any) => m.kind === 'audio' && !m.paused),
      )
      .toBe(true);
    await a.evaluate(() => {
      const audio = (window as any).micTrack;
      audio.stop();
      audio.dispatchEvent(new Event('ended'));
    });
    await a.getByRole('button', { name: 'Unmute microphone', exact: true }).click();
    await expect(a.getByRole('button', { name: 'Mute microphone', exact: true })).toBeEnabled();
    await expectCamera(b, 'Asha');
    await a.getByRole('button', { name: 'Leave call', exact: true }).click();
    expect(await a.evaluate(() => (window as any).micTrack.readyState)).toBe('ended');
  } finally {
    await Promise.all([a.context().close(), b.context().close()]);
  }
});

test('stalled inbound audio triggers recovery even if the black video stand-in is flowing', async ({
  browser,
}) => {
  const a = await person(browser, 'Asha');
  const b = await person(browser, 'Bina', a.url());
  try {
    await Promise.all(
      [a, b].map((p) =>
        p.getByRole('button', { name: 'Join with your microphone', exact: true }).click(),
      ),
    );
    await expect
      .poll(async () => (await diagnostics(a)).peers[0]?.firstAudioMs)
      .toBeGreaterThanOrEqual(0);
    await a.evaluate(() => {
      const proto = RTCPeerConnection.prototype;
      const original = proto.getStats;
      proto.getStats = async function (selector) {
        const report = await original.call(this, selector);
        const frozen = new Map(report);
        for (const [key, row] of frozen)
          if (row.type === 'inbound-rtp' && row.kind === 'audio') {
            frozen.set(key, { ...row, packetsReceived: 2 });
          }
        return frozen;
      };
      (window as any).restoreStats = () => {
        proto.getStats = original;
      };
    });
    await expect
      .poll(async () => (await diagnostics(a)).peers[0].mediaStalls, { timeout: 18000 })
      .toBe(1);
    await a.evaluate(() => (window as any).restoreStats());
    await expect
      .poll(async () =>
        (await Promise.all([a, b].map(diagnostics))).some(
          (report) => report.peers[0].restarts === 1,
        ),
      )
      .toBe(true);
    for (const p of [a, b])
      await expect
        .poll(async () => (await diagnostics(p)).peers[0])
        .toMatchObject({ connection: 'connected', signaling: 'stable' });
  } finally {
    await Promise.all([a.context().close(), b.context().close()]);
  }
});

test('lost status and candidate acknowledgments stay isolated, then a reloaded caller rejoins', async ({
  browser,
}) => {
  let lostStatus = false;
  let lostCandidate = false;
  const a = await person(browser, 'Asha');
  const b = await person(browser, 'Bina', a.url(), async (page) => {
    await page.routeWebSocket(/socket\.io|api\/socket/, (route) => {
      const server = route.connectToServer();
      const drop = new Set<string>();
      route.onMessage((message) => {
        if (typeof message === 'string') {
          const packet = /^42(\d+)(\[.*\])$/.exec(message);
          if (packet) {
            const [name, body] = JSON.parse(packet[2]);
            if (!lostStatus && name === 'call:status' && body.inCall) {
              lostStatus = true;
              drop.add(packet[1]);
            }
            if (!lostCandidate && name === 'call:signal' && body.candidate) {
              lostCandidate = true;
              drop.add(packet[1]);
            }
          }
        }
        server.send(message);
      });
      server.onMessage((message) => {
        const ack = typeof message === 'string' && /^43(\d+)\[/.exec(message);
        if (!ack || !drop.delete(ack[1])) route.send(message);
      });
    });
  });
  try {
    await joinWithCamera(a);
    await joinWithCamera(b);
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
    await expect.poll(async () => (await diagnostics(b)).peers[0]?.ackErrors).toBeGreaterThan(0);
    const report = await diagnostics(b);
    expect(report.statusErrors).toBe(1);
    expect(report.peers[0]).toMatchObject({ restarts: 0, recreations: 0, connection: 'connected' });
    await b.reload();
    await expect(
      b.getByRole('button', { name: 'Join with your microphone', exact: true }),
    ).toBeEnabled();
    await joinWithCamera(b);
    await expectCamera(a, 'Bina');
    await expectCamera(b, 'Asha');
    expect((await diagnostics(a)).peers.length).toBe(1);
  } finally {
    await Promise.all([a.context().close(), b.context().close()]);
  }
});

test('the Join pill rings once and respects alert mute and socket recovery', async ({
  browser,
}) => {
  const a = await person(browser, 'Asha');
  const b = await person(browser, 'Deepa', a.url(), async (page) => {
    await page.addInitScript(() => {
      const ramp = AudioParam.prototype.exponentialRampToValueAtTime;
      const tones: number[] = [];
      (window as any).tones = tones;
      AudioParam.prototype.exponentialRampToValueAtTime = function (value, at) {
        if (value > 100) tones.push(Math.round(value));
        return ramp.call(this, value, at);
      };
    });
  });
  const sound = () =>
    b.evaluate(() => (window as any).tones.filter((n: number) => n === 576 || n === 720));
  const pill = b.locator('.notice-call');
  try {
    await a.getByRole('button', { name: 'Join with your microphone', exact: true }).click();
    await expect(pill.getByRole('button', { name: 'Join', exact: true })).toBeVisible();
    await expect.poll(sound).toEqual([576, 720, 576, 720]);
    await a.getByRole('button', { name: 'Mute microphone', exact: true }).click();
    await a.getByRole('button', { name: 'Unmute microphone', exact: true }).click();
    if (process.env.inflix_DROP_URL) {
      await fetch(process.env.inflix_DROP_URL, { method: 'POST' });
      await a.waitForTimeout(2800);
      await expect.poll(async () => (await diagnostics(a)).registered).toBe(true);
    }
    expect(await sound()).toHaveLength(4);
    await b.evaluate(() => localStorage.setItem('inflix-mute-alerts', '1'));
    if (await pill.isVisible()) await pill.locator('.notice-close').click();
    await a.getByRole('button', { name: 'Leave call', exact: true }).click();
    await expect(
      b.locator('.call-audio-anchors .tile-top').filter({ hasText: 'In the call' }),
    ).toHaveCount(0);
    await a.getByRole('button', { name: 'Join with your microphone', exact: true }).click();
    await expect(pill).toBeVisible();
    expect(await sound()).toHaveLength(4);
    await pill.getByRole('button', { name: 'Join', exact: true }).click();
    await expect.poll(async () => (await diagnostics(b)).peers[0]?.connection).toBe('connected');
  } finally {
    await Promise.all([a.context().close(), b.context().close()]);
  }
});
