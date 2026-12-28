import { movieCopy, onlineCopy, onlineVariant } from '../../backend/src/pushCopy.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, test, expect } from '@playwright/test';

test('push wakes a stopped worker with all INFLIX windows closed', async ({
  browserName,
  baseURL,
}) => {
  test.skip(browserName !== 'chromium', 'Uses Chromium push simulation');
  const origin = new URL(baseURL!).origin;
  // Page-scoped permission overrides disappear when the last app tab closes.
  const dir = test.info().outputPath('profile');
  await mkdir(dir + '/Default', { recursive: true });
  await writeFile(
    dir + '/Default/Preferences',
    JSON.stringify({
      profile: {
        content_settings: { exceptions: { notifications: { [origin + ',*']: { setting: 1 } } } },
      },
    }),
  );
  const context = await chromium.launchPersistentContext(dir, { channel: 'chromium', permissions: ['notifications'] });
  try {
    const page = context.pages()[0];

    const control = await context.newPage();
    const protocol = await context.newCDPSession(control);
    let registrationId = '';
    protocol.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const current = registrations.find((r) => r.scopeURL === origin + '/' && !r.isDeleted);
      if (current) registrationId = current.registrationId;
    });
    let status = '';
    protocol.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      const version = versions.find((v) => v.scriptURL === origin + '/stream-sw.js');
      if (version) status = version.runningStatus;
    });
    protocol.on('ServiceWorker.workerErrorReported', (e) => console.log(e));
    await protocol.send('ServiceWorker.enable');
    await page.goto('/icon-192.png');
    await page.evaluate(async () => {
      if (Notification.permission !== 'granted') throw Error(Notification.permission);
      await navigator.serviceWorker.register('/stream-sw.js');
      await navigator.serviceWorker.ready;
    });
    await expect.poll(() => registrationId).not.toBe('');
    await page.close();
    for (const kind of ['direct', 'online', 'party', 'room', 'post', 'reminder']) {
      await protocol.send('ServiceWorker.stopAllWorkers');
      await expect.poll(() => status).toBe('stopped');
      expect(context.pages().map((p) => p.url())).toEqual(['about:blank']);
      let title = kind;
      let body = 'Test alert';
      if (kind === 'online') [title, body] = onlineCopy('Tyler', onlineVariant(Date.now(), 0), 'test');
      if (kind === 'post') ({ title, body } = movieCopy('Jersey', 'Tonight', 'test'));
      const data = JSON.stringify({
        kind: kind === 'reminder' ? 'post' : kind,
        title,
        body,
        id: 'movie',
      });
      await protocol.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data });
      await expect
        .poll(async () => {
          if (status !== 'running') return [];
          const worker = context.serviceWorkers().at(-1);
          return worker?.evaluate(async () => {
            const registration = (self as unknown as { registration: ServiceWorkerRegistration })
              .registration;
            return (await registration.getNotifications()).map((n) => [n.title, n.body]);
          });
        })
        .toContainEqual([title, body]);
    }
  } finally {
    await context.close();
  }
});
