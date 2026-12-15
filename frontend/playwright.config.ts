import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  retries: 0,
  use: {
    viewport: { width: 360, height: 640 },
    headless: true,
    channel: process.env.PW_CHANNEL || 'chrome'
  }
});
