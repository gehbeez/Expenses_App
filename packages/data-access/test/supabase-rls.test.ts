/**
 * EP-019: cloud schema, RLS and triggers, against the local Supabase stack only
 * (http://127.0.0.1:54321, ADR-008). Plan: docs/architecture/ep-019-plan.md, section 8.
 *
 *   pnpm supabase start && pnpm supabase db reset
 *   pnpm --filter @expense-planner/data-access test:supabase
 *
 * Rows of financial tables are seeded with the service role, standing in for the
 * EP-021 push function. Not part of `pnpm test`.
 */
import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const env = process.env as Record<string, string | undefined>;
const url = env['SUPABASE_URL'] ?? '';
const anonKey = env['SUPABASE_ANON_KEY'] ?? '';
const serviceKey = env['SUPABASE_SERVICE_ROLE_KEY'] ?? '';
if (!url.startsWith('http://127.0.0.1:') || !anonKey || !serviceKey) {
  throw new Error('Run against the local stack only; see vitest.supabase.config.ts.');
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, options);
const anon = createClient(url, anonKey, options);

const SETTINGS = [
  'profiles',
  'wallets',
  'categories',
  'budgets',
  'templates',
  'exchange_rates',
  'recurring_rules',
  'recurring_rule_versions',
  'record_links',
  'people',
  // EP-095 (ADR-041): goals are settings-class records.
  'goals',
  'goal_entries',
  // EP-039 (ADR-045): tags and events are settings-class records.
  'tags',
  'events',
  // EP-053 (Batch 8, D4): Home preferences are settings-class records.
  'dashboard_preferences',
  // EP-038 PR B: repayment schedules plan only and never post.
  'debt_schedule_versions',
  'debt_schedule_items',
  // Batch 11: member budgets, cards, wallet details and the household are settings-class records.
  'member_budgets',
  'payment_cards',
  'wallet_details',
  'household',
  // EP-017 (ADR-052): receipts post nothing and are settings-class records.
  'receipts',
  // EP-045 (ADR-053): merchants and products post nothing.
  'merchants',
  'products',
  // EP-042 (ADR-023): valuations and ownership changes post nothing.
  'asset_valuations',
  'asset_ownership',
  // EP-042 part 2 (ADR-029): damage records post nothing.
  'asset_events',
  // EP-043 (ADR-031): manual gold prices post nothing.
  'holding_prices',
  // EP-103 (D8): the profile settings that sync post nothing.
  'profile_settings',
] as const;
const FINANCIAL = [
  // EP-017 (ADR-022): a purchase paid from several wallets is a ledger record.
  'transaction_groups',
  'transactions',
  'transfers',
  'movements',
  'refunds',
  'recurring_occurrences',
  'debts',
  'debt_settlements',
  // EP-042 (ADR-019): an asset is written only with its cash, by the asset commands.
  'assets',
  // EP-043 (ADR-031): a holding and its trades are written only by the holding commands.
  'holdings',
  'holding_trades',
] as const;
const APPEND_ONLY = ['ledger_entries', 'record_revisions', 'processed_commands'] as const;
const VERSIONED = [...SETTINGS, ...FINANCIAL];
const ALL = [...SETTINGS, ...FINANCIAL, ...APPEND_ONLY];
type Table = (typeof ALL)[number];

interface User {
  id: string;
  client: SupabaseClient;
}

const run = crypto.randomUUID().slice(0, 8);

/**
 * Runs a read-only catalog query in the local stack's database container (project_id
 * `expense-planner`, supabase/config.toml), one row per line, columns split by `|`.
 */
function catalog(query: string): string[][] {
  const out = execFileSync(
    'docker',
    ['exec', 'supabase_db_expense-planner', 'psql', '-U', 'postgres', '-tAc', query],
    { encoding: 'utf8' },
  );
  return out
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => line.split('|'));
}

