// Credit card figures (EP-041, ADR-032 as amended 2026-12-11; Batch 11 D12, O2). Worked out from
// the user's own ledger entries, never from a bank: nothing here posts or is stored.
import type { LocalDate, Uuid } from '@expense-planner/contracts';
import { addDays } from './recurrence.ts';
import { checkedAdd } from './money.ts';
import { uuidV5 } from './uuidV5.ts';

function ymd(date: LocalDate): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y ?? 0, m ?? 1, d ?? 1];
}

function dateOf(year: number, month: number, day: number): LocalDate {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(Math.min(day, last)).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** The given day in a month, or the month's last day when it has fewer (ADR-016). */
export function dayInMonth(year: number, month: number, day: number): LocalDate {
  const shift = month - 1;
  const y = year + Math.floor(shift / 12);
  const m = (((shift % 12) + 12) % 12) + 1;
  return dateOf(y, m, day);
}

export interface StatementCycle {
  /** The last statement date on or before today, or null before the first one. */
  lastStatement: LocalDate;
  /** The statement date before `lastStatement`. */
  previousStatement: LocalDate;
  /** The next statement date after today. */
  nextStatement: LocalDate;
  /** The due date of the last statement: the first due day after it. */
  dueDate: LocalDate;
}

/** Statement and due dates around `today` from the stored days (ADR-032, ADR-016). */
export function statementCycle(
  statementDay: number,
  paymentDueDay: number,
  today: LocalDate,
): StatementCycle {
  const [y, m] = ymd(today);
  let last = dayInMonth(y, m, statementDay);
  let monthOffset = 0;
  if (last > today) {
    monthOffset = -1;
    last = dayInMonth(y, m - 1, statementDay);
  }
  const previousStatement = dayInMonth(y, m - 1 + monthOffset, statementDay);
  const nextStatement = dayInMonth(y, m + 1 + monthOffset, statementDay);
  const [ly, lm] = ymd(last);
  let dueDate = dayInMonth(ly, lm, paymentDueDay);
  if (dueDate <= last) dueDate = dayInMonth(ly, lm + 1, paymentDueDay);
  return { lastStatement: last, previousStatement, nextStatement, dueDate };
}

/** A ledger entry of the credit wallet, as the figures need it. */
export interface CardEntry {
  id: string;
  occurredLocalDate: LocalDate;
  deltaMinor: number;
  entryType: string;
  affectsBalance: boolean;
  /** What posted it; a refund's entries count as refunds in the cycle totals. */
  sourceType?: string;
}

export interface CreditFigures {
  limitMinor: number | null;
  /** Today's amount owed (ADR-026): what the wallet is below zero, or 0. */
  outstandingMinor: number;
  /** Limit − outstanding, when not over the limit and a limit is set. */
  availableMinor: number | null;
  /** How far the balance is above the limit, when it is. */
  overLimitMinor: number | null;
  /** Amount owed at the end of the last statement date; 0 when in credit. */
  statementBalanceMinor: number;
  /** True when the wallet was in credit at the end of the last statement date. */
  statementInCredit: boolean;
  /** Statement balance less eligible credits after it, never below zero (O2). */
  leftToPayMinor: number;
  /** Eligible payments and credits after the statement date, each entry once. */
  creditsAfterStatementMinor: number;
}

/**
 * Whether an entry is an eligible payment or credit (O2, Batch 11 rev. 3): money into the card
 * (payments, refunds, income, debt receipts) and the reversal of such money (negative). Purchases
 * and their reversals, balance adjustments and opening corrections are not payments.
 */
function creditPart(e: CardEntry): number {
  if (!e.affectsBalance) return 0;
  if (e.entryType === 'OPENING' || e.entryType === 'ADJUSTMENT') return 0;
  if (e.entryType === 'REVERSAL') return e.deltaMinor < 0 ? e.deltaMinor : 0;
  return e.deltaMinor > 0 ? e.deltaMinor : 0;
}

/**
 * The five credit figures of S07's card panel (D12). The balance is the wallet's signed balance
 * from the ledger (negative when owed). Purchases after the statement date never raise what is left
 * to pay on it; credits beyond it stay in the wallet's balance, never lost.
 */
export function creditFigures(input: {
  limitMinor: number | null;
  /** Today's signed balance. */
  balanceMinor: number;
  /** Signed balance at the end of the last statement date. */
  statementEndBalanceMinor: number;
  lastStatement: LocalDate;
  /** The wallet's entries; those after `lastStatement` are read for credits. */
  entries: readonly CardEntry[];
}): CreditFigures {
  const outstandingMinor = input.balanceMinor < 0 ? -input.balanceMinor : 0;
  const limit = input.limitMinor;
  const over = limit !== null && outstandingMinor > limit;
  const seen = new Set<string>();
  let credits = 0;
  for (const e of input.entries) {
    if (e.occurredLocalDate <= input.lastStatement || seen.has(e.id)) continue;
    seen.add(e.id);
    credits = checkedAdd(credits, creditPart(e));
  }
  const creditsAfter = Math.max(0, credits);
  const statementBalanceMinor =
    input.statementEndBalanceMinor < 0 ? -input.statementEndBalanceMinor : 0;
  return {
    limitMinor: limit,
    outstandingMinor,
    availableMinor: limit === null || over ? null : limit - outstandingMinor,
    overLimitMinor: limit !== null && over ? outstandingMinor - limit : null,
    statementBalanceMinor,
    statementInCredit: input.statementEndBalanceMinor > 0,
    leftToPayMinor: Math.max(0, statementBalanceMinor - creditsAfter),
    creditsAfterStatementMinor: creditsAfter,
  };
}

/** The current cycle's movements on S07's card panel (D12): each opens S03 for the same dates. */
export interface CycleTotals {
  /** Purchases and other money out, less their reversals. */
  spentMinor: number;
  /** Payments and other money in that is not a refund, less their reversals. */
  paymentsMinor: number;
  /** Refunds into the card, less their reversals (ADR-025). */
  refundsMinor: number;
}

/**
 * Totals of the entries dated from `from` to `to` (inclusive). Balance adjustments and opening
 * corrections are left out, as they are not spending or payments (O2, A5); each entry counts once.
 */
export function cycleTotals(
  entries: readonly CardEntry[],
  from: LocalDate,
  to: LocalDate,
): CycleTotals {
  let spent = 0;
  let payments = 0;
  let refunds = 0;
  const seen = new Set<string>();
  for (const e of entries) {
    if (!e.affectsBalance || seen.has(e.id)) continue;
    if (e.occurredLocalDate < from || e.occurredLocalDate > to) continue;
    if (e.entryType === 'OPENING' || e.entryType === 'ADJUSTMENT') continue;
    seen.add(e.id);
    if (e.sourceType === 'refund') refunds = checkedAdd(refunds, e.deltaMinor);
    else if (e.entryType === 'REVERSAL') {
      // A reversal undoes the entry it mirrors: money back undoes a purchase, money out a payment.
      if (e.deltaMinor > 0) spent = checkedAdd(spent, -e.deltaMinor);
      else payments = checkedAdd(payments, e.deltaMinor);
    } else if (e.deltaMinor < 0) spent = checkedAdd(spent, -e.deltaMinor);
    else payments = checkedAdd(payments, e.deltaMinor);
  }
  return { spentMinor: spent, paymentsMinor: payments, refundsMinor: refunds };
}

/** Whether a card has expired by `today` (after the last day of its expiry month). */
export function cardExpired(
  card: { expiryMonth: number | null; expiryYear: number | null },
  today: LocalDate,
): boolean {
  if (card.expiryMonth === null || card.expiryYear === null) return false;
  return addDays(dayInMonth(card.expiryYear, card.expiryMonth, 31), 0) < today;
}

const WALLET_DETAILS_NAMESPACE = 'b6f2a1c4-41d3-5e8a-9c47-2f0d8e5a7b31';

/**
 * The id of a wallet's details record (Batch 11, option A): derived from the wallet, so a wallet
 * has at most one, and two devices that add details offline make the same record.
 */
export function walletDetailsId(walletId: Uuid): Uuid {
  return uuidV5(WALLET_DETAILS_NAMESPACE, `wallet-details/${walletId}`);
}
