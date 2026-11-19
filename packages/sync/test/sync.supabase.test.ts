/**
 * EP-021: sync against the local Supabase stack only (http://127.0.0.1:54321, ADR-008), with
 * two or more in-memory devices per test. Plan section 6, cases 1 to 14, and case 15
 * (DECISIONS.md, 2026-11-14).
 *
 *   pnpm supabase start && pnpm supabase db reset
 *   pnpm --filter @expense-planner/sync test:supabase
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CloudFailure,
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
  CategoryRepository,
  LedgerStore,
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
  postingIdsOf,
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
  constructor(private readonly inner: SyncTransport) {}
  async push(request: PushRequest): Promise<PushResponse> {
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
});