async function createUser(name: string): Promise<User> {
  const email = `${name}-${run}@example.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const client = createClient(url, anonKey, options);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { id: created.data.user.id, client };
}

/** A record's `data`, with the fields the promoted columns read. */
function recordData(table: Table, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-11-10T09:00:00.000Z';
  const id = crypto.randomUUID();
  const base: Record<string, unknown> = {
    id,
    ownerId: crypto.randomUUID(), // the local profile id, unrelated to owner_id
    createdAt: now,
    schemaVersion: 1,
    deviceId: crypto.randomUUID(),
  };
  if (!APPEND_ONLY.includes(table as never)) {
    Object.assign(base, { updatedAt: now, version: 0, deletedAt: null });
  }
  const occurred = { occurredAt: now, occurredTz: 'Asia/Riyadh', occurredLocalDate: '2026-11-10' };
  const byTable: Partial<Record<Table, Record<string, unknown>>> = {
    recurring_rule_versions: { ruleId: crypto.randomUUID() },
    record_links: { sourceId: crypto.randomUUID(), targetId: crypto.randomUUID() },
    transactions: { ...occurred, walletId: crypto.randomUUID() },
    transfers: { ...occurred },
    movements: { ...occurred, walletId: crypto.randomUUID() },
    refunds: { ...occurred, walletId: crypto.randomUUID(), originalTransactionId: null },
    recurring_occurrences: {
      ruleId: crypto.randomUUID(),
      scheduledDate: '2026-11-10',
      status: 'pending',
    },
    ledger_entries: { ...occurred, walletId: crypto.randomUUID(), sourceId: crypto.randomUUID() },
    record_revisions: { recordId: crypto.randomUUID() },
    debts: { ...occurred },
    debt_settlements: { ...occurred, debtId: crypto.randomUUID() },
    debt_schedule_versions: { debtId: crypto.randomUUID() },
    debt_schedule_items: { debtId: crypto.randomUUID() },
    goal_entries: { goalId: crypto.randomUUID() },
    member_budgets: { personId: crypto.randomUUID() },
    payment_cards: { walletId: crypto.randomUUID() },
    wallet_details: { walletId: crypto.randomUUID() },
    receipts: { transactionId: crypto.randomUUID(), groupId: null },
  };
  return { ...base, ...byTable[table], ...extra };
}

/** A full row for inserting; `owner` is left out when undefined. */
function row(table: Table, owner: string | undefined, extra: Record<string, unknown> = {}) {
  const data = recordData(table, extra);
  const r: Record<string, unknown> = { data };
  if (owner !== undefined) r['owner_id'] = owner;
  if (table === 'processed_commands') r['key'] = `key-${crypto.randomUUID()}`;
  else r['id'] = data['id'];
  if (VERSIONED.includes(table as never)) r['version'] = data['version'];
  return r;
}

const keyOf = (table: Table) => (table === 'processed_commands' ? 'key' : 'id');

async function seed(table: Table, owner: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await admin
    .from(table)
    .insert(row(table, owner, extra))
    .select()
    .single<Record<string, unknown>>();
  if (error) throw new Error(`${table}: ${error.message}`);
  return data;
}

async function count(client: SupabaseClient, table: Table, owner: string) {
  const { data, error } = await client.from(table).select('owner_id').eq('owner_id', owner);
  if (error) throw new Error(`${table}: ${error.message}`);
  return data.length;
}

let a: User;
let b: User;
const seeded = new Map<Table, Record<string, unknown>>();

beforeAll(async () => {
  [a, b] = await Promise.all([createUser('a'), createUser('b')]);
  for (const table of ALL) seeded.set(table, await seed(table, a.id));
});

afterAll(async () => {
  for (const user of [a, b]) if (user) await admin.rpc('purge_owner', { target: user.id });
});

describe('EP-019 cloud schema', () => {
  it('1. a user reads only their own rows', async () => {
    for (const table of ALL) {
      const { data, error } = await b.client.from(table).select('*');
      expect(error, table).toBeNull();
      expect(data, table).toEqual([]);
      expect(await count(a.client, table, a.id), table).toBe(1);
    }
  });

  it("2. a user cannot update another user's settings rows, nor their own (EP-021, D3)", async () => {
    for (const table of SETTINGS) {
      const target = seeded.get(table)!;
      for (const client of [b.client, a.client]) {
        const { data, error } = await client
          .from(table)
          .update({ version: 1, data: { ...(target['data'] as object), version: 1 } })
          .eq('id', target['id'])
          .select();
        expect(error ?? (data?.length === 0 ? null : 'changed'), table).not.toBeNull();
      }
    }
    const { data } = await admin
      .from('wallets')
      .select('version')
      .eq('id', seeded.get('wallets')!['id'])
      .single();
    expect(data?.version).toBe(0);
  });

  it('3. clients cannot insert settings rows; writes come through sync-push (EP-021, D3)', async () => {
    for (const table of SETTINGS) {
      const spoofed = await b.client.from(table).insert(row(table, a.id));
      expect(spoofed.error, table).not.toBeNull();
      const own = await b.client.from(table).insert(row(table, undefined));
      expect(own.error, table).not.toBeNull();
      expect(await count(admin, table, b.id), table).toBe(0);
    }
  });

  it('4. financial tables are read-only for clients', async () => {
    for (const table of [...FINANCIAL, ...APPEND_ONLY]) {
      const inserted = await a.client.from(table).insert(row(table, a.id));
      expect(inserted.error, table).not.toBeNull();
      const target = seeded.get(table)!;
      const updated = await a.client
        .from(table)
        .update({ data: target['data'] })
        .eq(keyOf(table), target[keyOf(table)])
        .select();
      expect(
        updated.error ?? (updated.data?.length === 0 ? null : 'changed'),
        table,
      ).not.toBeNull();
    }
  });

  it('5. append-only tables reject update and delete for every role', async () => {
    for (const table of APPEND_ONLY) {
      const target = seeded.get(table)!;
      const key = keyOf(table);
      const updated = await admin.from(table).update({ data: target['data'] }).eq(key, target[key]);
      expect(updated.error?.message, table).toMatch(/immutable/);
      const deleted = await admin.from(table).delete().eq(key, target[key]);
      expect(deleted.error?.message, table).toMatch(/tombstoned, not deleted/);
      const own = await a.client.from(table).delete().eq(key, target[key]);
      expect(own.error, table).not.toBeNull();
    }
  });

  it('6. no row is physically deleted; a tombstone update works', async () => {
    for (const table of VERSIONED) {
      const target = seeded.get(table)!;
      const own = await a.client.from(table).delete().eq('id', target['id']);
      expect(own.error, table).not.toBeNull();
      const service = await admin.from(table).delete().eq('id', target['id']);
      expect(service.error?.message, table).toMatch(/tombstoned, not deleted/);
      expect(await count(admin, table, a.id), table).toBeGreaterThan(0);
    }
    const wallet = await seed('wallets', a.id);
    const deletedAt = '2026-11-10T10:00:00.000Z';
    // Writes come through apply_push with the service role (EP-021); the triggers still hold.
    const tomb = await admin
      .from('wallets')
      .update({ version: 1, data: { ...(wallet['data'] as object), version: 1, deletedAt } })
      .eq('id', wallet['id'])
      .select('deleted_at')
      .single();
    expect(tomb.error).toBeNull();
    expect(new Date(tomb.data!.deleted_at as string).toISOString()).toBe(deletedAt);
  });

  it('7. an update must raise the version by exactly one', async () => {
    const wallet = await seed('wallets', a.id);
    const data = wallet['data'] as Record<string, unknown>;
    const update = (version: number) =>
      admin
        .from('wallets')
        .update({ version, data: { ...data, version } })
        .eq('id', wallet['id']);
    expect((await update(0)).error?.message).toMatch(/VERSION_CONFLICT/);
    expect((await update(2)).error?.message).toMatch(/VERSION_CONFLICT/);
    expect((await update(1)).error).toBeNull();
    const newId = crypto.randomUUID();
    const moved = await admin
      .from('wallets')
      .update({ id: newId, version: 2, data: { ...data, id: newId, version: 2 } })
      .eq('id', wallet['id']);
    expect(moved.error?.message).toMatch(/IMMUTABLE_KEY/);
    const reowned = await admin
      .from('wallets')
      .update({ owner_id: b.id, version: 2, data: { ...data, version: 2 } })
      .eq('id', wallet['id']);
    expect(reowned.error?.message).toMatch(/IMMUTABLE_KEY/);
  });

  it('8. server_seq is set by the server and rises on every change', async () => {
    const inserted = await admin
      .from('categories')
      .insert({ ...row('categories', a.id), server_seq: -5 })
      .select()
      .single<Record<string, unknown>>();
    expect(inserted.error).toBeNull();
    const first = inserted.data!.server_seq as number;
    expect(first).toBeGreaterThan(0);
    const data = inserted.data!.data as Record<string, unknown>;
    const updated = await admin
      .from('categories')
      .update({ version: 1, data: { ...data, version: 1 }, server_seq: 0 })
      .eq('id', inserted.data!.id)
      .select('server_seq')
      .single();
    expect(updated.error).toBeNull();
    expect(updated.data!.server_seq as number).toBeGreaterThan(first);
  });

  it('9. purge_owner removes one user and all their rows, and nothing else', async () => {
    const c = await createUser('c');
    for (const table of ALL) await seed(table, c.id);

    const byUser = await a.client.rpc('purge_owner', { target: c.id });
    expect(byUser.error).not.toBeNull();
    const direct = await admin.auth.admin.deleteUser(c.id);
    expect(direct.error).not.toBeNull();

    const purged = await admin.rpc('purge_owner', { target: c.id });
    expect(purged.error).toBeNull();
    for (const table of ALL) {
      expect(await count(admin, table, c.id), table).toBe(0);
      expect(await count(admin, table, a.id), table).toBeGreaterThan(0);
    }
    const gone = await admin.auth.admin.getUserById(c.id);
    expect(gone.data.user).toBeNull();
  });

  it('10. anonymous requests read nothing and write nothing', async () => {
    for (const table of ALL) {
      const read = await anon.from(table).select('*');
      expect(read.data ?? [], table).toEqual([]);
      const write = await anon.from(table).insert(row(table, a.id));
      expect(write.error, table).not.toBeNull();
    }
  });

  it('11. idempotency keys are per owner', async () => {
    const key = `k1-${run}`;
    for (const user of [a, b]) {
      const { error } = await admin
        .from('processed_commands')
        .insert({ ...row('processed_commands', user.id), key });
      expect(error).toBeNull();
    }
    for (const user of [a, b]) {
      const { data } = await user.client
        .from('processed_commands')
        .select('owner_id')
        .eq('key', key);
      expect(data).toEqual([{ owner_id: user.id }]);
    }
  });

  it('13. EP-100: only the intended unique indexes exist, and no index is there twice', () => {
    // Each table's primary key, plus the rules a table is meant to have. A copied rule (for
    // example through LIKE ... INCLUDING ALL) fails here.
    const intended = new Set([
      'household.household_owner_id_idx',
      'profiles.profiles_one_active_per_owner',
      'wallet_details.wallet_details_one_per_wallet',
    ]);
    const unique = catalog(
      `SELECT tablename, indexname FROM pg_indexes
        WHERE schemaname = 'public' AND indexdef LIKE 'CREATE UNIQUE INDEX%'
        ORDER BY 1, 2`,
    )
      .map(([table, index]) => `${table}.${index}`)
      .filter((name) => !name.endsWith('_pkey'));
    expect(unique).toEqual([...intended]);
    const twice = catalog(
      `SELECT tablename, regexp_replace(indexdef, 'INDEX \\S+ ON', 'INDEX ON') AS shape
         FROM pg_indexes WHERE schemaname = 'public'
        GROUP BY 1, 2 HAVING count(*) > 1`,
    );
    expect(twice).toEqual([]);
  });

  it('14. EP-100: an account holds several people, debts and payments; others see none', async () => {
    const tables = ['people', 'debts', 'debt_settlements'] as const;
    for (const table of tables) {
      // One was seeded for a in beforeAll; two more, as live rows.
      await seed(table, a.id);
      await seed(table, a.id);
      expect(await count(a.client, table, a.id), table).toBe(3);
      expect(await count(b.client, table, a.id), table).toBe(0);
      const update = await b.client
        .from(table)
        .update({ data: recordData(table) })
        .eq('owner_id', a.id)
        .select();
      expect(update.data ?? [], table).toEqual([]);
      expect(await count(admin, table, a.id), table).toBe(3);
    }
  });

  it('12. records round-trip as JSONB, unknown fields included', async () => {
    const tables: Table[] = [
      'transactions',
      'transfers',
      'movements',
      'refunds',
      'recurring_rules',
      'exchange_rates',
    ];
    for (const table of tables) {
      const written = row(table, a.id, { fieldFromNewerApp: { nested: [1, 'two', null] } });
      expect((await admin.from(table).insert(written)).error, table).toBeNull();
      const read = await a.client.from(table).select('data').eq('id', written['id']).single();
      expect(read.error, table).toBeNull();
      expect(read.data!.data, table).toEqual(written['data']);
    }
  });
});
