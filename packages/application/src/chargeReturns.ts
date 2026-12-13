// ADR-049 (EP-113): giving back a paid charge on money lent. One command, reviewed before it is
// confirmed; the ledger checks every limit again, this module only builds and previews it.
import type {
  Debt,
  DebtSettlement,
  IanaTimeZone,
  LedgerCommand,
  Refund,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import {
  DomainError,
  checkedAdd,
  instantOf,
  lentChargeStates,
  localDateOf,
  localDateTimeOf,
  returnablePayments,
  type ReturnablePayment,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { refundIssueOf } from './refunds.ts';
import { NOTE_MAX_LENGTH, parsePositiveAmount } from './transactions.ts';

type ReturnChargePayload = Extract<LedgerCommand, { type: 'debt.returnCharge' }>['payload'];

const CHANGED = ['debts', 'ledger', 'wallets', 'transactions'] as const;

/** Why a return did not go through. */
export type ChargeReturnIssue =
  | 'amount'
  | 'wallet'
  | 'date'
  | 'note'
  | 'parts'
  | 'overPaid'
  | 'beforePayment'
  | 'future'
  | 'currency'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class ChargeReturnError extends Error {
  constructor(
    readonly issue: ChargeReturnIssue,
    message: string,
  ) {
    super(message);
    this.name = 'ChargeReturnError';
  }
}

export function chargeReturnIssueOf(error: unknown): ChargeReturnIssue {
  if (error instanceof ChargeReturnError) return error.issue;
  const message = error instanceof Error ? error.message : '';
  if (message === 'refund:overPaid') return 'overPaid';
  if (message === 'refund:beforeOriginal') return 'beforePayment';
  if (message === 'refund:future') return 'future';
  if (message === 'refund:currency') return 'currency';
  const issue = refundIssueOf(error);
  return issue === 'conflict' || issue === 'notFound' || issue === 'upgradeRequired'
    ? issue
    : 'generic';
}

/** One payment's share of the charge, newest payment first on the form (P3). */
export interface ChargeReturnShare extends ReturnablePayment {
  paymentWalletName: string;
}

export interface ChargeReturnForm {
  walletId: string;
  /** The whole return, in the debt's currency. */
  amount: string;
  /** With several payments: each part, keyed by payment id; '' for none (P3). */
  parts: Record<Uuid, string>;
  /** "YYYY-MM-DDTHH:mm" in the editor's time zone. */
  localDateTime: string;
  note: string;
}

/** What the form needs, read once when it opens, so a retried save sends the same command. */
export interface ChargeReturnEditor {
  debt: Debt;
  chargeId: Uuid;
  /** The charge's amount, after corrections and waives. */
  chargeAmountMinor: number;
  /** Payments that paid the charge, newest first. */
  shares: ChargeReturnShare[];
  paidMinor: number;
  returnedMinor: number;
  returnableMinor: number;
  /** Active wallets in the debt's currency (R8). */
  wallets: Wallet[];
  /** Chosen once per form (EP-109). */
  refundId: Uuid;
  timeZone: IanaTimeZone;
  prefilledLocalDateTime: string;
  initial: ChargeReturnForm;
}

function sharesOf(
  debt: Debt,
  chargeId: Uuid,
  settlements: readonly DebtSettlement[],
  refunds: readonly Refund[],
  walletNames: ReadonlyMap<Uuid, string>,
): ChargeReturnShare[] {
  const byId = new Map(settlements.map((s) => [s.id, s]));
  return returnablePayments(debt, settlements, refunds)
    .filter((r) => r.chargeId === chargeId && r.paidMinor > 0)
    .map((r) => ({
      ...r,
      paymentWalletName: walletNames.get(byId.get(r.paymentId)?.walletId ?? '') ?? '',
    }))
    .sort((a, b) => {
      const pa = byId.get(a.paymentId);
      const pb = byId.get(b.paymentId);
      return (
        (pb?.occurredAt ?? '').localeCompare(pa?.occurredAt ?? '') ||
        (a.paymentId < b.paymentId ? 1 : -1)
      );
    });
}

/** Null when the charge has nothing left to return, or the debt is not money lent. */
export async function chargeReturnEditor(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  debtId: Uuid,
  chargeId: Uuid,
): Promise<ChargeReturnEditor | null> {
  const debt = await session.debts.get(debtId);
  if (!debt || debt.status !== 'posted' || debt.direction !== 'receivable') return null;
  const [settlements, refunds, allWallets] = await Promise.all([
    session.debts.settlementsOf(debtId),
    session.refunds.listAgainstDebt(debtId),
    session.wallets.list({ includeArchived: true }),
  ]);
  const charge = lentChargeStates(debt, settlements).find((c) => c.charge.id === chargeId);
  if (!charge || charge.charge.status !== 'posted') return null;
  const names = new Map(allWallets.map((w) => [w.id, w.name]));
  const shares = sharesOf(debt, chargeId, settlements, refunds, names);
  let paidMinor = 0;
  let returnedMinor = 0;
  let returnableMinor = 0;
  for (const s of shares) {
    paidMinor = checkedAdd(paidMinor, s.paidMinor);
    returnedMinor = checkedAdd(returnedMinor, s.returnedMinor);
    returnableMinor = checkedAdd(returnableMinor, Math.max(0, s.returnableMinor));
  }
  if (returnableMinor <= 0) return null;
  const wallets = allWallets.filter(
    (w) => w.archivedAt === null && w.deletedAt === null && w.currency === debt.currency,
  );
  const latest = shares[0];
  const latestWallet = settlements.find((s) => s.id === latest?.paymentId)?.walletId;
  const walletId = wallets.some((w) => w.id === latestWallet)
    ? (latestWallet ?? '')
    : (wallets[0]?.id ?? '');
  const now = localDateTimeOf(deps.clock.now(), profile.timeZone);
  return {
    debt,
    chargeId,
    chargeAmountMinor: charge.amountMinor,
    shares,
    paidMinor,
    returnedMinor,
    returnableMinor,
    wallets,
    refundId: deps.ids.newId(),
    timeZone: profile.timeZone,
    prefilledLocalDateTime: now,
    initial: {
      walletId,
      amount: '',
      parts: Object.fromEntries(shares.map((s) => [s.paymentId, ''])),
      localDateTime: now,
      note: '',
    },
  };
}

/** What the return would do, for the review step before it is confirmed. */
export interface ChargeReturnPreview {
  amountMinor: number;
  /** Each part with its payment, in the form's order. */
  parts: { paymentId: Uuid; amountMinor: number }[];
  /** What the parts add up to; equals `amountMinor` when Save can go ahead (P3). */
  partsMinor: number;
  walletName: string;
  returnableAfterMinor: number;
  overPaid: boolean;
}

function occurredAtOf(editor: ChargeReturnEditor, form: ChargeReturnForm, now: string): string {
  if (form.localDateTime === editor.prefilledLocalDateTime) return now;
  try {
    return instantOf(form.localDateTime, editor.timeZone);
  } catch (error) {
    if (error instanceof DomainError) throw new ChargeReturnError('date', 'not a date');
    throw error;
  }
}

/** The review figures; throws a ChargeReturnError while the form does not make sense. */
export function chargeReturnPreview(
  editor: ChargeReturnEditor,
  form: ChargeReturnForm,
): ChargeReturnPreview {
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  if (!wallet) throw new ChargeReturnError('wallet', 'choose a wallet');
  const amountMinor = parsePositiveAmount(form.amount.trim(), editor.debt.currency);
  if (amountMinor === null) throw new ChargeReturnError('amount', 'not a positive amount');
  let parts: { paymentId: Uuid; amountMinor: number }[];
  let overPaid = amountMinor > editor.returnableMinor;
  if (editor.shares.length === 1) {
    parts = [{ paymentId: editor.shares[0]!.paymentId, amountMinor }];
  } else {
    parts = [];
    for (const share of editor.shares) {
      const text = (form.parts[share.paymentId] ?? '').trim();
      if (text === '') continue;
      const part = parsePositiveAmount(text, editor.debt.currency);
      if (part === null) throw new ChargeReturnError('parts', 'not a positive amount');
      if (part > share.returnableMinor) overPaid = true;
      parts.push({ paymentId: share.paymentId, amountMinor: part });
    }
  }
  const partsMinor = parts.reduce((sum, p) => checkedAdd(sum, p.amountMinor), 0);
  return {
    amountMinor,
    parts,
    partsMinor,
    walletName: wallet.name,
    returnableAfterMinor: editor.returnableMinor - amountMinor,
    overPaid,
  };
}

/** Builds the one command; the screens show `chargeReturnPreview` first and save on confirming. */
export function chargeReturnPayloadOf(
  editor: ChargeReturnEditor,
  form: ChargeReturnForm,
  now: string,
): ReturnChargePayload {
  const preview = chargeReturnPreview(editor, form);
  if (preview.overPaid) throw new ChargeReturnError('overPaid', 'more than was paid');
  // P3: nothing is filled or rescaled by itself; Save waits until the parts add up.
  if (preview.partsMinor !== preview.amountMinor) {
    throw new ChargeReturnError('parts', 'the parts do not add up');
  }
  const note = form.note.trim();
  if (note.length > NOTE_MAX_LENGTH) throw new ChargeReturnError('note', 'note is too long');
  const occurredAt = occurredAtOf(editor, form, now);
  const occurredLocalDate = localDateOf(occurredAt, editor.timeZone);
  if (occurredLocalDate > localDateOf(now, editor.timeZone)) {
    throw new ChargeReturnError('future', 'in the future');
  }
  for (const part of preview.parts) {
    const share = editor.shares.find((s) => s.paymentId === part.paymentId);
    if (share && occurredLocalDate < share.paymentLocalDate) {
      throw new ChargeReturnError('beforePayment', 'before its payment');
    }
  }
  return {
    debtId: editor.debt.id,
    chargeId: editor.chargeId,
    refundId: editor.refundId,
    walletId: form.walletId,
    amountMinor: preview.amountMinor,
    // What each payment paid and returned as this device saw them: a change from another device
    // sends the return to review instead of applying it to different figures (ADR-007).
    parts: preview.parts.map((p) => {
      const share = editor.shares.find((s) => s.paymentId === p.paymentId)!;
      return {
        ...p,
        expectedPaidMinor: share.paidMinor,
        expectedReturnedMinor: share.returnedMinor,
      };
    }),
    note: note === '' ? null : note,
    occurredAt,
    occurredTz: editor.timeZone,
    occurredLocalDate,
  };
}

/** Posts the confirmed return as one command; a retry with the same key posts nothing more. */
export async function saveChargeReturn(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: ChargeReturnEditor,
  form: ChargeReturnForm,
  idempotencyKey: Uuid,
): Promise<void> {
  const payload = chargeReturnPayloadOf(editor, form, deps.clock.now());
  try {
    await session.debts.returnCharge(payload, idempotencyKey);
  } catch (error) {
    throw new ChargeReturnError(chargeReturnIssueOf(error), String(error));
  }
  deps.events.emit(CHANGED);
}
