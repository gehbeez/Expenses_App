// EP-042 part 2 (ADR-029, Batch 13 PR A, F1 to F4): cost basis, depreciation, sales with selling
// costs, part sales, co-owners, damage records, linked income and costs, and a recurring rule's
// asset, against SQLite. Nothing here counts as income or expense, and nothing but a sale posts.
import type { Uuid } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_PERSON_FORM,
  addAssetCoOwner,
  addAssetOwnership,
  addPhotos,
  assetDetail,
  assetIssueOf,
  catchUpRecurring,
  changeReportSetting,
  createRecurringRule,
  createWallet,
  dashboard,
  deleteAsset,
  deleteAssetDamage,
  listPhotos,
  openAssetEditor,
  openTransactionEditor,
  saveAsset,
  saveAssetDamage,
  savePerson,
  saveTransaction,
  sellAsset,
  setRuleAsset,
  setTransactionAsset,
  undoAssetPartSale,
  walletOverview,
  type AssetForm,
  type AssetSaleForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x520000;
const key = () => uuid(n++);

async function setup(firstId = 0x521000) {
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

const balance = async (s: Setup) =>
  (await walletOverview(s.active)).active.find((w) => w.wallet.id === s.cash.id)!.balanceMinor;
const entryCount = async (s: Setup) => (await s.active.session.wallets.entries(s.cash.id)).length;
const detail = async (s: Setup, id: Uuid) => (await assetDetail(s.active, id, '2026-11-04'))!;
const month = async (s: Setup) =>
  (await dashboard(s.deps, s.active, { kind: 'month' }, 'SAR')).summary!;

async function addAsset(s: Setup, changes: Partial<AssetForm> = {}): Promise<Uuid> {
  const editor = await openAssetEditor(s.deps, s.active, null);
  const asset = await saveAsset(
    s.deps,
    s.active,
    editor,
    {
      ...editor.form,
      name: 'Flat',
      kind: 'property',
      value: '400000',
      date: '2026-10-01',
      walletId: s.cash.id,
      paid: '80000',
      ...changes,
    },
    key(),
  );
  return asset.id;
}

const saleForm = (s: Setup, changes: Partial<AssetSaleForm> = {}): AssetSaleForm => ({
  portion: 'part',
  percentSold: '25',
  walletId: s.cash.id,
  gross: '30000',
  sellingCosts: '1000',
  date: '2026-11-02',
  note: '',
  ...changes,
});

async function sell(
  s: Setup,
  id: Uuid,
  changes: Partial<AssetSaleForm> = {},
  k = key(),
  ids = { movementId: key(), saleId: key() },
) {
  const d = await detail(s, id);
  const rows = await s.active.session.assets.listOwnership();
  return sellAsset(s.deps, s.active, d.asset, rows, d.saleWallets, ids, saleForm(s, changes), k);
}

async function issueOf(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
    return null;
  } catch (error) {
    return assetIssueOf(error);
  }
}

describe('EP-042 part 2: cost basis and depreciation (F1, F3)', () => {
  it('an asset already owned keeps a known, zero or unknown cost, and posts nothing', async () => {
    const s = await setup();
    const before = await entryCount(s);
    const inherited = await addAsset(s, { acquisition: 'owned', historicalCost: '0' });
    const unknown = await addAsset(s, { name: 'Land', acquisition: 'owned', historicalCost: '' });
    const known = await addAsset(s, { name: 'Shop', acquisition: 'owned', historicalCost: '1500' });
    expect(await entryCount(s)).toBe(before);
    expect((await detail(s, inherited)).figures.costBasis).toEqual({ known: true, costMinor: 0 });
    expect((await detail(s, unknown)).figures.costBasis).toEqual({ known: false });
    expect((await detail(s, unknown)).figures.unrealizedGainMinor).toBeNull();
    expect((await detail(s, known)).figures.costBasis).toEqual({ known: true, costMinor: 150000 });
  });

  it('depreciation and a later valuation are both shown and never post', async () => {
    const s = await setup();
    const id = await addAsset(s, {
      depreciate: true,
      depreciationStart: '2026-10-01',
      lifeYears: '1',
      residual: '40000',
      totalCost: '800',
    });
    const d = await detail(s, id);
    expect(d.asset.totalCostMinor).toBe(80000);
    // One whole month of twelve: (40,000,000 − 4,000,000) / 12 = 3,000,000.
    expect(d.figures).toMatchObject({
      valuedBy: 'depreciation',
      depreciatedValueMinor: 37000000,
      depreciationMinor: 3000000,
    });
    const before = await entryCount(s);
    const editor = await openAssetEditor(s.deps, s.active, id);
    // A lower value and a lower residual in one save: the residual stays within the value.
    await saveAsset(
      s.deps,
      s.active,
      editor,
      { ...editor.form, value: '30000', residual: '3000' },
      key(),
    );
    expect(await entryCount(s)).toBe(before);
    const again = await openAssetEditor(s.deps, s.active, id);
    expect(
      await issueOf(
        saveAsset(s.deps, s.active, again, { ...again.form, residual: '30001' }, key()),
      ),
    ).toBe('residual');
  });
});

