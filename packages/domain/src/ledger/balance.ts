import type {
  AdjustmentKind,
  CurrencyCode,
  LedgerEntry,
  MinorAmount,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import { checkedAdd } from '../money.ts';

/**
 * Wallet balance: the sum of the wallet's balance-affecting entries, OPENING included
 * (blueprint §33). Reversals carry the same flag as the entry they cancel, so they net out.
 */
export function walletBalance(entries: readonly LedgerEntry[], walletId: Uuid): MinorAmount {
  let balance = 0;
  for (const entry of entries) {
    if (entry.walletId === walletId && entry.affectsBalance) {
      balance = checkedAdd(balance, entry.deltaMinor);
    }
  }
  return balance;
}

/** Kind of an ADJUSTMENT entry; entries from before EP-009 have none and count as reconcile. */
export function adjustmentKindOf(entry: LedgerEntry): AdjustmentKind | null {
  if (entry.entryType !== 'ADJUSTMENT') return null;
  return entry.adjustmentKind ?? 'reconcile';
}

/**
 * Opening balance as the user sees it (EP-009): the OPENING entry plus its corrections.
 * Reconcile adjustments are not part of it.
 */
export function openingBalance(entries: readonly LedgerEntry[], walletId: Uuid): MinorAmount {
  let opening = 0;
  for (const entry of entries) {
    if (entry.walletId !== walletId) continue;
    if (entry.entryType === 'OPENING' || adjustmentKindOf(entry) === 'openingCorrection') {
      opening = checkedAdd(opening, entry.deltaMinor);
    }
  }
  return opening;
}

/** Entries of a record that no REVERSAL entry has cancelled yet. */
export function activeEntries(entries: readonly LedgerEntry[], sourceId: Uuid): LedgerEntry[] {
  const reversed = new Set(
    entries.flatMap((e) => (e.reversesEntryId === null ? [] : [e.reversesEntryId])),
  );
  return entries.filter(
    (e) => e.sourceId === sourceId && e.entryType !== 'REVERSAL' && !reversed.has(e.id),
  );
}

/**
 * Total balance per currency across wallets. Archived wallets still count; deleted
 * (tombstoned) wallets do not (DECISIONS.md, EP-007). Currencies are never mixed.
 */
export function walletTotals(
  wallets: Iterable<Wallet>,
  entries: readonly LedgerEntry[],
): Map<CurrencyCode, MinorAmount> {
  const totals = new Map<CurrencyCode, MinorAmount>();
  for (const wallet of wallets) {
    if (wallet.deletedAt !== null) continue;
    const balance = walletBalance(entries, wallet.id);
    totals.set(wallet.currency, checkedAdd(totals.get(wallet.currency) ?? 0, balance));
  }
  return totals;
}
