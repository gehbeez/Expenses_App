import { defineConfig, devices } from '@playwright/test';

// ADR-010 engines Playwright can automate (WebKit is not Safari), against the static export
// (`pnpm build` first). test/fixtures.ts serves out/ on http://localhost.

export default defineConfig({
  testDir: './test',
  reporter: 'list',
  // Service workers are blocked except in the PWA spec (EP-031), so the other specs keep being
  // served by test/fixtures.ts routing.
  use: { baseURL: 'http://localhost', serviceWorkers: 'block' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    // WebKit runs the longest flows close to the default 30 s under load (a whole-test limit
    // only; each assertion still fails after 5 s).
    { name: 'webkit', timeout: 60_000, use: { ...devices['Desktop Safari'] } },
  ],
});
