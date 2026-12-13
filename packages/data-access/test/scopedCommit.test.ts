// EP-037: a commit reads only its command's records. Comparison mode runs every commit against the
// full ledger as well and throws on any difference, so these random valid and invalid commands
// compare both ways, including every rejection.
import type { LedgerCommand, Wallet } from '@expense-planner/contracts';
import { balanceFromDayTotals, walletBalance, walletDayTotalsOf } from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import { LedgerStore, readWalletDayTotals, type LocalStore } from '../src/index.ts';
import { openSqliteStore } from '../src/sqlite/index.ts';
import { nodeSqliteDriver } from './nodeSqliteDriver.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const OWNER = uuid(0xa0);
const DEVICE = uuid(0xd0);
const NOW = '2026-11-02T09:00:00.000Z';
const CATEGORY = uuid(0xc0);
const SAR = [uuid(1), uuid(2), uuid(3)];
const USD = uuid(4);
const ARCHIVED = uuid(5);
const FORMER = uuid(6);
const WALLETS = [...SAR, USD, ARCHIVED, FORMER];

const wallet = (id: string, n: number): Wallet => ({
  id,
  ownerId: OWNER,
  createdAt: NOW,
  updatedAt: NOW,
  schemaVersion: 1,
  version: 0,
  deletedAt: id === FORMER ? NOW : null,
  deviceId: DEVICE,
  name: `Wallet ${String(n)}`,
  currency: id === USD ? 'USD' : 'SAR',
  type: 'cash',
  icon: null,
  sortOrder: n,
  archivedAt: id === ARCHIVED ? NOW : null,
});

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const COMMANDS = 700;

