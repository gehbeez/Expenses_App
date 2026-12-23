// EP-043 core (Batch 13 PR C; ADR-023, ADR-031, owner 2026-12-21): gold holdings and investment
// wallets through the use cases, against SQLite. Trades move cash only as capital movements; no
// figure here is income or expense, and tracking a wallet posts nothing.
import { randomBytes } from 'node:crypto';
import type { Holding, Uuid, Wallet } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  addGoldPrice,
  buyGold,
  bytesSource,
  createBackup,
  createWallet,
  dashboard,
  deleteHolding,
  endInvestmentTracking,
  exportCsv,
  holdingIssueOf,
  holdingsView,
  investmentWalletsView,
  openBackup,
  resetData,
  restoreBackup,
  saveExchangeRate,
  sellGold,
  startInvestmentTracking,
  voidGoldTrade,
  walletOverview,
  type GoldBuyInput,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

const PASS = 'correct horse battery';
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

let n = 0x620000;
const key = () => uuid(n++);

async function setup(firstId = 0x621000) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId); // 2026-11-04, Riyadh
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '100000' },
    key(),
  );
  return { ...ctx, cash };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const balance = async (s: Setup, id: Uuid) =>
  [...(await walletOverview(s.active)).active, ...(await walletOverview(s.active)).archived].find(
    (w) => w.wallet.id === id,
  )!.balanceMinor;

const NEW = {
  name: 'Bracelet',
  form: 'jewellery' as const,
  purity: { kind: 'karat' as const, karat: 21 },
  currency: 'SAR' as const,
  note: '',
};

function buyInput(
  s: Setup,
  holding: Holding | null,
  over: Partial<GoldBuyInput> = {},
): GoldBuyInput {
  return {
    holding,
    newHolding: holding === null ? NEW : null,
    weight: '10',
    unit: 'g',
    walletId: s.cash.id,
    date: '2026-11-01',
    conversion: null,
    note: '',
    priceMinor: 250_000,
    makingChargesMinor: 0,
    taxMinor: 0,
    feesMinor: 0,
    ...over,
  };
}

async function firstBuy(s: Setup, over: Partial<GoldBuyInput> = {}): Promise<Holding> {
  const holdingId = key();
  await buyGold(
    s.deps,
    s.active,
    { holdingId, tradeId: key(), movementId: key() },
    buyInput(s, null, over),
    key(),
  );
  return (await s.active.session.holdings.get(holdingId))!;
}

const buyMore = async (s: Setup, h: Holding, over: Partial<GoldBuyInput>) =>
  buyGold(
    s.deps,
    s.active,
    { holdingId: h.id, tradeId: key(), movementId: key() },
    buyInput(s, h, over),
    key(),
  );

const sell = async (s: Setup, h: Holding, weight: string, grossMinor: number, date: string) =>
  sellGold(
    s.deps,
    s.active,
    { tradeId: key(), movementId: key() },
    {
      holding: h,
      weight,
      unit: 'g',
      walletId: s.cash.id,
      date,
      conversion: null,
      note: '',
      grossMinor,
      sellingCostsMinor: 0,
    },
    key(),
  );

const issue = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (error) {
    return holdingIssueOf(error);
  }
  throw new Error('accepted');
};

