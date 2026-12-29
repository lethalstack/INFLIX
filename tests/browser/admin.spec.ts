import { test, expect } from '@playwright/test';
for (const width of [375, 1440]) {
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
    await page.getByRole('button', { name: /14 active accounts/ }).click();
    await expect(page.locator('.legend b').first()).toHaveText('14');
    await page.getByRole('button', { name: /64 active accounts/ }).click();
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
      await page.getByRole('button', { name: section, exact: true }).click();
      await expect(page.getByRole('heading', { name: section, level: 1 })).toBeVisible();
      await expect(page.locator('main section').first()).toBeVisible();
      expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.getByText('Mark resolved').click();
    await page.keyboard.press('Escape');
    expect(changes).toBe(0);
    await page.getByText('Mark resolved', { exact: true }).first().click();
    await page.getByRole('dialog').getByText('Mark resolved', { exact: true }).click();
    await expect(page.getByText(/World · resolved/)).toBeVisible();
    expect(changes).toBe(1);
    await page.getByText('Sign out').click();
    await expect(page.getByText('Owner access')).toBeVisible();
    await expect(page.getByText('Example report')).toHaveCount(0);
  });
}
