import {
  TransactionError,
  type EditorRequest,
  type DetailRef,
  type RefundEditorRequest,
  type RefundIssue,
  type TransactionProblem,
} from '@expense-planner/application';
import type { MessageKey } from '@expense-planner/ui';
import { screenHref } from '../navigation/screenParams.ts';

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

/** S05 address of an entry. */
export const detailHref = (ref: DetailRef) =>
  screenHref('transaction', { type: ref.type, id: ref.id });

/** S07 address of a wallet. */
export const walletHref = (id: string) => screenHref('walletDetail', { id });

const NON_REFUND_MESSAGES: Partial<Record<RefundIssue, MessageKey>> = {
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

/** Every other issue has its own `refund.error.*` message. */
export function refundMessageOf(issue: RefundIssue): MessageKey {
  return NON_REFUND_MESSAGES[issue] ?? (`refund.error.${issue}` as MessageKey);
}

/** S04 refund form: for an expense, or unlinked with no argument. */
export const refundHref = (originalId?: string) =>
  screenHref('add', { type: 'refund', of: originalId });

/** EP-116 (ADR-050): the form that returns an income. */
/** EP-017: S18, the receipt of an expense or of its purchase. */
export const receiptHref = (expenseId: string) => screenHref('receipt', { id: expenseId });

export const incomeReturnHref = (incomeId: string) => screenHref('incomeReturn', { id: incomeId });

export const refundEditHref = (id: string) => screenHref('add', { edit: `refund:${id}` });

/** The refund form's request in the address, or null when it asks for another form. */
export function refundRequestFromParams(params: URLSearchParams): RefundEditorRequest | null {
  const edit = params.get('edit');
  if (edit?.startsWith('refund:')) return { action: 'edit', id: edit.slice('refund:'.length) };
  if (params.get('type') !== 'refund') return null;
  const originalId = params.get('of');
  const walletId = params.get('wallet');
  return {
    action: 'create',
    ...(originalId ? { originalId } : {}),
    ...(walletId ? { walletId } : {}),
  };
}

/** S04 address: create (optionally for a wallet or as a transfer), edit or duplicate. */
export function editorHref(request: EditorRequest): string {
  if (request.action === 'create') {
    return screenHref('add', {
      type: request.type,
      wallet: request.walletId,
      template: request.templateId,
      occurrence: request.occurrenceId,
    });
  }
  const ref = `${request.ref.type}:${request.ref.id}`;
  return request.action === 'edit'
    ? screenHref('add', { edit: ref })
    : // EP-022, D4: a copy of this device's version of a conflicted record.
      screenHref('add', { duplicate: ref, conflict: request.conflictKey });
}

/** Reads the S04 request from the address. */
export function requestFromParams(params: URLSearchParams): EditorRequest {
  for (const action of ['edit', 'duplicate'] as const) {
    const value = params.get(action);
    if (value) {
      const [type, id] = value.split(':');
      if ((type === 'transaction' || type === 'transfer') && id) {
        const conflictKey = params.get('conflict');
        return action === 'duplicate' && conflictKey
          ? { action, ref: { type, id }, conflictKey }
          : { action, ref: { type, id } };
      }
    }
  }
  const type = params.get('type');
  const walletId = params.get('wallet');
  const toWalletId = params.get('to');
  const amount = params.get('amount');
  const templateId = params.get('template');
  const occurrenceId = params.get('occurrence');
  if (occurrenceId) return { action: 'create', occurrenceId };
  return {
    action: 'create',
    ...(type === 'expense' || type === 'income' || type === 'transfer' ? { type } : {}),
    ...(walletId ? { walletId } : {}),
    ...(toWalletId ? { toWalletId } : {}),
    ...(toWalletId && amount && /^[1-9]\d{0,14}$/.test(amount)
      ? { amountMinor: Number(amount) }
      : {}),
    ...(templateId ? { templateId } : {}),
  };
}
