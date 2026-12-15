// EP-040, EP-058 and EP-041 (Batch 11 PR A): attribution, the family view, member budgets, cards and
// the credit panel. Every one of them is metadata or a view: it posts nothing and changes no balance.
import { randomBytes } from 'node:crypto';
import { HistoryFilterSchema, KNOWN_SCHEMA_VERSIONS } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import { walletCashMinor } from '@expense-planner/domain';
import {
  AttributionError,
  applyImport,
  exportCsv,
  planImport,
  BACKUP_FORMAT,
  bytesSource,
  createBackup,
  openBackup,
  resetData,
  restoreBackup,
  sealBackup,
  adjustWalletBalance,
  attributionOfTransaction,
  budgetMonth,
  historyFilterFromParams,
  historyFilterToParams,
  voidEntry,
  CardError,
  creditPanel,
  reminderNotices,
  walletDetailsFormOf,
  walletDetailsInputOf,
  createWallet,
  familySpending,
  eventDetail,
  saveEvent,
  setTransactionLabels,
  familyPersonDetail,
  markSelf,
  memberBudgetMonth,
  entryDetail,
  openMemberBudgetEditor,
  peopleView,
  personMonthSpending,
  saveMemberBudgetForm,
  openRefundEditor,
  openTransactionEditor,
  saveCard,
  saveMemberBudget,
  savePerson,
  saveRefund,
  saveTransaction,
  setTransactionAttribution,
  setTransactionCard,
  transactionHistory,
  updateWallet,
  walletDetailsOf,
  walletOverview,
  WalletError,
  type EntryRef,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x40000;
const key = () => uuid(n++);
const MONTH = { from: '2026-11-01', to: '2026-11-30' };

async function setup() {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh'); // 2026-11-04, Riyadh
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const bank = await createWallet(
    deps,
    active,
    { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '5000' },
    key(),
  );
  const card = await createWallet(
    deps,
    active,
    { name: 'Visa', type: 'credit', currency: 'SAR', openingBalance: '0' },
    key(),
  );
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (seed: string) => {
    const found = editor.categories.expense.find((o) => o.category.seedKey === seed);
    if (!found) throw new Error(`no category ${seed}`);
    return found.category.id;
  };
  const person = (name: string) =>
    savePerson(
      deps,
      active,
      { id: key(), version: null },
      { name, phone: '', note: '', group: 'family', customGroup: '' },
    );
  return {
    ...ctx,
    cash,
    bank,
    card,
    dining: seeded('dining'),
    transport: seeded('transport'),
    salary: editor.categories.income.find((o) => o.category.seedKey === 'salary')!.category.id,
    ali: await person('Ali'),
    sara: await person('Sara'),
  };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function save(s: Setup, changes: Partial<TransactionForm>): Promise<EntryRef> {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
  return saveTransaction(
    s.deps,
    s.active,
    editor,
    { ...editor.form, walletId: s.cash.id, categoryId: s.dining, amount: '100', ...changes },
    key(),
  );
}

async function money(s: Setup) {
  const overview = await walletOverview(s.active);
  const snapshot = await s.active.session.snapshot();
  return {
    balances: overview.active.map((w) => [w.wallet.name, w.balanceMinor]),
    entries: snapshot.entries.length,
  };
}

const amounts = (panel: Awaited<ReturnType<typeof creditPanel>>) => {
  const totals = panel?.current?.totals;
  return totals
    ? {
        spent: totals.spent.amountMinor,
        payments: totals.payments.amountMinor,
        refunds: totals.refunds.amountMinor,
      }
    : null;
};

const pct = (personId: string, shareBp: number) => ({ personId, shareBp, shareMinor: null });
const amt = (personId: string, shareMinor: number) => ({ personId, shareBp: null, shareMinor });

describe('EP-040: attribution', () => {
  it('sets, changes and clears shares, posting nothing; a retry changes nothing', async () => {
    const s = await setup();
    const ref = await save(s, {});
    const before = await money(s);
    expect(
      await setTransactionAttribution(s.deps, s.active, ref.id, [
        pct(s.ali.id, 6000),
        pct(s.sara.id, 4000),
      ]),
    ).toBe(true);
    expect(
      await setTransactionAttribution(s.deps, s.active, ref.id, [
        pct(s.ali.id, 6000),
        pct(s.sara.id, 4000),
      ]),
    ).toBe(false);
    const view = await attributionOfTransaction(s.active, ref.id);
    expect(view?.attribution.status).toBe('ok');
    expect(view?.shares.map((x) => x.shareBp)).toEqual([6000, 4000]);
    await setTransactionAttribution(s.deps, s.active, ref.id, [amt(s.ali.id, 10000)]);
    expect((await attributionOfTransaction(s.active, ref.id))?.shares).toHaveLength(1);
    await setTransactionAttribution(s.deps, s.active, ref.id, []);
    expect((await attributionOfTransaction(s.active, ref.id))?.attribution.status).toBe('none');
    expect(await money(s)).toEqual(before);
  });

  it('refuses sets that do not add up, income, and an archived person', async () => {
    const s = await setup();
    const ref = await save(s, {});
    await expect(
      setTransactionAttribution(s.deps, s.active, ref.id, [pct(s.ali.id, 5000)]),
    ).rejects.toMatchObject({ problem: 'invalid', code: 'attribution:not100' });
    await expect(
      setTransactionAttribution(s.deps, s.active, ref.id, [amt(s.ali.id, 9999)]),
    ).rejects.toMatchObject({ code: 'attribution:notAmount' });
    const income = await save(s, { type: 'income', categoryId: s.salary });
    await expect(
      setTransactionAttribution(s.deps, s.active, income.id, [pct(s.ali.id, 10000)]),
    ).rejects.toBeInstanceOf(AttributionError);
    await s.active.session.people.archive(s.sara.id, s.sara.version);
    await expect(
      setTransactionAttribution(s.deps, s.active, ref.id, [pct(s.sara.id, 10000)]),
    ).rejects.toMatchObject({ problem: 'missingPerson' });
  });

  it('an amount edited after amount shares: Needs review, never rescaled, never negative (D7)', async () => {
    const s = await setup();
    const ref = await save(s, {});
    await setTransactionAttribution(s.deps, s.active, ref.id, [
      amt(s.ali.id, 7000),
      amt(s.sara.id, 3000),
    ]);
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    await saveTransaction(s.deps, s.active, editor, { ...editor.form, amount: '80' }, key());
    const view = await attributionOfTransaction(s.active, ref.id);
    expect(view?.attribution.status).toBe('needsReview');
    expect(view?.shares.map((x) => x.shareMinor)).toEqual([7000, 3000]);
    const family = await familySpending(s.active, {
      period: MONTH,
      currency: 'SAR',
      personIds: [],
      categoryIds: [],
      walletIds: [],
    });
    expect(family.spending.needsReviewCount).toBe(1);
    expect(family.spending.unallocated.netMinor).toBe(8000);
    expect(family.spending.byPerson.get(s.ali.id)?.netMinor ?? 0).toBe(0);
  });

  it('marks one person as the user in the household record; people records never change (D2, option A)', async () => {
    const s = await setup();
    const before = JSON.stringify(await s.active.session.people.list());
    await markSelf(s.deps, s.active, s.ali.id);
    await markSelf(s.deps, s.active, s.sara.id);
    expect(await s.active.session.household.selfPersonId()).toBe(s.sara.id);
    expect(JSON.stringify(await s.active.session.people.list())).toBe(before);
    const sara = (await s.active.session.people.get(s.sara.id))!;
    await savePerson(
      s.deps,
      s.active,
      { id: sara.id, version: sara.version },
      { name: 'Sara A', phone: '', note: '', group: 'family', customGroup: '' },
    );
    expect(await s.active.session.household.selfPersonId()).toBe(s.sara.id);
    const view = await familySpending(s.active, {
      period: MONTH,
      currency: 'SAR',
      personIds: [s.ali.id, s.sara.id],
      categoryIds: [],
      walletIds: [],
    });
    expect(view.people.filter((r) => r.isSelf).map((r) => r.personId)).toEqual([s.sara.id]);
    await markSelf(s.deps, s.active, null);
    expect(await s.active.session.household.selfPersonId()).toBeNull();
    await expect(markSelf(s.deps, s.active, s.cash.id)).rejects.toBeInstanceOf(AttributionError);
  });
});

describe('EP-058: the family view reconciles with S03 and S10', () => {
  it('rows + Not attributed + Unallocated = eligible spending; refunds follow shares', async () => {
    const s = await setup();
    const shared = await save(s, { amount: '100' });
    const aliOnly = await save(s, { amount: '30', categoryId: s.transport });
    await save(s, { amount: '20' });
    await setTransactionAttribution(s.deps, s.active, shared.id, [
      pct(s.ali.id, 5000),
      pct(s.sara.id, 5000),
    ]);
    await setTransactionAttribution(s.deps, s.active, aliOnly.id, [pct(s.ali.id, 10000)]);
    const editor = await openRefundEditor(s.deps, s.active, {
      action: 'create',
      originalId: shared.id,
    });
    await saveRefund(s.deps, s.active, editor, { ...editor.form, amount: '10' }, key());
    const view = await familySpending(s.active, {
      period: MONTH,
      currency: 'SAR',
      personIds: [],
      categoryIds: [],
      walletIds: [],
    });
    expect(view.spending.total).toEqual({ grossMinor: 15000, refundsMinor: 1000, netMinor: 14000 });
    expect(view.spending.byPerson.get(s.ali.id)).toEqual({
      grossMinor: 8000,
      refundsMinor: 500,
      netMinor: 7500,
    });
    expect(view.spending.byPerson.get(s.sara.id)?.netMinor).toBe(4500);
    expect(view.spending.notAttributed.netMinor).toBe(2000);
    expect(view.people.map((p) => p.name).sort()).toEqual(['Ali', 'Sara']);

    // S03 with the For filter lists Ali's expenses and the refund that follows them.
    const page = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse({ forPersonIds: [s.ali.id] }),
    );
    expect(page.rows.length).toBe(3);
    const none = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse({ forNotAttributed: true, types: ['expense'] }),
    );
    expect(none.rows.length).toBe(1);

    // Category filter: transport only.
    const transport = await familySpending(s.active, {
      period: MONTH,
      currency: 'SAR',
      personIds: [],
      categoryIds: [s.transport],
      walletIds: [],
    });
    expect(transport.spending.total.netMinor).toBe(3000);
    expect(transport.spending.byPerson.get(s.ali.id)?.netMinor).toBe(3000);
  });

  it('member budgets use the person share and stay out of "total budgeted" (D6)', async () => {
    const s = await setup();
    const shared = await save(s, { amount: '100' });
    await setTransactionAttribution(s.deps, s.active, shared.id, [
      pct(s.ali.id, 9000),
      pct(s.sara.id, 1000),
    ]);
    const before = await budgetMonth(s.active, '2026-11');
    const id = key();
    const input = {
      personId: s.ali.id,
      name: 'Ali pocket money',
      currency: 'SAR' as const,
      limitMinor: 10000,
      categoryIds: [],
      period: 'month' as const,
    };
    await saveMemberBudget(s.deps, s.active, id, null, input);
    await saveMemberBudget(s.deps, s.active, id, null, input); // retry: same record
    expect(await s.active.session.memberBudgets.list()).toHaveLength(1);
    const month = await memberBudgetMonth(s.active, '2026-11');
    expect(month.cards[0]?.use).toMatchObject({
      spentMinor: 9000,
      leftMinor: 1000,
      utilizationBp: 9000,
      status: 'approaching',
    });
    expect((await budgetMonth(s.active, '2026-11')).totals).toEqual(before.totals);
  });
});

