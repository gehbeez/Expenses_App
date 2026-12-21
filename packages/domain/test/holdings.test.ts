// EP-043 core (Batch 13 PR C): gold holdings (ADR-023, ADR-031; owner 2026-12-21, sections 6 to 8).
import { describe, expect, it } from 'vitest';
import type { HoldingPrice, HoldingTrade, LedgerCommand } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  cashFlow,
  emptyLedger,
  enteredToGrams,
  gramsToUnits,
  holdingPosition,
  isOversold,
  normalizeFineness,
  priceFor,
  pureUnits,
  samePurity,
  unitsToGrams,
  valueAtPrice,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import {
  ISSUED_AT,
  OWNER,
  DEVICE,
  command,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const CASH = uuid(1);
const USD = uuid(3);
const GOLD = uuid(0x800);
const ids = sequentialIds(0x300000);

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return result.state;
}

function rejection(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  return result.outcome.message;
}

const on = (day: number, hour = 9) => {
  const d = `2026-11-${String(day).padStart(2, '0')}`;
  return {
    occurredAt: `${d}T${String(hour).padStart(2, '0')}:00:00.000Z`,
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: d,
  };
};

const NEW_HOLDING = {
  name: '21K bracelet',
  form: 'jewellery' as const,
  purity: { kind: 'karat' as const, karat: 21 },
  currency: 'SAR' as const,
  note: null,
};

let n = 0x900;
const buy = (
  grams: string,
  priceMinor: number,
  day: number,
  extra: {
    create?: boolean;
    makingChargesMinor?: number;
    taxMinor?: number;
    feesMinor?: number;
    walletId?: string;
    conversion?: { rate: string | null; rateDate: string; convertedMinor: number } | null;
    tradeId?: string;
    key?: string;
    hour?: number;
  } = {},
) => {
  const making = extra.makingChargesMinor ?? 0;
  const tax = extra.taxMinor ?? 0;
  const fees = extra.feesMinor ?? 0;
  return command(
    'holding.buy',
    {
      holdingId: GOLD,
      tradeId: extra.tradeId ?? uuid(n++),
      grams,
      enteredWeight: grams,
      enteredUnit: 'g',
      cash: {
        walletId: extra.walletId ?? CASH,
        movementId: uuid(n++),
        amountMinor: priceMinor + making + tax + fees,
      },
      conversion: extra.conversion ?? null,
      note: null,
      holding: extra.create ? NEW_HOLDING : null,
      purchase: { priceMinor, makingChargesMinor: making, taxMinor: tax, feesMinor: fees },
      ...on(day, extra.hour),
    },
    extra.key === undefined ? {} : { key: extra.key },
  );
};

const sell = (
  grams: string,
  grossMinor: number,
  day: number,
  extra: { sellingCostsMinor?: number; tradeId?: string; hour?: number } = {},
) => {
  const costs = extra.sellingCostsMinor ?? 0;
  return command('holding.sell', {
    holdingId: GOLD,
    tradeId: extra.tradeId ?? uuid(n++),
    grams,
    enteredWeight: grams,
    enteredUnit: 'g',
    cash: { walletId: CASH, movementId: uuid(n++), amountMinor: grossMinor - costs },
    conversion: null,
    note: null,
    sale: { grossMinor, sellingCostsMinor: costs },
    ...on(day, extra.hour),
  });
};

const start = (): LedgerState =>
  apply(emptyLedger([wallet(1, 'SAR'), wallet(3, 'USD')]), opening(1, 1_000_000));

const position = (s: LedgerState) => {
  const p = holdingPosition([...s.holdingTrades.values()]);
  if (isOversold(p)) throw new Error('oversold');
  return p;
};

