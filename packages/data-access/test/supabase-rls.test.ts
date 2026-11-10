/**
 * EP-019: Supabase RLS and tenant-isolation integration tests.
 *
 * Runs against the local Docker Supabase stack only — never a remote project (ADR-008).
 * Start the stack before running:
 *   pnpm supabase start && pnpm supabase db reset
 *
 * Environment variables (set by CI or by `supabase status` output locally):
 *   SUPABASE_URL             — http://127.0.0.1:54321
 *   SUPABASE_ANON_KEY        — the local anon JWT
 *   SUPABASE_SERVICE_ROLE_KEY — the local service-role JWT (bypasses RLS in queries,
 *                               but NOT in triggers)
 *
 * Test plan (7 cases per the approved EP-019 plan):
 *   1. Tenant isolation — read
 *   2. Tenant isolation — write (UPDATE / DELETE)
 *   3. Spoofing prevention (INSERT with another user's owner_id)
 *   4. Unauthenticated denial (anon client)
 *   5. Ledger and revision immutability (triggers block UPDATE / DELETE even for service-role)
 *   6. Command key isolation (processed_commands composite PK)
 *   7. JSONB round-trip (data column survives storage unchanged)
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const url = process.env['SUPABASE_URL'] ?? 'http://127.0.0.1:54321';
const anonKey = process.env['SUPABASE_ANON_KEY'] ?? '';
const serviceKey = process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? '';

if (!anonKey || !serviceKey) {
  throw new Error(
    'SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY must be set.\n' +
      'Run `pnpm supabase start` and copy the keys from `pnpm supabase status`.',
  );
}

/** Admin client that can create auth users (service-role, bypasses RLS in queries). */
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

/** Anon client — no session. */
const anon = createClient(url, anonKey, { auth: { persistSession: false } });

let userAClient: SupabaseClient;
let userBClient: SupabaseClient;
let userAId: string;
let userBId: string;

