// vitest config for Supabase RLS integration tests (EP-019).
// Requires the local Supabase Docker stack to be running:
//   pnpm supabase start && pnpm supabase db reset
// Tests run against http://127.0.0.1:54321 — never a remote project (ADR-008).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'supabase-rls',
    include: ['test/supabase-rls.test.ts'],
    // Run serially: each test creates users and rows that must not interfere.
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    testTimeout: 30_000,
    // Env vars are read from the local Supabase stack output (supabase status).
    // CI sets them in the job environment; locally they fall back to the
    // well-known defaults of supabase start.
    env: {
      SUPABASE_URL: process.env['SUPABASE_URL'] ?? 'http://127.0.0.1:54321',
      SUPABASE_ANON_KEY: process.env['SUPABASE_ANON_KEY'] ?? '',
      SUPABASE_SERVICE_ROLE_KEY: process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? '',
    },
  },
});