describe("EP-043: ADR-023's example through the use cases", () => {
  it('buys, sells and values at a manual price; no income or expense', async () => {
    const s = await setup();
    const h = await firstBuy(s);
    await buyMore(s, h, { weight: '5', priceMinor: 140_000, date: '2026-11-02' });
    await sell(s, h, '6', 180_000, '2026-11-03');
    await addGoldPrice(s.deps, s.active, key(), {
      form: 'jewellery',
      purity: { kind: 'karat', karat: 21 },
      unit: 'g',
      currency: 'SAR',
      priceMinor: 27_000,
      date: '2026-11-04',
      note: '',
    });
    const view = await holdingsView(s.active, '2026-11-04');
    const f = view.holdings[0]!;
    expect(f.grams).toBe('9');
    expect(f.pureGrams).toBe('7.875');
    expect(f.remainingCostMinor).toBe(234_000);
    expect(f.averageCostPerGramMinor).toBe(26_000);
    expect(f.realizedGainMinor).toBe(24_000);
    expect(f.valueMinor).toBe(243_000);
    expect(f.unrealizedGainMinor).toBe(9_000);
    expect(view.totals).toEqual([
      {
        currency: 'SAR',
        remainingCostMinor: 234_000,
        valueMinor: 243_000,
        unrealizedGainMinor: 9_000,
        realizedGainMinor: 24_000,
        unpriced: 0,
      },
    ]);
    expect(await balance(s, s.cash.id)).toBe(10_000_000 - 250_000 - 140_000 + 180_000);
    const month = (await dashboard(s.deps, s.active, { kind: 'month' }, 'SAR')).summary!;
    expect(month.incomeMinor).toBe(0);
    expect(month.expenseMinor).toBe(0);
  });

  it('shows no value without a matching price, and never a price of another purity', async () => {
    const s = await setup();
    await firstBuy(s);
    await addGoldPrice(s.deps, s.active, key(), {
      form: 'jewellery',
      purity: { kind: 'karat', karat: 22 },
      unit: 'g',
      currency: 'SAR',
      priceMinor: 27_000,
      date: '2026-11-04',
      note: '',
    });
    const view = await holdingsView(s.active, '2026-11-04');
    expect(view.holdings[0]!.valueMinor).toBeNull();
    expect(view.holdings[0]!.unrealizedGainMinor).toBeNull();
    expect(view.totals[0]!.unpriced).toBe(1);
  });
});

describe('cross-currency trades (Q4)', () => {
  it('keeps the wallet amount and stores the converted cost from a confirmed rate', async () => {
    const s = await setup();
    const usd = await createWallet(
      s.deps,
      s.active,
      { name: 'USD', type: 'bank', currency: 'USD', openingBalance: '1000' },
      key(),
    );
    expect(
      await issue(firstBuy(s, { walletId: usd.id, priceMinor: 70_000, conversion: null })),
    ).toBe('conversion');
    const h = await firstBuy(s, {
      walletId: usd.id,
      priceMinor: 70_000,
      conversion: { rate: '3.75', rateDate: '2026-11-01', convertedMinor: null },
    });
    const trade = (await s.active.session.holdings.listTrades())[0]!;
    expect(trade.amountMinor).toBe(70_000);
    expect(trade.conversion).toEqual({
      rate: '3.75',
      rateDate: '2026-11-01',
      convertedMinor: 262_500,
    });
    expect(h.currency).toBe('SAR');
    expect((await holdingsView(s.active, '2026-11-04')).holdings[0]!.remainingCostMinor).toBe(
      262_500,
    );
    expect(await balance(s, usd.id)).toBe(30_000);
    // A later rate never changes the stored cost.
    await saveExchangeRate(s.deps, s.active, { currency: 'USD', rate: '4' }, null);
    expect((await holdingsView(s.active, '2026-11-04')).holdings[0]!.remainingCostMinor).toBe(
      262_500,
    );
  });
});