async function fuzz(seed: number, store: LocalStore) {
  const next = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const chance = (p: number) => next() < p;
  let counter = 0x100000;
  const fresh = () => uuid(counter++);
  const ids = { newId: fresh };
  const ledger = new LedgerStore(store, OWNER, ids, { compareWithFullLedger: true });
  await store.transaction(async (tx) => {
    for (const [i, id] of WALLETS.entries()) await tx.put('wallets', wallet(id, i), null);
  });

  const transactions: string[] = [uuid(0xdead01)];
  const transfers: string[] = [uuid(0xdead02)];
  const movements: string[] = [uuid(0xdead03)];
  const refunds: string[] = [uuid(0xdead04)];
  const fees: string[] = [];
  const when = () => {
    const day = 1 + Math.floor(next() * 28);
    const dd = String(day).padStart(2, '0');
    return {
      occurredAt: `2026-10-${dd}T09:00:00.000Z`,
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: `2026-10-${dd}`,
    };
  };
  const amount = () => 1 + Math.floor(next() * 5000);
  const anyWallet = () => (chance(0.9) ? pick(SAR) : pick(WALLETS));
  const versionOf = async (
    table: 'transactions' | 'transfers' | 'movements' | 'refunds',
    id: string,
  ) => {
    const record = await store.transaction((tx) => tx.get(table, id));
    const version = record?.version ?? 0;
    return chance(0.08) ? version + 1 : version;
  };
  const transactionInput = (id: string) => ({
    transactionId: id,
    kind: chance(0.85) ? 'expense' : 'income',
    walletId: anyWallet(),
    categoryId: null,
    amountMinor: amount(),
    note: chance(0.3) ? 'note' : null,
    priority: null,
    affectsBalance: chance(0.9),
    inReports: chance(0.9),
    ...when(),
  });
  const transferInput = (id: string, feeId: string | null) => {
    const source = anyWallet();
    const value = amount();
    return {
      transferId: id,
      sourceWalletId: source,
      destinationWalletId: chance(0.9) ? pick(SAR.filter((w) => w !== source)) : pick(WALLETS),
      sourceAmountMinor: value,
      destinationAmountMinor: value,
      rate: null,
      note: null,
      fee:
        feeId === null
          ? null
          : { transactionId: feeId, categoryId: CATEGORY, amountMinor: amount() },
      ...when(),
    };
  };
  const movementInput = (id: string) => ({
    movementId: id,
    walletId: anyWallet(),
    purpose: 'ASSET_BUY',
    amountMinor: amount(),
    subject: null,
    note: null,
    ...when(),
  });
  const refundInput = (id: string, original: string | null) => ({
    refundId: id,
    walletId: anyWallet(),
    amountMinor: chance(0.1) ? 900_000 : Math.ceil(amount() / 10),
    originalTransactionId: original,
    categoryId: original === null ? CATEGORY : null,
    appliedAmountMinor: null,
    rate: null,
    rateDate: null,
    note: null,
    ...when(),
  });

  const generators: (() => Promise<[string, object, number?]>)[] = [
    () => {
      const id = fresh();
      transactions.push(id);
      return Promise.resolve([
        'transaction.record',
        transactionInput(chance(0.05) ? pick(transactions) : id),
      ]);
    },
    () => {
      const id = fresh();
      transactions.push(id);
      return Promise.resolve(['transaction.record', transactionInput(id)]);
    },
    async () => {
      const id = pick(chance(0.1) && fees.length > 0 ? fees : transactions);
      return ['transaction.revise', transactionInput(id), await versionOf('transactions', id)];
    },
    async () => {
      const id = pick(transactions);
      const payload = {
        transactionId: id,
        categoryId: null,
        note: pick(['a', 'b', null]),
        priority: null,
      };
      return ['transaction.annotate', payload, await versionOf('transactions', id)];
    },
    async () => {
      const id = pick(chance(0.1) && fees.length > 0 ? fees : transactions);
      return ['transaction.void', { transactionId: id }, await versionOf('transactions', id)];
    },
    () => {
      const id = fresh();
      transfers.push(id);
      let feeId: string | null = null;
      if (chance(0.5)) {
        feeId = chance(0.05) ? pick(transactions) : fresh();
        fees.push(feeId);
      }
      return Promise.resolve(['transfer.record', transferInput(id, feeId)]);
    },
    async () => {
      const id = pick(transfers);
      const feeId = chance(0.5)
        ? pick(fees.length > 0 ? fees : [fresh()])
        : chance(0.5)
          ? fresh()
          : null;
      return ['transfer.revise', transferInput(id, feeId), await versionOf('transfers', id)];
    },
    async () => {
      const id = pick(transfers);
      return [
        'transfer.annotate',
        { transferId: id, note: pick(['x', null]) },
        await versionOf('transfers', id),
      ];
    },
    async () => {
      const id = pick(transfers);
      return ['transfer.void', { transferId: id }, await versionOf('transfers', id)];
    },
    async () => {
      const id = pick(transfers);
      return ['transfer.voidWithFeeRefunds', { transferId: id }, await versionOf('transfers', id)];
    },
    () => {
      const id = fresh();
      movements.push(id);
      return Promise.resolve(['movement.record', movementInput(id)]);
    },
    async () => {
      const id = pick(movements);
      return ['movement.revise', movementInput(id), await versionOf('movements', id)];
    },
    async () => {
      const id = pick(movements);
      return ['movement.void', { movementId: id }, await versionOf('movements', id)];
    },
    () => {
      const id = fresh();
      refunds.push(id);
      const original = chance(0.25)
        ? null
        : pick(chance(0.3) && fees.length > 0 ? fees : transactions);
      return Promise.resolve(['refund.record', refundInput(id, original)]);
    },
    async () => {
      const id = pick(refunds);
      const stored = await store.transaction((tx) => tx.get('refunds', id));
      const original = chance(0.9) ? (stored?.originalTransactionId ?? null) : pick(transactions);
      return ['refund.revise', refundInput(id, original), await versionOf('refunds', id)];
    },
    async () => {
      const id = pick(refunds);
      return ['refund.void', { refundId: id }, await versionOf('refunds', id)];
    },
    async () => {
      const id = pick(refunds);
      const payload = {
        refundId: id,
        originalTransactionId: pick(chance(0.2) && fees.length > 0 ? fees : transactions),
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
      };
      return ['refund.link', payload, await versionOf('refunds', id)];
    },
    () =>
      Promise.resolve([
        'wallet.postOpening',
        { walletId: pick(WALLETS), amountMinor: amount(), ...when() },
      ]),
    () =>
      Promise.resolve([
        'wallet.adjustBalance',
        { walletId: pick(WALLETS), targetBalanceMinor: amount(), ...when() },
      ]),
    () =>
      Promise.resolve([
        'wallet.correctOpening',
        { walletId: pick(WALLETS), openingMinor: amount() },
      ]),
  ];

  const outcomes = new Map<string, Set<string>>();
  for (let i = 0; i < COMMANDS; i += 1) {
    const [type, payload, expectedVersion] = await pick(generators)();
    const command = {
      idempotencyKey: fresh(),
      actorId: OWNER,
      deviceId: DEVICE,
      issuedAt: NOW,
      ...(expectedVersion === undefined ? {} : { expectedVersion }),
      type,
      payload,
    } as LedgerCommand;
    const result = await ledger.commit(command);
    const seen = outcomes.get(type) ?? new Set<string>();
    seen.add(result.status);
    outcomes.set(type, seen);
    if (chance(0.05)) {
      // A retry of the same key commits nothing and returns the first outcome.
      const retry = await ledger.commit(command);
      if (result.status === 'committed') {
        expect(retry.status).toBe('replayed');
        expect(retry.status === 'replayed' && retry.outcome).toEqual(result.outcome);
      }
    }
  }

  const { entries, totals } = await store.transaction(async (tx) => ({
    entries: (await tx.listEntries({ ownerId: OWNER, limit: 100_000 })).items,
    totals: await readWalletDayTotals(tx, OWNER),
  }));
  for (const id of WALLETS) {
    expect(balanceFromDayTotals(totals, id)).toBe(walletBalance(entries, id));
  }
  const byKey = (a: { walletId: string; localDate: string }, b: typeof a) =>
    `${a.walletId}${a.localDate}` < `${b.walletId}${b.localDate}` ? -1 : 1;
  expect([...totals].sort(byKey)).toEqual(walletDayTotalsOf(entries));
  return outcomes;
}

