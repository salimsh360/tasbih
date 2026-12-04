import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests on the BUILT app (dist/, with its service worker and CSP),
 * on an iPhone 17 Pro Max screen and on a PC screen, in Chromium; the Android specifics
 * (install in one tap, vibration, small screens) on an emulated Pixel 7 (e2e/android.spec.ts).
 * With TASBIH_WEBKIT=1 (GitHub CI), the iPhone tests also run in WebKit, the
 * engine of Safari: closer to the real iPhone, though still not iOS itself
 * (see README, « Limites »).
 */
// Own port, never reused: the tests always run against the build that was just made.
const PORT = 4317;

const iphone = {
  viewport: { width: 440, height: 956 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
};

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: `http://localhost:${PORT}/`,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'off',
    // In CI, a failing test leaves a screenshot in the report.
    screenshot: process.env.CI ? 'only-on-failure' : 'off',
  },
  projects: [
    { name: 'iphone', use: iphone, testIgnore: /android\.spec\.ts/ },
    { name: 'pc', use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, testIgnore: /android\.spec\.ts/ },
    { name: 'android', use: { ...devices['Pixel 7'] }, testMatch: /android\.spec\.ts/ },
    // No automatic screenshot with WebKit: to take one, Playwright inserts a <style>body {}</style>
    // in the page (to sync animations), which the app's CSP rightly refuses — a console error
    // that would fail the test. Playwright also screenshots every context a test closes.
    ...(process.env.TASBIH_WEBKIT === '1'
      ? [{ name: 'iphone-webkit', use: { ...iphone, browserName: 'webkit' as const, screenshot: 'off' as const }, testIgnore: /android\.spec\.ts/ }]
      : []),
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
