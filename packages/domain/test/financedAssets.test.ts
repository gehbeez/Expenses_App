// EP-117 (ADR-054, ADR-021): an asset bought with a loan or in installments. The price is never an
// expense; the asset's cost is the down payment plus the financed principal; charges are expenses
// once; payments, corrections and voids keep the asset, debt and wallets in step.
import { describe, expect, it } from 'vitest';
import type { LedgerCommand } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  costBasisOf,
  emptyLedger,
  outstandingOf,
  settledOf,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import { WHEN, command, opening, sequentialIds, uuid, wallet } from './ledgerFixtures.ts';

const CASH = uuid(1);
const USD = uuid(3);
const ASSET = uuid(0x700);
const DEBT = uuid(0x710);
const DOWN = uuid(0x711);
const ADMIN = { charge: uuid(0x720), tx: uuid(0x721) };
const FEE = { charge: uuid(0x722), tx: uuid(0x723) };
const FEES = uuid(0x50);
const ids = sequentialIds(0x600000);

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return result.state;
}

function rejection(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  expect(result.state).toBe(state);
  return result.outcome.message;
}

const LATER = {
  occurredAt: '2026-11-10T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-10',
};

const start = (): LedgerState =>
  apply(emptyLedger([wallet(1, 'SAR'), wallet(3, 'USD')]), opening(1, 10_000_000));

/** A car for 100,000: 20,000 down, 80,000 financed; a 1,000 fee added to what is owed and a 500
 * fee paid now. */
const buy = (extra: Record<string, unknown> = {}) =>
  command('asset.acquireFinanced', {
    assetId: ASSET,
    debtId: DEBT,
    name: 'Car',
    kind: 'vehicle',
    valueMinor: 10_000_000,
    ownershipBasisPoints: 10_000,
    note: null,
    currency: 'SAR',
    priceMinor: 10_000_000,
    downPayment: { walletId: CASH, movementId: DOWN, amountMinor: 2_000_000 },
    personId: null,
    counterpartyName: 'Dealer',
    dueDate: null,
    debtNote: null,
    charges: [
      {
        chargeId: ADMIN.charge,
        transactionId: ADMIN.tx,
        kind: 'administrative',
        amountMinor: 100_000,
        addedToDebt: true,
        walletId: CASH,
        categoryId: FEES,
        note: null,
      },
      {
        chargeId: FEE.charge,
        transactionId: FEE.tx,
        kind: 'financing',
        amountMinor: 50_000,
        addedToDebt: false,
        walletId: CASH,
        categoryId: FEES,
        note: null,
      },
    ],
    ...WHEN,
    ...extra,
  } as never);

let next = 0x800;
const pay = (principalMinor: number, interestMinor = 0) => {
  next += 3;
  return command('debt.settle', {
    settlementId: uuid(next),
    debtId: DEBT,
    walletId: CASH,
    movementId: uuid(next + 1),
    principalMinor,
    interest:
      interestMinor === 0
        ? null
        : { transactionId: uuid(next + 2), amountMinor: interestMinor, categoryId: FEES },
    excess: null,
    note: null,
    ...LATER,
  });
};

const correct = (priceMinor: number, expectedRepaidMinor: number, version: number) =>
  command(
    'asset.correctFinanced',
    {
      assetId: ASSET,
      correctionId: uuid(0x7a0 + version),
      priceMinor,
      expectedRepaidMinor,
      ...LATER,
    },
    { expectedVersion: version },
  );

const assetOf = (s: LedgerState) => s.assets.get(ASSET)!;
const debtOf = (s: LedgerState) => s.debts.get(DEBT)!;
const settlements = (s: LedgerState) => [...s.debtSettlements.values()];
const cash = (s: LedgerState) => walletBalance(s.entries, CASH);
/** Expense amounts as reports count them: posted, in reports, never voided. */
const expenses = (s: LedgerState) =>
  [...s.transactions.values()]
    .filter((t) => t.kind === 'expense' && t.status === 'posted' && t.inReports)
    .reduce((sum, t) => sum + t.amountMinor, 0);
