// ADR-050 (EP-116): giving back part or all of an income transaction. One command, reviewed before
// it is confirmed; the ledger checks every limit again, this module only builds and previews it.
import type {
  IanaTimeZone,
  IncomeReturnInput,
  IncomeReturnLine,
  Transaction,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import {
  DomainError,
  checkedAdd,
  instantOf,
  localDateOf,
  localDateTimeOf,
  proportionalReturnLines,
  returnableLines,
  type ReturnableLine,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { crossAmounts, RefundError, refundIssueOf } from './refunds.ts';
import { categoryName, NOTE_MAX_LENGTH, parsePositiveAmount } from './transactions.ts';

const CHANGED = ['ledger', 'wallets', 'transactions'] as const;

/** Why a return of income did not go through. */
export type IncomeReturnIssue =
  | 'amount'
  | 'appliedAmount'
  | 'amountOrRateNeeded'
  | 'rate'
  | 'wallet'
  | 'date'
  | 'note'
  | 'lines'
  | 'overCap'
  | 'beforeIncome'
  | 'future'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class IncomeReturnError extends Error {
  constructor(
    readonly issue: IncomeReturnIssue,
    message: string,
  ) {
    super(message);
    this.name = 'IncomeReturnError';
  }
}

export function incomeReturnIssueOf(error: unknown): IncomeReturnIssue {
  if (error instanceof IncomeReturnError) return error.issue;
  if (error instanceof RefundError) {
    const issue = error.issue;
    if (
      issue === 'amount' ||
      issue === 'appliedAmount' ||
      issue === 'amountOrRateNeeded' ||
      issue === 'rate' ||
      issue === 'wallet' ||
      issue === 'date' ||
      issue === 'note'
    ) {
      return issue;
    }
  }
  const message = error instanceof Error ? error.message : '';
  if (message === 'refund:overCap' || message === 'refund:incomeReturnLines') return 'overCap';
  if (message === 'refund:beforeOriginal') return 'beforeIncome';
  if (message === 'refund:future') return 'future';
  const issue = refundIssueOf(error);
  return issue === 'conflict' || issue === 'notFound' || issue === 'upgradeRequired'
    ? issue
    : 'generic';
}

/** One line of the income with its category's name, for the form and S05. */
export interface IncomeReturnLineRow extends ReturnableLine {
  categoryName: string;
}

export interface IncomeReturnForm {
  walletId: string;
  /** The cash, in the wallet's currency. */
  amount: string;
  /** In the income's currency, when the wallet's differs; '' for none. */
  appliedAmount: string;
  /** Typed instead of the applied amount; '' for none. */
  rate: string;
  /**
   * Split income only (safeguard 3): each line's part, keyed by category id. Empty: the parts are
   * spread in proportion to what each line can still give back.
   */
  lines: Record<Uuid, string>;
  /** "YYYY-MM-DDTHH:mm" in the editor's time zone. */
  localDateTime: string;
  note: string;
}

/** What the form needs, read once when it opens, so a retried save sends the same command. */
export interface IncomeReturnEditor {
  income: Transaction;
  /** The income's lines (one, or its split lines), with what was returned of each. */
  lines: IncomeReturnLineRow[];
  split: boolean;
  receivedMinor: number;
  returnedMinor: number;
  returnableMinor: number;
  /** Active wallets: any currency, as for expense refunds (ADR-050, P4). */
  wallets: Wallet[];
  /** Chosen once per form (EP-109). */
  refundId: Uuid;
  timeZone: IanaTimeZone;
  prefilledLocalDateTime: string;
  initial: IncomeReturnForm;
}

/** S05: what an income can still give back. Null for anything that is not returnable income. */
export async function incomeReturnEditor(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  transactionId: Uuid,
): Promise<IncomeReturnEditor | null> {
  const income = await session.transactions.get(transactionId);
  if (!income || !isReturnableIncome(income)) return null;
  if (income.settlementId !== undefined) {
    const payment = await session.debts.getSettlement(income.settlementId);
    // P2: a payment's charge income is returned on S15 only.
    if (!payment || payment.chargeTransactionId === income.id) return null;
  }
  const [refunds, wallets, categories] = await Promise.all([
    session.refunds.listForOriginal(income.id),
    session.wallets.list(),
    session.categories.list({ includeArchived: true }),
  ]);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const lines = returnableLines(income, refunds).map((l) => {
    const category = byId.get(l.categoryId);
    return { ...l, categoryName: category ? categoryName(category, profile.locale) : '' };
  });
  let returnedMinor = 0;
  let returnableMinor = 0;
  for (const l of lines) {
    returnedMinor = checkedAdd(returnedMinor, l.returnedMinor);
    returnableMinor = checkedAdd(returnableMinor, Math.max(0, l.returnableMinor));
  }
  if (returnableMinor <= 0) return null;
  const now = localDateTimeOf(deps.clock.now(), profile.timeZone);
  const walletId = wallets.some((w) => w.id === income.walletId)
    ? income.walletId
    : (wallets.find((w) => w.currency === income.currency)?.id ?? wallets[0]?.id ?? '');
  return {
    income,
    lines,
    split: income.allocations !== undefined,
    receivedMinor: income.amountMinor,
    returnedMinor,
    returnableMinor,
    wallets,
    refundId: deps.ids.newId(),
    timeZone: profile.timeZone,
    prefilledLocalDateTime: now,
    initial: {
      walletId,
      amount: '',
      appliedAmount: '',
      rate: '',
      lines: {},
      localDateTime: now,
      note: '',
    },
  };
}

/** Whether S05 offers Return on a transaction (the charge income check needs its payment). */
export function isReturnableIncome(t: Transaction): boolean {
  return t.kind === 'income' && t.status === 'posted' && t.transferId === null;
}

/** What the return would do, for the review step before it is confirmed. */
export interface IncomeReturnPreview {
  /** The cash, in the wallet's currency. */
  amountMinor: number;
  walletCurrency: Wallet['currency'];
  /** What it gives back of the income, in the income's currency. */
  appliedMinor: number;
  rate: string | null;
  /** Split income: each line's part, in the form's order (typed or proportional). */
  lines: IncomeReturnLine[];
  /** Whether the lines were typed rather than spread in proportion. */
  linesTyped: boolean;
  linesMinor: number;
  walletName: string;
  returnableAfterMinor: number;
  overCap: boolean;
  /** P8: a return of balance-excluded income does not change the wallet's balance either. */
  affectsBalance: boolean;
}

/** The review figures; throws while the form does not make sense. */
export function incomeReturnPreview(
  editor: IncomeReturnEditor,
  form: IncomeReturnForm,
): IncomeReturnPreview {
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  if (!wallet) throw new IncomeReturnError('wallet', 'choose a wallet');
  const amountMinor = parsePositiveAmount(form.amount.trim(), wallet.currency);
  if (amountMinor === null) throw new IncomeReturnError('amount', 'not a positive amount');
  const income = editor.income;
  let appliedMinor = amountMinor;
  let rate: string | null = null;
  if (wallet.currency !== income.currency) {
    // Both amounts are authoritative; no rate is inferred (ADR-025, ADR-001).
    const cross = crossAmounts(
      amountMinor,
      wallet.currency,
      income.currency,
      form.appliedAmount,
      form.rate,
    );
    appliedMinor = cross.appliedAmountMinor;
    rate = cross.rate;
  }
  let overCap = appliedMinor > editor.returnableMinor;
  let lines: IncomeReturnLine[] = [];
  let linesTyped = false;
  if (editor.split) {
    const typed = editor.lines.filter((l) => (form.lines[l.categoryId] ?? '').trim() !== '');
    if (typed.length === 0) {
      lines = overCap ? [] : proportionalReturnLines(editor.lines, appliedMinor);
    } else {
      linesTyped = true;
      for (const l of editor.lines) {
        const text = (form.lines[l.categoryId] ?? '').trim();
        if (text === '') continue;
        const part = parsePositiveAmount(text, income.currency);
        if (part === null) throw new IncomeReturnError('lines', 'not a positive amount');
        if (part > l.returnableMinor) overCap = true;
        lines.push({ categoryId: l.categoryId, amountMinor: part });
      }
    }
  }
  const linesMinor = lines.reduce((sum, l) => checkedAdd(sum, l.amountMinor), 0);
  return {
    amountMinor,
    walletCurrency: wallet.currency,
    appliedMinor,
    rate,
    lines,
    linesTyped,
    linesMinor,
    walletName: wallet.name,
    returnableAfterMinor: editor.returnableMinor - appliedMinor,
    overCap,
    affectsBalance: income.affectsBalance,
  };
}

function occurredAtOf(editor: IncomeReturnEditor, form: IncomeReturnForm, now: string): string {
  if (form.localDateTime === editor.prefilledLocalDateTime) return now;
  try {
    return instantOf(form.localDateTime, editor.timeZone);
  } catch (error) {
    if (error instanceof DomainError) throw new IncomeReturnError('date', 'not a date');
    throw error;
  }
}

/** Builds the one command; the screens show `incomeReturnPreview` first and save on confirming. */
export function incomeReturnPayloadOf(
  editor: IncomeReturnEditor,
  form: IncomeReturnForm,
  now: string,
): IncomeReturnInput {
  let preview: IncomeReturnPreview;
  try {
    preview = incomeReturnPreview(editor, form);
  } catch (error) {
    throw new IncomeReturnError(incomeReturnIssueOf(error), String(error));
  }
  if (preview.overCap) throw new IncomeReturnError('overCap', 'more than was received');
  // Safeguard 3: typed lines are never rescaled; Save waits until they add up.
  if (editor.split && preview.linesMinor !== preview.appliedMinor) {
    throw new IncomeReturnError('lines', 'the lines do not add up');
  }
  const note = form.note.trim();
  if (note.length > NOTE_MAX_LENGTH) throw new IncomeReturnError('note', 'note is too long');
  const occurredAt = occurredAtOf(editor, form, now);
  const occurredLocalDate = localDateOf(occurredAt, editor.timeZone);
  if (occurredLocalDate > localDateOf(now, editor.timeZone)) {
    throw new IncomeReturnError('future', 'in the future');
  }
  if (occurredLocalDate < editor.income.occurredLocalDate) {
    throw new IncomeReturnError('beforeIncome', 'before the income');
  }
  const cross = preview.walletCurrency !== editor.income.currency;
  return {
    refundId: editor.refundId,
    transactionId: editor.income.id,
    walletId: form.walletId,
    amountMinor: preview.amountMinor,
    appliedAmountMinor: cross ? preview.appliedMinor : null,
    rate: cross ? preview.rate : null,
    rateDate: cross ? occurredLocalDate : null,
    lines: editor.split ? preview.lines : null,
    note: note === '' ? null : note,
    occurredAt,
    occurredTz: editor.timeZone,
    occurredLocalDate,
  };
}

/** Posts the confirmed return as one command; a retry with the same key posts nothing more. */
export async function saveIncomeReturn(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: IncomeReturnEditor,
  form: IncomeReturnForm,
  idempotencyKey: Uuid,
): Promise<void> {
  const payload = incomeReturnPayloadOf(editor, form, deps.clock.now());
  try {
    await session.refunds.returnIncome(payload, idempotencyKey);
  } catch (error) {
    throw new IncomeReturnError(incomeReturnIssueOf(error), String(error));
  }
  deps.events.emit(CHANGED);
}
