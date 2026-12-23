/**
 * EP-021: sync against the local Supabase stack only (http://127.0.0.1:54321, ADR-008), with
 * two or more in-memory devices per test. Plan section 6, cases 1 to 14, and case 15
 * (DECISIONS.md, 2026-11-14).
 *
 *   pnpm supabase start && pnpm supabase db reset
 *   pnpm --filter @expense-planner/sync test:supabase
 */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CloudFailure,
  HELD_IDS_META,
  HELD_UNDATED_META,
  UNKNOWN_ENTRY_DATES_META,
  type LedgerEntry,
  type Profile,
  type PullPage,
  type PushRequest,
  type PushResponse,
  type Uuid,
} from '@expense-planner/contracts';
import {
  CloudStateRepository,
  GoalRepository,
  ReceiptRepository,
  MerchantRepository,
  AssetRepository,
  HoldingRepository,
  ProductRepository,
  MemberBudgetRepository,
  PaymentCardRepository,
  WalletDetailsRepository,
  HouseholdRepository,
  TagRepository,
  EventRepository,
  RecordLinkRepository,
  DashboardPreferencesRepository,
  ProfileSettingsRepository,
  DebtScheduleRepository,
  CategoryRepository,
  DebtRepository,
  RefundRepository,
  LedgerStore,
  PersonRepository,
  ProfileRepository,
  RecurringRepository,
  TransactionRepository,
  WalletRepository,
  recordingStore,
  uuidV7Generator,
  webCryptoRandom,
  type OutboxItem,
} from '@expense-planner/data-access';
import { openSqliteStore } from '@expense-planner/data-access/sqlite';
import { SupabaseCloudAccount } from '@expense-planner/data-access/supabase';
import {
  balanceFromDayTotals,
  occurrenceIdOf,
  outstandingOf,
  postingIdsOf,
  resumeInstantOf,
  walletBalance,
} from '@expense-planner/domain';
import { nodeSqliteDriver } from '../../data-access/test/nodeSqliteDriver.ts';
import { PostgrestService } from '../src/postgrestReader.ts';
import { SyncEngine, type SyncTransport } from '../src/index.ts';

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

async function signedIn(name: string) {
  const email = `${name}-${run}@example.test`;
  const account = new SupabaseCloudAccount({ url, anonKey, storage: new MemoryStore() });
  await account.requestCode(email);
  const user = await account.verifyCode(email, await codeFor(email));
  users.push(user.id);
  return { email, account, user };
}

type Account = Awaited<ReturnType<typeof signedIn>>;

/** Counts pushes and can fail them before or after the server answers. */
class TestTransport implements SyncTransport {
  pushes = 0;
  failBeforePush = 0;
  failAfterPush = 0;
  inject: PullPage['rows'] = [];
  /** Changes a request before it leaves the device (EP-100: a refused first upload). */
  tamper: ((request: PushRequest) => PushRequest) | null = null;
  constructor(private readonly inner: SyncTransport) {}
  async push(original: PushRequest): Promise<PushResponse> {
    const request = this.tamper ? this.tamper(original) : original;
    this.pushes += 1;
    if (this.failBeforePush > 0) {
      this.failBeforePush -= 1;
      throw new CloudFailure('network', 'dropped before the server');
    }
    const response = await this.inner.push(request);
    if (this.failAfterPush > 0) {
      this.failAfterPush -= 1;
      throw new CloudFailure('network', 'dropped after the server committed');
    }
    return response;
  }
  async pull(after: number, limit: number): Promise<PullPage> {
    const page = await this.inner.pull(after, limit);
    if (this.inject.length === 0 || page.rows.length > 0) return page;
    const rows = this.inject.map((r) => ({ ...r, seq: after + 1 }));
    this.inject = [];
    return { ...page, rows };
  }
}

interface DeviceOptions {
  pushBatch?: number;
  /** Each commit also runs on the full ledger (EP-037); off for the large baseline. */
  compare?: boolean;
}

/** A wallet's balance from the stored daily totals (ADR-037), which pulled entries must keep. */
async function totalsBalance(d: Device, walletId: Uuid): Promise<number> {
  return d.raw.transaction(async (tx) =>
    balanceFromDayTotals(await tx.listWalletDayTotals(d.profileId), walletId),
  );
}

async function device(profileId: Uuid, cloud: Account, options: DeviceOptions = {}) {
  const raw = await openSqliteStore(nodeSqliteDriver(':memory:'));
  const store = recordingStore(raw, ids);
  const deviceId = ids.newId();
  const ctx = { ownerId: profileId, deviceId, ids, now: clock.now };
  const ledger = new LedgerStore(store, profileId, ids, {
    compareWithFullLedger: options.compare ?? true,
  });
  const transport = new TestTransport(cloud.account);
  return {
    profileId,
    raw,
    store,
    transport,
    profiles: new ProfileRepository(store, ctx),
    wallets: new WalletRepository(store, ledger, ctx),
    transactions: new TransactionRepository(store, ledger, ctx),
    categories: new CategoryRepository(store, ctx),
    recurring: new RecurringRepository(store, ledger, ctx),
    goals: new GoalRepository(store, ctx),
    receipts: new ReceiptRepository(store, ctx),
    merchants: new MerchantRepository(store, ctx),
    products: new ProductRepository(store, ctx),
    assets: new AssetRepository(store, ledger, ctx),
    holdings: new HoldingRepository(store, ledger, ctx),
    memberBudgets: new MemberBudgetRepository(store, ctx),
    cards: new PaymentCardRepository(store, ctx),
    walletDetails: new WalletDetailsRepository(store, ctx),
    household: new HouseholdRepository(store, ctx),
    tags: new TagRepository(store, ctx),
    events: new EventRepository(store, ctx),
    links: new RecordLinkRepository(store, ctx),
    dashboardPreferences: new DashboardPreferencesRepository(store, ctx),
    profileSettings: new ProfileSettingsRepository(store, ctx),
    debtSchedules: new DebtScheduleRepository(store, ctx),
    people: new PersonRepository(store, ctx),
    debts: new DebtRepository(store, ledger, ctx),
    refunds: new RefundRepository(store, ledger, ctx),
    cloud: new CloudStateRepository(store, ids),
    engine: new SyncEngine(store.unrecorded, transport, clock, options),
    outbox: () => raw.transaction((tx) => tx.listSyncItems('outbox')),
    entries: () =>
      raw.transaction(
        async (tx) => (await tx.listEntries({ ownerId: profileId, limit: 100_000 })).items,
      ),
  };
}

type Device = Awaited<ReturnType<typeof device>>;

/** A new local profile with default categories (S01). */
async function newProfileDevice(cloud: Account, options: DeviceOptions = {}) {
  const d = await device(ids.newId(), cloud, options);
  await d.profiles.createWithDefaults({
    name: null,
    locale: 'en',
    baseCurrency: 'SAR',
    timeZone: TZ,
  });
  return d;
}

/** Case A: uploads the profile row, then links (queues the baseline). */
async function linkNew(d: Device, cloud: Account) {
  const profile = (await d.profiles.get())!;
  expect(await cloud.account.insertProfile(profile)).toBe('inserted');
  await d.cloud.setLink({
    userId: cloud.user.id,
    email: cloud.email,
    profileId: d.profileId,
    linkedAt: clock.now(),
    awaitingData: false,
  });
}

/** Case C: a second device adopts the account's profile and waits for its data. */
async function adopt(cloud: Account, profileId: Uuid, options: DeviceOptions = {}) {
  const d = await device(profileId, cloud, options);
  const [row] = await cloud.account.profiles();
  await d.raw.transaction((tx) => tx.put('profile', row!.data as unknown as Profile, null));
  await d.cloud.setLink({
    userId: cloud.user.id,
    email: cloud.email,
    profileId,
    linkedAt: clock.now(),
    awaitingData: true,
  });
  return d;
}

const when = (day: number) => {
  const date = `2026-11-${String(day).padStart(2, '0')}`;
  return { occurredAt: `${date}T09:00:00.000Z`, occurredTz: TZ, occurredLocalDate: date };
};

async function wallet(d: Device, openingMinor = 100_000) {
  return d.wallets.create({
    name: 'Cash',
    currency: 'SAR',
    type: 'cash',
    icon: null,
    openingMinor,
    ...when(1),
  });
}

async function expenseCategory(d: Device) {
  return (await d.categories.list({ kind: 'expense' }))[0]!.id;
}

async function expense(d: Device, walletId: Uuid, categoryId: Uuid, amountMinor: number, day = 2) {
  return d.transactions.record(
    {
      transactionId: ids.newId(),
      kind: 'expense',
      walletId,
      categoryId,
      amountMinor,
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      ...when(day),
    },
    ids.newId(),
  );
}

async function serverEntries(owner: Uuid): Promise<LedgerEntry[]> {
  return (
    await service.select<{ data: LedgerEntry }>(
      'ledger_entries',
      `select=data&owner_id=eq.${owner}&order=server_seq`,
    )
  ).map((r) => r.data);
}

const sortedIds = (entries: readonly { id: string }[]) => entries.map((e) => e.id).sort();

/** A read-only query in the local stack's database container, one row per line (EP-100). */
function sql(query: string): string {
  return execFileSync(
    'docker',
    ['exec', 'supabase_db_expense-planner', 'psql', '-U', 'postgres', '-tAc', query],
    { encoding: 'utf8' },
  ).trim();
}

/**
 * EP-100 integrity check: every public table's row count and a digest of its rows, and each
 * wallet's balance as the server sums it. A migration that touches no row leaves it equal.
 */