describe('corrections, ordering and retries (Q3, section 8)', () => {
  it('refuses a sale above what is held and a void that would make a later sale too big', async () => {
    const s = await setup();
    const h = await firstBuy(s);
    expect(await issue(sell(s, h, '11', 1, '2026-11-03'))).toBe('oversold');
    await sell(s, h, '8', 200_000, '2026-11-03');
    const [buy] = await s.active.session.holdings.listTrades();
    expect(await issue(voidGoldTrade(s.deps, s.active, buy!, key()))).toBe('oversold');
  });

  it('voids a trade with its cash, keeps it, and recalculates', async () => {
    const s = await setup();
    const h = await firstBuy(s);
    const second = await buyMore(s, h, { weight: '5', priceMinor: 140_000, date: '2026-11-02' });
    await sell(s, h, '6', 180_000, '2026-11-03');
    await voidGoldTrade(s.deps, s.active, second, key());
    const f = (await holdingsView(s.active, '2026-11-04')).holdings[0]!;
    expect(f.remainingCostMinor).toBe(100_000);
    expect(f.voided.map((t) => t.id)).toEqual([second.id]);
    expect(await balance(s, s.cash.id)).toBe(10_000_000 - 250_000 + 180_000);
  });

  it('a repeated submission posts once', async () => {
    const s = await setup();
    const ids = { holdingId: key(), tradeId: key(), movementId: key() };
    const k = key();
    await buyGold(s.deps, s.active, ids, buyInput(s, null), k);
    await buyGold(s.deps, s.active, ids, buyInput(s, null), k);
    expect(await s.active.session.holdings.listTrades()).toHaveLength(1);
    expect(await balance(s, s.cash.id)).toBe(10_000_000 - 250_000);
  });

  it('a holding with live trades is not deleted; at zero weight it reads Sold', async () => {
    const s = await setup();
    const h = await firstBuy(s);
    expect(await issue(deleteHolding(s.deps, s.active, h, key()))).toBe('hasTrades');
    await sell(s, h, '10', 260_000, '2026-11-03');
    const f = (await holdingsView(s.active, '2026-11-04')).holdings[0]!;
    expect(f).toMatchObject({ sold: true, remainingCostMinor: 0, realizedGainMinor: 10_000 });
  });

  it('refuses a second holding of the same form, purity and currency', async () => {
    const s = await setup();
    await firstBuy(s);
    expect(await issue(firstBuy(s))).toBe('duplicate');
    // Another form is its own holding, never merged.
    await firstBuy(s, { newHolding: { ...NEW, form: 'bar' } });
    expect((await holdingsView(s.active, '2026-11-04')).holdings).toHaveLength(2);
  });
});