describe('EP-041: cards and the credit panel', () => {
  it('cards are labels: no balance, at most last four digits, kind follows the wallet', async () => {
    const s = await setup();
    const before = await money(s);
    const debit = await saveCard(s.deps, s.active, key(), null, {
      walletId: s.bank.id,
      kind: 'debit',
      nickname: 'Mada',
      network: 'mada',
      last4: '1234',
      expiryMonth: 2,
      expiryYear: 2026,
    });
    await expect(
      saveCard(s.deps, s.active, key(), null, {
        walletId: s.bank.id,
        kind: 'debit',
        nickname: 'Full 4111 1111 1111 1111',
        network: 'visa',
        last4: null,
        expiryMonth: null,
        expiryYear: null,
      }),
    ).rejects.toBeTruthy();
    await expect(
      saveCard(s.deps, s.active, key(), null, {
        walletId: s.cash.id,
        kind: 'debit',
        nickname: 'Cash card',
        network: 'other',
        last4: null,
        expiryMonth: null,
        expiryYear: null,
      }),
    ).rejects.toBeInstanceOf(CardError);
    expect(await money(s)).toEqual(before);

    const ref = await save(s, { walletId: s.bank.id });
    await setTransactionCard(s.deps, s.active, ref.id, debit.id);
    expect(await setTransactionCard(s.deps, s.active, ref.id, debit.id)).toBe(false);
    const byCard = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse({ cardIds: [debit.id] }),
    );
    expect(byCard.rows.map((r) => r.ref.id)).toEqual([ref.id]);
    const other = await save(s, {});
    await expect(setTransactionCard(s.deps, s.active, other.id, debit.id)).rejects.toMatchObject({
      problem: 'notPayable',
    });
    // A bank wallet holding a debit card cannot become cash or credit.
    await expect(
      updateWallet(s.deps, s.active, (await s.active.session.wallets.get(s.bank.id))!, {
        name: 'Bank',
        type: 'cash',
      }),
    ).rejects.toMatchObject({ problem: 'cardsOfOtherKind' });
  });

  it('credit terms only on a credit wallet; the panel follows O2', async () => {
    const s = await setup();
    await expect(
      updateWallet(s.deps, s.active, s.bank, {
        name: 'Bank',
        type: 'bank',
        details: { creditLimitMinor: 100000 },
      }),
    ).rejects.toBeInstanceOf(WalletError);
    const visa = await updateWallet(s.deps, s.active, s.card, {
      name: 'Visa',
      type: 'credit',
      details: {
        bankName: 'My bank',
        creditLimitMinor: 500000,
        statementDay: 1,
        paymentDueDay: 20,
      },
    });
    // Option A: the terms are their own record; the wallet record keeps its shape.
    expect('creditLimitMinor' in visa).toBe(false);
    const details = (await walletDetailsOf(s.active, s.card.id))!;
    expect(details.creditLimitMinor).toBe(500000);
    // Untouched save writes nothing new.
    await updateWallet(s.deps, s.active, visa, { name: 'Visa', type: 'credit' });
    expect((await s.active.session.walletDetails.get(s.card.id))?.version).toBe(details.version);
    await save(s, { walletId: s.card.id, amount: '300' });
    const panel = await creditPanel(s.deps, s.active, s.card.id);
    expect(panel?.cycle?.lastStatement).toBe('2026-11-01');
    expect(panel?.figures).toMatchObject({
      outstandingMinor: 30000,
      availableMinor: 470000,
      statementBalanceMinor: 0,
      leftToPayMinor: 0,
    });
    expect(await creditPanel(s.deps, s.active, s.cash.id)).toBeNull();
  });
});

