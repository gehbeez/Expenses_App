import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTORY_FILTER,
  TransactionError,
  budgetMonth,
  categoryOverview,
  createWallet,
  dashboard,
  entryDetail,
  historyDays,
  linkRefundTo,
  loadRefundLines,
  openBudgetEditor,
  openRefundEditor,
  openTransactionEditor,
  previewRefundApplied,
  refundDetail,
  refundIssueOf,
  refundLinkOptions,
  saveRefund,
  transactionHistory,
  voidEntry,
  voidTransferWithFeeRefunds,
  recordRefund,
  refundProblemOf,
  refundSummary,
  saveBudget,
  saveTransaction,
  statisticsView,
  updateCategory,
  voidRefund,
  walletDetail,
} from '../src/index.ts';
import { categoryName } from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf000;
const key = () => uuid(n++);

const when = (date: string) => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
});

// ADR-025 through the real SQLite adapter: refunds reach every figure, and income never moves.
async function setup() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const wallet = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const list = () => active.session.categories.list({ includeArchived: true });
  const seeded = async (seed: string) => {
    const found = (await list()).find((c) => c.seedKey === seed);
    if (!found) throw new Error(`no ${seed}`);
    return found;
  };
  const groceries = await seeded('groceries');
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const ref = await saveTransaction(
    deps,
    active,
    editor,
    { ...editor.form, amount: '300', walletId: wallet.id, categoryId: groceries.id },
    key(),
  );
  const jacket = await active.session.transactions.get(ref.id);
  if (!jacket) throw new Error('no expense');
  const refund = (amountMinor: number, extra = {}) =>
    recordRefund(
      deps,
      active,
      {
        refundId: key(),
        walletId: wallet.id,
        amountMinor,
        originalTransactionId: jacket.id,
        categoryId: null,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        ...when(jacket.occurredLocalDate),
        ...extra,
      },
      key(),
    );
  const month = jacket.occurredLocalDate.slice(0, 7);
  const editorB = await openBudgetEditor(active, null);
  await saveBudget(deps, active, editorB, {
    name: 'Groceries',
    amount: '500',
    currency: 'SAR',
    categoryIds: [groceries.id],
  });
  const stats = () =>
    statisticsView(deps, active, {
      range: {
        kind: 'custom',
        period: { from: `${month}-01`, to: `${month}-28` },
      },
      currency: 'SAR',
      walletIds: [],
      categoryIds: [],
      unit: 'month',
    });
  const balance = async () => (await walletDetail(active, wallet.id)).balanceMinor;
  return { ...ctx, wallet, jacket, groceries, refund, month, stats, balance, seeded };
}

