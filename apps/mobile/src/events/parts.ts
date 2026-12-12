import {
  historyFilterToParams,
  type EventIssue,
  type TagIssue,
} from '@expense-planner/application';
import { EMPTY_HISTORY_FILTER, type CurrencyCode } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';

// Routes of S29 and S30 (EP-039): the lists on the More stack, an event and its form above the
// tabs.
export const eventsRoute = '/more/events' as const;
export const tagsRoute = '/more/tags' as const;
export const eventRoute = (id: string) => ({ pathname: '/event' as const, params: { id } });
export const eventEditRoute = (id?: string) => ({
  pathname: '/event-edit' as const,
  params: id ? { id } : {},
});

/** S03 filtered to one event or one tag, every date (B3). */
export const eventHistoryRoute = (id: string) => ({
  pathname: '/transactions' as const,
  params: historyFilterToParams({ ...EMPTY_HISTORY_FILTER, eventIds: [id] }),
});
/** EP-040 (D9): the event's expenses for one person, or Not attributed. */
export const eventPersonRoute = (id: string, currency: CurrencyCode, personId: string | null) => ({
  pathname: '/transactions' as const,
  params: historyFilterToParams({
    ...EMPTY_HISTORY_FILTER,
    eventIds: [id],
    currencies: [currency],
    types: ['expense', 'refund'],
    ...(personId === null ? { forNotAttributed: true } : { forPersonIds: [personId] }),
  }),
});
export const tagHistoryRoute = (id: string) => ({
  pathname: '/transactions' as const,
  params: historyFilterToParams({ ...EMPTY_HISTORY_FILTER, tagIds: [id] }),
});

export const eventMessageOf = (issue: EventIssue): MessageKey =>
  `event.error.${issue}` as MessageKey;
export const tagMessageOf = (issue: TagIssue): MessageKey => `tag.error.${issue}` as MessageKey;

/** The fields of the event form; any other problem shows next to Save. */
export const EVENT_FIELDS: readonly EventIssue[] = [
  'name',
  'startDate',
  'endDate',
  'note',
  'budget',
  'budgetCurrency',
];
