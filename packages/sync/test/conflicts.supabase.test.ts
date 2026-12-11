/**
 * EP-022: conflict review and resolution against the local Supabase stack only (ADR-008), with
 * two in-memory devices per test. Plan section 6, cases 2 to 13 (case 1 is in
 * sync.supabase.test.ts).
 *
 *   pnpm supabase start && pnpm supabase db reset
 *   pnpm --filter @expense-planner/sync test:supabase
 */
import { afterAll, describe, expect, it } from 'vitest';
import {
  autoResolveConflicts,
  listConflicts,
  resolveConflict,
  type AppDeps,
  type OpenProfile,
} from '@expense-planner/application';
import {
  type LedgerEntry,
  type Profile,
  type Transaction,
  type TransactionInput,
  type Uuid,
} from '@expense-planner/contracts';
import {
  AttachmentRepository,
  CategoryRepository,
  CloudStateRepository,
  LedgerStore,
  DebtRepository,
  DebtScheduleRepository,
  MemoryPhotoFiles,
  MovementRepository,
  ProfileRepository,
  RefundRepository,
  TransactionRepository,
  WalletRepository,
  recordingStore,
  uuidV7Generator,
  webCryptoRandom,
} from '@expense-planner/data-access';
import { openSqliteStore } from '@expense-planner/data-access/sqlite';
import { SupabaseCloudAccount } from '@expense-planner/data-access/supabase';
import {
  balanceFromDayTotals,
  debtBasisOf,
  outstandingOf,
  settledOf,
  walletBalance,
} from '@expense-planner/domain';
import { nodeSqliteDriver } from '../../data-access/test/nodeSqliteDriver.ts';
import { PostgrestService } from '../src/postgrestReader.ts';
import { SyncEngine, syncSession } from '../src/index.ts';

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
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no code for ${email}`);
}

async function signedIn(name: string) {
  const email = `${name}-${run}@example.test`;
  const account = new SupabaseCloudAccount({ url, anonKey, storage: new MemoryStore() });
  await account.requestCode(email);
  const user = await account.verifyCode(email, await codeFor(email));
  users.push(user.id);
  return { account, user, email };
}

type Account = Awaited<ReturnType<typeof signedIn>>;

async function device(profileId: Uuid, cloud: Account) {
  const raw = await openSqliteStore(nodeSqliteDriver(':memory:'));
  const store = recordingStore(raw, ids);
  const deviceId = ids.newId();
  const ctx = { ownerId: profileId, deviceId, ids, now: clock.now };
  const ledger = new LedgerStore(store, profileId, ids, { compareWithFullLedger: true });
  const transactions = new TransactionRepository(store, ledger, ctx);
  const refunds = new RefundRepository(store, ledger, ctx);
  const movements = new MovementRepository(store, ledger, ctx);
  const debts = new DebtRepository(store, ledger, ctx);
  const sync = syncSession(store, clock);
  // EP-094: discarding a refused record removes its photos, so the session carries them.
  const attachments = new AttachmentRepository(store, ctx);
  const photoFiles = new MemoryPhotoFiles();
  const open = {
    session: { profileId, transactions, refunds, movements, debts, sync, attachments, photoFiles },
  } as unknown as OpenProfile;
  const deps = { ids, clock, events: { emit: () => undefined } } as unknown as AppDeps;
  return {
    profileId,
    raw,
    store,
    open,
    deps,
    profiles: new ProfileRepository(store, ctx),
    wallets: new WalletRepository(store, ledger, ctx),
    categories: new CategoryRepository(store, ctx),
    transactions,
    refunds,
    debts,
    debtSchedules: new DebtScheduleRepository(store, ctx),
    cloud: new CloudStateRepository(store, ids),
    engine: new SyncEngine(store.unrecorded, cloud.account, clock),
    outbox: () => raw.transaction((tx) => tx.listSyncItems('outbox')),
  };
}

type Device = Awaited<ReturnType<typeof device>>;

const when = (day: number) => {
  const date = `2026-11-${String(day).padStart(2, '0')}`;
  return { occurredAt: `${date}T09:00:00.000Z`, occurredTz: TZ, occurredLocalDate: date };
};

async function serverEntries(owner: Uuid): Promise<LedgerEntry[]> {
  return (
    await service.select<{ data: LedgerEntry }>(
      'ledger_entries',
      `select=data&owner_id=eq.${owner}&order=server_seq`,
    )
  ).map((r) => r.data);
}

const sortedIds = (entries: readonly { id: string }[]) => entries.map((e) => e.id).sort();

const counted = (d: Device) =>
  d.store.transaction(
    async (tx) => (await tx.listEntries({ ownerId: d.profileId, limit: 100_000 })).items,
  );

const balance = async (d: Device, walletId: Uuid) =>
  balanceFromDayTotals(await d.wallets.dayTotals(), walletId);

/**
 * Two linked devices with a 1,000.00 wallet and a 100.00 expense, both synced. Each test then
 * changes the expense on both devices before either syncs again.
 */
async function pair(name: string) {
  const cloud = await signedIn(name);
  const d1 = await device(ids.newId(), cloud);
  await d1.profiles.createWithDefaults({
    name: null,
    locale: 'en',
    baseCurrency: 'SAR',
    timeZone: TZ,
  });
  const w = await d1.wallets.create({
    name: 'Cash',
    currency: 'SAR',
    type: 'cash',
    icon: null,
    openingMinor: 100_000,
    ...when(1),
  });
  const [food, other] = await d1.categories.list({ kind: 'expense' });
  const t = await d1.transactions.record(
    {
      transactionId: ids.newId(),
      kind: 'expense',
      walletId: w.id,
      categoryId: food!.id,
      amountMinor: 10_000,
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      ...when(2),
    },
    ids.newId(),
  );
  const profile = (await d1.profiles.get())!;
  expect(await cloud.account.insertProfile(profile)).toBe('inserted');
  await d1.cloud.setLink({
    userId: cloud.user.id,
    email: cloud.email,
    profileId: d1.profileId,
    linkedAt: clock.now(),
    awaitingData: false,
  });
  expect((await d1.engine.sync()).status).toBe('synced');
  const d2 = await device(d1.profileId, cloud);
  const [row] = await cloud.account.profiles();
  await d2.raw.transaction((tx) => tx.put('profile', row!.data as unknown as Profile, null));
  await d2.cloud.setLink({
    userId: cloud.user.id,
    email: cloud.email,
    profileId: d1.profileId,
    linkedAt: clock.now(),
    awaitingData: true,
  });
  expect((await d2.engine.sync()).status).toBe('synced');
  const input = (changes: Partial<TransactionInput> = {}): TransactionInput => ({
    transactionId: t.id,
    kind: 'expense',
    walletId: w.id,
    categoryId: t.categoryId,
    amountMinor: t.amountMinor,
    note: t.note,
    priority: t.priority,
    affectsBalance: true,
    inReports: true,
    occurredAt: t.occurredAt,
    occurredTz: t.occurredTz,
    occurredLocalDate: t.occurredLocalDate,
    ...changes,
  });
  /** Device 1 syncs first; device 2 then finds its change refused. */
  const syncBoth = async () => {
    expect((await d1.engine.sync()).status).toBe('synced');
    expect((await d2.engine.sync()).status).toBe('synced');
  };
  /** Both devices and the server agree on entries and balances. */
  const converged = async () => {
    await d1.engine.sync();
    await d2.engine.sync();
    await d1.engine.sync();
    const server = await serverEntries(cloud.user.id);
    for (const d of [d1, d2]) {
      expect(await d.outbox()).toEqual([]);
      expect(sortedIds(await counted(d))).toEqual(sortedIds(server));
      expect(await balance(d, w.id)).toBe(walletBalance(server, w.id));
    }
    return walletBalance(server, w.id);
  };
  return { cloud, d1, d2, w, t, food: food!.id, other: other!.id, input, syncBoth, converged };
}

const tx = (d: Device, id: Uuid) => d.transactions.get(id) as Promise<Transaction>;

afterAll(async () => {
  for (const id of users) await service.rpc('purge_owner', { target: id });
});

describe('EP-022 conflicts against the local stack', () => {
  it('2. keep the synced version: nothing more is sent, balances stay', async () => {
    const p = await pair('keep');
    await p.d1.transactions.revise(p.input({ amountMinor: 9_000 }), 0, ids.newId());
    await p.d2.transactions.revise(p.input({ amountMinor: 8_000 }), 0, ids.newId());
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    expect(view).toMatchObject({ kind: 'ledger', reason: 'conflict', canUseMine: true });
    expect(view!.primary.fields.map((f) => f.field)).toEqual(['amountMinor']);
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'keepSynced');
    expect(await listConflicts(p.d2.open)).toEqual([]);
    expect(await p.converged()).toBe(91_000);
    expect((await tx(p.d2, p.t.id)).amountMinor).toBe(9_000);
  });

  it('3. use my version: one revise syncs and both devices end with it', async () => {
    const p = await pair('mine');
    await p.d1.transactions.revise(p.input({ amountMinor: 9_000 }), 0, ids.newId());
    await p.d2.transactions.revise(p.input({ amountMinor: 8_000 }), 0, ids.newId());
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'useMine');
    expect(await p.converged()).toBe(92_000);
    for (const d of [p.d1, p.d2]) expect((await tx(d, p.t.id)).amountMinor).toBe(8_000);
    // The audit trail: device 2's refused entries stay, held out, and the server has 1 OPENING,
    // the original, and two reversal-and-replacement pairs.
    expect((await serverEntries(p.cloud.user.id)).length).toBe(6);
    const all = await p.d2.raw.transaction(
      async (t) => (await t.listEntries({ ownerId: p.d2.profileId, limit: 1000 })).items,
    );
    expect(all.length).toBe(8);
  });

  it('4. an edit against a void, and a void against an edit (D4)', async () => {
    const p = await pair('void');
    await p.d1.transactions.void(p.t.id, 0, ids.newId());
    await p.d2.transactions.revise(p.input({ amountMinor: 8_000 }), 0, ids.newId());
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    expect(view).toMatchObject({ syncedVoided: true, canUseMine: false });
    await expect(resolveConflict(p.d2.deps, p.d2.open, view!.key, 'useMine')).rejects.toThrow();
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'keepSynced');
    expect(await p.converged()).toBe(100_000);

    const q = await pair('void2');
    await q.d1.transactions.revise(q.input({ amountMinor: 9_000 }), 0, ids.newId());
    await q.d2.transactions.void(q.t.id, 0, ids.newId());
    await q.syncBoth();
    const [mine] = await listConflicts(q.d2.open);
    expect(mine).toMatchObject({ canUseMine: true, syncedVoided: false });
    await resolveConflict(q.d2.deps, q.d2.open, mine!.key, 'useMine');
    expect(await q.converged()).toBe(100_000);
    expect((await tx(q.d1, q.t.id)).status).toBe('void');
  });

  it('5. the same result on both sides closes without asking (D5)', async () => {
    const p = await pair('same');
    await p.d1.transactions.void(p.t.id, 0, ids.newId());
    await p.d2.transactions.void(p.t.id, 0, ids.newId());
    await p.syncBoth();
    expect(await autoResolveConflicts(p.d2.deps, p.d2.open)).toBe(1);
    expect(await listConflicts(p.d2.open)).toEqual([]);
    expect(await p.converged()).toBe(100_000);
  });

  it('6. a note and a priority merge; the same note field waits for review (D6)', async () => {
    const p = await pair('meta');
    await p.d1.transactions.annotate(
      { transactionId: p.t.id, categoryId: p.food, note: 'Lunch', priority: null },
      0,
      ids.newId(),
    );
    await p.d2.transactions.annotate(
      { transactionId: p.t.id, categoryId: p.food, note: null, priority: 'essential' },
      0,
      ids.newId(),
    );
    await p.syncBoth();
    const before = (await serverEntries(p.cloud.user.id)).length;
    expect(await autoResolveConflicts(p.d2.deps, p.d2.open)).toBe(1);
    expect(await p.converged()).toBe(90_000);
    for (const d of [p.d1, p.d2]) {
      expect(await tx(d, p.t.id)).toMatchObject({ note: 'Lunch', priority: 'essential' });
    }
    expect((await serverEntries(p.cloud.user.id)).length).toBe(before);

    const v = (await tx(p.d1, p.t.id)).version;
    await p.d1.transactions.annotate(
      { transactionId: p.t.id, categoryId: p.food, note: 'One', priority: 'essential' },
      v,
      ids.newId(),
    );
    await p.d2.transactions.annotate(
      { transactionId: p.t.id, categoryId: p.food, note: 'Two', priority: 'essential' },
      v,
      ids.newId(),
    );
    await p.syncBoth();
    expect(await autoResolveConflicts(p.d2.deps, p.d2.open)).toBe(0);
    const [view] = await listConflicts(p.d2.open);
    expect(view).toMatchObject({ kind: 'metadata' });
    expect((await tx(p.d2, p.t.id)).note).toBe('One');
  });

  it('7. a category clash waits for review; the synced category counts (D7)', async () => {
    const p = await pair('category');
    const third = (await p.d1.categories.list({ kind: 'expense' }))[2]!.id;
    await p.d1.transactions.annotate(
      { transactionId: p.t.id, categoryId: p.other, note: null, priority: null },
      0,
      ids.newId(),
    );
    await p.d2.transactions.annotate(
      { transactionId: p.t.id, categoryId: third, note: null, priority: null },
      0,
      ids.newId(),
    );
    await p.syncBoth();
    expect(await autoResolveConflicts(p.d2.deps, p.d2.open)).toBe(0);
    const [view] = await listConflicts(p.d2.open);
    expect(view).toMatchObject({ kind: 'category' });
    expect((await tx(p.d2, p.t.id)).categoryId).toBe(p.other);
    expect(await balance(p.d2, p.w.id)).toBe(90_000);
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'useMine');
    expect(await p.converged()).toBe(90_000);
    expect((await tx(p.d1, p.t.id)).categoryId).toBe(third);
  });

  it('8. a resolution that meets a third change is set aside again', async () => {
    const p = await pair('third');
    await p.d1.transactions.revise(p.input({ amountMinor: 9_000 }), 0, ids.newId());
    await p.d2.transactions.revise(p.input({ amountMinor: 8_000 }), 0, ids.newId());
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'useMine');
    await p.d1.transactions.revise(p.input({ amountMinor: 7_000 }), 1, ids.newId());
    await p.syncBoth();
    const [again] = await listConflicts(p.d2.open);
    expect(again).toMatchObject({ kind: 'ledger' });
    expect((await tx(p.d2, p.t.id)).amountMinor).toBe(7_000);
    await resolveConflict(p.d2.deps, p.d2.open, again!.key, 'keepSynced');
    expect(await p.converged()).toBe(93_000);
  });

  it('9. two refunds over the expense: the second counts nowhere and can be discarded (D8)', async () => {
    const p = await pair('refund');
    const refund = (d: Device) =>
      d.refunds.record(
        {
          refundId: ids.newId(),
          walletId: p.w.id,
          amountMinor: 6_000,
          originalTransactionId: p.t.id,
          categoryId: null,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
          note: null,
          ...when(3),
        },
        ids.newId(),
      );
    await refund(p.d1);
    const second = await refund(p.d2);
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    expect(view).toMatchObject({ reason: 'rejected', kind: 'created', canUseMine: false });
    expect(await p.d2.refunds.get(second.id)).toMatchObject({ status: 'void' });
    expect(await balance(p.d2, p.w.id)).toBe(96_000);
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'keepSynced');
    expect(await p.converged()).toBe(96_000);
  });

  it('10. later edits to a conflicted record are resolved with it (D9)', async () => {
    const p = await pair('fold');
    await p.d1.transactions.revise(p.input({ amountMinor: 9_000 }), 0, ids.newId());
    await p.d2.transactions.revise(p.input({ amountMinor: 8_000 }), 0, ids.newId());
    await p.d2.transactions.revise(p.input({ amountMinor: 7_000 }), 1, ids.newId());
    await p.syncBoth();
    const views = await listConflicts(p.d2.open);
    expect(views).toHaveLength(1);
    expect(views[0]!.primary.mine).toMatchObject({ amountMinor: 7_000 });
    await resolveConflict(p.d2.deps, p.d2.open, views[0]!.key, 'useMine');
    expect(await p.converged()).toBe(93_000);
  });

  it('11. held-out entries stay held out after a backup and restore', async () => {
    const p = await pair('backup');
    await p.d1.transactions.revise(p.input({ amountMinor: 9_000 }), 0, ids.newId());
    await p.d2.transactions.revise(p.input({ amountMinor: 8_000 }), 0, ids.newId());
    await p.syncBoth();
    const snapshot = await p.d2.store.snapshot();
    const restored = recordingStore(await openSqliteStore(nodeSqliteDriver(':memory:')), ids);
    await restored.replaceAll(snapshot);
    const ctx = { ownerId: p.d2.profileId, deviceId: ids.newId(), ids, now: clock.now };
    const wallets = new WalletRepository(
      restored,
      new LedgerStore(restored, p.d2.profileId, ids),
      ctx,
    );
    expect(balanceFromDayTotals(await wallets.dayTotals(), p.w.id)).toBe(91_000);
  });

  it('12. a resolution sent twice posts once', async () => {
    const p = await pair('twice');
    await p.d1.transactions.revise(p.input({ amountMinor: 9_000 }), 0, ids.newId());
    await p.d2.transactions.revise(p.input({ amountMinor: 8_000 }), 0, ids.newId());
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    await Promise.all([
      resolveConflict(p.d2.deps, p.d2.open, view!.key, 'useMine'),
      resolveConflict(p.d2.deps, p.d2.open, view!.key, 'useMine').catch(() => undefined),
    ]);
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'useMine');
    expect(await p.converged()).toBe(92_000);
    expect((await serverEntries(p.cloud.user.id)).length).toBe(6);
  });

  it('13. EP-084: a refund note edit syncs as an annotate and posts nothing', async () => {
    const p = await pair('annotate');
    const r = await p.d1.refunds.record(
      {
        refundId: ids.newId(),
        walletId: p.w.id,
        amountMinor: 1_000,
        originalTransactionId: p.t.id,
        categoryId: null,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        ...when(3),
      },
      ids.newId(),
    );
    await p.converged();
    const before = (await serverEntries(p.cloud.user.id)).length;
    await p.d1.refunds.annotate({ refundId: r.id, categoryId: null, note: 'Till' }, 0, ids.newId());
    expect(await p.converged()).toBe(91_000);
    expect((await serverEntries(p.cloud.user.id)).length).toBe(before);
    expect(await p.d2.refunds.get(r.id)).toMatchObject({ note: 'Till', version: 1 });
  });

  it('14. EP-016: two payments over one debt: the second is refused and counts nowhere', async () => {
    const p = await pair('debt');
    const debtId = ids.newId();
    await p.d1.debts.open(
      {
        debtId,
        direction: 'receivable',
        personId: null,
        counterpartyName: 'Khalid',
        principalMinor: 50_000,
        currency: 'SAR',
        cash: null,
        dueDate: null,
        note: null,
        ...when(3),
      },
      ids.newId(),
    );
    await p.syncBoth();
    expect(await p.d2.debts.get(debtId)).toMatchObject({ principalMinor: 50_000 });
    const pay = (d: Device) =>
      d.debts.settle(
        {
          settlementId: ids.newId(),
          debtId,
          walletId: p.w.id,
          movementId: ids.newId(),
          principalMinor: 30_000,
          interest: null,
          excess: null,
          note: null,
          ...when(4),
        },
        ids.newId(),
      );
    await pay(p.d1);
    const second = await pay(p.d2);
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    expect(view).toMatchObject({ reason: 'rejected', kind: 'created', canUseMine: false });
    expect(view!.primary.table).toBe('debt_settlements');
    expect(await p.d2.debts.getSettlement(second.id)).toMatchObject({ status: 'void' });
    const outstanding = async (d: Device) =>
      outstandingOf((await d.debts.get(debtId))!, await d.debts.settlementsOf(debtId));
    expect(await outstanding(p.d2)).toBe(20_000);
    // 1,000.00 opening - 100.00 expense + 300.00 received once.
    expect(await balance(p.d2, p.w.id)).toBe(120_000);
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'keepSynced');
    expect(await p.converged()).toBe(120_000);
    expect(await outstanding(p.d1)).toBe(20_000);
  });

  it('15. EP-016: a debt voided on one device while paid on the other waits for review', async () => {
    const p = await pair('debtvoid');
    const debtId = ids.newId();
    await p.d1.debts.open(
      {
        debtId,
        direction: 'payable',
        personId: null,
        counterpartyName: 'Bank',
        principalMinor: 40_000,
        currency: 'SAR',
        cash: { walletId: p.w.id, movementId: ids.newId() },
        dueDate: null,
        note: null,
        ...when(3),
      },
      ids.newId(),
    );
    await p.syncBoth();
    await p.d1.debts.settle(
      {
        settlementId: ids.newId(),
        debtId,
        walletId: p.w.id,
        movementId: ids.newId(),
        principalMinor: 10_000,
        interest: null,
        excess: null,
        note: null,
        ...when(4),
      },
      ids.newId(),
    );
    await p.d2.debts.void(debtId, 0, ids.newId());
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    expect(view).toMatchObject({ reason: 'rejected' });
    expect(view!.primary.table).toBe('debts');
    expect(await p.d2.debts.get(debtId)).toMatchObject({ status: 'posted' });
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'keepSynced');
    // 1,000.00 - 100.00 + 400.00 borrowed - 100.00 repaid.
    expect(await p.converged()).toBe(120_000);
  });
  // EP-038 PR A: financed purchases across devices (ADR-021: a correction or rebate and a payment
  // made on different devices both go to review; neither applies by itself).
  const financedPair = async (name: string) => {
    const p = await pair(name);
    const purchaseId = ids.newId();
    const debtId = ids.newId();
    const feeId = ids.newId();
    await p.d1.debts.createFinancedPurchase(
      {
        transactionId: purchaseId,
        debtId,
        walletId: p.w.id,
        categoryId: p.food,
        amountMinor: 120_000,
        note: 'Phone',
        priority: null,
        personId: null,
        counterpartyName: 'Tamara',
        dueDate: null,
        debtNote: null,
        downPayment: {
          settlementId: ids.newId(),
          movementId: ids.newId(),
          walletId: p.w.id,
          amountMinor: 20_000,
        },
        charges: [
          {
            chargeId: feeId,
            transactionId: ids.newId(),
            kind: 'financing',
            amountMinor: 6_000,
            addedToDebt: true,
            walletId: p.w.id,
            categoryId: p.other,
            note: null,
          },
        ],
        ...when(3),
      },
      ids.newId(),
    );
    await p.syncBoth();
    const owed = async (d: Device) =>
      outstandingOf((await d.debts.get(debtId))!, await d.debts.settlementsOf(debtId));
    const pay = async (d: Device, principalMinor: number, day: number) => {
      const debt = (await d.debts.get(debtId))!;
      return d.debts.settle(
        {
          settlementId: ids.newId(),
          debtId,
          walletId: p.w.id,
          movementId: ids.newId(),
          principalMinor,
          interest: null,
          excess: null,
          note: null,
          expectedBasisMinor: debtBasisOf(debt),
          ...when(day),
        },
        ids.newId(),
      );
    };
    const repaid = async (d: Device) =>
      settledOf((await d.debts.get(debtId))!, await d.debts.settlementsOf(debtId));
    return { ...p, purchaseId, debtId, feeId, owed, pay, repaid };
  };

  it('16. EP-038: a financed purchase reaches the second device whole, and counts once', async () => {
    const p = await financedPair('financed');
    for (const d of [p.d1, p.d2]) {
      const purchase = await tx(d, p.purchaseId);
      expect(purchase).toMatchObject({
        financedByDebtId: p.debtId,
        affectsBalance: false,
        schemaVersion: 4,
      });
      expect(await d.debts.get(p.debtId)).toMatchObject({
        sourceTransactionId: p.purchaseId,
        schemaVersion: 2,
      });
      expect(await p.owed(d)).toBe(106_000);
    }
    await p.pay(p.d2, 10_000, 5);
    // 1,000.00 opening - 100.00 expense - 200.00 down - 100.00 paid; the purchase moves nothing.
    expect(await p.converged()).toBe(60_000);
    expect(await p.owed(p.d1)).toBe(96_000);
  });

  it('17. EP-038: a price correction and a payment from the other device: the payment waits for review', async () => {
    const p = await financedPair('correctpay');
    const purchase = await tx(p.d1, p.purchaseId);
    await p.d1.debts.correctFinancedPurchase(
      {
        transactionId: p.purchaseId,
        correctionId: ids.newId(),
        amountMinor: 110_000,
        expectedRepaidMinor: await p.repaid(p.d1),
        ...when(4),
      },
      purchase.version,
      ids.newId(),
    );
    await p.pay(p.d2, 10_000, 5);
    await p.syncBoth();
    const [view] = await listConflicts(p.d2.open);
    // The server answered VERSION_CONFLICT: the debt changed since the payment was made.
    expect(view).toMatchObject({ reason: 'conflict' });
    expect(view!.primary.table).toBe('debt_settlements');
    await resolveConflict(p.d2.deps, p.d2.open, view!.key, 'keepSynced');
    // The payment counts nowhere: 1,000.00 - 100.00 - 200.00 down.
    expect(await p.converged()).toBe(70_000);
    for (const d of [p.d1, p.d2]) expect(await p.owed(d)).toBe(96_000);
  });

  it('18. EP-038: a payment and a price correction from the other device: the correction waits for review', async () => {
    const p = await financedPair('paycorrect');
    const purchase = await tx(p.d2, p.purchaseId);
    const seen = await p.repaid(p.d2);
    await p.pay(p.d1, 10_000, 5);
    await p.d2.debts.correctFinancedPurchase(
      {
        transactionId: p.purchaseId,
        correctionId: ids.newId(),
        amountMinor: 110_000,
        expectedRepaidMinor: seen,
        ...when(4),
      },
      purchase.version,
      ids.newId(),
    );
    await p.syncBoth();
    const views = await listConflicts(p.d2.open);
    expect(views.length).toBeGreaterThan(0);
    // "Use my version" cannot redo a correction or a rebate; the user redoes it instead.
    expect(views.every((v) => !v.canUseMine)).toBe(true);
    for (const view of views) {
      await resolveConflict(p.d2.deps, p.d2.open, view.key, 'keepSynced');
    }
    expect(await p.converged()).toBe(60_000);
    for (const d of [p.d1, p.d2]) {
      expect(await p.owed(d)).toBe(96_000);
      expect((await tx(d, p.purchaseId)).amountMinor).toBe(120_000);
    }
  });

  it('19. EP-038: a charge rebate and a payment from the other device: the rebate waits for review', async () => {
    const p = await financedPair('rebatepay');
    const debt = (await p.d2.debts.get(p.debtId))!;
    const seen = await p.repaid(p.d2);
    await p.pay(p.d1, 10_000, 5);
    await p.d2.debts.rebateCharge(
      {
        debtId: p.debtId,
        chargeId: p.feeId,
        rebateId: ids.newId(),
        amountMinor: 2_000,
        expectedRepaidMinor: seen,
        ...when(6),
      },
      debt.version,
      ids.newId(),
    );
    await p.syncBoth();
    const views = await listConflicts(p.d2.open);
    expect(views.length).toBeGreaterThan(0);
    // "Use my version" cannot redo a correction or a rebate; the user redoes it instead.
    expect(views.every((v) => !v.canUseMine)).toBe(true);
    for (const view of views) {
      await resolveConflict(p.d2.deps, p.d2.open, view.key, 'keepSynced');
    }
    expect(await p.converged()).toBe(60_000);
    for (const d of [p.d1, p.d2]) expect(await p.owed(d)).toBe(96_000);
  });
  it('20. EP-038 PR B: a schedule syncs whole; two devices making version 2 differently go to review', async () => {
    const p = await pair('schedules');
    const debt = await p.d1.debts.open(
      {
        debtId: ids.newId(),
        direction: 'payable',
        personId: null,
        counterpartyName: 'Bank',
        principalMinor: 30_000,
        currency: 'SAR',
        cash: { walletId: p.w.id, movementId: ids.newId() },
        dueDate: null,
        note: null,
        ...when(3),
      },
      ids.newId(),
    );
    const plan = (amounts: number[]) =>
      amounts.map((a, n) => ({
        dueDate: `2027-0${String(n + 1)}-01`,
        expectedPrincipalMinor: a,
        expectedInterestMinor: null,
      }));
    const v1 = {
      debtId: debt.id,
      number: 1,
      effectiveDate: '2026-11-03',
      frequency: 'monthly' as const,
      reason: 'created' as const,
      repaidBeforeMinor: 0,
      items: plan([10_000, 10_000, 10_000]),
    };
    await p.d1.debtSchedules.saveVersion(v1);
    await p.syncBoth();
    const onD2 = await p.d2.debtSchedules.listFor(debt.id);
    expect(onD2.versions).toHaveLength(1);
    expect(onD2.items.map((i) => i.expectedPrincipalMinor)).toEqual([10_000, 10_000, 10_000]);
    const balanceBefore = await p.converged();

    // Both devices make version 2 before either syncs, with different plans (D13).
    const v2 = { ...v1, number: 2, effectiveDate: '2026-12-01', reason: 'adjusted' as const };
    await p.d1.debtSchedules.saveVersion({ ...v2, items: plan([15_000, 15_000]) });
    await p.d2.debtSchedules.saveVersion({ ...v2, items: plan([10_000, 20_000]) });
    await p.syncBoth();
    const views = await listConflicts(p.d2.open);
    expect(views.length).toBeGreaterThan(0);
    for (const view of views) {
      expect(view.primary.table.startsWith('debt_schedule')).toBe(true);
      await resolveConflict(p.d2.deps, p.d2.open, view.key, 'keepSynced');
    }
    // A schedule posts nothing: balances and entries stay as they were.
    expect(await p.converged()).toBe(balanceBefore);
    for (const d of [p.d1, p.d2]) {
      const { versions, items } = await d.debtSchedules.listFor(debt.id);
      expect(versions).toHaveLength(2);
      const second = versions.find((v) => v.number === 2)!;
      // One plan, never a mix of the two.
      expect(
        items.filter((i) => i.versionId === second.id).map((i) => i.expectedPrincipalMinor),
      ).toEqual([15_000, 15_000]);
      expect(await listConflicts(d.open)).toEqual([]);
    }
  });

  // ADR-048 (EP-104): a Return carries what was owed and refunded as its device saw them.
  const giveBack = async (
    p: Awaited<ReturnType<typeof financedPair>>,
    d: Device,
    parts: { wallet?: number; debt?: number },
    day: number,
  ) => {
    const debt = (await d.debts.get(p.debtId))!;
    const refunded = (await d.refunds.listForOriginal(p.purchaseId))
      .filter((r) => r.status === 'posted')
      .reduce((a, r) => a + r.appliedAmountMinor, 0);
    return d.debts.returnFinancedPurchase(
      {
        returnId: ids.newId(),
        transactionId: p.purchaseId,
        wallet:
          parts.wallet === undefined
            ? null
            : {
                refundId: ids.newId(),
                walletId: p.w.id,
                amountMinor: parts.wallet,
                appliedAmountMinor: null,
                rate: null,
                rateDate: null,
              },
        debt: parts.debt === undefined ? null : { refundId: ids.newId(), amountMinor: parts.debt },
        note: null,
        expectedOwedMinor: await p.owed(d),
        expectedRefundedMinor: refunded,
        ...when(day),
      },
      debt.version,
      ids.newId(),
    );
  };

  it('21. ADR-048: a Return reaches the other device whole; one against a payment from elsewhere waits for review', async () => {
    const p = await financedPair('return');
    await giveBack(p, p.d1, { wallet: 20_000, debt: 30_000 }, 5);
    await p.syncBoth();
    for (const d of [p.d1, p.d2]) {
      expect(await p.owed(d)).toBe(76_000);
      expect(await d.refunds.listForOriginal(p.purchaseId)).toHaveLength(2);
    }
    // 700.00 before, plus 200.00 cash back; the part off what is owed moves no cash.
    expect(await p.converged()).toBe(90_000);
    // d2 returns more against what it saw while d1 pays: the Return goes to review.
    const seen = await p.owed(p.d2);
    expect(seen).toBe(76_000);
    await p.pay(p.d1, 10_000, 6);
    await giveBack(p, p.d2, { debt: 70_000 }, 7);
    await p.syncBoth();
    const views = await listConflicts(p.d2.open);
    expect(views.length).toBeGreaterThan(0);
    // A part of a Return changes only by a void and a new Return; "Use my version" is not offered.
    expect(views.every((v) => !v.canUseMine)).toBe(true);
    for (const view of views) {
      await resolveConflict(p.d2.deps, p.d2.open, view.key, 'keepSynced');
    }
    // Less d1's 100.00 payment; d2's Return was not applied.
    expect(await p.converged()).toBe(80_000);
    for (const d of [p.d1, p.d2]) {
      expect(await p.owed(d)).toBe(66_000);
      const all = await d.refunds.listForOriginal(p.purchaseId);
      expect(all.filter((r) => r.status === 'posted')).toHaveLength(2);
      // The refused part stays void on d2 only (EP-022, D8); it never reached the account.
      expect(all.filter((r) => r.status !== 'posted')).toHaveLength(d === p.d2 ? 1 : 0);
    }
  });

  it('22. ADR-048: two Returns over the price from two devices: the second waits for review', async () => {
    const p = await financedPair('returncap');
    await giveBack(p, p.d1, { wallet: 80_000 }, 5);
    await giveBack(p, p.d2, { wallet: 50_000 }, 5);
    await p.syncBoth();
    const views = await listConflicts(p.d2.open);
    expect(views.length).toBeGreaterThan(0);
    for (const view of views) {
      await resolveConflict(p.d2.deps, p.d2.open, view.key, 'keepSynced');
    }
    for (const d of [p.d1, p.d2]) {
      const active = (await d.refunds.listForOriginal(p.purchaseId)).filter(
        (r) => r.status === 'posted',
      );
      expect(active.reduce((a, r) => a + r.appliedAmountMinor, 0)).toBe(80_000);
    }
    // 700.00 before, plus the 800.00 that came back once.
    expect(await p.converged()).toBe(150_000);
  });
});
