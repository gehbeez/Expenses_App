import { describe, expect, it } from 'vitest';
import {
  TransactionError,
  archiveWallet,
  createWallet,
  entryDetail,
  openTransactionEditor,
  saveTransaction,
  walletDetail,
  type EntryRef,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

// EP-076 and the owner's safeguards of 2026-11-06. On a record in an archived wallet, category and
// metadata edits post nothing; a ledger change is rejected, except a move to an active wallet in
// the same currency, which the archived wallet sees only as a reversal.

let n = 0xe000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const newWallet = (name: string, opening: string, currency = 'SAR') =>
    createWallet(deps, active, { name, type: 'cash', currency, openingBalance: opening }, key());
  const old = await newWallet('Old', '1000');
  const other = await newWallet('Other', '500');
  const fresh = await newWallet('Fresh', '100');
  const usd = await newWallet('Dollars', '100', 'USD');
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (seed: string) => {
    const found = editor.categories.expense.find((o) => o.category.seedKey === seed);
    if (!found) throw new Error(`no category ${seed}`);
    return found.category.id;
  };
  const save = async (
    ref: EntryRef | null,
    changes: Partial<TransactionForm>,
    formKey = key(),
  ): Promise<EntryRef> => {
    const opened = await openTransactionEditor(
      deps,
      active,
      ref ? { action: 'edit', ref } : { action: 'create' },
    );
    return saveTransaction(deps, active, opened, { ...opened.form, ...changes }, formKey);
  };
  const archive = async (id: string) =>
    archiveWallet(deps, active, (await walletDetail(active, id)).wallet);
  const view = (id: string) => walletDetail(active, id);
  const entries = async (id: string) => (await view(id)).history.map((h) => h.entry);
  const problemOf = (work: Promise<unknown>) =>
    work.then(
      () => 'saved',
      (e: unknown) => (e instanceof TransactionError ? e.problem : `other: ${String(e)}`),
    );
  return {
    ...ctx,
    old,
    other,
    fresh,
    usd,
    groceries: seeded('groceries'),
    dining: seeded('dining'),
    save,
    archive,
    view,
    entries,
    problemOf,
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const expense = (s: Setup, changes: Partial<TransactionForm> = {}) =>
  s.save(null, {
    amount: '50',
    walletId: s.old.id,
    categoryId: s.groceries,
    priority: 'normal',
    note: 'first',
    ...changes,
  });

const transfer = (s: Setup, changes: Partial<TransactionForm> = {}) =>
  s.save(null, {
    type: 'transfer',
    amount: '40',
    walletId: s.old.id,
    destinationWalletId: s.other.id,
    ...changes,
  });

/** Each wallet's balance must equal what its ledger rows add up to. */
async function expectBalancesMatchLedger(s: Setup) {
  for (const id of [s.old.id, s.other.id, s.fresh.id]) {
    const { balanceMinor, history } = await s.view(id);
    const signed = history.reduce((sum, h) => sum + h.entry.deltaMinor, 0);
    expect(balanceMinor).toBe(signed);
  }
}

describe('metadata edits in an archived wallet', () => {
  it('saves category, note and priority, shows Edited and posts nothing', async () => {
    const s = await setup();
    const ref = await expense(s);
    await s.archive(s.old.id);
    const before = await s.entries(s.old.id);

    await s.save(ref, { note: 'corrected', categoryId: s.dining, priority: 'essential' });

    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction') throw new Error('expected a transaction');
    expect(detail.edited).toBe(true);
    expect(detail.transaction.note).toBe('corrected');
    expect(detail.transaction.categoryId).toBe(s.dining);
    expect(detail.transaction.priority).toBe('essential');
    expect(await s.entries(s.old.id)).toEqual(before);
    expect(await s.active.session.transactions.revisions(ref.id)).toHaveLength(1);
    await expectBalancesMatchLedger(s);
  });

  it('a save with no changes does nothing', async () => {
    const s = await setup();
    const ref = await expense(s);
    await s.archive(s.old.id);
    const before = await entryDetail(s.active, ref);
    const rows = await s.entries(s.old.id);

    await s.save(ref, {});

    expect(await entryDetail(s.active, ref)).toEqual(before);
    expect(await s.entries(s.old.id)).toEqual(rows);
    expect(await s.active.session.transactions.revisions(ref.id)).toHaveLength(0);
  });

  it('a transfer note can change with either wallet archived, posting nothing', async () => {
    const s = await setup();
    const out = await transfer(s, { fee: '2' });
    await s.archive(s.old.id);
    await s.archive(s.other.id);
    const rows = await s.entries(s.old.id);

    await s.save(out, { note: 'rent split' });

    const detail = await entryDetail(s.active, out);
    if (detail.type !== 'transfer') throw new Error('expected a transfer');
    expect(detail.edited).toBe(true);
    expect(detail.transfer.note).toBe('rent split');
    expect(await s.entries(s.old.id)).toEqual(rows);
  });
});

describe('ledger changes in an archived wallet', () => {
  it('rejects an amount or date change and a mixed edit, committing nothing', async () => {
    const s = await setup();
    const ref = await expense(s);
    await s.archive(s.old.id);
    const before = await entryDetail(s.active, ref);
    const rows = await s.entries(s.old.id);

    expect(await s.problemOf(s.save(ref, { amount: '60' }))).toBe('archivedWallet');
    expect(await s.problemOf(s.save(ref, { localDateTime: '2026-10-01T10:00' }))).toBe(
      'archivedWallet',
    );
    expect(await s.problemOf(s.save(ref, { amount: '60', note: 'both' }))).toBe('archivedWallet');

    expect(await entryDetail(s.active, ref)).toEqual(before);
    expect(await s.entries(s.old.id)).toEqual(rows);
  });

  it('accepts no new entry', async () => {
    const s = await setup();
    await s.archive(s.old.id);
    const rows = await s.entries(s.old.id);
    expect(await s.problemOf(expense(s))).toBe('wallet');
    expect(await s.entries(s.old.id)).toEqual(rows);
  });
});

describe('moving a transaction out of an archived wallet', () => {
  it('reverses in the archived wallet and reposts the same amount, currency and date', async () => {
    const s = await setup();
    const ref = await expense(s);
    const was = await entryDetail(s.active, ref);
    if (was.type !== 'transaction') throw new Error('expected a transaction');
    await s.archive(s.old.id);
    const oldRows = await s.entries(s.old.id);

    await s.save(ref, { walletId: s.other.id });

    const now = await entryDetail(s.active, ref);
    if (now.type !== 'transaction') throw new Error('expected a transaction');
    expect(now.edited).toBe(true);
    expect(now.transaction.walletId).toBe(s.other.id);
    expect(now.transaction.amountMinor).toBe(was.transaction.amountMinor);
    expect(now.transaction.currency).toBe(was.transaction.currency);
    expect(now.transaction.occurredAt).toBe(was.transaction.occurredAt);
    expect(now.transaction.occurredLocalDate).toBe(was.transaction.occurredLocalDate);
    expect(now.transaction.note).toBe('first');

    // The financial correction is on the ledger: the old rows stay, with one reversal added.
    const oldAfter = await s.entries(s.old.id);
    expect(oldAfter).toHaveLength(oldRows.length + 1);
    expect(oldAfter).toEqual(expect.arrayContaining(oldRows));
    const reversal = oldAfter.find((e) => !oldRows.some((o) => o.id === e.id));
    expect(reversal?.entryType).toBe('REVERSAL');
    expect(reversal?.reversesEntryId).not.toBeNull();
    expect(reversal?.deltaMinor).toBe(5000);

    expect((await s.view(s.old.id)).balanceMinor).toBe(100000);
    expect((await s.view(s.other.id)).balanceMinor).toBe(45000);
    await expectBalancesMatchLedger(s);
  });

  it('posts once when the same form is saved again or the key is replayed', async () => {
    const s = await setup();
    const ref = await expense(s);
    await s.archive(s.old.id);
    const formKey = key();
    const opened = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    const form = { ...opened.form, walletId: s.other.id };

    await saveTransaction(s.deps, s.active, opened, form, formKey);
    const oldRows = await s.entries(s.old.id);
    const otherRows = await s.entries(s.other.id);

    await saveTransaction(s.deps, s.active, opened, form, formKey);
    await s.save(ref, { walletId: s.other.id });

    expect(await s.entries(s.old.id)).toEqual(oldRows);
    expect(await s.entries(s.other.id)).toEqual(otherRows);
    expect((await s.view(s.other.id)).balanceMinor).toBe(45000);
    await expectBalancesMatchLedger(s);
  });

  it('applies an amount change only when the form asks for it', async () => {
    const s = await setup();
    const ref = await expense(s);
    await s.archive(s.old.id);

    await s.save(ref, { walletId: s.other.id, amount: '70' });

    expect((await s.view(s.old.id)).balanceMinor).toBe(100000);
    expect((await s.view(s.other.id)).balanceMinor).toBe(43000);
    await expectBalancesMatchLedger(s);
  });

  it('does not move to a wallet in another currency', async () => {
    const s = await setup();
    const ref = await expense(s);
    await s.archive(s.old.id);
    const before = await entryDetail(s.active, ref);
    const rows = await s.entries(s.usd.id);

    expect(await s.problemOf(s.save(ref, { walletId: s.usd.id }))).toBe('archivedMoveCurrency');

    expect(await entryDetail(s.active, ref)).toEqual(before);
    expect(await s.entries(s.usd.id)).toEqual(rows);
  });
});

describe('moving a transfer with an archived wallet', () => {
  it('archived source: moves both the transfer and its fee', async () => {
    const s = await setup();
    const out = await transfer(s, { fee: '2' });
    await s.archive(s.old.id);
    const was = await entryDetail(s.active, out);
    if (was.type !== 'transfer' || !was.fee) throw new Error('expected a transfer with a fee');

    await s.save(out, { walletId: s.fresh.id });

    const now = await entryDetail(s.active, out);
    if (now.type !== 'transfer' || !now.fee) throw new Error('expected a transfer with a fee');
    expect(now.transfer.sourceWalletId).toBe(s.fresh.id);
    expect(now.transfer.sourceAmountMinor).toBe(4000);
    expect(now.transfer.occurredAt).toBe(was.transfer.occurredAt);
    expect(now.fee.id).toBe(was.fee.id);
    expect(now.fee.walletId).toBe(s.fresh.id);
    expect(now.fee.amountMinor).toBe(200);

    expect((await s.view(s.old.id)).balanceMinor).toBe(100000);
    expect((await s.view(s.fresh.id)).balanceMinor).toBe(10000 - 4000 - 200);
    expect((await s.view(s.other.id)).balanceMinor).toBe(50000 + 4000);
    await expectBalancesMatchLedger(s);
  });

  it('archived destination: moves the arriving side only', async () => {
    const s = await setup();
    const out = await transfer(s, { fee: '2' });
    await s.archive(s.other.id);

    await s.save(out, { destinationWalletId: s.fresh.id });

    expect((await s.view(s.other.id)).balanceMinor).toBe(50000);
    expect((await s.view(s.fresh.id)).balanceMinor).toBe(10000 + 4000);
    expect((await s.view(s.old.id)).balanceMinor).toBe(100000 - 4000 - 200);
    await expectBalancesMatchLedger(s);
  });

  it('posts once when a transfer move is retried', async () => {
    const s = await setup();
    const out = await transfer(s, { fee: '2' });
    await s.archive(s.old.id);
    await s.save(out, { walletId: s.fresh.id });
    const rows = await s.entries(s.fresh.id);

    await s.save(out, { walletId: s.fresh.id });

    expect(await s.entries(s.fresh.id)).toEqual(rows);
    await expectBalancesMatchLedger(s);
  });

  it('rejects a change that would still post to an archived wallet, committing nothing', async () => {
    const s = await setup();
    const out = await transfer(s, { fee: '2' });
    await s.archive(s.old.id);
    const rows = await s.entries(s.other.id);

    // A fee or amount change keeps the source in the archived wallet.
    expect(await s.problemOf(s.save(out, { fee: '3' }))).toBe('archivedWallet');
    expect(await s.problemOf(s.save(out, { amount: '41' }))).toBe('archivedWallet');
    // With both archived, moving one side would still post to the other.
    await s.archive(s.other.id);
    expect(await s.problemOf(s.save(out, { walletId: s.fresh.id }))).toBe('archivedWallet');

    expect(await s.entries(s.other.id)).toEqual(rows);
    expect((await s.view(s.fresh.id)).balanceMinor).toBe(10000);
  });

  it('does not change a transfer leg to another currency', async () => {
    const s = await setup();
    const out = await transfer(s);
    await s.archive(s.old.id);

    expect(await s.problemOf(s.save(out, { walletId: s.usd.id, destinationAmount: '40' }))).toBe(
      'archivedMoveCurrency',
    );
    expect((await s.view(s.usd.id)).balanceMinor).toBe(10000);
  });
});