describe('EP-040, EP-041 PR B: For and the card on S04', () => {
  it('saves For with the record, refuses a set that does not add up before writing anything', async () => {
    const s = await setup();
    const before = await money(s);
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    const form = {
      ...editor.form,
      walletId: s.cash.id,
      categoryId: s.dining,
      amount: '100',
    };
    await expect(
      saveTransaction(
        s.deps,
        s.active,
        editor,
        {
          ...form,
          forShares: {
            mode: 'percent',
            lines: [
              { personId: s.ali.id, share: '60' },
              { personId: s.sara.id, share: '30' },
            ],
          },
        },
        key(),
      ),
    ).rejects.toMatchObject({ problem: 'for' });
    expect(await money(s)).toEqual(before);
    const ref = await saveTransaction(
      s.deps,
      s.active,
      editor,
      {
        ...form,
        forShares: {
          mode: 'amount',
          lines: [
            { personId: s.ali.id, share: '70' },
            { personId: s.sara.id, share: '30.00' },
          ],
        },
      },
      key(),
    );
    const view = await attributionOfTransaction(s.active, ref.id);
    expect(view?.shares.map((x) => [x.shareMinor, x.shareBp])).toEqual([
      [7000, null],
      [3000, null],
    ]);
    // Reopened, the form shows the set; an unchanged save changes no link.
    const again = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    expect(again.form.forShares).toEqual({
      mode: 'amount',
      lines: [
        { personId: s.ali.id, share: '70.00' },
        { personId: s.sara.id, share: '30.00' },
      ],
    });
    const links = await s.active.session.links.listBySource(ref.id);
    await saveTransaction(s.deps, s.active, again, again.form, key());
    expect(await s.active.session.links.listBySource(ref.id)).toEqual(links);
    // No lines clears it.
    await saveTransaction(
      s.deps,
      s.active,
      again,
      { ...again.form, forShares: { mode: 'percent', lines: [] } },
      key(),
    );
    expect((await attributionOfTransaction(s.active, ref.id))?.attribution.status).toBe('none');
    // Income carries no For.
    const incomeEditor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    await expect(
      saveTransaction(
        s.deps,
        s.active,
        incomeEditor,
        {
          ...incomeEditor.form,
          type: 'income',
          walletId: s.cash.id,
          categoryId: s.salary,
          amount: '10',
          forShares: { mode: 'percent', lines: [{ personId: s.ali.id, share: '100' }] },
        },
        key(),
      ),
    ).rejects.toMatchObject({ problem: 'for' });
  });

  it('saves the card of the wallet, refuses another wallet card, keeps balances unchanged', async () => {
    const s = await setup();
    const card = await saveCard(s.deps, s.active, key(), null, {
      walletId: s.bank.id,
      kind: 'debit',
      nickname: 'Mada',
      network: 'mada',
      last4: '1234',
      expiryMonth: 1,
      expiryYear: 2020,
    });
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    expect(editor.cards?.find((c) => c.card.id === card.id)?.expired).toBe(true);
    const form = { ...editor.form, categoryId: s.dining, amount: '25', cardId: card.id };
    await expect(
      saveTransaction(s.deps, s.active, editor, { ...form, walletId: s.cash.id }, key()),
    ).rejects.toMatchObject({ problem: 'card' });
    const before = await money(s);
    // An expired card still saves (Batch 11 amendment); the screen only warns.
    const ref = await saveTransaction(
      s.deps,
      s.active,
      editor,
      { ...form, walletId: s.bank.id },
      key(),
    );
    expect((await money(s)).entries).toBe(before.entries + 1);
    const again = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    expect(again.form.cardId).toBe(card.id);
    await saveTransaction(s.deps, s.active, again, { ...again.form, cardId: '' }, key());
    const after = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    expect(after.form.cardId).toBe('');
  });
});

