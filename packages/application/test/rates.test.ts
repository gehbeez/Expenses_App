// EP-030 manual exchange rates (ADR-001, ADR-038): the rate table, the S06 estimate and AT-07.
import { describe, expect, it } from 'vitest';
import {
  RateError,
  changeBaseCurrency,
  createWallet,
  deleteExchangeRate,
  destinationAtTypedRate,
  entryDetail,
  openTransactionEditor,
  previewTransferRate,
  ratesView,
  saveExchangeRate,
  saveTransaction,
  suggestedTransferRate,
  transactionFormError,
  walletDetail,
  walletOverview,
  type AppDeps,
  type OpenProfile,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let keys = 0xb000;
const key = () => uuid(keys++);

async function setup() {
  const ctx = await onboardedProfile();
  const wallet = (name: string, currency: string, opening: string) =>
    createWallet(
      ctx.deps,
      ctx.active,
      { name, type: 'cash', currency, openingBalance: opening },
      key(),
    );
  const usd = await wallet('Dollars', 'USD', '100');
  const sar = await wallet('Riyals', 'SAR', '0');
  return { ...ctx, usd, sar };
}

const problemOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    if (error instanceof RateError) return error.problem;
    throw error;
  }
  return null;
};

const balance = async (active: OpenProfile, id: string) =>
  (await walletDetail(active, id)).balanceMinor;

async function transferForm(deps: AppDeps, active: OpenProfile, from: string, to: string) {
  const editor = await openTransactionEditor(deps, active, {
    action: 'create',
    type: 'transfer',
    walletId: from,
  });
  return { editor, form: { ...editor.form, destinationWalletId: to } };
}

describe('rate table (EP-030)', () => {
  it('sets one rate per currency against the base, dated today, normalized', async () => {
    const { deps, active } = await setup();
    const saved = await saveExchangeRate(deps, active, { currency: 'usd', rate: '03.750' }, null);
    expect(saved).toMatchObject({
      currency: 'USD',
      quoteCurrency: 'SAR',
      rate: '3.75',
      setOn: '2026-11-04',
      source: 'manual',
      version: 0,
    });
    const view = await ratesView(active);
    expect(view.rates.map((r) => r.currency)).toEqual(['USD']);
    expect(view.missing).toEqual([]);
    expect(view.choices).not.toContain('SAR');
  });

  it('rejects the base currency, an unknown one, a zero or too precise rate, and a stale form', async () => {
    const { deps, active } = await setup();
    expect(
      await problemOf(saveExchangeRate(deps, active, { currency: 'SAR', rate: '1' }, null)),
    ).toBe('currency');
    expect(
      await problemOf(saveExchangeRate(deps, active, { currency: 'ZZZ', rate: '1' }, null)),
    ).toBe('currency');
    for (const rate of ['0', '0.000', '-1', '1,5', '1.1234567', '']) {
      expect(await problemOf(saveExchangeRate(deps, active, { currency: 'USD', rate }, null))).toBe(
        'rate',
      );
    }
    await saveExchangeRate(deps, active, { currency: 'USD', rate: '3.75' }, null);
    expect(
      await problemOf(saveExchangeRate(deps, active, { currency: 'USD', rate: '3.8' }, null)),
    ).toBe('conflict');
  });

  it('deletes a rate; a deleted one cannot be deleted again', async () => {
    const { deps, active } = await setup();
    const saved = await saveExchangeRate(deps, active, { currency: 'USD', rate: '3.75' }, null);
    await deleteExchangeRate(deps, active, saved.id, saved.version);
    expect((await ratesView(active)).rates).toEqual([]);
    expect((await ratesView(active)).missing).toEqual(['USD']);
    expect(await problemOf(deleteExchangeRate(deps, active, saved.id, saved.version + 1))).toBe(
      'notFound',
    );
  });

  it('keeps rates of an earlier base currency apart, unused (D1)', async () => {
    const { deps, active } = await setup();
    await saveExchangeRate(deps, active, { currency: 'USD', rate: '3.75' }, null);
    await changeBaseCurrency(deps, active, 'EUR');
    const view = await ratesView(active);
    expect(view.rates).toEqual([]);
    expect(view.otherRates.map((r) => [r.currency, r.quoteCurrency])).toEqual([['USD', 'SAR']]);
    expect(view.missing).toEqual(['SAR', 'USD']);
  });
});

