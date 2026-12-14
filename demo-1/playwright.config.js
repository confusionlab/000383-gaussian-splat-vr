import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: 'http://localhost:3831',
    viewport: { width: 1280, height: 800 },
    channel: 'chrome',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    screenshot: 'off',
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3831',
    reuseExistingServer: true,
  },
});
