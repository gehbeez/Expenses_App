import { defineConfig, devices } from '@playwright/test';

// Browser engines from ADR-010 that Playwright can automate. WebKit is not Safari.
export default defineConfig({
  testDir: './browser',
  testIgnore: 'benchmark.spec.ts',
  reporter: 'list',
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