describe('weights and purity (ADR-031)', () => {
  it('keeps grams exact to 0.0000001 g and converts units once, at entry', () => {
    expect(gramsToUnits('10')).toBe(100_000_000n);
    expect(unitsToGrams(15n)).toBe('0.0000015');
    expect(enteredToGrams('1', 'ozt')).toBe('31.1034768');
    expect(enteredToGrams('1', 'tola')).toBe('11.6638038');
    expect(enteredToGrams('0.5', 'kg')).toBe('500');
    // 1/3 ozt rounds once, half away from zero, to the unit.
    expect(enteredToGrams('0.3333333', 'ozt')).toBe('10.3678246');
    expect(enteredToGrams('0', 'g')).toBeNull();
  });

  it('normalizes equal finenesses but never equates a karat with a fineness', () => {
    expect(normalizeFineness('999.90')).toBe('999.9');
    expect(normalizeFineness('0999')).toBe('999');
    expect(
      samePurity({ kind: 'fineness', fineness: '999.9' }, { kind: 'fineness', fineness: '999.9' }),
    ).toBe(true);
    expect(samePurity({ kind: 'karat', karat: 24 }, { kind: 'fineness', fineness: '999' })).toBe(
      false,
    );
  });

  it('works out pure content from karat and fineness', () => {
    expect(pureUnits(gramsToUnits('24'), { kind: 'karat', karat: 18 })).toBe(gramsToUnits('18'));
    expect(pureUnits(gramsToUnits('10'), { kind: 'fineness', fineness: '999.9' })).toBe(
      gramsToUnits('9.999'),
    );
  });
});

describe("ADR-023's worked examples, exactly", () => {
  it('buy 10 g for 2,500, buy 5 g for 1,400, sell 6 g for 1,800', () => {
    let s = start();
    s = apply(s, buy('10', 250_000, 1, { create: true }));
    s = apply(s, buy('5', 140_000, 2));
    s = apply(s, sell('6', 180_000, 3));
    const p = position(s);
    const sale = p.lines[2]!;
    expect(sale.costRemovedMinor).toBe(156_000);
    expect(sale.realizedGainMinor).toBe(24_000);
    expect(p.remainingCostMinor).toBe(234_000);
    expect(unitsToGrams(p.heldUnits)).toBe('9');
    // Valued at 270 a gram: 2,430, an unrealized gain of 90.
    const value = valueAtPrice(p.heldUnits, { unit: 'g', priceMinor: 27_000 });
    expect(value).toBe(243_000);
    expect(value - p.remainingCostMinor).toBe(9_000);
    // Cash: 10,000 − 2,500 − 1,400 + 1,800. Trades are capital, never income or expense.
    expect(walletBalance(s.entries, CASH)).toBe(1_000_000 - 250_000 - 140_000 + 180_000);
    expect(s.transactions.size).toBe(0);
    const flow = cashFlow({
      entries: s.entries,
      walletIds: new Set([CASH]),
      currency: 'SAR',
      period: { from: '2026-11-01', to: '2026-11-30' },
    });
    expect(flow.classes.capitalInvestment).toBe(-250_000 - 140_000 + 180_000);
    expect(flow.classes.operating).toBe(0);
  });

  it('a USD 700 purchase at 3.75 costs SAR 2,625; the wallet keeps its USD amount', () => {
    let s = apply(start(), opening(3, 100_000));
    s = apply(
      s,
      buy('10', 70_000, 1, {
        create: true,
        walletId: USD,
        conversion: { rate: '3.75', rateDate: '2026-11-01', convertedMinor: 262_500 },
      }),
    );
    const trade = [...s.holdingTrades.values()][0]!;
    expect(trade.amountMinor).toBe(70_000);
    expect(trade.conversion).toEqual({
      rate: '3.75',
      rateDate: '2026-11-01',
      convertedMinor: 262_500,
    });
    expect(position(s).remainingCostMinor).toBe(262_500);
    expect(walletBalance(s.entries, USD)).toBe(30_000);
  });
});

describe('purchase charges and selling costs (owner, section 6)', () => {
  it('counts making charges, tax and fees once in the cost, and deducts selling costs', () => {
    let s = start();
    s = apply(
      s,
      buy('10', 250_000, 1, {
        create: true,
        makingChargesMinor: 5_000,
        taxMinor: 3_750,
        feesMinor: 250,
      }),
    );
    expect(position(s).remainingCostMinor).toBe(259_000);
    expect(walletBalance(s.entries, CASH)).toBe(1_000_000 - 259_000);
    s = apply(s, sell('10', 300_000, 2, { sellingCostsMinor: 2_000 }));
    const p = position(s);
    // The last sale clears all cost; the gain is net proceeds less cost.
    expect(p.remainingCostMinor).toBe(0);
    expect(p.heldUnits).toBe(0n);
    expect(p.realizedGainMinor).toBe(298_000 - 259_000);
    expect(walletBalance(s.entries, CASH)).toBe(1_000_000 - 259_000 + 298_000);
  });

  it('removes cost at the average, half away from zero, and the last sale takes the rest', () => {
    let s = start();
    s = apply(s, buy('3', 100_000, 1, { create: true }));
    s = apply(s, sell('1', 40_000, 2));
    s = apply(s, sell('1', 40_000, 3));
    let p = position(s);
    expect(p.lines[1]!.costRemovedMinor).toBe(33_333);
    expect(p.lines[2]!.costRemovedMinor).toBe(33_334);
    s = apply(s, sell('1', 40_000, 4));
    p = position(s);
    expect(p.lines[3]!.costRemovedMinor).toBe(33_333);
    expect(p.remainingCostMinor).toBe(0);
    // No rounding drift: total cost removed equals total cost.
    expect(p.lines.slice(1).reduce((t, l) => t + l.costRemovedMinor!, 0)).toBe(100_000);
  });
});

