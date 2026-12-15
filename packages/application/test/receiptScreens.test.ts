// EP-017 PR B: the screen layer of S18 (receipt form), S05 (receipt card, purchase section),
// S03 (marks) and S04 "Pay from several wallets", against SQLite. A receipt posts nothing; a
// purchase posts one entry per payment, once.
import { HistoryFilterSchema } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  ReceiptFormError,
  TransactionError,
  createWallet,
  deletePurchase,
  deleteReceiptOf,
  emptyReceiptLine,
  entryDetail,
  openTransactionEditor,
  receiptEditor,
  receiptFormPreview,
  receiptInputOf,
  saveCard,
  saveReceiptForm,
  saveTransaction,
  statisticsView,
  transactionHistory,
  voidEntry,
  walletOverview,
  type ReceiptEditor,
  type ReceiptForm,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x180000;
const key = () => uuid(n++);

async function setup(seed = 0x181000) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', seed);
  const { deps, active } = ctx;
  const wallet = (name: string, currency: 'SAR' | 'USD', opening: string) =>
    createWallet(deps, active, { name, type: 'bank', currency, openingBalance: opening }, key());
  const cash = await wallet('Cash', 'SAR', '1000');
  const bank = await wallet('Bank', 'SAR', '5000');
  const dollars = await wallet('Dollars', 'USD', '100');
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (seedKey: string) =>
    editor.categories.expense.find((o) => o.category.seedKey === seedKey)!.category.id;
  return {
    ...ctx,
    cash,
    bank,
    dollars,
    groceries: seeded('groceries'),
    shopping: seeded('shopping'),
  };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function balances(s: Setup) {
  const overview = await walletOverview(s.active);
  return Object.fromEntries(overview.active.map((w) => [w.wallet.name, w.balanceMinor]));
}

async function newForm(s: Setup, changes: Partial<TransactionForm>) {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
  return { editor, form: { ...editor.form, categoryId: s.groceries, ...changes } };
}

/** S04 with two payments: 60 from Cash and 40 from Bank. */
async function buyFromTwo(s: Setup, changes: Partial<TransactionForm> = {}) {
  const { editor, form } = await newForm(s, {
    payments: [
      { walletId: s.cash.id, amount: '60', cardId: '' },
      { walletId: s.bank.id, amount: '40', cardId: '' },
    ],
    ...changes,
  });
  const k = key();
  const ref = await saveTransaction(s.deps, s.active, editor, form, k);
  return { editor, form, key: k, ref };
}

async function openReceipt(s: Setup, id: string): Promise<ReceiptEditor> {
  const editor = await receiptEditor(s.deps, s.active, id);
  if (!editor) throw new Error('no receipt editor');
  return editor;
}

function item(
  categoryId: string,
  description: string,
  unitPrice: string,
  quantity = '1',
): ReceiptForm['lines'][number] {
  return { ...emptyReceiptLine('item', categoryId), description, unitPrice, quantity };
}

