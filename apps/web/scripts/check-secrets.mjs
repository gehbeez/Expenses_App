/* global process, Buffer, console */
// EP-020: fails the build if a client file holds a server-side Supabase key. Only the public
// anon key may be in a client (AGENTS.md: never expose service-role keys in clients).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'out';
const JWT = /eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g;
const problems = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(js|html|json|txt|map)$/.test(name)) check(path);
  }
}

function check(path) {
  const text = readFileSync(path, 'utf8');
  // A real key value, not the prefix the library checks for ("sb_secret_").
  if (/sb_secret_[\w-]{8,}/.test(text)) problems.push(`${path}: secret key (sb_secret_)`);
  for (const match of text.matchAll(JWT)) {
    try {
      const payload = JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8'));
      if (payload.role && payload.role !== 'anon') problems.push(`${path}: ${payload.role} key`);
    } catch {
      // Not a JWT.
    }
  }
}

walk(root);
if (problems.length > 0) {
  console.error(`Server-side keys found in client files:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`check-secrets: no server-side key in ${root}/`);
