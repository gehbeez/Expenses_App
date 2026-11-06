import {
  HistoryFilterSchema,
  RecordTransactionCommandSchema,
  RecordTransferCommandSchema,
  TransactionSchema,
  TransferSchema,
} from '@expense-planner/contracts';
import { TRANSACTION_FIELD_CLASSES, TRANSFER_FIELD_CLASSES } from '@expense-planner/domain';
import { describe, expect, it, vi } from 'vitest';
import {
  TransactionError,
  archiveCategory,
  budgetMonth,
  createCategory,
  createWallet,
  dashboard,
  entryDetail,
  openBudgetEditor,
  openTransactionEditor,
  saveBudget,
  saveTransaction,
  statisticsView,
  transactionHistory,
  voidEntry,
  walletDetail,
  type AppDeps,
  type EntryRef,
  type OpenProfile,
  type StatisticsQuery,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xd000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile(); // 2026-11-04 09:00 UTC, Riyadh
  const { deps, active } = ctx;
  const newWallet = (name: string, openingBalance: string) =>
    createWallet(deps, active, { name, type: 'cash', currency: 'SAR', openingBalance }, key());
  const cash = await newWallet('Cash', '1000');
  const bank = await newWallet('Bank', '0');
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (seed: string) => {
    const found = editor.categories.expense.find((o) => o.category.seedKey === seed);
    if (!found) throw new Error(`no category ${seed}`);
    return found.category.id;
  };
  return { ...ctx, cash, bank, groceries: seeded('groceries'), dining: seeded('dining') };
}

type Setup = Awaited<ReturnType<typeof setup>>;

async function saveNew(s: Setup, changes: Partial<TransactionForm>): Promise<EntryRef> {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
  return saveTransaction(
    s.deps,
    s.active,
    editor,
    {
      ...editor.form,
      amount: '50',
      walletId: s.cash.id,
      categoryId: s.groceries,
      priority: 'normal',
      note: 'first',
      ...changes,
    },
    key(),
  );
}

async function edit(
  deps: AppDeps,
  active: OpenProfile,
  ref: EntryRef,
  changes: Partial<TransactionForm>,
  formKey = key(),
): Promise<EntryRef> {
  const editor = await openTransactionEditor(deps, active, { action: 'edit', ref });
  return saveTransaction(deps, active, editor, { ...editor.form, ...changes }, formKey);
}

const rows = async (s: Setup, walletId = s.cash.id) =>
  (await walletDetail(s.active, walletId)).history.map((h) => h.entry);

/** Everything about a record that a no-change save must leave exactly as it was. */
const snapshot = async (s: Setup, ref: EntryRef) => ({
  detail: await entryDetail(s.active, ref),
  cash: await rows(s),
  bank: await rows(s, s.bank.id),
  revisions: await s.active.session.transactions.revisions(ref.id),
});

describe('every field has a class (ADR-020)', () => {
  it('a new stored field fails here until it is classified', () => {
    expect(Object.keys(TRANSACTION_FIELD_CLASSES).sort()).toEqual(
      Object.keys(TransactionSchema.shape).sort(),
    );
    expect(Object.keys(TRANSFER_FIELD_CLASSES).sort()).toEqual(
      Object.keys(TransferSchema.shape).sort(),
    );
  });

  it('a new form field fails here until it is classified', () => {
    const payloadFields = (
      schema: typeof RecordTransactionCommandSchema | typeof RecordTransferCommandSchema,
    ) => Object.keys(schema.shape.payload.shape);
    const unclassified = (fields: string[], classes: object, handled: string[]) =>
      fields.filter((f) => !(f in classes) && !handled.includes(f));
    expect(
      unclassified(payloadFields(RecordTransactionCommandSchema), TRANSACTION_FIELD_CLASSES, [
        'transactionId',
      ]),
    ).toEqual([]);
    // `fee` is compared on its own by transferChangeClass.
    expect(
      unclassified(payloadFields(RecordTransferCommandSchema), TRANSFER_FIELD_CLASSES, [
        'transferId',
        'fee',
      ]),
    ).toEqual([]);
  });
});