describe('S04 Pay from several wallets', () => {
  it('records one purchase with a payment per wallet, and a repeated save posts nothing', async () => {
    const s = await setup();
    const { editor, form, key: k, ref } = await buyFromTwo(s);
    expect(await balances(s)).toMatchObject({ Cash: 94000, Bank: 496000 });
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction') throw new Error('expected a transaction');
    expect(detail.transaction.amountMinor).toBe(6000);
    expect(detail.purchase?.payments.map((p) => p.walletName)).toEqual(
      expect.arrayContaining(['Cash', 'Bank']),
    );
    expect(detail.purchase?.originalMinor).toBe(10000);
    expect(detail.purchase?.netMinor).toBe(10000);
    expect(detail.purchase?.liveCount).toBe(2);
    const entries = (await s.active.session.snapshot()).entries.length;
    await saveTransaction(s.deps, s.active, editor, form, k);
    expect((await s.active.session.snapshot()).entries.length).toBe(entries);
    expect(await balances(s)).toMatchObject({ Cash: 94000, Bank: 496000 });
  });

  it('refuses one payment, a wallet twice, two currencies and a card of another wallet', async () => {
    const s = await setup();
    const refused = async (changes: Partial<TransactionForm>) => {
      const { editor, form } = await newForm(s, changes);
      return saveTransaction(s.deps, s.active, editor, form, key()).then(
        () => null,
        (e: unknown) => (e instanceof TransactionError ? e.problem : e),
      );
    };
    expect(await refused({ payments: [{ walletId: s.cash.id, amount: '10', cardId: '' }] })).toBe(
      'payments',
    );
    expect(
      await refused({
        payments: [
          { walletId: s.cash.id, amount: '10', cardId: '' },
          { walletId: s.cash.id, amount: '5', cardId: '' },
        ],
      }),
    ).toBe('payments');
    expect(
      await refused({
        payments: [
          { walletId: s.cash.id, amount: '10', cardId: '' },
          { walletId: s.dollars.id, amount: '5', cardId: '' },
        ],
      }),
    ).toBe('payments');
    expect(
      await refused({
        payments: [
          { walletId: s.cash.id, amount: '10', cardId: '' },
          { walletId: s.bank.id, amount: '0', cardId: '' },
        ],
      }),
    ).toBe('payments');
    const card = await saveCard(s.deps, s.active, key(), null, {
      walletId: s.bank.id,
      kind: 'debit',
      nickname: 'Debit',
      network: 'mada',
      last4: '1234',
      expiryMonth: null,
      expiryYear: null,
    });
    expect(
      await refused({
        payments: [
          { walletId: s.cash.id, amount: '10', cardId: card.id },
          { walletId: s.bank.id, amount: '5', cardId: '' },
        ],
      }),
    ).toBe('card');
    expect(await balances(s)).toMatchObject({ Cash: 100000, Bank: 500000 });
  });

  it('a split purchase spreads its lines over the payments', async () => {
    const s = await setup();
    const { ref } = await buyFromTwo(s, {
      categoryId: '',
      split: [
        { categoryId: s.groceries, amount: '70', note: '' },
        { categoryId: s.shopping, amount: '30', note: '' },
      ],
    });
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction' || !detail.purchase) throw new Error('expected a purchase');
    const lines = detail.purchase.payments.flatMap((p) => p.transaction.allocations ?? []);
    const total = (id: string) =>
      lines.filter((l) => l.categoryId === id).reduce((sum, l) => sum + l.amountMinor, 0);
    expect(total(s.groceries)).toBe(7000);
    expect(total(s.shopping)).toBe(3000);
  });
});

