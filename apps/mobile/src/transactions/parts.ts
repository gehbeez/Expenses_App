import {
  TransactionError,
  type DetailRef,
  type EditorRequest,
  type RefundEditorRequest,
  type RefundIssue,
  type TransactionProblem,
} from '@expense-planner/application';
import type { MessageKey } from '@expense-planner/ui';

export type TxProblem = TransactionProblem | 'generic';

export function txProblemOf(error: unknown): TxProblem {
  return error instanceof TransactionError ? error.problem : 'generic';
}

export const TX_MESSAGES: Record<TxProblem, MessageKey> = {
  amount: 'tx.error.amount',
  wallet: 'tx.error.wallet',
  destinationWallet: 'tx.error.destinationWallet',
  destinationAmount: 'tx.error.destinationAmount',
  rate: 'tx.error.rate',
  category: 'tx.error.category',
  split: 'tx.error.split',
  for: 'tx.error.for',
  card: 'tx.error.card',
  payments: 'tx.error.payments',
  date: 'tx.error.date',
  note: 'tx.error.note',
  fee: 'tx.error.fee',
  conflict: 'tx.error.conflict',
  notFound: 'tx.error.notFound',
  voided: 'tx.error.voided',
  feeOfTransfer: 'tx.error.feeOfTransfer',
  typeChange: 'tx.error.typeChange',
  archivedWallet: 'tx.error.archivedWallet',
  moveCurrency: 'tx.error.moveCurrency',
  refundProtected: 'tx.error.refundProtected',
  occurrenceNotPending: 'tx.error.occurrenceNotPending',
  occurrenceNotDue: 'tx.error.occurrenceNotDue',
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

/** Router target of S05 for an entry. */
export const detailRoute = (ref: DetailRef) => ({
  pathname: '/transaction' as const,
  params: { type: ref.type, id: ref.id },
});

const NON_REFUND_MESSAGES: Partial<Record<RefundIssue, MessageKey>> = {
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

/** Every other issue has its own `refund.error.*` message. */
export function refundMessageOf(issue: RefundIssue): MessageKey {
  return NON_REFUND_MESSAGES[issue] ?? (`refund.error.${issue}` as MessageKey);
}

/** Router target of the refund form, above the tabs: for an expense, or unlinked. */
/** EP-017: S18, the receipt of an expense or of its purchase. */
export const receiptRoute = (expenseId: string) => ({
  pathname: '/receipt' as const,
  params: { id: expenseId },
});

/** EP-116 (ADR-050): the form that returns an income. */
export const incomeReturnRoute = (incomeId: string) => ({
  pathname: '/income-return' as const,
  params: { id: incomeId },
});

export const refundRoute = (originalId?: string) => ({
  pathname: '/entry' as const,
  params: { action: 'refund', ...(originalId ? { id: originalId } : {}) },
});

export const refundEditRoute = (id: string) => ({
  pathname: '/entry' as const,
  params: { action: 'refundEdit', id },
});

/** The refund form's request in route parameters, or null when they ask for another form. */
export function refundRequestFromParams(
  params: Record<string, string | undefined>,
): RefundEditorRequest | null {
  if (params.action === 'refundEdit' && params.id) return { action: 'edit', id: params.id };
  if (params.action !== 'refund') return null;
  return { action: 'create', ...(params.id ? { originalId: params.id } : {}) };
}

/** Router target of S04: the Add tab creates; app/entry edits or duplicates. */
export function editorRoute(request: EditorRequest) {
  if (request.action === 'create' && request.occurrenceId) {
    // S20 confirmation of a pending occurrence, above the tabs (EP-018).
    return {
      pathname: '/entry' as const,
      params: { action: 'occurrence', id: request.occurrenceId },
    };
  }
  if (request.action === 'create' && request.templateId) {
    // A template opens S04 above the tabs (from S12 on the More stack); EP-015.
    return {
      pathname: '/entry' as const,
      params: { action: 'template', id: request.templateId },
    };
  }
  if (request.action === 'create') {
    return {
      pathname: '/add' as const,
      params: {
        ...(request.type ? { type: request.type } : {}),
        ...(request.walletId ? { wallet: request.walletId } : {}),
      },
    };
  }
  return {
    pathname: '/entry' as const,
    params: {
      action: request.action,
      type: request.ref.type,
      id: request.ref.id,
      // EP-022, D4: a copy of this device's version of a conflicted record.
      ...(request.action === 'duplicate' && request.conflictKey
        ? { conflict: request.conflictKey }
        : {}),
    },
  };
}

/** Reads an S04 request from route parameters. */
export function requestFromParams(params: Record<string, string | undefined>): EditorRequest {
  const { action, type, id, wallet, to, amount, conflict } = params;
  if ((action === 'edit' || action === 'duplicate') && id) {
    const ref = {
      type: type === 'transfer' ? ('transfer' as const) : ('transaction' as const),
      id,
    };
    return action === 'duplicate' && conflict
      ? { action, ref, conflictKey: conflict }
      : { action, ref };
  }
  if (action === 'template' && id) return { action: 'create', templateId: id };
  if (action === 'occurrence' && id) return { action: 'create', occurrenceId: id };
  return {
    action: 'create',
    ...(type === 'expense' || type === 'income' || type === 'transfer' ? { type } : {}),
    ...(wallet ? { walletId: wallet } : {}),
    // EP-043: a transfer's destination, from S07's Buy on an investment wallet.
    ...(to ? { toWalletId: to } : {}),
    // F-05.06: the amount S07's "Pay card" fills in, in the card's minor units.
    ...(to && amount && /^[1-9]\d{0,14}$/.test(amount) ? { amountMinor: Number(amount) } : {}),
  };
}
