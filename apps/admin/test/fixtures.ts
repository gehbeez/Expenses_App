// Test helpers for the admin E2E (EP-023 PR B), against the local Supabase stack only.
import { createHmac } from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { translate, type Language, type MessageKey } from '@expense-planner/ui';

const ROOT = fileURLToPath(new URL('../out/', import.meta.url));
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const MAIL = 'http://127.0.0.1:54324';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

async function findFile(pathname: string): Promise<string | null> {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  for (const candidate of [safe, join(safe, 'index.html')]) {
    const file = join(ROOT, candidate);
    if (!file.startsWith(ROOT)) return null;
    if ((await stat(file).catch(() => null))?.isFile()) return file;
  }
  return null;
}

/** Serves out/ on http://localhost, as the web specs do. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('http://localhost/**', async (route) => {
      const file = await findFile(new URL(route.request().url()).pathname);
      if (!file) return route.fulfill({ status: 404, body: 'not found' });
      await route.fulfill({
        status: 200,
        body: await readFile(file),
        headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' },
      });
    });
    await use(page);
  },
});
export { expect };

export const tr = (language: Language, key: MessageKey, params?: Record<string, string>) =>
  translate(language, key, params);

// ---------------------------------------------------------------------------------------------
// The local stack, from `supabase status` (never a cloud project, ADR-008).
// ---------------------------------------------------------------------------------------------
const status = JSON.parse(
  execSync('pnpm --silent supabase status -o json', { cwd: REPO, encoding: 'utf8' }),
) as { API_URL: string; SERVICE_ROLE_KEY: string };
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(status.API_URL)) throw new Error('not the local stack');
const API = status.API_URL;
const SERVICE = status.SERVICE_ROLE_KEY;
const serviceHeaders = {
  apikey: SERVICE,
  Authorization: `Bearer ${SERVICE}`,
  'Content-Type': 'application/json',
};

/** A confirmed account that has never signed in. */
export async function createUser(email: string): Promise<string> {
  const response = await fetch(`${API}/auth/v1/admin/users`, {
    method: 'POST',
    headers: serviceHeaders,
    body: JSON.stringify({ email, email_confirm: true }),
  });
  const body = (await response.json()) as { id?: string };
  if (!response.ok || !body.id) throw new Error(`createUser ${response.status}`);
  return body.id;
}

/** The account's second factors, from the auth server. */
export async function factorsOf(id: string): Promise<unknown[]> {
  const response = await fetch(`${API}/auth/v1/admin/users/${id}`, { headers: serviceHeaders });
  return ((await response.json()) as { factors?: unknown[] }).factors ?? [];
}

/** D3: roles only through the server script. */
export function grant(email: string, ...roles: string[]) {
  for (const role of roles) {
    execFileSync('node', ['scripts/admin-roles.mjs', 'grant', email, role], {
      cwd: REPO,
      stdio: 'ignore',
      env: { ...process.env, SUPABASE_URL: API, SUPABASE_SERVICE_ROLE_KEY: SERVICE },
    });
  }
}

export function stackSql(query: string): string {
  return execFileSync(
    'docker',
    ['exec', 'supabase_db_expense-planner', 'psql', '-U', 'postgres', '-tAc', query],
    { encoding: 'utf8' },
  ).trim();
}

async function codeFor(email: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = (await (
      await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json()) as { messages: { ID: string }[] };
    const latest = search.messages[0];
    if (latest) {
      const message = (await (await fetch(`${MAIL}/api/v1/message/${latest.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(message.Text)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no code for ${email}`);
}

// RFC 6238 (SHA-1, 30 s, 6 digits), as an authenticator app works it out; no dependency.
function base32(text: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of text.replace(/=+$/, '').toUpperCase()) {
    const v = alphabet.indexOf(c);
    if (v < 0) throw new Error('not base32');
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

const usedSteps = new Map<string, number>();

/** A code for the current 30 s step, waiting for the next step if this secret used it already. */
export async function totp(secret: string): Promise<string> {
  let step = Math.floor(Date.now() / 30_000);
  if (usedSteps.get(secret) === step) {
    await new Promise((resolve) => setTimeout(resolve, (step + 1) * 30_000 - Date.now() + 200));
    step += 1;
  }
  usedSteps.set(secret, step);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The email-code step; the second factor follows (or the account is turned away). */
export async function signInWithEmail(page: Page, email: string, language: Language = 'en') {
  await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, {
    method: 'DELETE',
  });
  await page.getByLabel(tr(language, 'admin.signIn.email')).fill(email);
  await page.getByRole('button', { name: tr(language, 'admin.signIn.send') }).click();
  await page.getByLabel(tr(language, 'admin.signIn.code')).fill(await codeFor(email));
  await page.getByRole('button', { name: tr(language, 'admin.signIn.verify') }).click();
}

/**
 * Signs in with the email code and the authenticator: enrolls on the first sign-in and returns
 * the key, or uses `secret` from an earlier one.
 */
export async function signIn(
  page: Page,
  email: string,
  secret?: string,
  language: Language = 'en',
): Promise<string> {
  await signInWithEmail(page, email, language);
  let key = secret;
  if (!key) {
    key = (await page.getByTestId('admin-mfa-secret').textContent()) ?? '';
    expect(key).toMatch(/^[A-Z2-7]+=*$/);
  } else {
    await expect(
      page.getByRole('heading', { name: tr(language, 'admin.mfa.title') }),
    ).toBeVisible();
    await expect(page.getByTestId('admin-mfa-secret')).toHaveCount(0);
  }
  await page.getByRole('textbox', { name: tr(language, 'admin.mfa.code') }).fill(await totp(key));
  await page.getByRole('button', { name: tr(language, 'admin.mfa.verify') }).click();
  await expect(page.getByTestId('admin-sign-out')).toBeVisible();
  await expect(page.getByRole('navigation', { name: tr(language, 'admin.nav') })).toBeVisible();
  return key;
}

export async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`),
  ).toEqual([]);
}

/** No page scrolls sideways (EP-069 layout guard). */
export async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}
