import { walletBalance } from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import {
  TransactionError,
  archiveWallet,
  createWallet,
  entryDetail,
  instantOfForm,
  openTransactionEditor,
  previewTransferRate,
  saveTransaction,
  transactionFormError,
  voidEntry,
  walletDetail,
  type AppDeps,
  type EntryRef,
  type OpenProfile,
  type TransactionEditor,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

async function setup(wallets: Record<string, [string, string]> = { Cash: ['SAR', '200'] }) {
  const ctx = await onboardedProfile();
  const ids: Record<string, string> = {};
  let n = 0x300;
  for (const [name, [currency, opening]] of Object.entries(wallets)) {
    const wallet = await createWallet(
      ctx.deps,
      ctx.active,
      { name, type: 'cash', currency, openingBalance: opening },
      uuid(n++),
    );
    ids[name] = wallet.id;
  }
  const editor = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
  const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
  const salary = editor.categories.income.find((o) => o.category.seedKey === 'salary')!;
  return { ...ctx, ids, groceries: groceries.category.id, salary: salary.category.id };
}

let keys = 0x9000;
const key = () => uuid(keys++);

/** Opens S04, applies the changes, saves with one form key. */
async function save(
  deps: AppDeps,
  active: OpenProfile,
  request: Parameters<typeof openTransactionEditor>[2],
  changes: Partial<TransactionForm>,
  formKey = key(),
): Promise<{ ref: EntryRef; editor: TransactionEditor; form: TransactionForm }> {
  const editor = await openTransactionEditor(deps, active, request);
  const form = { ...editor.form, ...changes };
  const ref = await saveTransaction(deps, active, editor, form, formKey);
  return { ref, editor, form };
}

const balanceOf = async (active: OpenProfile, id: string) => {
  const detail = await walletDetail(active, id);
  // Done-when check at every step: the balance equals the sum of its posted entries.
  expect(
    walletBalance(
      detail.history.map((h) => h.entry),
      id,
    ),
  ).toBe(detail.balanceMinor);
  return detail.balanceMinor;
};

describe('AT-01 offline expense (S04)', () => {
  it('records 50 SAR from a 200 SAR wallet: 150 SAR, one transaction, even on a repeated tap', async () => {
    const { deps, active, ids, groceries, emitted } = await setup();
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    expect(editor.form).toMatchObject({ type: 'expense', walletId: ids['Cash'] });
    const form = {
      ...editor.form,
      amount: '50',
      categoryId: groceries,
      priority: 'essential' as const,
    };
    const formKey = key();
    const ref = await saveTransaction(deps, active, editor, form, formKey);
    const again = await saveTransaction(deps, active, editor, form, formKey);
    expect(again).toEqual(ref);
    expect(await balanceOf(active, ids['Cash']!)).toBe(15000);
    const postings = (await walletDetail(active, ids['Cash']!)).history.filter(
      (h) => h.kind === 'posting',
    );
    expect(postings).toHaveLength(1);
    expect(emitted).toContainEqual(['transactions', 'ledger']);

    const detail = await entryDetail(active, ref);
    expect(detail).toMatchObject({
      type: 'transaction',
      transaction: { amountMinor: 5000, priority: 'essential', status: 'posted' },
      category: { name: 'Groceries' },
      edited: false,
      voided: false,
      syncState: 'localOnly',
    });
  });

  it('leaves the balance alone when excluded from balance, still in reports (ADR-002)', async () => {
    const { deps, active, ids, groceries } = await setup();
    const { ref } = await save(
      deps,
      active,
      { action: 'create' },
      {
        amount: '50',
        categoryId: groceries,
        excludeFromBalance: true,
      },
    );
    expect(await balanceOf(active, ids['Cash']!)).toBe(20000);
    const detail = await entryDetail(active, ref);
    expect(detail.type === 'transaction' && detail.transaction).toMatchObject({
      affectsBalance: false,
      inReports: true,
    });
  });
});

describe('AT-02 offline transfer', () => {
  it('moves 40 SAR from A to B and posts no income or expense', async () => {
    const { deps, active, ids } = await setup({ A: ['SAR', '100'], B: ['SAR', '0'] });
    const { ref } = await save(
      deps,
      active,
      { action: 'create', type: 'transfer', walletId: ids['A']! },
      { amount: '40', destinationWalletId: ids['B']! },
    );
    expect(await balanceOf(active, ids['A']!)).toBe(6000);
    expect(await balanceOf(active, ids['B']!)).toBe(4000);
    expect(await entryDetail(active, ref)).toMatchObject({
      type: 'transfer',
      fee: null,
      transfer: { rate: null, sourceAmountMinor: 4000 },
    });
    for (const id of [ids['A']!, ids['B']!]) {
      const legs = (await walletDetail(active, id)).history.filter((h) => h.kind === 'posting');
      expect(legs.every((h) => !h.entry.inReports && h.entry.sourceType === 'transfer')).toBe(true);
    }
  });

  it('adds the fee as a linked expense in Fees & charges (ADR-003)', async () => {
    const { deps, active, ids } = await setup({ A: ['SAR', '100'], B: ['SAR', '0'] });
    const { ref } = await save(
      deps,
      active,
      { action: 'create', type: 'transfer', walletId: ids['A']! },
      { amount: '40', destinationWalletId: ids['B']!, fee: '1.5' },
    );
    expect(await balanceOf(active, ids['A']!)).toBe(10000 - 4000 - 150);
    const detail = await entryDetail(active, ref);
    if (detail.type !== 'transfer' || !detail.fee) throw new Error('fee missing');
    expect(detail.fee).toMatchObject({ amountMinor: 150, kind: 'expense', inReports: true });
    const fee = await entryDetail(active, { type: 'transaction', id: detail.fee.id });
    expect(fee).toMatchObject({ feeOfTransferId: ref.id, category: { name: 'Fees & charges' } });
    await expect(voidEntry(deps, active, fee, key())).rejects.toMatchObject({
      problem: 'feeOfTransfer',
    });
    // Editing a fee opens its transfer (ADR-003).
    const editor = await openTransactionEditor(deps, active, {
      action: 'edit',
      ref: { type: 'transaction', id: detail.fee.id },
    });
    expect(editor.editing?.ref).toEqual(ref);
    expect(editor.form).toMatchObject({ type: 'transfer', fee: '1.50' });
  });

  it('transfers between currencies with both amounts and a derived rate (EP-010)', async () => {
    const { deps, active, ids } = await setup({ Usd: ['USD', '100'], Sar: ['SAR', '0'] });
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      type: 'transfer',
      walletId: ids['Usd']!,
    });
    const form = {
      ...editor.form,
      amount: '100',
      destinationWalletId: ids['Sar']!,
      destinationAmount: '375',
    };
    expect(previewTransferRate(editor, form)).toBe('3.75');
    expect(transactionFormError(editor, { ...form, destinationAmount: '' })).toBe(
      'destinationAmount',
    );
    const ref = await saveTransaction(deps, active, editor, form, key());
    expect(await balanceOf(active, ids['Usd']!)).toBe(0);
    expect(await balanceOf(active, ids['Sar']!)).toBe(37500);
    expect(await entryDetail(active, ref)).toMatchObject({
      transfer: { rate: '3.75', sourceCurrency: 'USD', destinationCurrency: 'SAR' },
    });
  });
});

