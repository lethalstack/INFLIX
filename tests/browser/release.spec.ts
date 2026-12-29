import { test, expect } from '@playwright/test';
for (const width of [390, 1440])
  test('session-aware public pages and confirmed deletion ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    let user: null | { id: string; email: string; displayName: string } = {
      id: 'test',
      email: 'member@example.org',
      displayName: 'Member',
    };
    let sent = 0;
    await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ok: true, user } }));
    await page.route('**/api/auth/delete-account', (route) => {
      expect(route.request().postDataJSON()).toEqual({ account: 'test', confirm: 'DELETE' });
      user = null;
      sent++;
      return route.fulfill({ json: { ok: true } });
    });
    for (const path of ['/terms', '/faq', '/privacy', '/delete-account']) {
      await page.goto(path);
      await expect(page.locator('.site-account')).toHaveText('M');
      await expect(page.getByText('Sign up', { exact: true })).toHaveCount(0);
      if (path != '/faq')
        await expect(page.locator('.legal-contact')).toHaveAttribute('href', '/contact');
    }
    await page.getByLabel(/Type DELETE/).fill('DELETE');
    const submit = page.getByRole('button', { name: 'Permanently delete account' });
    page.once('dialog', (d) => d.dismiss());
    await submit.click();
    expect(sent).toBe(0);
    page.once('dialog', (d) => d.accept());
    await submit.click();
    await expect(page.locator('.site-account')).toHaveText('Sign up');
    expect(sent).toBe(1);
  });
