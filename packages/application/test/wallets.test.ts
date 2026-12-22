import { LedgerStore } from '@expense-planner/data-access';
import { walletBalance } from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import {
  WalletError,
  adjustWalletBalance,
  archiveWallet,
  correctWalletOpening,
  createFirstWallet,
  createWallet,
  deleteWallet,
  moveWallet,
  previewDifference,
  restoreWallet,
  unarchiveWallet,
  updateWallet,
  walletDetail,
  walletFormError,
  walletOverview,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

const cashForm = { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' };

async function problemOf(work: Promise<unknown>): Promise<string> {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(WalletError);
  return (error as WalletError).problem;
}

describe('createWallet (S07 create)', () => {
  it('creates the wallet with its OPENING entry and publishes a change', async () => {
    const { deps, active, emitted } = await onboardedProfile();
    const wallet = await createWallet(deps, active, { ...cashForm, name: ' Cash ' }, uuid(0x100));
    expect(wallet).toMatchObject({ name: 'Cash', type: 'cash', currency: 'SAR' });
    const detail = await walletDetail(active, wallet.id);
    expect(detail).toMatchObject({ balanceMinor: 100000, openingMinor: 100000, inUse: false });
    expect(detail.history.map((h) => h.kind)).toEqual(['opening']);
    expect(emitted).toEqual([['wallets', 'ledger']]);
  });

  it('returns the same wallet for a repeated tap with the same key', async () => {
    const { deps, active } = await onboardedProfile();
    const first = await createWallet(deps, active, cashForm, uuid(0x100));
    const again = await createWallet(deps, active, cashForm, uuid(0x100));
    expect(again.id).toBe(first.id);
    expect((await walletOverview(active)).active).toHaveLength(1);
  });

  it('checks every field before writing', async () => {
    const { deps, active } = await onboardedProfile();
    expect(walletFormError(cashForm)).toBeNull();
    const cases = [
      [{ ...cashForm, name: ' ' }, 'name'],
      [{ ...cashForm, name: 'x'.repeat(81) }, 'name'],
      [{ ...cashForm, type: 'savings' }, 'type'],
      [{ ...cashForm, currency: 'XYZ' }, 'currency'],
      [{ ...cashForm, openingBalance: '10.123' }, 'amount'],
      [{ ...cashForm, currency: 'JPY', openingBalance: '10.5' }, 'amount'],
    ] as const;
    for (const [form, problem] of cases) {
      expect(await problemOf(createWallet(deps, active, form, uuid(0x200))), form.name).toBe(
        problem,
      );
    }
    expect((await walletOverview(active)).active).toEqual([]);
  });

  it('first-wallet onboarding goes through the same path', async () => {
    const { deps, active } = await onboardedProfile('KWD');
    const wallet = await createFirstWallet(deps, active, { name: 'Cash', openingBalance: '1.5' });
    expect((await walletDetail(active, wallet.id)).balanceMinor).toBe(1500);
  });
});

describe('walletOverview (S06)', () => {
  it('reports what credit wallets owe without changing totals or the ledger (ADR-026)', async () => {
    const { deps, active } = await onboardedProfile();
    const add = (name: string, type: string, currency: string, openingBalance: string, n: number) =>
      createWallet(deps, active, { name, type, currency, openingBalance }, uuid(0x900 + n));
    await add('Cash', 'cash', 'SAR', '1000', 1);
    const owing = await add('Visa', 'credit', 'SAR', '-300', 2);
    await add('Mada', 'credit', 'SAR', '50', 3);
    const old = await add('Old', 'credit', 'SAR', '-20', 4);
    await add('Travel', 'cash', 'USD', '-5', 5);
    const paidOff = await add('Euro', 'credit', 'EUR', '0', 6);
    await archiveWallet(deps, active, old);
    const before = await active.session.wallets.entries(owing.id);
    const overview = await walletOverview(active);
    expect(overview.totals).toEqual(
      expect.arrayContaining([
        {
          currency: 'SAR',
          totalMinor: 73000,
          owedMinor: 32000,
          availableCashMinor: 100000,
          investmentMinor: null,
        },
        {
          currency: 'USD',
          totalMinor: -500,
          owedMinor: null,
          availableCashMinor: -500,
          investmentMinor: null,
        },
        {
          currency: 'EUR',
          totalMinor: 0,
          owedMinor: 0,
          availableCashMinor: 0,
          investmentMinor: null,
        },
      ]),
    );
    expect(paidOff.type).toBe('credit');
    expect(await active.session.wallets.entries(owing.id)).toEqual(before);
    expect(walletBalance(before, owing.id)).toBe(-30000);
  });

  it('derives balances from the ledger and totals per currency, archived included', async () => {
    const { deps, active } = await onboardedProfile();
    const cash = await createWallet(deps, active, cashForm, uuid(0x101));
    const bank = await createWallet(
      deps,
      active,
      { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '-250.5' },
      uuid(0x102),
    );
    const usd = await createWallet(
      deps,
      active,
      { name: 'Travel', type: 'cash', currency: 'USD', openingBalance: '40' },
      uuid(0x103),
    );
    await archiveWallet(deps, active, usd);
    const overview = await walletOverview(active);
    expect(overview.active.map((s) => [s.wallet.name, s.balanceMinor])).toEqual([
      ['Cash', 100000],
      ['Bank', -25050],
    ]);
    expect(overview.archived.map((s) => s.wallet.name)).toEqual(['Travel']);
    expect(overview.totals).toEqual([
      {
        currency: 'SAR',
        totalMinor: 74950,
        owedMinor: null,
        availableCashMinor: 74950,
        investmentMinor: null,
      },
      // Archived wallets count in holdings, never in available cash (§8).
      {
        currency: 'USD',
        totalMinor: 4000,
        owedMinor: null,
        availableCashMinor: 0,
        investmentMinor: null,
      },
    ]);
    // Done-when: every balance shown equals the sum of its posted entries.
    for (const { wallet, balanceMinor } of [...overview.active, ...overview.archived]) {
      const { history } = await walletDetail(active, wallet.id);
      expect(
        walletBalance(
          history.map((h) => h.entry),
          wallet.id,
        ),
      ).toBe(balanceMinor);
    }
    expect([cash.id, bank.id]).toHaveLength(2);
  });
});

describe('adjustments and opening corrections (ADR-002, EP-009)', () => {
  it('adjusts to the real balance and corrects the opening, keeping history explainable', async () => {
    const { deps, active } = await onboardedProfile();
    const wallet = await createWallet(deps, active, cashForm, uuid(0x110));
    expect(previewDifference('900', wallet, 100000)).toBe(-10000);
    expect(previewDifference('', wallet, 100000)).toBeNull();
    expect(await adjustWalletBalance(deps, active, wallet, '900', uuid(0x111))).toBe(90000);
    expect(await correctWalletOpening(deps, active, wallet, '1200', uuid(0x112))).toBe(110000);

    const detail = await walletDetail(active, wallet.id);
    expect(detail).toMatchObject({ balanceMinor: 110000, openingMinor: 120000 });
    // Newest first; the correction is dated at the opening, so it sits right after it.
    expect(detail.history.map((h) => [h.kind, h.entry.deltaMinor, h.runningMinor])).toEqual([
      ['reconcile', -10000, 110000],
      ['openingCorrection', 20000, 120000],
      ['opening', 100000, 100000],
    ]);
  });

  it('is safe to repeat and rejects invalid amounts', async () => {
    const { deps, active } = await onboardedProfile();
    const wallet = await createWallet(deps, active, cashForm, uuid(0x120));
    await adjustWalletBalance(deps, active, wallet, '-5', uuid(0x121));
    await adjustWalletBalance(deps, active, wallet, '-5', uuid(0x121));
    await correctWalletOpening(deps, active, wallet, '2000', uuid(0x122));
    await correctWalletOpening(deps, active, wallet, '2000', uuid(0x122));
    const { history, balanceMinor } = await walletDetail(active, wallet.id);
    expect(history).toHaveLength(3);
    expect(balanceMinor).toBe(100000 - 500);
    for (const text of ['', 'abc', '1.234', '1,000']) {
      expect(await problemOf(adjustWalletBalance(deps, active, wallet, text, uuid(0x123)))).toBe(
        'amount',
      );
    }
  });
});

describe('editing, archiving, deleting, restoring, ordering', () => {
  it('renames with a version check and reports a conflict', async () => {
    const { deps, active } = await onboardedProfile();
    const wallet = await createWallet(deps, active, cashForm, uuid(0x130));
    const renamed = await updateWallet(deps, active, wallet, { name: 'Pocket', type: 'other' });
    expect(renamed).toMatchObject({ name: 'Pocket', type: 'other', currency: 'SAR' });
    // The screen still holds the old version (another device or tab saved first).
    expect(await problemOf(updateWallet(deps, active, wallet, { name: 'X', type: 'cash' }))).toBe(
      'conflict',
    );
    expect(await problemOf(updateWallet(deps, active, renamed, { name: '', type: 'cash' }))).toBe(
      'name',
    );
  });

  it('archives and unarchives; archived wallets keep their balance', async () => {
    const { deps, active } = await onboardedProfile();
    const wallet = await createWallet(deps, active, cashForm, uuid(0x140));
    const archived = await archiveWallet(deps, active, wallet);
    expect((await walletOverview(active)).archived[0]?.balanceMinor).toBe(100000);
    await unarchiveWallet(deps, active, archived);
    expect((await walletOverview(active)).active).toHaveLength(1);
  });

  it('deletes an unused wallet, restores it, and refuses to delete a used one', async () => {
    const { deps, active, store, ids } = await onboardedProfile();
    const spare = await createWallet(deps, active, cashForm, uuid(0x150));
    await deleteWallet(deps, active, spare);
    let overview = await walletOverview(active);
    expect(overview.active).toEqual([]);
    expect(overview.totals).toEqual([]);
    expect(overview.deleted.map((w) => w.id)).toEqual([spare.id]);
    await restoreWallet(deps, active, overview.deleted[0]!);
    overview = await walletOverview(active);
    expect(overview.active.map((s) => s.balanceMinor)).toEqual([100000]);

    // A transaction makes the wallet "in use" (EP-007): archive only.
    const ledger = new LedgerStore(store, active.profile.id, ids);
    const used = overview.active[0]!.wallet;
    await ledger.apply(await ledger.load(), {
      type: 'transaction.record',
      idempotencyKey: uuid(0x151),
      actorId: active.profile.id,
      deviceId: active.profile.deviceId,
      issuedAt: '2026-11-04T10:00:00.000Z',
      payload: {
        transactionId: uuid(0x152),
        kind: 'expense',
        walletId: used.id,
        categoryId: null,
        amountMinor: 1000,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: '2026-11-04T10:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
    });
    const detail = await walletDetail(active, used.id);
    expect(detail.inUse).toBe(true);
    expect(detail.history[0]).toMatchObject({ kind: 'posting', runningMinor: 99000 });
    expect(await problemOf(deleteWallet(deps, active, detail.wallet))).toBe('inUse');
  });

  it('moves wallets up and down, archived ones included', async () => {
    const { deps, active } = await onboardedProfile();
    const names = ['A', 'B', 'C'];
    for (const [i, name] of names.entries()) {
      await createWallet(deps, active, { ...cashForm, name }, uuid(0x160 + i));
    }
    const order = async () => (await walletOverview(active)).active.map((s) => s.wallet.name);
    const idOf = async (name: string) =>
      (await walletOverview(active)).active.find((s) => s.wallet.name === name)!.wallet.id;
    await moveWallet(deps, active, await idOf('C'), 'up');
    expect(await order()).toEqual(['A', 'C', 'B']);
    await moveWallet(deps, active, await idOf('A'), 'up');
    expect(await order()).toEqual(['A', 'C', 'B']);
    await moveWallet(deps, active, await idOf('A'), 'down');
    expect(await order()).toEqual(['C', 'A', 'B']);
    // Archived wallets are not neighbours of active ones: A is now last, so down does nothing.
    const b = (await walletOverview(active)).active.find((s) => s.wallet.name === 'B')!.wallet;
    await archiveWallet(deps, active, b);
    const before = (await walletOverview(active)).archived.map((s) => s.wallet.sortOrder);
    await moveWallet(deps, active, await idOf('A'), 'down');
    expect(await order()).toEqual(['C', 'A']);
    expect((await walletOverview(active)).archived.map((s) => s.wallet.sortOrder)).toEqual(before);
    await moveWallet(deps, active, await idOf('A'), 'up');
    expect(await order()).toEqual(['A', 'C']);
  });
});
