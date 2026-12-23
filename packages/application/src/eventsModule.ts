// Event and trip use cases (ADR-045, EP-039): S29 and the S04 event field. An event's figures are
// views: they never add to overall spending, never join S08 or "total budgeted", and nothing here
// posts. (Named apart from events.ts, which holds commit change events.)
import {
  LocalDateSchema,
  type CurrencyCode,
  type Event,
  type LocalDate,
  type Person,
  type Refund,
  type Transaction,
  type Uuid,
} from '@expense-planner/contracts';
import {
  eventCovers,
  eventSummary,
  localDateOf,
  personSpending,
  type EventSummary,
  type PersonFigures,
} from '@expense-planner/domain';
import { loadShares } from './attribution.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { reportSettings } from './settings.ts';
import { amountText, parsePositiveAmount } from './transactions.ts';

const CHANGED = ['events', 'transactions'] as const;

export type EventField = 'name' | 'startDate' | 'endDate' | 'note' | 'budget' | 'budgetCurrency';

export type EventIssue =
  | EventField
  /** A chosen participant is gone. */
  | 'missingPerson'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class EventError extends Error {
  constructor(
    readonly issue: EventIssue,
    message: string,
  ) {
    super(message);
    this.name = 'EventError';
  }
}

/** What a screen shows for an error from an event use case. */
export function eventIssueOf(error: unknown): EventIssue {
  if (error instanceof EventError) return error.issue;
  if (typeof error !== 'object' || error === null) return 'generic';
  const code = 'code' in error ? error.code : null;
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

/** The S29 form as the user edits it. Dates are local dates or '' for none. */
export interface EventForm {
  name: string;
  startDate: string;
  endDate: string;
  note: string;
  /** Unsigned text in the budget's currency; '' for no budget. */
  budget: string;
  budgetCurrency: CurrencyCode | '';
  participantIds: Uuid[];
}

export const EVENT_NOTE_MAX_LENGTH = 2000;

/** The first problem of an event form, so the screen can focus its field. */
export function eventFormProblem(form: EventForm): EventField | null {
  const name = form.name.trim();
  if (name === '' || name.length > 80) return 'name';
  if (!LocalDateSchema.safeParse(form.startDate).success) return 'startDate';
  if (form.endDate !== '') {
    if (!LocalDateSchema.safeParse(form.endDate).success) return 'endDate';
    if (form.endDate < form.startDate) return 'endDate';
  }
  if (form.note.length > EVENT_NOTE_MAX_LENGTH) return 'note';
  if (form.budget.trim() !== '') {
    if (form.budgetCurrency === '') return 'budgetCurrency';
    if (parsePositiveAmount(form.budget, form.budgetCurrency) === null) return 'budget';
  }
  return null;
}

/** The form of an event, or an empty one starting today. */
export function eventFormOf(
  event: Event | null,
  participantIds: Uuid[],
  today: LocalDate,
): EventForm {
  if (!event) {
    return {
      name: '',
      startDate: today,
      endDate: '',
      note: '',
      budget: '',
      budgetCurrency: '',
      participantIds: [],
    };
  }
  return {
    name: event.name,
    startDate: event.startDate,
    endDate: event.endDate ?? '',
    note: event.note ?? '',
    budget:
      event.budgetMinor === null || event.budgetCurrency === null
        ? ''
        : amountText(event.budgetMinor, event.budgetCurrency),
    budgetCurrency: event.budgetCurrency ?? '',
    participantIds,
  };
}

/** The people taking part in an event (`hasParticipant`, ADR-028), by link order. */
export async function participantsOf({ session }: Pick<OpenProfile, 'session'>, eventId: Uuid) {
  const links = await session.links.listBySource(eventId);
  return links
    .filter((l) => l.linkType === 'hasParticipant' && l.targetType === 'person')
    .map((l) => l.targetId);
}

/**
 * Creates or saves an event, then its participants as links. `target.version` is null for a new
 * event; its id comes from the screen, so a retried save creates one. Posts nothing.
 */
export async function saveEvent(
  deps: AppDeps,
  open: OpenProfile,
  target: { id: Uuid; version: number | null },
  form: EventForm,
): Promise<Event> {
  const { session } = open;
  const problem = eventFormProblem(form);
  if (problem) throw new EventError(problem, `invalid event ${problem}`);
  const budgetCurrency = form.budget.trim() === '' ? null : (form.budgetCurrency as CurrencyCode);
  const input = {
    name: form.name.trim(),
    startDate: form.startDate,
    endDate: form.endDate === '' ? null : form.endDate,
    note: form.note.trim() === '' ? null : form.note,
    budgetMinor: budgetCurrency === null ? null : parsePositiveAmount(form.budget, budgetCurrency),
    budgetCurrency,
  };
  const wanted = [...new Set(form.participantIds)];
  for (const id of wanted) {
    if (!(await session.people.get(id))) {
      throw new EventError('missingPerson', `person ${id} not found`);
    }
  }
  const event =
    target.version === null
      ? await session.events.create(target.id, input)
      : await session.events.update(target.id, input, target.version);
  const links = (await session.links.listBySource(event.id)).filter(
    (l) => l.linkType === 'hasParticipant',
  );
  for (const l of links) {
    if (!wanted.includes(l.targetId)) await session.links.unlink(l.id);
  }
  for (const personId of wanted) {
    if (links.some((l) => l.targetId === personId)) continue;
    await session.links.link({
      sourceType: 'event',
      sourceId: event.id,
      linkType: 'hasParticipant',
      targetType: 'person',
      targetId: personId,
      shareBp: null,
      shareMinor: null,
    });
  }
  deps.events.emit(['events', 'people']);
  return event;
}

export async function archiveEvent(
  deps: AppDeps,
  { session }: OpenProfile,
  id: Uuid,
  version: number,
): Promise<Event> {
  const event = await session.events.archive(id, version);
  deps.events.emit(['events']);
  return event;
}

export async function restoreEvent(
  deps: AppDeps,
  { session }: OpenProfile,
  id: Uuid,
  version: number,
): Promise<Event> {
  const event = await session.events.restore(id, version);
  deps.events.emit(['events']);
  return event;
}

/** Deletes an event and its links; no transaction changes (ADR-045). */
export async function deleteEvent(
  deps: AppDeps,
  { session }: OpenProfile,
  id: Uuid,
  version: number,
): Promise<void> {
  await session.events.delete(id, version);
  deps.events.emit(CHANGED);
}

/** The incomes and expenses linked to an event, and the refunds of its expenses. */
export async function eventRecords(
  { session }: Pick<OpenProfile, 'session'>,
  eventId: Uuid,
): Promise<{ transactions: Transaction[]; refunds: Refund[] }> {
  const links = await session.links.listByTarget(eventId);
  const transactions: Transaction[] = [];
  const refunds: Refund[] = [];
  for (const l of links) {
    if (l.linkType !== 'forEvent' || l.sourceType !== 'transaction') continue;
    const t = await session.transactions.get(l.sourceId);
    if (!t) continue;
    transactions.push(t);
    if (t.kind === 'expense') refunds.push(...(await session.refunds.listForOriginal(t.id)));
  }
  transactions.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
  return { transactions, refunds };
}

export async function eventSummaryOf(open: OpenProfile, event: Event): Promise<EventSummary> {
  const { transactions, refunds } = await eventRecords(open, event.id);
  const settings = await reportSettings(open.session);
  return eventSummary({
    transactions,
    refunds,
    budget:
      event.budgetMinor === null || event.budgetCurrency === null
        ? null
        : { limitMinor: event.budgetMinor, currency: event.budgetCurrency },
    options: settings.reporting,
  });
}

export type EventTiming = 'current' | 'upcoming' | 'past';

/** Where an event sits against today (local dates, ADR-005). */
export function eventTiming(
  event: Pick<Event, 'startDate' | 'endDate'>,
  today: LocalDate,
): EventTiming {
  if (eventCovers(event, today)) return 'current';
  return event.startDate > today ? 'upcoming' : 'past';
}

export interface EventRow {
  event: Event;
  timing: EventTiming;
  summary: EventSummary;
}

export interface EventListView {
  /** Current then upcoming, the soonest start first. */
  active: EventRow[];
  /** Ended, the latest end first. */
  past: EventRow[];
  /** Archived, latest start first. */
  archived: EventRow[];
}

/** S29: every event that is not deleted, grouped as the list shows them. */
export async function eventList(deps: AppDeps, open: OpenProfile): Promise<EventListView> {
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const view: EventListView = { active: [], past: [], archived: [] };
  for (const event of await open.session.events.list()) {
    const row = {
      event,
      timing: eventTiming(event, today),
      summary: await eventSummaryOf(open, event),
    };
    if (event.archivedAt !== null) view.archived.push(row);
    else if (row.timing === 'past') view.past.push(row);
    else view.active.push(row);
  }
  const endOf = (e: Event) => e.endDate ?? e.startDate;
  view.active.sort(
    (a, b) =>
      (a.timing === b.timing ? 0 : a.timing === 'current' ? -1 : 1) ||
      a.event.startDate.localeCompare(b.event.startDate) ||
      a.event.name.localeCompare(b.event.name),
  );
  view.past.sort(
    (a, b) =>
      endOf(b.event).localeCompare(endOf(a.event)) || a.event.name.localeCompare(b.event.name),
  );
  return view;
}

export interface EventDetail {
  event: Event;
  timing: EventTiming;
  summary: EventSummary;
  participants: Person[];
  /** Linked incomes and expenses, newest first, voided ones included. */
  transactions: Transaction[];
  /**
   * EP-040 (D9): the event's spending by person, per currency, from its expenses' shares. Rows,
   * Not attributed and Unallocated add up to the event's net spending. Empty when no linked
   * expense is for anyone.
   */
  byPerson: EventByPerson[];
}

export interface EventByPerson {
  currency: CurrencyCode;
  rows: {
    personId: Uuid;
    name: string;
    archived: boolean;
    isSelf: boolean;
    figures: PersonFigures;
  }[];
  notAttributed: PersonFigures;
  unallocated: PersonFigures;
  total: PersonFigures;
}

/** S29 detail, or null when the event is gone. */
export async function eventDetail(
  deps: AppDeps,
  open: OpenProfile,
  id: Uuid,
): Promise<EventDetail | null> {
  const event = await open.session.events.get(id);
  if (!event) return null;
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const people = await Promise.all(
    (await participantsOf(open, id)).map((pid) => open.session.people.get(pid)),
  );
  const { transactions, refunds } = await eventRecords(open, id);
  const summary = await eventSummaryOf(open, event);
  return {
    event,
    timing: eventTiming(event, today),
    summary,
    participants: people.filter((p): p is Person => p !== null),
    transactions,
    byPerson: await eventByPerson(
      open,
      summary.currencies.map((c) => c.currency),
      transactions,
      refunds,
    ),
  };
}

/**
 * The S04 event picker (D11): events that are not archived, plus `keep` (the record's event)
 * when it is, those whose dates cover `date` first. Nothing is linked unless the user picks it.
 */
export async function eventChoices(
  { session }: Pick<OpenProfile, 'session'>,
  date: LocalDate,
  keep: Uuid | null = null,
): Promise<{ event: Event; covers: boolean }[]> {
  const events = (await session.events.list()).filter(
    (e) => e.archivedAt === null || e.id === keep,
  );
  return events
    .map((event) => ({ event, covers: eventCovers(event, date) }))
    .sort(
      (a, b) =>
        Number(b.covers) - Number(a.covers) ||
        b.event.startDate.localeCompare(a.event.startDate) ||
        a.event.name.localeCompare(b.event.name),
    );
}

/** The S29 form and what it offers to choose from (PR B). */
export interface EventEditor {
  /** Null for a new event. */
  event: Event | null;
  form: EventForm;
  /** People that can take part: active ones by name, plus any already taking part. */
  people: Person[];
  /** Budget currencies: the base currency, then the wallets' (as savings goals do). */
  currencies: CurrencyCode[];
}

export async function openEventEditor(
  deps: AppDeps,
  open: OpenProfile,
  id: Uuid | null,
): Promise<EventEditor> {
  const { session, profile } = open;
  const event = id === null ? null : await session.events.get(id);
  if (id !== null && !event) throw new EventError('notFound', `event ${id} not found`);
  const participantIds = event ? await participantsOf(open, event.id) : [];
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const people = (await session.people.list())
    .filter((p) => p.archivedAt === null || participantIds.includes(p.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const wallets = await session.wallets.list();
  const currencies = [
    ...new Set([
      profile.baseCurrency,
      ...wallets.map((w) => w.currency),
      ...(event?.budgetCurrency ? [event.budgetCurrency] : []),
    ]),
  ];
  const form = eventFormOf(event, participantIds, today);
  // The currency is ready for a budget; with no budget typed, none is saved.
  if (form.budgetCurrency === '') form.budgetCurrency = profile.baseCurrency;
  return { event, form, people, currencies };
}

/**
 * Spending by person, per currency, from the expenses' shares (EP-040, D9): S29 for one event,
 * S25 for several (an expense is in at most one event, D5, so none counts twice).
 */
export async function eventByPerson(
  open: OpenProfile,
  currencies: readonly CurrencyCode[],
  transactions: readonly Transaction[],
  refunds: readonly Refund[],
): Promise<EventByPerson[]> {
  const shares = await loadShares(open.session);
  if (!transactions.some((t) => (shares.get(t.id)?.length ?? 0) > 0)) return [];
  const settings = await reportSettings(open.session);
  const originals = new Map(transactions.map((t) => [t.id, t]));
  const people = new Map((await open.session.people.list()).map((p) => [p.id, p]));
  const selfId = await open.session.household.selfPersonId();
  const rank = (id: Uuid) => (id === selfId ? 0 : people.get(id)?.groupKey === 'family' ? 1 : 2);
  return currencies.map((currency) => {
    const spending = personSpending({
      currency,
      expenses: transactions,
      refunds,
      originals,
      sharesOf: (tid) => shares.get(tid) ?? [],
      options: settings.reporting,
    });
    const rows = [...spending.byPerson]
      .map(([personId, figures]) => {
        const p = people.get(personId);
        return {
          personId,
          name: p?.name ?? '',
          archived: p?.archivedAt != null,
          isSelf: personId === selfId,
          figures,
        };
      })
      .sort(
        (a, b) =>
          rank(a.personId) - rank(b.personId) ||
          b.figures.netMinor - a.figures.netMinor ||
          a.name.localeCompare(b.name),
      );
    return {
      currency,
      rows,
      notAttributed: spending.notAttributed,
      unallocated: spending.unallocated,
      total: spending.total,
    };
  });
}