describe('investment wallets (Q1, Q2, Q5)', () => {
  async function trackedUsd(s: Setup): Promise<Wallet> {
    const usd = await createWallet(
      s.deps,
      s.active,
      { name: 'Broker', type: 'bank', currency: 'USD', openingBalance: '1000' },
      key(),
    );
    return startInvestmentTracking(s.deps, s.active, usd, {
      periodId: key(),
      openingCostMinor: null,
    });
  }

  const usdCash = async (s: Setup) =>
    (await walletOverview(s.active)).totals.find((t) => t.currency === 'USD')!;

  it('leaves Available cash and posts nothing; ending tracking keeps the period', async () => {
    const s = await setup();
    const usd = await createWallet(
      s.deps,
      s.active,
      { name: 'Broker', type: 'bank', currency: 'USD', openingBalance: '1000' },
      key(),
    );
    expect((await usdCash(s)).availableCashMinor).toBe(100_000);
    const entries = (await s.active.session.wallets.entries(usd.id)).length;
    const tracked = await startInvestmentTracking(s.deps, s.active, usd, {
      periodId: key(),
      openingCostMinor: null,
    });
    expect(await usdCash(s)).toMatchObject({ totalMinor: 100_000, availableCashMinor: 0 });
    expect((await s.active.session.wallets.entries(usd.id)).length).toBe(entries);
    expect(tracked.schemaVersion).toBe(3);
    const ended = await endInvestmentTracking(s.deps, s.active, tracked);
    expect((await usdCash(s)).availableCashMinor).toBe(100_000);
    const [view] = await investmentWalletsView(s.active);
    expect(view!.tracking).toBe(false);
    expect(view!.periods).toHaveLength(1);
    expect(view!.periods[0]).toMatchObject({ uncostedMinor: 100_000, openingCostMinor: null });
    expect(ended.investmentPeriods).toHaveLength(1);
  });

  it('only bank and other wallets, in another cost currency', async () => {
    const s = await setup();
    const usdCash = await createWallet(
      s.deps,
      s.active,
      { name: 'Dollars', type: 'cash', currency: 'USD', openingBalance: '0' },
      key(),
    );
    expect(
      await issue(
        startInvestmentTracking(s.deps, s.active, usdCash, {
          periodId: key(),
          openingCostMinor: null,
        }),
      ),
    ).toBe('walletType');
    const bank = await createWallet(
      s.deps,
      s.active,
      { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '0' },
      key(),
    );
    expect(
      await issue(
        startInvestmentTracking(s.deps, s.active, bank, {
          periodId: key(),
          openingCostMinor: null,
        }),
      ),
    ).toBe('costCurrency');
  });

  it('costs a purchase from the cost currency and values it at the user rate', async () => {
    const s = await setup();
    const usd = await trackedUsd(s);
    await s.active.session.transactions.recordTransfer(
      {
        transferId: key(),
        sourceWalletId: s.cash.id,
        destinationWalletId: usd.id,
        sourceAmountMinor: 375_000,
        destinationAmountMinor: 100_000,
        rate: '0.266667',
        note: null,
        fee: null,
        occurredAt: '2026-11-04T09:30:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
      key(),
    );
    let [view] = await investmentWalletsView(s.active);
    expect(view!.periods[0]).toMatchObject({
      costedMinor: 100_000,
      uncostedMinor: 100_000,
      costMinor: 375_000,
    });
    expect(view!.costedValueMinor).toBeNull();
    await saveExchangeRate(s.deps, s.active, { currency: 'USD', rate: '3.8' }, null);
    [view] = await investmentWalletsView(s.active);
    expect(view!.costedValueMinor).toBe(380_000);
    expect(view!.unrealizedGainMinor).toBe(5_000);
  });
});

describe('backup and CSV (format 13)', () => {
  it('a backup carries holdings, trades, prices and tracking periods', async () => {
    const a = await setup();
    expect(BACKUP_FORMAT).toBeGreaterThanOrEqual(13);
    const h = await firstBuy(a);
    await sell(a, h, '1', 26_000, '2026-11-03');
    await addGoldPrice(a.deps, a.active, key(), {
      form: 'jewellery',
      purity: { kind: 'karat', karat: 21 },
      unit: 'g',
      currency: 'SAR',
      priceMinor: 27_000,
      date: '2026-11-04',
      note: '',
    });
    const usd = await createWallet(
      a.deps,
      a.active,
      { name: 'Broker', type: 'bank', currency: 'USD', openingBalance: '10' },
      key(),
    );
    await startInvestmentTracking(a.deps, a.active, usd, {
      periodId: key(),
      openingCostMinor: 0,
    });
    const opened = await openBackup(
      bytesSource((await createBackup(a.deps, a.active, PASS, crypto)).parts),
      PASS,
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x623000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    const s = restored.session;
    expect(await s.holdings.list()).toEqual(await a.active.session.holdings.list());
    expect(await s.holdings.listTrades()).toEqual(await a.active.session.holdings.listTrades());
    expect(await s.holdings.listPrices()).toEqual(await a.active.session.holdings.listPrices());
    expect((await s.wallets.get(usd.id))!.investmentPeriods).toEqual(
      (await a.active.session.wallets.get(usd.id))!.investmentPeriods,
    );
    expect(await holdingsView(restored, '2026-11-04')).toEqual(
      await holdingsView(a.active, '2026-11-04'),
    );
  });

  it('names the holding on its movement rows; holdings themselves are not exported', async () => {
    const s = await setup();
    await firstBuy(s);
    const file = await exportCsv(s.deps, s.active);
    const [header, ...rows] = file.text.trim().split(/\r?\n/);
    const column = header!.split(',').indexOf('holding');
    expect(column).toBeGreaterThan(0);
    const movementRows = rows.filter((r) => r.includes('HOLDING_BUY'));
    expect(movementRows).toHaveLength(1);
    expect(movementRows[0]!.split(',')[column]).toBe('Bracelet');
  });
});

// Owner, 2026-12-21 (section 9): 1,000 trades against the EP-037 targets (save at most 500 ms
// p95, a screen's data at most 2 s p95). Run on its own: EP043_BENCH=1 pnpm --filter
// @expense-planner/application exec vitest run test/holdings.test.ts -t "1,000 trades".
// SQLite in memory on Node, not a phone.
describe.skipIf(process.env['EP043_BENCH'] !== '1')('EP-043: 1,000 trades', () => {
  it('saves a trade and reads S34 within the EP-037 targets', async () => {
    const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 0x624000, '2030-01-01T09:00:00.000Z');
    const cash = await createWallet(
      ctx.deps,
      ctx.active,
      { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '10000000' },
      key(),
    );
    const s = { ...ctx, cash };
    const broker = await createWallet(
      s.deps,
      s.active,
      { name: 'Broker', type: 'bank', currency: 'USD', openingBalance: '0' },
      key(),
    );
    await startInvestmentTracking(s.deps, s.active, broker, {
      periodId: key(),
      openingCostMinor: null,
    });
    const day = (i: number) =>
      new Date(Date.UTC(2027, 0, 1) + Math.floor(i / 2) * 86_400_000).toISOString().slice(0, 10);
    const h = await firstBuy(s, { date: day(0), weight: '2', priceMinor: 50_000 });
    const saves: number[] = [];
    for (let i = 1; i < 1000; i++) {
      const start = performance.now();
      if (i % 2 === 0) {
        await buyMore(s, h, { date: day(i), weight: '2', priceMinor: 50_000 + i });
      } else {
        await sell(s, h, '1', 26_000 + i, day(i));
      }
      saves.push(performance.now() - start);
    }
    for (let i = 0; i < 1000; i++) {
      await s.active.session.transactions.recordTransfer(
        {
          transferId: key(),
          sourceWalletId: i % 3 === 0 ? broker.id : cash.id,
          destinationWalletId: i % 3 === 0 ? cash.id : broker.id,
          sourceAmountMinor: i % 3 === 0 ? 1_000 : 3_750,
          destinationAmountMinor: i % 3 === 0 ? 3_800 : 1_000,
          rate: null,
          note: null,
          fee: null,
          occurredAt: `${day(i)}T10:00:00.000Z`,
          occurredTz: 'Asia/Riyadh',
          occurredLocalDate: day(i),
        },
        key(),
      );
    }
    const time = async (read: () => Promise<unknown>) => {
      const runs: number[] = [];
      for (let i = 0; i < 20; i++) {
        const start = performance.now();
        await read();
        runs.push(performance.now() - start);
      }
      runs.sort((a, b) => a - b);
      return { p50: runs[9]!, p95: runs[18]! };
    };
    const lastSaves = saves.slice(-100).sort((a, b) => a - b);
    const results = {
      tradeSaveAt1000: { p50: lastSaves[49]!, p95: lastSaves[94]! },
      holdingsView: await time(() => holdingsView(s.active, '2029-12-31')),
      investmentWalletsView: await time(() => investmentWalletsView(s.active)),
    };
    console.info(JSON.stringify(results));
    if (process.env['EP043_BENCH_OUT']) {
      const { writeFileSync } = await import('node:fs');
      writeFileSync(process.env['EP043_BENCH_OUT'], JSON.stringify(results, null, 2));
    }
    expect((await s.active.session.holdings.listTrades()).length).toBe(1000);
    expect(results.tradeSaveAt1000.p95).toBeLessThan(500);
    expect(results.holdingsView.p95).toBeLessThan(2000);
    expect(results.investmentWalletsView.p95).toBeLessThan(2000);
  }, 900_000);
});