function snapshot(): Record<string, string> {
  const tables = sql(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`,
  ).split('\n');
  const out: Record<string, string> = {};
  for (const t of tables) {
    out[t] = sql(
      `SELECT count(*) || ' ' || coalesce(md5(string_agg(r::text, '|' ORDER BY r::text)), '-')
         FROM public.${t} r`,
    );
  }
  out['balances'] = sql(
    `SELECT coalesce(string_agg(w || ' ' || b, ',' ORDER BY w), '-') FROM (
       SELECT data ->> 'walletId' AS w, sum((data ->> 'deltaMinor')::bigint) AS b
         FROM public.ledger_entries GROUP BY 1) s`,
  );
  return out;
}

/**
 * EP-114: a newer app writing a row on the server, simulated in the database (ADR-051, F7):
 * the row moves up one version, with fields this app does not know or a newer schema version.
 */
function newerAppWrites(table: string, id: Uuid, extra: Record<string, unknown>): void {
  const json = JSON.stringify(extra).replaceAll("'", "''");
  sql(
    `UPDATE public.${table} SET version = version + 1,
       data = data || jsonb_build_object('version', version + 1, 'updatedAt', '${clock.now()}')
         || '${json}'::jsonb
     WHERE id = '${id}'`,
  );
}

const FUTURE = { addedByNewerApp: { kept: true } };

/** A test-only write to a server row that leaves its version and sequence alone. */
function sqlUntracked(query: string): void {
  sql(`SET session_replication_role = replica; ${query}`);
}

/**
 * Stands in for a server that knows the simulated fields (ADR-051, F6: the server is always
 * deployed first). The stack's server knows only today's fields, so each push is captured, then
 * sent and stored without them; `restore` writes them back onto the stored rows afterwards, as
 * a newer server would have stored them, for devices to pull.
 */
function newerServer(d: Device, fields: readonly string[]) {
  const sent: { table: string; record: Record<string, unknown> }[] = [];
  d.transport.tamper = (request) => ({
    ...request,
    changes: request.changes.map((change) => ({
      ...change,
      records: change.records.map((r) => {
        sent.push({ table: r.table, record: r.record });
        // Only a push that will apply meets the stored row; a refused one must leave it whole.
        const stored = sql(`SELECT version FROM public.${r.table} WHERE id = '${r.record.id}'`);
        if (stored !== '' && Number(stored) === r.baseVersion) {
          const drop = fields.map((f) => ` - '${f}'`).join('');
          sqlUntracked(
            `UPDATE public.${r.table} SET data = data${drop} WHERE id = '${r.record.id}'`,
          );
        }
        const record: Record<string, unknown> = { ...r.record };
        for (const f of fields) delete record[f];
        return { ...r, record: record as typeof r.record };
      }),
    })),
  });
  return {
    sent,
    restore() {
      for (const { table, record } of sent) {
        const kept = Object.fromEntries(
          fields.filter((f) => f in record).map((f) => [f, record[f]]),
        );
        const json = JSON.stringify(kept).replaceAll("'", "''");
        sqlUntracked(
          `UPDATE public.${table} SET data = data || '${json}'::jsonb, server_seq = nextval('public.sync_seq') WHERE id = '${String(record['id'])}'`,
        );
      }
    },
  };
}

async function expectUpgradeRequired(work: () => Promise<unknown>): Promise<void> {
  await expect(work()).rejects.toMatchObject({ code: 'UPGRADE_REQUIRED' });
}

afterAll(async () => {
  for (const id of users) await service.rpc('purge_owner', { target: id });
});

describe('EP-021 sync against the local stack', () => {
  it('1. a profile that is not linked records nothing and sends nothing', async () => {
    const cloud = await signedIn('local');
    const d = await newProfileDevice(cloud);
    const w = await wallet(d);
    await expense(d, w.id, await expenseCategory(d), 500);
    expect(await d.outbox()).toEqual([]);
    expect(await d.engine.sync()).toEqual({ status: 'notLinked' });
    expect(d.transport.pushes).toBe(0);
  });

  describe('AT-04 and OFFLINE-CHAOS-1', () => {
    let cloud: Account;
    let d1: Device;
    let d2: Device;
    let walletId: Uuid;

    beforeAll(async () => {
      cloud = await signedIn('chaos');
      d1 = await newProfileDevice(cloud);
      await linkNew(d1, cloud);
      expect((await d1.engine.sync()).status).toBe('synced');
      // Offline: wallet with an opening balance, 5 expenses, edit 2, void 1.
      const w = await wallet(d1);
      walletId = w.id;
      const category = await expenseCategory(d1);
      const made = [];
      for (let i = 0; i < 5; i++)
        made.push(await expense(d1, w.id, category, 1_000 * (i + 1), 2 + i));
      for (const t of made.slice(0, 2)) {
        await d1.transactions.revise(
          {
            transactionId: t.id,
            kind: 'expense',
            walletId: w.id,
            categoryId: category,
            amountMinor: t.amountMinor + 50,
            note: 'edited',
            priority: null,
            affectsBalance: true,
            inReports: true,
            occurredAt: t.occurredAt,
            occurredTz: t.occurredTz,
            occurredLocalDate: t.occurredLocalDate,
          },
          t.version,
          ids.newId(),
        );
      }
      await d1.transactions.void(made[4]!.id, made[4]!.version, ids.newId());
    });

    it('4. killed after the server committed: the retry is a replay and posts nothing', async () => {
      expect((await d1.outbox()).length).toBeGreaterThan(0);
      d1.transport.failAfterPush = 1;
      await expect(d1.engine.sync()).rejects.toBeInstanceOf(CloudFailure);
      const afterKill = await serverEntries(cloud.user.id);
      expect(await d1.engine.sync()).toMatchObject({ status: 'synced' });
      expect(sortedIds(await serverEntries(cloud.user.id))).toEqual(sortedIds(afterKill));
    });

    it('3. the server holds exactly the local entries: 1 OPENING, 5 originals, 3 REVERSAL, 2 replacements', async () => {
      const local = await d1.entries();
      const server = await serverEntries(cloud.user.id);
      expect(sortedIds(server)).toEqual(sortedIds(local));
      const count = (type: string) => server.filter((e) => e.entryType === type).length;
      expect([count('OPENING'), count('POSTING'), count('REVERSAL')]).toEqual([1, 7, 3]);
      expect(await d1.outbox()).toEqual([]);
    });

    it('6. a second sync sends nothing', async () => {
      const before = d1.transport.pushes;
      expect(await d1.engine.sync()).toMatchObject({ status: 'synced' });
      expect(d1.transport.pushes).toBe(before);
    });

    it('2. AT-04: a second device pulls the same records, entries and balances', async () => {
      d2 = await adopt(cloud, d1.profileId);
      expect(await d2.cloud.link()).toMatchObject({ awaitingData: true });
      expect(await d2.engine.sync()).toMatchObject({ status: 'synced' });
      expect(await d2.cloud.link()).toMatchObject({ awaitingData: false });
      expect(sortedIds(await d2.entries())).toEqual(sortedIds(await d1.entries()));
      const balance = walletBalance(await d1.entries(), walletId);
      expect(balance).toBe(100_000 - (1_050 + 2_050 + 3_000 + 4_000));
      expect(walletBalance(await d2.entries(), walletId)).toBe(balance);
      expect(await totalsBalance(d2, walletId)).toBe(balance);
      const history = (await d2.transactions.listByOccurred({ limit: 50 })).items;
      expect(history.filter((t) => t.status === 'posted')).toHaveLength(4);
      expect(history.filter((t) => t.status === 'void')).toHaveLength(1);
      expect(await d2.categories.list()).toEqual(await d1.categories.list());
      expect(await d2.outbox()).toEqual([]);
    });

    it('5. network dropped before the server: the retry applies once, and the other device gets it', async () => {
      await expense(d2, walletId, await expenseCategory(d2), 700, 9);
      d2.transport.failBeforePush = 1;
      await expect(d2.engine.sync()).rejects.toBeInstanceOf(CloudFailure);
      expect(await d2.engine.sync()).toMatchObject({ status: 'synced' });
      expect(await d1.engine.sync()).toMatchObject({ status: 'synced' });
      const server = await serverEntries(cloud.user.id);
      expect(sortedIds(server)).toEqual(sortedIds(await d1.entries()));
      expect(sortedIds(server)).toEqual(sortedIds(await d2.entries()));
    });

    it('9. a stale financial edit is refused with VERSION_CONFLICT and kept for review', async () => {
      const category = await expenseCategory(d1);
      const [target] = (await d1.transactions.listByOccurred({ limit: 50 })).items.filter(
        (t) => t.status === 'posted',
      );
      const input = (amountMinor: number) => ({
        transactionId: target!.id,
        kind: 'expense' as const,
        walletId,
        categoryId: category,
        amountMinor,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: target!.occurredAt,
        occurredTz: target!.occurredTz,
        occurredLocalDate: target!.occurredLocalDate,
      });
      await d1.transactions.revise(input(111), target!.version, ids.newId());
      expect(await d1.engine.sync()).toMatchObject({ status: 'synced' });
      const serverBefore = await serverEntries(cloud.user.id);
      // Device 2 has not pulled the edit and changes the same record.
      const stale = (await d2.transactions.get(target!.id))!;
      await d2.transactions.revise(input(222), stale.version, ids.newId());
      expect(await d2.engine.sync()).toMatchObject({ status: 'synced' });
      // EP-022, D1 and D2: device 2 shows the synced version, and its own change waits aside.
      expect(await d2.outbox()).toEqual([]);
      expect(sortedIds(await serverEntries(cloud.user.id))).toEqual(sortedIds(serverBefore));
      expect((await d2.transactions.get(target!.id))!).toMatchObject({ amountMinor: 111 });
      const [group] = await d2.engine.conflicts();
      expect(group).toMatchObject({ reason: 'conflict', code: 'VERSION_CONFLICT' });
      expect(group!.records.find((r) => r.id === target!.id)!.mine).toMatchObject({
        amountMinor: 222,
      });
      expect(group!.heldOut).toHaveLength(2);
      expect((await d2.engine.status()).needsReview).toBe(1);
    });

    it('EP-022 1. no double reversal: balances equal the server ledger on both devices', async () => {
      const server = await serverEntries(cloud.user.id);
      const expected = walletBalance(server, walletId);
      for (const d of [d1, d2]) {
        expect(balanceFromDayTotals(await d.wallets.dayTotals(), walletId)).toBe(expected);
        expect(await totalsBalance(d, walletId)).toBe(expected);
      }
      // Device 2 still holds its own two entries, held out of every read.
      const counted = await d2.store.transaction(
        async (tx) => (await tx.listEntries({ ownerId: d2.profileId, limit: 100_000 })).items,
      );
      expect(sortedIds(counted)).toEqual(sortedIds(server));
      expect((await d2.entries()).length).toBe(server.length + 2);
    });
  });

  it('7. a tampered push is refused with POSTING_MISMATCH and nothing is written', async () => {
    const cloud = await signedIn('tamper');
    const d = await newProfileDevice(cloud);
    const w = await wallet(d);
    await linkNew(d, cloud);
    expect((await d.engine.sync()).status).toBe('synced');
    await expense(d, w.id, await expenseCategory(d), 900);
    const before = await serverEntries(cloud.user.id);
    await d.raw.transaction(async (tx) => {
      const [item] = await tx.listSyncItems('outbox');
      const data = item!.data as OutboxItem;
      data.change.entries = data.change.entries.map((e) => ({ ...e, deltaMinor: -1 }));
      await tx.putSyncItem('outbox', item!.key, data);
    });
    const balance = balanceFromDayTotals(await d.wallets.dayTotals(), w.id);
    await d.engine.sync();
    expect(sortedIds(await serverEntries(cloud.user.id))).toEqual(sortedIds(before));
    // EP-022, D8: set aside as a defect; the new record counts nowhere on this device.
    expect(await d.outbox()).toEqual([]);
    const [group] = await d.engine.conflicts();
    expect(group).toMatchObject({ reason: 'failed', code: 'POSTING_MISMATCH' });
    expect(balanceFromDayTotals(await d.wallets.dayTotals(), w.id)).toBe(balance + 900);
    const [record] = group!.records;
    expect(await d.transactions.get(record!.id)).toMatchObject({ status: 'void' });
  });

  it('8. two devices pushing at once are both applied, and each then pulls every row', async () => {
    const cloud = await signedIn('both');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    await linkNew(d1, cloud);
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');
    const category = await expenseCategory(d1);
    for (let i = 0; i < 5; i++) {
      await expense(d1, w.id, category, 100 + i);
      await expense(d2, w.id, category, 200 + i);
    }
    const outcomes = await Promise.all([d1.engine.sync(), d2.engine.sync()]);
    expect(outcomes.map((o) => o.status)).toEqual(['synced', 'synced']);
    await d1.engine.sync();
    await d2.engine.sync();
    const server = sortedIds(await serverEntries(cloud.user.id));
    expect(sortedIds(await d1.entries())).toEqual(server);
    expect(sortedIds(await d2.entries())).toEqual(server);
    expect(server).toHaveLength(11);
  });

  it('10. settings: different fields merge; the same field is kept for review', async () => {
    const cloud = await signedIn('merge');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    await d1.wallets.update(w.id, { name: 'Pocket' }, 0);
    await d2.wallets.update(w.id, { icon: 'cash' }, 0);
    await d1.engine.sync();
    await d2.engine.sync(); // refused, then merged with the pulled version and queued again
    await d2.engine.sync();
    await d1.engine.sync();
    for (const d of [d1, d2]) {
      expect(await d.wallets.get(w.id)).toMatchObject({ name: 'Pocket', icon: 'cash', version: 2 });
      expect(await d.outbox()).toEqual([]);
    }
    await d1.wallets.update(w.id, { name: 'One' }, 2);
    await d2.wallets.update(w.id, { name: 'Two' }, 2);
    await d1.engine.sync();
    await d2.engine.sync();
    // EP-022, D1: the synced name shows; device 2's own waits aside.
    expect((await d2.wallets.get(w.id))!.name).toBe('One');
    expect((await d2.engine.status()).needsReview).toBe(1);
    const [group] = await d2.engine.conflicts();
    expect(group!.records[0]!.mine).toMatchObject({ name: 'Two' });
  });

  it('11. an older app keeps rows of an unknown table and counts unknown entry types', async () => {
    const cloud = await signedIn('older');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1, 1_000);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    const [opening] = await d1.entries();
    const future: LedgerEntry = {
      ...opening!,
      id: ids.newId(),
      entryType: 'FUTURE_TYPE' as LedgerEntry['entryType'],
      sourceType: 'future' as LedgerEntry['sourceType'],
      sourceId: ids.newId(),
      deltaMinor: -300,
    };
    d2.transport.inject = [
      {
        table: 'future_things',
        seq: 0,
        data: { id: ids.newId(), version: 0, ownerId: d1.profileId },
      },
      { table: 'ledger_entries', seq: 0, data: future },
    ];
    expect(await d2.engine.sync()).toMatchObject({ status: 'synced' });
    const held = await d2.raw.transaction((tx) => tx.listSyncItems('holding'));
    expect(held.map((h) => (h.data as { table: string }).table)).toEqual(['future_things']);
    expect(await totalsBalance(d2, w.id)).toBe(700);
    expect(walletBalance(await d2.entries(), w.id)).toBe(700);
    // EP-049's incomplete-report count reads the entry's date (D9).
    const dates = await d2.raw.transaction((tx) => tx.getMeta(UNKNOWN_ENTRY_DATES_META));
    expect(JSON.parse(dates!)).toEqual([opening!.occurredLocalDate]);
  });

  it('12. a baseline of 2,000 records interrupted after a page resumes without duplicates', async () => {
    const cloud = await signedIn('baseline');
    const d = await newProfileDevice(cloud, { pushBatch: 1, compare: false });
    const w = await wallet(d, 0);
    const category = await expenseCategory(d);
    for (let i = 0; i < 2_000; i++) await expense(d, w.id, category, 1 + i, 2 + (i % 20));
    await linkNew(d, cloud);
    const pages = (await d.outbox()).length;
    expect(pages).toBeGreaterThan(8);
    let calls = 0;
    const real = d.transport.push.bind(d.transport);
    d.transport.push = async (request) => {
      calls += 1;
      if (calls === 3) throw new CloudFailure('network', 'interrupted');
      return real(request);
    };
    await expect(d.engine.sync()).rejects.toBeInstanceOf(CloudFailure);
    expect((await d.outbox()).length).toBe(pages - 2);
    expect(await d.engine.sync()).toMatchObject({ status: 'synced' });
    const server = await serverEntries(cloud.user.id);
    expect(sortedIds(server)).toEqual(sortedIds(await d.entries()));
    expect(new Set(sortedIds(server)).size).toBe(2_001);
  }, 180_000);

  it('13. ID_TAKEN and FORMAT_TOO_OLD pause sync', async () => {
    const a = await signedIn('owner-a');
    const da = await newProfileDevice(a);
    const wa = await wallet(da);
    await linkNew(da, a);
    await da.engine.sync();

    const b = await signedIn('owner-b');
    const db = await newProfileDevice(b);
    await linkNew(db, b);
    // The same wallet id under another account (the same backup restored on two accounts).
    await db.raw.transaction(async (tx) => {
      const [first] = await tx.listSyncItems('outbox');
      const data = first!.data as OutboxItem;
      data.change.records.push({
        table: 'wallets',
        baseVersion: null,
        record: { ...wa, ownerId: db.profileId },
      });
      data.touches.push(`wallets:${wa.id}`);
      await tx.putSyncItem('outbox', first!.key, data);
    });
    expect(await db.engine.sync()).toEqual({ status: 'paused', reason: 'idTaken' });
    expect((await db.engine.status()).paused).toBe('idTaken');

    const set = (n: number) =>
      fetch(`${url}/rest/v1/sync_config?id=eq.true`, {
        method: 'PATCH',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ min_data_format: n }),
      });
    await set(2);
    try {
      await expense(da, wa.id, await expenseCategory(da), 10);
      expect(await da.engine.sync()).toEqual({ status: 'paused', reason: 'formatTooOld' });
      expect((await da.outbox()).length).toBe(1);
    } finally {
      await set(1);
    }
    expect(await da.engine.sync()).toMatchObject({ status: 'synced' });
  });

  it('15. the same recurring occurrence made on two devices is a replay, not a conflict', async () => {
    const cloud = await signedIn('recurring');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const category = await expenseCategory(d1);
    const { rule, version } = await d1.recurring.createRule(
      { title: 'Rent', postingMode: 'confirm', timeZone: TZ, sourceTemplateId: null },
      {
        effectiveFrom: '2026-11-01',
        defaults: {
          type: 'expense',
          amountMinor: 3000,
          walletId: w.id,
          destinationWalletId: null,
          destinationAmountMinor: null,
          categoryId: category,
          priority: null,
          note: null,
          excludeFromBalance: false,
          feeMinor: null,
        },
        schedule: {
          frequency: 'monthly',
          interval: 1,
          weekdays: [],
          dayOfMonth: 1,
          month: null,
          anchorDate: '2026-11-01',
          localTime: '09:00',
          end: { kind: 'none' },
        },
      },
    );
    await linkNew(d1, cloud);
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');

    const occurrenceOf = (date: string) => ({
      id: occurrenceIdOf(rule.id, date),
      ruleId: rule.id,
      scheduledDate: date,
      versionId: version.id,
    });
    const post = (d: Device, date: string, amountMinor: number) =>
      d.recurring.post(occurrenceOf(date), {
        type: 'transaction.record',
        payload: {
          transactionId: postingIdsOf(occurrenceOf(date).id).transactionId,
          kind: 'expense',
          walletId: w.id,
          categoryId: category,
          amountMinor,
          note: null,
          priority: null,
          affectsBalance: true,
          inReports: true,
          occurredAt: `${date}T06:00:00.000Z`,
          occurredTz: TZ,
          occurredLocalDate: date,
        },
      });

    // Both devices offline: the same pending occurrence, then the same posting.
    for (const d of [d1, d2]) {
      await d.recurring.addOccurrence({
        ...occurrenceOf('2026-11-01'),
        status: 'pending',
        blockedReason: null,
      });
    }
    await post(d1, '2026-11-01', 3000);
    await post(d2, '2026-11-01', 3000);
    for (const d of [d1, d2, d1, d2]) expect((await d.engine.sync()).status).toBe('synced');

    const server = await serverEntries(cloud.user.id);
    const [stored] = await service.select<{ data: Record<string, unknown> }>(
      'transactions',
      `select=data&owner_id=eq.${cloud.user.id}&id=eq.${postingIdsOf(occurrenceOf('2026-11-01').id).transactionId}`,
    );
    for (const d of [d1, d2]) {
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
      expect(sortedIds(await d.entries())).toEqual(sortedIds(server));
      expect(walletBalance(await d.entries(), w.id)).toBe(97_000);
      expect(await totalsBalance(d, w.id)).toBe(97_000);
      // The first device's rows are kept, timestamps included.
      expect(await d.transactions.get(String(stored!.data['id']))).toEqual(stored!.data);
    }

    // A different amount for the same occurrence is not a replay: it is kept for review.
    await post(d1, '2026-12-01', 3000);
    await post(d2, '2026-12-01', 3500);
    await d1.engine.sync();
    await d2.engine.sync();
    expect((await d2.engine.status()).needsReview).toBeGreaterThan(0);
    const december = postingIdsOf(occurrenceOf('2026-12-01').id).transactionId;
    expect(await d1.transactions.get(december)).toMatchObject({ amountMinor: 3000 });
    // EP-022: device 2 shows the synced posting; its own, of the same derived ids, is held out
    // and the server's entries are read in their place.
    expect(await d2.transactions.get(december)).toMatchObject({ amountMinor: 3000 });
    const after = await serverEntries(cloud.user.id);
    const counted = await d2.store.transaction(
      async (tx) => (await tx.listEntries({ ownerId: d2.profileId, limit: 100_000 })).items,
    );
    expect(sortedIds(counted)).toEqual(sortedIds(after));
    expect(walletBalance(counted, w.id)).toBe(94_000);
    expect(balanceFromDayTotals(await d2.wallets.dayTotals(), w.id)).toBe(94_000);
    const history = await d2.wallets.entries(w.id);
    expect(walletBalance(history, w.id)).toBe(94_000);
  });

  it('16. EP-095: goals and set-aside entries sync; different fields merge, the same is reviewed', async () => {
    const cloud = await signedIn('goals');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const linked = await d1.goals.create(ids.newId(), {
      name: 'Trip',
      currency: 'SAR',
      targetMinor: 500_000,
      targetDate: '2027-06-30',
      source: 'wallets',
      walletIds: [w.id],
    });
    const manual = await d1.goals.create(ids.newId(), {
      name: 'Gift',
      currency: 'SAR',
      targetMinor: 100_000,
      targetDate: null,
      source: 'manual',
      walletIds: [],
    });
    await d1.goals.addEntry(ids.newId(), manual.id, {
      amountMinor: 12_000,
      date: '2026-11-19',
      note: 'Bonus',
    });
    const entriesBefore = (await d1.entries()).length;
    // The baseline carries both goals and the entry.
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    expect((await d2.goals.list()).map((g) => g.name)).toEqual(['Trip', 'Gift']);
    expect((await d2.goals.entriesOf(manual.id)).map((e) => e.amountMinor)).toEqual([12_000]);
    // A goal posts nothing: device 2 holds only the wallet's opening entry.
    expect((await d2.entries()).length).toBe(entriesBefore);
    // Different fields on two devices merge (settings-class records, ADR-041).
    const input = {
      name: linked.name,
      currency: linked.currency,
      targetMinor: linked.targetMinor,
      targetDate: linked.targetDate,
      source: linked.source,
      walletIds: linked.walletIds,
    };
    await d1.goals.update(linked.id, { ...input, name: 'Trip 2027' }, 0);
    await d2.goals.update(linked.id, { ...input, targetMinor: 600_000 }, 0);
    await d1.engine.sync();
    await d2.engine.sync();
    await d2.engine.sync();
    await d1.engine.sync();
    for (const d of [d1, d2]) {
      expect(await d.goals.get(linked.id)).toMatchObject({
        name: 'Trip 2027',
        targetMinor: 600_000,
      });
      expect(await d.outbox()).toEqual([]);
    }
    // The same field on both is kept for review; the synced value shows meanwhile.
    const merged = { ...input, name: 'Trip 2027', targetMinor: 600_000 };
    const version = (await d1.goals.get(linked.id))!.version;
    await d1.goals.update(linked.id, { ...merged, name: 'One' }, version);
    await d2.goals.update(linked.id, { ...merged, name: 'Two' }, version);
    await d1.engine.sync();
    await d2.engine.sync();
    expect((await d2.goals.get(linked.id))!.name).toBe('One');
    expect((await d2.engine.status()).needsReview).toBe(1);
    // A delete on one device reaches the other, its entries included.
    await d1.goals.delete(manual.id, 0);
    await d1.engine.sync();
    await d2.engine.sync();
    expect(await d2.goals.get(manual.id)).toBeNull();
    expect(await d2.goals.entriesOf(manual.id)).toEqual([]);
  });

  it('17. EP-100: several people, debts and payments on two devices sync and converge', async () => {
    const cloud = await signedIn('debts');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const person = (d: Device, name: string) =>
      d.people.create(ids.newId(), {
        name,
        phone: null,
        note: null,
        groupKey: null,
        customGroup: null,
      });
    const open = (
      d: Device,
      counterpartyName: string,
      direction: 'payable' | 'receivable',
      principalMinor: number,
    ) =>
      d.debts.open(
        {
          debtId: ids.newId(),
          direction,
          personId: null,
          counterpartyName,
          principalMinor,
          currency: 'SAR',
          cash: null,
          dueDate: null,
          note: null,
          ...when(3),
        },
        ids.newId(),
      );
    const pay = (d: Device, debtId: Uuid, principalMinor: number, day: number) =>
      d.debts.settle(
        {
          settlementId: ids.newId(),
          debtId,
          walletId: w.id,
          movementId: ids.newId(),
          principalMinor,
          interest: null,
          excess: null,
          note: null,
          ...when(day),
        },
        ids.newId(),
      );
    // Device 1, before linking: two people, two debts, two payments (in the baseline).
    await person(d1, 'Amal');
    await person(d1, 'Badr');
    const lent = await open(d1, 'Amal', 'receivable', 50_000);
    const owed = await open(d1, 'Badr', 'payable', 40_000);
    await pay(d1, lent.id, 10_000, 4);
    await pay(d1, owed.id, 15_000, 4);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    expect(await d1.outbox()).toEqual([]);
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    // After linking, each device adds more of each, and a later ordinary expense.
    await person(d1, 'Dana');
    await person(d2, 'Hadi');
    const third = await open(d2, 'Hadi', 'receivable', 30_000);
    await pay(d1, lent.id, 5_000, 5);
    await pay(d2, owed.id, 5_000, 5);
    await pay(d2, third.id, 30_000, 6);
    await expense(d1, w.id, await expenseCategory(d1), 2_500, 6);
    for (const d of [d1, d2, d1, d2]) await d.engine.sync();
    for (const d of [d1, d2]) {
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
      expect((await d.people.list()).map((p) => p.name)).toEqual(['Amal', 'Badr', 'Dana', 'Hadi']);
      expect(await d.debts.list()).toHaveLength(3);
      expect(await d.debts.listSettlements()).toHaveLength(5);
      const left = async (id: Uuid) =>
        outstandingOf((await d.debts.get(id))!, await d.debts.settlementsOf(id));
      expect([await left(lent.id), await left(owed.id), await left(third.id)]).toEqual([
        35_000, 20_000, 0,
      ]);
      // 1,000.00 opening + 150.00 + 300.00 received - 200.00 paid - 25.00 expense.
      expect(walletBalance(await d.entries(), w.id)).toBe(122_500);
      expect(await totalsBalance(d, w.id)).toBe(122_500);
    }
    const server = await serverEntries(cloud.user.id);
    expect(sortedIds(server)).toEqual(sortedIds(await d1.entries()));
    expect(sortedIds(server)).toEqual(sortedIds(await d2.entries()));
    for (const table of ['people', 'debts', 'debt_settlements']) {
      const rows = await service.select<{ id: string }>(
        table,
        `select=id&owner_id=eq.${cloud.user.id}`,
      );
      expect(rows.length).toBe({ people: 4, debts: 3, debt_settlements: 5 }[table]);
    }
  });

  it('18. EP-100: a refused first upload pauses sync and keeps every record on the device', async () => {
    const cloud = await signedIn('refused');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    await expense(d1, w.id, await expenseCategory(d1), 2_500);
    await d1.people.create(ids.newId(), {
      name: 'Amal',
      phone: null,
      note: null,
      groupKey: null,
      customGroup: null,
    });
    const before = {
      wallets: await d1.wallets.list(),
      people: await d1.people.list(),
      entries: sortedIds(await d1.entries()),
      balance: await totalsBalance(d1, w.id),
    };
    await linkNew(d1, cloud);
    // An entry amount changed on the way: the server's check of the history refuses it.
    d1.transport.tamper = (request) => ({
      ...request,
      changes: request.changes.map((c) =>
        c.kind === 'baseline'
          ? {
              ...c,
              entries: c.entries.map((e) => ({ ...e, deltaMinor: Number(e['deltaMinor']) - 1 })),
            }
          : c,
      ),
    });
    expect(await d1.engine.sync()).toEqual({ status: 'paused', reason: 'uploadRefused' });
    expect(await d1.engine.status()).toMatchObject({ paused: 'uploadRefused', needsReview: 0 });
    expect(await d1.wallets.list()).toEqual(before.wallets);
    expect(await d1.people.list()).toEqual(before.people);
    expect(sortedIds(await d1.entries())).toEqual(before.entries);
    expect(await totalsBalance(d1, w.id)).toBe(before.balance);
    expect(await serverEntries(cloud.user.id)).toEqual([]);
    for (const table of ['wallets', 'people', 'transactions']) {
      const rows = await service.select<{ id: string }>(
        table,
        `select=id&owner_id=eq.${cloud.user.id}`,
      );
      expect(rows, table).toEqual([]);
    }
    // The next sync tries again; once the upload is accepted, the pause lifts by itself.
    d1.transport.tamper = null;
    expect(await d1.engine.sync()).toMatchObject({ status: 'synced' });
    expect(await d1.outbox()).toEqual([]);
    expect((await d1.engine.status()).paused).toBeNull();
    expect(sortedIds(await serverEntries(cloud.user.id))).toEqual(before.entries);
  });

  // EP-100, plan section 4: run by hand on a database reset to 20261119000000, before the fix:
  //   pnpm supabase db reset --version 20261119000000
  //   EP100_INTEGRITY=1 pnpm --filter @expense-planner/sync test:supabase -t "19. EP-100"
  it.runIf(env['EP100_INTEGRITY'] === '1')(
    '19. EP-100: the migration changes no row, and records that were waiting then upload',
    { timeout: 300_000 },
    async () => {
      const applied = sql('SELECT max(version) FROM supabase_migrations.schema_migrations');
      expect(applied, 'reset to 20261119000000 first').toBe('20261119000000');
      const cloud = await signedIn('integrity');
      const d1 = await newProfileDevice(cloud);
      const w = await wallet(d1);
      const category = await expenseCategory(d1);
      await expense(d1, w.id, category, 2_500);
      const person = (d: Device, name: string) =>
        d.people.create(ids.newId(), {
          name,
          phone: null,
          note: null,
          groupKey: null,
          customGroup: null,
        });
      const debtWithPayment = async (d: Device, name: string) => {
        const debt = await d.debts.open(
          {
            debtId: ids.newId(),
            direction: 'receivable',
            personId: null,
            counterpartyName: name,
            principalMinor: 20_000,
            currency: 'SAR',
            cash: null,
            dueDate: null,
            note: null,
            ...when(3),
          },
          ids.newId(),
        );
        await d.debts.settle(
          {
            settlementId: ids.newId(),
            debtId: debt.id,
            walletId: w.id,
            movementId: ids.newId(),
            principalMinor: 5_000,
            interest: null,
            excess: null,
            note: null,
            ...when(4),
          },
          ids.newId(),
        );
        return debt;
      };
      // One person, debt and payment go up with the first upload.
      await person(d1, 'Amal');
      await debtWithPayment(d1, 'Amal');
      await linkNew(d1, cloud);
      expect(await d1.engine.sync()).toMatchObject({ status: 'synced' });
      const d2 = await adopt(cloud, d1.profileId);
      await d2.engine.sync();
      // A second of each, then an ordinary expense: the defect keeps them all waiting.
      await person(d1, 'Badr');
      await debtWithPayment(d1, 'Badr');
      await expense(d1, w.id, category, 1_000, 5);
      await expect(d1.engine.sync()).rejects.toThrow(/retry|later/i);
      const waiting = (await d1.outbox()).length;
      expect(waiting).toBeGreaterThan(0);
      // The other device is not affected.
      await expense(d2, w.id, category, 700, 5);
      expect(await d2.engine.sync()).toMatchObject({ status: 'synced' });

      const before = snapshot();
      execFileSync('pnpm', ['--silent', 'supabase', 'migration', 'up'], {
        cwd: '../..',
        encoding: 'utf8',
      });
      expect(sql('SELECT max(version) FROM supabase_migrations.schema_migrations')).toBe(
        '20261128000000',
      );
      expect(snapshot()).toEqual(before);

      for (const d of [d1, d2, d1, d2]) await d.engine.sync();
      for (const d of [d1, d2]) {
        expect(await d.outbox()).toEqual([]);
        expect((await d.engine.status()).needsReview).toBe(0);
        expect((await d.people.list()).map((p) => p.name)).toEqual(['Amal', 'Badr']);
        expect(await d.debts.list()).toHaveLength(2);
        expect(await d.debts.listSettlements()).toHaveLength(2);
        // 1,000.00 - 25.00 - 10.00 - 7.00 + 50.00 + 50.00 received.
        expect(await totalsBalance(d, w.id)).toBe(105_800);
      }
      const server = await serverEntries(cloud.user.id);
      expect(sortedIds(server)).toEqual(sortedIds(await d1.entries()));
      expect(sortedIds(server)).toEqual(sortedIds(await d2.entries()));
      expect(walletBalance(server, w.id)).toBe(105_800);
    },
  );

  it('20. EP-033: reminders and a dated pause sync; two devices resuming one rule converge', async () => {
    const cloud = await signedIn('reminders');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const category = await expenseCategory(d1);
    const { rule } = await d1.recurring.createRule(
      {
        title: 'Rent',
        postingMode: 'confirm',
        timeZone: TZ,
        sourceTemplateId: null,
        reminderDaysBefore: 1,
      },
      {
        effectiveFrom: '2026-11-01',
        defaults: {
          type: 'expense',
          amountMinor: 3000,
          walletId: w.id,
          destinationWalletId: null,
          destinationAmountMinor: null,
          categoryId: category,
          priority: null,
          note: null,
          excludeFromBalance: false,
          feeMinor: null,
        },
        schedule: {
          frequency: 'monthly',
          interval: 1,
          weekdays: [],
          dayOfMonth: 1,
          month: null,
          anchorDate: '2026-11-01',
          localTime: '09:00',
          end: { kind: 'none' },
        },
      },
    );
    const paused = await d1.recurring.updateRule(rule.id, rule.version, {
      status: 'paused',
      pausedAt: '2026-11-02T06:00:00.000Z',
      pausedUntil: '2026-12-15',
    });
    const debt = await d1.debts.open(
      {
        debtId: ids.newId(),
        direction: 'payable',
        personId: null,
        counterpartyName: 'Amal',
        principalMinor: 20_000,
        currency: 'SAR',
        cash: null,
        dueDate: '2026-12-10',
        reminderDaysBefore: 3,
        note: null,
        ...when(3),
      },
      ids.newId(),
    );
    await linkNew(d1, cloud);
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');
    expect(await d2.recurring.getRule(rule.id)).toMatchObject({
      reminderDaysBefore: 1,
      pausedUntil: '2026-12-15',
      status: 'paused',
    });
    expect(await d2.debts.get(debt.id)).toMatchObject({ reminderDaysBefore: 3 });

    // After linking: device 2 changes the debt's reminder (debt.annotate, replayed on the server).
    const changed = await d2.debts.annotate(
      {
        debtId: debt.id,
        personId: null,
        counterpartyName: 'Amal',
        dueDate: '2026-12-10',
        reminderDaysBefore: 7,
        note: null,
      },
      debt.version,
      ids.newId(),
    );
    expect(changed.reminderDaysBefore).toBe(7);
    // Both devices reach the date to resume offline and resume the rule with the same values.
    const resume = {
      status: 'active' as const,
      pausedAt: null,
      pausedUntil: null,
      resumedAt: resumeInstantOf('2026-12-15', TZ),
    };
    await d1.recurring.updateRule(rule.id, paused.version, resume);
    await d2.recurring.updateRule(rule.id, paused.version, resume);
    for (const d of [d1, d2, d1, d2]) expect((await d.engine.sync()).status).toBe('synced');
    for (const d of [d1, d2]) {
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
      expect(await d.recurring.getRule(rule.id)).toMatchObject(resume);
      expect(await d.debts.get(debt.id)).toMatchObject({ reminderDaysBefore: 7 });
      expect(walletBalance(await d.entries(), w.id)).toBe(100_000);
    }
    const server = await serverEntries(cloud.user.id);
    expect(sortedIds(server)).toEqual(sortedIds(await d1.entries()));
  });

  it('21. EP-048: a split syncs; a line edit converges; different line edits go to review', async () => {
    const cloud = await signedIn('splits');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const [a, b, c] = (await d1.categories.list({ kind: 'expense' })).map((x) => x.id);
    const lines = (x: number, y: number, z?: number) => [
      { categoryId: a!, amountMinor: x, note: null },
      { categoryId: b!, amountMinor: y, note: 'second' },
      ...(z === undefined ? [] : [{ categoryId: c!, amountMinor: z, note: null }]),
    ];
    // Made before linking: it goes up with the history upload.
    const t = await d1.transactions.record(
      {
        transactionId: ids.newId(),
        kind: 'expense',
        walletId: w.id,
        categoryId: null,
        allocations: lines(3000, 1200),
        amountMinor: 4200,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...when(2),
      },
      ids.newId(),
    );
    expect(t.schemaVersion).toBe(3);
    await linkNew(d1, cloud);
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d2.transactions.get(t.id))?.allocations).toEqual(t.allocations);

    // A line edit after linking (annotate, replayed on the server) reaches the other device.
    const annotate = (d: Device, version: number, allocations: ReturnType<typeof lines>) =>
      d.transactions.annotate(
        { transactionId: t.id, categoryId: null, allocations, note: null, priority: null },
        version,
        ids.newId(),
      );
    await annotate(d2, 0, lines(2000, 2200));
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d1.engine.sync()).status).toBe('synced');
    expect((await d1.transactions.get(t.id))?.allocations?.map((l) => l.amountMinor)).toEqual([
      2000, 2200,
    ]);

    // Both devices change the lines differently while offline: kept for review, money unchanged.
    await annotate(d1, 1, lines(1000, 3200));
    await annotate(d2, 1, lines(1000, 1000, 2200));
    for (const d of [d1, d2, d1]) await d.engine.sync();
    expect((await d2.engine.status()).needsReview).toBe(1);
    for (const d of [d1, d2]) expect(walletBalance(await d.entries(), w.id)).toBe(100_000 - 4200);
    const server = await serverEntries(cloud.user.id);
    expect(sortedIds(server)).toEqual(sortedIds(await d1.entries()));
  });

  it("14. one account's push cannot touch another account's rows", async () => {
    const a = await signedIn('rls-a');
    const da = await newProfileDevice(a);
    const wa = await wallet(da);
    await linkNew(da, a);
    await da.engine.sync();

    const b = await signedIn('rls-b');
    const db = await newProfileDevice(b);
    await linkNew(db, b);
    await db.engine.sync();
    const response = await b.account.push({
      dataFormat: 1,
      profileId: db.profileId,
      changes: [
        {
          key: `change:${ids.newId()}`,
          kind: 'change',
          command: null,
          ids: [],
          records: [
            {
              table: 'wallets',
              baseVersion: 0,
              record: { ...wa, ownerId: db.profileId, name: 'taken over', version: 1 },
            },
          ],
          entries: [],
          revisions: [],
          processed: [],
        },
      ],
    });
    expect(response).toMatchObject({
      status: 'ok',
      results: [{ status: 'rejected', code: 'VERSION_CONFLICT' }],
    });
    const [stored] = await service.select<{ data: { name: string } }>(
      'wallets',
      `select=data&id=eq.${wa.id}`,
    );
    expect(stored!.data.name).toBe('Cash');
  });

  it('22. EP-039: the same tag made on two devices is one record; links sync; a missing target is refused', async () => {
    const cloud = await signedIn('labels');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const t1 = await expense(d1, w.id, await expenseCategory(d1), 4_000);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    const entriesBefore = sortedIds(await d2.entries());

    // Both devices make "Travel" before either syncs: its id comes from the name (D4).
    const travel = await d1.tags.create('Travel');
    expect((await d2.tags.create('Travel')).id).toBe(travel.id);
    const trip = await d1.events.create(ids.newId(), {
      name: 'Summer trip',
      startDate: '2026-11-01',
      endDate: '2026-11-10',
      note: null,
      budgetMinor: 300_000,
      budgetCurrency: 'SAR',
    });
    const link = (type: 'tagged' | 'forEvent', targetType: 'tag' | 'event', targetId: Uuid) =>
      d1.links.link({
        sourceType: 'transaction',
        sourceId: t1.id,
        linkType: type,
        targetType,
        targetId,
        shareBp: null,
        shareMinor: null,
      });
    await link('tagged', 'tag', travel.id);
    await link('forEvent', 'event', trip.id);
    await d1.engine.sync();
    await d2.engine.sync();
    for (const d of [d1, d2]) {
      expect((await d.tags.list()).map((t) => t.id)).toEqual([travel.id]);
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    expect((await d2.events.get(trip.id))?.budgetMinor).toBe(300_000);
    const linked = await d2.links.listBySource(t1.id);
    expect(linked.map((l) => l.linkType).sort()).toEqual(['forEvent', 'tagged']);
    // Labels post nothing (ADR-020).
    expect(sortedIds(await d2.entries())).toEqual(entriesBefore);

    // A rename keeps the id and reaches the other device.
    await d2.tags.rename(travel.id, 'Trips', 0);
    await d2.engine.sync();
    await d1.engine.sync();
    expect((await d1.tags.get(travel.id))?.name).toBe('Trips');

    // A link whose tag never reached the server is refused, and nothing of it is written.
    const ghost = await d1.tags.create('Ghost');
    const orphan = await link('tagged', 'tag', ghost.id);
    d1.transport.tamper = (request) => ({
      ...request,
      changes: request.changes.map((c) => ({
        ...c,
        records: c.records.filter((r) => r.table !== 'tags'),
      })),
    });
    await d1.engine.sync();
    d1.transport.tamper = null;
    for (const [table, id] of [
      ['record_links', orphan.id],
      ['tags', ghost.id],
    ] as const) {
      const rows = await service.select<{ id: string }>(table, `select=id&id=eq.${id}`);
      expect(rows, table).toEqual([]);
    }
    expect((await d1.engine.status()).needsReview).toBeGreaterThan(0);
  });

  it('23. EP-053: Home preferences converge on one record; the newer change wins, no review', async () => {
    const cloud = await signedIn('homeprefs');
    const d1 = await newProfileDevice(cloud);
    await wallet(d1);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    const entriesBefore = (await d1.entries()).length;
    const input = (over: Partial<Parameters<Device['dashboardPreferences']['set']>[0]> = {}) => ({
      dashboardId: 'main',
      formFactor: 'phone' as const,
      sections: [{ id: 'goals', visible: true, order: 0 }],
      defaultPeriod: null,
      defaultCurrency: null,
      ...over,
    });
    const pause = () => new Promise((r) => setTimeout(r, 5));
    // Both devices create the phone record before either syncs: one record, with the derived
    // id, and the later change's values (D4, D5).
    await d1.dashboardPreferences.set(input({ defaultPeriod: 'week' }), null);
    await pause();
    await d2.dashboardPreferences.set(input({ defaultPeriod: 'month' }), null);
    for (const d of [d1, d2, d2, d1]) await d.engine.sync();
    for (const d of [d1, d2]) {
      expect(await d.dashboardPreferences.get('main', 'phone')).toMatchObject({
        defaultPeriod: 'month',
      });
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    const id = (await d1.dashboardPreferences.get('main', 'phone'))!.id;
    const rows = await service.select<{ id: string }>(
      'dashboard_preferences',
      `select=id&owner_id=eq.${cloud.user.id}`,
    );
    expect(rows).toEqual([{ id }]);
    // Different fields on two devices both apply.
    let v = (await d1.dashboardPreferences.get('main', 'phone'))!.version;
    await d1.dashboardPreferences.set(input({ defaultPeriod: 'month', defaultCurrency: 'USD' }), v);
    await d2.dashboardPreferences.set(
      input({ defaultPeriod: 'month', sections: [{ id: 'goals', visible: false, order: 0 }] }),
      v,
    );
    for (const d of [d1, d2, d2, d1]) await d.engine.sync();
    for (const d of [d1, d2]) {
      expect(await d.dashboardPreferences.get('main', 'phone')).toMatchObject({
        defaultCurrency: 'USD',
        sections: [{ id: 'goals', visible: false, order: 0 }],
      });
    }
    // The same field on both, twice on the older device: the newer change wins, nothing is set
    // aside for review, and the older device's queued changes are dropped.
    v = (await d1.dashboardPreferences.get('main', 'phone'))!.version;
    const merged = {
      defaultCurrency: 'USD' as const,
      sections: [{ id: 'goals', visible: false, order: 0 }],
    };
    await d2.dashboardPreferences.set(input({ ...merged, defaultPeriod: 'week' }), v);
    await d2.dashboardPreferences.set(input({ ...merged, defaultPeriod: 'month' }), v + 1);
    await pause();
    await d1.dashboardPreferences.set(input({ ...merged, defaultPeriod: 'week' }), v);
    // d1's change is the newer: it is rebased on d2's and sent again on its next sync.
    for (const d of [d2, d1, d1, d2]) await d.engine.sync();
    for (const d of [d1, d2]) {
      expect((await d.dashboardPreferences.get('main', 'phone'))!.defaultPeriod).toBe('week');
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    // An older change arriving after a newer one gives way to it.
    v = (await d1.dashboardPreferences.get('main', 'phone'))!.version;
    await d1.dashboardPreferences.set(input({ ...merged, defaultPeriod: 'month' }), v);
    await pause();
    await d2.dashboardPreferences.set(input({ ...merged, defaultPeriod: null }), v);
    for (const d of [d2, d1, d2, d2, d1]) await d.engine.sync();
    for (const d of [d1, d2]) {
      expect((await d.dashboardPreferences.get('main', 'phone'))!.defaultPeriod).toBeNull();
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    // Preferences post nothing.
    expect((await d1.entries()).length).toBe(entriesBefore);
  });

  it('25. Batch 11: attribution, member budgets, cards, wallet details and the self mark sync; orphans are refused', async () => {
    const cloud = await signedIn('batch11');
    const d1 = await newProfileDevice(cloud);
    const cash = await wallet(d1);
    const visa = await d1.wallets.create({
      name: 'Visa',
      currency: 'SAR',
      type: 'credit',
      icon: null,
      openingMinor: 0,
      ...when(1),
    });
    const ali = await d1.people.create(ids.newId(), {
      name: 'Ali',
      phone: null,
      note: null,
      groupKey: 'family',
      customGroup: null,
    });
    const t1 = await expense(d1, visa.id, await expenseCategory(d1), 6_000);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    const entriesBefore = sortedIds(await d2.entries());

    // Both devices add details to the same wallet offline: one record (derived id), fields merge.
    const fromD1 = await d1.walletDetails.set(visa.id, { creditLimitMinor: 500_000 });
    const fromD2 = await d2.walletDetails.set(visa.id, { bankName: 'Bank A', statementDay: 5 });
    expect(fromD2.id).toBe(fromD1.id);
    await d1.household.setSelf(ali.id);
    await d1.links.link({
      sourceType: 'transaction',
      sourceId: t1.id,
      linkType: 'attributedTo',
      targetType: 'person',
      targetId: ali.id,
      shareBp: 10_000,
      shareMinor: null,
    });
    const budget = await d1.memberBudgets.create(ids.newId(), {
      personId: ali.id,
      name: 'Ali',
      currency: 'SAR',
      limitMinor: 50_000,
      categoryIds: [],
      period: 'month',
    });
    const card = await d1.cards.create(ids.newId(), {
      walletId: visa.id,
      kind: 'credit',
      nickname: 'Visa gold',
      network: 'visa',
      last4: '4242',
      expiryMonth: 12,
      expiryYear: 2030,
    });
    await d1.engine.sync();
    // d2's create meets d1's: they merge, and the merged record goes up on d2's next sync.
    await d2.engine.sync();
    await d2.engine.sync();
    await d1.engine.sync();
    for (const d of [d1, d2]) {
      const details = await d.walletDetails.get(visa.id);
      expect(details).toMatchObject({
        creditLimitMinor: 500_000,
        bankName: 'Bank A',
        statementDay: 5,
      });
      expect(await d.household.selfPersonId()).toBe(ali.id);
      expect((await d.cards.list()).map((c) => c.id)).toEqual([card.id]);
      expect((await d.memberBudgets.list()).map((b) => b.id)).toEqual([budget.id]);
      expect((await d.links.listBySource(t1.id)).map((l) => l.targetId)).toEqual([ali.id]);
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    expect(
      await service.select('wallet_details', `select=id&wallet_id=eq.${visa.id}`),
    ).toHaveLength(1);
    // Labels, plans and terms post nothing (ADR-020, ADR-032).
    expect(sortedIds(await d2.entries())).toEqual(entriesBefore);
    // The wallet and person records keep the shape older apps read (option A).
    const [walletRow] = await service.select<{ data: Record<string, unknown> }>(
      'wallets',
      `select=data&id=eq.${visa.id}`,
    );
    expect(Object.keys(walletRow!.data)).not.toContain('creditLimitMinor');
    const [personRow] = await service.select<{ data: Record<string, unknown> }>(
      'people',
      `select=data&id=eq.${ali.id}`,
    );
    expect(Object.keys(personRow!.data)).not.toContain('isSelf');

    // Archiving the wallet on one device keeps its details on both.
    const v2 = (await d2.wallets.get(visa.id))!;
    await d2.wallets.archive(visa.id, v2.version);
    await d2.engine.sync();
    await d1.engine.sync();
    expect((await d1.wallets.get(visa.id))?.archivedAt).not.toBeNull();
    expect((await d1.walletDetails.get(visa.id))?.creditLimitMinor).toBe(500_000);

    // The same field set to different values on two devices is kept for review, never overwritten.
    const reviewBefore = (await d2.engine.status()).needsReview;
    await d1.walletDetails.set(cash.id, { bankName: 'One' });
    await d2.walletDetails.set(cash.id, { bankName: 'Two' });
    await d1.engine.sync();
    await d2.engine.sync();
    expect((await d2.engine.status()).needsReview).toBe(reviewBefore + 1);
    expect((await d2.walletDetails.get(cash.id))?.bankName).toBe('One');

    // A card or details record whose wallet never reached the server is refused; nothing is written.
    const ghost = await d1.wallets.create({
      name: 'Ghost',
      currency: 'SAR',
      type: 'bank',
      icon: null,
      openingMinor: 0,
      ...when(1),
    });
    const orphanCard = await d1.cards.create(ids.newId(), {
      walletId: ghost.id,
      kind: 'debit',
      nickname: 'Ghost card',
      network: 'other',
      last4: null,
      expiryMonth: null,
      expiryYear: null,
    });
    const orphanDetails = await d1.walletDetails.set(ghost.id, { bankName: 'Nowhere' });
    d1.transport.tamper = (request) => ({
      ...request,
      changes: request.changes.map((c) => ({
        ...c,
        records: c.records.filter((r) => r.table !== 'wallets'),
      })),
    });
    await d1.engine.sync();
    d1.transport.tamper = null;
    for (const [table, id] of [
      ['payment_cards', orphanCard.id],
      ['wallet_details', orphanDetails.id],
    ] as const) {
      expect(await service.select(table, `select=id&id=eq.${id}`), table).toEqual([]);
    }
  });

  it('24. ADR-048: a Return, forgiveness and a charge paid alone, made before linking, sync whole', async () => {
    const cloud = await signedIn('adr048');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const category = await expenseCategory(d1);
    const income = (await d1.categories.list({ kind: 'income' }))[0]!.id;
    const purchaseId = ids.newId();
    const debtId = ids.newId();
    await d1.debts.createFinancedPurchase(
      {
        transactionId: purchaseId,
        debtId,
        walletId: w.id,
        categoryId: category,
        amountMinor: 120_000,
        note: null,
        priority: null,
        personId: null,
        counterpartyName: 'Shop',
        dueDate: null,
        debtNote: null,
        downPayment: {
          settlementId: ids.newId(),
          movementId: ids.newId(),
          walletId: w.id,
          amountMinor: 20_000,
        },
        charges: [],
        ...when(3),
      },
      ids.newId(),
    );
    const owedOf = async (d: Device, id: Uuid) =>
      outstandingOf((await d.debts.get(id))!, await d.debts.settlementsOf(id));
    // Before linking, so both parts go up in the history upload (EP-021 D2).
    await d1.debts.returnFinancedPurchase(
      {
        returnId: ids.newId(),
        transactionId: purchaseId,
        wallet: {
          refundId: ids.newId(),
          walletId: w.id,
          amountMinor: 20_000,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
        },
        debt: { refundId: ids.newId(), amountMinor: 30_000 },
        note: null,
        expectedOwedMinor: 100_000,
        expectedRefundedMinor: 0,
        ...when(5),
      },
      (await d1.debts.get(debtId))!.version,
      ids.newId(),
    );
    const financed = (await d1.debts.get(debtId))!;
    await d1.debts.forgive(
      {
        debtId,
        forgivenessId: ids.newId(),
        amountMinor: 10_000,
        reason: null,
        expectedOwedMinor: await owedOf(d1, debtId),
        ...when(6),
      },
      financed.version,
      ids.newId(),
    );
    const lentId = ids.newId();
    await d1.debts.open(
      {
        debtId: lentId,
        direction: 'receivable',
        personId: null,
        counterpartyName: 'Sara',
        principalMinor: 10_000,
        currency: 'SAR',
        cash: null,
        dueDate: null,
        note: null,
        ...when(3),
      },
      ids.newId(),
    );
    await d1.debts.addLentCharge(
      {
        debtId: lentId,
        chargeId: ids.newId(),
        kind: 'latePayment',
        amountMinor: 500,
        note: null,
        ...when(4),
      },
      0,
      ids.newId(),
    );
    await d1.debts.settle(
      {
        settlementId: ids.newId(),
        debtId: lentId,
        walletId: w.id,
        movementId: null,
        principalMinor: 0,
        interest: null,
        charge: { transactionId: ids.newId(), amountMinor: 500, categoryId: income },
        excess: null,
        note: null,
        ...when(7),
      },
      ids.newId(),
    );
    await linkNew(d1, cloud);
    await d1.engine.sync();
    // The history upload was accepted whole: nothing waits and nothing was refused.
    expect(await d1.outbox()).toEqual([]);
    expect((await d1.engine.status()).needsReview).toBe(0);
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    for (const d of [d1, d2]) {
      expect(await owedOf(d, debtId)).toBe(100_000 - 30_000 - 10_000);
      expect(await owedOf(d, lentId)).toBe(10_000);
      // 1,000.00 opening - 200.00 down + 200.00 cash back + 5.00 charge received.
      expect(walletBalance(await d.entries(), w.id)).toBe(100_500);
      expect(await totalsBalance(d, w.id)).toBe(100_500);
      expect((await d.debts.get(debtId))!.schemaVersion).toBe(3);
    }
    const server = await serverEntries(cloud.user.id);
    expect(sortedIds(server)).toEqual(sortedIds(await d1.entries()));
    expect(sortedIds(server)).toEqual(sortedIds(await d2.entries()));
    // The part off what is owed has one entry, with no balance effect.
    const refunds = await service.select<{ id: string; data: Record<string, unknown> }>(
      'refunds',
      `select=id,data&owner_id=eq.${cloud.user.id}`,
    );
    const offDebt = refunds.find((r) => r.data['againstDebtId'] === debtId)!;
    expect(server.filter((e) => e.sourceId === offDebt.id).map((e) => e.affectsBalance)).toEqual([
      false,
    ]);

    // After linking: a forgiveness on d2 and a payment on d1 meet on the server.
    const onD2 = (await d2.debts.get(debtId))!;
    await d1.debts.settle(
      {
        settlementId: ids.newId(),
        debtId,
        walletId: w.id,
        movementId: ids.newId(),
        principalMinor: 10_000,
        interest: null,
        excess: null,
        note: null,
        ...when(8),
      },
      ids.newId(),
    );
    await d2.debts.forgive(
      {
        debtId,
        forgivenessId: ids.newId(),
        amountMinor: 5_000,
        reason: null,
        expectedOwedMinor: await owedOf(d2, debtId),
        ...when(9),
      },
      onD2.version,
      ids.newId(),
    );
    for (const d of [d1, d2, d1, d2]) await d.engine.sync();
    // The forgiveness was made against what d2 saw; it waits for review and applies nothing.
    expect((await d2.engine.status()).needsReview).toBeGreaterThan(0);
    for (const d of [d1, d2]) {
      expect(await owedOf(d, debtId)).toBe(50_000);
      expect(walletBalance(await d.entries(), w.id)).toBe(90_500);
    }
  });

  it('26. EP-113: a charge return syncs whole; two devices returning too much send one to review', async () => {
    const cloud = await signedIn('ep113');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const income = (await d1.categories.list({ kind: 'income' }))[0]!.id;
    const lentId = ids.newId();
    const chargeId = ids.newId();
    await d1.debts.open(
      {
        debtId: lentId,
        direction: 'receivable',
        personId: null,
        counterpartyName: 'Sara',
        principalMinor: 10_000,
        currency: 'SAR',
        cash: null,
        dueDate: null,
        note: null,
        ...when(3),
      },
      ids.newId(),
    );
    await d1.debts.addLentCharge(
      { debtId: lentId, chargeId, kind: 'latePayment', amountMinor: 500, note: null, ...when(4) },
      0,
      ids.newId(),
    );
    const payment = await d1.debts.settle(
      {
        settlementId: ids.newId(),
        debtId: lentId,
        walletId: w.id,
        movementId: null,
        principalMinor: 0,
        interest: null,
        charge: { transactionId: ids.newId(), amountMinor: 500, categoryId: income },
        excess: null,
        note: null,
        ...when(7),
      },
      ids.newId(),
    );
    const giveBack = (d: Device, amountMinor: number, returnedMinor: number, day: number) =>
      d.debts.returnCharge(
        {
          debtId: lentId,
          chargeId,
          refundId: ids.newId(),
          walletId: w.id,
          amountMinor,
          parts: [
            {
              paymentId: payment.id,
              amountMinor,
              expectedPaidMinor: 500,
              expectedReturnedMinor: returnedMinor,
            },
          ],
          note: null,
          ...when(day),
        },
        ids.newId(),
      );
    // Before linking, so the return goes up in the history upload (EP-021 D2).
    await giveBack(d1, 200, 0, 8);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    expect(await d1.outbox()).toEqual([]);
    expect((await d1.engine.status()).needsReview).toBe(0);
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    const returnsOf = async (d: Device) =>
      (await d.refunds.listAgainstDebt(lentId)).filter((r) => r.status === 'posted');
    for (const d of [d1, d2]) {
      expect((await returnsOf(d)).map((r) => r.amountMinor)).toEqual([200]);
      // 1,000.00 opening + 5.00 charge received - 2.00 given back.
      expect(walletBalance(await d.entries(), w.id)).toBe(100_300);
      expect(await totalsBalance(d, w.id)).toBe(100_300);
    }
    const server = await serverEntries(cloud.user.id);
    expect(sortedIds(server)).toEqual(sortedIds(await d2.entries()));
    expect(server.filter((e) => e.entryType === 'INCOME_RETURN').map((e) => e.deltaMinor)).toEqual([
      -200,
    ]);

    // Each device gives back 2.00 more of the 3.00 left; together they would pass what was paid.
    await giveBack(d1, 200, 200, 9);
    await giveBack(d2, 200, 200, 9);
    for (const d of [d1, d2, d1, d2]) await d.engine.sync();
    expect((await d2.engine.status()).needsReview).toBeGreaterThan(0);
    for (const d of [d1, d2]) {
      expect((await returnsOf(d)).map((r) => r.amountMinor)).toEqual([200, 200]);
      // d2's refused return is voided and kept out of its balance (EP-022 D8).
      expect(await totalsBalance(d, w.id)).toBe(100_100);
    }
    const after = await serverEntries(cloud.user.id);
    expect(after.filter((e) => e.entryType === 'INCOME_RETURN')).toHaveLength(2);
  });
  it('27. EP-116: a return of income syncs whole; too much from two devices and a stale void of the income go to review; an older app holds a newer return', async () => {
    const cloud = await signedIn('ep116');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const salary = (await d1.categories.list({ kind: 'income' }))[0]!.id;
    const incomeId = ids.newId();
    await d1.transactions.record(
      {
        transactionId: incomeId,
        kind: 'income',
        walletId: w.id,
        categoryId: salary,
        amountMinor: 1_000,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...when(3),
      },
      ids.newId(),
    );
    const giveBack = (d: Device, amountMinor: number, day: number) =>
      d.refunds.returnIncome(
        {
          refundId: ids.newId(),
          transactionId: incomeId,
          walletId: w.id,
          amountMinor,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
          lines: null,
          note: null,
          ...when(day),
        },
        ids.newId(),
      );
    // Before linking, so the return goes up in the history upload (EP-021 D2).
    await giveBack(d1, 300, 4);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    expect(await d1.outbox()).toEqual([]);
    expect((await d1.engine.status()).needsReview).toBe(0);
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    const returnsOf = async (d: Device) =>
      (await d.refunds.listForOriginal(incomeId)).filter((r) => r.status === 'posted');
    for (const d of [d1, d2]) {
      expect((await returnsOf(d)).map((r) => r.amountMinor)).toEqual([300]);
      // 1,000.00 opening + 10.00 income - 3.00 given back.
      expect(walletBalance(await d.entries(), w.id)).toBe(100_700);
      expect(await totalsBalance(d, w.id)).toBe(100_700);
    }
    const server = await serverEntries(cloud.user.id);
    expect(sortedIds(server)).toEqual(sortedIds(await d2.entries()));

    // Each device gives back 5.00 of the 7.00 left offline; together they would pass the income.
    await giveBack(d1, 500, 5);
    await giveBack(d2, 500, 5);
    for (const d of [d1, d2, d1, d2]) await d.engine.sync();
    expect((await d2.engine.status()).needsReview).toBeGreaterThan(0);
    for (const d of [d1, d2]) {
      expect((await returnsOf(d)).map((r) => r.amountMinor).sort()).toEqual([300, 500]);
      expect(await totalsBalance(d, w.id)).toBe(100_200);
    }
    const after = await serverEntries(cloud.user.id);
    expect(after.filter((e) => e.entryType === 'INCOME_RETURN')).toHaveLength(2);

    // A void of the income from a device that has not seen its return yet: the server refuses
    // it with the current rules and sends it to review; the server's income and return stay.
    const second = ids.newId();
    await d1.transactions.record(
      {
        transactionId: second,
        kind: 'income',
        walletId: w.id,
        categoryId: salary,
        amountMinor: 400,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...when(6),
      },
      ids.newId(),
    );
    await d1.engine.sync();
    await d2.engine.sync();
    await d1.refunds.returnIncome(
      {
        refundId: ids.newId(),
        transactionId: second,
        walletId: w.id,
        amountMinor: 100,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        lines: null,
        note: null,
        ...when(7),
      },
      ids.newId(),
    );
    await d1.engine.sync();
    await d2.transactions.void(second, 0, ids.newId());
    const reviewsBefore = (await d2.engine.status()).needsReview;
    await d2.engine.sync();
    expect((await d2.engine.status()).needsReview).toBeGreaterThan(reviewsBefore);
    const onServer = await serverEntries(cloud.user.id);
    expect(onServer.filter((e) => e.sourceId === second && e.entryType === 'REVERSAL')).toEqual([]);
    expect(await totalsBalance(d1, w.id)).toBe(100_500);

    // An older app holds a refund newer than it knows: kept, sync goes on, reports say incomplete.
    const d3 = await adopt(cloud, d1.profileId);
    const newer = {
      ...(await returnsOf(d1))[0]!,
      id: ids.newId(),
      schemaVersion: 99,
      occurredLocalDate: '2026-11-06',
    };
    d3.transport.inject = [{ table: 'refunds', seq: 0, data: newer }];
    expect(await d3.engine.sync()).toMatchObject({ status: 'synced' });
    const held = await d3.raw.transaction((tx) => tx.listSyncItems('holding'));
    expect(held.map((h) => (h.data as { table: string }).table)).toEqual(['refunds']);
    expect(await d3.refunds.get(newer.id)).toBeNull();
    const dates = await d3.raw.transaction((tx) => tx.getMeta(UNKNOWN_ENTRY_DATES_META));
    expect(JSON.parse(dates!)).toEqual(['2026-11-06']);
    expect(await totalsBalance(d3, w.id)).toBe(100_500);
  });

  it('28. EP-114: fields from a newer app survive pulls, edits, a merge and a revision; nothing goes to review', async () => {
    const cloud = await signedIn('newer-fields');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const category = await expenseCategory(d1);
    const t = await expense(d1, w.id, category, 2_500);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();

    // G1: a settings record and a financial record gain a field on the server.
    newerAppWrites('wallets', w.id, FUTURE);
    newerAppWrites('transactions', t.id, FUTURE);
    expect(await d2.engine.sync()).toMatchObject({ status: 'synced' });
    expect(await d2.wallets.get(w.id)).toMatchObject({ version: 1, ...FUTURE });
    expect(await d2.transactions.get(t.id)).toMatchObject({ version: 1, ...FUTURE });
    expect(await d2.raw.transaction((tx) => tx.listSyncItems('holding'))).toEqual([]);

    // Known-field edits keep the field, on the device and in what it sends.
    const server2 = newerServer(d2, ['addedByNewerApp']);
    await d2.wallets.update(w.id, { name: 'Pocket' }, 1);
    await d2.transactions.annotate(
      { transactionId: t.id, categoryId: category, note: 'edited', priority: null },
      1,
      ids.newId(),
    );
    await d2.engine.sync();
    expect(await d2.outbox()).toEqual([]);
    expect((await d2.engine.status()).needsReview).toBe(0);
    expect(server2.sent.map((r) => r.record)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: w.id, name: 'Pocket', ...FUTURE }),
        expect.objectContaining({ id: t.id, note: 'edited', ...FUTURE }),
      ]),
    );
    server2.restore();
    expect(JSON.parse(sql(`SELECT data FROM public.wallets WHERE id = '${w.id}'`))).toMatchObject({
      name: 'Pocket',
      version: 2,
      ...FUTURE,
    });
    expect(
      JSON.parse(sql(`SELECT data FROM public.transactions WHERE id = '${t.id}'`)),
    ).toMatchObject({ note: 'edited', version: 2, ...FUTURE });
    await d1.engine.sync();
    expect(await d1.wallets.get(w.id)).toMatchObject({ name: 'Pocket', ...FUTURE });

    // G6: an offline edit meets a newer app's change on the server; the merge keeps its field.
    const server1 = newerServer(d1, ['addedByNewerApp', 'secondField']);
    await d1.wallets.update(w.id, { icon: 'cash' }, 2);
    newerAppWrites('wallets', w.id, { secondField: 7 });
    await d1.engine.sync();
    server1.restore();
    await d1.engine.sync();
    server1.restore();
    await d1.engine.sync();
    expect(server1.sent.at(-1)?.record).toMatchObject({
      name: 'Pocket',
      icon: 'cash',
      secondField: 7,
      ...FUTURE,
    });
    expect(await d1.wallets.get(w.id)).toMatchObject({ icon: 'cash', secondField: 7, ...FUTURE });
    expect(await d1.outbox()).toEqual([]);
    expect((await d1.engine.status()).needsReview).toBe(0);
    const merged = JSON.parse(
      sql(`SELECT data FROM public.wallets WHERE id = '${w.id}'`),
    ) as object;
    expect(merged).toMatchObject({ name: 'Pocket', icon: 'cash', secondField: 7, ...FUTURE });

    // G2: a revision from a newer app does not stop sync.
    const revision = {
      id: ids.newId(),
      ownerId: d1.profileId,
      createdAt: clock.now(),
      schemaVersion: 1,
      deviceId: ids.newId(),
      recordType: 'transaction',
      recordId: t.id,
      version: 3,
      earlier: { note: 'edited' },
      ...FUTURE,
    };
    d2.transport.inject = [{ table: 'record_revisions', seq: 0, data: revision }];
    expect(await d2.engine.sync()).toMatchObject({ status: 'synced' });
    const kept = await d2.raw.transaction((tx) =>
      tx.listRevisions({ ownerId: d2.profileId, recordId: t.id }),
    );
    expect(kept.find((r) => r.id === revision.id)).toMatchObject(FUTURE);

    // Balances never moved.
    expect(await totalsBalance(d1, w.id)).toBe(97_500);
    expect(await totalsBalance(d2, w.id)).toBe(97_500);
  });

  it('29. EP-114: a record a newer app raised is held; its copy and what depends on it are read-only; other records sync; an update releases it', async () => {
    const cloud = await signedIn('newer-version');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const category = await expenseCategory(d1);
    const t = await expense(d1, w.id, category, 1_000, 3);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();

    // G3: the transaction and the wallet move to a schema version this app does not know.
    newerAppWrites('transactions', t.id, { schemaVersion: 99, note: 'newer' });
    newerAppWrites('wallets', w.id, { schemaVersion: 99 });
    expect(await d2.engine.sync()).toMatchObject({ status: 'synced' });
    const held = await d2.raw.transaction((tx) => tx.listSyncItems('holding'));
    expect(held.map((h) => (h.data as { table: string }).table).sort()).toEqual([
      'transactions',
      'wallets',
    ]);
    // Reports say they may be incomplete: the transaction's date, and every date for the wallet.
    const metas = await d2.raw.transaction(async (tx) => ({
      dates: await tx.getMeta(UNKNOWN_ENTRY_DATES_META),
      undated: await tx.getMeta(HELD_UNDATED_META),
    }));
    expect(JSON.parse(metas.dates!)).toEqual(['2026-11-03']);
    expect(metas.undated).toBe('1');

    // The device's older copies cannot be changed, directly or through a record naming them.
    await expectUpgradeRequired(() => d2.transactions.void(t.id, 0, ids.newId()));
    await expectUpgradeRequired(() =>
      d2.transactions.annotate(
        { transactionId: t.id, categoryId: category, note: 'mine', priority: null },
        0,
        ids.newId(),
      ),
    );
    await expectUpgradeRequired(() => d2.wallets.update(w.id, { name: 'Renamed' }, 0));
    await expectUpgradeRequired(() =>
      d2.links.link({
        sourceType: 'transaction',
        sourceId: t.id,
        linkType: 'forEvent',
        targetType: 'event',
        targetId: ids.newId(),
        shareBp: null,
        shareMinor: null,
      }),
    );
    expect(await d2.outbox()).toEqual([]);
    expect((await d2.transactions.get(t.id))!.note).toBeNull();

    // Unrelated records keep syncing both ways, and money stays right.
    const other = await expense(d1, w.id, category, 300, 4);
    await d1.engine.sync();
    await d2.engine.sync();
    expect(await d2.transactions.get(other.id)).toMatchObject({ amountMinor: 300 });
    const mine = await expense(d2, w.id, category, 200, 5);
    await d2.engine.sync();
    await d1.engine.sync();
    expect(await d1.transactions.get(mine.id)).toMatchObject({ amountMinor: 200 });
    expect(await totalsBalance(d2, w.id)).toBe(98_500);
    expect(await totalsBalance(d1, w.id)).toBe(98_500);

    // An update that knows the rows: simulated by the server copies coming back to a known version.
    newerAppWrites('transactions', t.id, { schemaVersion: 4 });
    newerAppWrites('wallets', w.id, { schemaVersion: 2 });
    await d2.engine.sync();
    expect(await d2.raw.transaction((tx) => tx.listSyncItems('holding'))).toEqual([]);
    expect(await d2.transactions.get(t.id)).toMatchObject({ note: 'newer', version: 2 });
    const after = await d2.raw.transaction(async (tx) => ({
      dates: await tx.getMeta(UNKNOWN_ENTRY_DATES_META),
      undated: await tx.getMeta(HELD_UNDATED_META),
      ids: await tx.getMeta(HELD_IDS_META),
    }));
    expect(JSON.parse(after.dates!)).toEqual([]);
    expect(after.undated).toBe('0');
    expect(JSON.parse(after.ids!)).toEqual([]);
    await d2.transactions.annotate(
      { transactionId: t.id, categoryId: category, note: 'mine now', priority: null },
      2,
      ids.newId(),
    );
    await d2.engine.sync();
    expect(await d2.outbox()).toEqual([]);
  });
  it('30. EP-017: purchases from several wallets and receipts sync; a payment changed on one device and the purchase deleted on the other goes to review', async () => {
    const cloud = await signedIn('purchases');
    const d1 = await newProfileDevice(cloud);
    const cash = await wallet(d1);
    const bank = await d1.wallets.create({
      name: 'Bank',
      currency: 'SAR',
      type: 'bank',
      icon: null,
      openingMinor: 50_000,
      ...when(1),
    });
    const [food, home] = (await d1.categories.list({ kind: 'expense' })).map((c) => c.id);
    const purchase = (day: number) => ({
      groupId: ids.newId(),
      categoryId: food!,
      payments: [
        { transactionId: ids.newId(), walletId: cash.id, amountMinor: 6000 },
        { transactionId: ids.newId(), walletId: bank.id, amountMinor: 4000 },
      ],
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      ...when(day),
    });
    // Made before linking, with a draft receipt: both go up with the history upload.
    const first = purchase(2);
    await d1.transactions.recordGroup(first, ids.newId());
    const receiptId = ids.newId();
    await d1.receipts.create(
      receiptId,
      { transactionId: null, groupId: first.groupId },
      {
        merchantName: 'Market',
        receiptDate: '2026-11-02',
        invoiceNumber: 'INV-7',
        pricesIncludeTax: true,
        status: 'draft',
        lines: [],
      },
    );
    await linkNew(d1, cloud);
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d2.transactions.getGroup(first.groupId))?.payments).toHaveLength(2);
    expect((await d2.receipts.get(receiptId))?.invoiceNumber).toBe('INV-7');

    // Recorded after linking: the server replays group.record; a retry of the push posts nothing.
    const second = purchase(3);
    await d1.transactions.recordGroup(second, ids.newId());
    expect((await d1.engine.sync()).status).toBe('synced');
    expect((await d1.engine.sync()).status).toBe('synced');
    expect((await d2.engine.sync()).status).toBe('synced');
    const server = await serverEntries(cloud.user.id);
    for (const d of [d1, d2]) {
      expect(sortedIds(await d.entries())).toEqual(sortedIds(server));
      expect(walletBalance(await d.entries(), cash.id)).toBe(100_000 - 12_000);
      expect(walletBalance(await d.entries(), bank.id)).toBe(50_000 - 8000);
    }

    // A confirmed receipt sets the categories on both payments through group.annotate.
    const live = (await d2.transactions.getGroup(second.groupId))!.payments;
    await d2.transactions.annotateGroup(
      {
        groupId: second.groupId,
        categoryId: null,
        allocations: [
          { categoryId: food!, amountMinor: 7000, note: null },
          { categoryId: home!, amountMinor: 3000, note: null },
        ],
        payments: live.map((t) => ({ transactionId: t.id, expectedVersion: t.version })),
      },
      ids.newId(),
    );
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d1.engine.sync()).status).toBe('synced');
    const lines = (await d1.transactions.getGroup(second.groupId))!.payments.flatMap(
      (t) => t.allocations ?? [],
    );
    expect(lines.reduce((sum, l) => sum + l.amountMinor, 0)).toBe(10_000);

    // Offline on both: d1 changes one payment's amount, d2 deletes the whole purchase. The void
    // names the payment at the version d2 saw, so the server refuses it; nothing is voided unseen.
    const cashPayment = (await d1.transactions.get(second.payments[0]!.transactionId))!;
    await d1.transactions.revise(
      {
        transactionId: cashPayment.id,
        kind: 'expense',
        walletId: cash.id,
        amountMinor: 6500,
        categoryId: cashPayment.categoryId,
        ...(cashPayment.allocations === undefined
          ? {}
          : {
              allocations: cashPayment.allocations.map((l, i) =>
                i === 0 ? { ...l, amountMinor: l.amountMinor + 500 } : l,
              ),
            }),
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...when(3),
      },
      cashPayment.version,
      ids.newId(),
    );
    const group = (await d2.transactions.getGroup(second.groupId))!.group;
    await d2.transactions.voidGroup(second.groupId, group.version, ids.newId());
    const reviewBefore = (await d2.engine.status()).needsReview;
    expect((await d1.engine.sync()).status).toBe('synced');
    await d2.engine.sync();
    await d2.engine.sync();
    expect((await d2.engine.status()).needsReview).toBe(reviewBefore + 1);
    const after = await serverEntries(cloud.user.id);
    expect(walletBalance(after, cash.id)).toBe(100_000 - 12_500);
    expect(walletBalance(after, bank.id)).toBe(50_000 - 8000);
    const [stored] = await service.select<{ data: { status: string } }>(
      'transaction_groups',
      `select=data&id=eq.${second.groupId}`,
    );
    expect(stored!.data.status).toBe('posted');
  });
  it('31. EP-045: the same merchant and product made on two devices are one record each; links and receipts sync; a missing merchant or product is refused', async () => {
    const cloud = await signedIn('merchants');
    const d1 = await newProfileDevice(cloud);
    const w = await wallet(d1);
    const food = await expenseCategory(d1);
    const t1 = await expense(d1, w.id, food, 7_000);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    const entriesBefore = sortedIds(await d2.entries());

    // Both devices make "Corner Shop" and "Rice" before either syncs: ids come from the names (M2).
    // The same name and fields on both: one record, merged with no review.
    const shop = await d1.merchants.create({ name: 'Corner Shop', note: null, rating: 4 });
    expect((await d2.merchants.create({ name: 'Corner Shop', note: null, rating: 4 })).id).toBe(
      shop.id,
    );
    const rice = await d1.products.create({ name: 'Rice', brand: null, defaultUnit: 'kg' });
    expect((await d2.products.create({ name: 'Rice', brand: null, defaultUnit: 'kg' })).id).toBe(
      rice.id,
    );
    const atShop = (merchant: Uuid) =>
      d1.links.link({
        sourceType: 'transaction',
        sourceId: t1.id,
        linkType: 'atMerchant',
        targetType: 'merchant',
        targetId: merchant,
        shareBp: null,
        shareMinor: null,
      });
    await atShop(shop.id);
    const line = (productId: Uuid) => ({
      kind: 'item' as const,
      description: 'Rice',
      productId,
      quantity: '2',
      unit: 'kg',
      unitPriceMinor: 3_500,
      totalMinor: 7_000,
      discountMinor: 0,
      taxMinor: 0,
      taxable: true,
      categoryId: food,
      note: null,
    });
    const receiptId = ids.newId();
    await d1.receipts.create(
      receiptId,
      { transactionId: t1.id, groupId: null },
      {
        merchantName: null,
        merchantId: shop.id,
        receiptDate: null,
        invoiceNumber: null,
        pricesIncludeTax: true,
        status: 'confirmed',
        lines: [line(rice.id)],
      },
    );
    expect((await d1.engine.sync()).status).toBe('synced');
    expect((await d2.engine.sync()).status).toBe('synced');
    await d1.engine.sync();
    for (const d of [d1, d2]) {
      expect((await d.merchants.list()).map((m) => m.id)).toEqual([shop.id]);
      expect((await d.products.list()).map((p) => p.id)).toEqual([rice.id]);
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    expect((await d2.links.listBySource(t1.id)).map((l) => l.linkType)).toEqual(['atMerchant']);
    const pulled = await d2.receipts.get(receiptId);
    expect(pulled?.merchantId).toBe(shop.id);
    expect(pulled?.lines[0]).toMatchObject({ productId: rice.id });
    // Merchants and products post nothing (ADR-053).
    expect(sortedIds(await d2.entries())).toEqual(entriesBefore);

    // A rename keeps the id and reaches the other device.
    await d2.merchants.update(
      shop.id,
      { name: 'Corner Market', note: null, rating: 4 },
      (await d2.merchants.get(shop.id))!.version,
    );
    await d2.engine.sync();
    await d1.engine.sync();
    expect((await d1.merchants.get(shop.id))?.name).toBe('Corner Market');

    // Made on both with a different rating: still one record, and the rating waits for review
    // (the settings-record merge, EP-021 D5); nothing posts.
    const cafe = await d1.merchants.create({ name: 'Cafe', note: null, rating: 5 });
    expect((await d2.merchants.create({ name: 'Cafe', note: null, rating: 2 })).id).toBe(cafe.id);
    const reviewBefore =
      (await d1.engine.status()).needsReview + (await d2.engine.status()).needsReview;
    await d1.engine.sync();
    await d2.engine.sync();
    await d1.engine.sync();
    expect((await d1.engine.status()).needsReview + (await d2.engine.status()).needsReview).toBe(
      reviewBefore + 1,
    );
    for (const d of [d1, d2]) {
      expect((await d.merchants.list()).filter((m) => m.id === cafe.id)).toHaveLength(1);
    }
    expect(sortedIds(await d2.entries())).toEqual(entriesBefore);

    // A link or a receipt naming a merchant or product that never reached the server is refused,
    // and nothing of it is written.
    const ghost = await d1.merchants.create({ name: 'Ghost', note: null, rating: null });
    const orphanLink = await atShop(ghost.id);
    const ghostProduct = await d1.products.create({
      name: 'Ghost rice',
      brand: null,
      defaultUnit: null,
    });
    const t2 = await expense(d1, w.id, food, 7_000);
    const orphanReceipt = ids.newId();
    await d1.receipts.create(
      orphanReceipt,
      { transactionId: t2.id, groupId: null },
      {
        merchantName: null,
        receiptDate: null,
        invoiceNumber: null,
        pricesIncludeTax: true,
        status: 'draft',
        lines: [line(ghostProduct.id)],
      },
    );
    d1.transport.tamper = (request) => ({
      ...request,
      changes: request.changes.map((c) => ({
        ...c,
        records: c.records.filter((r) => r.table !== 'merchants' && r.table !== 'products'),
      })),
    });
    await d1.engine.sync();
    d1.transport.tamper = null;
    for (const [table, id] of [
      ['record_links', orphanLink.id],
      ['receipts', orphanReceipt],
      ['merchants', ghost.id],
      ['products', ghostProduct.id],
    ] as const) {
      const rows = await service.select<{ id: string }>(table, `select=id&id=eq.${id}`);
      expect(rows, table).toEqual([]);
    }
    expect((await d1.engine.status()).needsReview).toBeGreaterThan(0);
  });
  it('32. EP-042: assets and their cash sync; valuations post nothing; a plain movement edit of an asset and a valuation of a missing asset are refused', async () => {
    const cloud = await signedIn('assets');
    const d1 = await newProfileDevice(cloud);
    const cash = await wallet(d1);
    const asset = (name: string, cashMinor: number | null, day: number) => {
      const assetId = ids.newId();
      return {
        assetId,
        name,
        kind: 'vehicle' as const,
        currency: 'SAR' as const,
        valueMinor: 20_000,
        ownershipBasisPoints: 10_000,
        note: null,
        cash:
          cashMinor === null
            ? null
            : { walletId: cash.id, movementId: ids.newId(), amountMinor: cashMinor },
        ...when(day),
      };
    };
    // Bought before linking: the asset and its movement go up with the history upload.
    const first = asset('Car', 21_000, 2);
    await d1.assets.acquire(first, ids.newId());
    await linkNew(d1, cloud);
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d2.assets.get(first.assetId))?.paidMinor).toBe(21_000);

    // Bought after linking: the server replays asset.acquire; a valuation and an ownership
    // change post nothing.
    const second = asset('Boat', 30_000, 3);
    await d1.assets.acquire(second, ids.newId());
    await d1.assets.addValuation(ids.newId(), {
      assetId: second.assetId,
      date: '2026-11-04',
      valueMinor: 28_000,
      note: null,
    });
    await d1.assets.addOwnership(ids.newId(), {
      assetId: second.assetId,
      date: '2026-11-04',
      basisPoints: 5_000,
      note: null,
    });
    expect((await d1.engine.sync()).status).toBe('synced');
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d2.assets.listValuations()).map((v) => v.valueMinor)).toEqual([28_000]);
    expect((await d2.assets.listOwnership()).map((o) => o.basisPoints)).toEqual([5_000]);

    // Sold on the other device: the proceeds reach the wallet everywhere, never as income.
    await d2.assets.dispose(
      {
        assetId: second.assetId,
        kind: 'sold',
        sale: { walletId: cash.id, movementId: ids.newId(), amountMinor: 33_000 },
        note: null,
        ...when(5),
      },
      (await d2.assets.get(second.assetId))!.version,
      ids.newId(),
    );
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d1.engine.sync()).status).toBe('synced');
    const server = await serverEntries(cloud.user.id);
    for (const d of [d1, d2]) {
      expect(sortedIds(await d.entries())).toEqual(sortedIds(server));
      expect(walletBalance(await d.entries(), cash.id)).toBe(100_000 - 21_000 - 30_000 + 33_000);
      expect((await d.assets.get(second.assetId))?.disposal?.proceedsMinor).toBe(33_000);
    }

    // A push that changes an asset's cash with a plain movement command is refused: only the
    // asset's own commands move it, so the asset and its cash never drift apart.
    const before = (await d1.assets.get(first.assetId))!;
    await d1.assets.revise(
      {
        assetId: first.assetId,
        cash: { walletId: cash.id, movementId: before.movementId!, amountMinor: 1 },
        ...when(2),
      },
      before.version,
      ids.newId(),
    );
    d1.transport.tamper = (request) => ({
      ...request,
      changes: request.changes.map((c) =>
        c.command?.type === 'asset.revise'
          ? {
              ...c,
              command: {
                ...c.command,
                type: 'movement.revise',
                expectedVersion: 0,
                payload: {
                  movementId: before.movementId!,
                  walletId: cash.id,
                  purpose: 'ASSET_BUY',
                  amountMinor: 1,
                  subject: { type: 'asset', id: first.assetId },
                  note: null,
                  ...when(2),
                },
              },
            }
          : c,
      ),
    });
    await d1.engine.sync();
    d1.transport.tamper = null;
    expect(walletBalance(await serverEntries(cloud.user.id), cash.id)).toBe(
      100_000 - 21_000 - 30_000 + 33_000,
    );
    const [movement] = await service.select<{ data: { amountMinor: number; version: number } }>(
      'movements',
      `select=data&id=eq.${before.movementId!}`,
    );
    expect(movement!.data).toMatchObject({ amountMinor: 21_000, version: 0 });
    expect((await d1.engine.status()).needsReview).toBeGreaterThan(0);

    // A valuation naming an asset the account does not hold is refused, and nothing is written.
    const orphan = ids.newId();
    await d2.store.transaction((tx) =>
      tx.put(
        'asset_valuations',
        {
          id: orphan,
          ownerId: d2.profileId,
          createdAt: clock.now(),
          updatedAt: clock.now(),
          schemaVersion: 1,
          version: 0,
          deletedAt: null,
          deviceId: ids.newId(),
          assetId: ids.newId(),
          date: '2026-11-06',
          valueMinor: 1,
          note: null,
        },
        null,
      ),
    );
    await d2.engine.sync();
    expect(await service.select('asset_valuations', `select=id&id=eq.${orphan}`)).toEqual([]);
    expect((await d2.engine.status()).needsReview).toBeGreaterThan(0);
  });

  it('33. EP-042 part 2: part sales, selling costs, co-owners and damage sync; a part sale against a changed ownership history waits for review', async () => {
    const cloud = await signedIn('assets-part2');
    const d1 = await newProfileDevice(cloud);
    const cash = await wallet(d1);
    await linkNew(d1, cloud);
    const assetId = ids.newId();
    await d1.assets.acquire(
      {
        assetId,
        name: 'Land',
        kind: 'land',
        currency: 'SAR',
        valueMinor: 80_000,
        ownershipBasisPoints: 10_000,
        note: null,
        cash: { walletId: cash.id, movementId: ids.newId(), amountMinor: 40_000 },
        ...when(2),
      },
      ids.newId(),
    );
    await d1.assets.setDetails(
      { assetId, totalCostMinor: 80_000, historicalCostMinor: null, depreciation: null },
      0,
      ids.newId(),
    );
    await d1.assets.saveEvent(
      ids.newId(),
      { assetId, date: '2026-11-03', description: 'Flood', note: null },
      null,
    );
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d2.assets.get(assetId))?.totalCostMinor).toBe(80_000);
    expect((await d2.assets.listEvents()).map((e) => e.description)).toEqual(['Flood']);

    // d2 lowers the share to 60% from day 3; d1, not yet aware, sells 25% of 100% on day 4.
    await d2.assets.addOwnership(ids.newId(), {
      assetId,
      date: '2026-11-03',
      basisPoints: 6_000,
      note: null,
    });
    expect((await d2.engine.sync()).status).toBe('synced');
    const stale = (await d1.assets.get(assetId))!;
    await d1.assets.sellPart(
      {
        assetId,
        saleId: ids.newId(),
        basisPointsSold: 2_500,
        heldBasisPoints: 10_000,
        sale: { walletId: cash.id, movementId: ids.newId(), amountMinor: 9_000 },
        grossMinor: 10_000,
        sellingCostsMinor: 1_000,
        note: null,
        ...when(4),
      },
      stale.version,
      ids.newId(),
    );
    await d1.engine.sync();
    expect((await d1.engine.status()).needsReview).toBeGreaterThan(0);
    expect(walletBalance(await serverEntries(cloud.user.id), cash.id)).toBe(100_000 - 40_000);

    // d2, which sees 60%, sells 10% with selling costs: one ASSET_SELL of the net, everywhere.
    const current = (await d2.assets.get(assetId))!;
    await d2.assets.sellPart(
      {
        assetId,
        saleId: ids.newId(),
        basisPointsSold: 1_000,
        heldBasisPoints: 6_000,
        sale: { walletId: cash.id, movementId: ids.newId(), amountMinor: 3_500 },
        grossMinor: 4_000,
        sellingCostsMinor: 500,
        note: null,
        ...when(5),
      },
      current.version,
      ids.newId(),
    );
    expect((await d2.engine.sync()).status).toBe('synced');
    await d1.engine.sync();
    const server = await serverEntries(cloud.user.id);
    expect(walletBalance(server, cash.id)).toBe(100_000 - 40_000 + 3_500);
    expect(walletBalance(await d2.entries(), cash.id)).toBe(100_000 - 40_000 + 3_500);
    const [stored] = await service.select<{
      data: { schemaVersion: number; partSales: unknown[] };
    }>('assets', `select=data&id=eq.${assetId}`);
    expect(stored!.data.schemaVersion).toBe(2);
    expect(stored!.data.partSales).toHaveLength(1);

    // A co-owner row naming a person the account does not hold is refused; nothing is written.
    const orphan = ids.newId();
    await d2.store.transaction((tx) =>
      tx.put(
        'asset_ownership',
        {
          id: orphan,
          ownerId: d2.profileId,
          createdAt: clock.now(),
          updatedAt: clock.now(),
          schemaVersion: 2,
          version: 0,
          deletedAt: null,
          deviceId: ids.newId(),
          assetId,
          date: '2026-11-06',
          basisPoints: 1_000,
          personId: ids.newId(),
          note: null,
        },
        null,
      ),
    );
    await d2.engine.sync();
    expect(await service.select('asset_ownership', `select=id&id=eq.${orphan}`)).toEqual([]);
    expect((await d2.engine.status()).needsReview).toBeGreaterThan(0);
  });

  it('34. EP-043: gold trades sync and replay; prices post nothing; two offline sales above what is held leave the second for review; a plain movement edit of a trade is refused', async () => {
    const cloud = await signedIn('holdings');
    const d1 = await newProfileDevice(cloud);
    const cash = await wallet(d1);
    const holdingId = ids.newId();
    const trade = (grams: string, amountMinor: number, day: number) => ({
      holdingId,
      tradeId: ids.newId(),
      grams,
      enteredWeight: grams,
      enteredUnit: 'g' as const,
      cash: { walletId: cash.id, movementId: ids.newId(), amountMinor },
      conversion: null,
      note: null,
      ...when(day),
    });
    // Bought before linking: the holding, its trade and movement go up with the history upload.
    await d1.holdings.buy(
      {
        ...trade('10', 25_000, 2),
        holding: {
          name: null,
          form: 'bar',
          purity: { kind: 'karat', karat: 24 },
          currency: 'SAR',
          note: null,
        },
        purchase: { priceMinor: 25_000, makingChargesMinor: 0, taxMinor: 0, feesMinor: 0 },
      },
      ids.newId(),
    );
    await linkNew(d1, cloud);
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d2.holdings.get(holdingId))?.purity).toEqual({ kind: 'karat', karat: 24 });

    // Bought after linking: the server replays holding.buy; a price posts nothing.
    await d1.holdings.buy(
      {
        ...trade('5', 14_000, 3),
        holding: null,
        purchase: { priceMinor: 13_000, makingChargesMinor: 500, taxMinor: 500, feesMinor: 0 },
      },
      ids.newId(),
    );
    await d1.holdings.addPrice(ids.newId(), {
      form: 'bar',
      purity: { kind: 'karat', karat: 24 },
      unit: 'g',
      currency: 'SAR',
      priceMinor: 2_700,
      date: '2026-11-04',
      note: null,
    });
    expect((await d1.engine.sync()).status).toBe('synced');
    expect((await d2.engine.sync()).status).toBe('synced');
    expect(await d2.holdings.listTrades()).toHaveLength(2);
    expect((await d2.holdings.listPrices()).map((p) => p.priceMinor)).toEqual([2_700]);

    // Both devices sell 10 g of the 15 g offline. The first push is applied; the second would
    // hold less than nothing, so the server refuses it and it waits for review.
    await d1.holdings.sell(
      { ...trade('10', 30_000, 5), sale: { grossMinor: 30_000, sellingCostsMinor: 0 } },
      ids.newId(),
    );
    const late = trade('10', 29_000, 5);
    await d2.holdings.sell(
      { ...late, sale: { grossMinor: 29_000, sellingCostsMinor: 0 } },
      ids.newId(),
    );
    expect((await d1.engine.sync()).status).toBe('synced');
    await d2.engine.sync();
    expect((await d2.engine.status()).needsReview).toBeGreaterThan(0);
    expect(await service.select('holding_trades', `select=id&id=eq.${late.tradeId}`)).toEqual([]);
    const balance = 100_000 - 25_000 - 14_000 + 30_000;
    expect(walletBalance(await serverEntries(cloud.user.id), cash.id)).toBe(balance);

    // A push that voids a trade's cash with a plain movement command is refused: only the
    // holding's own commands move it.
    const [first] = (await d1.holdings.listTrades()).filter((t) => t.side === 'buy');
    await d1.holdings.voidTrade(
      (await d1.holdings.listTrades()).find((t) => t.side === 'sell')!,
      ids.newId(),
    );
    d1.transport.tamper = (request) => ({
      ...request,
      changes: request.changes.map((c) =>
        c.command?.type === 'holding.voidTrade'
          ? {
              ...c,
              command: {
                ...c.command,
                type: 'movement.void',
                expectedVersion: 0,
                payload: { movementId: first!.movementId },
              },
            }
          : c,
      ),
    });
    await d1.engine.sync();
    d1.transport.tamper = null;
    expect(walletBalance(await serverEntries(cloud.user.id), cash.id)).toBe(balance);
    expect((await d1.engine.status()).needsReview).toBeGreaterThan(0);
  });
  it('35. EP-117: a financed asset syncs whole and replays; a price correction that missed a payment from another device goes to review', async () => {
    const cloud = await signedIn('financed-assets');
    const d1 = await newProfileDevice(cloud);
    const cash = await wallet(d1);
    const buy = (name: string, day: number) => ({
      assetId: ids.newId(),
      debtId: ids.newId(),
      name,
      kind: 'vehicle' as const,
      valueMinor: 50_000,
      ownershipBasisPoints: 10_000,
      note: null,
      currency: 'SAR' as const,
      priceMinor: 50_000,
      downPayment: { walletId: cash.id, movementId: ids.newId(), amountMinor: 10_000 },
      personId: null,
      counterpartyName: 'Dealer',
      dueDate: null,
      debtNote: null,
      charges: [],
      ...when(day),
    });
    // Bought before linking: the asset, its debt and the down payment go up with the history.
    const first = buy('Car', 2);
    await d1.assets.acquireFinanced(first, ids.newId());
    await linkNew(d1, cloud);
    expect((await d1.engine.sync()).status).toBe('synced');
    const d2 = await adopt(cloud, d1.profileId);
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d2.assets.get(first.assetId))?.financing).toEqual({
      debtId: first.debtId,
      principalMinor: 40_000,
    });
    expect((await d2.debts.get(first.debtId))?.sourceAssetId).toBe(first.assetId);

    // Bought after linking: the server replays asset.acquireFinanced.
    const second = buy('Van', 3);
    await d1.assets.acquireFinanced(second, ids.newId());
    expect((await d1.engine.sync()).status).toBe('synced');
    expect((await d2.engine.sync()).status).toBe('synced');
    expect((await d2.debts.get(second.debtId))?.principalMinor).toBe(40_000);

    // d2 pays 5,000 toward the first; d1, not yet aware, corrects its price. The payment is
    // applied first; the correction saw none, so the server refuses it and it waits for review.
    await d2.debts.settle(
      {
        settlementId: ids.newId(),
        debtId: first.debtId,
        walletId: cash.id,
        movementId: ids.newId(),
        principalMinor: 5_000,
        interest: null,
        excess: null,
        note: null,
        ...when(4),
      },
      ids.newId(),
    );
    expect((await d2.engine.sync()).status).toBe('synced');
    await d1.assets.correctFinanced(
      {
        assetId: first.assetId,
        correctionId: ids.newId(),
        priceMinor: 45_000,
        expectedRepaidMinor: 0,
        ...when(4),
      },
      0,
      ids.newId(),
    );
    await d1.engine.sync();
    expect((await d1.engine.status()).needsReview).toBeGreaterThan(0);
    const [debt] = await service.select('debts', `select=data&id=eq.${first.debtId}`);
    expect((debt as { data: { principalMinor: number } }).data.principalMinor).toBe(40_000);
    // Wallet: two down payments and the payment; the price was never an expense.
    expect(walletBalance(await serverEntries(cloud.user.id), cash.id)).toBe(
      100_000 - 10_000 - 10_000 - 5_000,
    );
  });

  it('36. EP-103: profile settings converge on one record; each setting takes its latest change, never a review', async () => {
    const cloud = await signedIn('profilesettings');
    const d1 = await newProfileDevice(cloud);
    await wallet(d1);
    await linkNew(d1, cloud);
    await d1.engine.sync();
    const d2 = await adopt(cloud, d1.profileId);
    await d2.engine.sync();
    const entriesBefore = (await d1.entries()).length;
    const pause = () => new Promise((r) => setTimeout(r, 5));
    // Both devices create the record offline, each with a different setting: one record with the
    // derived id, holding both settings (D8).
    await d1.profileSettings.change({ weekStart: 1 });
    await pause();
    await d2.profileSettings.change({ hijri: true });
    for (const d of [d1, d2, d2, d1]) await d.engine.sync();
    for (const d of [d1, d2]) {
      expect(await d.profileSettings.get()).toMatchObject({
        weekStart: 1,
        hijri: true,
        approachingPercent: null,
        includeBalanceExcluded: null,
      });
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    const id = (await d1.profileSettings.get())!.id;
    const rows = await service.select<{ id: string }>(
      'profile_settings',
      `select=id&owner_id=eq.${cloud.user.id}`,
    );
    expect(rows).toEqual([{ id }]);
    // The same setting on both: the newer change wins, with no review; the other setting stays.
    await d2.profileSettings.change({ approachingPercent: 70 });
    await pause();
    await d1.profileSettings.change({ approachingPercent: 90 });
    for (const d of [d2, d1, d1, d2]) await d.engine.sync();
    for (const d of [d1, d2]) {
      expect(await d.profileSettings.get()).toMatchObject({
        weekStart: 1,
        hijri: true,
        approachingPercent: 90,
      });
      expect(await d.outbox()).toEqual([]);
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    // An older change arriving after a newer one gives way to it.
    await d1.profileSettings.change({ includeBalanceExcluded: false });
    await pause();
    await d2.profileSettings.change({ includeBalanceExcluded: true });
    for (const d of [d2, d1, d2, d2, d1]) await d.engine.sync();
    for (const d of [d1, d2]) {
      expect((await d.profileSettings.get())!.includeBalanceExcluded).toBe(true);
      expect((await d.engine.status()).needsReview).toBe(0);
    }
    // Settings post nothing.
    expect((await d1.entries()).length).toBe(entriesBefore);
  });
});