/** Sign in as a fresh test user and return an authenticated client. */
async function createTestUser(
  email: string,
  password: string,
): Promise<{ client: SupabaseClient; id: string }> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
  const id = data.user.id;
  const client = createClient(url, anonKey, { auth: { persistSession: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw new Error(`signIn failed: ${signInError.message}`);
  return { client, id };
}

/** Delete a test user so each run starts clean. */
async function deleteTestUser(id: string): Promise<void> {
  await admin.auth.admin.deleteUser(id);
}

/** Build a minimal valid record for any mutable table (data payload only). */
function minimalData(
  ownerId: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    ownerId,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
    version: 0,
    deletedAt: null,
    deviceId: crypto.randomUUID(),
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  const ts = Date.now();
  const a = await createTestUser(`user-a-${ts}@test.local`, 'pass-a-secure-123');
  const b = await createTestUser(`user-b-${ts}@test.local`, 'pass-b-secure-123');
  userAClient = a.client;
  userAId = a.id;
  userBClient = b.client;
  userBId = b.id;
});

afterAll(async () => {
  await deleteTestUser(userAId);
  await deleteTestUser(userBId);
});

// ---------------------------------------------------------------------------
// All mutable tables that carry owner_id (used in isolation tests 1 & 2).
// ---------------------------------------------------------------------------
const MUTABLE_TABLES = [
  'profiles',
  'wallets',
  'categories',
  'budgets',
  'templates',
  'recurring_rules',
  'exchange_rates',
] as const;

// ---------------------------------------------------------------------------
// Test case 1: Tenant isolation — read
// ---------------------------------------------------------------------------
describe('1. Tenant isolation — read', () => {
  it('User B receives 0 rows from every table that User A wrote', async () => {
    // User A inserts one row into each simple mutable table.
    for (const table of MUTABLE_TABLES) {
      const data = minimalData(userAId);
      const { error } = await userAClient.from(table).insert({ ...data, owner_id: userAId, data });
      expect(error, `insert into ${table}`).toBeNull();
    }

    // User B queries every table and must see nothing.
    for (const table of MUTABLE_TABLES) {
      const { data, error } = await userBClient.from(table).select('id');
      expect(error, `select from ${table} as user B`).toBeNull();
      expect(data, `${table} should be empty for user B`).toHaveLength(0);
    }
  });

  it('User B sees 0 rows in transactions, transfers, movements, refunds, record_links, recurring_rule_versions, recurring_occurrences', async () => {
    const now = new Date().toISOString();
    const walletId = crypto.randomUUID();
    const ruleId = crypto.randomUUID();

    const rows: Array<{ table: string; row: Record<string, unknown> }> = [
      {
        table: 'transactions',
        row: {
          owner_id: userAId,
          wallet_id: walletId,
          occurred_at: now,
          occurred_local_date: now.slice(0, 10),
          data: minimalData(userAId, {
            kind: 'expense',
            walletId,
            amountMinor: 100,
            currency: 'SAR',
            categoryId: null,
            note: null,
            priority: null,
            affectsBalance: true,
            inReports: true,
            status: 'posted',
            transferId: null,
          }),
        },
      },
      {
        table: 'transfers',
        row: {
          owner_id: userAId,
          occurred_at: now,
          data: minimalData(userAId, {
            fromWalletId: walletId,
            toWalletId: crypto.randomUUID(),
            fromAmountMinor: 100,
            toAmountMinor: 100,
            fromCurrency: 'SAR',
            toCurrency: 'SAR',
            rate: null,
            status: 'posted',
            feeTransactionId: null,
          }),
        },
      },
      {
        table: 'movements',
        row: {
          owner_id: userAId,
          wallet_id: walletId,
          occurred_at: now,
          data: minimalData(userAId, {
            walletId,
            amountMinor: 100,
            currency: 'SAR',
            purpose: 'DEBT_BORROW',
            subject: null,
            note: null,
            status: 'posted',
          }),
        },
      },
      {
        table: 'refunds',
        row: {
          owner_id: userAId,
          wallet_id: walletId,
          occurred_at: now,
          original_transaction_id: null,
          data: minimalData(userAId, {
            walletId,
            walletAmountMinor: 50,
            walletCurrency: 'SAR',
            appliedAmountMinor: 50,
            appliedCurrency: 'SAR',
            rate: null,
            rateDate: null,
            originalTransactionId: null,
            categoryId: crypto.randomUUID(),
            note: null,
            status: 'posted',
          }),
        },
      },
      {
        table: 'record_links',
        row: {
          owner_id: userAId,
          source_id: crypto.randomUUID(),
          target_id: crypto.randomUUID(),
          data: minimalData(userAId, {
            sourceType: 'transaction',
            targetType: 'tag',
            linkType: 'tag',
            sharesBp: null,
          }),
        },
      },
      {
        table: 'recurring_rule_versions',
        row: {
          owner_id: userAId,
          rule_id: ruleId,
          data: minimalData(userAId, {
            ruleId,
            effectiveFrom: now.slice(0, 10),
            transactionKind: 'expense',
            walletId,
            amountMinor: 100,
            currency: 'SAR',
            categoryId: null,
            note: null,
            frequency: 'monthly',
            interval: 1,
            dayOfMonth: 1,
            monthOfYear: null,
            weekdays: null,
            startDate: now.slice(0, 10),
            endDate: null,
            endAfterCount: null,
            postingTime: '09:00',
          }),
        },
      },
      {
        table: 'recurring_occurrences',
        row: {
          owner_id: userAId,
          rule_id: ruleId,
          scheduled_date: now.slice(0, 10),
          status: 'pending',
          data: minimalData(userAId, {
            ruleId,
            scheduledDate: now.slice(0, 10),
            status: 'pending',
            postedTransactionId: null,
            postedTransferId: null,
            skippedAt: null,
            skipReason: null,
          }),
        },
      },
    ];

    for (const { table, row } of rows) {
      const { error } = await userAClient.from(table).insert(row);
      expect(error, `insert into ${table}`).toBeNull();
    }

    for (const { table } of rows) {
      const { data, error } = await userBClient.from(table).select('id');
      expect(error, `select from ${table} as user B`).toBeNull();
      expect(data, `${table} should be empty for user B`).toHaveLength(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Test case 2: Tenant isolation — write (UPDATE / DELETE)
// ---------------------------------------------------------------------------
describe('2. Tenant isolation — write', () => {
  it('User B UPDATE and DELETE on User A rows affects 0 rows', async () => {
    // Insert a fresh wallet as User A.
    const data = minimalData(userAId);
    const walletId = data['id'] as string;
    await userAClient.from('wallets').insert({ ...data, owner_id: userAId, data });

    // User B tries UPDATE — RLS USING blocks it; count stays 0.
    const { count: updateCount } = await userBClient
      .from('wallets')
      .update({ data: { ...data, version: 99 } }, { count: 'exact' })
      .eq('id', walletId);
    expect(updateCount ?? 0).toBe(0);

    // User B tries DELETE — also blocked.
    const { count: deleteCount } = await userBClient
      .from('wallets')
      .delete({ count: 'exact' })
      .eq('id', walletId);
    expect(deleteCount ?? 0).toBe(0);

    // Confirm User A's row is untouched.
    const { data: rows } = await userAClient.from('wallets').select('id').eq('id', walletId);
    expect(rows).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Test case 3: Spoofing prevention
// ---------------------------------------------------------------------------
describe('3. Spoofing prevention', () => {
  it('User B cannot INSERT a row carrying User A owner_id', async () => {
    const data = minimalData(userAId);
    const { error } = await userBClient
      .from('wallets')
      .insert({ ...data, owner_id: userAId, data });
    // RLS WITH CHECK must reject this.
    expect(error).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Test case 4: Unauthenticated denial
// ---------------------------------------------------------------------------
describe('4. Unauthenticated denial', () => {
  it('Anon client selects 0 rows from every table', async () => {
    for (const table of [
      ...MUTABLE_TABLES,
      'transactions',
      'ledger_entries',
      'record_revisions',
      'processed_commands',
    ] as const) {
      const { data, error } = await anon.from(table).select('*');
      expect(error, `anon select ${table}`).toBeNull();
      expect(data, `anon should see 0 rows in ${table}`).toHaveLength(0);
    }
  });

  it('Anon client cannot INSERT a wallet', async () => {
    const data = minimalData('00000000-0000-0000-0000-000000000000');
    const { error } = await anon
      .from('wallets')
      .insert({ ...data, owner_id: data['ownerId'], data });
    expect(error).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Test case 5: Ledger and revision immutability
// ---------------------------------------------------------------------------
describe('5. Ledger and revision immutability', () => {
  it('User A cannot UPDATE their own ledger_entries row — trigger blocks it', async () => {
    const now = new Date().toISOString();
    const walletId = crypto.randomUUID();
    const entryId = crypto.randomUUID();

    // Insert via service-role (bypasses RLS so we can seed directly).
    const { error: insertErr } = await admin.from('ledger_entries').insert({
      id: entryId,
      owner_id: userAId,
      wallet_id: walletId,
      source_id: crypto.randomUUID(),
      occurred_at: now,
      data: {
        type: 'POSTING',
        deltaMinor: -500,
        affectsBalance: true,
        inReports: true,
        schemaVersion: 1,
      },
    });
    expect(insertErr, 'admin insert ledger_entry').toBeNull();

    // User A tries UPDATE — trigger must throw.
    const { error: updateErr } = await userAClient
      .from('ledger_entries')
      .update({ data: { patched: true } })
      .eq('id', entryId);
    expect(updateErr).not.toBeNull();

    // User A tries DELETE — trigger must throw.
    const { error: deleteErr } = await userAClient
      .from('ledger_entries')
      .delete()
      .eq('id', entryId);
    expect(deleteErr).not.toBeNull();
  });

  it('Service-role UPDATE on ledger_entries is also blocked by trigger', async () => {
    // Pick any existing ledger_entry (the one seeded above).
    const { data: rows } = await admin.from('ledger_entries').select('id').limit(1);
    if (!rows || rows.length === 0) return; // No row to test.
    const { error } = await admin
      .from('ledger_entries')
      .update({ data: { tampered: true } })
      .eq('id', rows[0].id);
    expect(error).not.toBeNull();
    expect(error!.message).toMatch(/immutable/i);
  });

  it('User A cannot UPDATE their own record_revisions row — trigger blocks it', async () => {
    const now = new Date().toISOString();
    const revId = crypto.randomUUID();

    const { error: insertErr } = await admin.from('record_revisions').insert({
      id: revId,
      owner_id: userAId,
      record_id: crypto.randomUUID(),
      data: { field: 'categoryId', before: 'a', after: 'b', changedAt: now },
    });
    expect(insertErr, 'admin insert record_revision').toBeNull();

    const { error: updateErr } = await userAClient
      .from('record_revisions')
      .update({ data: { patched: true } })
      .eq('id', revId);
    expect(updateErr).not.toBeNull();

    const { error: deleteErr } = await userAClient
      .from('record_revisions')
      .delete()
      .eq('id', revId);
    expect(deleteErr).not.toBeNull();
  });

  it('Service-role UPDATE on record_revisions is also blocked by trigger', async () => {
    const { data: rows } = await admin.from('record_revisions').select('id').limit(1);
    if (!rows || rows.length === 0) return;
    const { error } = await admin
      .from('record_revisions')
      .update({ data: { tampered: true } })
      .eq('id', rows[0].id);
    expect(error).not.toBeNull();
    expect(error!.message).toMatch(/immutable/i);
  });
});

// ---------------------------------------------------------------------------
// Test case 6: Command key isolation (processed_commands composite PK)
// ---------------------------------------------------------------------------
describe('6. Command key isolation', () => {
  it("User A and User B can hold the same key string; neither sees the other's row", async () => {
    const sharedKey = `idem-key-${Date.now()}`;
    const dataA = { outcome: 'ok', fingerprint: 'fp-a' };
    const dataB = { outcome: 'ok', fingerprint: 'fp-b' };

    const { error: errA } = await userAClient
      .from('processed_commands')
      .insert({ owner_id: userAId, key: sharedKey, data: dataA });
    expect(errA, 'user A insert processed_command').toBeNull();

    const { error: errB } = await userBClient
      .from('processed_commands')
      .insert({ owner_id: userBId, key: sharedKey, data: dataB });
    expect(errB, 'user B insert processed_command').toBeNull();

    // User A sees only their row.
    const { data: rowsA } = await userAClient
      .from('processed_commands')
      .select('key')
      .eq('key', sharedKey);
    expect(rowsA).toHaveLength(1);

    // User B sees only their row.
    const { data: rowsB } = await userBClient
      .from('processed_commands')
      .select('key')
      .eq('key', sharedKey);
    expect(rowsB).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Test case 7: JSONB round-trip
// ---------------------------------------------------------------------------
describe('7. JSONB round-trip', () => {
  it('data column is returned byte-for-byte identical for each record type', async () => {
    const now = new Date().toISOString();
    const walletId = crypto.randomUUID();
    const ruleId = crypto.randomUUID();

    const cases: Array<{
      table: string;
      row: Record<string, unknown>;
      dataPayload: Record<string, unknown>;
    }> = [
      {
        table: 'wallets',
        dataPayload: minimalData(userAId, {
          name: 'Cash',
          currency: 'SAR',
          type: 'cash',
          icon: null,
          sortOrder: 0,
          includeInAvailableCash: false,
          isRestricted: false,
        }),
        get row() {
          return { owner_id: userAId, data: this.dataPayload };
        },
      },
      {
        table: 'exchange_rates',
        dataPayload: minimalData(userAId, {
          currency: 'USD',
          quoteCurrency: 'SAR',
          rate: '3.750000',
          setOn: now.slice(0, 10),
          source: 'manual',
        }),
        get row() {
          return { owner_id: userAId, data: this.dataPayload };
        },
      },
      {
        table: 'recurring_rules',
        dataPayload: minimalData(userAId, {
          title: 'Rent',
          postingMode: 'confirm',
          status: 'active',
          timeZone: 'Asia/Riyadh',
          pausedAt: null,
          resumedAt: null,
          sourceTemplateId: null,
          autoSwitchedAt: null,
        }),
        get row() {
          return { owner_id: userAId, data: this.dataPayload };
        },
      },
      {
        table: 'movements',
        dataPayload: minimalData(userAId, {
          walletId,
          amountMinor: 10000,
          currency: 'SAR',
          purpose: 'ASSET_BUY',
          subject: null,
          note: 'Car down payment',
          status: 'posted',
        }),
        get row() {
          return {
            owner_id: userAId,
            wallet_id: walletId,
            occurred_at: now,
            data: this.dataPayload,
          };
        },
      },
      {
        table: 'refunds',
        dataPayload: minimalData(userAId, {
          walletId,
          walletAmountMinor: 500,
          walletCurrency: 'SAR',
          appliedAmountMinor: 500,
          appliedCurrency: 'SAR',
          rate: null,
          rateDate: null,
          originalTransactionId: null,
          categoryId: crypto.randomUUID(),
          note: null,
          status: 'posted',
        }),
        get row() {
          return {
            owner_id: userAId,
            wallet_id: walletId,
            occurred_at: now,
            original_transaction_id: null,
            data: this.dataPayload,
          };
        },
      },
    ];

    for (const { table, row, dataPayload } of cases) {
      const id = dataPayload['id'] as string;
      const { error: insertErr } = await userAClient
        .from(table)
        .insert({ ...row, data: dataPayload });
      expect(insertErr, `insert into ${table}`).toBeNull();

      const { data: fetched, error: fetchErr } = await userAClient
        .from(table)
        .select('data')
        .eq('id', id)
        .single();
      expect(fetchErr, `fetch from ${table}`).toBeNull();
      // JSON round-trip: deep equality, key order not guaranteed by Postgres JSONB.
      expect(fetched!.data, `${table} data round-trip`).toEqual(dataPayload);
    }
  });
});
