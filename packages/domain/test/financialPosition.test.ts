// Release 2 plan, section 2 (EP-044; D3): the financial position as of a date, through records the
// ledger made. Each wallet, investment, asset, receivable and liability counts once (INV-D10);
// values are those of the date; a missing value is listed, never read as zero.
import { describe, expect, it } from 'vitest';
import type {
  AssetValuation,
  HoldingPrice,
  LedgerCommand,
  Wallet,
} from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  emptyLedger,
  financialPositions,
  monthEndDates,
  walletDayTotalsOf,
  type FinancialPosition,
  type LedgerState,
} from '../src/index.ts';
import {
  DEVICE,
  ISSUED_AT,
  OWNER,
  command,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const CASH = uuid(1);
const CARD = uuid(2);
const GOLD = uuid(0x800);
const LAND = uuid(0x700);
const LENT = uuid(0x600);
const LOAN = uuid(0x610);
const ids = sequentialIds(0x500000);

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return result.state;
}

const on = (date: string) => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
});

const meta = (n: number, createdAt = ISSUED_AT) => ({
  id: uuid(n),
  ownerId: OWNER,
  createdAt,
  updatedAt: createdAt,
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: DEVICE,
});

const credit: Wallet = { ...wallet(2, 'SAR'), type: 'credit' };
const broker: Wallet = {
  ...wallet(4, 'USD'),
  type: 'bank',
  investmentPeriods: [
    {
      id: uuid(0x400),
      startedAt: '2026-11-15T00:00:00.000Z',
      endedAt: null,
      costCurrency: 'SAR',
      openingCostMinor: null,
    },
  ],
};

let n = 0x900;
/** Cash 10,000; a card spent 500; USD 300 and a broker wallet with USD 2,000 (tracked from the
 * 15th); 10 g of gold for 2,500 on the 5th; land bought for 3,000 cash on the 6th (value 9,000);
 * 400 lent on the 7th, 200 of it paid back on the 20th; a 1,000 cash loan on the 8th. */
function build(): LedgerState {
  let s = emptyLedger([wallet(1, 'SAR'), credit, wallet(3, 'USD'), broker]);
  s = apply(s, opening(1, 1_000_000));
  s = apply(s, opening(3, 30_000));
  s = apply(s, opening(4, 200_000));
  s = apply(
    s,
    command('transaction.record', {
      transactionId: uuid(n++),
      kind: 'expense',
      walletId: CARD,
      categoryId: uuid(0x50),
      amountMinor: 50_000,
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      ...on('2026-11-03'),
    } as never),
  );
  s = apply(
    s,
    command('holding.buy', {
      holdingId: GOLD,
      tradeId: uuid(n++),
      grams: '10',
      enteredWeight: '10',
      enteredUnit: 'g',
      cash: { walletId: CASH, movementId: uuid(n++), amountMinor: 250_000 },
      conversion: null,
      note: null,
      holding: {
        name: null,
        form: 'bar',
        purity: { kind: 'karat', karat: 24 },
        currency: 'SAR',
        note: null,
      },
      purchase: { priceMinor: 250_000, makingChargesMinor: 0, taxMinor: 0, feesMinor: 0 },
      ...on('2026-11-05'),
    } as never),
  );
  s = apply(
    s,
    command('asset.acquire', {
      assetId: LAND,
      name: 'Land',
      kind: 'land',
      currency: 'SAR',
      valueMinor: 900_000,
      ownershipBasisPoints: 5_000,
      note: null,
      cash: { walletId: CASH, movementId: uuid(n++), amountMinor: 300_000 },
      ...on('2026-11-06'),
    } as never),
  );
  s = apply(
    s,
    command('debt.open', {
      debtId: LENT,
      direction: 'receivable',
      personId: null,
      counterpartyName: 'Khalid',
      principalMinor: 40_000,
      currency: 'SAR',
      cash: { walletId: CASH, movementId: uuid(n++) },
      dueDate: null,
      note: null,
      ...on('2026-11-07'),
    } as never),
  );
  s = apply(
    s,
    command('debt.open', {
      debtId: LOAN,
      direction: 'payable',
      personId: null,
      counterpartyName: 'Bank',
      principalMinor: 100_000,
      currency: 'SAR',
      cash: { walletId: CASH, movementId: uuid(n++) },
      dueDate: null,
      note: null,
      ...on('2026-11-08'),
    } as never),
  );
  s = apply(
    s,
    command('debt.settle', {
      settlementId: uuid(n++),
      debtId: LENT,
      walletId: CASH,
      movementId: uuid(n++),
      principalMinor: 20_000,
      interest: null,
      excess: null,
      note: null,
      ...on('2026-11-20'),
    }),
  );
  return s;
}

const price = (k: number, date: string, priceMinor: number): HoldingPrice => ({
  ...meta(0xb00 + k),
  kind: 'gold',
  form: 'bar',
  purity: { kind: 'karat', karat: 24 },
  unit: 'g',
  currency: 'SAR',
  priceMinor,
  date,
  note: null,
});

