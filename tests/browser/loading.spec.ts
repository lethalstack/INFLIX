import { expect, test } from '@playwright/test';

test('startup shows one centered red icon per 400 ms frame, including after 30 seconds', async ({
  page,
}) => {
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route('**/api/auth/me', async (route) => {
    await waiting;
    await route.fulfill({ json: { user: null } });
  });
  await page.goto('/');
  const strip = page.locator('.load-screen .load-strip');
  await expect(strip).toBeVisible();
  await expect(strip.locator('svg').first()).toHaveCSS('width', '20px');
  await expect(page.locator('.load-screen')).toHaveText('');
  const frames = await strip.evaluate((el) => {
    const animation = el.getAnimations()[0];
    const pulse = el.parentElement!.getAnimations()[0];
    pulse.pause();
    pulse.currentTime = 200;
    animation.pause();
    const frame = el.parentElement!.getBoundingClientRect();
    const icons = [...el.querySelectorAll('svg')];
    return [...Array.from({ length: 24 }, (_, i) => i * 400), 38400, 38800].map((ms) => {
      animation.currentTime = ms + 200;
      const visible = icons.filter((icon) => {
        const box = icon.getBoundingClientRect();
        // Ignore fractional pixels from percentage transforms at the clipping edge.
        return box.bottom > frame.top + 0.5 && box.top < frame.bottom - 0.5;
      });
      return visible.map((icon) => {
        const box = icon.getBoundingClientRect();
        return {
          name: icon.getAttribute('class'),
          centered:
            Math.abs(box.x + box.width / 2 - innerWidth / 2) < 1 &&
            Math.abs(box.y + box.height / 2 - innerHeight / 2) < 1,
          stroke: getComputedStyle(icon).stroke,
        };
      });
    });
  });
  finish();
  for (const frame of frames) {
    expect(frame).toHaveLength(1);
    expect(frame[0].centered).toBe(true);
    expect(frame[0].stroke).toBe('rgb(240, 24, 53)');
  }
  expect(new Set(frames.map((frame) => frame[0].name)).size).toBe(24);
  expect(frames.slice(-2)).toEqual(frames.slice(0, 2));
  await expect(strip).toHaveCount(0);
});

test('Mobile menu feedback fits the visible keyboard area', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: { ok: true, user: { id: 'menu', displayName: 'Light', email: 'menu@example.test' } },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: /Open account menu/ }).click();
  const feedback = page.locator('.m-menu-auth__feedback');
  await expect(feedback).toHaveText('Feedback');
  await expect(feedback).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(feedback.locator('svg')).toBeVisible();
  await feedback.click();
  await expect(page.locator('.m-feedback-question')).toBeVisible();
  const field = page.locator('.m-feedback-textarea');
  await field.fill('Test feedback');
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { value: 360, configurable: true });
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(field).toHaveCSS('border-top-color', 'rgba(255, 255, 255, 0.22)');
  const box = (await field.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(360);
  await expect(page.locator('.m-feedback-panel')).toHaveCSS('border-bottom-left-radius', '0px');
  await expect
    .poll(async () => {
      const box = (await page.locator('.m-feedback-submit').boundingBox())!;
      return box.y + box.height;
    })
    .toBeLessThanOrEqual(360);
});
