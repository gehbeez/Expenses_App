// EP-016 through the real SQLite adapter: people, debts and payments (Batch 6 plan).
import { describe, expect, it } from 'vitest';
import {
  DebtError,
  EMPTY_PERSON_FORM,
  PersonError,
  EMPTY_HISTORY_FILTER,
  createWallet,
  transactionHistory,
  dashboard,
  debtDetail,
  debtEditor,
  debtTotalsOf,
  debtsView,
  filterDebts,
  filterPeople,
  openTransactionEditor,
  paymentEditor,
  paymentPreview,
  peopleView,
  personDetail,
  personOfTransaction,
  recordPayment,
  reopenDebt,
  saveDebt,
  savePerson,
  saveTransaction,
  setTransactionPerson,
  voidDebt,
  voidPayment,
  walletDetail,
  writeOffDebt,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xd000;
const key = () => uuid(n++);
const TODAY = '2026-11-15';

async function setup() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const balance = async () => (await walletDetail(active, cash.id)).balanceMinor;
  const khalid = await savePerson(
    deps,
    active,
    { id: key(), version: null },
    { ...EMPTY_PERSON_FORM, name: 'Khalid', group: 'friends' },
  );
  const now = () => deps.clock.now();
  return { ...ctx, cash, balance, khalid, now };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** November's S02 summary in SAR. */
const month = async (ctx: Ctx) =>
  (
    await dashboard(
      ctx.deps,
      ctx.active,
      { kind: 'custom', period: { from: '2026-11-01', to: '2026-11-30' } },
      'SAR',
    )
  ).summary;

async function newReceivable(ctx: Ctx, amount = '500', extra = {}) {
  const editor = await debtEditor(ctx.deps, ctx.active, {
    action: 'create',
    personId: ctx.khalid.id,
  });
  if (!editor) throw new Error('no editor');
  return saveDebt(ctx.deps, ctx.active, editor, { ...editor.initial, amount, ...extra }, key());
}

async function pay(ctx: Ctx, debtId: string, amount: string, extra = {}) {
  const editor = await paymentEditor(ctx.deps, ctx.active, debtId);
  if (!editor) throw new Error('no payment editor');
  return recordPayment(
    ctx.deps,
    ctx.active,
    editor,
    { ...editor.initial, walletId: ctx.cash.id, amount, ...extra },
    key(),
  );
}

describe('AT-08 through the application', () => {
  it('receivable 500 SAR, 200 received: 300 outstanding, wallet +200, no income', async () => {
    const ctx = await setup();
    const debt = await newReceivable(ctx);
    expect(await ctx.balance()).toBe(100000);
    await pay(ctx, debt.id, '200');
    const detail = await debtDetail(ctx.active, debt.id, ctx.now());
    expect(detail?.summary.outstandingMinor).toBe(30000);
    expect(detail?.summary.status).toBe('partial');
    expect(detail?.settlements[0]?.outstandingAfterMinor).toBe(30000);
    expect(await ctx.balance()).toBe(120000);
    expect((await month(ctx))?.incomeMinor ?? 0).toBe(0);
  });

  it('a retried save of the same payment posts once', async () => {
    const ctx = await setup();
    const debt = await newReceivable(ctx);
    const editor = await paymentEditor(ctx.deps, ctx.active, debt.id);
    if (!editor) throw new Error('no editor');
    const form = { ...editor.initial, walletId: ctx.cash.id, amount: '200' };
    const k = key();
    await recordPayment(ctx.deps, ctx.active, editor, form, k);
    await recordPayment(ctx.deps, ctx.active, editor, form, k);
    expect(await ctx.active.session.debts.settlementsOf(debt.id)).toHaveLength(1);
    expect(await ctx.balance()).toBe(120000);
  });
});

describe('the payment preview and overpayment (ADR-004)', () => {
  it('states the wallet effect and what remains', async () => {
    const ctx = await setup();
    const debt = await newReceivable(ctx);
    const editor = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    const preview = paymentPreview(editor, {
      ...editor.initial,
      walletId: ctx.cash.id,
      amount: '200',
    });
    expect(preview).toMatchObject({
      principalMinor: 20000,
      excessMinor: 0,
      remainingMinor: 30000,
      walletName: 'Cash',
      walletChangeMinor: 20000,
    });
  });

  it('above what is owed needs the choice to record the extra as a new debt', async () => {
    const ctx = await setup();
    const debt = await newReceivable(ctx);
    await expect(pay(ctx, debt.id, '550')).rejects.toMatchObject({ issue: 'overpayment' });
    await pay(ctx, debt.id, '550', { excessAsNewDebt: true });
    const view = await debtsView(ctx.active, ctx.now());
    expect(filterDebts(view.debts, 'closed', null)).toHaveLength(1);
    const [opposite] = filterDebts(view.debts, 'open', 'payable');
    expect(opposite?.outstandingMinor).toBe(5000);
    expect(opposite?.counterparty).toBe('Khalid');
    expect(await ctx.balance()).toBe(155000);
  });
});

describe('interest (D6) and voiding a payment', () => {
  it('interest paid is an expense in Fees & charges by default; a void removes both', async () => {
    const ctx = await setup();
    const editor = (await debtEditor(ctx.deps, ctx.active, {
      action: 'create',
      direction: 'payable',
    }))!;
    const debt = await saveDebt(
      ctx.deps,
      ctx.active,
      editor,
      { ...editor.initial, counterpartyName: 'Bank', amount: '1000', walletId: ctx.cash.id },
      key(),
    );
    expect(await ctx.balance()).toBe(200000);
    const payEditor = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    expect(payEditor.initial.interestCategoryId).not.toBe('');
    const settlement = await recordPayment(
      ctx.deps,
      ctx.active,
      payEditor,
      { ...payEditor.initial, walletId: ctx.cash.id, amount: '100', interest: '10' },
      key(),
    );
    expect(await ctx.balance()).toBe(189000);
    expect((await month(ctx))?.expenseMinor).toBe(1000);
    await voidPayment(ctx.deps, ctx.active, settlement, key());
    expect(await ctx.balance()).toBe(200000);
    expect((await month(ctx))?.expenseMinor ?? 0).toBe(0);
    expect((await debtDetail(ctx.active, debt.id, ctx.now()))?.summary.outstandingMinor).toBe(
      100000,
    );
  });

  it('interest needs a category on a receivable', async () => {
    const ctx = await setup();
    const debt = await newReceivable(ctx);
    await expect(pay(ctx, debt.id, '100', { interest: '5' })).rejects.toMatchObject({
      issue: 'interestCategory',
    });
  });
});

describe('editing, voiding and writing off a debt', () => {
  it('an unchanged save does nothing; who and the note change without posting', async () => {
    const ctx = await setup();
    const debt = await newReceivable(ctx, '500', { walletId: '' });
    const editor = (await debtEditor(ctx.deps, ctx.active, { action: 'edit', id: debt.id }))!;
    const same = await saveDebt(ctx.deps, ctx.active, editor, editor.initial, key());
    expect(same.version).toBe(debt.version);
    const changed = await saveDebt(
      ctx.deps,
      ctx.active,
      editor,
      { ...editor.initial, personId: '', counterpartyName: 'Sara', note: 'books' },
      key(),
    );
    expect(changed).toMatchObject({ personId: null, counterpartyName: 'Sara', version: 1 });
    expect(await ctx.balance()).toBe(100000);
  });

  it('the amount cannot go below what was paid', async () => {
    const ctx = await setup();
    const debt = await newReceivable(ctx);
    await pay(ctx, debt.id, '200');
    const editor = (await debtEditor(ctx.deps, ctx.active, { action: 'edit', id: debt.id }))!;
    await expect(
      saveDebt(ctx.deps, ctx.active, editor, { ...editor.initial, amount: '150' }, key()),
    ).rejects.toMatchObject({ issue: 'belowSettled' });
  });

  it('voids a debt with no payments, and refuses one with payments', async () => {
    const ctx = await setup();
    const lent = await newReceivable(ctx, '300', { walletId: ctx.cash.id });
    expect(await ctx.balance()).toBe(70000);
    await voidDebt(ctx.deps, ctx.active, lent, key());
    expect(await ctx.balance()).toBe(100000);
    const other = await newReceivable(ctx);
    await pay(ctx, other.id, '10');
    await expect(
      voidDebt(ctx.deps, ctx.active, (await ctx.active.session.debts.get(other.id))!, key()),
    ).rejects.toBeInstanceOf(DebtError);
  });

  it('a write-off closes the debt with no wallet change; Reopen undoes it (D8)', async () => {
    const ctx = await setup();
    const debt = await newReceivable(ctx);
    await pay(ctx, debt.id, '200');
    const written = await writeOffDebt(ctx.deps, ctx.active, debt, key());
    expect(written.writeOff?.amountMinor).toBe(30000);
    expect(await ctx.balance()).toBe(120000);
    const detail = await debtDetail(ctx.active, debt.id, ctx.now());
    expect(detail).toMatchObject({ canPay: false, canReopen: true });
    expect(detail?.summary.status).toBe('writtenOff');
    expect(await debtTotalsOf(ctx.active)).toEqual([]);
    await reopenDebt(ctx.deps, ctx.active, written, key());
    expect(await debtTotalsOf(ctx.active)).toEqual([
      { currency: 'SAR', direction: 'receivable', outstandingMinor: 30000, count: 1 },
    ]);
  });
});

describe('people (ADR-028)', () => {
  it('validates the form', async () => {
    const ctx = await setup();
    const save = (form: object) =>
      savePerson(
        ctx.deps,
        ctx.active,
        { id: key(), version: null },
        {
          ...EMPTY_PERSON_FORM,
          ...form,
        },
      );
    await expect(save({ name: ' ' })).rejects.toMatchObject({ issue: 'name' });
    await expect(save({ name: 'A', phone: 'call me' })).rejects.toBeInstanceOf(PersonError);
    await expect(save({ name: 'A', group: 'custom', customGroup: '' })).rejects.toMatchObject({
      issue: 'customGroup',
    });
  });

  it('lists, searches and filters by group; custom groups are offered back', async () => {
    const ctx = await setup();
    await savePerson(
      ctx.deps,
      ctx.active,
      { id: key(), version: null },
      {
        ...EMPTY_PERSON_FORM,
        name: 'Uncle Saleh',
        phone: '055 123',
        group: 'custom',
        customGroup: 'Work',
      },
    );
    await newReceivable(ctx);
    const view = await peopleView(ctx.active, TODAY);
    expect(view.customGroups).toEqual(['Work']);
    expect(view.rows.find((r) => r.person.id === ctx.khalid.id)?.openDebts).toBe(1);
    const all = { text: '', group: null, archived: false };
    expect(filterPeople(view.rows, { ...all, text: '055123' })).toHaveLength(1);
    expect(filterPeople(view.rows, { ...all, group: 'friends' })).toHaveLength(1);
    expect(filterPeople(view.rows, { ...all, group: 'custom:Work' })).toHaveLength(1);
  });

  it('a person on a transaction is a link that posts nothing (D5)', async () => {
    const ctx = await setup();
    const editor = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
    const groceries = (await ctx.active.session.categories.list()).find(
      (c) => c.seedKey === 'groceries',
    )!;
    const ref = await saveTransaction(
      ctx.deps,
      ctx.active,
      editor,
      { ...editor.form, amount: '40', walletId: ctx.cash.id, categoryId: groceries.id },
      key(),
    );
    const entries = async () => (await ctx.active.session.wallets.entries(ctx.cash.id)).length;
    const before = await entries();
    await setTransactionPerson(ctx.deps, ctx.active, ref.id, ctx.khalid.id);
    await setTransactionPerson(ctx.deps, ctx.active, ref.id, ctx.khalid.id);
    expect(await personOfTransaction(ctx.active, ref.id)).toBe(ctx.khalid.id);
    expect(await entries()).toBe(before);
    const detail = await personDetail(ctx.active, ctx.khalid.id, TODAY);
    expect(detail?.transactions.map((t) => t.id)).toEqual([ref.id]);
    await setTransactionPerson(ctx.deps, ctx.active, ref.id, null);
    expect(await personOfTransaction(ctx.active, ref.id)).toBeNull();
  });
});

describe('S02 Debts widget (D9) and the S19 person filter', () => {
  it('shows what is owed in the S02 currency only while an open debt exists', async () => {
    const ctx = await setup();
    const widgetOf = async () => {
      const view = await dashboard(
        ctx.deps,
        ctx.active,
        { kind: 'custom', period: { from: '2026-11-01', to: '2026-11-30' } },
        'SAR',
      );
      return view.widgets.find((w) => w.id === 'debts')?.data ?? null;
    };
    expect(await widgetOf()).toBeNull();
    const debt = await newReceivable(ctx);
    await pay(ctx, debt.id, '200');
    expect(await widgetOf()).toEqual({ currency: 'SAR', owedToMeMinor: 30000, iOweMinor: 0 });
    await pay(ctx, debt.id, '300');
    expect(await widgetOf()).toBeNull();
  });

  it('lists only the transactions linked to the chosen person', async () => {
    const ctx = await setup();
    const groceries = (await ctx.active.session.categories.list()).find(
      (c) => c.seedKey === 'groceries',
    )!;
    const save = async (amount: string, personId: string) => {
      const editor = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
      return saveTransaction(
        ctx.deps,
        ctx.active,
        editor,
        { ...editor.form, amount, walletId: ctx.cash.id, categoryId: groceries.id, personId },
        key(),
      );
    };
    const withKhalid = await save('10', ctx.khalid.id);
    await save('20', '');
    const page = await transactionHistory(ctx.active, {
      ...EMPTY_HISTORY_FILTER,
      personIds: [ctx.khalid.id],
    });
    const ids = page.rows.map((r) => r.ref.id);
    expect(ids).toEqual([withKhalid.id]);
    const editor = await openTransactionEditor(ctx.deps, ctx.active, {
      action: 'edit',
      ref: withKhalid,
    });
    expect(editor.form.personId).toBe(ctx.khalid.id);
  });
});
