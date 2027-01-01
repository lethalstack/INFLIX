import { expect, test, type Page } from '@playwright/test';

async function enterRoom(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Let’s hang out', exact: true }).click();
  await page.getByLabel('Your name').fill('Light');
  await page.getByRole('button', { name: 'Create my room' }).click();
  await expect(page.locator('.world-button')).toBeVisible();
  return page.url();
}

const user = { id: 'world-viewer', email: 'viewer@example.test', displayName: 'Light' };
const destinations = ['Discovery', 'Requests', 'My Posts', 'Connections', 'My Profile'];

for (const width of [390, 1440]) {
  test(`World swaps with IZO without replacing the player at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ok: true, user } }));
    const url = await enterRoom(page);
    const player = await page.locator('.player-shell').elementHandle();
    const world = page.getByRole('button', { name: 'INFLIX World' });
    await page.getByLabel('Open IZO').click();
    await expect(page.locator('.inflix-ai.is-open')).toBeVisible();
    await world.click();
    await expect(page.locator('.inflix-ai')).toHaveCount(0);
    await expect(page.locator('.ws-search')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'World sections' });
    await expect(nav.getByRole('button')).toHaveText(destinations);
    for (const name of [...destinations].reverse()) {
      await nav.getByRole('button', { name }).click();
      await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
      await expect(nav.locator('[aria-current]')).toBeInViewport({ ratio: 0.95 });
    }
    await expect(page.locator('.world-preview header')).toHaveCount(0);
    await page.locator('.room-dock [title="Chat"]').click();
    await expect(page.getByLabel('Message your room')).toBeVisible();
    await expect(world).toHaveAttribute('aria-pressed', String(width > 640));
    if (width > 640) await world.click();
    else {
      await world.click();
      await expect(page.getByLabel('Message your room')).toBeHidden();
      await page.keyboard.press('Escape');
    }
    await expect(page.locator('.world-panel')).toHaveCount(0);
    expect(
      await player!.evaluate(
        (el) => el === document.querySelector('.player-shell') && !el.hasAttribute('inert'),
      ),
    ).toBe(true);
    await expect(page).toHaveURL(url);
    await page.getByLabel('Open IZO').click();
    await expect(page.locator('.inflix-ai.is-open')).toBeVisible();
  });
}

test('World guest can cancel or sign in and return to the selected section', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { user: null } }));
  await page.route('**/api/auth/login', (route) => route.fulfill({ json: { ok: true, user } }));
  const url = await enterRoom(page);
  const identity = await page.evaluate(() => sessionStorage.getItem('inflix-identity'));
  await page.locator('.world-button').click();
  await page.locator('.world-nav').getByText('Requests').click();
  await page.getByRole('dialog', {name:'Login required'}).getByText('Sign in',{exact:true}).click();
  await page.getByRole('button', { name: /Back to INFLIX/ }).click();
  await expect(page.locator('.world-welcome')).toBeVisible();
  await page.locator('.world-nav').getByText('Connections').click();
  await page.getByRole('dialog', {name:'Login required'}).getByText('Sign in',{exact:true}).click();
  await page.locator('.auth-input[type=email]').fill(user.email);
  await page.locator('.auth-input[type=password]').fill('TestOnlyPass123!');
  await page.locator('.auth-submit').click();
  await expect(page.locator('.world-preview .ws')).toHaveAttribute('aria-label', 'Connections');
  await expect(page).toHaveURL(url);
  expect(await page.evaluate(() => sessionStorage.getItem('inflix-identity'))).toEqual(identity);
});

test('World and room controls fit narrow phones and landscape', async ({ page }) => {
  await enterRoom(page);
  await page.locator('.world-button').click();
  await expect(page.locator('.world-welcome')).toBeVisible();
  for (const [width, height] of [
    [280, 640],
    [320, 568],
    [390, 844],
    [844, 390],
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.world-button')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.room-dock')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.world-welcome')).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() => page.locator('.world-nav').evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
  }
});

test('World reverses its reveal and respects reduced motion', async ({ page }) => {
  await enterRoom(page);
  const globe = page.locator('.room-dock > .world-button');
  const panel = page.locator('.world-panel');
  await globe.click();
  await expect(panel).toHaveAttribute('data-expanded', '');
  await expect(panel.getByText('Never Watch Alone.')).toHaveCount(0);
  await panel.evaluate((el) => {
    const motion = el.getAnimations()[0];
    motion.pause();
    motion.currentTime = 160;
  });
  await expect(panel).toHaveCSS('clip-path', 'none');
  await expect(panel).toHaveCSS('opacity', '0.5');
  await page.screenshot({ path: test.info().outputPath('midpoint.png') });
  await panel.evaluate((el) => el.getAnimations()[0].play());
  await globe.click();
  await globe.click();
  await expect(panel).toHaveAttribute('data-expanded', '');
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await globe.click();
  await expect(panel).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await globe.click();
  await expect(panel).toBeVisible();
  expect(await panel.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
  await globe.click();
  await expect(panel).toHaveCount(0);
});

test('World layouts and mobile swipe keep all five destinations usable', async ({
  page,
  browserName,
}) => {
  const touch = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ok: true, user } }));
  const now = Date.now();
  const person = {
    name: 'Sam',
    country: 'IN',
    seen: now - 240000,
    bio: 'Late shows and long conversations.',
    languages: 'English, Japanese',
    preferences: 'After 10 pm',
    genres: 'Drama, Sci-Fi',
    favourites: 'Interstellar, Arrival',
  };
  const title = 'Demon Slayer';
  let delayOutgoing = false;
  await page.route('**/api/world', async (route) => {
    const { section, action, sent } = route.request().postDataJSON();
    if (sent && delayOutgoing) await new Promise(resolve => setTimeout(resolve, 900));
    if (action === 'posters') return route.fulfill({ json: {
      items: ['RRR', 'RRR 2'].map(title => ({ title, type: 'Movie', poster: '/test-' + title + '.jpg' }))
    }});
    const mine = section === 'My Posts';
    return route.fulfill({
      json: {
        now,
        people: { sam: person, [user.id]: { ...person, name: 'Alex' } },
        posts:
          mine || section === 'Discovery'
            ? [
                {
                  id: 'p',
                  poster: '/wallpapers/glacier.webp',
                  title,
                  owner: mine ? user.id : 'sam',
                  invitation: 'Anyone up for the first episode tonight?',
                  genre: 'Action',
                  language: 'Japanese with English subtitles',
                  preferred: '10 pm',
                  expires_at: now + 80000000,
                  pending: 0,
                  connected: 1,
                },
              ]
            : undefined,
        requests:
          section === 'Requests'
            ? [sent ?
               { id: 'out', title: 'Outgoing movie', owner: 'sam', sender: user.id, status: 'Accepted' } :
               { id: 'r', title, owner: user.id, sender: 'sam', status: 'Accepted' }]
            : undefined,
        connections:
          section === 'Connections'
            ? [
                {
                  id: 'r',
                  title,
                  partner: 'sam',
                  preview: 'Ready for the first episode?',
                  activity: now,
                  unread: 1,
                },
              ]
            : undefined,
      },
    });
  });
  await enterRoom(page);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator('.world-button').click();
    const panel = page.locator('.world-panel');
    await expect(panel.locator('.ws-search')).toBeVisible();
    await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    for (const name of destinations) {
      if (width === 1440 && name === 'Requests') {
        const tab = panel.getByRole('button', {name:'My Posts', exact:true});
        await tab.hover();
        await expect(tab.locator('svg')).toHaveCSS('color', 'rgb(255, 41, 72)');
        await expect(tab).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.07)');
        await page.mouse.move(0, 0);
      }
      if (width < 500 && name !== 'Discovery') {
        if (touch) {
          await touch.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: 230, y: 335 }],
          });
          for (const x of [200, 160, 120, 60])
            await touch.send('Input.dispatchTouchEvent', {
              type: 'touchMove',
              touchPoints: [{ x, y: 340 }],
            });
          await expect(panel.locator('.world-pages > .world-preview[inert]')).toHaveCount(1);
          const incoming = await panel.locator('.world-preview[inert]').elementHandle();
          await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await expect.poll(() => incoming?.evaluate(el => el.isConnected && !el.hasAttribute('inert'))).toBe(true);
        } else {
          await panel.dispatchEvent('touchstart', {
            touches: [{ identifier: 0, clientX: 230, clientY: 300 }],
          });
          await panel.dispatchEvent('touchend', {
            changedTouches: [{ identifier: 0, clientX: 60, clientY: 320 }],
          });
        }
      } else await panel.getByRole('button', { name, exact: true }).click();
      await expect(panel.locator('.world-preview:not([inert]) .ws')).toHaveAttribute(
        'aria-label',
        name,
      );
      await expect(panel.locator('.ws article,.ws-profile')).toBeVisible();
      expect(
        await panel.locator('.ws').evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      if (name === 'My Posts')
        expect((await panel.locator('.ws-create').boundingBox())!.width).toBeGreaterThan(90);
      if (name === 'Discovery') {
        await panel.getByRole('button', { name: 'View poster for ' + title }).click();
        await expect(panel.locator('figcaption')).toHaveText(title);
        const viewer = panel.locator('.ws-viewer');
        await expect(viewer).toBeInViewport({ratio: 1});
        await page.screenshot({path:test.info().outputPath(width + '-Poster.png'), animations:'disabled'});
        await page.goBack();
        await expect(panel.locator('.ws-viewer')).toHaveCount(0);
        await expect(panel.locator('.ws-discovery')).toBeVisible();
      }
      if (name === 'Requests') {
        delayOutgoing = true;
        await panel.getByText('Outgoing', {exact:true}).click();
        await expect(panel.getByText('No outgoing requests')).toHaveCount(0);
        await expect(panel.getByText('Outgoing movie')).toBeVisible({timeout:500});
        delayOutgoing = false;
        await panel.getByText('Incoming', {exact:true}).click();
        if (width < 500) {
          await panel.getByLabel('View profile of Sam').click();
          const profile = panel.locator('.ws-profile');
          await profile.dispatchEvent('touchstart', { touches: [{identifier:0,clientX:40,clientY:320}] });
          await profile.dispatchEvent('touchend', { changedTouches: [{identifier:0,clientX:190,clientY:325}] });
          await expect(panel.locator('.ws-request')).toBeVisible();
        }
      }
      if (name === 'My Posts') {
        await panel.locator('.ws-create').click();
        await page.screenshot({
          path: test.info().outputPath(width + '-Create.png'),
          animations: 'disabled',
        });
        await panel.getByRole('button', { name: 'Video or live stream' }).click();
        const platform = panel.getByLabel('Platform');
        await expect(platform).toHaveValue('');
        await expect(platform).toHaveAttribute('placeholder', 'YouTube');
        await panel.getByLabel('Choose a service').selectOption('Twitch');
        await expect(platform).toHaveValue('Twitch');
        await platform.fill('Local file');
        await expect(panel.getByLabel('Choose cover')).toBeAttached();
        await panel.getByRole('button', { name: 'Movie or series' }).click();
        await expect(panel.getByLabel('Genre')).toHaveValue('');
        await panel.getByLabel('Movie or series').fill('RRR');
        await panel.locator('.ws-matches button').first().click();
        await expect(panel.locator('.ws-matches')).toHaveCount(0);
        await expect(panel.locator('img.ws-blank')).toHaveAttribute('src', '/test-RRR.jpg');
        await panel.getByRole('button',{name:'Remove cover',exact:true}).click();
        await expect(panel.locator('.ws-matches button')).toHaveCount(2);
        await expect(panel.locator('input[name=poster]')).toHaveValue('');
        await panel.getByLabel('Movie or series').fill('RRR 2');
        await expect(panel.locator('.ws-matches button')).toHaveCount(2);
        await expect(panel.locator('textarea[name=invitation]')).toHaveAttribute('maxlength','200');
        await panel.locator('textarea[name=invitation]').fill('a'.repeat(200));
        await expect(panel.locator('.ws-invitation small')).toHaveText('0 left');
        await panel.getByText('Cancel', { exact: true }).click();
      }
      if (width !== 320)
        await page.screenshot({
          path: test.info().outputPath(width + '-' + name.replaceAll(' ', '') + '.png'),
          animations: 'disabled',
        });
    }
    await panel.getByText('Edit profile').click();
    await panel.getByLabel('World display name').focus();
    await page.screenshot({ path: test.info().outputPath(width + '-Editor.png') });
    await panel.getByRole('switch').click();
    expect(await panel.locator('.ws').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.locator('.world-button').click();
    await expect(panel).toHaveCount(0);
  }
});

test('IZO animates each mobile opening and closing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterRoom(page);
  await page.evaluate(() => {
    document.addEventListener('transitionrun', (event) => {
      const el = event.target as HTMLElement;
      if (el.matches('.inflix-ai-mobile') && event.propertyName === 'clip-path')
        el.dataset.motion = el.classList.contains('is-open') ? 'opening' : 'closing';
    });
  });
  const panel = page.locator('.inflix-ai-mobile');
  for (let i = 0; i < 3; i++) {
    await page.getByLabel('Open IZO').click();
    await expect(panel).toHaveAttribute('data-motion', 'opening');
    await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await page.getByLabel('Close IZO').click();
    await expect(panel).toHaveAttribute('data-motion', 'closing');
    await expect(panel).toHaveCount(0);
  }
});

test('phone Back dismisses the active surface before asking to leave', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const url = await enterRoom(page);
  const leave = page.locator('.leave-room-modal');
  for (const [button, surface] of [
    [page.locator('.room-dock [title="Chat"]'), page.getByLabel('Message your room')],
    [page.locator('.world-button'), page.locator('.world-panel')],
    [page.getByLabel('Open IZO'), page.locator('.inflix-ai.is-open')],
    [page.getByRole('button', { name: 'Upload file' }), page.getByRole('tab', { name: 'Local file', selected: true })],
  ] as const) {
    await button.click();
    await expect(surface).toBeVisible();
    await page.goBack();
    await expect(surface).toBeHidden();
    await expect(leave).toBeHidden();
    await expect(page).toHaveURL(url);
  }
  await page.goBack();
  await expect(leave).toBeVisible();
  await page.goBack();
  await expect(leave).toBeHidden();
  await expect(page).toHaveURL(url);
});

test('returning to a silent connection restores the room without waiting for heartbeat expiry', async ({ page }) => {
  let connections = 0;
  let drop = false;
  let upgraded = false;
  await page.routeWebSocket(/\/(socket\.io|api\/socket)\//, client => {
    const server = client.connectToServer();
    const index = ++connections;
    client.onMessage(message => {
      if (message === '5' || String(message).startsWith('42')) upgraded = true;
      server.send(message);
    });
    server.onMessage(message => {
      if (!drop || index > 1) client.send(message);
    });
  });
  const url = await enterRoom(page);
  await expect.poll(() => upgraded).toBe(true);
  drop = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => connections, { timeout: 4500 }).toBe(2);
  await expect(page.getByText('1 online', { exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole('button', { name: 'Room settings' })).toBeVisible();
});

test('World keeps cached posts through rate limits and avoids duplicate tab activity', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user } }));
  let presence = 0, views = 0;
  await page.route('**/api/world', route => {
    const { action, section } = route.request().postDataJSON();
    if (action === 'heartbeat') presence++;
    if (action === 'view' && section === 'Discovery' && ++views === 2)
      return route.fulfill({ status: 429, headers: { 'Retry-After': '1' }, json: { error: 'Please pause for a moment.' } });
    return route.fulfill({ json: { people: {}, posts: section === 'Discovery' ? [] : undefined, now: Date.now() } });
  });
  await enterRoom(page);
  await page.locator('.world-button').click();
  await expect.poll(() => views).toBe(1);
  const nav = page.getByRole('navigation', { name: 'World sections' });
  await nav.getByRole('button', { name: 'Requests' }).click();
  await nav.getByRole('button', { name: 'Discovery' }).click();
  await expect.poll(() => views).toBe(2);
  await expect(page.getByText('No invitations here yet')).toBeVisible();
  await expect(page.getByText(/Please pause/)).toHaveCount(0);
  await expect.poll(() => views).toBe(3);
  expect(presence).toBe(1);
});

test('World opens immediately in Discovery when signed in', async ({page}) => {
  await page.route('**/api/auth/me', route => route.fulfill({json:{ok:true,user}}));
  await enterRoom(page);
  await page.locator('.world-button').click();
  await expect(page.locator('.world-welcome')).toHaveCount(0);
  await expect(page.locator('.ws-search')).toBeVisible();
});

test('World room loader cycles during disconnection and respects reduced motion', async ({ page }) => {
  await enterRoom(page);
  const original = await page.locator('.player-shell').elementHandle();
  await page.context().setOffline(true);
  const reel = page.locator('.load-dialog .load-strip');
  await expect(reel).toBeVisible();
  await expect(reel.locator('svg').first()).toHaveCSS('color', 'rgb(240, 24, 53)');
  const sample = () => reel.evaluate(el => getComputedStyle(el).transform);
  const start = await sample();
  await expect.poll(sample).not.toBe(start);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(reel).toHaveCSS('animation-name', 'none');
  await page.context().setOffline(false);
  await expect(reel).toHaveCount(0);
  expect(await original!.evaluate(el => el.isConnected)).toBe(true);
});

test('World pending views show shaped placeholders and keep navigation available', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user } }));
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/world', async route => {
    const { section, action, id } = route.request().postDataJSON();
    if (action === 'view' && (section !== 'Connections' || id)) await held;
    await route.fulfill({ json: {
      now: Date.now(), people: { sam: { name: 'Sam', country: 'IN' } },
      connections: [{ id: 'c', partner: 'sam', title: 'Movie' }], messages: [],
    }});
  });
  await enterRoom(page);
  await page.locator('.world-button').click();
  const panel = page.locator('.world-panel');
  const nav = panel.locator('.world-nav');
  await expect(panel.locator('.ph-post')).toBeVisible();
  await expect(panel.locator('.ph-art').first()).toHaveCSS('animation-name', 'placeholder-sweep');
  await expect(panel.locator('.inflix-load')).toHaveCount(0);
  await panel.locator('.ph-post').screenshot({path: test.info().outputPath('discovery-loading.png')});
  await nav.getByText('My Posts').click();
  await expect(panel.locator('.ph-mine')).toBeVisible();
  await expect(panel.locator('.ws-create')).toBeEnabled();
  await nav.getByText('Requests').click();
  await expect(panel.getByLabel('Loading incoming requests…')).toBeVisible();
  await panel.getByText('Outgoing', { exact: true }).click();
  await expect(panel.getByLabel('Loading outgoing requests…')).toBeVisible();
  await nav.getByText('My Profile').click();
  await expect(panel.locator('.ph-profile')).toBeVisible();
  await nav.getByText('Connections').click();
  await panel.getByLabel('Open chat with Sam').click();
  await expect(panel.locator('.ph-chat')).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(panel.locator('.ph-chat i').first()).toHaveCSS('animation-name', 'none');
  release();
  await expect(panel.locator('.ph-chat')).toHaveCount(0);
});

test('World reopens with posts through a failed refresh and updates on reconnect', async ({
  page,
}) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { user } }));
  let views = 0;
  await page.route('**/api/world', (route) => {
    const { action, section } = route.request().postDataJSON();
    if (action !== 'view' || section !== 'Discovery')
      return route.fulfill({ json: { people: {}, now: Date.now() } });
    if (++views === 2) return route.abort('failed');
    return route.fulfill({
      json: {
        people: { sam: { name: 'Sam' } },
        now: Date.now(),
        posts: [
          {
            id: 'a',
            title: views === 1 ? 'First film' : 'Second film',
            owner: 'sam',
            invitation: 'Join tonight',
            expires_at: Date.now() + 3600000,
          },
        ],
      },
    });
  });
  await enterRoom(page);
  await expect(page.locator('.dock-button[title="Chat"] .lucide-messages-square')).toBeVisible();
  const toggle = page.locator('.world-button');
  await toggle.click();
  const nav = page.getByRole('navigation', { name: 'World sections' });
  for (const [name, icon] of [
    ['Discovery', 'discovery-globe'],
    ['Requests', 'user-round-plus'],
    ['Connections', 'messages-square'],
    ['My Posts', 'post-note'],
  ]) {
    await expect(nav.getByRole('button', { name }).locator(icon === 'discovery-globe' ? '.discovery-globe' : '.lucide-' + icon)).toBeVisible();
  }
  await expect(page.getByText('First film')).toBeVisible();
  await toggle.click();
  await expect(nav).toHaveCount(0);
  await toggle.click();
  await expect(page.getByText('First film')).toBeVisible();
  await expect(page.locator('.ph-post')).toHaveCount(0);
  await expect(page.locator('.ws [role=alert]')).toBeVisible();
  await expect(page.getByText('First film')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Second film')).toBeVisible();
  await expect(page.locator('.ws [role=alert]')).toHaveCount(0);
});

test('World shares an unfinished Discovery read across a quick reopen', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { user } }));
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let views = 0;
  await page.route('**/api/world', async (route) => {
    const { action, section } = route.request().postDataJSON();
    if (action === 'view' && section === 'Discovery') {
      views++;
      await held;
    }
    await route.fulfill({ json: { people: {}, posts: [], now: Date.now() } });
  });
  await enterRoom(page);
  const toggle = page.locator('.world-button');
  await toggle.click();
  await expect.poll(() => views).toBe(1);
  await toggle.click();
  await expect(page.locator('.ws')).toHaveCount(0);
  await toggle.click();
  await expect(page.locator('.ph-post')).toBeVisible();
  release();
  await expect(page.getByText('No invitations here yet')).toBeVisible();
  expect(views).toBe(1);
});

test('Connections keeps the composer above a panned mobile keyboard', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/auth/me',route=>route.fulfill({json:{user}}));
  await page.route('**/api/world',route=>route.fulfill({json:{
    now:Date.now(),people:{sam:{name:'Sam',country:'IN'}},
    connections:[{id:'c',partner:'sam',title:'Movie'}],messages:[{
      id:'m',body:'Ready?',sender:'sam',connection:'c',created_at:Date.now(),expires_at:Date.now()+60000
    }]
  }}));
  await enterRoom(page);
  await page.locator('.world-button').click();
  await page.locator('.world-nav').getByLabel('Connections').click();
  await page.getByLabel('Open chat with Sam').click();
  const input=page.getByLabel('Private message');
  await input.fill('Still typing');
  for(const [width,height,visible,offset] of [[390,844,445,0],[390,844,410,62],[844,390,175,0],[844,390,194,32]]) {
    await page.setViewportSize({width,height});
    await input.focus();
    await page.evaluate(({visible,offset})=>{
      Object.defineProperties(visualViewport,{height:{configurable:true,value:visible},offsetTop:{configurable:true,value:offset}});
      visualViewport!.dispatchEvent(new Event('resize'));
    },{visible,offset});
    const form=page.locator('.ws-compose');
    await expect.poll(async()=>Math.abs((await form.evaluate(el=>el.getBoundingClientRect().bottom))-visible-offset+9)).toBeLessThan(4);
    await expect(input).toHaveValue('Still typing');
    await expect(page.locator('.room-dock')).toBeHidden();
    await page.screenshot({path:test.info().outputPath('keyboard-'+visible+'.png')});
  }
  await page.evaluate(()=>{
    Reflect.deleteProperty(visualViewport!,'height');
    Reflect.deleteProperty(visualViewport!,'offsetTop');
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.room-dock')).toBeVisible();
});

for (const width of [375, 1440]) {
  test('Discovery search collapses and reopens at ' + width, async ({page}) => {
    await page.setViewportSize({ width, height: 812 });
    await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user } }));
    await page.route('**/api/world', route => route.fulfill({ json: {
      people: { sam: { name: 'Sam' } }, now: Date.now(),
      posts: Array.from({ length: 15 }, (_, i) => ({
        id: String(i), owner: 'sam', title: 'Movie ' + i, invitation: 'Watch together?',
        genre: 'Drama', language: 'English', preferred: 'Tonight', expires_at: Date.now() + 600000,
      })),
    }}));
    await enterRoom(page);
    const shortcuts = page.getByRole('button', { name: 'Open shortcuts' });
    await expect(shortcuts).toBeInViewport({ ratio: 0.99 });
    await shortcuts.click();
    const drawer = page.getByRole('dialog', { name: 'Room shortcuts' });
    await drawer.getByRole('button', { name: 'Connect' }).click();
    await expect(drawer).toBeHidden();
    const feed = page.getByRole('region', { name: 'Discovery' });
    await expect(feed.getByText('Movie 0', { exact: true }).first()).toBeVisible();
    await feed.evaluate(el => { el.scrollTop = 180; });
    await expect(page.locator('.ws-search')).toBeHidden();
    await expect(feed).toHaveClass(/ws-scrolled/);
    const nav = page.locator('.world-inner .world-nav');
    expect((await feed.boundingBox())!.y).toBeLessThan((await nav.boundingBox())!.y + 5);
    expect(await feed.evaluate(el => getComputedStyle(el).maskImage)).toContain('linear-gradient');
    await feed.evaluate(el => { el.scrollTop = 0; });
    await expect(page.locator('.ws-search')).toBeHidden();
    const toggle = page.getByRole('button', { name: 'Open search', exact: true });
    await expect(toggle).toBeInViewport({ratio: 0.95});
    await toggle.click();
    await expect(page.getByLabel('Search movies and series')).toBeFocused();
    await expect(page.locator('.ws-search')).toBeVisible();
    await shortcuts.click();
    await drawer.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => {}));
    if (width === 375) await page.setViewportSize({ width: 320, height: 720 });
    expect(await drawer.locator('[data-brand]').evaluateAll(items =>
      items.every(item => item.scrollWidth <= item.clientWidth))).toBe(true);
    if (width === 375) await page.setViewportSize({ width, height: 812 });
    await expect(drawer.getByRole('button', {name:'Close shortcuts'})).toHaveCount(0);
    if (width < 640) await page.mouse.click(width - 8, 320);
    else await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(feed).toBeVisible();
    await shortcuts.click();
    await drawer.getByRole('button', { name: 'YouTube' }).click();
    await expect(page.locator('.world-panel')).toBeHidden();
    await expect(page.getByRole('button', {name:'Search YouTube'})).toBeVisible();
    expect(await page.locator('.yt-tabs:visible [data-brand]').evaluateAll(items => items.map(item => item.getAttribute('data-brand'))))
      .toEqual(['YouTube', 'Dailymotion', 'Twitch']);
    await page.getByRole('button', {name:'More services'}).click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
  });
}

test.describe('Phone input sizing', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('phone room and World post fields fit without focus zoom', async ({ page }) => {
    await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user } }));
    await page.route('**/api/world', route => route.fulfill({ json: { people: {}, now: Date.now(), posts: [] } }));
    await page.setViewportSize({ width: 390, height: 844 });
    await enterRoom(page);
    const checkField = async (field: ReturnType<Page['locator']>) => {
      await field.focus();
      expect(await field.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
      expect(await page.evaluate(() => visualViewport?.scale)).toBeCloseTo(1);
    };
    await page.locator('.add-source').click();
    await page.getByRole('tab', { name: 'Paste a link' }).click();
    await checkField(page.getByLabel('Media link'));
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.locator('.room-dock [title="Chat"]').click();
    await checkField(page.getByLabel('Message your room'));
    await page.locator('.world-button').click();
    await checkField(page.getByLabel('Search movies and series'));
    await page.locator('.world-nav').getByRole('button', {name: 'My Posts'}).click();
    await page.locator('.ws-create').click();
    const fields = page.locator('.ws-form :is(input:not([type=file],[type=checkbox]),select,textarea):visible');
    await expect(fields.first()).toBeVisible();
    for (const width of [375, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await fields.first().focus();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect(await fields.evaluateAll(nodes => nodes.map(el => parseFloat(getComputedStyle(el).fontSize)).filter(n => n < 16))).toEqual([]);
    }
  });
});

test('Phone swipes switch media sources and post types', async ({page, browserName}) => {
  test.skip(browserName !== 'chromium');
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user } }));
  await page.route('**/api/world', route => route.fulfill({ json: { people: {}, now: Date.now(), posts: [] } }));
  await enterRoom(page);
  const touch = await page.context().newCDPSession(page);
  async function swipe(selector: string, left: boolean) {
    const el = page.locator(selector);
    await expect(el).toBeVisible();
    await el.evaluate(node => Promise.all(node.getAnimations({subtree:true}).map(a => a.finished)));
    const box = (await el.boundingBox())!;
    const y = box.y + box.height/2;
    const dx = box.width * (left ? .3 : -.3);
    for (const [type, x] of [['touchStart', box.x + box.width/2 + dx], ['touchMove', box.x + box.width/2 - dx]] as const)
      await touch.send('Input.dispatchTouchEvent', {type,touchPoints:[{x,y}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  await page.locator('.add-source').click();
  await swipe('.media-sources .entry-tabs', true);
  await expect(page.getByLabel('Media link')).toBeVisible();
  await swipe('.media-sources .entry-tabs', false);
  await expect(page.getByRole('tab',{name:'Local file'})).toHaveAttribute('aria-selected','true');
  await page.keyboard.press('Escape');
  await page.locator('.world-button').click();
  await page.locator('.world-nav').getByRole('button',{name:'My Posts'}).click();
  await page.locator('.ws-create').click();
  await swipe('.ws-kinds',true);
  await expect(page.getByLabel('Video, creator or topic')).toBeVisible();
  await swipe('.ws-kinds',false);
  await expect(page.getByLabel('Movie or series')).toBeVisible();
});