describe('ledger rules for holdings', () => {
  it('refuses a sale above what is held, on its date', () => {
    let s = apply(start(), buy('5', 100_000, 2, { create: true }));
    expect(rejection(s, sell('6', 1, 3))).toBe('holding:oversold');
    // Dated before the purchase, nothing is held yet.
    expect(rejection(s, sell('1', 1, 1))).toBe('holding:oversold');
    s = apply(s, sell('5', 1, 3));
    expect(position(s).heldUnits).toBe(0n);
  });

  it('orders trades on the same date by time, then by recording', () => {
    let s = apply(start(), buy('5', 100_000, 2, { create: true, hour: 8 }));
    // A sale at 07:00 on the same day comes before the 08:00 purchase.
    expect(rejection(s, sell('1', 1, 2, { hour: 7 }))).toBe('holding:oversold');
    s = apply(s, sell('1', 1, 2, { hour: 10 }));
    expect(unitsToGrams(position(s).heldUnits)).toBe('4');
  });

  it('refuses a void that would leave a later sale above what was held (Q3)', () => {
    let s = start();
    const first = uuid(0xa01);
    s = apply(s, buy('5', 100_000, 1, { create: true, tradeId: first }));
    s = apply(s, buy('5', 100_000, 2));
    s = apply(s, sell('8', 200_000, 3));
    const trade = s.holdingTrades.get(first)!;
    expect(
      rejection(
        s,
        command(
          'holding.voidTrade',
          { holdingId: GOLD, tradeId: first },
          { expectedVersion: trade.version },
        ),
      ),
    ).toBe('holding:oversold');
  });

  it('voids a trade with its cash, keeps it, and recalculates later cost', () => {
    let s = start();
    const second = uuid(0xa02);
    s = apply(s, buy('10', 250_000, 1, { create: true }));
    s = apply(s, buy('5', 140_000, 2, { tradeId: second }));
    s = apply(s, sell('6', 180_000, 3));
    s = apply(
      s,
      command(
        'holding.voidTrade',
        { holdingId: GOLD, tradeId: second },
        { expectedVersion: s.holdingTrades.get(second)!.version },
      ),
    );
    const voided = s.holdingTrades.get(second)!;
    expect(voided.status).toBe('void');
    const p = position(s);
    // Average is now 250 a gram: 6 g removes 1,500, leaving 1,000 for 4 g.
    expect(p.lines[1]!.costRemovedMinor).toBe(150_000);
    expect(p.remainingCostMinor).toBe(100_000);
    expect(walletBalance(s.entries, CASH)).toBe(1_000_000 - 250_000 + 180_000);
  });

  it('a holding with live trades cannot be deleted; once all are voided it can', () => {
    let s = start();
    const only = uuid(0xa03);
    s = apply(s, buy('1', 30_000, 1, { create: true, tradeId: only }));
    const h = s.holdings.get(GOLD)!;
    expect(
      rejection(s, command('holding.void', { holdingId: GOLD }, { expectedVersion: h.version })),
    ).toBe('holding:hasTrades');
    s = apply(
      s,
      command('holding.voidTrade', { holdingId: GOLD, tradeId: only }, { expectedVersion: 0 }),
    );
    s = apply(s, command('holding.void', { holdingId: GOLD }, { expectedVersion: h.version }));
    expect(s.holdings.get(GOLD)!.status).toBe('void');
  });

  it('refuses a second live holding of the same form, purity and currency', () => {
    const s = apply(start(), buy('1', 30_000, 1, { create: true }));
    const again = command('holding.buy', {
      ...buy('1', 30_000, 2, { create: true }).payload,
      holdingId: uuid(0x801),
    });
    expect(rejection(s, again)).toBe('holding:duplicate');
  });

  it('needs a conversion exactly when the wallet is in another currency (Q4)', () => {
    const s = apply(start(), opening(3, 100_000));
    expect(rejection(s, buy('1', 10_000, 1, { create: true, walletId: USD }))).toBe(
      'holding:conversion',
    );
    expect(
      rejection(
        s,
        buy('1', 10_000, 1, {
          create: true,
          conversion: { rate: '1', rateDate: '2026-11-01', convertedMinor: 10_000 },
        }),
      ),
    ).toBe('holding:conversion');
  });

  it('a retry of the same purchase posts nothing more; a reused key is refused (EP-115)', () => {
    let s = start();
    const key = uuid(0xb01);
    const first = buy('1', 30_000, 1, { create: true, key });
    s = apply(s, first);
    const again = applyLedgerCommand(s, first, ids);
    expect(again.outcome.ok).toBe(true);
    expect(again.state.entries.length).toBe(s.entries.length);
    const other = buy('2', 30_000, 1, { key });
    expect(applyLedgerCommand(s, other, ids).outcome.ok).toBe(false);
  });

  it("a holding's movement changes only through the holding commands", () => {
    const s = apply(start(), buy('1', 30_000, 1, { create: true }));
    const trade = [...s.holdingTrades.values()][0]!;
    const m = s.movements.get(trade.movementId)!;
    expect(
      rejection(s, command('movement.void', { movementId: m.id }, { expectedVersion: m.version })),
    ).toBe('holding:movementProtected');
  });
});