describe('scoped commits match the full ledger (EP-037)', () => {
  it('on random valid and invalid commands', async () => {
    const all = new Map<string, Set<string>>();
    for (const seed of [11, 22, 33]) {
      const store = await openSqliteStore(nodeSqliteDriver(':memory:'));
      for (const [type, seen] of await fuzz(seed, store)) {
        all.set(type, new Set([...(all.get(type) ?? []), ...seen]));
      }
      await store.close();
    }
    // Every command was both accepted and rejected, except those with nothing to reject on.
    expect([...all.keys()].sort()).toEqual([
      'movement.record',
      'movement.revise',
      'movement.void',
      'refund.link',
      'refund.record',
      'refund.revise',
      'refund.void',
      'transaction.annotate',
      'transaction.record',
      'transaction.revise',
      'transaction.void',
      'transfer.annotate',
      'transfer.record',
      'transfer.revise',
      'transfer.void',
      'transfer.voidWithFeeRefunds',
      'wallet.adjustBalance',
      'wallet.correctOpening',
      'wallet.postOpening',
    ]);
    for (const [type, seen] of all) {
      expect(seen.has('committed'), `${type} was never committed`).toBe(true);
      expect(seen.has('rejected'), `${type} was never rejected`).toBe(true);
    }
  }, 180_000);
});

// EP-115 (F3): the scoped commit, which the apps use, refuses a reused key with a different
// command, with nothing written and nothing run alongside; a retry issued later replays.
describe('EP-115: one command per idempotency key in the scoped commit', () => {
  const record = (id: string, amountMinor: number, key: string, issuedAt = NOW) =>
    ({
      type: 'transaction.record',
      idempotencyKey: key,
      actorId: OWNER,
      deviceId: DEVICE,
      issuedAt,
      payload: {
        transactionId: id,
        kind: 'expense',
        walletId: SAR[0],
        categoryId: CATEGORY,
        amountMinor,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: NOW,
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-02',
      },
    }) as LedgerCommand;

  it('replays a retry, refuses other content under the same key, and writes nothing then', async () => {
    const store = await openSqliteStore(nodeSqliteDriver(':memory:'));
    let n = 0x200000;
    const ledger = new LedgerStore(
      store,
      OWNER,
      { newId: () => uuid(n++) },
      {
        compareWithFullLedger: true,
      },
    );
    await store.transaction(async (tx) => {
      await tx.put('wallets', wallet(SAR[0] as string, 0), null);
    });
    const key = uuid(0x1150);
    const first = await ledger.commit(record(uuid(0x1151), 1500, key));
    expect(first.status).toBe('committed');
    const before = await store.snapshot();

    const later = await ledger.commit(record(uuid(0x1151), 1500, key, '2026-11-02T09:05:00.000Z'));
    expect(later.status).toBe('replayed');

    let ranAlongside = false;
    const reused = await ledger.commit(record(uuid(0x1151), 500, key), {
      alongside: () => {
        ranAlongside = true;
        return Promise.resolve();
      },
    });
    expect(reused).toMatchObject({ status: 'rejected', code: 'IDEMPOTENCY_REPLAY' });
    expect(ranAlongside).toBe(false);
    const otherRecord = await ledger.commit(record(uuid(0x1152), 1500, key));
    expect(otherRecord).toMatchObject({ status: 'rejected', code: 'IDEMPOTENCY_REPLAY' });
    expect(await store.snapshot()).toEqual(before);
  });
});
