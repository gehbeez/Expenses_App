// EP-087 (Release 2 plan, D9): import people from the phone's address book. The screen reads
// the contacts only after the user starts an import; this module turns the contacts the user
// ticks into people. Only a name and one phone number are kept, and nothing else of the
// address book is stored. People are created by the existing repository, so they sync like any
// person, and only once the user has turned sync on.
import { PhoneSchema, type Person, type Uuid } from '@expense-planner/contracts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

/** A contact as read from the device, held in memory for the import only. */
export interface DeviceContact {
  /** The device's id for the contact; never stored. */
  id: string;
  name: string;
  phones: readonly string[];
}

/** One row of the import list. */
export interface ContactImportRow {
  contactId: string;
  /** The name the person gets: the contact's name, or its phone number when it has none. */
  name: string;
  /** The first number the app accepts, as typed; null when none is accepted. */
  phone: string | null;
  /** A live person with the same name or phone number: shown as "Already in People". */
  existing: Person | null;
}

const NAME_MAX = 80;

/** The first phone number the person form accepts (PhoneSchema), as typed, or null. */
export function contactPhoneOf(phones: readonly string[]): string | null {
  for (const phone of phones) {
    const parsed = PhoneSchema.safeParse(phone);
    if (parsed.success) return parsed.data;
  }
  return null;
}

/** Digits only, with a leading 00 read as +, for comparing phone numbers. */
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.startsWith('00') ? digits.slice(2) : digits;
}

/** A name compared without case or extra spaces. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function nameOf(contact: DeviceContact, phone: string | null): string | null {
  const name = contact.name.trim().replace(/\s+/g, ' ');
  const chosen = name !== '' ? name : (phone ?? '');
  if (chosen === '') return null;
  return [...chosen].slice(0, NAME_MAX).join('');
}

/** Numbers shorter than this are not compared, so "112" never matches another short number. */
const MIN_PHONE_DIGITS = 6;

/**
 * The import list: one row per contact with a name or an accepted number, sorted by name.
 * A contact whose name or phone number matches a person who is not deleted (archived ones
 * included) carries that person, so the screen leaves it unticked.
 */
export function contactImportRows(
  contacts: readonly DeviceContact[],
  people: readonly Person[],
): ContactImportRow[] {
  const live = people.filter((p) => p.deletedAt === null);
  const byName = new Map(live.map((p) => [normalizeName(p.name), p]));
  const byPhone = new Map<string, Person>();
  for (const p of live) {
    if (p.phone === null) continue;
    const key = normalizePhone(p.phone);
    if (key.length >= MIN_PHONE_DIGITS && !byPhone.has(key)) byPhone.set(key, p);
  }
  const rows: ContactImportRow[] = [];
  for (const contact of contacts) {
    const phone = contactPhoneOf(contact.phones);
    const name = nameOf(contact, phone);
    if (name === null) continue;
    const key = phone === null ? '' : normalizePhone(phone);
    const existing =
      byName.get(normalizeName(name)) ??
      (key.length >= MIN_PHONE_DIGITS ? byPhone.get(key) : undefined) ??
      null;
    rows.push({ contactId: contact.id, name, phone, existing });
  }
  return rows.sort(
    (a, b) => a.name.localeCompare(b.name) || a.contactId.localeCompare(b.contactId),
  );
}

/** The rows ticked when the list opens: every contact not already in People. */
export function defaultContactSelection(rows: readonly ContactImportRow[]): string[] {
  return rows.filter((r) => r.existing === null).map((r) => r.contactId);
}

/**
 * Creates one person per ticked row, in no group. `idOf` gives each contact the id it got when
 * the list opened, so a repeated tap creates nobody twice (the repository returns the person
 * already saved under an id). Returns the people created or found.
 */
export async function importContacts(
  deps: AppDeps,
  { session }: OpenProfile,
  rows: readonly ContactImportRow[],
  idOf: (contactId: string) => Uuid,
): Promise<Person[]> {
  const created: Person[] = [];
  for (const row of rows) {
    created.push(
      await session.people.create(idOf(row.contactId), {
        name: row.name,
        phone: row.phone,
        note: null,
        groupKey: null,
        customGroup: null,
      }),
    );
  }
  if (created.length > 0) deps.events.emit(['people', 'debts']);
  return created;
}
