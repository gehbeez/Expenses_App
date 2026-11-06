import type { Wallet } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import { DomainError, amountsOwed, walletBalanceView } from '../src/index.ts';

const row = (type: Wallet['type'], currency: Wallet['currency'], balanceMinor: number) => ({
  wallet: { type, currency },
  balanceMinor,
});

describe('walletBalanceView (ADR-026)', () => {
  it('a credit wallet below zero shows the amount owed, as a positive amount, with no warning', () => {
    expect(walletBalanceView('credit', -50000)).toEqual({
      label: 'amountOwed',
      amountMinor: 50000,
      warnNegative: false,
    });
  });

  it('a credit wallet above zero shows a credit balance', () => {
    expect(walletBalanceView('credit', 1200)).toEqual({
      label: 'creditBalance',
      amountMinor: 1200,
      warnNegative: false,
    });
  });

  it('a credit wallet at zero shows a plain balance', () => {
    expect(walletBalanceView('credit', 0)).toEqual({
      label: 'balance',
      amountMinor: 0,
      warnNegative: false,
    });
  });

  it.each(['cash', 'bank', 'other'] as const)('%s keeps its sign and warns below zero', (type) => {
    expect(walletBalanceView(type, -1)).toEqual({
      label: 'balance',
      amountMinor: -1,
      warnNegative: true,
    });
    expect(walletBalanceView(type, 1).warnNegative).toBe(false);
    expect(walletBalanceView(type, 0).warnNegative).toBe(false);
  });

  it('handles the largest supported amount exactly', () => {
    expect(walletBalanceView('credit', -Number.MAX_SAFE_INTEGER).amountMinor).toBe(
      Number.MAX_SAFE_INTEGER,
    );
  });
});

describe('amountsOwed (ADR-026)', () => {
  it('adds only wallets below zero, per currency', () => {
    const owed = amountsOwed([
      row('credit', 'SAR', -500),
      row('credit', 'SAR', -200),
      row('credit', 'SAR', 900),
      row('credit', 'USD', -1),
      row('bank', 'SAR', -7777),
      row('cash', 'EUR', -5),
    ]);
    expect([...owed]).toEqual([
      ['SAR', 700],
      ['USD', 1],
    ]);
  });

  it('a currency whose credit wallets owe nothing has 0; one with none is absent', () => {
    expect([...amountsOwed([row('credit', 'SAR', 100), row('credit', 'USD', 0)])]).toEqual([
      ['SAR', 0],
      ['USD', 0],
    ]);
    expect(amountsOwed([row('cash', 'SAR', 100)]).size).toBe(0);
  });

  it('rejects a total past the safe range rather than rounding it', () => {
    expect(() =>
      amountsOwed([
        row('credit', 'SAR', -Number.MAX_SAFE_INTEGER),
        row('credit', 'SAR', -Number.MAX_SAFE_INTEGER),
      ]),
    ).toThrow(DomainError);
  });
});
