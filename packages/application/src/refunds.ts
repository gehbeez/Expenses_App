// Refund use cases (ADR-025, EP-063). The screens arrive with the second EP-063 PR.
import type {
  CurrencyCode,
  Refund,
  RefundInput,
  RefundLink,
  Transaction,
  Uuid,
} from '@expense-planner/contracts';
import { refundLines, refundsOutstanding, type RefundLine } from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';

/** Why the ledger rejected a refund change; the screens show a message for each. */
export type RefundProblem =
  | 'originalNotExpense'
  | 'overCap'
  | 'beforeOriginal'
  | 'amountOrRateNeeded'
  | 'appliedMismatch'
  | 'categoryRules'
  | 'linkChanged'
  | 'alreadyLinked'
  | 'flagsDiffer'
  | 'originalProtected'
  | 'hasFeeRefunds';

const PROBLEMS: ReadonlySet<string> = new Set<RefundProblem>([
  'originalNotExpense',
  'overCap',
  'beforeOriginal',
  'amountOrRateNeeded',
  'appliedMismatch',
  'categoryRules',
  'linkChanged',
  'alreadyLinked',
  'flagsDiffer',
  'originalProtected',
  'hasFeeRefunds',
]);

/** The problem behind a rejected command, or null for any other failure. */
export function refundProblemOf(error: unknown): RefundProblem | null {
  const message = error instanceof Error ? error.message : '';
  const name = message.startsWith('refund:') ? message.slice('refund:'.length) : '';
  return PROBLEMS.has(name) ? (name as RefundProblem) : null;
}

const CHANGED = ['ledger', 'transactions', 'wallets', 'budgets'] as const;

export async function recordRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  input: RefundInput,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const refund = await session.refunds.record(input, idempotencyKey);
  deps.events.emit(CHANGED);
  return refund;
}

export async function reviseRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  input: RefundInput,
  expectedVersion: number,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const refund = await session.refunds.revise(input, expectedVersion, idempotencyKey);
  deps.events.emit(CHANGED);
  return refund;
}

export async function voidRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  refund: Pick<Refund, 'id' | 'version'>,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const voided = await session.refunds.void(refund.id, refund.version, idempotencyKey);
  deps.events.emit(CHANGED);
  return voided;
}

/** Posts nothing, but reports regroup the refund under the original's category. */
export async function linkRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  input: RefundLink,
  expectedVersion: number,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const refund = await session.refunds.link(input, expectedVersion, idempotencyKey);
  deps.events.emit(CHANGED);
  return refund;
}

export async function voidTransferWithFeeRefunds(
  deps: AppDeps,
  { session }: OpenProfile,
  transfer: { id: Uuid; version: number },
  idempotencyKey: Uuid,
): Promise<void> {
  await session.refunds.voidTransferWithFeeRefunds(transfer.id, transfer.version, idempotencyKey);
  deps.events.emit(CHANGED);
}

export interface RefundSummary {
  currency: CurrencyCode;
  refundedMinor: number;
  refundableMinor: number;
  /** Newest first, voided ones included. */
  refunds: Refund[];
}

/** S05: what has come back on an expense, and what still can. */
export async function refundSummary(
  { session }: OpenProfile,
  original: Pick<Transaction, 'id' | 'amountMinor' | 'currency'>,
): Promise<RefundSummary> {
  const refunds = await session.refunds.listForOriginal(original.id);
  const { refundedMinor, refundableMinor } = refundsOutstanding(original, refunds);
  return {
    currency: original.currency,
    refundedMinor,
    refundableMinor,
    refunds: [...refunds].sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1)),
  };
}

/** Refund lines for reports, reading each original directly as it may fall in another month. */
export async function loadRefundLines({ session }: OpenProfile): Promise<RefundLine[]> {
  const refunds = await session.refunds.list();
  if (refunds.length === 0) return [];
  const ids = [...new Set(refunds.flatMap((r) => r.originalTransactionId ?? []))];
  const found = await Promise.all(ids.map((id) => session.transactions.get(id)));
  const originals = new Map(found.flatMap((t) => (t ? [[t.id, t] as const] : [])));
  return refundLines(refunds, originals);
}
