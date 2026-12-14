import type { DebtIssue, PersonIssue } from '@expense-planner/application';
import type { DebtDirection } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';
import { screenHref } from '../navigation/screenParams.ts';

// Addresses of S14 and S15 (static export: no dynamic segments).
export const peopleHref = '/more/people/';
export const personHref = (id: string) => screenHref('personDetail', { id });
export const personEditHref = (id?: string) => screenHref('personEdit', id ? { id } : {});
export const debtsHref = '/more/debts/';
/** EP-057: S21 Debt & Installment dashboard. */
export const debtOverviewHref = '/more/debt-overview/';
// EP-107 (ADR-046): S15 and the EP-038 screens carry their parameters in the fragment.
export const debtHref = (id: string) => screenHref('debtDetail', { id });
export const paymentHref = (id: string) => screenHref('debtPay', { id });
// EP-038 PR C: installments, with what S04 hands over.
export const installmentsHref = (
  prefill: { amount?: string; category?: string; wallet?: string; note?: string; at?: string } = {},
) => screenHref('debtInstallments', prefill);
export const scheduleHref = (id: string) => screenHref('debtSchedule', { id });
export const settleHref = (id: string) => screenHref('debtSettle', { id });
export const chargeHref = (id: string) => screenHref('debtCharge', { id });
// ADR-048: Return of an installment purchase, by the purchase's id.
export const returnHref = (purchaseId: string) => screenHref('debtReturn', { id: purchaseId });
// ADR-049 (EP-113): return a paid charge on money lent.
export const chargeReturnHref = (debtId: string, chargeId: string) =>
  screenHref('debtChargeReturn', { id: debtId, charge: chargeId });

export function debtEditHref(
  options: { id?: string; personId?: string; direction?: DebtDirection } = {},
): string {
  return screenHref('debtEdit', {
    ...(options.id ? { id: options.id } : {}),
    ...(options.personId ? { person: options.personId } : {}),
    ...(options.direction ? { direction: options.direction } : {}),
  });
}

const GENERIC: Partial<Record<string, MessageKey>> = {
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

export const debtMessageOf = (issue: DebtIssue): MessageKey =>
  GENERIC[issue] ?? (`debt.error.${issue}` as MessageKey);

export const personMessageOf = (issue: PersonIssue): MessageKey =>
  GENERIC[issue] ?? (`people.error.${issue}` as MessageKey);
