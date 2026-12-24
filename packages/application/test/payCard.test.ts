// F-05.06 ("Pay card", owner, 2026-12-24): S07 of a credit wallet opens S04 as a transfer into
// the card, from another wallet, with what is left to pay filled in. It is an ordinary transfer:
// nothing posts until the user saves, and saving adds no expense (INV-D14).
import { describe, expect, it } from 'vitest';
import {
  amountText,
  createWallet,
  dashboard,
  openTransactionEditor,
  saveTransaction,
  walletOverview,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x7b0000;
const key = () => uuid(n++);

async function setup(cardFirst: boolean) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 0x7b1000);
  const card = () =>
    createWallet(
      ctx.deps,
      ctx.active,
      { name: 'Visa', type: 'credit', currency: 'SAR', openingBalance: '-2500' },
      key(),
    );
  const bank = () =>
    createWallet(
      ctx.deps,
      ctx.active,
      { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '10000' },
      key(),
    );
  const [visa, current] = cardFirst
    ? [await card(), await bank()]
    : [await bank(), await card()].reverse();
  return { ...ctx, visa: visa!, bank: current! };
}

const payCard = (s: Awaited<ReturnType<typeof setup>>, amountMinor?: number) =>
  openTransactionEditor(s.deps, s.active, {
    action: 'create',
    type: 'transfer',
    toWalletId: s.visa.id,
    ...(amountMinor === undefined ? {} : { amountMinor }),
  });

const balance = async (s: Awaited<ReturnType<typeof setup>>, id: string) =>
  (await walletOverview(s.active)).active.find((w) => w.wallet.id === id)!.balanceMinor;

describe('Pay card (F-05.06)', () => {
  it('opens a transfer into the card from another wallet, with the amount filled in', async () => {
    for (const cardFirst of [true, false]) {
      const s = await setup(cardFirst);
      const e = await payCard(s, 250_000);
      expect(e.form.type).toBe('transfer');
      expect(e.form.destinationWalletId).toBe(s.visa.id);
      // Never the card itself, even when it is the first wallet in the list.
      expect(e.form.walletId).toBe(s.bank.id);
      expect(e.form.amount).toBe(amountText(250_000, 'SAR'));
    }
  });

  it('leaves the amount empty when nothing is left to pay or the source is in another currency', async () => {
    const s = await setup(true);
    expect((await payCard(s)).form.amount).toBe('');
    expect((await payCard(s, 0)).form.amount).toBe('');
    expect((await payCard(s, -5)).form.amount).toBe('');

    const usdOnly = await onboardedProfile('SAR', 'Asia/Riyadh', 0x7b2000);
    const visa = await createWallet(
      usdOnly.deps,
      usdOnly.active,
      { name: 'Visa', type: 'credit', currency: 'SAR', openingBalance: '-100' },
      key(),
    );
    const usd = await createWallet(
      usdOnly.deps,
      usdOnly.active,
      { name: 'Dollars', type: 'bank', currency: 'USD', openingBalance: '500' },
      key(),
    );
    const e = await openTransactionEditor(usdOnly.deps, usdOnly.active, {
      action: 'create',
      type: 'transfer',
      toWalletId: visa.id,
      amountMinor: 10_000,
    });
    expect(e.form.walletId).toBe(usd.id);
    expect(e.form.amount).toBe('');
  });

  it('posts nothing until saved; saving lowers what is owed and adds no expense', async () => {
    const s = await setup(true);
    const e = await payCard(s, 250_000);
    expect(await balance(s, s.visa.id)).toBe(-250_000);

    await saveTransaction(s.deps, s.active, e, e.form, key());
    expect(await balance(s, s.visa.id)).toBe(0);
    expect(await balance(s, s.bank.id)).toBe(750_000);
    const month = (await dashboard(s.deps, s.active, { kind: 'month' }, 'SAR')).summary!;
    expect(month).toMatchObject({ incomeMinor: 0, expenseMinor: 0 });
  });
});
