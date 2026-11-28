// EP-100 (plan addendum, D7): a refused first upload pauses sync and changes nothing on the
// device. A refused change made after linking is still set aside for review (EP-022, D8).
// A fake server answers here, so this runs without the local stack.
import { describe, expect, it } from 'vitest';
import type { PullPage, PushRequest, PushResponse } from '@expense-planner/contracts';
import {
  CategoryRepository,
  CloudStateRepository,
  LedgerStore,
  ProfileRepository,
  TransactionRepository,
  WalletRepository,
  recordingStore,
  uuidV7Generator,
  webCryptoRandom,
} from '@expense-planner/data-access';
import { openSqliteStore } from '@expense-planner/data-access/sqlite';
import { walletBalance } from '@expense-planner/domain';
import { nodeSqliteDriver } from '../../data-access/test/nodeSqliteDriver.ts';
import { SyncEngine, type SyncTransport } from '../src/index.ts';

const ids = uuidV7Generator(webCryptoRandom());
const clock = { now: () => new Date().toISOString() };
const TZ = 'Asia/Riyadh';
const WHEN = {
  occurredAt: '2026-11-02T09:00:00.000Z',
  occurredTz: TZ,
  occurredLocalDate: '2026-11-02',
};

/** Refuses every change of the kinds given, and applies the rest. Pulls nothing. */
class FakeServer implements SyncTransport {
  pushed: PushRequest[] = [];
  constructor(public refuse: 'baseline' | 'change' | 'none') {}
  push(request: PushRequest): Promise<PushResponse> {
    this.pushed.push(request);
    const results: Extract<PushResponse, { status: 'ok' }>['results'] = [];
    for (const change of request.changes) {
      if (change.kind === this.refuse) {
        results.push({
          key: change.key,
          status: 'rejected',
          code: 'POSTING_MISMATCH',
          message: 'refused',
        });
        break; // The server stops at the first refusal.
      }
      results.push({ key: change.key, status: 'applied' });
    }
    return Promise.resolve({ status: 'ok', minDataFormat: 1, results });
  }
  pull(): Promise<PullPage> {
    return Promise.resolve({ minDataFormat: 1, rows: [] });
  }
}

async function linkedDevice(server: FakeServer) {
  const profileId = ids.newId();
  const raw = await openSqliteStore(nodeSqliteDriver(':memory:'));
  const store = recordingStore(raw, ids);
  const ctx = { ownerId: profileId, deviceId: ids.newId(), ids, now: clock.now };
  const ledger = new LedgerStore(store, profileId, ids);
  const d = {
    profileId,
    raw,
    profiles: new ProfileRepository(store, ctx),
    wallets: new WalletRepository(store, ledger, ctx),
    categories: new CategoryRepository(store, ctx),
    transactions: new TransactionRepository(store, ledger, ctx),
    cloud: new CloudStateRepository(store, ids),
    engine: new SyncEngine(store.unrecorded, server, clock),
    outbox: () => raw.transaction((tx) => tx.listSyncItems('outbox')),
    entries: () =>
      raw.transaction(
        async (tx) => (await tx.listEntries({ ownerId: profileId, limit: 100_000 })).items,
      ),
  };
  await d.profiles.createWithDefaults({
    name: null,
    locale: 'en',
    baseCurrency: 'SAR',
    timeZone: TZ,
  });
  const wallet = await d.wallets.create({
    name: 'Cash',
    currency: 'SAR',
    type: 'cash',
    icon: null,
    openingMinor: 100_000,
    ...WHEN,
  });
  const categoryId = (await d.categories.list({ kind: 'expense' }))[0]!.id;
  const expense = (amountMinor: number) =>
    d.transactions.record(
      {
        transactionId: ids.newId(),
        kind: 'expense',
        walletId: wallet.id,
        categoryId,
        amountMinor,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...WHEN,
      },
      ids.newId(),
    );
  await expense(2_500);
  await d.cloud.setLink({
    userId: ids.newId(),
    email: 'device@example.test',
    profileId,
    linkedAt: clock.now(),
    awaitingData: false,
  });
  return { ...d, wallet, expense };
}

describe('EP-100: a refused first upload', () => {
  it('pauses sync, stays queued and changes nothing on the device', async () => {
    const server = new FakeServer('baseline');
    const d = await linkedDevice(server);
    const before = {
      wallets: await d.wallets.list(),
      transactions: (
        await d.raw.transaction((tx) => tx.list('transactions', { ownerId: d.profileId }))
      ).items,
      balance: walletBalance(await d.entries(), d.wallet.id),
      outbox: (await d.outbox()).map((i) => i.key),
    };
    expect(before.outbox.length).toBeGreaterThan(0);

    expect(await d.engine.sync()).toEqual({ status: 'paused', reason: 'uploadRefused' });
    const status = await d.engine.status();
    expect(status).toMatchObject({ paused: 'uploadRefused', needsReview: 0 });
    expect(status.waiting).toBe(before.outbox.length);
    expect((await d.outbox()).map((i) => i.key)).toEqual(before.outbox);
    expect(await d.wallets.list()).toEqual(before.wallets);
    expect(
      (await d.raw.transaction((tx) => tx.list('transactions', { ownerId: d.profileId }))).items,
    ).toEqual(before.transactions);
    expect(walletBalance(await d.entries(), d.wallet.id)).toBe(before.balance);
    expect(await d.engine.conflicts()).toEqual([]);

    // Every sync tries again: once the server accepts it, the pause lifts by itself.
    server.refuse = 'none';
    expect(await d.engine.sync()).toMatchObject({ status: 'synced' });
    expect(await d.outbox()).toEqual([]);
    expect((await d.engine.status()).paused).toBeNull();
  });

  it('a refused change made after linking is still set aside for review (EP-022)', async () => {
    const server = new FakeServer('none');
    const d = await linkedDevice(server);
    expect(await d.engine.sync()).toMatchObject({ status: 'synced' });
    server.refuse = 'change';
    await d.expense(1_000);
    expect(await d.engine.sync()).toMatchObject({ status: 'synced' });
    expect(await d.engine.status()).toMatchObject({ paused: null, needsReview: 1 });
  });
});
