import {
  TransactionError,
  type EditorRequest,
  type EntryRef,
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
  category: 'tx.error.category',
  date: 'tx.error.date',
  note: 'tx.error.note',
  fee: 'tx.error.fee',
  conflict: 'tx.error.conflict',
  notFound: 'tx.error.notFound',
  voided: 'tx.error.voided',
  feeOfTransfer: 'tx.error.feeOfTransfer',
  typeChange: 'tx.error.typeChange',
  archivedWallet: 'tx.error.archivedWallet',
  archivedMoveCurrency: 'tx.error.archivedMoveCurrency',
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

/** S05 address of an entry. */
export const detailHref = (ref: EntryRef) => `/transaction/?type=${ref.type}&id=${ref.id}`;

/** S04 address: create (optionally for a wallet or as a transfer), edit or duplicate. */
export function editorHref(request: EditorRequest): string {
  if (request.action === 'create') {
    const params = new URLSearchParams();
    if (request.type) params.set('type', request.type);
    if (request.walletId) params.set('wallet', request.walletId);
    if (request.templateId) params.set('template', request.templateId);
    const query = params.toString();
    return query ? `/add/?${query}` : '/add/';
  }
  return `/add/?${request.action}=${request.ref.type}:${request.ref.id}`;
}

/** Reads the S04 request from the address. */
export function requestFromParams(params: URLSearchParams): EditorRequest {
  for (const action of ['edit', 'duplicate'] as const) {
    const value = params.get(action);
    if (value) {
      const [type, id] = value.split(':');
      if ((type === 'transaction' || type === 'transfer') && id) {
        return { action, ref: { type, id } };
      }
    }
  }
  const type = params.get('type');
  const walletId = params.get('wallet');
  const templateId = params.get('template');
  return {
    action: 'create',
    ...(type === 'expense' || type === 'income' || type === 'transfer' ? { type } : {}),
    ...(walletId ? { walletId } : {}),
    ...(templateId ? { templateId } : {}),
  };
}
