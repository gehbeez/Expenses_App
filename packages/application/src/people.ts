// People use cases (ADR-028, EP-016): S14, the person pickers on S04 and S15, and the person of
// a transaction (`withPerson`, Batch 6 D5). Nothing here touches the ledger.
import {
  NoteSchema,
  PhoneSchema,
  type LocalDate,
  type Person,
  type PersonGroupKey,
  type Transaction,
  type Uuid,
} from '@expense-planner/contracts';
import { debtSummariesOf, type DebtSummary } from './debts.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { PersonInputPort } from './ports.ts';

const CHANGED = ['people'] as const;

/** A built-in group, a custom one typed by the user, or none (D4). */
export type PersonGroupChoice = PersonGroupKey | 'custom' | 'none';

export interface PersonForm {
  name: string;
  phone: string;
  note: string;
  group: PersonGroupChoice;
  customGroup: string;
}

export type PersonIssue =
  | 'name'
  | 'phone'
  | 'customGroup'
  | 'note'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class PersonError extends Error {
  constructor(
    readonly issue: PersonIssue,
    message: string,
  ) {
    super(message);
    this.name = 'PersonError';
  }
}

/** What a screen shows for an error from a people use case. */
export function personIssueOf(error: unknown): PersonIssue {
  if (error instanceof PersonError) return error.issue;
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

export const EMPTY_PERSON_FORM: PersonForm = Object.freeze({
  name: '',
  phone: '',
  note: '',
  group: 'none',
  customGroup: '',
});

export function personFormOf(person: Person): PersonForm {
  return {
    name: person.name,
    phone: person.phone ?? '',
    note: person.note ?? '',
    group: person.groupKey ?? (person.customGroup === null ? 'none' : 'custom'),
    customGroup: person.customGroup ?? '',
  };
}

/** Checks the form; the first problem found is thrown, so the screen can focus its field. */
export function personInputOf(form: PersonForm): PersonInputPort {
  const name = form.name.trim();
  if (name.length < 1 || name.length > 80) throw new PersonError('name', 'name is 1 to 80');
  const phoneText = form.phone.trim();
  const phone = phoneText === '' ? null : PhoneSchema.safeParse(phoneText);
  if (phone !== null && !phone.success) throw new PersonError('phone', 'not a phone number');
  const noteText = form.note.trim();
  const note = noteText === '' ? null : noteText;
  if (!NoteSchema.safeParse(note).success) throw new PersonError('note', 'note is too long');
  let groupKey: PersonGroupKey | null = null;
  let customGroup: string | null = null;
  if (form.group === 'custom') {
    customGroup = form.customGroup.trim();
    if (customGroup.length < 1 || customGroup.length > 40) {
      throw new PersonError('customGroup', 'a group name is 1 to 40');
    }
  } else if (form.group !== 'none') {
    groupKey = form.group;
  }
  return { name, phone: phone === null ? null : phone.data, note, groupKey, customGroup };
}

/** Creates (with the form's id, so a repeated save creates one) or updates a person. */
export async function savePerson(
  deps: AppDeps,
  { session }: OpenProfile,
  target: { id: Uuid; version: number | null },
  form: PersonForm,
): Promise<Person> {
  const input = personInputOf(form);
  const person =
    target.version === null
      ? await session.people.create(target.id, input)
      : await session.people.update(target.id, input, target.version);
  deps.events.emit(CHANGED);
  return person;
}

export async function archivePerson(
  deps: AppDeps,
  { session }: OpenProfile,
  person: Pick<Person, 'id' | 'version'>,
): Promise<Person> {
  const archived = await session.people.archive(person.id, person.version);
  deps.events.emit(CHANGED);
  return archived;
}

export async function restorePerson(
  deps: AppDeps,
  { session }: OpenProfile,
  person: Pick<Person, 'id' | 'version'>,
): Promise<Person> {
  const restored = await session.people.restore(person.id, person.version);
  deps.events.emit(CHANGED);
  return restored;
}

export interface PersonRow {
  person: Person;
  /** Open debts with this person, in either direction. */
  openDebts: number;
}

export interface PeopleView {
  rows: PersonRow[];
  /** Custom group names in use, offered back as choices (D4). */
  customGroups: string[];
}

export async function peopleView({ session }: OpenProfile, today: LocalDate): Promise<PeopleView> {
  const [people, debts, settlements] = await Promise.all([
    session.people.list(),
    session.debts.list(),
    session.debts.listSettlements(),
  ]);
  const summaries = debtSummariesOf(debts, settlements, people, today);
  const rows = people.map((person) => ({
    person,
    openDebts: summaries.filter((s) => s.debt.personId === person.id && s.outstandingMinor > 0)
      .length,
  }));
  const customGroups = [
    ...new Set(people.flatMap((p) => (p.customGroup === null ? [] : [p.customGroup]))),
  ].sort((a, b) => a.localeCompare(b));
  return { rows, customGroups };
}

export interface PeopleFilter {
  text: string;
  /** A built-in group key, `custom:<name>`, or null for every group. */
  group: string | null;
  archived: boolean;
}

/** Search by name or phone, group filter, and archived or active (S14). */
export function filterPeople(rows: readonly PersonRow[], filter: PeopleFilter): PersonRow[] {
  const text = filter.text.trim().toLocaleLowerCase();
  return rows.filter(({ person }) => {
    if ((person.archivedAt !== null) !== filter.archived) return false;
    if (filter.group !== null) {
      const key =
        person.groupKey ?? (person.customGroup === null ? null : `custom:${person.customGroup}`);
      if (key !== filter.group) return false;
    }
    if (text === '') return true;
    return (
      person.name.toLocaleLowerCase().includes(text) ||
      (person.phone ?? '').replace(/\s/g, '').includes(text.replace(/\s/g, ''))
    );
  });
}

export interface PersonDetail {
  person: Person;
  debts: DebtSummary[];
  /** Incomes and expenses linked to the person, newest first, voided ones left out. */
  transactions: Transaction[];
}

export async function personDetail(
  { session }: OpenProfile,
  id: Uuid,
  today: LocalDate,
): Promise<PersonDetail | null> {
  const person = await session.people.get(id);
  if (!person) return null;
  const [people, debts, settlements, links] = await Promise.all([
    session.people.list(),
    session.debts.list(),
    session.debts.listSettlements(),
    session.links.listByTarget(id),
  ]);
  const ids = links
    .filter((l) => l.linkType === 'withPerson' && l.sourceType === 'transaction')
    .map((l) => l.sourceId);
  const found = await Promise.all(ids.map((tid) => session.transactions.get(tid)));
  const transactions = found
    .filter((t): t is Transaction => t !== null && t.status === 'posted')
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
  return {
    person,
    debts: debtSummariesOf(
      debts.filter((d) => d.personId === id),
      settlements,
      people,
      today,
    ).filter((s) => s.status !== 'void'),
    transactions,
  };
}

/**
 * People to choose from: active ones by name, plus `keep` (a record's current person) when it
 * is archived, so editing that record does not drop it.
 */
export async function personChoices(
  { session }: OpenProfile,
  keep: Uuid | null = null,
): Promise<Person[]> {
  const people = await session.people.list();
  return people.filter((p) => p.archivedAt === null || p.id === keep);
}

/** The person a transaction is with (D5), or null. */
export async function personOfTransaction(
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
): Promise<Uuid | null> {
  const links = await session.links.listBySource(transactionId);
  return links.find((l) => l.linkType === 'withPerson')?.targetId ?? null;
}

/**
 * Sets who a transaction is with (D5): a `withPerson` link, metadata that posts nothing
 * (ADR-020). Its id comes from what it connects, so a retry changes nothing.
 */
export async function setTransactionPerson(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
  personId: Uuid | null,
): Promise<void> {
  const links = (await session.links.listBySource(transactionId)).filter(
    (l) => l.linkType === 'withPerson',
  );
  let changed = false;
  for (const link of links) {
    if (link.targetId === personId) continue;
    await session.links.unlink(link.id);
    changed = true;
  }
  if (personId !== null && !links.some((l) => l.targetId === personId)) {
    await session.links.link({
      sourceType: 'transaction',
      sourceId: transactionId,
      linkType: 'withPerson',
      targetType: 'person',
      targetId: personId,
      shareBp: null,
      shareMinor: null,
    });
    changed = true;
  }
  if (changed) deps.events.emit(['transactions', 'people']);
}
