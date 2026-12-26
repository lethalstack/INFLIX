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
      for (const id of ['izo', 'inflix-world']) {
        await page
          .locator('a[href="#' + id + '"]')
          .last()
          .click();
        await expect(page.locator('#' + id)).toBeInViewport();
      }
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
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.getByRole('button', { name: 'Skip' }).click();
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
      for (const title of ['Video', 'Queue']) {
        await page.locator('.drawer-card').click({ trial: true, position: { x: 280, y: 130 } });
        for (const x of [300, 270, 220, 140, 70]) {
          await session.send('Input.dispatchTouchEvent', {
            type: x === 300 ? 'touchStart' : 'touchMove',
            touchPoints: [{ x, y: 450 }],
          });
        }
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect(page.locator('.dock-button[aria-pressed="true"]')).toHaveAttribute(
          'title',
          title,
        );
        await expect(chat).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      }
      await expect(page.locator('.drawer-card .lucide-upload')).toHaveCount(2);
    });
  });