describe('EP-042 part 2: sales (F2)', () => {
  it('a part sale posts the net, allocates cost by share and is never income', async () => {
    const s = await setup();
    const id = await addAsset(s);
    const start = await balance(s);
    const income = (await month(s)).incomeMinor;
    // A retry of the same form (as opened: its asset, key and ids) posts once.
    const opened = await detail(s, id);
    const rows = await s.active.session.assets.listOwnership();
    const ids = { movementId: key(), saleId: key() };
    const k = key();
    const send = () =>
      sellAsset(s.deps, s.active, opened.asset, rows, opened.saleWallets, ids, saleForm(s), k);
    await send();
    await send();
    expect((await balance(s)) - start).toBe(2900000);
    expect((await month(s)).incomeMinor).toBe(income);
    const d = await detail(s, id);
    expect(d.figures.basisPoints).toBe(7500);
    expect(d.figures.partSales[0]).toMatchObject({ costRemovedMinor: 2000000, gainMinor: 900000 });
    expect(d.figures.remainingCostMinor).toBe(6000000);
  });

  it('refuses selling the whole share as a part, costs above the price, and early dates', async () => {
    const s = await setup();
    const id = await addAsset(s, { ownership: '50' });
    expect(await issueOf(sell(s, id, { percentSold: '50' }))).toBe('soldTooMuch');
    expect(await issueOf(sell(s, id, { sellingCosts: '30000' }))).toBe('sellingCosts');
    expect(await issueOf(sell(s, id, { date: '2026-09-30' }))).toBe('beforeAcquired');
    await sell(s, id, { percentSold: '10' });
    expect(await issueOf(sell(s, id, { percentSold: '10', date: '2026-11-01' }))).toBe(
      'beforePartSale',
    );
  });

  it('a full sale with selling costs records them; undo restores the part sold', async () => {
    const s = await setup();
    const id = await addAsset(s);
    const sold = await sell(s, id);
    const start = await balance(s);
    await undoAssetPartSale(s.deps, s.active, sold, sold.partSales![0]!.id, key());
    expect((await balance(s)) - start).toBe(-2900000);
    expect((await detail(s, id)).figures.basisPoints).toBe(10000);
    await sell(s, id, { portion: 'all', gross: '100000', sellingCosts: '2000' });
    const d = await detail(s, id);
    expect(d.asset.disposal).toMatchObject({
      proceedsMinor: 9800000,
      grossMinor: 10000000,
      sellingCostsMinor: 200000,
    });
    expect(d.figures.gainMinor).toBe(9800000 - 8000000);
  });

  it('a full sale with no selling costs stays a part 1 sale', async () => {
    const s = await setup();
    const id = await addAsset(s);
    await sell(s, id, { portion: 'all', gross: '90000', sellingCosts: '' });
    const d = await detail(s, id);
    expect(d.asset.schemaVersion).toBe(1);
    expect(d.asset.disposal?.proceedsMinor).toBe(9000000);
  });
});

