import { test, expect } from '@playwright/test';

for (const width of [390, 1440])
  test.describe(width + 'px', () => {
    test.use({
      viewport: { width, height: 844 },
      hasTouch: width === 390,
      isMobile: width === 390,
    });
    test('footer destinations', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('footer a[href="/faq"]').last()).toBeVisible();
      await expect(page.locator('footer a[href="#izo"]')).toHaveCount(0);
      for (const path of ['terms', 'privacy', 'cookies']) {
        await page.goto('/');
        const link = page.locator('a[href="/' + path + '"]').last();
        const title = await link.innerText();
        await link.click();
        await expect(page.locator('.legal-page h1')).toHaveText(title);
        await page.reload();
        await expect(page.locator('nav [aria-current="page"]')).toHaveText(title);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
        await page.locator('.legal-contact').click();
        await expect(page).toHaveURL(/\/contact(?:\.html)?$/);
        await expect(page.locator('form#contact')).toBeVisible();
      }
    });
    test('dock selection and upload controls', async ({ page }) => {
      await page.goto('/');
      await page
        .getByRole('main')
        .getByRole('button', { name: 'Let’s hang out', exact: true })
        .click();
      await page.getByLabel('Your name').fill('Light');
      await page.getByRole('button', { name: 'Create my room' }).click();
      const chat = page.locator('.dock-button[title="Chat"]');
      await expect(page.locator('.player-shell .lucide-upload')).toBeVisible();
      if (width === 1440) {
        await chat.hover();
        await expect(chat).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        const world = page.locator('.world-button');
        await world.hover();
        await expect(world).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        return;
      }
      await chat.tap();
      const session = await page.context().newCDPSession(page);
      const swipeLeft = async () => {
        await page.locator('.drawer-card').click({ trial: true, position: { x: 280, y: 130 } });
        for (const x of [300, 270, 220, 140, 70]) {
          await session.send('Input.dispatchTouchEvent', {
            type: x === 300 ? 'touchStart' : 'touchMove',
            touchPoints: [{ x, y: 450 }],
          });
        }
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      for (const title of ['Video', 'People']) {
        await swipeLeft();
        await expect(page.locator('.dock-button[aria-pressed="true"]')).toHaveAttribute(
          'title',
          title,
        );
        await expect(chat).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      }
      await page.locator('.dock-primary').tap();
      await expect(page.locator('.drawer-head')).toHaveCount(0);
      await expect(page.locator('.drawer-card .lucide-upload')).toHaveCount(2);
      for (const name of ['YouTube', 'Dailymotion', 'Twitch']) {
        await swipeLeft();
        await expect(page.locator('.yt-tabs')).toHaveAttribute('data-open', name);
        await expect(page.locator('.yt-tabs [aria-pressed=true]')).toBeInViewport({ ratio: 0.95 });
        await expect(page.locator('.yt-tabs > button:first-child')).toBeInViewport({ ratio: 0.95 });
      }
      await swipeLeft();
      await expect(page.locator('.yt-tabs')).toHaveAttribute('data-open', 'Twitch');
      await expect(page.locator('.room-sidebar')).toBeHidden();
      for (const name of ['Kick', 'Vimeo', 'Rumble', 'Twitch']) {
        await page.getByLabel('More services').tap();
        await page.locator('.room-sidebar').getByRole('button', {name, exact:true}).tap();
        const tabs = page.locator('.yt-tabs');
        await expect(tabs.locator('[data-brand]').nth(2)).toHaveAttribute('data-brand', name);
        await expect(tabs.getByLabel(name)).toHaveAttribute('aria-pressed', 'true');
        await tabs.getByLabel('Dailymotion').tap();
        await swipeLeft();
        await expect(tabs).toHaveAttribute('data-open', name);
        await swipeLeft();
        await expect(tabs).toHaveAttribute('data-open', name);
      }
    });
  });

for (const width of [320, 1440]) {
  test('copyright and license links at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const notices = page.locator('a[href="/licenses"]').last();
    await expect(notices).toBeVisible();
    await notices.click();
    await page.reload();
    await expect(page.locator('h1')).toHaveText('Open-source licenses');
    await page.getByRole('searchbox').fill('lucide');
    await page.locator('summary').click();
    await expect(page.locator('details p')).toContainText('Lucide Contributors');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.locator('a[download]')).toHaveAttribute('href', '/THIRD_PARTY_NOTICES.txt');
    await page.goto('/');
    const text = await (await page.request.get('/THIRD_PARTY_NOTICES.txt')).text();
    expect(text).toContain('Lucide Contributors');
    expect(text).toContain('Apache License');
    await page.locator('a[href="/copyright"]').last().click();
    await page.reload();
    await expect(page.locator('h1')).toHaveText('Copyright report');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const submit = page.getByRole('button', { name: 'Submit report' });
    await submit.click();
    await expect(page.locator('input[name="name"]')).toBeFocused();
    await page.getByLabel('Full name').fill('Test Owner');
    await page.getByLabel('Contact email').fill('test@example.com');
    await page.getByLabel('Original work').fill('My original photo');
    await page.getByLabel('INFLIX link').fill('Example room at noon');
    await page.getByRole('checkbox').check();
    let attempts = 0;
    await page.route('**/api/feedback', async route => {
      const body = route.request().postDataJSON();
      expect(body.email).toBe('test@example.com');
      expect(body.message).toContain('[Copyright report]');
      if (!attempts++) return route.fulfill({ status: 429, json: { error: 'Try later' } });
      return route.fulfill({ status: 201, json: { success: true } });
    });
    await submit.click();
    await expect(page.getByRole('alert')).toHaveText('Try later');
    await submit.click();
    await expect(page.getByText('Report received')).toBeVisible();
  });
}