describe('refunds through the application (ADR-025)', () => {
  it('the catalog scenario: 100, then 50 back on a 300 expense', async () => {
    const { active, jacket, refund, month, stats, balance } = await setup();
    await refund(10000);
    await refund(5000);
    expect(await balance()).toBe(85000);
    const summary = await refundSummary(active, jacket);
    expect(summary).toMatchObject({ refundedMinor: 15000, refundableMinor: 15000 });
    expect(summary.refunds).toHaveLength(2);

    const { stats: s } = await stats();
    expect(s).toMatchObject({
      grossExpenseMinor: 30000,
      refundsMinor: 15000,
      expenseMinor: 15000,
      incomeMinor: 0,
    });
    const budget = await budgetMonth(active, month);
    expect(budget.cards[0]).toMatchObject({ spentMinor: 15000, remainingMinor: 35000 });
    expect(budget.totals[0]?.spentMinor).toBe(15000);
  });

  it('voiding restores every figure', async () => {
    const { deps, active, refund, month, stats, balance } = await setup();
    const before = (await stats()).stats;
    const made = await refund(10000);
    await voidRefund(deps, active, made, key());
    expect(await balance()).toBe(70000);
    expect((await stats()).stats).toEqual(before);
    expect((await budgetMonth(active, month)).cards[0]?.spentMinor).toBe(30000);
  });

  it('an excessive refund is rejected with a named problem, and changes nothing', async () => {
    const { refund, balance, stats } = await setup();
    const error = await refund(30001).catch((e: unknown) => e);
    expect(refundProblemOf(error)).toBe('overCap');
    expect(await balance()).toBe(70000);
    expect((await stats()).stats?.refundsMinor).toBe(0);
    expect(refundProblemOf(new Error('other'))).toBeNull();
  });

  it('a retry with the same key posts nothing', async () => {
    const { deps, active, wallet, jacket, balance } = await setup();
    const payload = {
      refundId: key(),
      walletId: wallet.id,
      amountMinor: 100,
      originalTransactionId: jacket.id,
      categoryId: null,
      appliedAmountMinor: null,
      rate: null,
      rateDate: null,
      note: null,
      ...when(jacket.occurredLocalDate),
    };
    const k = key();
    await recordRefund(deps, active, payload, k);
    await recordRefund(deps, active, payload, k);
    expect(await balance()).toBe(70100);
    expect(await active.session.refunds.list()).toHaveLength(1);
  });

  it('follows a category move, without double counting (ADR-020, ADR-036)', async () => {
    const { deps, active, refund, groceries, seeded, month, stats } = await setup();
    await refund(10000);
    const transport = await seeded('transport');
    await updateCategory(deps, active, groceries, {
      name: categoryName(groceries, 'en'),
      parentId: transport.id,
      icon: groceries.icon,
      color: groceries.color,
    });
    const { stats: s } = await stats();
    const group = s?.expense.find((c) => c.categoryId === transport.id);
    expect(group?.totalMinor).toBe(20000);
    expect(group?.subcategories).toEqual([{ categoryId: groceries.id, totalMinor: 20000 }]);
    expect(s?.expense).toHaveLength(1);
    const lines = await loadRefundLines(active);
    expect(lines[0]?.categoryId).toBe(groceries.id);
    const usage = (await budgetMonth(active, month)).cards[0];
    expect(usage?.spentMinor).toBe(20000);
    await expect(categoryOverview(active)).resolves.toBeTruthy();
  });

  it('reads an original from an earlier month, so a budget counts the refund', async () => {
    const { active, refund, jacket, month } = await setup();
    const year = Number(jacket.occurredLocalDate.slice(0, 4));
    const next = `${String(year + 1)}-01`;
    await refund(10000, when(`${next}-15`));
    const later = await budgetMonth(active, next);
    expect(later.cards[0]).toMatchObject({
      spentMinor: -10000,
      remainingMinor: 60000,
      utilizationBp: 0,
      status: 'onTrack',
    });
    expect((await budgetMonth(active, month)).cards[0]?.spentMinor).toBe(30000);
    const card = later.cards[0];
    expect(card?.breakdown ?? []).toEqual([]);
  });

  it('the dashboard reports gross, refunds and net, and a refund posts to the ledger once', async () => {
    const { deps, active, wallet, refund, jacket } = await setup();
    await refund(10000);
    const month = {
      from: `${jacket.occurredLocalDate.slice(0, 7)}-01`,
      to: jacket.occurredLocalDate,
    };
    const view = await dashboard(deps, active, { kind: 'custom', period: month }, 'SAR');
    expect(view.summary).toMatchObject({
      grossExpenseMinor: 30000,
      refundsMinor: 10000,
      expenseMinor: 20000,
      incomeMinor: 0,
    });
    expect(view.summary?.closingMinor).toBe(80000);
    const entries = await active.session.wallets.entries(wallet.id);
    expect(entries.filter((e) => e.entryType === 'REFUND')).toHaveLength(1);
  });
});