describe('EP-041 PR B: the S07 form, cycle totals and the due reminder', () => {
  it('checks each field before anything is written; a full number never reaches the wallet', async () => {
    const s = await setup();
    const form = walletDetailsFormOf(null, s.card);
    expect(form).toEqual({
      bankName: '',
      accountLast4: '',
      creditLimit: '',
      statementDay: '',
      paymentDueDay: '',
      dueReminderDaysBefore: null,
    });
    const bad = (changes: Partial<typeof form>, type = 'credit') => {
      try {
        walletDetailsInputOf({ ...form, ...changes }, type, 'SAR');
        return null;
      } catch (error) {
        return error instanceof WalletError ? error.problem : 'other';
      }
    };
    expect(bad({ bankName: '1234 5678 9012 3456' })).toBe('bankName');
    expect(bad({ bankName: 'SA03 8000 0000 6080 1016 7519' })).toBe('bankName');
    expect(bad({ accountLast4: '123' })).toBe('accountLast4');
    expect(bad({ creditLimit: '-5' })).toBe('creditLimit');
    expect(bad({ creditLimit: '1.234' })).toBe('creditLimit');
    expect(bad({ statementDay: '32' })).toBe('statementDay');
    expect(bad({ paymentDueDay: '20' })).toBe('statementDay');
    expect(bad({ paymentDueDay: '0', statementDay: '1' })).toBe('paymentDueDay');
    // A bank wallet sends no credit terms, whatever the form holds.
    expect(walletDetailsInputOf({ ...form, creditLimit: '5000' }, 'bank', 'SAR')).toEqual({
      bankName: null,
      accountLast4: null,
    });
    expect(
      walletDetailsInputOf(
        { ...form, creditLimit: '5000.5', statementDay: '1', paymentDueDay: '20' },
        'credit',
        'SAR',
      ),
    ).toMatchObject({ creditLimitMinor: 500050, statementDay: 1, paymentDueDay: 20 });
    // The wallet keeps its name when the details are refused.
    await expect(
      updateWallet(s.deps, s.active, s.card, {
        name: 'Renamed',
        type: 'credit',
        details: { bankName: '4111111111111111' },
      }),
    ).rejects.toMatchObject({ problem: 'bankName' });
    expect((await s.active.session.wallets.get(s.card.id))?.name).toBe('Visa');
    expect(await s.active.session.walletDetails.get(s.card.id)).toBeNull();
    // The form shows a stored limit as exact text.
    await updateWallet(s.deps, s.active, s.card, {
      name: 'Visa',
      type: 'credit',
      details: { creditLimitMinor: 500005 },
    });
    expect(
      walletDetailsFormOf(await walletDetailsOf(s.active, s.card.id), s.card).creditLimit,
    ).toBe('5000.05');
  });

  it('each cycle figure equals the rows its S03 filter lists; transfers out and adjustments in none', async () => {
    const s = await setup();
    await updateWallet(s.deps, s.active, s.card, {
      name: 'Visa',
      type: 'credit',
      details: { statementDay: 1, paymentDueDay: 20 },
    });
    const at = (day: string) => `2026-11-0${day}T12:00`;
    // Spending: a purchase, and a fee charged when cash is drawn from the card (ADR-003).
    const purchase = await save(s, { walletId: s.card.id, amount: '120', localDateTime: at('2') });
    await save(s, {
      type: 'transfer',
      walletId: s.card.id,
      destinationWalletId: s.cash.id,
      categoryId: '',
      amount: '200',
      fee: '5',
      localDateTime: at('2'),
    });
    // A purchase voided, and one excluded from the balance: no cash moved.
    const voided = await save(s, { walletId: s.card.id, amount: '77', localDateTime: at('3') });
    await voidEntry(s.deps, s.active, await entryDetail(s.active, voided), key());
    await save(s, {
      walletId: s.card.id,
      amount: '66',
      excludeFromBalance: true,
      localDateTime: at('3'),
    });
    // Payments: a repayment from the bank, and a credit (cashback) to the card.
    await save(s, {
      type: 'transfer',
      walletId: s.bank.id,
      destinationWalletId: s.card.id,
      categoryId: '',
      amount: '150',
      localDateTime: at('3'),
    });
    await save(s, {
      type: 'income',
      walletId: s.card.id,
      categoryId: s.salary,
      amount: '10',
      localDateTime: at('3'),
    });
    // A cash refund of the purchase into the card.
    const refundEditor = await openRefundEditor(s.deps, s.active, {
      action: 'create',
      originalId: purchase.id,
    });
    await saveRefund(
      s.deps,
      s.active,
      refundEditor,
      { ...refundEditor.form, amount: '20', walletId: s.card.id },
      key(),
    );
    // A balance adjustment, neither spending nor a payment.
    const card = await s.active.session.wallets.get(s.card.id);
    if (!card) throw new Error('no card');
    const overview = await walletOverview(s.active);
    const balance = overview.active.find((w) => w.wallet.id === s.card.id)?.balanceMinor ?? 0;
    await adjustWalletBalance(s.deps, s.active, card, String((balance - 900) / 100), key());

    const panel = await creditPanel(s.deps, s.active, s.card.id);
    const current = panel?.current;
    if (!current) throw new Error('no cycle');
    // Purchase 120 + fee 5; the cash advance (200), voided 77, excluded 66 and the adjustment out.
    expect(amounts(panel)).toEqual({ spent: 12500, payments: 16000, refunds: 2000 });
    for (const figure of [current.totals.spent, current.totals.payments, current.totals.refunds]) {
      const rows = (await transactionHistory(s.active, figure.filter)).items;
      const direction = figure.filter.walletCash ?? 'out';
      let sum = 0;
      for (const row of rows) {
        const cash = walletCashMinor(row, direction, [s.card.id]);
        expect(cash).not.toBeNull();
        sum += cash ?? 0;
      }
      expect(sum).toBe(figure.amountMinor);
    }
    // The link carries the same filter, so S03 opens on exactly these rows.
    expect(historyFilterFromParams(historyFilterToParams(current.totals.payments.filter))).toEqual(
      current.totals.payments.filter,
    );
    // The statement figures are unchanged by the cycle rules (O2).
    expect(panel?.figures.outstandingMinor).toBe(-balance + 900);
  });

  it('cycle totals and the due reminder follow the last statement; paid means no reminder', async () => {
    const s = await setup();
    await updateWallet(s.deps, s.active, s.card, {
      name: 'Visa',
      type: 'credit',
      details: { statementDay: 1, paymentDueDay: 20, dueReminderDaysBefore: 2 },
    });
    await save(s, { walletId: s.card.id, amount: '300', localDateTime: '2026-10-15T12:00' });
    await save(s, { walletId: s.card.id, amount: '40', localDateTime: '2026-11-02T12:00' });
    const before = await money(s);
    let notices = (await reminderNotices(s.deps, s.active)).filter((r) => r.kind === 'cardDue');
    expect(notices.map((r) => [r.date, r.daysBefore, r.title])).toEqual([
      ['2026-11-20', 2, 'Visa'],
    ]);
    const panel = await creditPanel(s.deps, s.active, s.card.id);
    expect(panel?.current?.from).toBe('2026-11-02');
    expect(panel?.current?.to).toBe('2026-11-04');
    expect(amounts(panel)).toEqual({ spent: 4000, payments: 0, refunds: 0 });
    // A payment of the statement balance: "Paid", so the reminder of that due date goes.
    await save(s, {
      type: 'transfer',
      walletId: s.bank.id,
      destinationWalletId: s.card.id,
      categoryId: '',
      amount: '300',
      localDateTime: '2026-11-03T12:00',
    });
    const paid = await creditPanel(s.deps, s.active, s.card.id);
    expect(paid?.figures.leftToPayMinor).toBe(0);
    expect(amounts(paid)).toEqual({ spent: 4000, payments: 30000, refunds: 0 });
    notices = (await reminderNotices(s.deps, s.active)).filter((r) => r.kind === 'cardDue');
    expect(notices).toEqual([]);
    // Reminders never post (ADR-043): only the payment added entries.
    expect((await money(s)).entries).toBe(before.entries + 2);
  });
});

