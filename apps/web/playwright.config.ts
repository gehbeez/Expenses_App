import { defineConfig, devices } from '@playwright/test';

// ADR-010 engines Playwright can automate (WebKit is not Safari), against the static export
// (`pnpm build` first). test/fixtures.ts serves out/ on http://localhost.

export default defineConfig({
  testDir: './test',
  reporter: 'list',
  use: { baseURL: 'http://localhost' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
