import { defineConfig } from '@playwright/test';

// Two-device sync tests against a fake in-memory cloud (see vite.synctest.config.ts).
export default defineConfig({
  testDir: './tests',
  testMatch: 'sync.spec.ts',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: 'http://localhost:5191', viewport: { width: 1280, height: 860 } },
  webServer: { command: 'npx vite --config vite.synctest.config.ts', url: 'http://localhost:5191', reuseExistingServer: false, timeout: 60_000 },
});
