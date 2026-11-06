import { describe, expect, it } from 'vitest';
import {
  TransactionError,
  WalletError,
  adjustWalletBalance,
  archiveWallet,
  createWallet,
  deleteWallet,
  entryDetail,
  openTransactionEditor,
  saveTransaction,
  voidEntry,
  walletDetail,
  type EntryRef,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

// EP-077: financial history blocks a wallet delete, even after every record moved away.
// EP-078: no record moves to a wallet in another currency, active or archived.

let n = 0xf000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const newWallet = (name: string, opening: string, currency = 'SAR') =>
    createWallet(deps, active, { name, type: 'cash', currency, openingBalance: opening }, key());
  const cash = await newWallet('Cash', '1000');
  const bank = await newWallet('Bank', '500');
  const spare = await newWallet('Spare', '100');
  const usd = await newWallet('Dollars', '100', 'USD');
  const usd2 = await newWallet('More dollars', '100', 'USD');
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries');
  if (!groceries) throw new Error('no groceries');
  const save = async (ref: EntryRef | null, changes: Partial<TransactionForm>, formKey = key()) => {
    const opened = await openTransactionEditor(
      deps,
      active,
      ref ? { action: 'edit', ref } : { action: 'create' },
    );
    return saveTransaction(deps, active, opened, { ...opened.form, ...changes }, formKey);
  };
  const view = (id: string) => walletDetail(active, id);
  const expense = (changes: Partial<TransactionForm> = {}) =>
    save(null, { amount: '50', walletId: cash.id, categoryId: groceries.category.id, ...changes });
  const transfer = (changes: Partial<TransactionForm> = {}) =>
    save(null, {
      type: 'transfer',
      amount: '40',
      walletId: cash.id,
      destinationWalletId: bank.id,
      ...changes,
    });
  const refusedDelete = async (id: string) =>
    deleteWallet(deps, active, (await view(id)).wallet).then(
      () => 'deleted',
      (e: unknown) => (e instanceof WalletError ? e.problem : `other: ${String(e)}`),
    );
  const problemOf = (work: Promise<unknown>) =>
    work.then(
      () => 'saved',
      (e: unknown) => (e instanceof TransactionError ? e.problem : `other: ${String(e)}`),
    );
  const everything = async (ref: EntryRef) => ({
    detail: await entryDetail(active, ref),
    balances: await Promise.all(
      [cash, bank, spare, usd, usd2].map(async (w) => (await view(w.id)).balanceMinor),
    ),
    rows: await Promise.all(
      [cash, bank, spare, usd, usd2].map(async (w) => (await view(w.id)).history.length),
    ),
  });
  const expectReconciled = async () => {
    for (const w of [cash, bank, spare, usd, usd2]) {
      const { balanceMinor, history } = await view(w.id);
      expect(balanceMinor).toBe(history.reduce((sum, h) => sum + h.entry.deltaMinor, 0));
    }
  };
  return {
    ...ctx,
    cash,
    bank,
    spare,
    usd,
    usd2,
    save,
    view,
    expense,
    transfer,
    refusedDelete,
    problemOf,
    everything,
    expectReconciled,
  };
}

describe('EP-077: wallet use comes from financial history', () => {
  it('a wallet with only opening and adjustment entries can still be deleted', async () => {
    const s = await setup();
    await adjustWalletBalance(s.deps, s.active, (await s.view(s.spare.id)).wallet, '150', key());
    expect((await s.view(s.spare.id)).inUse).toBe(false);
    expect(await s.refusedDelete(s.spare.id)).toBe('deleted');
  });

  it('a wallet whose only transaction moved out keeps its history and cannot be deleted', async () => {
    const s = await setup();
    const ref = await s.expense();
    await s.save(ref, { walletId: s.bank.id });

    const detail = await s.view(s.cash.id);
    expect(detail.inUse).toBe(true);
    expect(detail.history.map((h) => h.entry.entryType)).toEqual([
      'REVERSAL',
      'POSTING',
      'OPENING',
    ]);
    expect(await s.refusedDelete(s.cash.id)).toBe('inUse');
    expect((await archiveWallet(s.deps, s.active, detail.wallet)).archivedAt).not.toBeNull();
    expect((await s.view(s.cash.id)).history).toHaveLength(3);
  });

  it('an archived wallet whose only transaction moved out cannot be deleted', async () => {
    const s = await setup();
    const ref = await s.expense();
    await archiveWallet(s.deps, s.active, (await s.view(s.cash.id)).wallet);
    await s.save(ref, { walletId: s.bank.id });

    expect((await s.view(s.cash.id)).inUse).toBe(true);
    expect(await s.refusedDelete(s.cash.id)).toBe('inUse');
  });

  it.each(['source', 'destination'] as const)(
    'a wallet that was a moved transfer %s cannot be deleted',
    async (side) => {
      const s = await setup();
      const ref = await s.transfer();
      await s.save(
        ref,
        side === 'source' ? { walletId: s.spare.id } : { destinationWalletId: s.spare.id },
      );
      const left = side === 'source' ? s.cash : s.bank;

      expect((await s.view(left.id)).inUse).toBe(true);
      expect(await s.refusedDelete(left.id)).toBe('inUse');
    },
  );

  it('a wallet with a voided transaction cannot be deleted', async () => {
    const s = await setup();
    const ref = await s.expense();
    await voidEntry(s.deps, s.active, await entryDetail(s.active, ref), key());
    expect(await s.refusedDelete(s.cash.id)).toBe('inUse');
  });
});

