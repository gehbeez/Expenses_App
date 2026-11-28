// Savings goal figures (EP-095, ADR-041). Pure and deterministic: integer minor units, no clock.
// A goal only tracks; nothing here posts or reads the ledger.
import type { LocalDate } from '@expense-planner/contracts';
import { checkedAdd } from './money.ts';
import { DomainError } from './errors.ts';

export interface GoalProgress {
  /** What the goal has reached: its wallets' balances or its set-aside total. May be negative. */
  savedMinor: number;
  targetMinor: number;
  /** Whole percent reached, rounded down; 0 when nothing (or less than nothing) is saved. */
  percent: number;
  /** What is still needed, between zero and the target. */
  leftMinor: number;
  reached: boolean;
}

/** Progress of one goal (ADR-041). The percent can pass 100; a bar caps it when drawn. */
export function goalProgress(savedMinor: number, targetMinor: number): GoalProgress {
  if (!Number.isSafeInteger(savedMinor) || !Number.isSafeInteger(targetMinor)) {
    throw new DomainError('AMOUNT_OVERFLOW', 'goal amounts must be safe integers');
  }
  if (targetMinor <= 0) throw new DomainError('VALIDATION_ERROR', 'a goal target is above zero');
  const percent = savedMinor <= 0 ? 0 : Number((BigInt(savedMinor) * 100n) / BigInt(targetMinor));
  // A total below zero counts as zero here, so what is left never exceeds the target.
  const left = targetMinor - (savedMinor > 0 ? savedMinor : 0);
  return {
    savedMinor,
    targetMinor,
    percent,
    leftMinor: left > 0 ? left : 0,
    reached: savedMinor >= targetMinor,
  };
}

/** The sum of a goal's wallet balances (linked wallets, D2); deleted wallets are passed as 0. */
export function walletsSaved(balancesMinor: readonly number[]): number {
  return balancesMinor.reduce((sum, b) => checkedAdd(sum, b), 0);
}

/** The set-aside total (D5): entries add or take back; shown as never below zero. */
export function setAsideTotal(entries: readonly { amountMinor: number }[]): number {
  const total = entries.reduce((sum, e) => checkedAdd(sum, e.amountMinor), 0);
  return total > 0 ? total : 0;
}

/**
 * Whether entries can take back `amountMinor` (a negative amount) without the total going below
 * zero (D5). Adding is always allowed.
 */
export function canTakeBack(entries: readonly { amountMinor: number }[], amountMinor: number) {
  const total = entries.reduce((sum, e) => checkedAdd(sum, e.amountMinor), 0);
  return checkedAdd(total, amountMinor) >= 0;
}

export type MonthlyNeed =
  | { kind: 'none' }
  | { kind: 'reached' }
  | { kind: 'passed' }
  | { kind: 'perMonth'; amountMinor: number; months: number };

function monthIndex(date: LocalDate): number {
  const [year, month] = date.split('-').map(Number) as [number, number];
  return year * 12 + (month - 1);
}

/**
 * What the goal still needs each month to reach its target date (D6): what is left divided by
 * the whole months left, the current month included, rounded up to the minor unit. Past the
 * date the answer is `passed`; without a date it is `none`.
 */
export function monthlyNeed(
  progress: GoalProgress,
  today: LocalDate,
  targetDate: LocalDate | null,
): MonthlyNeed {
  if (targetDate === null) return { kind: 'none' };
  if (progress.reached) return { kind: 'reached' };
  if (targetDate < today) return { kind: 'passed' };
  const months = monthIndex(targetDate) - monthIndex(today) + 1;
  const left = BigInt(progress.leftMinor);
  const each = (left + BigInt(months) - 1n) / BigInt(months);
  return { kind: 'perMonth', amountMinor: Number(each), months };
}