describe('S18 receipt form', () => {
  it('opens a new receipt with one item in the payment category and its date', async () => {
    const s = await setup();
    const { ref } = await buyFromTwo(s);
    const editor = await openReceipt(s, ref.id);
    expect(editor.subject.groupId).not.toBeNull();
    expect(editor.paidMinor).toBe(10000);
    expect(editor.payments).toHaveLength(2);
    expect(editor.receipt).toBeNull();
    expect(editor.initial.lines).toHaveLength(1);
    expect(editor.initial.lines[0]?.categoryId).toBe(s.groceries);
    expect(editor.initial.receiptDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('names the first field that is not valid, at its line', async () => {
    const s = await setup();
    const { ref } = await buyFromTwo(s);
    const editor = await openReceipt(s, ref.id);
    const issue = (form: ReceiptForm) => {
      try {
        receiptInputOf(editor, form);
        return null;
      } catch (e) {
        return e instanceof ReceiptFormError ? [e.issue, e.line] : e;
      }
    };
    const base = editor.initial;
    expect(issue({ ...base, lines: [item(s.groceries, '', '10')] })).toEqual(['description', 0]);
    expect(issue({ ...base, lines: [item(s.groceries, 'Milk', '10', '0')] })).toEqual([
      'quantity',
      0,
    ]);
    expect(
      issue({ ...base, lines: [{ ...item(s.groceries, 'Milk', '10'), discount: '11' }] }),
    ).toEqual(['discount', 0]);
    expect(issue({ ...base, lines: [] })).toEqual(['noLines', null]);
    expect(issue({ ...base, receiptDate: '2026-13-40' })).toEqual(['date', null]);
    expect(
      issue({ ...base, lines: [{ ...emptyReceiptLine('discount', null), amount: '-1' }] }),
    ).toEqual(['amount', 0]);
    // Rounding may go either way.
    expect(
      issue({
        ...base,
        lines: [
          item(s.groceries, 'Milk', '10'),
          { ...emptyReceiptLine('rounding', null), amount: '-0.01' },
        ],
      }),
    ).toBeNull();
  });

  it('shows what is left, the categories, and confirms them onto the payments', async () => {
    const s = await setup();
    const { ref } = await buyFromTwo(s);
    const editor = await openReceipt(s, ref.id);
    const form: ReceiptForm = {
      ...editor.initial,
      merchantName: 'Market',
      lines: [
        item(s.groceries, 'Milk', '20', '2'),
        item(s.shopping, 'Towels', '35'),
        { ...emptyReceiptLine('discount', null), amount: '5' },
      ],
    };
    const short = receiptFormPreview(editor, form);
    expect(short?.totalMinor).toBe(7000);
    expect(short?.leftMinor).toBe(3000);
    expect(short?.problems).toContain('total');
    const full: ReceiptForm = {
      ...form,
      lines: [...form.lines.slice(0, 2), item(s.shopping, 'Soap', '30'), form.lines[2]!],
    };
    const preview = receiptFormPreview(editor, full);
    expect(preview?.leftMinor).toBe(0);
    expect(preview?.problems).toEqual([]);
    const before = await balances(s);
    const entries = (await s.active.session.snapshot()).entries.length;
    const saved = await saveReceiptForm(s.deps, s.active, editor, full, 'confirm', key());
    expect(saved.status).toBe('confirmed');
    // A receipt posts nothing (ADR-020).
    expect(await balances(s)).toEqual(before);
    expect((await s.active.session.snapshot()).entries.length).toBe(entries);
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction') throw new Error('expected a transaction');
    expect(detail.receipt).toMatchObject({
      merchantName: 'Market',
      itemCount: 3,
      state: 'confirmed',
    });
    const lines = detail.purchase!.payments.flatMap(
      (p) =>
        p.transaction.allocations ?? [
          { categoryId: p.transaction.categoryId, amountMinor: p.transaction.amountMinor },
        ],
    );
    const total = (id: string) =>
      lines.filter((l) => l.categoryId === id).reduce((sum, l) => sum + l.amountMinor, 0);
    expect(total(s.groceries) + total(s.shopping)).toBe(10000);
    // The discount is spread over the items: groceries gets less than its 40 (rev. 2).
    expect(total(s.groceries)).toBeLessThan(4000);
    expect(total(s.groceries)).toBeGreaterThan(3500);
    // S03 marks every payment of the purchase.
    const page = await transactionHistory(s.active, HistoryFilterSchema.parse({}));
    const marked = page.rows.filter((r) => r.inPurchase);
    expect(marked).toHaveLength(2);
    expect(marked.every((r) => r.hasReceipt)).toBe(true);
  });

  it('saves a draft, warns of a likely duplicate, and deleting it keeps the categories', async () => {
    const s = await setup();
    const one = await newForm(s, { walletId: s.cash.id, amount: '12' });
    const first = await saveTransaction(s.deps, s.active, one.editor, one.form, key());
    const two = await newForm(s, { walletId: s.bank.id, amount: '12' });
    const second = await saveTransaction(s.deps, s.active, two.editor, two.form, key());
    const form = (e: ReceiptEditor): ReceiptForm => ({
      ...e.initial,
      merchantName: 'Café',
      receiptDate: '2026-11-04',
      lines: [item(s.shopping, 'Coffee', '12')],
    });
    const e1 = await openReceipt(s, first.id);
    await saveReceiptForm(s.deps, s.active, e1, form(e1), 'confirm', key());
    const e2 = await openReceipt(s, second.id);
    expect(receiptFormPreview(e2, { ...form(e2), merchantName: 'CAFÉ ' })?.duplicates).toHaveLength(
      1,
    );
    const draft = await saveReceiptForm(s.deps, s.active, e2, form(e2), 'draft', key());
    expect(draft.status).toBe('draft');
    const d2 = await entryDetail(s.active, second);
    if (d2.type !== 'transaction') throw new Error('expected a transaction');
    expect(d2.receipt?.state).toBe('draft');
    // A draft sets no category.
    expect(d2.transaction.categoryId).toBe(s.groceries);
    const d1 = await entryDetail(s.active, first);
    if (d1.type !== 'transaction') throw new Error('expected a transaction');
    expect(d1.transaction.categoryId).toBe(s.shopping);
    const reopened = await openReceipt(s, first.id);
    await deleteReceiptOf(s.deps, s.active, reopened.receipt!.id, reopened.receipt!.version);
    const after = await entryDetail(s.active, first);
    if (after.type !== 'transaction') throw new Error('expected a transaction');
    expect(after.receipt).toBeNull();
    expect(after.transaction.categoryId).toBe(s.shopping);
  });

  it('reads Needs review when the payment no longer matches a confirmed receipt', async () => {
    const s = await setup();
    const { editor: te, form: tf } = await newForm(s, { walletId: s.cash.id, amount: '50' });
    const ref = await saveTransaction(s.deps, s.active, te, tf, key());
    const editor = await openReceipt(s, ref.id);
    await saveReceiptForm(
      s.deps,
      s.active,
      editor,
      { ...editor.initial, lines: [item(s.groceries, 'Rice', '50')] },
      'confirm',
      key(),
    );
    const edit = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    await saveTransaction(s.deps, s.active, edit, { ...edit.form, amount: '45' }, key());
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction') throw new Error('expected a transaction');
    expect(detail.receipt?.state).toBe('needsReview');
  });
});

describe('S05 Delete whole purchase', () => {
  it('voids every payment in one command and restores the balances', async () => {
    const s = await setup();
    const { ref } = await buyFromTwo(s);
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction' || !detail.purchase) throw new Error('expected a purchase');
    const k = key();
    await deletePurchase(
      s.deps,
      s.active,
      detail.purchase.group.id,
      detail.purchase.group.version,
      k,
    );
    expect(await balances(s)).toMatchObject({ Cash: 100000, Bank: 500000 });
    const after = await entryDetail(s.active, ref);
    if (after.type !== 'transaction') throw new Error('expected a transaction');
    expect(after.purchase?.liveCount).toBe(0);
    expect(after.purchase?.payments.every((p) => p.transaction.status === 'void')).toBe(true);
  });

  /** A purchase of 60 + 40 with a confirmed receipt: Milk 70 (Groceries), Soap 30 (Shopping). */
  async function confirmedPurchase(s: Setup) {
    const { ref } = await buyFromTwo(s);
    const editor = await openReceipt(s, ref.id);
    await saveReceiptForm(
      s.deps,
      s.active,
      editor,
      {
        ...editor.initial,
        lines: [item(s.groceries, 'Milk', '70'), item(s.shopping, 'Soap', '30')],
      },
      'confirm',
      key(),
    );
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction' || !detail.purchase) throw new Error('expected a purchase');
    expect(detail.receipt?.state).toBe('confirmed');
    return { ref, detail };
  }

  const expenses = async (s: Setup) =>
    (
      await statisticsView(s.deps, s.active, {
        range: { kind: 'thisMonth' },
        currency: 'SAR',
        walletIds: [],
        categoryIds: [],
        unit: 'day',
      })
    ).stats!.expenseMinor;

  it('a deleted purchase keeps its original amount apart, counts nowhere, and its receipt stays confirmed', async () => {
    const s = await setup();
    const { ref, detail } = await confirmedPurchase(s);
    expect(await expenses(s)).toBe(10000);
    await deletePurchase(
      s.deps,
      s.active,
      detail.purchase!.group.id,
      detail.purchase!.group.version,
      key(),
    );
    const after = await entryDetail(s.active, ref);
    if (after.type !== 'transaction') throw new Error('expected a transaction');
    expect(after.purchase).toMatchObject({
      deleted: true,
      deletedOriginalMinor: 10000,
      originalMinor: 0,
      refundedMinor: 0,
      netMinor: 0,
      liveCount: 0,
    });
    // Deleting the whole purchase is not a mismatch: the receipt stays as it was.
    expect(after.receipt?.state).toBe('confirmed');
    // No active financial effect: balances, expenses and S03's day totals leave it out.
    expect(await balances(s)).toMatchObject({ Cash: 100000, Bank: 500000 });
    expect(await expenses(s)).toBe(0);
    const page = await transactionHistory(s.active, HistoryFilterSchema.parse({}));
    const rows = page.rows.filter((r) => r.inPurchase);
    expect(rows).toHaveLength(2);
    expect(
      rows.every((r) => r.record.type === 'transaction' && r.record.transaction.status === 'void'),
    ).toBe(true);
  });

  it('deleting one payment leaves an active purchase: Needs review, and only the live payment counts', async () => {
    const s = await setup();
    const { detail } = await confirmedPurchase(s);
    const bank = detail.purchase!.payments.find((p) => p.transaction.walletId === s.bank.id)!;
    const bankDetail = await entryDetail(s.active, {
      type: 'transaction',
      id: bank.transaction.id,
    });
    await voidEntry(s.deps, s.active, bankDetail, key());
    const after = await entryDetail(s.active, { type: 'transaction', id: bank.transaction.id });
    if (after.type !== 'transaction') throw new Error('expected a transaction');
    expect(after.purchase).toMatchObject({
      deleted: false,
      deletedOriginalMinor: 0,
      originalMinor: 6000,
      liveCount: 1,
    });
    expect(after.receipt?.state).toBe('needsReview');
    expect(await balances(s)).toMatchObject({ Cash: 94000, Bank: 500000 });
    expect(await expenses(s)).toBe(6000);
  });
});
