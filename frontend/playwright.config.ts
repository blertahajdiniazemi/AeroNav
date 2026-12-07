import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the standalone embed build (same React screens as the Next.js app,
 * bundled demo data, no backend required). `npm run embed:build` must have run first; the web server
 * below serves the build with Vite's preview server.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4318/',
    trace: 'off',
    viewport: { width: 1280, height: 800 },
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'npx vite preview --config embed/vite.config.ts --port 4318 --strictPort --host 127.0.0.1',
        url: 'http://127.0.0.1:4318/',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
