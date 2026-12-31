import { test, expect } from '@playwright/test';

for (const width of [1440, 375]) {
  test('provider discovery and shared queue at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/');
    await page
      .getByRole('main')
      .getByRole('button', { name: 'Let’s hang out', exact: true })
      .click();
    await page.getByLabel('Your name').fill('Host');
    await page.getByRole('button', { name: 'Create my room' }).click();
    await expect(page).toHaveURL(/\/room\/[A-Z2-9]{6}$/);
    await page.evaluate(async () => {
      const path = '/src/lib.ts';
      const { socket } = await import(path);
      const emit = socket.emitWithAck.bind(socket);
      socket.emitWithAck = (name: string, args: any, ...rest: unknown[]) => {
        if (name !== 'provider:browse') return emit(name, args, ...rest);
        const video =
          args.mode === 'vimeo'
            ? { id: '1084537', title: 'Ocean', url: 'https://vimeo.com/1084537' }
            : args.mode === 'vod'
              ? { id: '1234', title: 'Recording', url: 'https://www.twitch.tv/videos/1234' }
              : {
                  id: 'demo',
                  channelId: '12',
                  live: true,
                  title: 'Demo',
                  url: 'https://www.twitch.tv/demo',
                };
        return Promise.resolve({
          ok: true,
          items: [{ channel: 'Studio', duration: 'PT59S', ...video }],
        });
      };
    });
    const tabs = page.locator('.yt-tabs');
    if (!(await tabs.isVisible()))
      await page.locator('.room-dock').getByRole('button', { name: 'Watch', exact: true }).click();
    await expect(tabs.locator('button')).toHaveCount(4);
    await tabs.getByLabel('Vimeo').click();
    const search = page.getByRole('searchbox');
    await search.fill('ocean');
    await search.press('Enter');
    await page.getByLabel('Add to queue: Ocean').click();
    await expect(tabs).toContainText('Queue (1)');
    await tabs.getByLabel('Twitch').click();
    await search.fill('demo');
    await search.press('Enter');
    await page.getByLabel('Videos by Studio').click();
    await page.getByLabel('Add to queue: Recording').click();
    await expect(tabs).toContainText('Queue (2)');
    await expect(page.locator('.yt-auto')).toHaveCount(0);
    expect(
      await page.locator('.yt-head').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.getByLabel('Play now: Recording').click();
    if (width < 400) await expect(page.getByText(/Twitch needs at least/)).toBeVisible();
    else await expect(page.locator('.twitch-frame')).toBeAttached();
    await expect(tabs).toContainText('Queue (2)');
    await tabs.getByLabel('YouTube').click();
    await expect(search).toHaveAccessibleName('Search YouTube');
    await tabs.getByLabel('Twitch').click();
    await expect(page.getByRole('button', { name: 'Live chat' })).toHaveCount(0);
    await page.route('https://www.twitch.tv/embed/demo/chat**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p>Chat fixture</p>' }),
    );
    await page.getByLabel('Play now: Demo').click();
    await page.getByRole('button', { name: 'Live chat', exact: true }).click();
    const chat = page.locator('.twitch-live-chat');
    await expect(chat).toBeVisible();
    expect(new URL((await chat.getAttribute('src'))!).searchParams.get('parent')).toBe(
      new URL(page.url()).hostname,
    );
    await page.getByRole('button', { name: 'Live chat · demo' }).click();
    await expect(chat).toHaveCount(0);
    await expect(page.getByLabel('Play now: Demo')).toBeVisible();
  });
}
