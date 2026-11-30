// EP-048 (ADR-022): S04 saves a split, S05 and S03 show it, edits follow ADR-020, reports count its
// lines, a refund is spread (D3), and CSV keeps it (D7).
import { HistoryFilterSchema } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  budgetMonth,
  createCategory,
  createWallet,
  entryDetail,
  CSV_COLUMNS,
  exportCsv,
  xlsxSheetOf,
  isSplitForm,
  openBudgetEditor,
  openTransactionEditor,
  planImport,
  applyImport,
  saveBudget,
  saveTransaction,
  splitRemainderMinor,
  statisticsView,
  transactionFormError,
  transactionHistory,
  withSplit,
  type EntryRef,
  type TransactionForm,
} from '../src/index.ts';
import { splitFromText, splitToText } from '../src/splitText.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x48000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile(); // 2026-11-04 09:00 UTC, Riyadh
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (seed: string) => {
    const found = editor.categories.expense.find((o) => o.category.seedKey === seed);
    if (!found) throw new Error(`no category ${seed}`);
    return found.category.id;
  };
  return {
    ...ctx,
    cash,
    groceries: seeded('groceries'),
    household: seeded('housing'),
    dining: seeded('dining'),
  };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const line = (categoryId: string, amount: string, note = '') => ({ categoryId, amount, note });

async function saveSplit(
  s: Setup,
  split: TransactionForm['split'],
  amount = '42',
): Promise<EntryRef> {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
  return saveTransaction(
    s.deps,
    s.active,
    editor,
    { ...editor.form, amount, walletId: s.cash.id, split },
    key(),
  );
}

async function edit(s: Setup, ref: EntryRef, changes: Partial<TransactionForm>) {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
  return saveTransaction(s.deps, s.active, editor, { ...editor.form, ...changes }, key());
}

const transactionOf = async (s: Setup, ref: EntryRef) => {
  const d = await entryDetail(s.active, ref);
  if (d.type !== 'transaction') throw new Error('not a transaction');
  return d;
};

