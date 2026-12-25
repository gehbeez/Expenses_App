#!/usr/bin/env node
// EP-023 (D3): grants or removes an admin role, from the machine that runs the stack only. There
// is no role screen, so a stolen admin session cannot grant itself more. The change writes an
// audit event (actor "script"). Local stack only (ADR-008).
//
//   node scripts/admin-roles.mjs grant  <email> <support|operations|platform|auditor>
//   node scripts/admin-roles.mjs remove <email> <role>
//
// The account must exist (signed in once). Keys come from SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY, or from `supabase status` on this machine.
import { execSync } from 'node:child_process';

const [, , command, email, role] = process.argv;
if (!['grant', 'remove'].includes(command) || !email || !role) {
  console.error('usage: node scripts/admin-roles.mjs grant|remove <email> <role>');
  process.exit(2);
}

function localStatus() {
  const out = execSync('pnpm --silent supabase status -o env', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return Object.fromEntries(
    out
      .split('\n')
      .map((line) => /^([A-Z_]+)="?(.*?)"?$/.exec(line.trim()))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]),
  );
}

const status =
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? {} : localStatus();
const url = process.env.SUPABASE_URL ?? status.API_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? status.SERVICE_ROLE_KEY;
if (!url || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(url) || !key) {
  console.error('admin-roles: the local stack only (ADR-008); start it with pnpm supabase start.');
  process.exit(2);
}

const response = await fetch(`${url}/rest/v1/rpc/admin_grant_role`, {
  method: 'POST',
  headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_email: email, p_role: role, p_granted: command === 'grant' }),
});
const result = await response.json();
if (!response.ok || result.error) {
  console.error(`admin-roles: ${result.error ?? response.status}`);
  process.exit(1);
}
console.log(
  `${command === 'grant' ? 'Granted' : 'Removed'} ${role} (${result.changed ? 'changed' : 'no change'}).`,
);
