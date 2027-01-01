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
    await page.locator('.add-source').click();
    await expect(page.getByRole('button', { name: 'Close dialog' })).toBeFocused();
    const local = page.getByRole('tab', { name: 'Local file' });
    await expect(local).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.media-modal [role=tab]').first()).toHaveText('Local file');
    await page.getByRole('tab', {name: 'Paste a link'}).click();
    await expect(page.getByLabel('Media link')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('.add-source').click();
    await expect(local).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await page.evaluate(async () => {
      const path = '/src/lib.ts';
      const { socket } = await import(path);
      const emit = socket.emitWithAck.bind(socket);
      socket.emitWithAck = (name: string, args: any, ...rest: unknown[]) => {
        if (name !== 'provider:browse') return emit(name, args, ...rest);
        if (args.mode === 'kick' && !args.q) return Promise.resolve({ ok: true, items: [{
          id: 'on-air', title: 'Kick live fixture', channel: 'Studio', url: 'https://kick.com/on-air', live: true,
        }] });
        const sources: Record<string, string> = {
          dailymotion: 'https://www.dailymotion.com/video/x51xwf',
          kick: 'https://kick.com/studio',
          rumble: 'https://rumble.com/embed/v123/',
        };
        if (sources[args.mode]) return Promise.resolve({ ok: true, items: [{
          id: args.mode, title: args.mode, channel: 'Studio', url: sources[args.mode],
        }] });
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
    await expect(tabs.locator('button')).toHaveCount(5);
    async function more(name: string) {
      await tabs.getByLabel('More services').click();
      await page.locator('.room-sidebar').getByRole('button', {name, exact:true}).click();
    }
    await more('Vimeo');
    const search = page.getByRole('searchbox');
    await page.getByRole('button', {name:'Search Vimeo'}).click();
    await search.fill('ocean');
    await search.press('Enter');
    await page.getByLabel('Add to queue: Ocean').click();
    await expect(tabs).toContainText('Queue (1)');
    await more('Twitch');
    const trigger = page.getByRole('button', {name:'Search Twitch'});
    await expect(search).toBeHidden();
    expect(Math.abs((await tabs.boundingBox())!.y - (await trigger.boundingBox())!.y)).toBeLessThan(5);
    const collapsed = await trigger.evaluate(el => el.clientWidth);
    expect(collapsed).toBeGreaterThan(38);
    await trigger.click();
    const form = page.locator('.yt-head form');
    await expect(search).toBeFocused();
    await expect.poll(() => form.evaluate(el => el.clientWidth)).toBeGreaterThan(250);
    await page.locator('.room-heading').click();
    await expect.poll(() => form.evaluate(el => el.clientWidth)).toBe(collapsed);
    await trigger.click();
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
    const frame = page.locator('.twitch-frame');
    await expect(frame).toBeVisible();
    await expect.poll(() => frame.evaluate(el => {
      const box = el.getBoundingClientRect();
      const host = el.parentElement!.getBoundingClientRect();
      return el.clientWidth >= 400 && el.clientHeight >= 300 &&
        Math.abs(box.width - host.width) < 1 && Math.abs(box.height - host.height) < 1;
    })).toBe(true);
    await expect(tabs).toContainText('Queue (2)');
    await tabs.getByLabel('YouTube').click();
    await expect(page.getByRole('button', {name:'Search YouTube'})).toBeVisible();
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
    for (const name of ['Dailymotion', 'Kick', 'Rumble']) {
      if (name === 'Dailymotion') await tabs.getByLabel(name).click();
      else await more(name);
      if (name === 'Kick') await expect(page.getByLabel('Play now: Kick live fixture')).toBeVisible();
      await page.getByRole('button', {name:'Search '+name}).click();
      await search.fill('nature');
      await search.press('Enter');
      await page.getByLabel('Add to queue: ' + name.toLowerCase()).click();
    }
    await expect(tabs).toContainText('Queue (6)');
    await tabs.getByLabel('Dailymotion').click();
    await page.getByRole('button', {name:'Search Dailymotion'}).click();
    await expect(search).toHaveValue('nature');
  });
}
