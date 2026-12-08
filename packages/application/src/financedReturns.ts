// ADR-048 (EP-104): the Return of a financed purchase. One command with a wallet part (cash back,
// counted in the wallet's balance) and a part off what is owed (no cash), reviewed before it is
// confirmed. The ledger checks every limit again; this module only builds and previews it.
import {
  type Debt,
  type DebtSettlement,
  type IanaTimeZone,
  type LedgerCommand,
  type Transaction,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import {
  DomainError,
  checkedAdd,
  checkedSubtract,
  instantOf,
  localDateOf,
  localDateTimeOf,
  lowestOwedFrom,
  outstandingOf,
} from '@expense-planner/domain';
import { DebtError, debtIssueOf, type DebtIssue } from './debts.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { RefundError, crossAmounts, refundIssueOf } from './refunds.ts';
import { NOTE_MAX_LENGTH, parsePositiveAmount } from './transactions.ts';

type ReturnPayload = Extract<LedgerCommand, { type: 'financedPurchase.return' }>['payload'];

const CHANGED = ['debts', 'ledger', 'wallets', 'transactions', 'budgets'] as const;

/** Why a Return did not go through: a debt problem, a refund problem, or a form field. */
export type ReturnIssue =
  | DebtIssue
  | 'overCap'
  | 'beforeOriginal'
  | 'appliedAmount'
  | 'rate'
  | 'amountOrRateNeeded'
  | 'appliedMismatch'
  | 'nothingToReturn'
  | 'overOwed';

export class ReturnError extends Error {
  constructor(
    readonly issue: ReturnIssue,
    message: string,
  ) {
    super(message);
    this.name = 'ReturnError';
  }
}

/** What a screen shows for an error from the Return. */
export function returnIssueOf(error: unknown): ReturnIssue {
  if (error instanceof ReturnError) return error.issue;
  if (error instanceof RefundError) return error.issue as ReturnIssue;
  if (error instanceof DebtError) return error.issue;
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('refund:')) return refundIssueOf(error) as ReturnIssue;
  if (message === 'debt:refundOverOwed') return 'overOwed';
  return debtIssueOf(error);
}

export interface ReturnForm {
  /** '' for no wallet part. */
  walletId: string;
  /** Cash back, in the wallet's currency; '' for no wallet part. */
  walletAmount: string;
  /** Only when the wallet's currency differs from the purchase's (ADR-025). */
  appliedAmount: string;
  rate: string;
  /** Taken off what is owed, in the debt's currency; '' for none. */
  debtAmount: string;
  /** "YYYY-MM-DDTHH:mm" in the editor's time zone. */
  localDateTime: string;
  note: string;
}

/** What the Return form needs, read once when it opens, so a retried save sends the same command. */
export interface ReturnEditor {
  purchase: Transaction;
  debt: Debt;
  settlements: DebtSettlement[];
  /** What is owed now, as this device sees it. */
  owedMinor: number;
  /** Active refunds of the purchase, both parts (ADR-025 cap). */
  refundedMinor: number;
  /** The purchase's current price less active refunds. */
  refundableMinor: number;
  /** Active wallets; one in another currency needs its applied amount. */
  wallets: Wallet[];
  /** Chosen once per form (EP-109). */
  returnId: Uuid;
  walletRefundId: Uuid;
  debtRefundId: Uuid;
  timeZone: IanaTimeZone;
  prefilledLocalDateTime: string;
  /** Why the debt part is not offered, or null: written off, or nothing owed. */
  debtPartBlocked: 'writtenOff' | 'nothingOwed' | null;
  initial: ReturnForm;
}

export async function returnEditor(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  purchaseId: Uuid,
): Promise<ReturnEditor | null> {
  const purchase = await session.transactions.get(purchaseId);
  if (
    !purchase ||
    purchase.status !== 'posted' ||
    purchase.financedByDebtId === undefined ||
    purchase.debtCharge !== undefined
  ) {
    return null;
  }
  const [debt, refunds, settlements, wallets] = await Promise.all([
    session.debts.get(purchase.financedByDebtId),
    session.refunds.listForOriginal(purchase.id),
    session.debts.settlementsOf(purchase.financedByDebtId),
    session.wallets.list(),
  ]);
  if (!debt || debt.status !== 'posted') return null;
  let refundedMinor = 0;
  for (const r of refunds) {
    if (r.status === 'posted') refundedMinor = checkedAdd(refundedMinor, r.appliedAmountMinor);
  }
  const refundableMinor = checkedSubtract(purchase.amountMinor, refundedMinor);
  if (refundableMinor <= 0) return null;
  const owedMinor = outstandingOf(debt, settlements);
  const now = localDateTimeOf(deps.clock.now(), profile.timeZone);
  const walletId = wallets.some((w) => w.id === purchase.walletId) ? purchase.walletId : '';
  return {
    purchase,
    debt,
    settlements,
    owedMinor,
    refundedMinor,
    refundableMinor,
    wallets,
    returnId: deps.ids.newId(),
    walletRefundId: deps.ids.newId(),
    debtRefundId: deps.ids.newId(),
    timeZone: profile.timeZone,
    prefilledLocalDateTime: now,
    debtPartBlocked: debt.writeOff !== null ? 'writtenOff' : owedMinor === 0 ? 'nothingOwed' : null,
    initial: {
      walletId,
      walletAmount: '',
      appliedAmount: '',
      rate: '',
      debtAmount: '',
      localDateTime: now,
      note: '',
    },
  };
}

