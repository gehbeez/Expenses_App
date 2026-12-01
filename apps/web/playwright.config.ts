import { defineConfig, devices } from '@playwright/test';

// ADR-010 engines Playwright can automate (WebKit is not Safari), against the static export
// (`pnpm build` first). test/fixtures.ts serves out/ on http://localhost.

export default defineConfig({
  testDir: './test',
  reporter: 'list',
  // Service workers are blocked except in the PWA spec (EP-031), so the other specs keep being
  // served by test/fixtures.ts routing.
  // EP-102 D1: on CI only, a failing test keeps its trace and a screenshot, uploaded by the
  // workflow when the job fails, so a failure seen only on CI can be read.
  use: {
    baseURL: 'http://localhost',
    serviceWorkers: 'block',
    ...(process.env['CI'] ? { trace: 'retain-on-failure', screenshot: 'only-on-failure' } : {}),
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // EP-020 cloud suite (CLOUD_E2E=1): Chromium's local network access checks block the
        // routed http://localhost origin from the loopback Supabase stack. Local stack only;
        // a real cloud project is public.
        ...(process.env['CLOUD_E2E'] === '1'
          ? {
              launchOptions: {
                args: [
                  '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults',
                ],
              },
            }
          : {}),
      },
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    // WebKit runs the longest flows close to the default 30 s under load (a whole-test limit
    // only; each assertion still fails after 5 s).
    { name: 'webkit', timeout: 60_000, use: { ...devices['Desktop Safari'] } },
  ],
});