describe('OFFLINE-CHAOS-1, offline part (DECISIONS.md)', () => {
  it('5 expenses, 2 edits, 1 void: exact ledger counts and a balance equal to the entries', async () => {
    const { deps, active, ids, groceries } = await setup({ Cash: ['SAR', '1000'] });
    const refs: EntryRef[] = [];
    for (const amount of ['10', '20', '30', '40', '50']) {
      refs.push(
        (await save(deps, active, { action: 'create' }, { amount, categoryId: groceries })).ref,
      );
    }
    await save(deps, active, { action: 'edit', ref: refs[0]! }, { amount: '15' });
    await save(deps, active, { action: 'edit', ref: refs[1]! }, { amount: '25' });
    await voidEntry(deps, active, await entryDetail(active, refs[4]!), key());

    const { history, balanceMinor } = await walletDetail(active, ids['Cash']!);
    const count = (type: string) => history.filter((h) => h.entry.entryType === type).length;
    expect([count('OPENING'), count('POSTING'), count('REVERSAL')]).toEqual([1, 5 + 2, 3]);
    expect(balanceMinor).toBe(100000 - (1500 + 2500 + 3000 + 4000));
    expect(await balanceOf(active, ids['Cash']!)).toBe(89000);
    const states = [];
    for (const ref of refs) {
      const d = await entryDetail(active, ref);
      states.push([d.voided, d.edited]);
    }
    expect(states).toEqual([
      [false, true],
      [false, true],
      [false, false],
      [false, false],
      [true, false],
    ]);
    await expect(
      openTransactionEditor(deps, active, { action: 'edit', ref: refs[4]! }),
    ).rejects.toMatchObject({ problem: 'voided' });
  });
});

