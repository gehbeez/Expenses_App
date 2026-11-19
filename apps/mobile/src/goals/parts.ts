import type { GoalIssue } from '@expense-planner/application';
import type { MessageKey } from '@expense-planner/ui';

// Routes of S28 (EP-095): the list on the More stack, a goal and its form above the tabs.
export const goalsRoute = '/more/goals' as const;
export const goalRoute = (id: string) => ({ pathname: '/goal' as const, params: { id } });
export const goalEditRoute = (id?: string) => ({
  pathname: '/goal-edit' as const,
  params: id ? { id } : {},
});

export const goalMessageOf = (issue: GoalIssue): MessageKey => `goal.error.${issue}` as MessageKey;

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
