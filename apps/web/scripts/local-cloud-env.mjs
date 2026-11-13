/* global process */
// EP-020: runs a command with the local Supabase stack's URL and anon key (tests only). Reads
// them from `supabase status`, so no key is committed. Never points at a cloud project.
import { execSync, spawnSync } from 'node:child_process';

const status = JSON.parse(
  execSync('pnpm --silent supabase status -o json', { cwd: '../..', encoding: 'utf8' }),
);
const url = status.API_URL;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw new Error(`not the local stack: ${url}`);
const [command, ...args] = process.argv.slice(2);
const result = spawnSync(command, args, {
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
  },
});
process.exit(result.status ?? 1);