describe('S04 dates', () => {
  it('dates an entry left at the prefilled time at the save instant, after the opening', async () => {
    const { deps, active, ids, groceries } = await setup();
    const { ref } = await save(
      deps,
      active,
      { action: 'create' },
      { amount: '5', categoryId: groceries },
    );
    const detail = await entryDetail(active, ref);
    const opening = (await walletDetail(active, ids['Cash']!)).history.find(
      (h) => h.kind === 'opening',
    );
    expect(
      detail.type === 'transaction' && detail.transaction.occurredAt > opening!.entry.occurredAt,
    ).toBe(true);
    // Newest first: the expense sits above the opening, with the right running balance.
    const history = (await walletDetail(active, ids['Cash']!)).history;
    expect(history.map((h) => [h.kind, h.runningMinor])).toEqual([
      ['posting', 19500],
      ['opening', 20000],
    ]);
  });
});

describe('instantOfForm', () => {
  it('reads the form date in the editor zone, null while invalid', async () => {
    const { deps, active } = await setup();
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    expect(instantOfForm(editor, { ...editor.form, localDateTime: '2026-11-04T00:30' })).toBe(
      '2026-11-03T21:30:00.000Z',
    );
    expect(instantOfForm(editor, { ...editor.form, localDateTime: '2026-02-30T00:30' })).toBeNull();
  });
});

