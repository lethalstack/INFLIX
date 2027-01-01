import { expect, test } from '@playwright/test';
import { ensureAuthSchema, getAuthDb, closeAuthDb } from '../../backend/src/database/db.js';
import { createSession } from '../../backend/src/auth/services/sessions.js';
import { randomUUID } from 'node:crypto';

async function setup(browser: import('@playwright/test').Browser, baseURL: string | undefined) {
  test.skip(
    !process.env.TURSO_DATABASE_URL?.startsWith('file:') || process.env.WORLD_TEST_DB !== '1',
    'Requires isolated local test database',
  );
  test.setTimeout(90000);
  await ensureAuthSchema();
  async function viewer(name: string, width: number) {
    const id = randomUUID();
    await getAuthDb().execute({
      sql: 'INSERT INTO auth_users(id,email,display_name,email_verified_at,created_at,updated_at) VALUES(?,?,?,1,1,1)',
      args: [id, id + '@example.test', name],
    });
    const { token } = await createSession({ userId: id });
    const page = await browser.newPage({ hasTouch: width < 500, viewport: { width, height: 844 } });
    await page.context().addCookies([{ name: 'inflix_session', value: token, url: baseURL! }]);
    await page.goto('/');
    await page.getByRole('main').getByRole('button', { name: 'Let’s hang out', exact: true }).click();
    await page.getByLabel('Your name').fill(name);
    await page.getByRole('button', { name: 'Create my room' }).click();
    const button = (name: string) =>
      page.locator('.world-panel').getByRole('button', { name, exact: true });
    return { page, button };
  }
  const a = await viewer('Alex', 1440);
  const b = await viewer('Sam', 390);
  // Finish both test DB inserts before the server starts recording World presence.
  await a.page.locator('.world-button').click();
  await b.page.locator('.world-button').click();
  return { a, b };
}

test('Video invitations share covers and receive interest', async ({browser, baseURL}) => {
  test.skip(!process.env.WORLD_LIVE_POSTERS, 'Uses live video searches');
  const {a, b} = await setup(browser, baseURL);
  for (const viewer of [a, b]) viewer.page.on('dialog', dialog => dialog.accept());
  await a.button('My Posts').click();
  for (const [platform, topic] of [['YouTube', 'speed live'], ['Dailymotion', 'space facts']]) {
    await a.button('Create post').click();
    await a.button('Video or live stream').click();
    await a.page.getByLabel('Platform').fill(platform);
    await a.page.getByLabel('Video, creator or topic').fill(topic);
    const first = a.page.locator('.ws-matches button').first();
    await first.click({timeout: 18000});
    const cover = await a.page.locator('input[name=poster]').inputValue();
    expect(cover).toMatch(/^https:/);
    await a.page.getByLabel('Language', {exact:true}).fill('English');
    await a.page.getByLabel('Invitation ·').fill('Who wants to watch together?');
    await a.button('Publish').click();
    await expect(a.page.locator('.ws-card').filter({hasText:topic})).toBeVisible();
    const card = b.page.locator('.ws-discovery').filter({hasText:topic});
    await expect(card).toContainText(platform);
    const image = card.locator('img.ws-poster');
    await expect(image).toHaveAttribute('src', cover);
    await image.evaluate((img: HTMLImageElement) => img.decode());
    await card.getByRole('button', {name:"I'm Interested"}).tap();
    await expect(card.getByText('Requested')).toBeVisible();
  }
  await a.button('Requests').click();
  await expect(a.button('Accept')).toHaveCount(2);
  await closeAuthDb();
});

