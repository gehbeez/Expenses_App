// EP-038 PR A: the commands of financed purchases and debt charges read only their own records
// (EP-037 scoping). Comparison mode runs every commit against the full ledger too and throws on
// any difference, rejections included.
import type { Debt, LedgerCommand, Wallet } from '@expense-planner/contracts';
import {
  balanceFromDayTotals,
  debtBasisOf,
  outstandingOf,
  settledOf,
  walletBalance,
} from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import { LedgerStore, readWalletDayTotals, type LocalStore } from '../src/index.ts';
import { openSqliteStore } from '../src/sqlite/index.ts';
import { nodeSqliteDriver } from './nodeSqliteDriver.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const OWNER = uuid(0xa0);
const DEVICE = uuid(0xd0);
const NOW = '2026-11-02T09:00:00.000Z';
const CATEGORY = uuid(0xc0);
const SAR = [uuid(1), uuid(2)];
const USD = uuid(4);
const WALLETS = [...SAR, USD];

const wallet = (id: string, n: number): Wallet => ({
  id,
  ownerId: OWNER,
  createdAt: NOW,
  updatedAt: NOW,
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: DEVICE,
  name: `Wallet ${String(n)}`,
  currency: id === USD ? 'USD' : 'SAR',
  type: 'cash',
  icon: null,
  sortOrder: n,
  archivedAt: null,
});

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