describe('S04 rules', () => {
  it('names the first problem and saves nothing', async () => {
    const { deps, active, ids, groceries, salary } = await setup({
      A: ['SAR', '0'],
      B: ['SAR', '0'],
    });
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      walletId: ids['A']!,
    });
    const base = { ...editor.form, amount: '5', categoryId: groceries };
    const cases: [Partial<TransactionForm>, string][] = [
      [{ amount: '' }, 'amount'],
      [{ amount: '0' }, 'amount'],
      [{ amount: '-5' }, 'amount'],
      [{ amount: '1.234' }, 'amount'],
      [{ walletId: uuid(0xdead) }, 'wallet'],
      [{ categoryId: '' }, 'category'],
      [{ categoryId: salary }, 'category'],
      [{ localDateTime: '2026-02-30T10:00' }, 'date'],
      [{ note: 'x'.repeat(2001) }, 'note'],
      [{ type: 'transfer', destinationWalletId: ids['A']! }, 'destinationWallet'],
      [{ type: 'transfer', destinationWalletId: '' }, 'destinationWallet'],
      [{ type: 'transfer', destinationWalletId: ids['B']!, fee: '-1' }, 'fee'],
    ];
    for (const [change, problem] of cases) {
      const form = { ...base, ...change };
      expect(transactionFormError(editor, form), problem).toBe(problem);
      await expect(saveTransaction(deps, active, editor, form, key())).rejects.toBeInstanceOf(
        TransactionError,
      );
    }
    expect(transactionFormError(editor, base)).toBeNull();
    expect((await walletDetail(active, ids['A']!)).history).toHaveLength(1);
  });

  it('dates in the profile time zone and keeps priority for expenses only', async () => {
    const { deps, active, groceries, salary } = await setup();
    const shared = {
      amount: '5',
      localDateTime: '2026-11-04T00:30',
      priority: 'discretionary' as const,
    };
    const expense = await save(
      deps,
      active,
      { action: 'create' },
      { ...shared, categoryId: groceries },
    );
    const income = await save(
      deps,
      active,
      { action: 'create', type: 'income' },
      { ...shared, type: 'income', categoryId: salary },
    );
    expect(await entryDetail(active, expense.ref)).toMatchObject({
      transaction: {
        occurredAt: '2026-11-03T21:30:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
        priority: 'discretionary',
      },
    });
    const i = await entryDetail(active, income.ref);
    expect(i.type === 'transaction' && i.transaction.priority).toBeNull();
  });

  it('duplicates with today’s date and new ids, never the original date (FR-005)', async () => {
    const { deps, active, groceries } = await setup();
    const { ref } = await save(
      deps,
      active,
      { action: 'create' },
      {
        amount: '5',
        categoryId: groceries,
        localDateTime: '2026-01-15T08:00',
        note: 'coffee',
      },
    );
    const edit = await openTransactionEditor(deps, active, { action: 'edit', ref });
    expect(edit.form).toMatchObject({
      localDateTime: '2026-01-15T08:00',
      amount: '5.00',
      note: 'coffee',
    });
    expect(edit.ids.transaction).toBe(ref.id);
    const copy = await openTransactionEditor(deps, active, { action: 'duplicate', ref });
    expect(copy.mode).toBe('create');
    expect(copy.form.localDateTime).not.toBe('2026-01-15T08:00');
    expect(copy.form).toMatchObject({ amount: '5.00', note: 'coffee', categoryId: groceries });
    expect(copy.ids.transaction).not.toBe(ref.id);
    const copied = await saveTransaction(deps, active, copy, copy.form, key());
    expect(copied.id).not.toBe(ref.id);
  });

  it('reports a conflict instead of overwriting an edit made elsewhere', async () => {
    const { deps, active, groceries } = await setup();
    const { ref } = await save(
      deps,
      active,
      { action: 'create' },
      { amount: '5', categoryId: groceries },
    );
    const stale = await openTransactionEditor(deps, active, { action: 'edit', ref });
    const staleDetail = await entryDetail(active, ref);
    await save(deps, active, { action: 'edit', ref }, { amount: '6' });
    await expect(
      saveTransaction(deps, active, stale, { ...stale.form, amount: '7' }, key()),
    ).rejects.toMatchObject({ problem: 'conflict' });
    await expect(voidEntry(deps, active, staleDetail, key())).rejects.toMatchObject({
      problem: 'conflict',
    });
  });

  it('keeps a transfer a transfer when edited, and voids it', async () => {
    const { deps, active, ids, groceries } = await setup({ A: ['SAR', '100'], B: ['SAR', '0'] });
    const { ref } = await save(
      deps,
      active,
      { action: 'create', type: 'transfer', walletId: ids['A']! },
      { amount: '40', destinationWalletId: ids['B']! },
    );
    const editor = await openTransactionEditor(deps, active, { action: 'edit', ref });
    await expect(
      saveTransaction(
        deps,
        active,
        editor,
        { ...editor.form, type: 'expense', categoryId: groceries },
        key(),
      ),
    ).rejects.toMatchObject({ problem: 'typeChange' });
    await saveTransaction(deps, active, editor, { ...editor.form, amount: '10' }, key());
    expect(await balanceOf(active, ids['B']!)).toBe(1000);
    const edited = await entryDetail(active, ref);
    expect(edited.edited).toBe(true);
    await voidEntry(deps, active, edited, key());
    expect(await balanceOf(active, ids['A']!)).toBe(10000);
    expect(await balanceOf(active, ids['B']!)).toBe(0);
  });

  it('offers only active wallets for new entries but keeps an archived one when editing', async () => {
    const { deps, active, ids, groceries } = await setup({ A: ['SAR', '100'], B: ['SAR', '0'] });
    const { ref } = await save(
      deps,
      active,
      { action: 'create', walletId: ids['B']! },
      {
        amount: '5',
        categoryId: groceries,
      },
    );
    const b = (await walletDetail(active, ids['B']!)).wallet;
    await archiveWallet(deps, active, b);
    const fresh = await openTransactionEditor(deps, active, {
      action: 'create',
      walletId: ids['B']!,
    });
    expect(fresh.wallets.map((w) => w.id)).toEqual([ids['A']]);
    expect(fresh.form.walletId).toBe(ids['A']);
    const edit = await openTransactionEditor(deps, active, { action: 'edit', ref });
    expect(edit.wallets.map((w) => w.id)).toContain(ids['B']);
    // Whether an edit may keep it depends on what changed (EP-076; see archivedWallets.test.ts).
    expect(transactionFormError(edit, edit.form)).toBeNull();
    expect(transactionFormError(edit, { ...edit.form, walletId: ids['A']! })).toBeNull();
  });
});