describe('EP-042 part 2: co-owners, damage and linked records', () => {
  it('co-owners never take the shares above 100%, and post nothing', async () => {
    const s = await setup();
    const id = await addAsset(s, { ownership: '60' });
    const sara = await savePerson(
      s.deps,
      s.active,
      { id: key(), version: null },
      { ...EMPTY_PERSON_FORM, name: 'Sara', group: 'family' },
    );
    const before = await entryCount(s);
    const asset = (await detail(s, id)).asset;
    const co = (percent: string, date = '2026-10-02') =>
      addAssetCoOwner(s.deps, s.active, asset, key(), {
        personId: sara.id,
        date,
        percent,
        note: '',
      });
    expect(await issueOf(co('41'))).toBe('overAllocated');
    await co('40');
    expect(await entryCount(s)).toBe(before);
    // Raising your own share later would pass 100% with Sara's 40%.
    expect(
      await issueOf(
        addAssetOwnership(s.deps, s.active, asset, key(), {
          date: '2026-10-03',
          amount: '70',
          note: '',
        }),
      ),
    ).toBe('overAllocated');
    await co('0', '2026-10-03');
    const d = await detail(s, id);
    expect(d.coOwners).toEqual([]);
    expect(d.coOwnerRows.map((r) => r.row.basisPoints)).toEqual([0, 4000]);
  });

  it('the person marked "This is me" is never offered or accepted as a co-owner', async () => {
    const s = await setup(0x525000);
    const id = await addAsset(s, { ownership: '60' });
    const me = await savePerson(
      s.deps,
      s.active,
      { id: key(), version: null },
      { ...EMPTY_PERSON_FORM, name: 'Omar', group: 'family' },
    );
    await s.active.session.household.setSelf(me.id);
    const d = await detail(s, id);
    expect(d.coOwnerChoices.map((c) => c.name)).toEqual([]);
    expect(
      await issueOf(
        addAssetCoOwner(s.deps, s.active, d.asset, key(), {
          personId: me.id,
          date: '2026-10-02',
          percent: '40',
          note: '',
        }),
      ),
    ).toBe('person');
  });

  it('damage records post nothing and change no valuation', async () => {
    const s = await setup();
    const id = await addAsset(s);
    const before = await entryCount(s);
    const value = (await detail(s, id)).figures.valueMinor;
    const asset = (await detail(s, id)).asset;
    const form = { date: '2026-11-01', description: 'Water leak', note: 'Kitchen' };
    const eventId = key();
    const saved = await saveAssetDamage(s.deps, s.active, asset, eventId, null, form);
    expect(
      await issueOf(
        saveAssetDamage(s.deps, s.active, asset, key(), null, { ...form, description: ' ' }),
      ),
    ).toBe('description');
    const d = await detail(s, id);
    expect(d.damage.map((e) => e.description)).toEqual(['Water leak']);
    expect(d.figures.valueMinor).toBe(value);
    expect(await entryCount(s)).toBe(before);
    await deleteAssetDamage(s.deps, s.active, saved);
    expect((await detail(s, id)).damage).toEqual([]);
  });

  it('linked income and costs are totalled per currency, net of refunds, apart from cash', async () => {
    const s = await setup();
    const id = await addAsset(s);
    const categories = await s.active.session.categories.list();
    const salary = categories.find((c) => c.seedKey === 'salary')!;
    const rent = categories.find((c) => c.seedKey === 'housing_rent')!;
    const record = async (kind: 'income' | 'expense', amount: string, categoryId: string) => {
      const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
      const t = await saveTransaction(
        s.deps,
        s.active,
        editor,
        { ...editor.form, type: kind, walletId: s.cash.id, amount, categoryId },
        key(),
      );
      await setTransactionAsset(s.deps, s.active, t.id, id);
      return t;
    };
    await record('income', '5000', salary.id);
    await record('expense', '1200', rent.id);
    const d = await detail(s, id);
    expect(d.operating).toEqual([
      { currency: 'SAR', incomeMinor: 500000, expensesMinor: 120000, netMinor: 380000 },
    ]);
    // The acquisition cash and the value stay apart from the operating lines.
    expect(d.figures.paidMinor).toBe(8000000);
  });

  it("a recurring rule's asset links the transactions it generates, and posts nothing more", async () => {
    const s = await setup();
    const id = await addAsset(s);
    const rent = (await s.active.session.categories.list()).find(
      (c) => c.seedKey === 'housing_rent',
    )!;
    const rule = await createRecurringRule(s.deps, s.active, {
      title: 'Insurance',
      postingMode: 'automatic',
      defaults: {
        type: 'expense',
        amountMinor: 10000,
        walletId: s.cash.id,
        destinationWalletId: null,
        destinationAmountMinor: null,
        categoryId: rent.id,
        priority: null,
        note: null,
        excludeFromBalance: false,
        feeMinor: null,
      },
      schedule: {
        frequency: 'daily',
        interval: 1,
        weekdays: [],
        dayOfMonth: null,
        month: null,
        anchorDate: '2026-11-03',
        localTime: '09:00',
        end: { kind: 'none' },
      },
    });
    await setRuleAsset(s.deps, s.active, rule.id, id);
    const before = await entryCount(s);
    await catchUpRecurring(s.deps, s.active);
    await catchUpRecurring(s.deps, s.active);
    const d = await detail(s, id);
    expect(d.linked).toHaveLength(2);
    expect(await entryCount(s)).toBe(before + 2);
    expect(d.operating[0]?.expensesMinor).toBe(20000);
  });
});