describe('EP-078: no move to another currency', () => {
  it('moves between active wallets in the same currency, once across retries', async () => {
    const s = await setup();
    const ref = await s.expense();
    const formKey = key();
    const opened = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    const form = { ...opened.form, walletId: s.bank.id };

    await saveTransaction(s.deps, s.active, opened, form, formKey);
    await saveTransaction(s.deps, s.active, opened, form, formKey);
    await s.save(ref, { walletId: s.bank.id });

    expect((await s.view(s.cash.id)).balanceMinor).toBe(100000);
    expect((await s.view(s.bank.id)).balanceMinor).toBe(45000);
    expect((await s.view(s.bank.id)).history).toHaveLength(2);
    await s.expectReconciled();
  });

  it('refuses an active-to-active move, also when retried or with a new amount', async () => {
    const s = await setup();
    const ref = await s.expense();
    const before = await s.everything(ref);
    const formKey = key();

    expect(await s.problemOf(s.save(ref, { walletId: s.usd.id }, formKey))).toBe('moveCurrency');
    expect(await s.problemOf(s.save(ref, { walletId: s.usd.id }, formKey))).toBe('moveCurrency');
    expect(await s.problemOf(s.save(ref, { walletId: s.usd.id, amount: '13' }))).toBe(
      'moveCurrency',
    );

    expect(await s.everything(ref)).toEqual(before);
    await s.expectReconciled();
  });

  it('refuses an archived-to-active move', async () => {
    const s = await setup();
    const ref = await s.expense();
    await archiveWallet(s.deps, s.active, (await s.view(s.cash.id)).wallet);
    const before = await s.everything(ref);

    expect(await s.problemOf(s.save(ref, { walletId: s.usd.id }))).toBe('moveCurrency');

    expect(await s.everything(ref)).toEqual(before);
  });

  it('a refused move can be followed by a valid one on the same form key', async () => {
    const s = await setup();
    const ref = await s.expense();
    const formKey = key();
    expect(await s.problemOf(s.save(ref, { walletId: s.usd.id }, formKey))).toBe('moveCurrency');

    await s.save(ref, { walletId: s.bank.id }, formKey);

    expect((await s.view(s.bank.id)).balanceMinor).toBe(45000);
    await s.expectReconciled();
  });

  it('refuses to change either side of a transfer to another currency', async () => {
    const s = await setup();
    const ref = await s.transfer({ fee: '2' });
    const before = await s.everything(ref);

    expect(await s.problemOf(s.save(ref, { walletId: s.usd.id, destinationAmount: '10' }))).toBe(
      'moveCurrency',
    );
    expect(
      await s.problemOf(s.save(ref, { destinationWalletId: s.usd.id, destinationAmount: '10' })),
    ).toBe('moveCurrency');

    expect(await s.everything(ref)).toEqual(before);
    await s.expectReconciled();
  });

  it('a cross-currency transfer can still move within the same currencies', async () => {
    const s = await setup();
    const ref = await s.transfer({ destinationWalletId: s.usd.id, destinationAmount: '10' });

    await s.save(ref, { destinationWalletId: s.usd2.id, destinationAmount: '10' });

    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transfer') throw new Error('expected a transfer');
    expect(detail.transfer.destinationWalletId).toBe(s.usd2.id);
    expect(detail.transfer.destinationAmountMinor).toBe(1000);
    expect((await s.view(s.usd.id)).balanceMinor).toBe(10000);
    expect((await s.view(s.usd2.id)).balanceMinor).toBe(11000);
    await s.expectReconciled();
  });
});