describe('S04 split (EP-048)', () => {
  it('saves lines that add up, and S05 shows them in order', async () => {
    const s = await setup();
    const ref = await saveSplit(s, [line(s.groceries, '30'), line(s.household, '12', 'batteries')]);
    const d = await transactionOf(s, ref);
    expect(d.transaction.categoryId).toBeNull();
    expect(d.transaction.schemaVersion).toBe(3);
    expect(d.category).toBeNull();
    expect(d.split?.map((l) => [l.category?.category.id, l.amountMinor, l.note])).toEqual([
      [s.groceries, 3000, null],
      [s.household, 1200, 'batteries'],
    ]);
  });

  it('refuses incomplete, repeated or unbalanced lines with the split problem', async () => {
    const s = await setup();
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    const form = (split: TransactionForm['split']): TransactionForm => ({
      ...editor.form,
      amount: '42',
      walletId: s.cash.id,
      split,
    });
    expect(
      transactionFormError(editor, form([line(s.groceries, '30'), line(s.household, '12')])),
    ).toBeNull();
    expect(
      transactionFormError(editor, form([line(s.groceries, '30'), line(s.household, '11')])),
    ).toBe('split');
    expect(
      transactionFormError(editor, form([line(s.groceries, '30'), line(s.groceries, '12')])),
    ).toBe('split');
    expect(transactionFormError(editor, form([line(s.groceries, '30'), line('', '12')]))).toBe(
      'split',
    );
    expect(transactionFormError(editor, form([line(s.groceries, '42')]))).toBe('split');
    expect(
      splitRemainderMinor(editor, form([line(s.groceries, '30'), line(s.household, '')])),
    ).toBe(1200);
    expect(
      splitRemainderMinor(editor, form([line(s.groceries, '30'), line(s.household, '13')])),
    ).toBe(-100);
  });

  it('turns Split on and off without losing the chosen category', () => {
    const base = {
      type: 'expense',
      amount: '42',
      walletId: 'w',
      destinationWalletId: '',
      destinationAmount: '',
      categoryId: 'c1',
      localDateTime: '2026-11-04T12:00',
      priority: null,
      note: '',
      fee: '',
      excludeFromBalance: false,
    } as const satisfies TransactionForm;
    const on = withSplit(base, true);
    expect(isSplitForm(on)).toBe(true);
    expect(on.categoryId).toBe('');
    expect(on.split).toEqual([line('c1', '42'), line('', '')]);
    const off = withSplit(on, false);
    expect(isSplitForm(off)).toBe(false);
    expect(off.categoryId).toBe('c1');
    expect(off.split).toBeUndefined();
  });

  it('a lines-only edit posts nothing; a new amount waits for the lines (D8) and then revises', async () => {
    const s = await setup();
    const ref = await saveSplit(s, [line(s.groceries, '30'), line(s.household, '12')]);
    await edit(s, ref, { split: [line(s.groceries, '20'), line(s.household, '22')] });
    let d = await transactionOf(s, ref);
    expect(d.edited).toBe(true);
    expect(d.transaction.allocations?.map((l) => l.amountMinor)).toEqual([2000, 2200]);
    // D8: the lines are not rescaled; the save is refused until they add up.
    await expect(edit(s, ref, { amount: '50' })).rejects.toMatchObject({ problem: 'split' });
    await edit(s, ref, {
      amount: '50',
      split: [line(s.groceries, '20'), line(s.household, '30')],
    });
    d = await transactionOf(s, ref);
    expect(d.transaction.amountMinor).toBe(5000);
    expect(d.transaction.allocations?.[1]?.amountMinor).toBe(3000);
  });

  it('a split back to one category is a category edit', async () => {
    const s = await setup();
    const ref = await saveSplit(s, [line(s.groceries, '30'), line(s.household, '12')]);
    await edit(s, ref, { split: undefined, categoryId: s.dining });
    const d = await transactionOf(s, ref);
    expect(d.transaction.categoryId).toBe(s.dining);
    expect(d.transaction.allocations).toBeUndefined();
    expect(d.transaction.schemaVersion).toBe(2);
  });

  it('a copy keeps the lines', async () => {
    const s = await setup();
    const ref = await saveSplit(s, [line(s.groceries, '30'), line(s.household, '12')]);
    const copy = await openTransactionEditor(s.deps, s.active, { action: 'duplicate', ref });
    expect(copy.form.split).toEqual([line(s.groceries, '30.00'), line(s.household, '12.00')]);
  });
});

describe('reports and S03 (EP-048)', () => {
  it('S03 shows a split once, with the matching part under a category filter (D9)', async () => {
    const s = await setup();
    await saveSplit(s, [line(s.groceries, '30'), line(s.household, '12')]);
    const all = await transactionHistory(s.active, HistoryFilterSchema.parse({}));
    const row = all.rows.find((r) => r.split);
    expect(row?.split).toEqual({ lineCount: 2 });
    expect(row?.matchingMinor).toBeUndefined();
    const filtered = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse({ categoryIds: [s.household] }),
    );
    expect(filtered.rows).toHaveLength(1);
    expect(filtered.rows[0]?.matchingMinor).toBe(1200);
  });

  it('budgets and statistics count each line; a refund is spread across the lines (D3)', async () => {
    const s = await setup();
    const ref = await saveSplit(s, [line(s.groceries, '30'), line(s.household, '12')]);
    const budgetEditor = await openBudgetEditor(s.active, null);
    await saveBudget(s.deps, s.active, budgetEditor, {
      ...budgetEditor.form,
      name: 'Food',
      amount: '500',
      categoryIds: [s.groceries],
    });
    const month = await budgetMonth(s.active, '2026-11');
    expect(month.cards[0]?.spentMinor).toBe(3000);
    // A 10.00 refund: 7.14 back on groceries, 2.86 on household.
    await s.active.session.refunds.record(
      {
        refundId: key(),
        walletId: s.cash.id,
        originalTransactionId: ref.id,
        categoryId: null,
        amountMinor: 1000,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        occurredAt: '2026-11-04T10:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
      key(),
    );
    const after = await budgetMonth(s.active, '2026-11');
    expect(after.cards[0]?.spentMinor).toBe(3000 - 714);
    const stats = await statisticsView(s.deps, s.active, {
      range: { kind: 'thisMonth' },
      currency: 'SAR',
      walletIds: [],
      categoryIds: [s.household],
      unit: 'day',
    });
    expect(stats.stats?.expenseMinor).toBe(1200 - 286);
  });
});

