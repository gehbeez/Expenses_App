// EP-019: cloud schema tests, against the local Supabase stack only (ADR-008).
// Start it first: pnpm supabase start && pnpm supabase db reset
// Keys come from the environment, or from `supabase status` on this machine.
import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

function localStatus(): Record<string, string> {
  if (process.env['SUPABASE_ANON_KEY'] && process.env['SUPABASE_SERVICE_ROLE_KEY']) return {};
  const out = execSync('pnpm --silent supabase status -o env', { cwd: '../..', encoding: 'utf8' });
  return Object.fromEntries(
    out
      .split('\n')
      .map((line) => /^([A-Z_]+)="?(.*?)"?$/.exec(line.trim()))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => [m[1]!, m[2]!]),
  );
}

const status = localStatus();
const env = process.env as Record<string, string | undefined>;

export default defineConfig({
  test: {
    include: ['test/supabase-rls.test.ts', 'test/supabase-account.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    env: {
      SUPABASE_URL: env['SUPABASE_URL'] ?? status['API_URL'] ?? 'http://127.0.0.1:54321',
      SUPABASE_ANON_KEY: env['SUPABASE_ANON_KEY'] ?? status['ANON_KEY'] ?? '',
      SUPABASE_SERVICE_ROLE_KEY:
        env['SUPABASE_SERVICE_ROLE_KEY'] ?? status['SERVICE_ROLE_KEY'] ?? '',
    },
  },
});
