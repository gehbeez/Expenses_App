/* global process, Buffer, console */
// EP-025 (D7): fails if an Android APK holds a server-side Supabase key. The web build runs the
// same check on out/ (apps/web/scripts/check-secrets.mjs). Only the public anon key may be in a
// client (AGENTS.md). Every file in the APK is read as bytes, so the Hermes bundle, the app
// config and native resources are all covered; Hermes keeps string literals as plain bytes.
//
//   node scripts/check-apk-secrets.mjs apps/mobile/android/app/build/outputs/apk/release/app-release.apk
//
// KNOWN_SECRETS (comma-separated, optional) adds exact values to look for, such as the local
// stack's SECRET_KEY, SERVICE_ROLE_KEY and JWT_SECRET from `pnpm supabase status -o json`.
import { execFileSync } from 'node:child_process';

const apk = process.argv[2];
if (!apk) {
  console.error('usage: node scripts/check-apk-secrets.mjs <file.apk>');
  process.exit(2);
}

const JWT = /eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g;
const listing = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8', maxBuffer: 64 << 20 });
const names = listing.split('\n').filter((name) => name !== '' && !name.endsWith('/'));
const known = (process.env['KNOWN_SECRETS'] ?? '').split(',').filter((v) => v.length >= 16);
const problems = [];
let anon = 0;

for (const name of names) {
  const text = execFileSync('unzip', ['-p', apk, name], { maxBuffer: 512 << 20 }).toString(
    'latin1',
  );
  // A real key value (31 characters after the prefix), not the prefix the library checks for.
  // Hermes stores string literals back to back, so the bare "sb_secret_" literal runs into
  // the next string; a shorter run is that, not a key.
  if (/sb_secret_[\w-]{30,}/.test(text)) problems.push(`${name}: secret key (sb_secret_)`);
  known.forEach((value, i) => {
    if (text.includes(value)) problems.push(`${name}: KNOWN_SECRETS value ${i + 1}`);
  });
  for (const match of text.matchAll(JWT)) {
    try {
      const payload = JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8'));
      if (payload.role === 'anon') anon++;
      else if (payload.role) problems.push(`${name}: ${payload.role} key`);
    } catch {
      // Not a JWT.
    }
  }
}

if (problems.length > 0) {
  console.error(`Server-side keys found in ${apk}:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(
  `check-apk-secrets: ${names.length} files, no server-side key; anon keys found: ${anon}; ` +
    `exact values checked: ${known.length}`,
);
