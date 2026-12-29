import { defineConfig, devices } from '@playwright/test'

// A dedicated port, so these tests never reuse a dev server you started yourself (that one talks to your real Sheet).
const PORT = 5199

/**
 * Smoke tests run against a Next.js dev server started here with NEXT_PUBLIC_API_URL emptied, so the order, login and chat
 * calls are simulated in the browser and never touch your real Google Sheet (even though .env holds your real URL).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  // the dev server compiles each page the first time it is opened, so too many tests at once make it slow
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // the tests must never reach Meta: only the calls the site would make are checked
    launchOptions: { args: ['--host-resolver-rules=MAP connect.facebook.net 127.0.0.1'] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...devices['Pixel 5'] } },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    env: { NEXT_PUBLIC_API_URL: '', APPS_SCRIPT_URL: '', NEXT_PUBLIC_META_PIXEL_ID: '1234567890' },
    timeout: 240_000,
  },
})
