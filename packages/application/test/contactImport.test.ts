// EP-087 (D9): importing people from the address book. Only ticked contacts become people, with
// a name and one accepted number; a repeated import keeps nobody twice.
import { describe, expect, it } from 'vitest';
import {
  contactImportRows,
  contactPhoneOf,
  defaultContactSelection,
  importContacts,
  normalizePhone,
  peopleView,
  savePerson,
  type DeviceContact,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x87000;
const key = () => uuid(n++);

const contacts: DeviceContact[] = [
  { id: 'c1', name: '  Sara   Ali ', phones: ['050 123 4567'] },
  { id: 'c2', name: 'Omar', phones: ['ext. 12', '+966 (50) 999-0000'] },
  { id: 'c3', name: '', phones: ['0551112222'] },
  { id: 'c4', name: '', phones: [] },
  { id: 'c5', name: 'Huda', phones: ['call me'] },
  { id: 'c6', name: 'سارة', phones: [] },
];

describe('contact rows (EP-087)', () => {
  it('keeps the first accepted number as typed, and drops a refused one', () => {
    expect(contactPhoneOf(['ext. 12', '+966 (50) 999-0000'])).toBe('+966 (50) 999-0000');
    expect(contactPhoneOf(['call me'])).toBeNull();
    expect(contactPhoneOf([])).toBeNull();
    expect(normalizePhone('00966 50 999 0000')).toBe(normalizePhone('+966-50-9990000'));
  });

  it('names a contact without a name by its number, skips an empty one, sorts by name', () => {
    const rows = contactImportRows(contacts, []);
    expect(rows.map((r) => [r.contactId, r.name, r.phone])).toEqual([
      ['c3', '0551112222', '0551112222'],
      ['c5', 'Huda', null],
      ['c2', 'Omar', '+966 (50) 999-0000'],
      ['c1', 'Sara Ali', '050 123 4567'],
      ['c6', 'سارة', null],
    ]);
    expect(defaultContactSelection(rows)).toHaveLength(5);
  });

  it('cuts a long name to 80 characters', () => {
    const [row] = contactImportRows([{ id: 'x', name: 'a'.repeat(120), phones: [] }], []);
    expect(row?.name).toHaveLength(80);
  });
});

describe('importing (EP-087)', () => {
  it('creates only the ticked contacts, marks matches, and a repeat creates nothing new', async () => {
    const { deps, active } = await onboardedProfile('SAR', 'Asia/Riyadh');
    await savePerson(
      deps,
      active,
      { id: key(), version: null },
      {
        name: 'sara ali',
        phone: '',
        note: '',
        group: 'none',
        customGroup: '',
      },
    );
    await savePerson(
      deps,
      active,
      { id: key(), version: null },
      {
        name: 'Om',
        phone: '00966509990000',
        note: '',
        group: 'family',
        customGroup: '',
      },
    );
    const people = (await peopleView(active, '2026-11-04')).rows.map((r) => r.person);
    const rows = contactImportRows(contacts, people);
    // Sara by name and Omar by number are already in People, so they start unticked.
    expect(rows.filter((r) => r.existing !== null).map((r) => r.contactId)).toEqual(['c2', 'c1']);
    const ticked = defaultContactSelection(rows);
    expect(ticked).toEqual(['c3', 'c5', 'c6']);

    const ids = new Map(rows.map((r) => [r.contactId, key()]));
    const idOf = (id: string) => ids.get(id) ?? '';
    const chosen = rows.filter((r) => ticked.includes(r.contactId) && r.contactId !== 'c6');
    const created = await importContacts(deps, active, chosen, idOf);
    expect(created.map((p) => [p.name, p.phone, p.groupKey, p.note])).toEqual([
      ['0551112222', '0551112222', null, null],
      ['Huda', null, null, null],
    ]);
    // The same tap again (same ids) keeps one person each.
    await importContacts(deps, active, chosen, idOf);
    let after = (await peopleView(active, '2026-11-04')).rows.map((r) => r.person);
    expect(after).toHaveLength(4);

    // A new import with the default selection skips everyone already imported.
    const again = contactImportRows(contacts, after);
    const repeat = defaultContactSelection(again);
    expect(repeat).toEqual(['c6']);
    await importContacts(
      deps,
      active,
      again.filter((r) => repeat.includes(r.contactId)),
      () => key(),
    );
    after = (await peopleView(active, '2026-11-04')).rows.map((r) => r.person);
    expect(after.map((p) => p.name).sort()).toEqual(
      ['0551112222', 'Huda', 'Om', 'sara ali', 'سارة'].sort(),
    );
  });
});
