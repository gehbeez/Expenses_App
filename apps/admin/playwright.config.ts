import { defineConfig, devices } from '@playwright/test';

// EP-023 admin E2E against the local Supabase stack, on a `pnpm build:local-cloud` export served
// by test/fixtures.ts. Local stack only (ADR-008); never run on CI, which has no stack. WebKit
// here cannot reach the stack on the host's loopback, as in the web cloud specs (EP-020).
// One worker: the configuration test changes the stack-wide minimum data format.
export default defineConfig({
  testDir: './test',
  reporter: 'list',
  workers: 1,
  use: { baseURL: 'http://localhost' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // The routed http://localhost origin calls the loopback stack (see apps/web's config).
        launchOptions: {
          args: [
            '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults',
          ],
        },
      },
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
});