describe('S04 saves by what changed (ADR-020, EP-036)', () => {
  it.each([
    ['note', { note: 'second' }, { note: 'first' }],
    ['clearing the note', { note: '' }, { note: 'first' }],
    ['priority', { priority: 'essential' as const }, { priority: 'normal' }],
  ])('%s: adds no ledger entries, shows Edited, and keeps history', async (_, change, earlier) => {
    const s = await setup();
    const ref = await saveNew(s, {});
    const before = await rows(s);
    await edit(s.deps, s.active, ref, change);
    expect(await rows(s)).toEqual(before);
    const detail = await entryDetail(s.active, ref);
    expect(detail.edited).toBe(true);
    expect(detail.type === 'transaction' && detail.transaction.version).toBe(1);
    const revisions = await s.active.session.transactions.revisions(ref.id);
    expect(revisions.map((r) => r.earlier)).toEqual([earlier]);
  });

  it('a change of category adds no entries and moves the amount in S02, S03, S08 and S10', async () => {
    const s = await setup();
    const { deps, active, groceries, dining } = s;
    const ref = await saveNew(s, {});
    const budget = await openBudgetEditor(active, null);
    await saveBudget(deps, active, budget, {
      ...budget.form,
      name: 'Food',
      amount: '100',
      categoryIds: [groceries],
    });
    const query: StatisticsQuery = {
      range: { kind: 'thisMonth' },
      currency: 'SAR',
      walletIds: [],
      categoryIds: [],
      unit: 'day',
    };
    const report = async () => {
      const summary = (await dashboard(deps, active, { kind: 'month' }, null)).summary;
      const stats = (await statisticsView(deps, active, query)).stats;
      const history = (filter: object) =>
        transactionHistory(active, HistoryFilterSchema.parse(filter), null);
      const [card] = (await budgetMonth(active, '2026-11')).cards;
      return {
        expense: summary?.expenseMinor,
        income: summary?.incomeMinor,
        categories: summary?.expenseCategories.map((c) => [c.categoryId, c.totalMinor]),
        spent: card?.spentMinor,
        statsTotal: stats?.expenseMinor,
        inGroceries: (await history({ categoryIds: [groceries] })).items.length,
        inDining: (await history({ categoryIds: [dining] })).items.length,
      };
    };
    const before = await report();
    expect(before.categories).toEqual([[groceries, 5000]]);
    expect(before.spent).toBe(5000);
    expect([before.inGroceries, before.inDining]).toEqual([1, 0]);

    const ledger = await rows(s);
    await edit(deps, active, ref, { categoryId: dining });
    expect(await rows(s)).toEqual(ledger);

    const after = await report();
    expect(after.categories).toEqual([[dining, 5000]]);
    expect(after.spent).toBe(0);
    expect([after.inGroceries, after.inDining]).toEqual([0, 1]);
    // The same overall totals.
    expect([after.expense, after.income, after.statsTotal]).toEqual([
      before.expense,
      before.income,
      before.statsTotal,
    ]);
  });

  it('a mixed edit is one revise: one reversal, one replacement, history kept', async () => {
    const s = await setup();
    const ref = await saveNew(s, {});
    const before = await rows(s);
    await edit(s.deps, s.active, ref, { amount: '60', note: 'second', categoryId: s.dining });
    const added = (await rows(s)).length - before.length;
    expect(added).toBe(2);
    const types = (await rows(s)).map((e) => e.entryType);
    expect(types.filter((t) => t === 'REVERSAL')).toHaveLength(1);
    expect((await walletDetail(s.active, s.cash.id)).balanceMinor).toBe(100000 - 6000);
    const revisions = await s.active.session.transactions.revisions(ref.id);
    expect(revisions.map((r) => r.earlier)).toEqual([{ categoryId: s.groceries, note: 'first' }]);
  });

  it.each([
    ['amount', { amount: '60' }],
    ['date', { localDateTime: '2026-11-03T10:00' }],
    ['exclude from balance', { excludeFromBalance: true }],
  ])('%s is a ledger change, as today', async (_, change) => {
    const s = await setup();
    const ref = await saveNew(s, {});
    const before = (await rows(s)).length;
    await edit(s.deps, s.active, ref, change);
    expect((await rows(s)).length).toBe(before + 2);
  });

  it('EP-079: a past transaction date changes occurredAt only; createdAt stays', async () => {
    const s = await setup();
    const ref = await saveNew(s, {});
    const before = await entryDetail(s.active, ref);
    await edit(s.deps, s.active, ref, { localDateTime: '2026-01-15T08:00' });
    const after = await entryDetail(s.active, ref);
    if (before?.type !== 'transaction' || after?.type !== 'transaction') throw new Error('type');
    expect(after.transaction.createdAt).toBe(before.transaction.createdAt);
    expect(after.transaction.occurredAt).not.toBe(before.transaction.occurredAt);
    expect(after.transaction.occurredAt.slice(0, 7)).toBe('2026-01');
  });

  it('a save with no changes does nothing at all, and S05 opens', async () => {
    const s = await setup();
    const ref = await saveNew(s, {});
    const before = await snapshot(s, ref);
    const emit = vi.spyOn(s.deps.events, 'emit');
    const opened = await edit(s.deps, s.active, ref, {});
    expect(opened).toEqual(ref);
    expect(await snapshot(s, ref)).toEqual(before);
    expect(before.detail.edited).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it('a record dated to the second is not changed by a save that leaves the date alone', async () => {
    const s = await setup();
    const id = uuid(0xdf00);
    await s.active.session.transactions.record(
      {
        transactionId: id,
        kind: 'expense',
        walletId: s.cash.id,
        categoryId: s.groceries,
        amountMinor: 700,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: '2026-11-04T06:30:37.123Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
      key(),
    );
    const ref: EntryRef = { type: 'transaction', id };
    const before = await snapshot(s, ref);
    await edit(s.deps, s.active, ref, {});
    expect(await snapshot(s, ref)).toEqual(before);

    // Changing the note keeps the exact time as well, and posts nothing.
    await edit(s.deps, s.active, ref, { note: 'x' });
    const detail = await entryDetail(s.active, ref);
    expect(detail.type === 'transaction' && detail.transaction.occurredAt).toBe(
      '2026-11-04T06:30:37.123Z',
    );
    expect(await rows(s)).toEqual(before.cash);
  });

  it('a retried save of the same form changes nothing more', async () => {
    const s = await setup();
    const ref = await saveNew(s, {});
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    const form = { ...editor.form, note: 'second' };
    const formKey = key();
    await saveTransaction(s.deps, s.active, editor, form, formKey);
    const once = await snapshot(s, ref);
    await saveTransaction(s.deps, s.active, editor, form, formKey);
    expect(await snapshot(s, ref)).toEqual(once);
    expect(once.revisions).toHaveLength(1);

    const reviseForm = { ...form, amount: '75' };
    const reviseEditor = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    const reviseKey = key();
    await saveTransaction(s.deps, s.active, reviseEditor, reviseForm, reviseKey);
    const revised = await snapshot(s, ref);
    await saveTransaction(s.deps, s.active, reviseEditor, reviseForm, reviseKey);
    expect(await snapshot(s, ref)).toEqual(revised);
  });

  it('a stale form conflicts, and a voided record cannot change', async () => {
    const s = await setup();
    const ref = await saveNew(s, {});
    const stale = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    await edit(s.deps, s.active, ref, { note: 'other device' });
    await expect(
      saveTransaction(s.deps, s.active, stale, { ...stale.form, note: 'mine' }, key()),
    ).rejects.toMatchObject({ problem: 'conflict' });
    await expect(
      saveTransaction(s.deps, s.active, stale, { ...stale.form, amount: '1' }, key()),
    ).rejects.toMatchObject({ problem: 'conflict' });

    const open = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    await voidEntry(s.deps, s.active, await entryDetail(s.active, ref), key());
    await expect(
      saveTransaction(s.deps, s.active, open, { ...open.form, note: 'late' }, key()),
    ).rejects.toBeInstanceOf(TransactionError);
    await expect(saveTransaction(s.deps, s.active, open, open.form, key())).rejects.toMatchObject({
      problem: 'voided',
    });
  });

  it('a note can change on a record whose category was archived since', async () => {
    const s = await setup();
    const custom = await createCategory(s.deps, s.active, {
      kind: 'expense',
      name: 'Old',
      parentId: null,
      icon: null,
      color: null,
    });
    const ref = await saveNew(s, { categoryId: custom.id });
    await archiveCategory(s.deps, s.active, custom);
    const before = await rows(s);
    await edit(s.deps, s.active, ref, { note: 'kept' });
    const detail = await entryDetail(s.active, ref);
    expect(detail.type === 'transaction' && detail.transaction.categoryId).toBe(custom.id);
    expect(await rows(s)).toEqual(before);
  });
});

describe('priority totals on S02', () => {
  it('move with a priority change, with the same total', async () => {
    const s = await setup();
    const ref = await saveNew(s, {});
    const priorities = async () =>
      (await dashboard(s.deps, s.active, { kind: 'month' }, null)).summary?.priorities;
    expect(await priorities()).toEqual([{ priority: 'normal', totalMinor: 5000 }]);
    await edit(s.deps, s.active, ref, { priority: 'essential' });
    expect(await priorities()).toEqual([{ priority: 'essential', totalMinor: 5000 }]);
  });
});

describe('transfers (ADR-020)', () => {
  const newTransfer = (s: Setup, fee = '') =>
    saveNew(s, {
      type: 'transfer',
      amount: '100',
      destinationWalletId: s.bank.id,
      categoryId: '',
      priority: null,
      fee,
    });

  it('a note change adds no entries on either wallet and leaves the fee alone', async () => {
    const s = await setup();
    const ref = await newTransfer(s, '5');
    const before = [await rows(s), await rows(s, s.bank.id)];
    await edit(s.deps, s.active, ref, { note: 'second' });
    expect([await rows(s), await rows(s, s.bank.id)]).toEqual(before);
    const detail = await entryDetail(s.active, ref);
    expect(detail.edited).toBe(true);
    expect(detail.type === 'transfer' && detail.fee?.version).toBe(0);
    const revisions = await s.active.session.transactions.revisions(ref.id);
    expect(revisions.map((r) => r.earlier)).toEqual([{ note: 'first' }]);
  });

  it('a save with no changes does nothing, with or without a fee', async () => {
    for (const fee of ['', '5']) {
      const s = await setup();
      const ref = await newTransfer(s, fee);
      const before = await snapshot(s, ref);
      await edit(s.deps, s.active, ref, {});
      expect(await snapshot(s, ref)).toEqual(before);
    }
  });

  it.each([
    ['the amount', { amount: '110' }],
    ['the fee', { fee: '6' }],
    ['removing the fee', { fee: '' }],
  ])('changing %s is a ledger change, as today', async (_, change) => {
    const s = await setup();
    const ref = await newTransfer(s, '5');
    const before = (await rows(s)).length;
    await edit(s.deps, s.active, ref, change);
    expect((await rows(s)).length).toBeGreaterThan(before);
  });
});

describe('origin (ADR-020)', () => {
  const originOf = async (s: Setup, ref: EntryRef) => {
    const detail = await entryDetail(s.active, ref);
    return detail.type === 'transaction' ? detail.transaction.origin : undefined;
  };

  it('is manual from S04 and stays through a note edit and a revise', async () => {
    const s = await setup();
    const ref = await saveNew(s, {});
    expect(await originOf(s, ref)).toBe('manual');
    await edit(s.deps, s.active, ref, { note: 'x' });
    await edit(s.deps, s.active, ref, { amount: '9' });
    expect(await originOf(s, ref)).toBe('manual');
  });

  it('is template when a template filled the form, and a duplicate is manual', async () => {
    const s = await setup();
    const template = await s.active.session.templates.create({
      title: 'Coffee',
      type: 'expense',
      walletId: s.cash.id,
      destinationWalletId: null,
      categoryId: s.groceries,
      amountMinor: 1000,
      destinationAmountMinor: null,
      feeMinor: null,
      note: null,
      priority: null,
      excludeFromBalance: false,
    });
    const editor = await openTransactionEditor(s.deps, s.active, {
      action: 'create',
      templateId: template.id,
    });
    const ref = await saveTransaction(s.deps, s.active, editor, editor.form, key());
    expect(await originOf(s, ref)).toBe('template');

    const copy = await openTransactionEditor(s.deps, s.active, { action: 'duplicate', ref });
    const copied = await saveTransaction(s.deps, s.active, copy, copy.form, key());
    expect(await originOf(s, copied)).toBe('manual');
  });

  it('stays missing on a record created without one', async () => {
    const s = await setup();
    const id = uuid(0xdf10);
    await s.active.session.transactions.record(
      {
        transactionId: id,
        kind: 'expense',
        walletId: s.cash.id,
        categoryId: s.groceries,
        amountMinor: 700,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: '2026-11-04T06:30:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
      key(),
    );
    const ref: EntryRef = { type: 'transaction', id };
    await edit(s.deps, s.active, ref, { note: 'x' });
    const detail = await entryDetail(s.active, ref);
    expect(detail.type === 'transaction' && 'origin' in detail.transaction).toBe(false);
  });
});