test('World private watch invitation across desktop and phone', async ({ browser, baseURL }) => {
  const { a, b } = await setup(browser, baseURL);
  if (process.env.WORLD_LIVE_POSTERS) {
    await b.button('My Posts').click();
    await b.button('Create post').click();
    await b.page.getByLabel('Movie or series').fill('Breaking Bad');
    await expect(b.page.locator('.ws-matches [aria-pressed=true]')).toContainText('Series');
    await expect
      .poll(() =>
        b.page
          .locator('.ws-matches [aria-pressed=true] img')
          .evaluate((e: HTMLImageElement) => e.naturalWidth),
      )
      .toBeGreaterThan(0);
    await b.page.screenshot({ path: test.info().outputPath('series.png') });
  }
  await b.button('Discovery').click();
  await expect(b.page.getByText('No invitations here yet')).toBeVisible();
  await a.button('My Posts').click();
  await a.button('Create post').click();
  await a.page.getByLabel('Movie or series').fill('Interstellar');
  if (process.env.WORLD_LIVE_POSTERS) {
    await expect(a.page.locator('.ws-matches [aria-pressed=true]')).toContainText('Movie');
    await a.page.screenshot({ path: test.info().outputPath('movie.png') });
  }
  await a.page.getByLabel('Genre', { exact: true }).fill('Sci-Fi');
  await a.page.getByLabel('Language', { exact: true }).fill('English');
  await a.page.getByLabel('Invitation ·').fill('Anyone up for a movie tonight? '.repeat(5));
  await expect(a.page.locator('.ws-form input[name="terms"]')).toHaveCount(0);
  a.page.once('dialog',async dialog=>{expect(dialog.message()).toContain('Terms of Service'); await dialog.accept()});
  await a.button('Publish').click();
  await expect(a.page.locator('.ws-card')).toBeVisible();
  await expect(b.button("I'm Interested").first()).toBeVisible({ timeout: 2000 });
  await expect(b.button('Report post')).toHaveCount(0);
  await b.button('Post options').first().click();
  await expect(b.button('Ignore post')).toBeVisible();
  await expect(b.button('Report post')).toHaveCSS('color', 'rgb(255, 113, 131)');
  await expect(b.button('Cancel')).toHaveCSS('background-color', 'rgb(38, 39, 48)');
  await b.button('Report post').click();
  await expect(b.page.getByLabel('Report reason')).toBeVisible();
  await b.button('Cancel').click();
  if (process.env.WORLD_LIVE_POSTERS)
    await expect
      .poll(() => b.page.locator('img.ws-poster').evaluate((e: HTMLImageElement) => e.naturalWidth))
      .toBeGreaterThan(0);
  await a.button('Requests').click();
  await expect(a.page.getByText('No incoming requests')).toBeVisible();
  const search = b.page.getByRole('searchbox', { name: 'Search movies and series' });
  await search.fill('Fight Club');
  await expect(b.page.getByText('No matching titles')).toBeVisible();
  await search.fill('STELLAR');
  await expect(b.page.locator('.ws-discovery')).toBeVisible();
  await b.page.screenshot({ path: test.info().outputPath('phone.png') });
  await b.page.locator('.ws-person strong').click();
  await expect(b.page.locator('.ws-profile')).toHaveCount(0);
  await b.button('See more').click();
  await b.button('See less').click();
  await b.button("I'm Interested").first().click();
  await expect(b.button('Requested')).toBeVisible();
  await expect(a.button('Accept')).toBeVisible({ timeout: 2000 });
  await expect(a.button('Decline')).toHaveCSS('color', 'rgb(255, 113, 131)');
  await b.button('Requests').click();
  await expect(a.button('Requests').locator('.world-unread')).toHaveText('1');
  await expect(a.button('Incoming').locator('.world-unread')).toHaveText('1');
  await expect(b.button('Outgoing').locator('.world-unread')).toHaveText('1');
  await expect(b.button('Outgoing').locator('.world-unread')).toHaveCSS('color', 'rgb(8, 8, 10)');
  await expect(b.button('Requests').locator('.world-unread')).toHaveCount(0);
  await b.page.screenshot({ path: test.info().outputPath('requests-phone.png') });
  await b.button('Outgoing').click();
  await expect(b.button('Cancel')).toHaveCSS('color', 'rgb(255, 113, 131)');
  await b.button('Clear all').click();
  const clear = b.page.getByRole('dialog', { name: 'Clear requests' });
  await expect(clear.getByRole('button', { name: 'Outgoing' })).toHaveAttribute('aria-pressed', 'true');
  await clear.getByRole('button', { name: 'Both' }).click();
  await expect(clear.locator('[aria-pressed=true]')).toHaveCount(1);
  await expect(clear).toBeInViewport({ ratio: 1 });
  await expect(clear.getByRole('button', { name: 'Clear requests' })).toBeInViewport({ ratio: 1 });
  await clear.screenshot({ path: test.info().outputPath('clear-phone.png') });
  await clear.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(b.button('Cancel')).toBeVisible();
  await b.button('Connections').click();
  await expect(b.page.getByText('No connections yet')).toBeVisible();
  await a.button('Accept').click();
  await expect(a.button('Requests').locator('.world-unread')).toHaveCount(0);
  await expect(a.page.getByText('Approved', { exact: true })).toBeVisible();
  await expect(b.button('Open chat with Alex')).toBeVisible({ timeout: 2000 });
  await a.button('Clear all').click();
  await expect(a.page.getByRole('dialog').getByRole('button', { name: 'Incoming' })).toHaveAttribute('aria-pressed', 'true');
  await a.page.getByRole('dialog').getByRole('button',{name:'Clear requests'}).click();
  await expect(a.page.getByText('No incoming requests')).toBeVisible();
  await a.button('Connections').click();
  await expect(a.button('Open chat with Sam')).toBeVisible();
  await b.button('Open chat with Alex').click();
  const composer = b.page.getByLabel('Private message');
  const top = await b.page.locator('.world-panel').evaluate(el => el.getBoundingClientRect().top);
  await composer.focus();
  await b.page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 460 });
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(b.page.locator('.room-dock')).toBeHidden();
  await expect.poll(() => composer.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(460);
  expect(await b.page.locator('.world-panel').evaluate(el => el.getBoundingClientRect().top)).toBe(top);
  await b.page.screenshot({path: test.info().outputPath('keyboard.png'), animations: 'disabled'});
  await b.page.evaluate(() => {
    Reflect.deleteProperty(visualViewport!, 'height');
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(b.page.locator('.room-dock')).toBeVisible();
  await a.page.locator('.world-button').click();
  await expect(a.page.locator('.world-panel')).toHaveCount(0);
  const badge = a.page.locator('.world-button .world-unread');
  await composer.fill('Hello');
  b.page.once('dialog',async dialog=>{expect(dialog.message()).toContain('Terms of Service'); await dialog.accept()});
  await b.button('Send message').click();
  await expect(badge).toHaveText('1');
  await composer.fill('Ready!');
  await b.button('Choose emoji').click();
  await b.button('🍿').click();
  await expect(b.page.getByLabel('Private message')).toHaveValue('Ready!🍿');
  await b.button('Send message').click();
  await expect(badge).toHaveText('2');
  await expect(b.page.locator('.world-button .world-unread')).toHaveCount(0);
  await a.page.locator('.world-button').click();
  const connectionsBadge = a.button('Connections').locator('.world-unread');
  await expect(connectionsBadge).toHaveText('2');
  await a.button('Connections').click();
  await expect(a.page.locator('.ws-chat-link .world-unread')).toHaveText('2');
  await a.page.setViewportSize({ width: 360, height: 740 });
  for (const count of [badge, connectionsBadge, a.page.locator('.ws-chat-link .world-unread')])
    await expect(count).toBeInViewport({ ratio: 1 });
  await a.page.screenshot({ path: test.info().outputPath('badges.png'), animations: 'disabled' });
  await a.page.setViewportSize({ width: 1440, height: 844 });
  await expect(a.button('Open chat with Sam, unread')).toBeVisible();
  await a.page.locator('.ws-conversation').hover();
  await expect(a.page.locator('.ws-conversation')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(a.page.locator('.ws-chat-link')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await a.page.screenshot({ path: test.info().outputPath('hover.png') });
  await a.page.getByText('Sam', { exact: true }).click();
  await expect(a.page.locator('.ws-log').getByText('Ready!')).toBeVisible({ timeout: 2000 });
  await expect(badge).toHaveCount(0);
  await expect(connectionsBadge).toHaveCount(0);
  await expect(a.page.locator('.ws-list time')).toBeHidden();
  await expect(a.page.locator('.ws-list')).toContainText('Ready!🍿');
  await expect(b.page.locator('.ws-list')).toBeHidden();
  await a.page.getByLabel('Private message').fill('Great, see you at 9!');
  await a.button('Send message').click();
  await expect(b.page.locator('.ws-log')).toContainText('Great, see you at 9!');
  await expect(a.page.locator('.ws-list')).toContainText('You · Great, see you at 9!');
  await expect(badge).toHaveCount(0);
  await expect(connectionsBadge).toHaveCount(0);
  await a.page.screenshot({ path: test.info().outputPath('split.png'), animations: 'disabled' });
  await b.page.screenshot({ path: test.info().outputPath('chat.png'), animations: 'disabled' });
  await expect(b.button('Back to conversations')).toHaveCount(0);
  await expect(b.button('Back to connections')).toBeHidden();
  await expect(b.page.locator('.ws-log button')).toHaveCount(0);
  const bubble = b.page.locator('.ws-log .reactable-message').last();
  await bubble.dispatchEvent('contextmenu');
  await expect(b.page.getByText('Report this message?')).toHaveCount(0);
  await bubble.tap();
  await bubble.tap();
  await b.page.getByRole('dialog').getByText('😂').click();
  await expect(a.page.locator('.message-reaction-count')).toContainText('😂');
  await b.button('Chat options').click();
  await expect(b.page.getByRole('dialog').getByRole('button')).toHaveText(['Clear chat','Cancel']);
  await b.button('Cancel').click();
  await a.button('Connections').click();
  await expect(a.page.locator('.ws-chat-link .world-unread')).toHaveCount(0);
  await expect(a.page.locator('.ws-list')).toBeVisible();
  await a.page.getByText('Sam', { exact: true }).click();
  await b.page.locator('.ws-thread .ws-person button').click();
  await b.button('Close profile').click();
  const log = b.page.locator('.ws-log');
  await log.dispatchEvent('touchstart', { touches: [{ identifier: 0, clientX: 40, clientY: 300 }] });
  await log.dispatchEvent('touchmove', { touches: [{ identifier: 0, clientX: 160, clientY: 304 }] });
  await expect(b.page.locator('.ws-inbox')).toHaveAttribute('data-dragging', 'true');
  await log.dispatchEvent('touchend', {
    changedTouches: [{ identifier: 0, clientX: 240, clientY: 310 }],
  });
  await expect(b.page.locator('.ws-list')).toBeVisible();
  await expect(b.page.locator('.ws-list')).toContainText('Great, see you at 9!');
  await b.button('Open chat with Alex').click();
  await a.page.locator('.ws-thread .ws-person button').click();
  await expect(a.page.locator('.ws-list')).toBeHidden();
  await expect(a.page.locator('.ws-partner .ws-profile')).toBeVisible();
  await expect(a.button('Start watching together')).toHaveCount(0);
  await expect(a.button('Report user')).toHaveCount(0);
  for (const action of ['Report user', 'Block user', 'Remove friend']) {
    await a.button('Profile options').click();
    if (action !== 'Remove friend') await expect(a.button(action)).toHaveCSS('color', 'rgb(255, 113, 131)');
    await expect(a.button('Cancel')).toHaveCSS('background-color', 'rgb(38, 39, 48)');
    await a.button(action).click();
    await expect(a.page.getByRole('dialog', { name: action })).toBeVisible();
    await a.button('Cancel').click();
  }
  await a.button('Close profile').click();
  await a.button('Chat options').click();
  await a.button('Clear chat').click();
  await expect(a.page.locator('.ws-log .reactable-message')).toHaveCount(0);
  await expect(b.page.locator('.ws-log')).toContainText('Great, see you at 9!');
  await a.page.screenshot({ path: test.info().outputPath('desktop.png') });
  await a.button('Connections').click();
  await expect(a.button('Remove')).toHaveCount(0);
  await expect(a.button('Open chat with Sam')).toBeVisible();
  const launch = await browser.newPage({ viewport: {width:390,height:844} });
  await launch.context().addCookies(await b.page.context().cookies());
  await launch.goto('/#alert-requests');
  await expect(launch.getByRole('button',{name:'Incoming',exact:true})).toBeVisible();
  await launch.goto('/#alert-direct');
  await launch.reload();
  await expect(launch.getByRole('button', {name:'Open chat with Alex'})).toBeVisible();
  await launch.getByRole('button', {name:/Back to INFLIX/}).click();
  await expect(launch.locator('.world-panel')).toHaveCount(0);
  await launch.close();
  await a.button('View profile of Sam').click();
  await a.button('Profile options').click();
  await a.button('Remove friend').click();
  await expect(a.button('Remove friend')).toHaveCSS('background-color', 'rgb(255, 41, 72)');
  await a.button('Remove friend').click();
  await expect(b.page.getByText('No connections yet')).toBeVisible({ timeout: 2000 });
  await b.button('My Profile').click();
  await expect(b.page.locator('.email-panel')).toHaveCount(0);
  await expect(b.page.getByText('Email notifications')).toHaveCount(0);
  await b.button('Edit profile').click();
  await b.page.getByLabel('Country').selectOption('IN');
  await b.page.getByLabel('Public social link 1').fill('https://instagram.com/example');
  await b.page.getByLabel('About me').fill('Weekend cinema');
  await expect(b.page.locator('.ws-form input[name="terms"]')).toHaveCount(0);
  await b.button('Save changes').click();
  await expect(b.page.getByText('Weekend cinema')).toBeVisible();
  await expect(b.page.getByText(/India/)).toBeVisible();
  await expect(b.page.locator('.ws-links a')).toHaveAttribute('href','https://instagram.com/example');
  await b.page.locator('.world-button').click();
  const openNotifications = async () => {
    await b.page.getByRole('button',{name:'Account menu'}).click();
    await b.page.getByRole('menuitem',{name:'Settings'}).click();
    await b.page.getByRole('button',{name:'Notifications',exact:true}).click();
  };
  await openNotifications();
  const email=b.page.getByRole('switch',{name:'Email notifications'});
  await expect(email).toBeEnabled();
  const initial=await email.isChecked();
  await email.click();
  await expect(email).toBeEnabled();
  await b.page.getByRole('button',{name:'Close settings'}).click();
  await openNotifications();
  await expect(email).toBeEnabled();
  await expect(email).toBeChecked({checked:!initial});
  await email.click();
  await expect(email).toBeEnabled();
  await expect(email).toBeChecked({checked:initial});
  closeAuthDb();
});
