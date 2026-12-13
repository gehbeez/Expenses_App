import type { EventIssue, TagIssue } from '@expense-planner/application';
import { EMPTY_HISTORY_FILTER, type CurrencyCode } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';
import { historyHref } from '../history/HistoryScreen.tsx';
import { screenHref } from '../navigation/screenParams.ts';

// Addresses of S29 and S30 (EP-039; static export: query strings, no dynamic segments).
export const eventsHref = '/more/events/';
export const tagsHref = '/more/tags/';
export const eventHref = (id: string) => screenHref('eventDetail', { id });
export const eventEditHref = (id?: string) => screenHref('eventEdit', id ? { id } : {});

/** S03 filtered to one event or one tag, every date (B3). */
export const eventHistoryHref = (id: string) =>
  historyHref({ ...EMPTY_HISTORY_FILTER, eventIds: [id] });
/** EP-040 (D9): the event's expenses for one person, or Not attributed. */
export const eventPersonHref = (id: string, currency: CurrencyCode, personId: string | null) =>
  historyHref({
    ...EMPTY_HISTORY_FILTER,
    eventIds: [id],
    currencies: [currency],
    types: ['expense', 'refund'],
    ...(personId === null ? { forNotAttributed: true } : { forPersonIds: [personId] }),
  });
export const tagHistoryHref = (id: string) =>
  historyHref({ ...EMPTY_HISTORY_FILTER, tagIds: [id] });

export const eventMessageOf = (issue: EventIssue): MessageKey => `event.error.${issue}`;
export const tagMessageOf = (issue: TagIssue): MessageKey => `tag.error.${issue}`;

/** The fields of the event form; any other problem shows next to Save. */
export const EVENT_FIELDS: readonly EventIssue[] = [
  'name',
  'startDate',
  'endDate',
  'note',
  'budget',
  'budgetCurrency',
];

export const todayOf = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
