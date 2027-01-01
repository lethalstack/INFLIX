import { test, expect, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function host(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Let’s hang out', exact: true }).tap();
  await page.getByLabel('Your name').fill('Light');
  await page.getByRole('button', { name: 'Create my room' }).tap();
  await expect(page.getByRole('button', { name: 'Upload file' })).toBeVisible();
}

test('mobile relaunch restores the same host and leaving cancels recovery', async ({
  page,
  context,
}) => {
  await host(page);
  const url = page.url();
  const identity = await page.evaluate(() => sessionStorage.getItem('inflix-identity'));
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  expect(await page.evaluate(() => !!localStorage.getItem('inflix-mobile-resume'))).toBe(true);
  await page.close();
  const fresh = await context.newPage();
  await fresh.clock.setFixedTime(new Date(Date.now() + 9 * 60_000));
  await fresh.goto('/');
  await expect(fresh).toHaveURL(url);
  await expect(fresh.getByRole('button', { name: 'Upload file' })).toBeVisible();
  expect(await fresh.evaluate(() => sessionStorage.getItem('inflix-identity'))).toBe(identity);
  await fresh.getByRole('button', { name: 'Account menu' }).tap();
  await fresh.getByRole('button', { name: 'Leave room', exact: true }).tap();
  await fresh.getByRole('dialog').getByRole('button', { name: 'Leave room' }).tap();
  await expect(fresh).not.toHaveURL(url);
  await fresh.reload();
  await expect(fresh.getByLabel('Your name')).toHaveCount(0);
  expect(await fresh.evaluate(() => localStorage.getItem('inflix-mobile-resume'))).toBeNull();
});

test('sign in shows the white reel while pending', async ({ page }) => {
  await host(page);
  await page.getByRole('button', { name: 'Account menu' }).tap();
  await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
  await page.getByPlaceholder('Email', { exact: true }).fill('guest@example.test');
  await page.locator('input[type=password]').fill('example-password');
  await page.route('**/api/auth/login', async (route) => {
    await page.waitForTimeout(1500);
    await route.fulfill({ status: 400, json: { error: 'Test response' } });
  });
  await page.locator('.auth-submit').tap();
  const icon = page.locator('.auth-submit .load-button svg').first();
  await expect(icon).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(icon).toHaveCSS('width', '18px');
  await expect(page.locator('.auth-submit')).toBeEnabled();
});

test('queue shows the white reel and releases it on failure', async ({ page }) => {
  await host(page);
  await page.route('**/api/rumble/resolve', async (route) => {
    await page.waitForTimeout(1500);
    await route.fulfill({ status: 400, json: { error: 'Test response' } });
  });
  await page.getByRole('button', { name: 'Upload file' }).tap();
  await page.getByRole('tab', {name: 'Paste a link'}).click();
  await page.getByLabel('Media link').fill('https://rumble.com/v123-test.html');
  await page.getByLabel('Give it a title').fill('Test video');
  const submit = page.getByRole('button', { name: 'Add to our queue' });
  await submit.tap();
  await expect(page.locator('.load-button svg').first()).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(submit).toBeEnabled();
});

test('installed app has a recovery checkpoint before suspension and rejects expired records', async ({
  context,
  page,
}) => {
  await context.addInitScript(() =>
    Object.defineProperty(navigator, 'standalone', { value: true }),
  );
  await page.goto('/create');
  await page.getByLabel('Your name').fill('Light');
  await page.getByRole('button', { name: 'Create my room' }).tap();
  await expect(page.getByRole('button', { name: 'Upload file' })).toBeVisible();
  const url = page.url();
  const key = 'inflix-mobile-resume';
  const remaining = await page.evaluate(
    (k) => JSON.parse(localStorage.getItem(k)!).until - Date.now(),
    key,
  );
  expect(remaining).toBeGreaterThan(590000);
  await page.close();
  const fresh = await context.newPage();
  await fresh.goto('/');
  await expect(fresh).toHaveURL(url);
  await expect(fresh.getByRole('button', { name: 'Upload file' })).toBeVisible();
  await fresh.close();
  const again = await context.newPage();
  await again.goto('/');
  await expect(again).toHaveURL(url);
  await expect(again.getByRole('button', { name: 'Upload file' })).toBeVisible();
  await again.close();
  const expired = await context.newPage();
  await expired.addInitScript((k) => {
    const saved = JSON.parse(localStorage.getItem(k) || 'null');
    if (saved) localStorage.setItem(k, JSON.stringify({ ...saved, until: Date.now() - 1 }));
  }, key);
  await expired.goto('/');
  await expect(expired.getByRole('button', { name: /hang out/i })).toBeVisible();
  expect(await expired.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
});

test('installed home dismisses account menu and confirms logout', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.route('**/api/auth/me', route => route.fulfill({
    json: { user: { id: 'light', displayName: 'Light', email: 'light@example.test' } },
  }));
  let calls = 0;
  await page.route('**/api/auth/logout', route => {
    calls++;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/');
  const avatar = page.getByLabel('Open account menu');
  await avatar.tap();
  await expect(page.getByText('Hi, Light')).toBeVisible();
  await page.locator('#inflix-home-title').tap();
  await expect(avatar).toHaveAttribute('aria-expanded', 'false');
  const dialog = page.getByRole('dialog');
  for (const confirm of [false, true]) {
    await avatar.tap();
    await page.getByRole('button', { name: 'Log out' }).tap();
    await expect(dialog).toBeVisible();
    expect(calls).toBe(0);
    await page.screenshot({ path: test.info().outputPath('logout.png'), animations: 'disabled' });
    await dialog.getByRole('button', { name: confirm ? 'Log out' : 'Stay a little longer' }).tap();
    await expect(dialog).toBeHidden();
  }
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(calls).toBe(1);
});

test('room options and account share a mobile anchor', async ({ page }) => {
  await host(page);
  const menu = page.locator('.account-menu');
  await page.getByLabel('Room options').tap();
  await expect(menu.getByText('Invite friends')).toBeVisible();
  const options = await menu.boundingBox();
  await page.getByLabel('Account menu').tap();
  await expect(menu.getByText('Leave room')).toBeVisible();
  const account = await menu.boundingBox();
  expect(options).toMatchObject({ x: account!.x, y: account!.y, width: account!.width });
});

test('hero captions follow the actions on mobile and desktop', async ({page}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({width, height:844});
    await page.goto('/');
    const motion = (selector:string) => page.locator('.l-hero '+selector).evaluate(el => {
      const style = getComputedStyle(el);
      return [style.animationName,parseFloat(style.animationDelay)];
    });
    const [name,delay] = await motion('.l-actions');
    expect(name).toBe('inflix-line-reveal');
    const caption = await motion('.landing-caption');
    expect(caption[0]).toBe(name);
    expect(caption[1]).toBeGreaterThan(Number(delay));
    if (width === 390) expect((await motion('.l-hero-trust'))[1]).toBeGreaterThan(Number(caption[1]));
  }
});
