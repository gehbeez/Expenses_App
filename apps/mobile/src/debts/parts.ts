import type { DebtIssue, PersonIssue } from '@expense-planner/application';
import type { DebtDirection } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';

// Routes of S14 and S15 above the tabs (EP-016).
export const personRoute = (id: string) => ({ pathname: '/person' as const, params: { id } });
export const personEditRoute = (id?: string) => ({
  pathname: '/person-edit' as const,
  params: id ? { id } : {},
});
export const debtRoute = (id: string) => ({ pathname: '/debt' as const, params: { id } });
export const paymentRoute = (id: string) => ({ pathname: '/debt-pay' as const, params: { id } });
// EP-038 PR C: installments.
export const installmentsRoute = (prefill: Record<string, string> = {}) => ({
  pathname: '/debt-installments' as const,
  params: prefill,
});
export const scheduleRoute = (id: string) => ({
  pathname: '/debt-schedule' as const,
  params: { id },
});
export const settleRoute = (id: string) => ({ pathname: '/debt-settle' as const, params: { id } });
export const chargeRoute = (id: string) => ({ pathname: '/debt-charge' as const, params: { id } });
// ADR-048: Return of an installment purchase, by the purchase's id.
export const returnRoute = (purchaseId: string) => ({
  pathname: '/debt-return' as const,
  params: { id: purchaseId },
});
// ADR-049 (EP-113): return a paid charge on money lent.
export const chargeReturnRoute = (debtId: string, chargeId: string) => ({
  pathname: '/debt-charge-return' as const,
  params: { id: debtId, charge: chargeId },
});

export function debtEditRoute(
  options: { id?: string; personId?: string; direction?: DebtDirection } = {},
) {
  const params: Record<string, string> = {};
  if (options.id) params['id'] = options.id;
  if (options.personId) params['person'] = options.personId;
  if (options.direction) params['direction'] = options.direction;
  return { pathname: '/debt-edit' as const, params };
}

const GENERIC: Partial<Record<string, MessageKey>> = {
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

export const debtMessageOf = (issue: DebtIssue): MessageKey =>
  GENERIC[issue] ?? (`debt.error.${issue}` as MessageKey);

export const personMessageOf = (issue: PersonIssue): MessageKey =>
  GENERIC[issue] ?? (`people.error.${issue}` as MessageKey);