describe('EP-022 "Add as a new transaction" (D4)', () => {
  it("starts from this device's version, posts a new record, and closes the conflict", async () => {
    const { deps, active, ids, groceries } = await setup();
    const { ref } = await save(
      deps,
      active,
      { action: 'create' },
      {
        type: 'expense',
        amount: '10',
        walletId: ids['Cash']!,
        categoryId: groceries,
      },
    );
    const synced = (await active.session.transactions.get(ref.id))!;
    const dismissed: string[] = [];
    const group = {
      key: 'g1',
      reason: 'conflict' as const,
      code: 'VERSION_CONFLICT',
      message: null,
      records: [
        {
          table: 'transactions' as const,
          id: synced.id,
          base: synced as unknown as Record<string, unknown>,
          mine: { ...synced, amountMinor: 1_500, note: 'Mine', version: 1 } as never,
        },
      ],
      changes: [],
      heldOut: [],
      entries: [],
      setAsideAt: synced.createdAt,
    };
    const open: OpenProfile = {
      ...active,
      session: {
        ...active.session,
        sync: {
          ...active.session.sync,
          conflicts: () => Promise.resolve([group]),
          dismiss: (k: string) => {
            dismissed.push(k);
            return Promise.resolve();
          },
        },
      },
    };
    const editor = await openTransactionEditor(deps, open, {
      action: 'duplicate',
      ref,
      conflictKey: 'g1',
    });
    expect(editor).toMatchObject({ mode: 'create', conflictKey: 'g1' });
    expect(editor.form).toMatchObject({ amount: '15.00', note: 'Mine' });
    const copy = await saveTransaction(deps, open, editor, editor.form, key());
    expect(copy.id).not.toBe(ref.id);
    expect((await active.session.transactions.get(copy.id))!.amountMinor).toBe(1_500);
    expect((await active.session.transactions.get(ref.id))!.amountMinor).toBe(1_000);
    expect(dismissed).toEqual(['g1']);
    expect(await balanceOf(active, ids['Cash']!)).toBe(20_000 - 1_000 - 1_500);
  });
});

describe('recent categories on S04 (Phase 2D, P2-2)', () => {
  it('lists the latest posted categories per kind, newest first; voided and fee entries do not count', async () => {
    const { deps, active, ids, groceries, salary } = await setup({
      A: ['SAR', '500'],
      B: ['SAR', '0'],
    });
    const first = await openTransactionEditor(deps, active, { action: 'create' });
    expect(first.recentCategoryIds).toEqual({ expense: [], income: [] });
    const transport = first.categories.expense.find((o) => o.category.seedKey === 'transport')!
      .category.id;
    await save(deps, active, { action: 'create' }, { amount: '5', categoryId: groceries });
    await save(deps, active, { action: 'create' }, { amount: '6', categoryId: transport });
    const voided = await save(
      deps,
      active,
      { action: 'create' },
      { amount: '7', categoryId: groceries },
    );
    await voidEntry(deps, active, await entryDetail(active, voided.ref), key());
    await save(
      deps,
      active,
      { action: 'create' },
      { type: 'income', amount: '100', categoryId: salary },
    );
    // A transfer's fee posts an expense in Fees & charges; it is not a recent choice.
    await save(
      deps,
      active,
      { action: 'create' },
      { type: 'transfer', amount: '10', fee: '1', destinationWalletId: ids['B']! },
    );
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    expect(editor.recentCategoryIds?.expense).toEqual([transport, groceries]);
    expect(editor.recentCategoryIds?.income).toEqual([salary]);
  });
});