describe('EP-040 PR B: S14, S08 member budget form, S03 marks and S05', () => {
  it('shows each person their part, marks Me, and saves a member budget from its form', async () => {
    const s = await setup();
    await markSelf(s.deps, s.active, s.ali.id);
    const ref = await save(s, {
      amount: '100',
      forShares: {
        mode: 'percent',
        lines: [
          { personId: s.ali.id, share: '33.33' },
          { personId: s.sara.id, share: '66.67' },
        ],
      },
    });
    const ali = await personMonthSpending(s.active, s.ali.id, '2026-11');
    expect(ali.isSelf).toBe(true);
    expect(ali.byCurrency).toEqual([
      { currency: 'SAR', figures: { grossMinor: 3333, refundsMinor: 0, netMinor: 3333 } },
    ]);
    const sara = await personMonthSpending(s.active, s.sara.id, '2026-11');
    expect(sara.selfName).toBe('Ali');
    expect(sara.byCurrency[0]?.figures.netMinor).toBe(6667);
    expect((await peopleView(s.active, '2026-11-04')).selfPersonId).toBe(s.ali.id);

    // S05: names, shares and parts; S03: the For mark, and the chosen person's part.
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction') throw new Error('not a transaction');
    expect(detail.forStatus).toBe('ok');
    expect(detail.forShares.map((x) => [x.name, x.isSelf, x.partMinor])).toEqual([
      ['Ali', true, 3333],
      ['Sara', false, 6667],
    ]);
    const page = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse({ forPersonIds: [s.sara.id] }),
    );
    expect(page.rows.map((r) => [r.forPeople, r.forMatchingMinor])).toEqual([
      [
        [
          { name: 'Ali', isSelf: true },
          { name: 'Sara', isSelf: false },
        ],
        6667,
      ],
    ]);

    // The form refuses a missing person or amount before writing, then saves once per id.
    const editor = await openMemberBudgetEditor(s.active, null, s.sara.id);
    expect(editor.form.personId).toBe(s.sara.id);
    expect(editor.people.map((p) => p.name)).toEqual(['Ali', 'Sara']);
    const id = key();
    await expect(
      saveMemberBudgetForm(s.deps, s.active, id, editor, { ...editor.form, personId: '' }),
    ).rejects.toMatchObject({ problem: 'person' });
    await expect(
      saveMemberBudgetForm(s.deps, s.active, id, editor, { ...editor.form, amount: '0' }),
    ).rejects.toMatchObject({ problem: 'amount' });
    const form = { ...editor.form, name: 'Sara', amount: '500' };
    await saveMemberBudgetForm(s.deps, s.active, id, editor, form);
    await saveMemberBudgetForm(s.deps, s.active, id, editor, form);
    expect((await s.active.session.memberBudgets.list()).map((b) => b.limitMinor)).toEqual([50000]);
    const month = await personMonthSpending(s.active, s.sara.id, '2026-11');
    expect(month.budgets.map((c) => c.use.spentMinor)).toEqual([6667]);
    expect(month.budgets.map((c) => c.isSelf)).toEqual([false]);
  });
});