/** What the Return would do, for the review step before it is confirmed (D2). */
export interface ReturnPreview {
  /** Cash back, in the wallet's currency; 0 without a wallet part. */
  walletMinor: number;
  /** The wallet part in the purchase's currency (equal to `walletMinor` in one currency). */
  walletAppliedMinor: number;
  debtMinor: number;
  /** Both parts in the purchase's currency: what the expense is reduced by, once. */
  totalMinor: number;
  /** Still refundable after this Return. */
  refundableAfterMinor: number;
  /** What is owed after the debt part, today. */
  owedAfterMinor: number;
  /** The most the debt part can take on its date: it never makes what is owed negative later. */
  debtLimitMinor: number;
  walletName: string;
  overCap: boolean;
  overOwed: boolean;
}

function walletPart(editor: ReturnEditor, form: ReturnForm) {
  const text = form.walletAmount.trim();
  if (text === '') return null;
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  if (!wallet) throw new ReturnError('wallet', 'choose a wallet');
  const amountMinor = parsePositiveAmount(text, wallet.currency);
  if (amountMinor === null) throw new ReturnError('amount', 'not a positive amount');
  const cross =
    wallet.currency === editor.purchase.currency
      ? null
      : crossAmounts(
          amountMinor,
          wallet.currency,
          editor.purchase.currency,
          form.appliedAmount,
          form.rate,
        );
  return { wallet, amountMinor, cross };
}

function debtPart(editor: ReturnEditor, form: ReturnForm): number {
  const text = form.debtAmount.trim();
  if (text === '') return 0;
  const amountMinor = parsePositiveAmount(text, editor.debt.currency);
  if (amountMinor === null) throw new ReturnError('amount', 'not a positive amount');
  return amountMinor;
}

function occurredAtOf(editor: ReturnEditor, form: ReturnForm, now: string): string {
  if (form.localDateTime === editor.prefilledLocalDateTime) return now;
  try {
    return instantOf(form.localDateTime, editor.timeZone);
  } catch (error) {
    if (error instanceof DomainError) throw new ReturnError('date', 'not a date');
    throw error;
  }
}

/** The review figures; throws a ReturnError while the form does not make sense. */
export function returnPreview(editor: ReturnEditor, form: ReturnForm, now: string): ReturnPreview {
  const cash = walletPart(editor, form);
  const debtMinor = debtPart(editor, form);
  const occurredAt = occurredAtOf(editor, form, now);
  const walletAppliedMinor = cash ? (cash.cross?.appliedAmountMinor ?? cash.amountMinor) : 0;
  const totalMinor = checkedAdd(walletAppliedMinor, debtMinor);
  const debtLimitMinor =
    editor.debtPartBlocked === null
      ? Math.max(
          0,
          Math.min(editor.owedMinor, lowestOwedFrom(editor.debt, editor.settlements, occurredAt)),
        )
      : 0;
  return {
    walletMinor: cash?.amountMinor ?? 0,
    walletAppliedMinor,
    debtMinor,
    totalMinor,
    refundableAfterMinor: editor.refundableMinor - totalMinor,
    owedAfterMinor: editor.owedMinor - debtMinor,
    debtLimitMinor,
    walletName: cash?.wallet.name ?? '',
    overCap: totalMinor > editor.refundableMinor,
    overOwed: debtMinor > debtLimitMinor,
  };
}

/** Builds the one command; the screens show `returnPreview` first and save on confirmation. */
export function returnPayloadOf(
  editor: ReturnEditor,
  form: ReturnForm,
  now: string,
): ReturnPayload {
  const preview = returnPreview(editor, form, now);
  if (preview.totalMinor === 0) throw new ReturnError('nothingToReturn', 'enter an amount');
  if (preview.overCap) throw new ReturnError('overCap', 'more than the purchase');
  if (preview.debtMinor > 0 && editor.debtPartBlocked !== null) {
    throw new ReturnError(editor.debtPartBlocked, 'the debt part is not available');
  }
  // An excess over what is owed is never moved to a wallet by itself (D3): the user does it.
  if (preview.overOwed) throw new ReturnError('overOwed', 'more than is owed');
  const note = form.note.trim();
  if (note.length > NOTE_MAX_LENGTH) throw new ReturnError('note', 'note is too long');
  const occurredAt = occurredAtOf(editor, form, now);
  const occurredLocalDate = localDateOf(occurredAt, editor.timeZone);
  const cash = walletPart(editor, form);
  return {
    returnId: editor.returnId,
    transactionId: editor.purchase.id,
    wallet: cash
      ? {
          refundId: editor.walletRefundId,
          walletId: cash.wallet.id,
          amountMinor: cash.amountMinor,
          appliedAmountMinor: cash.cross?.appliedAmountMinor ?? null,
          rate: cash.cross?.rate ?? null,
          rateDate: cash.cross ? occurredLocalDate : null,
        }
      : null,
    debt:
      preview.debtMinor > 0
        ? { refundId: editor.debtRefundId, amountMinor: preview.debtMinor }
        : null,
    note: note === '' ? null : note,
    // What was owed and refunded as this device saw it: a change from another device sends the
    // Return to review instead of applying it to different figures (ADR-048, ADR-007).
    expectedOwedMinor: editor.owedMinor,
    expectedRefundedMinor: editor.refundedMinor,
    occurredAt,
    occurredTz: editor.timeZone,
    occurredLocalDate,
  };
}

/** Posts the confirmed Return as one command; a retry with the same key posts nothing more. */
export async function saveReturn(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: ReturnEditor,
  form: ReturnForm,
  idempotencyKey: Uuid,
): Promise<void> {
  const payload = returnPayloadOf(editor, form, deps.clock.now());
  try {
    await session.debts.returnFinancedPurchase(payload, editor.debt.version, idempotencyKey);
  } catch (error) {
    throw new ReturnError(returnIssueOf(error), String(error));
  }
  deps.events.emit(CHANGED);
}