const valuation = (k: number, date: string, valueMinor: number): AssetValuation => ({
  ...meta(0xa00 + k),
  assetId: LAND,
  date,
  valueMinor,
  note: null,
});

function positions(
  s: LedgerState,
  asOf: string,
  extra: { prices?: HoldingPrice[]; valuations?: AssetValuation[] } = {},
): Map<string, FinancialPosition> {
  const list = financialPositions({
    asOf,
    // Riyadh is UTC+3: the day ends at 21:00 UTC.
    endInstant: `${asOf}T21:00:00.000Z`,
    wallets: [...s.wallets.values()],
    dayTotals: walletDayTotalsOf(s.entries),
    assets: [...s.assets.values()],
    valuations: extra.valuations ?? [],
    ownership: [],
    holdings: [...s.holdings.values()],
    trades: [...s.holdingTrades.values()],
    prices: extra.prices ?? [],
    debts: [...s.debts.values()],
    settlements: [...s.debtSettlements.values()],
  });
  return new Map(list.map((p) => [p.currency, p]));
}

describe('financial position (EP-044, D3)', () => {
  const s = build();

  it('counts each wallet, asset, holding and debt once, per currency, never converted', () => {
    const all = positions(s, '2026-11-30', {
      prices: [price(1, '2026-11-25', 26_000)],
      valuations: [valuation(1, '2026-11-25', 1_000_000)],
    });
    const sar = all.get('SAR')!;
    // Cash: 10,000 − 2,500 gold − 3,000 land − 400 lent + 1,000 loan + 200 repaid = 5,300.
    expect(sar.walletsMinor).toBe(530_000);
    expect(sar.creditOwedMinor).toBe(50_000);
    expect(sar.goldMinor).toBe(260_000); // 10 g at 260.00
    expect(sar.assetsMinor).toBe(500_000); // half of the 10,000 valuation
    expect(sar.receivablesMinor).toBe(20_000);
    expect(sar.payablesMinor).toBe(100_000);
    expect(sar.totalAssetsMinor).toBe(530_000 + 260_000 + 500_000 + 20_000);
    expect(sar.totalLiabilitiesMinor).toBe(150_000);
    expect(sar.netWorthMinor).toBe(sar.totalAssetsMinor - sar.totalLiabilitiesMinor);
    expect(sar.missing).toEqual([]);
    // Every record lands on exactly one line.
    const counted = sar.items.map((i) => i.id);
    expect(new Set(counted).size).toBe(counted.length);

    const usd = all.get('USD')!;
    expect(usd.walletsMinor).toBe(30_000);
    expect(usd.investmentWalletsMinor).toBe(200_000);
    expect(usd.netWorthMinor).toBe(230_000);
  });

  it('uses the balances, valuations and prices of the date, never later ones', () => {
    const prices = [price(1, '2026-11-05', 25_000), price(2, '2026-11-25', 26_000)];
    const valuations = [valuation(1, '2026-11-25', 1_000_000)];
    const mid = positions(s, '2026-11-10', { prices, valuations }).get('SAR')!;
    expect(mid.goldMinor).toBe(250_000); // the 5th's price, not the 25th's
    expect(mid.assetsMinor).toBe(450_000); // value when acquired, not the later valuation
    expect(mid.receivablesMinor).toBe(40_000); // before the repayment of the 20th
    expect(mid.walletsMinor).toBe(1_000_000 - 250_000 - 300_000 - 40_000 + 100_000);

    const before = positions(s, '2026-11-04', { prices, valuations }).get('SAR')!;
    expect(before.goldMinor).toBe(0);
    expect(before.assetsMinor).toBe(0);
    expect(before.payablesMinor).toBe(0);
    expect(before.items.some((i) => i.kind === 'gold' || i.kind === 'asset')).toBe(false);
  });

  it('lists held gold with no price for the date as missing, never as zero value', () => {
    const sar = positions(s, '2026-11-10', { prices: [price(1, '2026-11-25', 26_000)] }).get(
      'SAR',
    )!;
    expect(sar.goldMinor).toBe(0);
    expect(sar.missing).toEqual([{ kind: 'gold', id: GOLD, reason: 'noPrice' }]);
    expect(sar.items.some((i) => i.id === GOLD)).toBe(false);
  });

  it('moves a wallet to the investment line only while it is tracked (ADR-031)', () => {
    expect(positions(s, '2026-11-10').get('USD')!.investmentWalletsMinor).toBe(0);
    expect(positions(s, '2026-11-10').get('USD')!.walletsMinor).toBe(230_000);
    expect(positions(s, '2026-11-15').get('USD')!.investmentWalletsMinor).toBe(200_000);
  });

  it('builds 12 month ends and today, oldest first', () => {
    const dates = monthEndDates('2026-12-23', 12);
    expect(dates).toHaveLength(13);
    expect(dates[0]).toBe('2025-12-31');
    expect(dates[1]).toBe('2026-01-31');
    expect(dates[2]).toBe('2026-02-28');
    expect(dates[11]).toBe('2026-11-30');
    expect(dates[12]).toBe('2026-12-23');
  });
});
