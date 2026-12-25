/**
 * EP-023 PR A: the admin server, against the local Supabase stack only (ADR-008). Plan:
 * docs/architecture/ep-023-plan.md (revision 2), done-when 1 to 6 and section 6.
 *
 *   pnpm supabase stop && pnpm supabase start && pnpm supabase db reset
 *   pnpm --filter @expense-planner/sync test:supabase
 *
 * Sessions are made over the auth server's REST API: an email code, then for admins an
 * authenticator-app factor whose codes are worked out here (RFC 6238), so no dependency is added.
 */
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { CloudFailure, type Uuid } from '@expense-planner/contracts';
import {
  CloudStateRepository,
  LedgerStore,
  PersonRepository,
  ProfileRepository,
  TransactionRepository,
  CategoryRepository,
  WalletRepository,
  recordingStore,
  uuidV7Generator,
  webCryptoRandom,
} from '@expense-planner/data-access';
import { openSqliteStore } from '@expense-planner/data-access/sqlite';
import { SupabaseCloudAccount } from '@expense-planner/data-access/supabase';
import { nodeSqliteDriver } from '../../data-access/test/nodeSqliteDriver.ts';
import { PostgrestService } from '../src/postgrestReader.ts';
import { SyncEngine } from '../src/index.ts';

const env = process.env as Record<string, string | undefined>;
const url = env['SUPABASE_URL'] ?? '';
const anonKey = env['SUPABASE_ANON_KEY'] ?? '';
const serviceKey = env['SUPABASE_SERVICE_ROLE_KEY'] ?? '';
const mailUrl = env['SUPABASE_MAIL_URL'] ?? 'http://127.0.0.1:54324';
if (!url.startsWith('http://127.0.0.1:') || !anonKey || !serviceKey) {
  throw new Error('Run against the local stack only; see vitest.supabase.config.ts.');
}
const service = new PostgrestService({ url, serviceKey });
const run = crypto.randomUUID().slice(0, 8);
const ids = uuidV7Generator(webCryptoRandom());
const clock = { now: () => new Date().toISOString() };
const TZ = 'Asia/Riyadh';
const users: Uuid[] = [];

type Role = 'support' | 'operations' | 'platform' | 'auditor';
type Json = Record<string, unknown>;

// ---------------------------------------------------------------------------------------------
// RFC 6238 (TOTP, SHA-1, 30 s, 6 digits), as an authenticator app works it out.
// ---------------------------------------------------------------------------------------------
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

export function totp(secret: Buffer, seconds: number, digits = 6): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(seconds / 30)));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  const value = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(value).padStart(digits, '0');
}