describe('EP-058 PR B: S22 order and per-person details', () => {
  it('puts Me first, then Family by amount, and adds up top categories and the trend', async () => {
    const s = await setup();
    const omar = await savePerson(
      s.deps,
      s.active,
      { id: key(), version: null },
      { name: 'Omar', phone: '', note: '', group: 'friends', customGroup: '' },
    );
    await markSelf(s.deps, s.active, s.sara.id);
    const one = await save(s, { amount: '100' });
    const two = await save(s, { amount: '40', categoryId: s.transport });
    const three = await save(s, { amount: '500' });
    await setTransactionAttribution(s.deps, s.active, one.id, [pct(s.ali.id, 10000)]);
    await setTransactionAttribution(s.deps, s.active, two.id, [pct(s.sara.id, 10000)]);
    await setTransactionAttribution(s.deps, s.active, three.id, [pct(omar.id, 10000)]);
    const query = {
      period: MONTH,
      currency: 'SAR' as const,
      personIds: [],
      categoryIds: [],
      walletIds: [],
    };
    const view = await familySpending(s.active, query);
    expect(view.people.map((p) => [p.name, p.isSelf])).toEqual([
      ['Sara', true],
      ['Ali', false],
      ['Omar', false],
    ]);
    const ali = await familyPersonDetail(s.active, query, s.ali.id);
    expect(ali.topCategories.map((c) => c.netMinor)).toEqual([10000]);
    expect(ali.trend.map((m) => m.month)).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
    expect(ali.trend.at(-1)?.netMinor).toBe(10000);
    // A category filter keeps the details to it.
    const transportOnly = await familyPersonDetail(
      s.active,
      { ...query, categoryIds: [s.transport] },
      s.ali.id,
    );
    expect(transportOnly.topCategories).toEqual([]);
    expect(transportOnly.trend.at(-1)?.netMinor).toBe(0);
  });
});