async function fuzz(seed: number, store: LocalStore) {
  const next = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const chance = (p: number) => next() < p;
  let counter = 0x100000;
  const fresh = () => uuid(counter++);
  const ledger = new LedgerStore(store, OWNER, { newId: fresh }, { compareWithFullLedger: true });
  await store.transaction(async (tx) => {
    for (const [i, id] of WALLETS.entries()) await tx.put('wallets', wallet(id, i), null);
  });
  const purchases: { transactionId: string; debtId: string }[] = [
    { transactionId: uuid(0xdead01), debtId: uuid(0xdead02) },
  ];
  const when = () => {
    const dd = String(1 + Math.floor(next() * 28)).padStart(2, '0');
    return {
      occurredAt: `2026-10-${dd}T09:00:00.000Z`,
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: `2026-10-${dd}`,
    };
  };
  const amount = () => 1 + Math.floor(next() * 50000);
  const whenOf = (debt: Debt) => ({
    occurredAt: debt.occurredAt,
    occurredTz: debt.occurredTz,
    occurredLocalDate: debt.occurredLocalDate,
  });
  const anyWallet = () => (chance(0.9) ? pick(SAR) : USD);
  const read = <T>(table: 'debts' | 'transactions', id: string) =>
    store.transaction((tx) => tx.get(table, id)) as Promise<T | null>;
  const versionOf = (record: { version: number } | null) => {
    const version = record?.version ?? 0;
    return chance(0.08) ? version + 1 : version;
  };
  const repaidOf = async (debt: Debt | null) => {
    if (!debt) return 0;
    const settlements = await store.transaction((tx) =>
      tx.listSettlementsFor({ ownerId: OWNER, debtId: debt.id }),
    );
    const repaid = settledOf(debt, settlements);
    return chance(0.08) ? repaid + 1 : repaid;
  };
  const charge = () => ({
    chargeId: fresh(),
    transactionId: fresh(),
    kind: pick(['financing', 'administrative', 'latePayment'] as const),
    amountMinor: amount(),
    addedToDebt: chance(0.6),
    walletId: anyWallet(),
    categoryId: CATEGORY,
    note: null,
  });
  const chargeOf = (debt: Debt | null) => {
    const charges = debt?.charges ?? [];
    return charges.length > 0 && chance(0.9) ? pick(charges).id : fresh();
  };

  const generators: (() => Promise<[string, object, number?]>)[] = [
    () => {
      const p = { transactionId: fresh(), debtId: fresh() };
      purchases.push(p);
      const price = amount();
      return Promise.resolve([
        'financedPurchase.create',
        {
          ...p,
          walletId: anyWallet(),
          categoryId: CATEGORY,
          amountMinor: price,
          note: null,
          priority: null,
          personId: null,
          counterpartyName: 'Shop',
          dueDate: null,
          debtNote: null,
          downPayment: chance(0.5)
            ? {
                settlementId: fresh(),
                movementId: fresh(),
                walletId: anyWallet(),
                amountMinor: chance(0.1) ? price : Math.ceil(price / 5),
              }
            : null,
          charges: chance(0.5) ? [charge(), charge()] : [],
          ...when(),
        },
      ]);
    },
    async () => {
      const p = pick(purchases);
      const debt = await read<Debt>('debts', p.debtId);
      const settlements = await store.transaction((tx) =>
        tx.listSettlementsFor({ ownerId: OWNER, debtId: p.debtId }),
      );
      const owed = debt ? outstandingOf(debt, settlements) : 0;
      const realistic = debt !== null && owed > 0 && chance(0.8);
      return [
        'debt.settle',
        {
          settlementId: fresh(),
          debtId: p.debtId,
          walletId: realistic ? (debt.currency === 'USD' ? USD : pick(SAR)) : anyWallet(),
          movementId: fresh(),
          principalMinor: realistic ? 1 + Math.floor(next() * owed) : amount(),
          interest: chance(0.5)
            ? { transactionId: fresh(), amountMinor: amount(), categoryId: CATEGORY }
            : null,
          excess: null,
          note: null,
          ...(debt && chance(0.5) ? { expectedBasisMinor: debtBasisOf(debt) } : {}),
          ...(realistic ? whenOf(debt) : when()),
        },
      ];
    },
    async () => {
      const p = pick(purchases);
      const t = await read<{ version: number }>('transactions', p.transactionId);
      const debt = await read<Debt>('debts', p.debtId);
      return [
        'financedPurchase.correct',
        {
          transactionId: p.transactionId,
          correctionId: fresh(),
          amountMinor: amount(),
          expectedRepaidMinor: await repaidOf(debt),
          ...when(),
        },
        versionOf(t),
      ];
    },
    async () => {
      const p = pick(purchases);
      const debt = await read<Debt>('debts', p.debtId);
      return ['debt.addCharge', { debtId: p.debtId, charge: charge(), ...when() }, versionOf(debt)];
    },
    async () => {
      const p = pick(purchases);
      const debt = await read<Debt>('debts', p.debtId);
      return ['debt.voidCharge', { debtId: p.debtId, chargeId: chargeOf(debt) }, versionOf(debt)];
    },
    async () => {
      const p = pick(purchases);
      const debt = await read<Debt>('debts', p.debtId);
      return [
        'debt.rebateCharge',
        {
          debtId: p.debtId,
          chargeId: chargeOf(debt),
          rebateId: fresh(),
          amountMinor: amount(),
          expectedRepaidMinor: await repaidOf(debt),
          ...when(),
        },
        versionOf(debt),
      ];
    },
    async () => {
      const p = pick(purchases);
      const debt = await read<Debt>('debts', p.debtId);
      const settlements = await store.transaction((tx) =>
        tx.listSettlementsFor({ ownerId: OWNER, debtId: p.debtId }),
      );
      const owed = debt ? outstandingOf(debt, settlements) : 0;
      const discount = owed > 1 && chance(0.5) ? Math.floor(owed / 3) : 0;
      return [
        'debt.settleEarly',
        {
          settlementId: fresh(),
          debtId: p.debtId,
          walletId: chance(0.9) && debt ? (debt.currency === 'USD' ? USD : pick(SAR)) : USD,
          movementId: fresh(),
          principalMinor: chance(0.8) && owed - discount > 0 ? owed - discount : amount(),
          interest: null,
          rebates: [],
          discount: discount > 0 ? { amountMinor: discount, reason: null } : null,
          note: null,
          expectedRepaidMinor: await repaidOf(debt),
          ...when(),
        },
        versionOf(debt),
      ];
    },
    async () => {
      const p = pick(purchases);
      const settlements = await store.transaction((tx) =>
        tx.listSettlementsFor({ ownerId: OWNER, debtId: p.debtId }),
      );
      const choices: { id: string; version: number }[] =
        settlements.length > 0 ? settlements : [{ id: fresh(), version: 0 }];
      const s = pick(choices);
      return ['debt.voidSettlement', { settlementId: s.id }, versionOf(s)];
    },
    async () => {
      const p = pick(purchases);
      const t = await read<{ version: number }>('transactions', p.transactionId);
      return ['transaction.void', { transactionId: p.transactionId }, versionOf(t)];
    },
    async () => {
      const p = pick(purchases);
      const t = await read<{
        version: number;
        walletId: string;
        amountMinor: number;
      }>('transactions', p.transactionId);
      return [
        'transaction.revise',
        {
          transactionId: p.transactionId,
          kind: 'expense',
          walletId: t?.walletId ?? anyWallet(),
          categoryId: CATEGORY,
          amountMinor: chance(0.8) ? (t?.amountMinor ?? 1) : amount(),
          note: null,
          priority: null,
          affectsBalance: chance(0.1),
          inReports: true,
          ...when(),
        },
        versionOf(t),
      ];
    },
    async () => {
      const p = pick(purchases);
      const debt = await read<Debt>('debts', p.debtId);
      return [
        'debt.writeOff',
        { debtId: p.debtId, reason: chance(0.5) ? 'Reason' : null, ...when() },
        versionOf(debt),
      ];
    },
    async () => {
      const p = pick(purchases);
      const debt = await read<Debt>('debts', p.debtId);
      return ['debt.reopen', { debtId: p.debtId }, versionOf(debt)];
    },
    async () => {
      const p = pick(purchases);
      const debt = await read<Debt>('debts', p.debtId);
      return ['debt.void', { debtId: p.debtId }, versionOf(debt)];
    },
  ];

  const outcomes = new Map<string, Set<string>>();
  for (let i = 0; i < 500; i += 1) {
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
  }
  const { entries, totals } = await store.transaction(async (tx) => ({
    entries: (await tx.listEntries({ ownerId: OWNER, limit: 100_000 })).items,
    totals: await readWalletDayTotals(tx, OWNER),
  }));
  for (const id of WALLETS) {
    expect(balanceFromDayTotals(totals, id)).toBe(walletBalance(entries, id));
  }
  return outcomes;
}

describe('EP-038 commands commit scoped exactly as against the full ledger', () => {
  it('on random valid and invalid commands', async () => {
    const all = new Map<string, Set<string>>();
    for (const seed of [7, 19, 41]) {
      const store = await openSqliteStore(nodeSqliteDriver(':memory:'));
      for (const [type, seen] of await fuzz(seed, store)) {
        all.set(type, new Set([...(all.get(type) ?? []), ...seen]));
      }
      await store.close();
    }
    // A purchase's debt is voided only through its purchase (plan, section 5).
    expect([...(all.get('debt.void') ?? [])]).toEqual(['rejected']);
    all.delete('debt.void');
    expect([...all.keys()].sort()).toEqual([
      'debt.addCharge',
      'debt.rebateCharge',
      'debt.reopen',
      'debt.settle',
      'debt.settleEarly',
      'debt.voidCharge',
      'debt.voidSettlement',
      'debt.writeOff',
      'financedPurchase.correct',
      'financedPurchase.create',
      'transaction.revise',
      'transaction.void',
    ]);
    for (const [type, seen] of all) {
      expect(seen.has('committed'), `${type} was never committed`).toBe(true);
      expect(seen.has('rejected'), `${type} was never rejected`).toBe(true);
    }
  }, 180_000);
});