describe('CSV (EP-048, D7)', () => {
  it('writes and reads the split cell, escaping ; = and \\', () => {
    const lines = [
      { path: 'Food › Groceries', amount: '30.00', note: '' },
      { path: 'A;B=C\\D', amount: '12.00', note: 'x=y; z' },
    ];
    const text = splitToText(lines);
    expect(text).toBe('Food › Groceries=30.00; A\\;B\\=C\\\\D=12.00=x\\=y\\; z');
    expect(splitFromText(text)).toEqual(lines);
    expect(splitFromText('Food=1; Rent')).toBeNull();
    expect(splitFromText('Food=1=a=b')).toBeNull();
    expect(splitFromText('Food=1\\')).toBeNull();
  });

  it('round trips a split into an empty profile, creating a missing category by path', async () => {
    const a = await setup();
    const own = await createCategory(a.deps, a.active, {
      kind: 'expense',
      name: 'Gifts; misc',
      parentId: null,
      icon: null,
      color: null,
    });
    await saveSplit(a, [line(a.groceries, '30', 'veg'), line(own.id, '12')]);
    const file = await exportCsv(a.deps, a.active);
    const b = await onboardedProfile();
    const plan = await planImport(b.active, file.text);
    expect(plan.lines.filter((l) => l.outcome.kind === 'error')).toEqual([]);
    expect(plan.newCategories).toContainEqual({ kind: 'expense', path: 'Gifts; misc' });
    expect((await applyImport(b.deps, b.active, plan)).failed).toEqual([]);
    const page = await b.active.session.transactions.listByOccurred({});
    const t = page.items.find((x) => x.allocations !== undefined);
    expect(t?.amountMinor).toBe(4200);
    expect(t?.allocations?.map((l) => [l.amountMinor, l.note])).toEqual([
      [3000, 'veg'],
      [1200, null],
    ]);
  });

  it('refuses a split cell that does not add up, or sits beside a category', async () => {
    const s = await onboardedProfile();
    const header = 'id,type,status,local_date,wallet,currency,amount,category,split';
    const text = [
      header,
      `${uuid(1)},expense,posted,2026-11-01,Cash,SAR,42.00,,Food=30.00; Home=11.00`,
      `${uuid(2)},expense,posted,2026-11-01,Cash,SAR,42.00,Food,Food=30.00; Home=12.00`,
    ].join('\n');
    const plan = await planImport(s.active, text);
    expect(plan.lines.map((l) => l.outcome)).toEqual([
      { kind: 'error', problem: 'split' },
      { kind: 'error', problem: 'split' },
    ]);
  });
});

describe('Excel (EP-048, D7, after EP-066)', () => {
  it('carries the split column as text, like the CSV', () => {
    const sheet = xlsxSheetOf(
      [{ id: 'x', type: 'expense', amount: '42.00', split: 'Food=30.00; Home=12.00' }],
      {
        sheet: 'Export',
        columns: Object.fromEntries(CSV_COLUMNS.map((c) => [c, c])) as never,
      },
      'en',
    );
    const at = CSV_COLUMNS.indexOf('split');
    expect(sheet.header[at]).toBe('split');
    expect(sheet.rows[0]?.[at]).toEqual({ kind: 'text', value: 'Food=30.00; Home=12.00' });
  });
});
