import { currentTitle } from './currentTitle';
import { test, expect, type Page, type Route } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const base = process.env.inflix_URL || '';
const mediaBytes = readFileSync(path.resolve('tests/fixtures/flower.mp4'));
async function serveMedia(route: Route) {
  const range = route.request().headers().range;
  const [, from, to] = /bytes=(\d+)-(\d*)/.exec(range || '') || [];
  const start = from ? Number(from) : 0,
    end = to ? Math.min(Number(to), mediaBytes.length - 1) : mediaBytes.length - 1;
  await route.fulfill({
    status: range ? 206 : 200,
    body: mediaBytes.subarray(start, end + 1),
    contentType: 'video/mp4',
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${mediaBytes.length}` } : {}),
    },
  });
}
async function enter(page: Page, name: string, url?: string) {
  await page.route('https://media.example.test/flower.mp4', serveMedia);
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
  await expect(page.getByRole('button', { name: /^Turn camera (on|off)$/ })).toBeEnabled();
}
async function addVideo(page: Page, title: string) {
  await page
    .getByRole('button', { name: /Add media|Dive IN/ })
    .first()
    .click();
  await page.getByLabel('Media link').fill('https://media.example.test/flower.mp4');
  await page.getByLabel('Give it a title').fill(title);
  await page.getByRole('button', { name: 'Add to our queue' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function joinCallWithCamera(page: Page) {
  await page.getByRole('button', { name: 'Join with your microphone', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mute microphone', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Turn camera on' }).click();
  await expect(page.getByRole('button', { name: 'Turn camera off' })).toBeVisible();
}
async function expectCamera(viewer: Page, name: string) {
  const video = viewer.locator('.person-tile').filter({ hasText: name }).locator('video');
  await expect(video).toHaveClass(/has-camera/, { timeout: 30_000 });
  await expect
    .poll(
      () =>
        video.evaluate(
          (el: HTMLVideoElement) => el.readyState >= 2 && el.videoWidth > 0 && !el.paused,
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
}

// Vercel ends every WebSocket after about five minutes and the app reconnects. This waits for
// a real one, so it takes about six minutes and runs only when asked, against a deployment:
// inflix_URL=https://adda.advitiyaranjan.in inflix_LIVE_RECONNECT=1
test('the owner keeps the room, permissions, and the call through a real hosting reconnect', async ({
  browser,
}) => {
  test.skip(
    !base || !process.env.inflix_LIVE_RECONNECT,
    'set inflix_URL to a deployment and inflix_LIVE_RECONNECT=1',
  );
  test.setTimeout(10 * 60_000);
  const open = async () => {
    const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
    const page = await context.newPage();
    const sockets: { opened: number; closed?: number }[] = [];
    page.on('websocket', (ws) => {
      if (!ws.url().includes('/api/socket')) return;
      const entry: { opened: number; closed?: number } = { opened: Date.now() };
      sockets.push(entry);
      ws.on('close', () => (entry.closed = Date.now()));
    });
    return { page, sockets };
  };
  const host = await open(),
    guest = await open();
  await enter(host.page, 'Asha');
  await enter(guest.page, 'Bina', host.page.url());

  // Before the reconnect: the guest may add to the queue, there's a video, and a call is on.
  await host.page.locator('.room-dock').getByRole('button', { name: /People/ }).click();
  await host.page.getByLabel('Manage Bina').click();
  await host.page.getByRole('button', { name: 'Let them add to queue' }).click();
  await expect(guest.page.getByRole('button', { name: 'Add media' })).toBeVisible();
  await addVideo(host.page, 'After the reconnect');
  for (const p of [host.page, guest.page]) await joinCallWithCamera(p);
  await expectCamera(host.page, 'Bina');
  await expectCamera(guest.page, 'Asha');

  // Wait for hosting to close each person's connection and the app to reconnect.
  for (const [name, who] of [
    ['host', host],
    ['guest', guest],
  ] as const) {
    await expect
      .poll(() => who.sockets.length, { timeout: 8 * 60_000, intervals: [5_000] })
      .toBeGreaterThanOrEqual(2);
    const [first, second] = who.sockets;
    console.log(
      `${name}: connection closed after ${((first.closed! - first.opened) / 1000).toFixed(0)}s, ` +
        `reconnected ${((second.opened - first.closed!) / 1000).toFixed(1)}s later`,
    );
  }
  for (const p of [host.page, guest.page])
    await expect(p.getByRole('button', { name: /^Turn camera (on|off)$/ })).toBeEnabled();

  // The owner is still the owner, on both screens.
  await expect(host.page.getByRole('button', { name: 'Room settings' })).toBeVisible();
  await expect(guest.page.getByRole('button', { name: 'Room settings' })).toHaveCount(0);
  for (const p of [host.page, guest.page]) {
    await p.locator('.room-dock').getByRole('button', { name: /People/ }).click();
    await expect(p.locator('.participant-row').filter({ hasText: 'Asha' })).toContainText(
      'Room host',
    );
  }
  // The guest kept queue access, but still doesn't have the remote.
  await expect(guest.page.getByRole('button', { name: 'Add media' })).toBeVisible();
  await expect(
    guest.page.getByRole('button', { name: 'Play for everyone', exact: true }).last(),
  ).toBeDisabled();
  // The owner's controls still reach everyone.
  await host.page.getByRole('button', { name: 'Play for everyone', exact: true }).last().click();
  await expect
    .poll(() =>
      guest.page.locator('.player-screen video').evaluate((el: HTMLVideoElement) => el.paused),
    )
    .toBe(false);
  // And the call carried on through the reconnect.
  await expect(host.page.locator('.call-audio-anchors .tile-top').filter({ hasText: /In the call|Speaking/ })).toHaveCount(2);
  await expectCamera(host.page, 'Bina');
  await expectCamera(guest.page, 'Asha');
  for (const who of [host, guest]) await who.page.context().close();
});

// Needs a server that can drop every socket, such as tests/support/prod-like-server.js
// (inflix_DROP_URL=http://localhost:3001/api/test/drop-all).
test('the owner stays in the room when the server is briefly busy after a reconnect', async ({
  browser,
}) => {
  test.skip(!process.env.inflix_DROP_URL, 'needs a server that can drop all sockets');
  test.setTimeout(90_000);
  const [host, guest] = await Promise.all(
    [0, 1].map(async () => (await browser.newContext()).newPage()),
  );
  await enter(host, 'Asha');
  await enter(guest, 'Bina', host.url());
  // Longer than one rejoin attempt waits for the room, so the first attempt fails as "busy".
  await fetch(`${process.env.inflix_DROP_URL}?busyMs=15000`, { method: 'POST' });
  await host.waitForTimeout(20_000);
  for (const p of [host, guest]) {
    await expect(p.getByRole('heading', { name: 'Your people are waiting.' })).toHaveCount(0);
    await expect(p.getByRole('button', { name: /^Turn camera (on|off)$/ })).toBeEnabled();
  }
  await expect(host.getByRole('button', { name: 'Room settings' })).toBeVisible();
  await addVideo(host, 'Still the host');
  await currentTitle(guest, 'Still the host');
  await guest.locator('.room-dock').getByRole('button', { name: /People/ }).click();
  await expect(guest.locator('.participant-row').filter({ hasText: 'Asha' })).toContainText(
    'Room host',
  );
  for (const p of [host, guest]) await p.context().close();
});

test('the player fills the screen height, and fullscreen controls hide after 10 seconds', async ({
  page,
}) => {
  await enter(page, 'Asha');
  const screen = (await page.locator('.player-screen').boundingBox())!;
  expect(screen.height).toBeGreaterThan((screen.width * 9) / 16 + 50);
  await addVideo(page, 'Big screen');
  await page.getByRole('button', { name: 'Fullscreen' }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  const shell = page.locator('.player-shell');
  await expect(shell).not.toHaveClass(/controls-hidden/);
  await expect(shell).toHaveClass(/controls-hidden/, { timeout: 13_000 });
  await page.mouse.move(200, 200);
  await page.mouse.move(300, 300);
  await expect(shell).not.toHaveClass(/controls-hidden/);
});

test('after a refresh the video carries on from where the room was', async ({ page }) => {
  await enter(page, 'Asha');
  await addVideo(page, 'Carry on');
  const video = page.locator('.player-screen video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(4);
  await page.locator('.seek-bar').fill('3');
  await page.waitForTimeout(500);
  // The video is slow to load after the refresh, and play is pressed before it has.
  await page.unroute('https://media.example.test/flower.mp4');
  await page.route('https://media.example.test/flower.mp4', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await serveMedia(route);
  });
  await page.reload();
  await expect(page.getByRole('button', { name: /^Turn camera (on|off)$/ })).toBeEnabled();
  await page.getByRole('button', { name: 'Play for everyone', exact: true }).last().click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 })
    .toBeGreaterThan(2.9);
});

test('where fullscreen is unavailable (iPhone) the player covers the window, and skips 5 seconds', async ({
  page,
}) => {
  await page.addInitScript(() => {
    // @ts-expect-error iPhone Safari has no element fullscreen.
    delete Element.prototype.requestFullscreen;
    // @ts-expect-error
    delete Element.prototype.webkitRequestFullscreen;
  });
  await enter(page, 'Asha');
  await addVideo(page, 'Phone screen');
  const video = page.locator('.player-screen video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(4);
  await page.getByRole('button', { name: 'Forward 5 seconds' }).click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(4);
  await page.getByRole('button', { name: 'Back 5 seconds' }).click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(1);

  await page.getByRole('button', { name: 'Fullscreen' }).click();
  const shell = page.locator('.player-shell');
  await expect(shell).toHaveClass(/is-pinned/);
  const box = (await shell.boundingBox())!;
  expect(box).toMatchObject({ x: 0, y: 0, width: 1440, height: 1024 });
  await expect(page.locator('.fs-chat')).toBeVisible();
  await page.getByRole('button', { name: 'Exit fullscreen' }).click();
  await expect(shell).not.toHaveClass(/is-pinned/);
});

test('a new message or a friend on the call pops up, with a way to open the chat or join', async ({
  page,
  browser,
}) => {
  await enter(page, 'Asha');
  const guest = await (await browser.newContext()).newPage();
  await enter(guest, 'Bina', page.url());
  await page.locator('.room-dock').getByRole('button', { name: /Queue/ }).click();

  await guest.locator('.room-dock').getByText('Chat').click();
  await guest.getByRole('textbox', { name: 'Message your room' }).fill('Popcorn ready?');
  await guest.getByRole('button', { name: 'Send message', exact: true }).click();
  const notice = page.locator('.notice-chat');
  await expect(notice).toContainText('Bina');
  await expect(notice).toContainText('Popcorn ready?');
  await expect(page.getByRole('tab', { name: /Chat/ })).toContainText('1');
  await notice.locator('.notice-body').click();
  await expect(page.getByRole('tab', { name: /Chat/ })).toHaveAttribute('aria-selected', 'true');
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Chat/ })).not.toContainText('1');
  // With the chat open there's nothing to pop up.
  await guest.getByRole('textbox', { name: 'Message your room' }).fill('Starting now');
  await guest.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.locator('.chat-panel').getByText('Starting now')).toBeVisible();
  await expect(page.locator('.notice-chat')).toHaveCount(0);

  await guest.getByRole('button', { name: 'Join with your microphone', exact: true }).click();
  const callNotice = page.locator('.notice-call');
  await expect(callNotice).toContainText('Bina joined the call');
  await callNotice.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mute microphone', exact: true })).toBeVisible();
  await expect(callNotice).toHaveCount(0);

  // Someone arriving while a call is on hears about it.
  const late = await (await browser.newContext()).newPage();
  await enter(late, 'Chand', page.url());
  await expect(late.locator('.notice-call')).toContainText('Asha and Bina are on the call');
});

test('chat fills its panel, the Video tab shows friends, and fullscreen has a see-through chat', async ({
  page,
  browser,
}) => {
  await enter(page, 'Asha');
  const guest = await (await browser.newContext()).newPage();
  await enter(guest, 'Bina', page.url());
  await guest.locator('.room-dock').getByText('Chat').click();
  await expect(page.getByText('A place for the running commentary.')).toHaveCount(0);

  // The Video tab: everyone's tile, video only (their sound plays from the main tiles).
  await page.locator('.room-dock').getByRole('button', { name: 'Video' }).click();
  const tiles = page.locator('.video-panel .person-tile');
  await expect(tiles).toHaveCount(2);
  await expect(page.locator('.video-panel audio')).toHaveCount(0);

  // Fullscreen: chat over the video, reactions, and a way to tuck it away.
  await addVideo(page, 'Movie night');
  await page.getByRole('button', { name: 'Fullscreen' }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  const fsChat = page.locator('.fs-chat');
  await expect(fsChat).toBeVisible();
  await page.getByLabel('Chat while watching').fill('Best scene!');
  await page.keyboard.press('Enter');
  await expect(guest.getByText('Best scene!', { exact: true })).toBeVisible();
  await expect(fsChat.getByText('Best scene!')).toBeVisible();
  await guest.getByRole('textbox', { name: 'Message your room' }).fill('Agreed');
  await guest.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(fsChat.getByText('Agreed')).toBeVisible();
  await expect(fsChat.locator('p.own strong')).toHaveCount(0);
  await expect(fsChat.locator('p strong').filter({ hasText: 'Bina' })).toHaveCSS('display', 'block');
  await fsChat.getByRole('button', { name: 'React 🔥' }).click();
  await expect(page.locator('.fs-reactions')).toContainText('🔥');
  await page.getByRole('button', { name: 'Hide chat' }).click();
  await expect(fsChat).toHaveCount(0);
  await page.getByRole('button', { name: 'Show chat' }).click();
  await expect(fsChat).toBeVisible();
  await guest.context().close();
});

test('only the host controls media, and can let someone add to the queue', async ({
  page,
  browser,
}) => {
  await enter(page, 'Asha');
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await enter(guest, 'Bina', page.url());

  await expect(guest.getByRole('button', { name: 'Dive IN' })).toHaveCount(0);
  await page.locator('.room-dock').getByRole('button', { name: /People/ }).click();
  await page.getByLabel('Manage Bina').click();
  await page.getByRole('button', { name: 'Let them add to queue' }).click();
  await expect(guest.getByRole('button', { name: 'Dive IN' })).toBeEnabled();

  await addVideo(guest, 'Bina’s pick');
  await currentTitle(page, 'Bina’s pick');
  // Queue access doesn't include the remote.
  await expect(
    guest.getByRole('button', { name: 'Play for everyone', exact: true }).last(),
  ).toBeDisabled();
  await expect(guest.getByRole('button', { name: 'Remove Bina’s pick' })).toHaveCount(0);

  await page.locator('.room-dock').getByText('People').click();
  await page.getByLabel('Manage Bina').click();
  await page.getByRole('button', { name: 'Stop queue access' }).click();
  await expect(guest.getByRole('button', { name: 'Add media' })).toHaveCount(0);
  await guestContext.close();
});

test('room header, player and dock remain accessible at short desktop heights', async ({ page }) => {
  await enter(page, 'Asha');
  for (const height of [640, 480]) {
    await page.setViewportSize({ width: 1440, height });
    await page.mouse.wheel(0, 2000);
    await expect(page.locator('.room-header')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.room-dock')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.player-screen')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(height);
  }
});

test('playback stays within a few frames across viewers', async ({ page, browser }) => {
  await enter(page, 'Asha');
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await enter(guest, 'Bina', page.url());
  await addVideo(page, 'In sync');
  for (const p of [page, guest])
    await expect
      .poll(() =>
        p.locator('.player-screen video').evaluate((el: HTMLVideoElement) => el.readyState),
      )
      .toBeGreaterThanOrEqual(3);
  await page.getByRole('button', { name: 'Play for everyone', exact: true }).last().click();
  await page.waitForTimeout(5000);
  const gaps: number[] = [];
  for (let i = 0; i < 5; i++) {
    const [a, b] = await Promise.all(
      [page, guest].map((p) =>
        p.locator('.player-screen video').evaluate((el: HTMLVideoElement) => el.currentTime),
      ),
    );
    gaps.push(Math.abs(a - b));
    await page.waitForTimeout(300);
  }
  gaps.sort((x, y) => x - y);
  console.log('sync gaps (s):', gaps.map((g) => g.toFixed(3)).join(', '));
  expect(gaps[2]).toBeLessThan(0.1);
  await guestContext.close();
});

// A stand-in for the browser's screen lock that counts what the page holds.
function fakeWakeLock() {
  const wake = { held: 0, last: null as null | { release(): Promise<void> } };
  (window as any).__wake = wake;
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: {
      request: async () => {
        const sentinel = Object.assign(new EventTarget(), {
          released: false,
          async release() {
            if (sentinel.released) return;
            sentinel.released = true;
            wake.held--;
            sentinel.dispatchEvent(new Event('release'));
          },
        });
        wake.held++;
        wake.last = sentinel;
        return sentinel;
      },
    },
  });
}
const held = (page: Page) => page.evaluate(() => (window as any).__wake.held);

test('the screen is kept on for everyone while something plays', async ({ page, browser }) => {
  await page.addInitScript(fakeWakeLock);
  await enter(page, 'Asha');
  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.addInitScript(fakeWakeLock);
  await enter(guest, 'Bina', page.url());
  await addVideo(page, 'Movie night');
  expect(await held(page)).toBe(0);
  await page.getByRole('button', { name: 'Play for everyone', exact: true }).last().click();
  for (const p of [page, guest]) await expect.poll(() => held(p)).toBe(1);
  // The phone can take the lock away (a low battery, say): it's taken again.
  await guest.evaluate(() => (window as any).__wake.last.release());
  await expect.poll(() => held(guest)).toBe(1);
  await page.getByRole('button', { name: 'Pause for everyone', exact: true }).click();
  for (const p of [page, guest]) await expect.poll(() => held(p)).toBe(0);
  await context.close();
});

test('a video paused by the phone in the background starts again at once', async ({ page }) => {
  await enter(page, 'Asha');
  await addVideo(page, 'Movie night');
  await page.getByRole('button', { name: 'Play for everyone', exact: true }).last().click();
  const video = page.locator('.player-screen video');
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => !el.paused)).toBe(true);
  // What a phone does when the page goes to the background: hides it, and pauses its video.
  const resumed = await video.evaluate(async (el: HTMLVideoElement) => {
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    el.pause();
    // Well inside the sync loop's 300 ms, which a phone may never get round to.
    await new Promise((resolve) => setTimeout(resolve, 100));
    return !el.paused;
  });
  expect(resumed).toBe(true);
  // Still playing for the room, and nobody is asked to tap.
  await expect(page.getByRole('button', { name: 'Pause for everyone', exact: true })).toBeVisible();
  await expect(page.locator('.autoplay-prompt')).toHaveCount(0);
});

async function fakeShare(client: Page) {
  await client.addInitScript(() => {
    // A moving test surface substitutes for the native OS picker. WebRTC is real.
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d')!;
      const timer = setInterval(() => {
        ctx.fillStyle = '#15a578';
        ctx.fillRect(0, 0, 640, 360);
        ctx.clearRect(0, 0, Date.now() % 100, 10);
        const room = Reflect.get(window, 'roomImage');
        if (room) ctx.drawImage(room, 0, 0, 640, 360);
      }, 80);
      const stream = canvas.captureStream(12);
      const context = new AudioContext();
      const tone = context.createOscillator();
      const output = context.createMediaStreamDestination();
      tone.connect(output);
      tone.start();
      stream.addTrack(output.stream.getAudioTracks()[0]);
      const track = stream.getVideoTracks()[0];
      Reflect.set(window, 'shareTrack', track);
      track.addEventListener('ended', () => clearInterval(timer));
      return stream;
    };
  });
}

// WebRTC can downscale the 640x360 capture to preserve frame rate.
async function expectSharedSize(video: ReturnType<Page['locator']>) {
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) =>
    v.videoWidth >= 320 && v.videoWidth <= 640 && Math.abs(v.videoWidth / v.videoHeight - 16 / 9) < 0.02
  )).toBe(true);
}

async function expectSharedPixels(client: Page) {
  const stage = client.locator('.watch-stage .shared-screen');
  await expect(stage.locator('.screen-wait')).toHaveCount(0);
  // Check the composited player, including whether a layer is covering the video.
  await expect.poll(async () => {
    const png = await stage.screenshot();
    return client.evaluate(async (src) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + src;
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.drawImage(img, img.width / 2, img.height / 2, 1, 1, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return g > 120 && g > r + 60 && b > 70;
    }, png.toString('base64'));
  }).toBe(true);
}

test('screen share needs host approval, streams inside the player and releases capture', async ({ page, browser }) => {
  await enter(page, 'Host');
  const guest = await browser.newPage();
  const mobile = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await fakeShare(mobile);
  await fakeShare(guest);
  const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
  try {
    await enter(guest, 'Guest', page.url());
    await enter(mobile, 'Phone', page.url());
    for (const viewer of [guest, mobile]) await expect(viewer.locator('.screen-trigger')).toHaveCount(0);
    await button(page, 'Room settings').click();
    const setting = page.getByRole('switch', { name: 'Screen sharing requests' });
    await expect(setting).toHaveAttribute('aria-checked', 'false');
    await setting.click();
    await mobile.locator('.screen-trigger').tap();
    await expect(mobile.getByText(/available on desktop only/)).toBeVisible();
    await expect(page.locator('.notice-screen')).toHaveCount(0);
    await setting.click();
    for (const viewer of [guest, mobile]) await expect(viewer.locator('.screen-trigger')).toHaveCount(0);
    await setting.click();
    await page.keyboard.press('Escape');
    await button(guest, 'Request screen sharing').click();
    await expect(page.locator('.notice-stack .notice-screen')).toContainText('Guest');
    await button(page, 'Decline').click();
    await expect(guest.locator('.share-prompt')).toContainText('declined');
    await button(guest, 'Request screen sharing').click();
    await button(page, 'Allow').click();
    await expect(guest.locator('.share-prompt')).toContainText('approved');
    expect(await guest.evaluate(() => Reflect.has(window, 'shareTrack'))).toBe(false);
    await button(guest, 'Choose screen').click();
    const video = page.locator('.watch-stage .shared-screen video');
    await expect(video).toBeVisible();
    await expectSharedSize(video);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
    await expectSharedPixels(guest);
    for (const client of [page, mobile]) {
      await expectSharedPixels(client);
      const sound = client.locator('.shared-screen audio');
      await expect(sound).toHaveJSProperty('muted', false);
      await expect(sound).toHaveJSProperty('paused', false);
      await expect.poll(() => sound.evaluate(async (el: HTMLAudioElement) => {
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        const output = (el as HTMLAudioElement & { captureStream(): MediaStream }).captureStream();
        ctx.createMediaStreamSource(output).connect(analyser);
        await new Promise(resolve => setTimeout(resolve, 160));
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        await ctx.close();
        return Math.max(...samples);
      })).toBeGreaterThan(0.01);
    }
    await expect(guest.locator('.shared-screen audio')).toHaveCount(0);
    await button(mobile, 'Fullscreen shared screen').tap();
    await button(mobile, 'Rotate shared screen').tap();
    await expect(mobile.locator('video.share-rotated')).toBeVisible();
    await button(mobile, 'Exit fullscreen').tap();
    await expect(mobile.locator('.share-rotated')).toHaveCount(0);
    await button(page, 'Fullscreen shared screen').click();
    await expect(page.locator('.shared-screen:fullscreen')).toBeVisible();
    await expect(video).toHaveJSProperty('controls', false);
    await button(page, 'Exit fullscreen').click();
    await expect(page.locator(':fullscreen')).toHaveCount(0);
    await button(page, 'Stop screen sharing').click();
    await expect(guest.locator('.shared-screen')).toHaveCount(0);
    await expect.poll(() => guest.evaluate(() => Reflect.get(window, 'shareTrack').readyState)).toBe('ended');
    await expect(button(guest, 'Request screen sharing')).toBeVisible();
  } finally {
    await mobile.close();
    await guest.close();
  }
});

test('host screen share supports late mobile viewers, native stop and paused return', async ({ page, browser }) => {
  await fakeShare(page);
  await enter(page, 'Host');
  await addVideo(page, 'Movie');
  const movie = page.locator('.player-screen video');
  await expect.poll(() => movie.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(4);
  await page.locator('.seek-bar').fill('2');
  await page.getByRole('button', { name: 'Play for everyone', exact: true }).last().click();
  await expect.poll(() => movie.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(2);
  await page.getByRole('button', { name: 'Share screen', exact: true }).click();
  await expectSharedPixels(page);
  const roomImage = await page.screenshot();
  await page.evaluate(async (png) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    Reflect.set(window, 'roomImage', image);
  }, roomImage.toString('base64'));
  await expect(page.locator('.screen-presenter')).toBeVisible();
  await page.evaluate(() => Reflect.deleteProperty(window, 'roomImage'));
  await page.locator('.screen-tools button').hover();
  await page.waitForTimeout(1650);
  await expect(page.locator('.screen-presenter')).toBeVisible();
  for (const label of ['Room settings', 'Invite friends']) {
    await page.getByRole('button', { name: label, exact: true }).first().click();
    await expect(page.locator('.modal-backdrop')).toBeVisible();
    await page.waitForTimeout(1650);
    await expect(page.locator('.screen-presenter')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.modal-backdrop')).toHaveCount(0);
    await expect(page.locator('.screen-presenter')).toBeVisible();
  }
  await expectSharedPixels(page);
  const phone = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true });
  try {
    await phone.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play;
      let block = true;
      HTMLMediaElement.prototype.play = function () {
        if (block && this instanceof HTMLAudioElement && this.closest('.shared-screen'))
          return Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
        if (block && this instanceof HTMLVideoElement && this.closest('.shared-screen')) {
          block = false;
          this.autoplay = false;
          this.pause();
          return Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
        }
        return play.call(this);
      };
    });
    await enter(phone, 'Phone', page.url());
    await expect(phone.locator('.room-account-button')).toBeInViewport({ ratio: 1 });
    await phone.getByRole('button', { name: 'Play shared screen' }).tap();
    await expect(phone.locator('.shared-screen audio')).toHaveJSProperty('paused', false);
    const video = phone.locator('.shared-screen video');
    await expectSharedSize(video);
    await expectSharedPixels(phone);
    const tools = phone.locator('.screen-tools');
    await video.tap();
    await expect(tools).toHaveCSS('opacity', '1');
    await expect(tools).toHaveCSS('opacity', '0', { timeout: 7000 });
    await video.tap();
    await expect(tools).toHaveCSS('opacity', '1');
    await page.evaluate(() => {
      const track = Reflect.get(window, 'shareTrack');
      track.stop();
      track.dispatchEvent(new Event('ended'));
    });
    for (const client of [page, phone]) {
      const restored = client.locator('.player-screen video');
      await expect.poll(() => restored.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(1.9);
      expect(await restored.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    }
  } finally {
    await phone.close();
  }
});

test.describe('fullscreen phone controls', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  for (const [width, height, visible] of [
    [390, 844, 475],
    [844, 390, 175],
    [360, 740, 420],
    [740, 360, 145],
  ]) {
    test(`turn, resize, chat and recover after keyboard dismissal at ${width}px`, async ({
      page,
    }) => {
      await enter(page, 'Light');
      await addVideo(page, 'Movie');
      await page.setViewportSize({ width, height });
      await page.getByRole('button', { name: 'Fullscreen', exact: true }).tap();
      await expect(page.locator('.is-fullscreen')).toHaveCSS('width', width + 'px');
      await expect(page.locator('.inflix-ai-player-actions')).toHaveCount(0);
      const rate = page.getByRole('combobox', { name: 'Playback speed for everyone' });
      await expect(page.locator('.playback-rate')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(page.locator('.playback-rate svg')).toBeVisible();
      await rate.focus();
      await expect(page.locator('.playback-rate')).toHaveCSS('outline-style', 'none');
      await rate.selectOption('1.25');
      await expect(page.locator('.playback-rate span')).toHaveText('1.25×');
      await rate.selectOption('1');
      const size = page.locator('.display-mode');
      for (const mode of ['fit', 'original', 'fill']) {
        await size.tap();
        await expect(size).toHaveAttribute('aria-label', new RegExp(mode + '$'));
      }
      const turn = page.getByLabel('Rotate video');
      const normal = await turn.evaluate(el => getComputedStyle(el).backgroundColor);
      await turn.tap();
      await expect(turn).toHaveCSS('background-color', normal);
      const frame = page.locator('.video-turned');
      await expect(frame.locator('video')).toHaveCSS('width', height + 'px');
      for (const part of ['.fs-composer', '.fs-emoji', '.control-row', '.seek-bar']) {
        const element = frame.locator(part);
        await expect(element).toBeInViewport({ ratio: 0.99 });
        const bounds = (await element.boundingBox())!;
        expect(bounds.height).toBeGreaterThan(bounds.width);
      }
      await page.screenshot({ path: test.info().outputPath(width + '-turned.png') });
      await turn.tap();
      const input = page.getByLabel('Chat while watching');
      await input.fill('Ready for the movie?');
      await input.press('Enter');
      await expect(page.locator('.fs-messages p.own').first()).toBeVisible();
      await expect(page.getByLabel('Exit fullscreen')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.fs-emoji')).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: test.info().outputPath(width + '-chat.png') });
      await page.getByLabel('More emojis').tap();
      await expect(page.locator('.fs-emoji .extra-reactions')).toHaveCSS('opacity', '1');
      await expect(page.getByLabel('React 😍')).toBeInViewport({ ratio: 1 });
      await page.getByLabel('Fewer emojis').tap();
      await input.tap();
      await page.evaluate((height) => {
        Object.defineProperty(visualViewport, 'height', { configurable: true, value: height });
        visualViewport!.dispatchEvent(new Event('resize'));
      }, visible);
      await expect.poll(async () => (await input.boundingBox())!.y + 34).toBeLessThan(visible);
      await expect(input).toBeFocused();
      await page.evaluate(() => {
        Reflect.deleteProperty(visualViewport!, 'height');
        visualViewport!.dispatchEvent(new Event('resize'));
      });
      await input.blur();
      await expect(page.locator('.fs-typing')).toHaveCount(0);
      await page.getByLabel('Exit fullscreen').tap();
      await expect(page.locator('.inflix-ai-player-actions')).toBeVisible();
      await expect(page.locator('.inflix-ai-camera')).toBeVisible();
    });
  }
});

test('screen sharing recovers automatically after a failed first offer', async ({ page, browser }) => {
  await fakeShare(page);
  await enter(page, 'Host');
  const phone = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  try {
    await enter(phone, 'Viewer', page.url());
    await phone.evaluate(() => {
      const original: (description: RTCSessionDescriptionInit) => Promise<void> = RTCPeerConnection.prototype.setRemoteDescription;
      RTCPeerConnection.prototype.setRemoteDescription = function (description) {
        if (description.type === 'offer') {
          RTCPeerConnection.prototype.setRemoteDescription = original;
          document.body.dataset.offerDropped = 'yes';
          return Promise.reject(new Error('Simulated interrupted offer'));
        }
        return original.call(this, description);
      };
    });
    await page.getByRole('button', { name: 'Share screen', exact: true }).click();
    await expect(phone.locator('body')).toHaveAttribute('data-offer-dropped', 'yes');
    await expectSharedSize(phone.locator('.shared-screen video'));
    await expectSharedPixels(phone);
  } finally {
    await phone.close();
  }
});

test('a busy room records an absent guest after only the host reconnects', async ({ page, browser }) => {
  test.skip(!process.env.inflix_DROP_URL, 'needs a server that can drop all sockets');
  const guest = await browser.newPage();
  try {
    await enter(page, 'Host');
    await enter(guest, 'Away', page.url());
    await expect(page.getByText('2 online', { exact: true })).toBeVisible();
    await fetch(`${process.env.inflix_DROP_URL}?busyMs=4000`, { method: 'POST' });
    await guest.close();
    await expect(page.getByText('1 online', { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('button', { name: 'Room settings' })).toBeEnabled();
    await page.locator('.room-dock').getByRole('button', { name: /People/ }).click();
    await expect(page.locator('.participant-row').filter({ hasText: 'Away' })).toContainText('Reconnecting');
  } finally {
    await guest.close();
  }
});

test('blocked peer routes still deliver local video and a changing screen preview', async ({page, browser}) => {
  await fakeShare(page);
  await enter(page, 'Host');
  const phone = await browser.newPage({ viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true });
  try {
    await phone.addInitScript(() => {
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer?.sampleRate === 16000 && this.buffer.getChannelData(0).some(v => Math.abs(v) > 0.01))
          document.body.dataset.sharedAudio = 'yes';
        start.apply(this, args);
      };
      RTCPeerConnection.prototype.setLocalDescription = async () => { throw new Error('Blocked peer route'); };
    });
    await enter(phone, 'Viewer', page.url());
    await page.getByRole('button', {name: 'Dive IN'}).click();
    await page.getByRole('tab', {name: 'Play without uploading'}).click();
    await page.getByLabel('Video or song').setInputFiles(path.resolve('tests/fixtures/flower.mp4'));
    await page.getByRole('button', {name: 'Add to our queue'}).click();
    const video = phone.locator('.player-screen video');
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(3);
    const result = await video.evaluate(async (v: HTMLVideoElement) => {
      const data = await (await fetch(v.currentSrc)).arrayBuffer();
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
    });
    expect(result).toEqual(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', mediaBytes))));
    await video.evaluate((v: HTMLVideoElement) => {
      const play = v.play.bind(v);
      let attempts = 0;
      v.play = () => {
        if (++attempts <= 2) return Promise.reject(new DOMException('Interrupted while buffering', 'AbortError'));
        return play();
      };
    });
    await page.getByRole('button', {name:'Play for everyone', exact:true}).first().click();
    await expect(phone.getByText('Tap to join playback on this device')).toHaveCount(0);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(1);
    await page.getByRole('button', { name: 'Share screen', exact: true }).click();
    const preview = phone.locator('img.screen-preview');
    await expect(preview).toBeVisible();
    const first = await preview.getAttribute('src');
    await expect.poll(() => preview.getAttribute('src')).not.toBe(first);
    await expectSharedPixels(phone);
    await expect(phone.locator('body')).toHaveAttribute('data-shared-audio','yes');
    await phone.getByRole('button',{name:'Mute shared audio'}).click();
    await expect(phone.getByRole('button',{name:'Enable shared audio'})).toBeVisible();
  } finally { await phone.close(); }
});

// Optional 42s, ~7.5 Mbps fast-start MP4. Delay each encrypted pull to
// reproduce the round trip across two mobile links without delaying chat.
for (const route of ['high latency relay', 'stalled direct channel'])
  test(`sustained remote playback over a ${route}`, async ({ page, browser }) => {
    const fixture = process.env.INFLIX_LONG_MP4;
    test.skip(!fixture, 'Requires a long video fixture');
    test.setTimeout(75000);
    if (route === 'stalled direct channel') {
      await page.addInitScript(() => {
        let sent = 0;
        const send = RTCDataChannel.prototype.send;
        RTCDataChannel.prototype.send = function (data) {
          if (this.label === 'file') {
            if (typeof data !== 'string')
              sent += data instanceof Blob ? data.size : data.byteLength;
            if (sent > 3000000) {
              document.body.dataset.stalled = 'yes';
              return;
            }
          }
          Reflect.apply(send, this, [data]);
        };
      });
    }
    await enter(page, 'Host');
    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    try {
      await phone.addInitScript((direct) => {
        if (!direct)
          RTCPeerConnection.prototype.setLocalDescription = async () => {
            throw Error('No direct route');
          };
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          if (typeof data === 'string' && data.includes('"media:pull"')) {
            document.body.dataset.pulls = String(Number(document.body.dataset.pulls || 0) + 1);
            setTimeout(
              () => {
                if (this.readyState === 1) send.call(this, data);
              },
              direct ? 0 : 400,
            );
          } else send.call(this, data);
        };
      }, route === 'stalled direct channel');
      await enter(phone, 'Viewer', page.url());
      await page.getByRole('button', { name: 'Dive IN' }).click();
      await page.getByRole('tab', { name: 'Play without uploading' }).click();
      await page.getByLabel('Video or song').setInputFiles(fixture!);
      await page.getByRole('button', { name: 'Add to our queue' }).click();
      const video = phone.locator('.player-screen video');
      if (route === 'high latency relay') {
        const overlay = phone.locator('.player-screen > .load-media');
        await expect(overlay).toHaveCSS('background-color', 'rgb(0, 0, 0)');
        expect(
          await overlay.evaluate(
            (el) =>
              el.clientWidth === el.parentElement!.clientWidth &&
              el.clientHeight === el.parentElement!.clientHeight,
          ),
        ).toBe(true);
      }
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
        .toBeGreaterThanOrEqual(2);
      await page.getByRole('button', { name: 'Play for everyone', exact: true }).first().click();
      // Check the initial reserve separately
      // from uninterrupted playback after the room starts.
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30000 })
        .toBeGreaterThan(0.1);
      const prepared = await video.evaluate((v: HTMLVideoElement) => ({
        position: v.currentTime, buffered: v.buffered.length ? v.buffered.end(0) : 0,
      }));
      console.log(route, 'prepared', prepared);
      expect(prepared.position).toBeLessThan(3);
      expect(prepared.buffered).toBeGreaterThanOrEqual(9.9);
      const times = await video.evaluate(async (v: HTMLVideoElement) => {
        const samples = [v.currentTime];
        for (let i = 0; i < 24; i++) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          samples.push(v.currentTime);
        }
        return samples;
      });
      console.log('Viewer seconds', times.map((t) => t.toFixed(1)).join(' '));
      expect(Number(await phone.locator('body').getAttribute('data-pulls'))).toBeGreaterThan(100);
      await expect(phone.locator('.player-screen > .load-media')).toHaveCount(0);
      if (route === 'stalled direct channel') {
        await expect(page.locator('body')).toHaveAttribute('data-stalled', 'yes');
        expect(times.at(-1)! - times[0]).toBeGreaterThan(20);
        return;
      }
      expect(times.filter((t, i) => i && t - times[i - 1] < 0.5).length).toBeLessThanOrEqual(1);
      expect(times.at(-1)! - times[0]).toBeGreaterThan(22);
    } finally {
      await phone.close();
    }
  });

// Opt-in movie-sized transfer. Run both directions with --workers=2.
test.describe.parallel('movie endurance', () => {
  for (const mobileSource of [false, true]) {
    const direction = mobileSource ? 'phone to laptop' : 'laptop to phone';
    test(direction, async ({ page, browser }) => {
      const fixture = process.env.INFLIX_MOVIE_MP4;
      test.skip(!fixture, 'Requires a movie-length fast-start MP4');
      const seconds = Number(process.env.INFLIX_MOVIE_SECONDS || 360);
      if (!Number.isInteger(seconds) || seconds < 90) throw Error('Use at least 90 seconds');
      const direct = process.env.INFLIX_MOVIE_DIRECT === '1';
      test.setTimeout((seconds + 180) * 1000);
      const phone = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      const [source, viewer] = mobileSource ? [phone, page] : [page, phone];
      try {
        await viewer.addInitScript(
          ({ mobileSource, direct, extraDelay, dropOne }) => {
            if (!direct)
              RTCPeerConnection.prototype.setLocalDescription = async () => {
                throw Error('Relay only');
              };
            const send = WebSocket.prototype.send;
            let next = 0,
              start = 0,
              pulls = 0;
            WebSocket.prototype.send = function (data) {
              if (typeof data !== 'string' || !data.includes('"media:pull"'))
                return send.call(this, data);
              const now = performance.now();
              start ||= now;
              if (dropOne && pulls === 40) {
                document.body.dataset.dropped = 'yes';
                pulls++;
                return;
              }
              // Delay and pace 64 KiB requests, preserving request order.
              const busy = (now - start) % 90000 > 60000;
              const delay = extraDelay + (mobileSource ? 320 : 180) + (busy ? 100 : 0);
              next = Math.max(now + delay, next + (busy ? 50 : mobileSource ? 44 : 36));
              setTimeout(() => {
                if (this.readyState === 1) send.call(this, data);
              }, next - now);
              document.body.dataset.pulls = String(++pulls);
            };
          },
          {
            mobileSource, direct, extraDelay: Number(process.env.INFLIX_EXTRA_DELAY_MS || 0),
            dropOne: process.env.INFLIX_DROP_PULL === '1',
          },
        );
        await enter(source, 'Host');
        await enter(viewer, 'Viewer', source.url());
        await source.getByRole('button', { name: 'Dive IN' }).click();
        await source.getByRole('tab', { name: 'Play without uploading' }).click();
        await source.getByLabel('Video or song').setInputFiles(fixture!);
        await source.getByRole('button', { name: 'Add to our queue' }).click();
        const video = viewer.locator('.player-screen video');
        await expect
          .poll(
            () =>
              video.evaluate(
                (v: HTMLVideoElement, seconds) =>
                  v.src.includes('/p2p/') && v.readyState >= 2 && v.duration > seconds,
                seconds,
              ),
            { timeout: 30000 },
          )
          .toBe(true);
        const startRequested = Date.now();
        await source
          .getByRole('button', { name: 'Play for everyone', exact: true })
          .first()
          .click();
        await expect
          .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30000 })
          .toBeGreaterThan(0.1);
        const atStart = await video.evaluate((v: HTMLVideoElement) => ({
          position: v.currentTime,
          ahead: Array.from({ length: v.buffered.length }, (_, i) =>
            v.buffered.start(i) <= v.currentTime ? v.buffered.end(i) - v.currentTime : 0),
        }));
        console.log(direction, 'startup (ms)', Date.now() - startRequested, atStart);
        expect(atStart.position).toBeLessThan(3);
        viewer.on('console', (msg) => {
          if (/^(minute |waiting at)/.test(msg.text())) console.log(direction, msg.text());
        });
        const result = await video.evaluate(async (v: HTMLVideoElement, seconds) => {
          const start = performance.now(),
            initial = v.currentTime;
          let last = initial,
            lastProgress = start,
            longest = 0,
            waits = 0,
            seeks = 0;
          v.addEventListener('waiting', () => {
            waits++;
            console.log(
              'waiting at',
              v.currentTime,
              'seeking',
              v.seeking,
              'buffer ends',
              Array.from({ length: v.buffered.length }, (_, i) => v.buffered.end(i)),
            );
          });
          v.addEventListener('seeking', () => seeks++);
          let minute = 1;
          while (performance.now() - start < seconds * 1000) {
            await new Promise((r) => setTimeout(r, 250));
            const now = performance.now();
            longest = Math.max(longest, now - lastProgress);
            if (v.currentTime > last) {
              lastProgress = now;
              last = v.currentTime;
            }
            if (now - start >= minute * 60000)
              console.log(
                'minute ' + minute++,
                v.currentTime,
                waits,
                longest,
                document.body.dataset.pulls,
              );
          }
          return {
            elapsed: (performance.now() - start) / 1000,
            advanced: v.currentTime - initial,
            longest,
            waits,
            seeks,
            pulls: Number(document.body.dataset.pulls || 0),
            frames: v.getVideoPlaybackQuality().totalVideoFrames,
          };
        }, seconds);
        console.log(direction, result);
        if (process.env.INFLIX_DROP_PULL === '1')
          await expect(viewer.locator('body')).toHaveAttribute('data-dropped', 'yes');
        // Exercise late byte ranges beyond 4 GiB without counting deliberate seeks as stalls.
        const duration = await video.evaluate((v: HTMLVideoElement) => v.duration);
        for (const at of [3600, 7200, Math.floor(duration) - 60]) {
          if (at <= seconds || at + 30 >= duration) continue;
          await source.getByRole('slider', { name: 'Seek for everyone' }).fill(String(at));
          await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime),
            { timeout: 15000 }).toBeGreaterThan(at + 0.5);
          const segment = await video.evaluate(async (v: HTMLVideoElement) => {
            let waits = 0;
            const onWait = () => waits++;
            const start = v.currentTime;
            v.addEventListener('waiting', onWait);
            await new Promise(resolve => setTimeout(resolve, 20000));
            v.removeEventListener('waiting', onWait);
            return { start, advanced: v.currentTime - start, waits };
          });
          console.log(direction, 'late range', segment);
          expect.soft(segment.start).toBeLessThan(at + 15);
          expect.soft(segment.advanced).toBeGreaterThan(18);
          expect.soft(segment.waits).toBe(0);
        }
        if (direct) expect(result.pulls).toBe(0);
        else expect(result.pulls).toBeGreaterThan(0);
        expect(result.frames).toBeGreaterThan(seconds * 10);
        expect(result.longest).toBeLessThan(1000);
        expect(result.advanced).toBeGreaterThan(result.elapsed - 2);
        expect(result.waits).toBe(0);
      } finally {
        await phone.close();
      }
    });
  }
});

for (const offline of [false, true])
  test(
    'third viewer joins a local movie already ten minutes in' +
      (offline ? ' after a worker failure' : ''),
    async ({ page, browser }) => {
      const fixture = process.env.INFLIX_MOVIE_MP4;
      test.skip(!fixture, 'Requires a long fast-start MP4');
      test.setTimeout(90000);
      const second = await browser.newPage();
      const late = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      try {
        await enter(page, 'Host');
        await enter(second, 'Second', page.url());
        await page.getByRole('button', { name: 'Dive IN' }).click();
        await page.getByRole('tab', { name: 'Play without uploading' }).click();
        await page.getByLabel('Video or song').setInputFiles(fixture!);
        await page.getByRole('button', { name: 'Add to our queue' }).click();
        const time = (p: Page) =>
          p.locator('.player-screen video').evaluate((v: HTMLVideoElement) => v.currentTime);
        await expect
          .poll(() =>
            page.locator('.player-screen video').evaluate((v: HTMLVideoElement) => v.duration),
          )
          .toBeGreaterThan(601);
        await page.getByRole('slider', { name: 'Seek for everyone' }).fill('600');
        await page.getByRole('button', { name: 'Play for everyone', exact: true }).first().click();
        await expect.poll(() => time(second), { timeout: 20000 }).toBeGreaterThan(600.5);
        await late.addInitScript((offline) => {
          const register = ServiceWorkerContainer.prototype.register;
          let first = true;
          ServiceWorkerContainer.prototype.register = function (...args) {
            if (offline && first && String(args[0]).includes('stream-sw')) {
              first = false;
              return Promise.reject(Error('Temporary worker download failure'));
            }
            return register.apply(this, args);
          };
          RTCPeerConnection.prototype.setLocalDescription = async () => {
            throw Error('Relay only');
          };
          new MutationObserver(() => {
            if (document.querySelector('.file-recovery')) document.body.dataset.prompted = 'yes';
          }).observe(document, { childList: true, subtree: true });
        }, offline);
        await enter(late, 'Third', page.url());
        await expect.poll(() => time(late), { timeout: 24000 }).toBeGreaterThan(600);
        await expect
          .poll(async () => Math.abs((await time(late)) - (await time(page))), { timeout: 25000 })
          .toBeLessThan(1.5);
        const initial = await time(late);
        await late.waitForTimeout(30000);
        const times = await Promise.all([page, second, late].map(time));
        console.log('Ten-minute join positions', times);
        expect(Math.min(...times)).toBeGreaterThan(initial + 28);
        expect(Math.max(...times) - Math.min(...times)).toBeLessThan(2);
        if (!offline) {
          // Reproduce a phone playing 55 seconds behind without the room position buffered.
          await late.locator('.player-screen video').evaluate((v: HTMLVideoElement) => {
            Object.defineProperty(v, 'buffered', { configurable: true, get: () => ({ length: 0 }) });
            v.currentTime -= 55;
          });
          await expect.poll(async () => Math.abs((await time(late)) - (await time(page))),
            { timeout: 18000 }).toBeLessThan(3);
          expect(await time(page)).toBeGreaterThan(initial + 28);
          await late.locator('.player-screen video').evaluate((v) => Reflect.deleteProperty(v, 'buffered'));
          const recovered = await time(late);
          await expect.poll(() => time(late)).toBeGreaterThan(recovered + 2);
        }
        await expect(late.locator('body')).not.toHaveAttribute('data-prompted', 'yes');
      } finally {
        await late.close();
        await second.close();
      }
    },
  );

test('leaving the room shows the departing name', async ({page,browser}) => {
  await enter(page,'Host');
  const other = await browser.newPage();
  try {
    await enter(other,'Visitor',page.url());
    await expect(page.locator('.notice-join')).toContainText('Visitor joined');
    await other.locator('.room-account-button').click();
    await other.locator('.room-guest-options').getByText('Leave room',{exact:true}).click();
    await other.getByRole('dialog').getByRole('button',{name:'Leave room',exact:true}).click();
    await expect(page.locator('.notice-join').filter({hasText:'Visitor left'})).toBeVisible();
  } finally { await other.close(); }
});

test('shared file preparation waits for contiguous data, cancels and starts together', async ({ page, browser }) => {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await enter(page, 'Host');
    await enter(phone, 'Phone', page.url());
    await page.getByRole('button', { name: 'Dive IN' }).click();
    await page.getByRole('tab', { name: 'Play without uploading' }).click();
    await page.getByLabel('Video or song').setInputFiles('tests/fixtures/flower.mp4');
    await page.getByRole('button', { name: 'Add to our queue' }).click();
    const video = phone.locator('.player-screen video');
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(3);
    // A second isolated range at the end must not count toward startup.
    await video.evaluate(v => Object.defineProperty(v, 'buffered', { configurable: true,
      get: () => ({ length: 2, start: (i: number) => i ? 8 : 0, end: (i: number) => i ? 10 : 4 }) }));
    const row = page.locator('.queue-item.current');
    if (!await row.isVisible())
      await page.locator('.room-dock').getByRole('button', { name: 'Queue', exact: true }).click();
    await expect(row).toContainText('Preparing 40% · 1/2 ready');
    await expect(row.locator('progress')).toHaveAttribute('value', '40');
    const play = page.getByRole('button', { name: 'Play for everyone', exact: true }).first();
    await play.click();
    await page.locator('.prepare-controls').getByText('Cancel').click();
    await expect(page.locator('.player-screen video')).toHaveJSProperty('paused', true);
    await play.click();
    await expect(page.locator('.prepare-controls')).toBeVisible();
    await expect(video).toHaveJSProperty('paused', true);
    await video.evaluate(v => Reflect.deleteProperty(v, 'buffered'));
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.3);
    const times = await Promise.all([page, phone].map(client => client.locator('.player-screen video')
      .evaluate((v: HTMLVideoElement) => v.currentTime)));
    expect(Math.abs(times[0] - times[1])).toBeLessThan(1);
    await expect(page.locator('.prepare-controls')).toHaveCount(0);
  } finally { await phone.close(); }
});

test('a restricted preload waits past 25 seconds and Play now skips the wait', async ({ page, browser }) => {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await enter(page, 'Host');
    await enter(phone, 'Phone', page.url());
    await phone.evaluate(() => {
      const native = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'buffered')!.get!;
      Object.defineProperty(HTMLMediaElement.prototype, 'buffered', {
        configurable: true,
        get(this: HTMLMediaElement) {
          return this.src.includes('/p2p/') && this.paused && !document.body.dataset.ready ? { length: 0 } : native.call(this);
        },
      });
    });
    await page.getByRole('button', { name: 'Dive IN' }).click();
    await page.getByRole('tab', { name: 'Play without uploading' }).click();
    await page.getByLabel('Video or song').setInputFiles('tests/fixtures/flower.mp4');
    await page.getByRole('button', { name: 'Add to our queue' }).click();
    const play = page.getByRole('button', { name: 'Play for everyone', exact: true }).first();
    const host = page.locator('.player-screen video');
    await play.click();
    await page.getByRole('button', { name: 'Play now', exact: true }).click();
    await expect(host).toHaveJSProperty('paused', false);
    await page.getByRole('button', { name: 'Pause for everyone', exact: true }).click();
    await page.locator('.queue-item.current strong').click();
    await expect(page.locator('.queue-item.current')).toContainText('1/2 ready');
    await play.click();
    await expect(page.locator('.prepare-controls')).toBeVisible();
    await expect(host).toHaveJSProperty('paused', true);
    await page.waitForTimeout(27000);
    await expect(host).toHaveJSProperty('paused', true);
    await expect(page.locator('.prepare-controls')).toBeVisible();
    await phone.evaluate(() => { document.body.dataset.ready = 'yes'; });
    await expect(host).toHaveJSProperty('paused', false);
  } finally { await phone.close(); }
});

test('a solo host keeps watching when a phone joins after one minute', async ({ page, browser }) => {
  const fixture = process.env.INFLIX_MOVIE_MP4;
  test.skip(!fixture, 'Requires a movie longer than two minutes');
  test.setTimeout(115000);
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const video = (p: Page) => p.locator('.player-screen video');
  const position = (p: Page) => video(p).evaluate((v: HTMLVideoElement) => v.currentTime);
  try {
    await enter(page, 'Host');
    await page.getByRole('button', { name: 'Dive IN' }).click();
    await page.getByRole('tab', { name: 'Play without uploading' }).click();
    await page.getByLabel('Video or song').setInputFiles(fixture!);
    await page.getByRole('button', { name: 'Add to our queue' }).click();
    await page.getByRole('button', { name: 'Play for everyone', exact: true }).first().click();
    await expect.poll(() => position(page), { timeout: 4000 }).toBeGreaterThan(0.2);
    await expect.poll(() => position(page), { timeout: 70000 }).toBeGreaterThan(60);
    await video(page).evaluate(v => {
      for (const event of ['pause', 'emptied']) v.addEventListener(event, () => { document.body.dataset.interrupted = event; });
    });
    await enter(phone, 'Guest', page.url());
    await expect.poll(() => position(phone), { timeout: 20000 }).toBeGreaterThan(60);
    const gap = async () => Math.abs(await position(page) - await position(phone));
    const joined = await position(phone);
    await expect.poll(() => position(phone)).toBeGreaterThan(joined + 3);
    await expect.poll(gap, { timeout: 15000 }).toBeLessThan(0.5);
    const synced = await position(phone);
    await expect.poll(() => position(phone)).toBeGreaterThan(synced + 3);
    expect(await gap()).toBeLessThan(0.5);
    await expect(page.locator('body')).not.toHaveAttribute('data-interrupted');
    await expect(page.locator('.prepare-controls')).toHaveCount(0);
    await expect(phone.locator('.file-recovery')).toHaveCount(0);
    console.log('Solo host and late phone positions', await position(page), await position(phone));
  } finally { await phone.close(); }
});

test('ten people start a local movie together without individual play clicks', async ({ page, browser }) => {
  const fixture = process.env.INFLIX_MOVIE_MP4;
  test.skip(!fixture, 'Requires a local movie over a minute long');
  test.setTimeout(120000);
  const guests: Page[] = [];
  try {
    await enter(page, 'Host');
    for (let i = 0; i < 9; i++) {
      const guest = await browser.newPage(i % 2 ? {} : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      guests.push(guest);
      await enter(guest, 'Guest ' + i, page.url());
    }
    await page.getByRole('button', { name: 'Dive IN' }).click();
    await page.getByRole('tab', { name: 'Play without uploading' }).click();
    await page.getByLabel('Video or song').setInputFiles(fixture!);
    await page.getByRole('button', { name: 'Add to our queue' }).click();
    await page.getByRole('button', { name: 'Play for everyone', exact: true }).first().click();
    const videos = [page, ...guests].map(p => p.locator('.player-screen video'));
    await Promise.all(videos.map(v => expect.poll(() => v.evaluate((el: HTMLVideoElement) => el.currentTime),
      { timeout: 35000 }).toBeGreaterThan(0.2)));
    const samples = await Promise.all(videos.map(v => v.evaluate(async (el: HTMLVideoElement) => {
      let waits = 0;
      el.addEventListener('waiting', () => waits++);
      const start = el.currentTime;
      await new Promise(resolve => setTimeout(resolve, 30000));
      return { advanced: el.currentTime - start, waits, at: el.currentTime };
    })));
    console.log('Ten viewers', samples);
    expect(samples.every(s => s.advanced > 29 && s.waits === 0)).toBe(true);
    const times = samples.map(s => s.at);
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(1);
  } finally { await Promise.all(guests.map(p => p.close())); }
});