describe('EP-040 PR B: S29 by person (D9)', () => {
  it('adds the rows, Not attributed and Unallocated up to the event net spending', async () => {
    const s = await setup();
    const trip = await saveEvent(
      s.deps,
      s.active,
      { id: key(), version: null },
      {
        name: 'Trip',
        startDate: '2026-11-01',
        endDate: '2026-11-10',
        note: '',
        budget: '',
        budgetCurrency: '',
        participantIds: [],
      },
    );
    const shared = await save(s, { amount: '90' });
    const plain = await save(s, { amount: '15' });
    for (const ref of [shared, plain]) {
      await setTransactionLabels(s.deps, s.active, ref.id, { eventId: trip.id });
    }
    expect((await eventDetail(s.deps, s.active, trip.id))?.byPerson).toEqual([]);
    await setTransactionAttribution(s.deps, s.active, shared.id, [
      pct(s.ali.id, 5000),
      pct(s.sara.id, 5000),
    ]);
    const editor = await openRefundEditor(s.deps, s.active, {
      action: 'create',
      originalId: shared.id,
    });
    await saveRefund(s.deps, s.active, editor, { ...editor.form, amount: '10' }, key());
    const detail = await eventDetail(s.deps, s.active, trip.id);
    const sar = detail?.byPerson[0];
    expect(sar?.rows.map((r) => [r.name, r.figures.netMinor])).toEqual([
      ['Ali', 4000],
      ['Sara', 4000],
    ]);
    expect(sar?.notAttributed.netMinor).toBe(1500);
    const net = detail?.summary.currencies[0];
    expect(sar?.total.netMinor).toBe(9500);
    expect(net && net.grossMinor - net.refundsMinor).toBe(9500);
  });
});

