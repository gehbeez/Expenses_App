import type { GoalIssue } from '@expense-planner/application';
import type { MessageKey } from '@expense-planner/ui';

// Addresses of S28 (static export: query strings, no dynamic segments).
export const goalsHref = '/more/goals/';
export const goalHref = (id: string) => `/goal/?id=${id}`;
export const goalEditHref = (id?: string) => (id ? `/goal/edit/?id=${id}` : '/goal/edit/');

const GENERIC: Partial<Record<GoalIssue, MessageKey>> = {
  upgradeRequired: 'goal.error.upgradeRequired',
  generic: 'goal.error.generic',
};

export const goalMessageOf = (issue: GoalIssue): MessageKey =>
  GENERIC[issue] ?? (`goal.error.${issue}` as MessageKey);

/** The fields of the goal form; any other problem shows next to Save. */
export const GOAL_FIELDS: readonly GoalIssue[] = [
  'name',
  'amount',
  'currency',
  'targetDate',
  'wallets',
];

export const todayOf = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
