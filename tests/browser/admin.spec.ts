import { test, expect } from '@playwright/test';
for (const width of [320, 375, 768, 1440]) {
  test('Owner console layout, confirmation and sign-out at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let signed = true,
      changes = 0;
    await page.route('**/api/admin', (route) => {
      const { action, section, operation } = route.request().postDataJSON();
      if (action === 'logout') {
        signed = false;
        return route.fulfill({ json: { ok: true } });
      }
      if (action === 'challenge')
        return route.fulfill({ status: 503, json: { error: 'Test signed out' } });
      if (!signed) return route.fulfill({ status: 401, json: {} });
      if (action === 'change') {
        expect(operation).toBe('resolve');
        changes++;
        return route.fulfill({ json: { ok: true } });
      }
      const rows =
        section === 'Reports'
          ? [
              {
                id: 'r',
                Category: 'World',
                Status: changes ? 'resolved' : 'new',
                Message: 'Example report',
                postTitle: 'Example post',
                Received: 1800000000,
              },
            ]
          : section === 'Users'
            ? [
                {
                  id: 'u',
                  Name: 'Sample viewer',
                  Email: 'example-long-address-for-mobile@example.test',
                  Joined: 1800000000,
                  Devices: 1,
                  Online: 1,
                  'World access': 'Active',
                },
              ]
            : [{ Name: 'Sample viewer', Joined: 1800000000 }];
      const overview = {
        stats: {
          Accounts: 192,
          'Online now': 23,
          'Active today': 64,
          '7 days': 101,
          '30 days': 170,
          'Returning today': 53,
          'New today': 11,
          'Live rooms': 6,
          'Open reports': 1,
        },
        trend: [14, 27, 46, 29, 32, 37, 64].map((active, i) => ({
          active,
          d: '2026-12-2' + i,
          registrations: i + 5,
        })),
      };
      return route.fulfill({ json: { rows, ...(section === 'Overview' ? overview : {}) } });
    });
    await page.goto('/admin');
    await expect(page.getByText('Last seven days')).toBeVisible();
    for (const name of ['24 hours', '30 days', 'All time', '7 days']) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.locator('.chart')).toBeVisible();
    }
    await page.getByRole('button', { name: /14 active accounts/ }).click();
    await expect(page.locator('.legend b').first()).toHaveText('14');
    await page.getByRole('button', { name: /64 active accounts/ }).click();
    await expect(page.locator('.trend svg')).toHaveCount(0);
    await page.getByLabel('Switch chart type').click();
    await expect(page.locator('.trend svg')).toHaveCount(1);
    await page.getByLabel('Switch chart type').click();
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      fullPage: true,
      path: test.info().outputPath('overview.png'),
      animations: 'disabled',
    });
    for (const section of [
      'Users',
      'Rooms',
      'World',
      'Notifications',
      'Health',
      'Activity',
      'Support',
      'Reports',
    ]) {
      if (width <= 900) await page.getByLabel('Open navigation').click();
      await page.getByRole('button', { name: section, exact: true }).click();
      await expect(page.getByRole('heading', { name: section, level: 1 })).toBeVisible();
      await expect(page.locator('main section').first()).toBeVisible();
      if (section === 'Users') {
        const summary = page.locator('summary').first();
        expect((await summary.boundingBox())!.height).toBeLessThan(70);
        await expect(summary.getByText('Online')).toBeVisible();
        await summary.click();
        const suspend = page.getByRole('button', { name: 'Suspend World access' });
        await expect(suspend).toBeVisible();
        expect((await suspend.boundingBox())!.height).toBeLessThan(44);
        await suspend.click();
        const confirmation = page.getByRole('dialog');
        await expect(confirmation.getByText('Suspend World access?')).toBeVisible();
        await confirmation.getByRole('button', {name: 'Cancel'}).click();
        expect(changes).toBe(0);
      }
      expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.getByRole('button', { name: 'Email author' }).click();
    const warning = page.getByRole('button', { name: 'Send warning email' });
    await expect(warning).toBeDisabled();
    await page
      .getByLabel('Warning to post author')
      .fill('Please remove the misleading invitation.');
    await expect(warning).toBeEnabled();
    await page.keyboard.press('Escape');
    await page.getByText('Mark resolved').click();
    await page.keyboard.press('Escape');
    expect(changes).toBe(0);
    await page.getByText('Mark resolved', { exact: true }).first().click();
    await page.getByRole('dialog').getByText('Mark resolved', { exact: true }).click();
    await expect(page.getByText(/World · resolved/)).toBeVisible();
    expect(changes).toBe(1);
    if (width <= 900) await page.getByLabel('Open navigation').click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByText('Owner access')).toBeVisible();
    await expect(page.getByText('Example report')).toHaveCount(0);
  });
}