describe('S06 combined estimate (EP-030, D3)', () => {
  it('shows no figure until every currency has a rate, then the labelled estimate', async () => {
    const { deps, active } = await setup();
    expect((await walletOverview(active)).estimate).toEqual({
      status: 'missingRates',
      missing: ['USD'],
    });
    await saveExchangeRate(deps, active, { currency: 'USD', rate: '3.75' }, null);
    expect((await walletOverview(active)).estimate).toEqual({
      status: 'estimate',
      total: { currency: 'SAR', amountMinor: 37500 },
      rates: [{ currency: 'USD', rate: '3.75', setOn: '2026-11-04' }],
    });
  });

  it('needs no estimate when every wallet is in the base currency', async () => {
    const { deps, active } = await onboardedProfile();
    await createWallet(
      deps,
      active,
      { name: 'C', type: 'cash', currency: 'SAR', openingBalance: '5' },
      key(),
    );
    expect((await walletOverview(active)).estimate).toEqual({ status: 'notNeeded' });
  });
});

describe('transfer by rate (AT-07, D2)', () => {
  it('AT-07: 100 USD into a SAR wallet at 3.75: -100 USD, +375 SAR, rate saved and unchanged by the table', async () => {
    const { deps, active, usd, sar } = await setup();
    const { editor, form } = await transferForm(deps, active, usd.id, sar.id);
    const typed = { ...form, amount: '100', rate: '3.75' };
    expect(destinationAtTypedRate(editor, typed)).toBe(37500);
    expect(previewTransferRate(editor, typed)).toBe('3.75');
    const ref = await saveTransaction(deps, active, editor, typed, key());
    expect(await balance(active, usd.id)).toBe(0);
    expect(await balance(active, sar.id)).toBe(37500);
    expect(await entryDetail(active, ref)).toMatchObject({
      transfer: { rate: '3.75', sourceAmountMinor: 10000, destinationAmountMinor: 37500 },
    });
    // Changing or deleting the table's rate never changes the saved one.
    const rate = await saveExchangeRate(deps, active, { currency: 'USD', rate: '4' }, null);
    await deleteExchangeRate(deps, active, rate.id, rate.version);
    expect(await entryDetail(active, ref)).toMatchObject({ transfer: { rate: '3.75' } });
    expect(await balance(active, sar.id)).toBe(37500);
  });

  it('suggests the table rate, or the inverse of the opposite pair', async () => {
    const { deps, active, usd, sar } = await setup();
    await saveExchangeRate(deps, active, { currency: 'USD', rate: '3.75' }, null);
    const there = await transferForm(deps, active, usd.id, sar.id);
    expect(suggestedTransferRate(there.editor, there.form)).toMatchObject({
      rate: '3.75',
      inverted: false,
    });
    const back = await transferForm(deps, active, sar.id, usd.id);
    expect(suggestedTransferRate(back.editor, back.form)).toMatchObject({
      rate: '0.266667',
      inverted: true,
    });
    const same = await transferForm(deps, active, sar.id, sar.id);
    expect(suggestedTransferRate(same.editor, same.form)).toBeNull();
  });

  it('saves a typed rate as typed, and an unchanged edit posts nothing more', async () => {
    const { deps, active, usd, sar } = await setup();
    const { editor, form } = await transferForm(deps, active, usd.id, sar.id);
    // 10 USD at 3.755555 = 37.55555 SAR -> 37.56; the amounts alone would give 3.756.
    const ref = await saveTransaction(
      deps,
      active,
      editor,
      { ...form, amount: '10', rate: '3.755555' },
      key(),
    );
    expect(await entryDetail(active, ref)).toMatchObject({
      transfer: { rate: '3.755555', destinationAmountMinor: 3756 },
    });
    const entries = (await walletDetail(active, sar.id)).history.length;
    const edit = await openTransactionEditor(deps, active, { action: 'edit', ref });
    expect(edit.form).toMatchObject({ rate: '3.755555', destinationAmount: '37.56' });
    await saveTransaction(deps, active, edit, edit.form, key());
    expect((await walletDetail(active, sar.id)).history.length).toBe(entries);
  });

  it('a transfer saved from two amounts keeps no typed rate on edit', async () => {
    const { deps, active, usd, sar } = await setup();
    const { editor, form } = await transferForm(deps, active, usd.id, sar.id);
    const ref = await saveTransaction(
      deps,
      active,
      editor,
      { ...form, amount: '100', destinationAmount: '375' },
      key(),
    );
    const edit = await openTransactionEditor(deps, active, { action: 'edit', ref });
    expect(edit.form.rate).toBeUndefined();
  });

  it('rejects an invalid typed rate, or one that rounds the amount to nothing', async () => {
    const { deps, active, usd, sar } = await setup();
    const { editor, form } = await transferForm(deps, active, usd.id, sar.id);
    expect(transactionFormError(editor, { ...form, amount: '1', rate: 'abc' })).toBe('rate');
    expect(transactionFormError(editor, { ...form, amount: '0.01', rate: '0.1' })).toBe('rate');
    expect(transactionFormError(editor, { ...form, amount: '1', rate: '3.75' })).toBeNull();
  });
});
