import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Build for a local /api/socket with the same WebSocket-only transport as
// production. Never direct the socket-drop test to a deployed room service.
const origin = 'http://127.0.0.1:3495';
process.env.inflix_URL = origin;
process.env.inflix_DROP_URL = origin + '/api/test/drop-all';

export default defineConfig({
  ...base,
  testMatch: /call(-mixed)?\.spec\.ts$/,
  use: { ...base.use, baseURL: origin, trace: 'off' },
  webServer: {
    command: 'node tests/support/prod-like-server.js',
    env: { PORT: '3495', INFLIX_TEST_CALLS: '1' },
    url: origin,
    reuseExistingServer: false,
    timeout: 90000,
  },
});