describe('backups (format 8)', () => {
  const PASS = 'correct horse battery';
  const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

  it('carry member budgets, cards, terms, shares and the self mark; older ones restore with none', async () => {
    const a = await setup();
    expect(BACKUP_FORMAT).toBeGreaterThanOrEqual(8);
    const ref = await save(a, {});
    await setTransactionAttribution(a.deps, a.active, ref.id, [pct(a.ali.id, 10000)]);
    await markSelf(a.deps, a.active, a.ali.id);
    await saveMemberBudget(a.deps, a.active, key(), null, {
      personId: a.ali.id,
      name: 'Ali',
      currency: 'SAR',
      limitMinor: 5000,
      categoryIds: [],
      period: 'month',
    });
    const debit = await saveCard(a.deps, a.active, key(), null, {
      walletId: a.bank.id,
      kind: 'debit',
      nickname: 'Mada',
      network: 'mada',
      last4: '1234',
      expiryMonth: null,
      expiryYear: null,
    });
    await updateWallet(a.deps, a.active, a.card, {
      name: 'Visa',
      type: 'credit',
      details: { creditLimitMinor: 100000, statementDay: 3 },
    });
    const opened = await openBackup(
      bytesSource((await createBackup(a.deps, a.active, PASS, crypto)).parts),
      PASS,
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x401000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    expect((await restored.session.memberBudgets.list()).map((x) => x.name)).toEqual(['Ali']);
    expect((await restored.session.cards.list()).map((x) => x.id)).toEqual([debit.id]);
    expect((await restored.session.walletDetails.get(a.card.id))?.creditLimitMinor).toBe(100000);
    expect(await restored.session.household.selfPersonId()).toBe(a.ali.id);
    expect((await attributionOfTransaction(restored, ref.id))?.shares).toHaveLength(1);

    const snapshot = await a.active.session.snapshot();
    const records: Record<string, unknown> = { ...snapshot.records };
    const versions: Record<string, number> = { ...KNOWN_SCHEMA_VERSIONS };
    for (const table of ['member_budgets', 'payment_cards', 'wallet_details', 'household']) {
      delete records[table];
      delete versions[table];
    }
    const text = await sealBackup(
      {
        profileId: a.active.session.profileId,
        snapshot: { ...snapshot, records: records as never },
        attachments: [],
      },
      PASS,
      crypto,
      { format: 2, tableVersions: versions, createdAt: '2026-11-30T09:00:00.000Z' },
    );
    const c = await onboardedProfile('SAR', 'Asia/Riyadh', 0x402000);
    await resetData(c.deps, c.active);
    const older = await restoreBackup(c.deps, null, await openBackup(text, PASS));
    expect(await older.session.memberBudgets.list({ includeArchived: true })).toEqual([]);
    expect(await older.session.cards.list()).toEqual([]);
    expect((await walletOverview(older)).active).toHaveLength(3);
  });
});

describe('CSV: the for column (D8)', () => {
  it('round trips shares, previews new people once, matches existing ones, and repeats safely', async () => {
    const a = await setup();
    const shared = await save(a, { amount: '100' });
    const fixed = await save(a, { amount: '30' });
    await save(a, { amount: '5' });
    await setTransactionAttribution(a.deps, a.active, shared.id, [
      pct(a.ali.id, 6667),
      pct(a.sara.id, 3333),
    ]);
    await setTransactionAttribution(a.deps, a.active, fixed.id, [
      amt(a.ali.id, 1000),
      amt(a.sara.id, 2000),
    ]);
    const file = await exportCsv(a.deps, a.active);
    expect(file.text).toContain('Ali=66.67%; Sara=33.33%');
    expect(file.text).toContain('Ali=10.00; Sara=20.00');

    // A profile that already has " ali " but no Sara: Sara is new, Ali is matched, not doubled.
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x403000);
    await savePerson(
      b.deps,
      b.active,
      { id: uuid(0x403f00), version: null },
      { name: ' ali ', phone: '', note: '', group: 'family', customGroup: '' },
    );
    const plan = await planImport(b.active, file.text);
    expect(plan.lines.filter((l) => l.outcome.kind === 'error')).toEqual([]);
    expect(plan.newPeople).toEqual(['Sara']);
    expect((await applyImport(b.deps, b.active, plan)).failed).toEqual([]);
    const people = await b.active.session.people.list();
    expect(people.map((p) => p.name).sort()).toEqual(['Sara', 'ali']);
    const view = await familySpending(b.active, {
      period: MONTH,
      currency: 'SAR',
      personIds: [],
      categoryIds: [],
      walletIds: [],
    });
    const ali = people.find((p) => p.name === 'ali')!;
    expect(view.spending.byPerson.get(ali.id)?.netMinor).toBe(6667 + 1000);
    expect(view.spending.notAttributed.netMinor).toBe(500);

    // The same file again: every row is a duplicate, no person is made.
    const again = await planImport(b.active, file.text);
    expect(again.newPeople).toEqual([]);
    expect(again.counts.new).toBe(0);
    await applyImport(b.deps, b.active, again);
    expect(await b.active.session.people.list()).toHaveLength(2);
  });

  it('refuses rows that do not add up, are on income, or name a shared or archived name', async () => {
    const s = await setup();
    await savePerson(
      s.deps,
      s.active,
      { id: key(), version: null },
      { name: 'Sara', phone: '', note: '', group: 'family', customGroup: '' },
    );
    const header = 'type,local_date,wallet,currency,amount,category,for';
    const text = [
      header,
      'expense,2026-11-04,Cash,SAR,10.00,Dining,Ali=50%',
      'income,2026-11-04,Cash,SAR,10.00,Salary,Ali=100%',
      'expense,2026-11-04,Cash,SAR,10.00,Dining,Sara=100%',
      'expense,2026-11-04,Cash,SAR,10.00,Dining,Ali=4.00; Omar=6.00',
      'expense,2026-11-04,Cash,SAR,10.00,Dining,Ali=60%; Omar=4.00',
    ].join('\n');
    const plan = await planImport(s.active, text);
    expect(plan.lines.map((l) => (l.outcome.kind === 'error' ? l.outcome.problem : 'ok'))).toEqual([
      'for',
      'for',
      'for',
      'ok',
      'for',
    ]);
    expect(plan.newPeople).toEqual(['Omar']);
  });
});