describe('prices (owner, section 7)', () => {
  let nextPrice = 0xc00;
  const price = (over: Partial<HoldingPrice>): HoldingPrice => ({
    id: uuid(nextPrice++),
    ownerId: OWNER,
    createdAt: ISSUED_AT,
    updatedAt: ISSUED_AT,
    schemaVersion: 1,
    version: 0,
    deletedAt: null,
    deviceId: DEVICE,
    kind: 'gold',
    form: 'jewellery',
    purity: { kind: 'karat', karat: 21 },
    unit: 'g',
    currency: 'SAR',
    priceMinor: 27_000,
    date: '2026-11-10',
    note: null,
    ...over,
  });
  const holding = {
    form: 'jewellery' as const,
    purity: { kind: 'karat' as const, karat: 21 },
    currency: 'SAR',
  };

  it('uses the latest price on or before the date, never a later one', () => {
    const early = price({ date: '2026-11-05', priceMinor: 26_000 });
    const late = price({ date: '2026-11-20', priceMinor: 28_000 });
    expect(priceFor(holding, [early, late], '2026-11-10')).toBe(early);
    expect(priceFor(holding, [early, late], '2026-11-20')).toBe(late);
    expect(priceFor(holding, [early, late], '2026-11-01')).toBeNull();
  });

  it('never substitutes another purity, form or currency', () => {
    const others = [
      price({ purity: { kind: 'karat', karat: 22 } }),
      price({ form: 'bar' }),
      price({ currency: 'USD' }),
      price({ deletedAt: ISSUED_AT }),
    ];
    expect(priceFor(holding, others, '2026-12-01')).toBeNull();
  });

  it('values per unit exactly, with an ounce price applied to grams', () => {
    // 31.1034768 g at 9,000.00 an ounce is 9,000.00.
    expect(valueAtPrice(gramsToUnits('31.1034768'), { unit: 'ozt', priceMinor: 900_000 })).toBe(
      900_000,
    );
  });
});

describe('positions from trades', () => {
  it('keeps the original trade amounts and computes the same on every device', () => {
    const base = (
      id: number,
      side: 'buy' | 'sell',
      grams: string,
      amountMinor: number,
      day: number,
    ) =>
      ({
        id: uuid(id),
        side,
        grams,
        amountMinor,
        conversion: null,
        status: 'posted',
        deletedAt: null,
        ...on(day),
        createdAt: ISSUED_AT,
      }) as unknown as HoldingTrade;
    const trades = [
      base(3, 'sell', '6', 180_000, 3),
      base(1, 'buy', '10', 250_000, 1),
      base(2, 'buy', '5', 140_000, 2),
    ];
    const a = holdingPosition(trades);
    const b = holdingPosition([...trades].reverse());
    expect(a).toEqual(b);
  });
});