describe('EP-042 part 2: photos and the period of linked records', () => {
  it('an asset and its damage records take photos, which go when the asset is deleted', async () => {
    const s = await setup(0x523000);
    const id = await addAsset(s, { acquisition: 'owned', historicalCost: '' });
    const asset = (await detail(s, id)).asset;
    const event = await saveAssetDamage(s.deps, s.active, asset, key(), null, {
      date: '2026-11-01',
      description: 'Dent',
      note: '',
    });
    const photo = {
      full: new Uint8Array([1, 2, 3]),
      thumb: new Uint8Array([1]),
      width: 1,
      height: 1,
    };
    const [onAsset] = await addPhotos(s.deps, s.active, { kind: 'asset', id }, [photo]);
    await addPhotos(s.deps, s.active, { kind: 'assetEvent', id: event.id }, [photo]);
    expect(onAsset?.schemaVersion).toBe(2);
    expect(await listPhotos(s.active, id)).toHaveLength(1);
    await deleteAsset(s.deps, s.active, (await detail(s, id)).asset, key());
    expect(await listPhotos(s.active, id)).toEqual([]);
    expect(await listPhotos(s.active, event.id)).toEqual([]);
    expect(await s.active.session.assets.listEvents()).toEqual([]);
  });

  it('the income and costs card counts a period, refunds in their own month', async () => {
    const s = await setup(0x524000);
    const id = await addAsset(s);
    const rent = (await s.active.session.categories.list()).find(
      (c) => c.seedKey === 'housing_rent',
    )!;
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    const t = await saveTransaction(
      s.deps,
      s.active,
      editor,
      { ...editor.form, walletId: s.cash.id, amount: '100', categoryId: rent.id },
      key(),
    );
    await setTransactionAsset(s.deps, s.active, t.id, id);
    const november = { from: '2026-11-01', to: '2026-11-30' };
    const october = { from: '2026-10-01', to: '2026-10-31' };
    const inPeriod = async (period: typeof november) =>
      (await assetDetail(s.active, id, '2026-11-04', period))!.operating;
    expect((await inPeriod(november))[0]?.expensesMinor).toBe(10000);
    expect(await inPeriod(october)).toEqual([]);
  });

  it('the income and costs card follows the reporting rule, as S03 and S23 do', async () => {
    const s = await setup(0x525000);
    const id = await addAsset(s);
    const rent = (await s.active.session.categories.list()).find(
      (c) => c.seedKey === 'housing_rent',
    )!;
    const record = async (amount: string, excludeFromBalance: boolean) => {
      const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
      const t = await saveTransaction(
        s.deps,
        s.active,
        editor,
        {
          ...editor.form,
          walletId: s.cash.id,
          amount,
          categoryId: rent.id,
          excludeFromBalance,
        },
        key(),
      );
      await setTransactionAsset(s.deps, s.active, t.id, id);
    };
    await record('100', false);
    await record('30', true);
    // Balance-excluded entries count by default (DECISIONS.md, 2026-11-03).
    expect((await detail(s, id)).operating[0]?.expensesMinor).toBe(13000);
    await changeReportSetting(s.deps, s.active, { includeBalanceExcluded: false });
    const d = await detail(s, id);
    // Still listed, no longer counted.
    expect(d.linked).toHaveLength(2);
    expect(d.operating[0]?.expensesMinor).toBe(10000);
  });
});
