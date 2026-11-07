import { defineConfig, devices } from '@playwright/test';

// EP-037: `pnpm bench:browsers`. Run by hand, not in CI: timings need a quiet machine.
export default defineConfig({
  testDir: './browser',
  testMatch: 'benchmark.spec.ts',
  reporter: 'list',
  timeout: 3_600_000,
  workers: 1,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
