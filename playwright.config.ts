import { defineConfig, devices } from '@playwright/test';

// The one Node global used here, so Node's types aren't needed
declare const process: { env: Record<string, string | undefined> };

const baseURL = 'http://localhost:4321';
// What a 1366 x 768 screen has left after the browser's own bars
const laptop = { width: 1366, height: 650 };

export default defineConfig({
  testDir: 'tests/pages',
  fullyParallel: true,
  // GitHub's computers are small. One retry there, so a single hiccup doesn't fail a push.
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL },
  webServer: {
    // Keep localhost for the site's canonical URLs. Firefox tries IPv4 first on Windows
    // and can spend two seconds per fresh context reaching an IPv6-only preview.
    command: 'npm run preview -- --host 127.0.0.1 --port 4321',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    // On Linux, headless Chromium rounds each letter's width to whole pixels, so a line fitted to its room comes out a little too wide.
    // Playwright hides scroll bars by itself. Showing them lets a test see that the site hides its own.
    { name: 'laptop', use: { ...devices['Desktop Chrome'], viewport: laptop, launchOptions: { args: ['--font-render-hinting=none'], ignoreDefaultArgs: ['--hide-scrollbars'] } } },
    { name: 'phone', use: { browserName: 'webkit', viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: laptop }, testMatch: /(shell|formal|project|diagram|creative|henry|stage|look-inside|switch)\.spec\.ts/ },
  ],
});
