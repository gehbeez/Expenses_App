import type { DebtIssue, PersonIssue } from '@expense-planner/application';
import type { DebtDirection } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';

// Addresses of S14 and S15 (static export: query strings, no dynamic segments).
export const peopleHref = '/more/people/';
export const personHref = (id: string) => `/person/?id=${id}`;
export const personEditHref = (id?: string) => (id ? `/person/edit/?id=${id}` : '/person/edit/');
export const debtsHref = '/more/debts/';
export const debtHref = (id: string) => `/debt/?id=${id}`;
export const paymentHref = (id: string) => `/debt/pay/?id=${id}`;
// EP-038 PR C: installments.
export const installmentsHref = (prefill: Record<string, string> = {}) => {
  const query = new URLSearchParams(prefill).toString();
  return query === '' ? '/debt/installments/' : `/debt/installments/?${query}`;
};
export const scheduleHref = (id: string) => `/debt/schedule/?id=${id}`;
export const settleHref = (id: string) => `/debt/settle/?id=${id}`;
export const chargeHref = (id: string) => `/debt/charge/?id=${id}`;

export function debtEditHref(
  options: { id?: string; personId?: string; direction?: DebtDirection } = {},
): string {
  const params = new URLSearchParams();
  if (options.id) params.set('id', options.id);
  if (options.personId) params.set('person', options.personId);
  if (options.direction) params.set('direction', options.direction);
  const query = params.toString();
  return query === '' ? '/debt/edit/' : `/debt/edit/?${query}`;
}

const GENERIC: Partial<Record<string, MessageKey>> = {
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

export const debtMessageOf = (issue: DebtIssue): MessageKey =>
  GENERIC[issue] ?? (`debt.error.${issue}` as MessageKey);

export const personMessageOf = (issue: PersonIssue): MessageKey =>
  GENERIC[issue] ?? (`people.error.${issue}` as MessageKey);