// ---------------------------------------------------------------------------------------------
// Sessions and calls
// ---------------------------------------------------------------------------------------------
async function codeFor(email: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = (await (
      await fetch(`${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json()) as { messages: { ID: string }[] };
    const latest = search.messages[0];
    if (latest) {
      const message = (await (await fetch(`${mailUrl}/api/v1/message/${latest.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(message.Text)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no code arrived for ${email}`);
}

async function auth(path: string, body: unknown, token?: string): Promise<Json> {
  const response = await fetch(`${url}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = (await response.json()) as Json;
  if (!response.ok) throw new Error(`auth ${path}: ${response.status} ${JSON.stringify(json)}`);
  return json;
}

interface Session {
  email: string;
  id: Uuid;
  token: string;
}

/** An account signed in with an email code (aal1). */
async function signIn(name: string): Promise<Session> {
  const email = `${name}-${run}@example.test`;
  await auth('otp', { email, create_user: true });
  const signed = await auth('verify', { email, token: await codeFor(email), type: 'email' });
  const id = (signed['user'] as { id: Uuid }).id;
  users.push(id);
  return { email, id, token: signed['access_token'] as string };
}

/** Enrolls an authenticator-app factor and verifies it: the session moves to aal2 (D4). */
async function secondFactor(session: Session): Promise<Session> {
  const factor = await auth(
    'factors',
    { factor_type: 'totp', friendly_name: 'test' },
    session.token,
  );
  const secret = base32((factor['totp'] as { secret: string }).secret);
  const challenge = await auth(`factors/${factor['id'] as string}/challenge`, {}, session.token);
  const verified = await auth(
    `factors/${factor['id'] as string}/verify`,
    { challenge_id: challenge['id'], code: totp(secret, Date.now() / 1000) },
    session.token,
  );
  return { ...session, token: verified['access_token'] as string };
}

async function grant(email: string, role: Role, granted = true): Promise<Json> {
  return service.rpc<Json>('admin_grant_role', {
    p_email: email,
    p_role: role,
    p_granted: granted,
  });
}

/** An admin with the roles given, signed in with the second factor unless `aal1`. */
async function admin(name: string, roles: Role[], options: { aal1?: boolean } = {}) {
  const session = await signIn(name);
  for (const role of roles) await grant(session.email, role);
  return options.aal1 ? session : secondFactor(session);
}

/** An RPC as the caller; `status` is the HTTP status, `body` the parsed answer. */
async function rpc(token: string | null, name: string, args: Json = {}) {
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token ?? anonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  return { status: response.status, text, body: (text ? JSON.parse(text) : null) as Json };
}

async function action(token: string, body: Json) {
  const response = await fetch(`${url}/functions/v1/admin-action`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Json };
}

/** A query in the local stack's database container, as the database owner. */
function sql(query: string): string {
  return execFileSync(
    'docker',
    [
      'exec',
      'supabase_db_expense-planner',
      'psql',
      '-U',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-tAc',
      query,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

function sqlFails(query: string): string {
  try {
    sql(query);
  } catch (error) {
    return String((error as { stderr?: string }).stderr ?? error);
  }
  throw new Error(`expected to fail: ${query}`);
}

// ---------------------------------------------------------------------------------------------
// A user's device with financial data, linked and synced
// ---------------------------------------------------------------------------------------------
class MemoryStore {
  items = new Map<string, string>();
  getItem(key: string) {
    return Promise.resolve(this.items.get(key) ?? null);
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
    return Promise.resolve();
  }
  removeItem(key: string) {
    this.items.delete(key);
    return Promise.resolve();
  }
}

async function cloudAccount(name: string) {
  const email = `${name}-${run}@example.test`;
  const account = new SupabaseCloudAccount({ url, anonKey, storage: new MemoryStore() });
  await account.requestCode(email);
  const user = await account.verifyCode(email, await codeFor(email));
  users.push(user.id);
  return { email, account, user };
}

const MARK = `Leak-${run}`;
const AMOUNT = 987_654;

async function userDevice(name: string) {
  const cloud = await cloudAccount(name);
  const profileId = ids.newId();
  const raw = await openSqliteStore(nodeSqliteDriver(':memory:'));
  const store = recordingStore(raw, ids);
  const ctx = { ownerId: profileId, deviceId: ids.newId(), ids, now: clock.now };
  const ledger = new LedgerStore(store, profileId, ids);
  const profiles = new ProfileRepository(store, ctx);
  const wallets = new WalletRepository(store, ledger, ctx);
  const transactions = new TransactionRepository(store, ledger, ctx);
  await profiles.createWithDefaults({
    name: `Owner ${MARK}`,
    locale: 'en',
    baseCurrency: 'SAR',
    timeZone: TZ,
  });
  const wallet = await wallets.create({
    name: `Wallet ${MARK}`,
    currency: 'SAR',
    type: 'bank',
    icon: null,
    openingMinor: 1_234_567,
    occurredAt: '2026-12-01T09:00:00.000Z',
    occurredTz: TZ,
    occurredLocalDate: '2026-12-01',
  });
  const categoryId = (await new CategoryRepository(store, ctx).list({ kind: 'expense' }))[0]!.id;
  const expense = (note: string) =>
    transactions.record(
      {
        transactionId: ids.newId(),
        kind: 'expense',
        walletId: wallet.id,
        categoryId,
        amountMinor: AMOUNT,
        note,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: '2026-12-02T09:00:00.000Z',
        occurredTz: TZ,
        occurredLocalDate: '2026-12-02',
      },
      ids.newId(),
    );
  await expense(`Note ${MARK}`);
  await new PersonRepository(store, ctx).create(ids.newId(), {
    name: `Person ${MARK}`,
    phone: '+966 55 123 4567',
    note: `Private ${MARK}`,
    groupKey: null,
    customGroup: null,
  });
  expect(await cloud.account.insertProfile((await profiles.get())!)).toBe('inserted');
  await new CloudStateRepository(store, ids).setLink({
    userId: cloud.user.id,
    email: cloud.email,
    profileId,
    linkedAt: clock.now(),
    awaitingData: false,
  });
  const engine = new SyncEngine(store.unrecorded, cloud.account, clock);
  expect(await engine.sync()).toMatchObject({ status: 'synced' });
  return {
    ...cloud,
    profileId,
    engine,
    expense,
    outbox: () => raw.transaction((tx) => tx.listSyncItems('outbox')),
  };
}

/** Every value of the account's cloud rows that could identify its finances. */
function financialValues(owner: Uuid): string[] {
  const tables = sql(
    `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'owner_id'
     WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`,
  ).split('\n');
  expect(tables.length).toBeGreaterThan(40);
  const values = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === 'string') {
      // Record ids, names, notes and phone numbers. Timestamps, the account id (which the lookup
      // shows by design) and plain keys such as a category's seed key ("health") are left out,
      // as admin texts use the same words.
      const key = /^[a-z][A-Za-z.]*$/.test(value);
      if (value.length >= 6 && !key && value !== owner && !/^\d{4}-\d{2}-\d{2}/.test(value)) {
        values.add(value);
      }
    } else if (typeof value === 'number') {
      if (Math.abs(value) >= 10_000) values.add(String(value));
    } else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  for (const table of tables) {
    const rows = sql(
      `SELECT coalesce(json_agg(to_jsonb(t) - 'owner_id' - 'server_seq' - 'deleted_at'), '[]')
         FROM public.${table} t WHERE owner_id = '${owner}'`,
    );
    walk(JSON.parse(rows));
  }
  return [...values];
}

afterAll(async () => {
  for (const id of users) await service.rpc('purge_owner', { target: id });
});

// ---------------------------------------------------------------------------------------------

describe('EP-023: the TOTP helper', () => {
  it('matches the RFC 6238 SHA-1 test vectors', () => {
    const secret = Buffer.from('12345678901234567890');
    expect(base32('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')).toEqual(secret);
    expect(totp(secret, 59, 8)).toBe('94287082');
    expect(totp(secret, 1111111109, 8)).toBe('07081804');
    expect(totp(secret, 2000000000, 8)).toBe('69279037');
  });
});

describe('EP-023 admin server against the local stack', () => {
  it('1. every admin function refuses without the role, or with the role but no second factor', async () => {
    const plain = await signIn('plain');
    const support1 = await admin('support-aal1', ['support'], { aal1: true });
    const support = await admin('support', ['support']);
    const operations = await admin('operations', ['operations']);
    const platform = await admin('platform', ['platform']);
    const auditor = await admin('auditor', ['auditor']);
    const calls: { name: string; args: Json; role: Role }[] = [
      { name: 'admin_lookup_account', args: { query: plain.email }, role: 'support' },
      {
        name: 'admin_set_account_status',
        args: { target: plain.id, new_status: 'suspended', reason: 'other' },
        role: 'support',
      },
      { name: 'admin_sync_health', args: {}, role: 'operations' },
      { name: 'admin_get_config', args: {}, role: 'platform' },
      { name: 'admin_set_min_data_format', args: { value: 1 }, role: 'platform' },
      { name: 'admin_audit_log', args: { before_id: null, max_rows: 5 }, role: 'auditor' },
    ];
    const byRole = { support, operations, platform, auditor };
    for (const call of calls) {
      // Not signed in: the function is not even granted.
      expect((await rpc(null, call.name, call.args)).status, call.name).not.toBe(200);
      // Signed in without a role, or with the role at aal1: FORBIDDEN.
      expect((await rpc(plain.token, call.name, call.args)).body, call.name).toEqual({
        error: 'FORBIDDEN',
      });
      if (call.role === 'support') {
        expect((await rpc(support1.token, call.name, call.args)).body).toEqual({
          error: 'FORBIDDEN',
        });
      }
      // Every other role, at aal2: FORBIDDEN.
      for (const [role, session] of Object.entries(byRole)) {
        if (role === call.role) continue;
        expect(
          (await rpc(session.token, call.name, call.args)).body,
          `${call.name} as ${role}`,
        ).toEqual({ error: 'FORBIDDEN' });
      }
    }
    // The right role at aal2 is allowed. The status call is left out here: test 5 covers it.
    expect(
      (await rpc(support.token, 'admin_lookup_account', { query: plain.email })).body,
    ).toMatchObject({
      account: { id: plain.id, email: plain.email, status: 'active', isAdmin: false },
    });
    expect((await rpc(operations.token, 'admin_sync_health')).body).toHaveProperty('synced24h');
    expect((await rpc(platform.token, 'admin_get_config')).body).toEqual({ minDataFormat: 1 });
    const log = (await rpc(auditor.token, 'admin_audit_log', { before_id: null, max_rows: 200 }))
      .body as { events: Json[] };
    // Failed role checks are logged (D8): the plain user's attempts, with no detail of the data.
    const denied = log.events.filter((e) => e['action'] === 'denied' && e['actorId'] === plain.id);
    expect(denied.map((e) => (e['details'] as Json)['attempted']).sort()).toEqual(
      [
        'account.lookup',
        'account.suspended',
        'audit.read',
        'config.minDataFormat',
        'config.read',
        'sync.health',
      ].sort(),
    );
    expect(
      log.events.some(
        (e) =>
          e['action'] === 'denied' &&
          e['actorId'] === support1.id &&
          (e['details'] as Json)['aal'] === 'aal1',
      ),
    ).toBe(true);
    // Nothing changed for the plain user.
    expect(
      sql(`SELECT count(*) FROM admin_private.account_status WHERE owner_id = '${plain.id}'`),
    ).toBe('0');
  });

  it('2. roles: only the server script grants them, an admin sees its own, and grants are logged', async () => {
    const support = await admin('grant-support', ['support']);
    const other = await signIn('grant-target');
    // Clients cannot call the grant function, admins included.
    expect(
      (
        await rpc(support.token, 'admin_grant_role', {
          p_email: other.email,
          p_role: 'auditor',
          p_granted: true,
        })
      ).status,
    ).not.toBe(200);
    expect(await grant(other.email, 'auditor')).toEqual({ accountId: other.id, changed: true });
    expect(await grant(other.email, 'auditor')).toEqual({ accountId: other.id, changed: false });
    expect(await grant(other.email, 'nope' as Role)).toEqual({ error: 'INVALID_ROLE' });
    expect(await grant('nobody-' + run + '@example.test', 'auditor')).toEqual({
      error: 'NOT_FOUND',
    });
    expect((await rpc(other.token, 'admin_my_roles')).body).toEqual({
      roles: ['auditor'],
      aal: 'aal1',
    });
    expect((await rpc(support.token, 'admin_my_roles')).body).toEqual({
      roles: ['support'],
      aal: 'aal2',
    });
    expect(await grant(other.email, 'auditor', false)).toEqual({
      accountId: other.id,
      changed: true,
    });
    expect((await rpc(other.token, 'admin_my_roles')).body).toEqual({ roles: [], aal: 'aal1' });
    expect(
      sql(
        `SELECT string_agg(action || ':' || actor_kind || ':' || (details->>'role'), ',' ORDER BY id)
           FROM admin_private.audit_events WHERE target_id = '${other.id}'`,
      ),
    ).toBe('role.grant:script:auditor,role.remove:script:auditor');
    // Signing in is logged only with the second factor.
    expect((await rpc(other.token, 'admin_record_sign_in')).body).toEqual({ error: 'FORBIDDEN' });
    expect((await rpc(support.token, 'admin_record_sign_in')).body).toEqual({ ok: true });
  });

  it("3. admin data cannot be reached directly, and admins see no other owner's rows", async () => {
    const user = await userDevice('rls-owner');
    const support = await admin('rls-admin', ['support', 'operations', 'platform', 'auditor']);
    for (const table of ['roles', 'audit_events', 'account_status', 'sync_activity']) {
      const response = await fetch(`${url}/rest/v1/${table}?select=*`, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${support.token}`,
          'Accept-Profile': 'admin_private',
        },
      });
      expect(response.status, table).not.toBe(200);
    }
    for (const table of ['wallets', 'transactions', 'people', 'ledger_entries', 'profiles']) {
      const response = await fetch(`${url}/rest/v1/${table}?select=*&owner_id=eq.${user.user.id}`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${support.token}` },
      });
      expect(response.status, table).toBe(200);
      expect(await response.json(), table).toEqual([]);
    }
    // The admin's own pull is refused (D9), so it reaches no rows that way either.
    expect(
      (await rpc(support.token, 'pull_changes', { after: 0, max_rows: 1000 })).body,
    ).toMatchObject({
      rows: [],
      refused: 'adminAccount',
    });
  });

  it('4. no admin function returns financial data (done-when 3)', async () => {
    const user = await userDevice('leak');
    // A refusal, so the account has a last error too.
    sql(
      `INSERT INTO admin_private.account_status (owner_id, status) VALUES ('${user.user.id}', 'suspended')`,
    );
    await user.expense(`Second ${MARK}`);
    expect(await user.engine.sync()).toEqual({ status: 'paused', reason: 'accountSuspended' });
    const values = financialValues(user.user.id);
    expect(values).toContain(`Note ${MARK}`);
    expect(values).toContain(String(AMOUNT));
    expect(values).toContain(`Person ${MARK}`);
    expect(values).toContain(user.profileId);

    const all = await admin('leak-admin', ['support', 'operations', 'platform', 'auditor']);
    const answers = [
      await rpc(all.token, 'admin_lookup_account', { query: user.email }),
      await rpc(all.token, 'admin_lookup_account', { query: user.user.id }),
      await rpc(all.token, 'admin_sync_health'),
      await rpc(all.token, 'admin_get_config'),
      await rpc(all.token, 'admin_audit_log', { before_id: null, max_rows: 200 }),
      await rpc(all.token, 'admin_my_roles'),
      await rpc(all.token, 'admin_record_sign_in'),
    ];
    for (const answer of answers) {
      expect(answer.status).toBe(200);
      for (const value of values) expect(answer.text, value).not.toContain(value);
    }
    // The lookup gives the account and its sync state only (D5).
    expect(answers[0]!.body).toEqual(answers[1]!.body);
    expect(Object.keys(answers[0]!.body['account'] as Json).sort()).toEqual(
      [
        'createdAt',
        'email',
        'id',
        'isAdmin',
        'lastErrorAt',
        'lastErrorCode',
        'lastPullAt',
        'lastPushAt',
        'lastSignInAt',
        'profileLinked',
        'status',
        'statusChangedAt',
      ].sort(),
    );
    expect(answers[0]!.body['account']).toMatchObject({
      status: 'suspended',
      profileLinked: true,
      lastErrorCode: 'ACCOUNT_SUSPENDED',
    });
    // An unknown account is logged as a lookup that found nothing; no list exists.
    expect((await rpc(all.token, 'admin_lookup_account', { query: '' })).body).toEqual({
      account: null,
    });
    expect((await rpc(all.token, 'admin_lookup_account', { query: '%' })).body).toEqual({
      account: null,
    });
  });

  it('5. suspend stops sync and sign-in, restore resumes it; both are logged with their reason', async () => {
    const user = await userDevice('suspend');
    const support = await admin('suspend-admin', ['support']);
    const operations = await admin('suspend-ops', ['operations', 'auditor']);
    const before = Number(
      sql(`SELECT count(*) FROM public.transactions WHERE owner_id = '${user.user.id}'`),
    );

    // Wrong requests change nothing.
    expect(
      (
        await action(operations.token, {
          action: 'suspend',
          accountId: user.user.id,
          reason: 'abuse',
        })
      ).body,
    ).toEqual({ error: 'FORBIDDEN' });
    expect(
      (await action(support.token, { action: 'suspend', accountId: user.user.id })).body,
    ).toEqual({ error: 'INVALID_REASON' });
    expect(
      (await action(support.token, { action: 'suspend', accountId: support.id, reason: 'other' }))
        .body,
    ).toEqual({ error: 'SELF' });
    expect(
      (await action(support.token, { action: 'drop', accountId: user.user.id, reason: 'other' }))
        .status,
    ).toBe(400);

    expect(
      (
        await action(support.token, {
          action: 'suspend',
          accountId: user.user.id,
          reason: 'security',
        })
      ).body,
    ).toEqual({ status: 'suspended', changed: true, banApplied: true });
    // Repeating it writes nothing new and applies the ban again.
    expect(
      (
        await action(support.token, {
          action: 'suspend',
          accountId: user.user.id,
          reason: 'security',
        })
      ).body,
    ).toEqual({ status: 'suspended', changed: false, banApplied: true });

    // The device keeps its change and pauses; nothing reaches the server.
    await user.expense(`While suspended ${MARK}`);
    const waiting = (await user.outbox()).length;
    expect(waiting).toBeGreaterThan(0);
    expect(await user.engine.sync()).toEqual({ status: 'paused', reason: 'accountSuspended' });
    expect((await user.outbox()).length).toBe(waiting);
    expect(
      Number(sql(`SELECT count(*) FROM public.transactions WHERE owner_id = '${user.user.id}'`)),
    ).toBe(before);
    expect(await user.account.pull(0, 10)).toMatchObject({ rows: [], refused: 'accountSuspended' });
    // Signing in again is refused as suspended, not as a wrong code.
    const again = new SupabaseCloudAccount({ url, anonKey, storage: new MemoryStore() });
    // One code per email per second on the local stack.
    for (let attempt = 0; ; attempt++) {
      try {
        await again.requestCode(user.email);
        break;
      } catch (e) {
        if (!(e instanceof CloudFailure && e.problem === 'rateLimited' && attempt < 10)) throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    await expect(again.verifyCode(user.email, await codeFor(user.email))).rejects.toMatchObject({
      problem: 'suspended',
    });

    expect(
      (
        await action(support.token, {
          action: 'restore',
          accountId: user.user.id,
          reason: 'userRequest',
        })
      ).body,
    ).toEqual({ status: 'active', changed: true, banApplied: true });
    expect(await user.engine.sync()).toMatchObject({ status: 'synced' });
    expect(await user.outbox()).toEqual([]);
    expect(
      Number(sql(`SELECT count(*) FROM public.transactions WHERE owner_id = '${user.user.id}'`)),
    ).toBe(before + 1);

    const log = (await rpc(operations.token, 'admin_audit_log', { before_id: null, max_rows: 200 }))
      .body as {
      events: Json[];
    };
    const mine = log.events.filter(
      (e) => e['targetId'] === user.user.id && e['action'] !== 'account.lookup',
    );
    expect(
      mine.map((e) => [e['action'], e['actorId'], (e['details'] as Json)['reason']]).reverse(),
    ).toEqual([
      ['account.suspend', support.id, 'security'],
      ['account.restore', support.id, 'userRequest'],
    ]);
  });

  it('6. an admin account cannot link a profile or sync (D9)', async () => {
    const cloud = await cloudAccount('admin-device');
    await grant(cloud.email, 'auditor');
    const profileId = ids.newId();
    const raw = await openSqliteStore(nodeSqliteDriver(':memory:'));
    const store = recordingStore(raw, ids);
    const profiles = new ProfileRepository(store, {
      ownerId: profileId,
      deviceId: ids.newId(),
      ids,
      now: clock.now,
    });
    await profiles.createWithDefaults({
      name: null,
      locale: 'en',
      baseCurrency: 'SAR',
      timeZone: TZ,
    });
    const failure = await cloud.account
      .insertProfile((await profiles.get())!)
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(CloudFailure);
    expect((failure as CloudFailure).problem).toBe('adminAccount');
    expect(sql(`SELECT count(*) FROM public.profiles WHERE owner_id = '${cloud.user.id}'`)).toBe(
      '0',
    );
    expect(await cloud.account.pull(0, 10)).toMatchObject({ rows: [], refused: 'adminAccount' });
  });

  it('7. sync health counts outcomes without record data; a status without a ban still stops sync', async () => {
    const operations = await admin('health-ops', ['operations']);
    const before = (await rpc(operations.token, 'admin_sync_health')).body as {
      outcomes24h: Record<string, number>;
    };
    const user = await userDevice('health');
    // The ban failed, say: the status alone refuses the push through the gate.
    sql(
      `INSERT INTO admin_private.account_status (owner_id, status) VALUES ('${user.user.id}', 'suspended')`,
    );
    await user.expense(`Health ${MARK}`);
    expect(await user.engine.sync()).toEqual({ status: 'paused', reason: 'accountSuspended' });
    const after = (await rpc(operations.token, 'admin_sync_health')).body as {
      synced24h: number;
      suspended: number;
      outcomes24h: Record<string, number>;
      latestRefusals: Json[];
    };
    expect(after.synced24h).toBeGreaterThan(0);
    expect(after.suspended).toBeGreaterThan(0);
    expect(
      (after.outcomes24h['accepted'] ?? 0) - (before.outcomes24h['accepted'] ?? 0),
    ).toBeGreaterThanOrEqual(2);
    expect((after.outcomes24h['suspended'] ?? 0) - (before.outcomes24h['suspended'] ?? 0)).toBe(1);
    expect(after.latestRefusals).toContainEqual(
      expect.objectContaining({ accountId: user.user.id, code: 'ACCOUNT_SUSPENDED' }),
    );
    expect(Object.keys(after.latestRefusals[0]!).sort()).toEqual(['accountId', 'at', 'code']);
  });

  it('8. the minimum data format is set by platform admins, logged, and pauses older devices', async () => {
    const platform = await admin('format-platform', ['platform', 'auditor']);
    const user = await userDevice('format');
    try {
      expect((await rpc(platform.token, 'admin_set_min_data_format', { value: 0 })).body).toEqual({
        error: 'INVALID_VALUE',
      });
      expect((await rpc(platform.token, 'admin_set_min_data_format', { value: 999 })).body).toEqual(
        {
          minDataFormat: 999,
          changed: true,
        },
      );
      await user.expense(`Format ${MARK}`);
      expect(await user.engine.sync()).toEqual({ status: 'paused', reason: 'formatTooOld' });
    } finally {
      expect(
        (await rpc(platform.token, 'admin_set_min_data_format', { value: 1 })).body,
      ).toMatchObject({
        minDataFormat: 1,
      });
    }
    expect(await user.engine.sync()).toMatchObject({ status: 'synced' });
    const log = (await rpc(platform.token, 'admin_audit_log', { before_id: null, max_rows: 20 }))
      .body as {
      events: Json[];
    };
    const changes = log.events.filter(
      (e) => e['action'] === 'config.minDataFormat' && e['actorId'] === platform.id,
    );
    expect(changes.map((e) => e['details']).reverse()).toEqual([
      { from: 1, to: 999 },
      { from: 999, to: 1 },
    ]);
  });

  it('9. audit events cannot be changed or deleted, and outlive a purged account (done-when 5)', async () => {
    const support = await admin('audit-admin', ['support']);
    const user = await signIn('audit-target');
    await rpc(support.token, 'admin_lookup_account', { query: user.email });
    const count = sql(
      `SELECT count(*) FROM admin_private.audit_events WHERE target_id = '${user.id}'`,
    );
    expect(count).toBe('1');
    expect(
      sqlFails(`UPDATE admin_private.audit_events SET action = 'x' WHERE target_id = '${user.id}'`),
    ).toMatch(/cannot be changed or deleted/);
    expect(
      sqlFails(`DELETE FROM admin_private.audit_events WHERE target_id = '${user.id}'`),
    ).toMatch(/cannot be changed or deleted/);
    expect(sqlFails('TRUNCATE admin_private.audit_events')).toMatch(/cannot be changed or deleted/);
    await service.rpc('purge_owner', { target: user.id });
    expect(
      sql(`SELECT count(*) FROM admin_private.audit_events WHERE target_id = '${user.id}'`),
    ).toBe('1');
    // The service role cannot reach the admin tables either.
    const response = await fetch(`${url}/rest/v1/audit_events?select=*`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Accept-Profile': 'admin_private',
      },
    });
    expect(response.status).not.toBe(200);
  });
});
