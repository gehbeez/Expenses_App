// EP-023 (D6, D9): a suspended or admin account is refused by the server on push and on pull.
// The device pauses with the reason, keeps its outbox and changes nothing; a restore lifts the
// pause on the next sync. A fake server answers here, so this runs without the local stack.
import { describe, expect, it } from 'vitest';
import type { PullPage, PushRequest, PushResponse, SyncRefusal } from '@expense-planner/contracts';
import {
  CloudStateRepository,
  LedgerStore,
  ProfileRepository,
  WalletRepository,
  recordingStore,
  uuidV7Generator,
  webCryptoRandom,
} from '@expense-planner/data-access';
import { openSqliteStore } from '@expense-planner/data-access/sqlite';
import { walletBalance } from '@expense-planner/domain';
import { nodeSqliteDriver } from '../../data-access/test/nodeSqliteDriver.ts';
import { outcomeOf } from '../src/pushHandler.ts';
import { SyncEngine, type SyncTransport } from '../src/index.ts';

const ids = uuidV7Generator(webCryptoRandom());
const clock = { now: () => new Date().toISOString() };
const TZ = 'Asia/Riyadh';

/** Refuses on push, on pull, or not at all. */
class FakeServer implements SyncTransport {
  pushes = 0;
  constructor(
    public refusal: SyncRefusal | null,
    public on: 'push' | 'pull',
  ) {}
  push(request: PushRequest): Promise<PushResponse> {
    this.pushes += 1;
    if (this.refusal !== null && this.on === 'push') {
      return Promise.resolve({ status: 'refused', reason: this.refusal });
    }
    return Promise.resolve({
      status: 'ok',
      minDataFormat: 1,
      results: request.changes.map((c) => ({ key: c.key, status: 'applied' as const })),
    });
  }
  pull(): Promise<PullPage> {
    if (this.refusal !== null && this.on === 'pull') {
      return Promise.resolve({ minDataFormat: 1, rows: [], refused: this.refusal });
    }
    return Promise.resolve({ minDataFormat: 1, rows: [] });
  }
}

async function linkedDevice(server: FakeServer) {
  const profileId = ids.newId();
  const raw = await openSqliteStore(nodeSqliteDriver(':memory:'));
  const store = recordingStore(raw, ids);
  const ctx = { ownerId: profileId, deviceId: ids.newId(), ids, now: clock.now };
  const ledger = new LedgerStore(store, profileId, ids);
  const wallets = new WalletRepository(store, ledger, ctx);
  await new ProfileRepository(store, ctx).createWithDefaults({
    name: null,
    locale: 'en',
    baseCurrency: 'SAR',
    timeZone: TZ,
  });
  const wallet = await wallets.create({
    name: 'Cash',
    currency: 'SAR',
    type: 'cash',
    icon: null,
    openingMinor: 50_000,
    occurredAt: '2026-12-01T09:00:00.000Z',
    occurredTz: TZ,
    occurredLocalDate: '2026-12-01',
  });
  await new CloudStateRepository(store, ids).setLink({
    userId: ids.newId(),
    email: 'device@example.test',
    profileId,
    linkedAt: clock.now(),
    awaitingData: false,
  });
  return {
    profileId,
    raw,
    wallets,
    wallet,
    engine: new SyncEngine(store.unrecorded, server, clock),
    outbox: () => raw.transaction((tx) => tx.listSyncItems('outbox')),
    entries: () =>
      raw.transaction(
        async (tx) => (await tx.listEntries({ ownerId: profileId, limit: 100_000 })).items,
      ),
  };
}

describe('EP-023: an account the server refuses', () => {
  for (const reason of ['accountSuspended', 'adminAccount'] as const) {
    it(`pauses on a push refusal (${reason}), keeps the outbox and changes nothing`, async () => {
      const server = new FakeServer(reason, 'push');
      const d = await linkedDevice(server);
      const outbox = (await d.outbox()).map((i) => i.key);
      const balance = walletBalance(await d.entries(), d.wallet.id);
      expect(outbox.length).toBeGreaterThan(0);

      expect(await d.engine.sync()).toEqual({ status: 'paused', reason });
      expect(await d.engine.status()).toMatchObject({ paused: reason, needsReview: 0 });
      expect((await d.outbox()).map((i) => i.key)).toEqual(outbox);
      expect(walletBalance(await d.entries(), d.wallet.id)).toBe(balance);
      expect(await d.engine.conflicts()).toEqual([]);
    });
  }

  it('pauses on a pull refusal with nothing to push, and resumes once restored', async () => {
    const server = new FakeServer('accountSuspended', 'pull');
    const d = await linkedDevice(server);
    // The first sync uploads the outbox, then the pull is refused.
    expect(await d.engine.sync()).toEqual({ status: 'paused', reason: 'accountSuspended' });
    expect(await d.outbox()).toEqual([]);
    expect((await d.engine.status()).paused).toBe('accountSuspended');
    const wallets = await d.wallets.list();

    server.refusal = null;
    expect(await d.engine.sync()).toMatchObject({ status: 'synced' });
    expect((await d.engine.status()).paused).toBeNull();
    expect(await d.wallets.list()).toEqual(wallets);
  });

  it('a push refusal lifts by itself once the account is restored', async () => {
    const server = new FakeServer('accountSuspended', 'push');
    const d = await linkedDevice(server);
    await d.engine.sync();
    server.refusal = null;
    expect(await d.engine.sync()).toMatchObject({ status: 'synced' });
    expect(await d.outbox()).toEqual([]);
    expect((await d.engine.status()).paused).toBeNull();
  });
});

describe('EP-023 (D7): what a push came to, for sync health', () => {
  it('names the outcome and the code of a refusal, never record data', () => {
    expect(outcomeOf({ status: 'retryLater' })).toEqual(['retryLater', null]);
    expect(outcomeOf({ status: 'formatTooOld', minDataFormat: 2 })).toEqual([
      'formatTooOld',
      'FORMAT_TOO_OLD',
    ]);
    expect(outcomeOf({ status: 'refused', reason: 'accountSuspended' })).toEqual([
      'suspended',
      'ACCOUNT_SUSPENDED',
    ]);
    expect(outcomeOf({ status: 'refused', reason: 'adminAccount' })).toEqual([
      'adminAccount',
      'ADMIN_ACCOUNT',
    ]);
    const ok = (results: Extract<PushResponse, { status: 'ok' }>['results']): PushResponse => ({
      status: 'ok',
      minDataFormat: 1,
      results,
    });
    expect(
      outcomeOf(
        ok([
          { key: 'a', status: 'applied' },
          { key: 'b', status: 'replayed' },
        ]),
      ),
    ).toEqual(['accepted', null]);
    expect(outcomeOf(ok([{ key: 'a', status: 'replayed' }]))).toEqual(['replay', null]);
    expect(
      outcomeOf(
        ok([
          { key: 'a', status: 'applied' },
          { key: 'b', status: 'rejected', code: 'VERSION_CONFLICT', message: 'x' },
        ]),
      ),
    ).toEqual(['conflict', 'VERSION_CONFLICT']);
    expect(
      outcomeOf(ok([{ key: 'a', status: 'rejected', code: 'POSTING_MISMATCH', message: 'x' }])),
    ).toEqual(['rejected', 'POSTING_MISMATCH']);
  });
});
