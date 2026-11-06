// How a wallet's balance reads (ADR-026). Display only: stored balances and the ledger never change.
import type { CurrencyCode, Wallet } from '@expense-planner/contracts';
import { checkedAdd } from './money.ts';

export interface WalletBalanceView {
  /** The label beside the amount: a credit wallet names what its balance means. */
  label: 'balance' | 'amountOwed' | 'creditBalance';
  /** Positive for an amount owed; otherwise the balance itself, with its sign. */
  amountMinor: number;
  /** ADR-002: below zero is a warning on every wallet but a credit wallet. */
  warnNegative: boolean;
}

export function walletBalanceView(type: Wallet['type'], balanceMinor: number): WalletBalanceView {
  if (type !== 'credit') {
    return { label: 'balance', amountMinor: balanceMinor, warnNegative: balanceMinor < 0 };
  }
  if (balanceMinor < 0) {
    return { label: 'amountOwed', amountMinor: -balanceMinor, warnNegative: false };
  }
  return {
    label: balanceMinor > 0 ? 'creditBalance' : 'balance',
    amountMinor: balanceMinor,
    warnNegative: false,
  };
}

/**
 * S06: what credit wallets owe, per currency. Only wallets below zero add to it, so one card's
 * credit balance does not hide another's debt. A currency with credit wallets that owe nothing
 * has 0; a currency with none is absent.
 */
export function amountsOwed(
  wallets: readonly {
    wallet: Pick<Wallet, 'type' | 'currency'>;
    balanceMinor: number;
  }[],
): Map<CurrencyCode, number> {
  const owed = new Map<CurrencyCode, number>();
  for (const { wallet, balanceMinor } of wallets) {
    if (wallet.type !== 'credit') continue;
    const before = owed.get(wallet.currency) ?? 0;
    owed.set(wallet.currency, balanceMinor < 0 ? checkedAdd(before, -balanceMinor) : before);
  }
  return owed;
}