/** Charges still on what is owed (added and not rebated). */
const addedCharges = (s: LedgerState) =>
  (debtOf(s).charges ?? [])
    .filter((k) => k.addedToDebt && k.status === 'posted')
    .reduce((sum, k) => sum + k.amountMinor - k.rebates.reduce((r, x) => r + x.amountMinor, 0), 0);

/** ADR-021: down payment + principal repaid + principal still owed = acquisition cost. */
function expectInvariant(s: LedgerState) {
  const asset = assetOf(s);
  const debt = debtOf(s);
  const owed = outstandingOf(debt, settlements(s));
  const principalOwed = owed - addedCharges(s);
  const cost = costBasisOf(asset);
  expect(cost.known).toBe(true);
  expect((asset.paidMinor ?? 0) + settledOf(debt, settlements(s)) + principalOwed).toBe(
    cost.known ? cost.costMinor : NaN,
  );
}

describe('EP-117: financed asset purchase (ADR-054)', () => {
  it('records the asset at full cost, the down payment as ASSET_BUY and the rest as a debt', () => {
    const s = apply(start(), buy());
    const asset = assetOf(s);
    const debt = debtOf(s);
    expect(asset.financing).toEqual({ debtId: DEBT, principalMinor: 8_000_000 });
    expect(asset.paidMinor).toBe(2_000_000);
    expect(costBasisOf(asset)).toEqual({ known: true, costMinor: 10_000_000 });
    expect(s.movements.get(DOWN)).toMatchObject({ purpose: 'ASSET_BUY', amountMinor: 2_000_000 });
    expect(debt).toMatchObject({
      direction: 'payable',
      principalMinor: 8_000_000,
      walletId: null,
      movementId: null,
      sourceAssetId: ASSET,
    });
    // Wallet: the down payment and the fee paid now. The added fee moves no cash.
    expect(cash(s)).toBe(10_000_000 - 2_000_000 - 50_000);
    // Expenses: the two charges only, never the price (ADR-021).
    expect(expenses(s)).toBe(150_000);
    expect(outstandingOf(debt, [])).toBe(8_100_000);
    // Stored at versions an older app holds (ADR-051).
    expect(asset.schemaVersion).toBe(3);
    expect(debt.schemaVersion).toBe(4);
    expectInvariant(s);
  });

  it('without a down payment, the whole price is financed and no cash moves', () => {
    const s = apply(start(), buy({ downPayment: null, charges: [] }));
    expect(assetOf(s).paidMinor).toBeNull();
    expect(costBasisOf(assetOf(s))).toEqual({ known: true, costMinor: 10_000_000 });
    expect(cash(s)).toBe(10_000_000);
    expect(expenses(s)).toBe(0);
    expectInvariant(s);
  });

  it('keeps the invariant through payments with interest, and counts interest as an expense', () => {
    let s = apply(start(), buy());
    s = apply(s, pay(1_000_000, 40_000));
    s = apply(s, pay(500_000));
    expect(outstandingOf(debtOf(s), settlements(s))).toBe(8_100_000 - 1_500_000);
    expect(cash(s)).toBe(10_000_000 - 2_000_000 - 50_000 - 1_040_000 - 500_000);
    expect(expenses(s)).toBe(150_000 + 40_000);
    expectInvariant(s);
  });

  it('corrects the price through the financed principal only, with no cash, and keeps history', () => {
    let s = apply(start(), buy());
    s = apply(s, pay(1_000_000));
    const before = cash(s);
    s = apply(s, correct(9_000_000, 1_000_000, 0));
    expect(assetOf(s).financing?.principalMinor).toBe(7_000_000);
    expect(costBasisOf(assetOf(s))).toEqual({ known: true, costMinor: 9_000_000 });
    expect(debtOf(s).principalMinor).toBe(7_000_000);
    expect(debtOf(s).principalCorrections).toMatchObject([
      { fromMinor: 8_000_000, toMinor: 7_000_000 },
    ]);
    expect(cash(s)).toBe(before);
    expect(expenses(s)).toBe(150_000);
    expectInvariant(s);
  });

  it('refuses a correction that saw other payments, or would owe below zero', () => {
    let s = apply(start(), buy());
    s = apply(s, pay(1_000_000));
    expect(rejection(s, correct(9_000_000, 0, 0))).toMatch(/payments changed/);
    // 20,000 down + 10,000 repaid: a price of 25,000 would leave 5,000 financed, below what was paid.
    expect(rejection(s, correct(2_500_000, 1_000_000, 0))).toMatch(/belowSettled|timeline/);
    expect(rejection(s, correct(10_000_000, 1_000_000, 0))).toMatch(/nothingToCorrect/);
    expect(rejection(s, correct(2_000_000, 1_000_000, 0))).toMatch(/downPaymentTooLarge/);
  });

  it('changes the asset and its debt only through their own commands', () => {
    const s = apply(start(), buy());
    expect(
      rejection(
        s,
        command('asset.revise', { assetId: ASSET, cash: null, ...WHEN }, { expectedVersion: 0 }),
      ),
    ).toMatch(/asset:financed/);
    expect(rejection(s, command('debt.void', { debtId: DEBT }, { expectedVersion: 0 }))).toMatch(
      /purchaseLinked/,
    );
  });

  it('voids an asset with no down payment together with its debt and charges', () => {
    let s = apply(
      start(),
      buy({
        downPayment: null,
        charges: [
          {
            chargeId: FEE.charge,
            transactionId: FEE.tx,
            kind: 'financing',
            amountMinor: 50_000,
            addedToDebt: false,
            walletId: CASH,
            categoryId: FEES,
            note: null,
          },
        ],
      }),
    );
    s = apply(s, command('asset.void', { assetId: ASSET }, { expectedVersion: 0 }));
    expect(assetOf(s).status).toBe('void');
    expect(debtOf(s).status).toBe('void');
    expect(s.transactions.get(FEE.tx)?.status).toBe('void');
    expect(cash(s)).toBe(10_000_000);
    expect(expenses(s)).toBe(0);
  });

  it('refuses to void once cash moved: a down payment, or a payment toward the debt', () => {
    const withDown = apply(start(), buy());
    expect(
      rejection(withDown, command('asset.void', { assetId: ASSET }, { expectedVersion: 0 })),
    ).toMatch(/asset:hasCash/);
    const paid = apply(apply(start(), buy({ downPayment: null, charges: [] })), pay(100_000));
    expect(
      rejection(paid, command('asset.void', { assetId: ASSET }, { expectedVersion: 0 })),
    ).toMatch(/purchaseHasPayments/);
  });

  it('sells the asset with its gain over the full cost; the debt stays owed', () => {
    let s = apply(start(), buy());
    s = apply(
      s,
      command(
        'asset.dispose',
        {
          assetId: ASSET,
          kind: 'sold',
          sale: { walletId: CASH, movementId: uuid(0x7f0), amountMinor: 11_000_000 },
          note: null,
          ...LATER,
        },
        { expectedVersion: 0 },
      ),
    );
    expect(outstandingOf(debtOf(s), settlements(s))).toBe(8_100_000);
    expect(costBasisOf(assetOf(s))).toEqual({ known: true, costMinor: 10_000_000 });
  });

  it('refuses a down payment of the whole price, another currency, and replays a retry', () => {
    expect(
      rejection(
        start(),
        buy({ downPayment: { walletId: CASH, movementId: DOWN, amountMinor: 10_000_000 } }),
      ),
    ).toMatch(/downPaymentTooLarge/);
    expect(
      rejection(
        start(),
        buy({ downPayment: { walletId: USD, movementId: DOWN, amountMinor: 1_000 }, charges: [] }),
      ),
    ).toMatch(/asset:currency/);
    const c = buy();
    const once = apply(start(), c);
    const again = applyLedgerCommand(once, c, ids);
    expect(again.outcome.ok && again.replayed).toBe(true);
    expect(again.state.entries.length).toBe(once.entries.length);
  });
});