describe('refund screens (EP-063 PR B)', () => {
  const ledgerRows = async (active: Awaited<ReturnType<typeof setup>>['active'], id: string) =>
    (await active.session.wallets.entries(id)).length;

  it('S04 saves a partial linked refund: the wallet defaults and the refundable amount shows', async () => {
    const { deps, active, wallet, jacket, balance } = await setup();
    const editor = await openRefundEditor(deps, active, {
      action: 'create',
      originalId: jacket.id,
    });
    expect(editor.form.walletId).toBe(wallet.id);
    expect(editor.original?.refundableMinor).toBe(30000);
    const saved = await saveRefund(deps, active, editor, { ...editor.form, amount: '40' }, key());
    expect(saved.originalTransactionId).toBe(jacket.id);
    expect(saved.categoryId).toBeNull();
    expect(await balance()).toBe(74000);
    const next = await openRefundEditor(deps, active, { action: 'create', originalId: jacket.id });
    expect(next.original?.refundableMinor).toBe(26000);
  });

  it('a repeated save posts once, and an over-cap save changes nothing', async () => {
    const { deps, active, wallet, jacket, balance } = await setup();
    const editor = await openRefundEditor(deps, active, {
      action: 'create',
      originalId: jacket.id,
    });
    const form = { ...editor.form, amount: '40' };
    const k = key();
    await saveRefund(deps, active, editor, form, k);
    const rows = await ledgerRows(active, wallet.id);
    await saveRefund(deps, active, editor, form, k);
    expect(await ledgerRows(active, wallet.id)).toBe(rows);
    const again = await openRefundEditor(deps, active, { action: 'create', originalId: jacket.id });
    const over = saveRefund(deps, active, again, { ...again.form, amount: '260.01' }, key());
    await expect(over.catch(refundIssueOf)).resolves.toBe('overCap');
    expect(await balance()).toBe(74000);
  });

  it('the form names its problems before posting anything', async () => {
    const { deps, active, jacket } = await setup();
    const linked = await openRefundEditor(deps, active, {
      action: 'create',
      originalId: jacket.id,
    });
    const issue = (editor: typeof linked, form: Partial<typeof linked.form>) =>
      saveRefund(deps, active, editor, { ...editor.form, ...form }, key()).catch(refundIssueOf);
    await expect(issue(linked, { amount: '' })).resolves.toBe('amount');
    await expect(issue(linked, { amount: '1', walletId: '' })).resolves.toBe('wallet');
    await expect(issue(linked, { amount: '1', localDateTime: 'nope' })).resolves.toBe('date');
    await expect(issue(linked, { amount: '1', localDateTime: '2020-01-01T10:00' })).resolves.toBe(
      'beforeOriginal',
    );
    const unlinked = await openRefundEditor(deps, active, { action: 'create' });
    await expect(issue(unlinked, { amount: '1' })).resolves.toBe('category');
  });

  it('an unchanged edit commits nothing; a real edit reverses and reposts', async () => {
    const { deps, active, wallet, refund, balance } = await setup();
    const first = await refund(10000);
    const editor = await openRefundEditor(deps, active, { action: 'edit', id: first.id });
    const rows = await ledgerRows(active, wallet.id);
    const same = await saveRefund(deps, active, editor, editor.form, key());
    expect(same.version).toBe(first.version);
    expect(await ledgerRows(active, wallet.id)).toBe(rows);
    await saveRefund(deps, active, editor, { ...editor.form, amount: '50' }, key());
    expect(await balance()).toBe(75000);
    expect(await ledgerRows(active, wallet.id)).toBe(rows + 2);
  });

  it('EP-084: a note edit annotates and posts nothing; a mixed edit still reposts', async () => {
    const { deps, active, wallet, refund, balance } = await setup();
    const first = await refund(10000);
    const editor = await openRefundEditor(deps, active, { action: 'edit', id: first.id });
    const rows = await ledgerRows(active, wallet.id);
    const money = await balance();
    const noted = await saveRefund(deps, active, editor, { ...editor.form, note: 'Till' }, key());
    expect(noted).toMatchObject({ note: 'Till', version: first.version + 1 });
    expect(await ledgerRows(active, wallet.id)).toBe(rows);
    expect(await balance()).toBe(money);
    const again = await openRefundEditor(deps, active, { action: 'edit', id: first.id });
    const form = { ...again.form, note: 'Till, part', amount: '50' };
    await saveRefund(deps, active, again, form, key());
    expect(await ledgerRows(active, wallet.id)).toBe(rows + 2);
  });

  it("EP-084: an unlinked refund's category edit posts nothing", async () => {
    const { deps, active, wallet, seeded } = await setup();
    const dining = await seeded('dining');
    const other = await seeded('groceries');
    const create = await openRefundEditor(deps, active, { action: 'create' });
    const form = { ...create.form, walletId: wallet.id, amount: '20', categoryId: dining.id };
    const saved = await saveRefund(deps, active, create, form, key());
    const rows = await ledgerRows(active, wallet.id);
    const editor = await openRefundEditor(deps, active, { action: 'edit', id: saved.id });
    const moved = await saveRefund(
      deps,
      active,
      editor,
      { ...editor.form, categoryId: other.id },
      key(),
    );
    expect(moved).toMatchObject({ categoryId: other.id, version: saved.version + 1 });
    expect(await ledgerRows(active, wallet.id)).toBe(rows);
  });

  it('across currencies: a rate gives the applied amount, and entered amounts win', async () => {
    const { deps, active, jacket } = await setup();
    const usd = await createWallet(
      deps,
      active,
      { name: 'Travel', type: 'bank', currency: 'USD', openingBalance: '0' },
      key(),
    );
    const editor = await openRefundEditor(deps, active, {
      action: 'create',
      originalId: jacket.id,
    });
    const base = { ...editor.form, walletId: usd.id, amount: '10' };
    await expect(saveRefund(deps, active, editor, base, key()).catch(refundIssueOf)).resolves.toBe(
      'amountOrRateNeeded',
    );
    expect(previewRefundApplied(editor, { ...base, rate: '3.75' })).toEqual({
      appliedAmountMinor: 3750,
      rate: '3.75',
    });
    expect(previewRefundApplied(editor, { ...base, appliedAmount: '37.5' })).toEqual({
      appliedAmountMinor: 3750,
      rate: '3.75',
    });
    await expect(
      saveRefund(deps, active, editor, { ...base, rate: 'abc' }, key()).catch(refundIssueOf),
    ).resolves.toBe('rate');
    const saved = await saveRefund(deps, active, editor, { ...base, rate: '3.75' }, key());
    expect(saved).toMatchObject({
      currency: 'USD',
      amountMinor: 1000,
      appliedCurrency: 'SAR',
      appliedAmountMinor: 3750,
      rate: '3.75',
      rateDate: saved.occurredLocalDate,
    });
    expect((await refundDetail(active, saved.id)).original?.id).toBe(jacket.id);
  });

  it('S03 lists a refund as its own row with a day total, and filters reach it', async () => {
    const { active, refund, groceries, jacket } = await setup();
    await refund(10000);
    const page = await transactionHistory(active, EMPTY_HISTORY_FILTER);
    const row = page.rows.find((r) => r.record.type === 'refund');
    expect(row?.ref.type).toBe('refund');
    expect(row?.categoryName).toBeTruthy();
    const day = historyDays([page]).find((d) => d.date === jacket.occurredLocalDate);
    expect(day?.totals[0]).toMatchObject({
      expenseMinor: 30000,
      refundsMinor: 10000,
      incomeMinor: 0,
    });
    const count = async (filter: Partial<typeof EMPTY_HISTORY_FILTER>) =>
      (await transactionHistory(active, { ...EMPTY_HISTORY_FILTER, ...filter })).rows.filter(
        (r) => r.record.type === 'refund',
      ).length;
    expect(await count({ types: ['refund'] })).toBe(1);
    expect(await count({ types: ['expense'] })).toBe(0);
    expect(await count({ categoryIds: [groceries.id] })).toBe(1);
    expect(await count({ minAmount: '100.01' })).toBe(0);
  });

  it('S03 pages through refunds without losing or repeating any', async () => {
    const { active, refund } = await setup();
    for (let i = 0; i < 5; i += 1) await refund(100);
    const seen: string[] = [];
    let after: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof transactionHistory>> = await transactionHistory(
        active,
        { ...EMPTY_HISTORY_FILTER, types: ['refund'] },
        after,
        50,
      );
      seen.push(...page.rows.map((r) => r.ref.id));
      after = page.next;
    } while (after !== null);
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
  });

  it('S07 labels a refund and its reversal, and opens the refund', async () => {
    const { deps, active, wallet, refund } = await setup();
    const first = await refund(10000);
    await voidRefund(deps, active, first, key());
    const { history } = await walletDetail(active, wallet.id);
    const about = history.filter((item) => item.entry.sourceId === first.id);
    expect(about.map((item) => item.kind).sort()).toEqual(['refund', 'reversal']);
    for (const item of about) expect(item.link).toEqual({ type: 'refund', id: first.id });
  });

  it('S05 summarizes refunds, and protects the expense until they are deleted', async () => {
    const { deps, active, jacket, refund, balance } = await setup();
    const first = await refund(10000);
    const detail = await entryDetail(active, { type: 'transaction', id: jacket.id });
    if (detail.type !== 'transaction') throw new Error('not a transaction');
    expect(detail.refunds).toMatchObject({ refundedMinor: 10000, refundableMinor: 20000 });
    const blocked = voidEntry(deps, active, detail, key());
    await expect(blocked).rejects.toBeInstanceOf(TransactionError);
    await expect(blocked).rejects.toMatchObject({ problem: 'refundProtected' });
    const before = await balance();
    await voidRefund(deps, active, first, key());
    expect(await balance()).toBe(before - 10000);
    const after = await entryDetail(active, { type: 'transaction', id: jacket.id });
    if (after.type !== 'transaction') throw new Error('not a transaction');
    expect(after.refunds).toMatchObject({ refundedMinor: 0, refundableMinor: 30000 });
    await voidEntry(deps, active, after, key());
  });

  it('a transfer with fee refunds is voided only by the confirmed command', async () => {
    const { deps, active, wallet, balance } = await setup();
    const other = await createWallet(
      deps,
      active,
      { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '0' },
      key(),
    );
    const start = await balance();
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      type: 'transfer',
    });
    const ref = await saveTransaction(
      deps,
      active,
      editor,
      {
        ...editor.form,
        amount: '100',
        walletId: wallet.id,
        destinationWalletId: other.id,
        fee: '5',
      },
      key(),
    );
    const before = await entryDetail(active, ref);
    if (before.type !== 'transfer' || !before.fee) throw new Error('no fee');
    expect(before.feeRefunds?.refundedMinor).toBe(0);
    const refundEditor = await openRefundEditor(deps, active, {
      action: 'create',
      originalId: before.fee.id,
    });
    await saveRefund(deps, active, refundEditor, { ...refundEditor.form, amount: '5' }, key());
    const detail = await entryDetail(active, ref);
    if (detail.type !== 'transfer') throw new Error('not a transfer');
    expect(detail.feeRefunds?.refundedMinor).toBe(500);
    await expect(voidEntry(deps, active, detail, key())).rejects.toMatchObject({
      problem: 'refundProtected',
    });
    await voidTransferWithFeeRefunds(deps, active, detail.transfer, key());
    expect(await balance()).toBe(start);
  });

  it('an unlinked refund links later, posting nothing and moving to the expense category', async () => {
    const { deps, active, wallet, jacket, seeded, balance, groceries } = await setup();
    const dining = await seeded('dining');
    const editor = await openRefundEditor(deps, active, { action: 'create' });
    const form = { ...editor.form, walletId: wallet.id, amount: '20', categoryId: dining.id };
    const saved = await saveRefund(deps, active, editor, form, key());
    expect(saved.originalTransactionId).toBeNull();
    const rows = await ledgerRows(active, wallet.id);
    const money = await balance();
    const options = await refundLinkOptions(active, saved);
    expect(options.map((o) => o.transaction.id)).toEqual([jacket.id]);
    await expect(
      linkRefundTo(deps, active, saved, null, { appliedAmount: '', rate: '' }, key()).catch(
        refundIssueOf,
      ),
    ).resolves.toBe('noOriginal');
    const linked = await linkRefundTo(
      deps,
      active,
      saved,
      jacket,
      { appliedAmount: '', rate: '' },
      key(),
    );
    expect(linked).toMatchObject({ originalTransactionId: jacket.id, categoryId: null });
    expect(await ledgerRows(active, wallet.id)).toBe(rows);
    expect(await balance()).toBe(money);
    expect((await loadRefundLines(active))[0]?.categoryId).toBe(groceries.id);
  });

  it('link options leave out expenses that are too small, too late or already refunded', async () => {
    const { deps, active, wallet, refund, seeded } = await setup();
    await refund(30000);
    const dining = await seeded('dining');
    const editor = await openRefundEditor(deps, active, { action: 'create' });
    const saved = await saveRefund(
      deps,
      active,
      editor,
      { ...editor.form, walletId: wallet.id, amount: '20', categoryId: dining.id },
      key(),
    );
    expect(await refundLinkOptions(active, saved)).toEqual([]);
  });

  it('S08 cards carry gross and refunds beside net spent', async () => {
    const { active, refund, month } = await setup();
    await refund(10000);
    expect((await budgetMonth(active, month)).cards[0]).toMatchObject({
      spentMinor: 20000,
      grossMinor: 30000,
      refundsMinor: 10000,
    });
  });
});
