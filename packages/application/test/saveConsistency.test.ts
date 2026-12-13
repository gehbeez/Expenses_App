// EP-115: S04 save consistency. A record committed is never reported as failed (F2); a command
// key reused with a different command is refused with nothing written (F3); a genuine retry,
// sequential or concurrent, posts once.

import { describe, expect, it } from 'vitest';
import {
  createTag,
  createWallet,
  deleteEvent,
  entryDetail,
  eventDetail,
  openTransactionEditor,
  retryTransactionLinks,
  saveEvent,
  saveTransaction,
  walletOverview,
  type EntryRef,
  type TransactionEditor,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x115000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 0x1150);
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const dining = editor.categories.expense.find((o) => o.category.seedKey === 'dining');
  if (!dining) throw new Error('no dining category');
  const trip = await saveEvent(
    deps,
    active,
    { id: key(), version: null },
    {
      name: 'Trip',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      note: '',
      budget: '',
      budgetCurrency: '',
      participantIds: [],
    },
  );
  return { ...ctx, cash, dining: dining.category.id, trip };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function newForm(s: Setup, changes: Partial<TransactionForm> = {}) {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
  const form: TransactionForm = {
    ...editor.form,
    walletId: s.cash.id,
    categoryId: s.dining,
    amount: '10',
    ...changes,
  };
  return { editor, form };
}

/** Balance, ledger entries and live expenses: what a save may change, and by how much. */
async function money(s: Setup) {
  const overview = await walletOverview(s.active);
  const snapshot = await s.active.session.snapshot();
  return {
    balance: overview.active.find((w) => w.wallet.id === s.cash.id)?.balanceMinor,
    entries: snapshot.entries.length,
    expenses: (snapshot.records.transactions as { kind: string; status: string }[]).filter(
      (t) => t.kind === 'expense' && t.status === 'posted',
    ).length,
  };
}

async function eventOf(s: Setup, ref: EntryRef) {
  const detail = await entryDetail(s.active, ref);
  if (detail.type !== 'transaction') throw new Error('not a transaction');
  return detail.event?.id ?? null;
}

/** Makes the next `count` link writes fail, as a storage error after the commit would. */
function failLinks(s: Setup, count = 1) {
  const links = s.active.session.links;
  const original = links.link.bind(links);
  let left = count;
  links.link = async (...args: Parameters<typeof original>) => {
    if (left > 0) {
      left -= 1;
      throw new Error('storage failed');
    }
    return original(...args);
  };
}

describe('EP-115 F2: a saved transaction is never reported as failed', () => {
  it('returns links that failed after the commit as unsaved, and a retry saves them once', async () => {
    const s = await setup();
    const travel = await createTag(s.deps, s.active, 'Travel');
    const before = await money(s);
    const { editor, form } = await newForm(s, { tagIds: [travel.id], eventId: s.trip.id });
    failLinks(s);
    const saved = await saveTransaction(s.deps, s.active, editor, form, key());
    // The expense is saved once; the failed group is named, with what it would have saved.
    expect(saved.unsaved?.parts).toEqual(['tags', 'event']);
    const after = await money(s);
    expect(after.expenses).toBe(before.expenses + 1);
    expect(after.entries).toBe(before.entries + 1);
    expect(after.balance).toBe((before.balance ?? 0) - 1000);
    expect(await eventOf(s, saved)).toBeNull();

    // Try again writes only the links: no record, entry or balance change.
    if (!saved.unsaved) throw new Error('expected unsaved links');
    const left = await retryTransactionLinks(s.deps, s.active, saved.id, saved.unsaved);
    expect(left).toBeNull();
    expect(await money(s)).toEqual(after);
    expect(await eventOf(s, saved)).toBe(s.trip.id);
    const detail = await entryDetail(s.active, saved);
    expect(detail.type === 'transaction' && detail.tags.map((t) => t.name)).toEqual(['Travel']);
    // Links saved by the retry carry the record's creation time: it does not show Edited.
    expect(detail.edited).toBe(false);
    // The event's spending counts the expense once.
    const trip = await eventDetail(s.deps, s.active, s.trip.id);
    expect(trip?.summary.currencies.map((c) => c.netMinor)).toEqual([1000]);
    // A second retry changes nothing.
    expect(await retryTransactionLinks(s.deps, s.active, saved.id, saved.unsaved)).toBeNull();
    expect(await money(s)).toEqual(after);
  });

  it('a retry still failing keeps them unsaved, and the record is untouched', async () => {
    const s = await setup();
    const { editor, form } = await newForm(s, { eventId: s.trip.id });
    failLinks(s, 2);
    const saved = await saveTransaction(s.deps, s.active, editor, form, key());
    if (!saved.unsaved) throw new Error('expected unsaved links');
    const after = await money(s);
    const left = await retryTransactionLinks(s.deps, s.active, saved.id, saved.unsaved);
    expect(left?.parts).toEqual(['event']);
    expect(await money(s)).toEqual(after);
  });

  it('an event deleted while the form was open: the expense saves, the event is named', async () => {
    const s = await setup();
    const before = await money(s);
    const { editor, form } = await newForm(s, { eventId: s.trip.id });
    await deleteEvent(s.deps, s.active, s.trip.id, s.trip.version);
    const saved = await saveTransaction(s.deps, s.active, editor, form, key());
    expect(saved.unsaved?.parts).toEqual(['event']);
    expect((await money(s)).expenses).toBe(before.expenses + 1);
  });

  it('saving the same form again (S04 Save after a failure) replays the record and saves its links', async () => {
    const s = await setup();
    const { editor, form } = await newForm(s, { eventId: s.trip.id });
    const k = key();
    failLinks(s);
    const first = await saveTransaction(s.deps, s.active, editor, form, k);
    expect(first.unsaved?.parts).toEqual(['event']);
    const after = await money(s);
    const second = await saveTransaction(s.deps, s.active, editor, form, k);
    expect(second).toEqual({ type: 'transaction', id: first.id });
    expect(await money(s)).toEqual(after);
    expect(await eventOf(s, first)).toBe(s.trip.id);
  });
});

describe('EP-115 F3: one command per key', () => {
  async function saveWith(s: Setup, editor: TransactionEditor, form: TransactionForm, k: string) {
    return saveTransaction(s.deps, s.active, editor, form, k);
  }

  it('the same key with a different command is refused, with nothing written', async () => {
    const s = await setup();
    const k = key();
    const a = await newForm(s, { amount: '15', eventId: s.trip.id });
    const first = await saveWith(s, a.editor, a.form, k);
    const after = await money(s);
    // Another form (new record ids, other amount) under the same key.
    const b = await newForm(s, { amount: '5' });
    await expect(saveWith(s, b.editor, b.form, k)).rejects.toThrow();
    expect(await money(s)).toEqual(after);
    expect(await eventOf(s, first)).toBe(s.trip.id);
  });

  it('the same key and record ids with other values never changes the first record or its links', async () => {
    // The EP-115 failure, one step further: a form holding the last form's ids and key. Before
    // F3 the commit replayed silently and the second form's links were written onto the first
    // record (its event removed).
    const s = await setup();
    const k = key();
    const a = await newForm(s, { amount: '15', eventId: s.trip.id });
    const first = await saveWith(s, a.editor, a.form, k);
    const after = await money(s);
    const stale = { ...a.form, amount: '5', eventId: '' };
    await expect(saveWith(s, a.editor, stale, k)).rejects.toThrow();
    expect(await money(s)).toEqual(after);
    expect(await eventOf(s, first)).toBe(s.trip.id);
    const detail = await entryDetail(s.active, first);
    expect(detail.type === 'transaction' && detail.transaction.amountMinor).toBe(1500);
  });

  it('a genuine retry issued later replays: same record, nothing more posted', async () => {
    const s = await setup();
    const k = key();
    const { editor, form } = await newForm(s);
    const first = await saveWith(s, editor, form, k);
    const after = await money(s);
    // The test clock moves on every read, so the retry is issued at a later time.
    const again = await saveWith(s, editor, form, k);
    expect(again).toEqual(first);
    expect(await money(s)).toEqual(after);
  });

  it('two concurrent submissions of one form post once', async () => {
    const s = await setup();
    const before = await money(s);
    const k = key();
    const { editor, form } = await newForm(s);
    const [a, b] = await Promise.all([saveWith(s, editor, form, k), saveWith(s, editor, form, k)]);
    expect(a.id).toBe(b.id);
    const after = await money(s);
    expect(after.expenses).toBe(before.expenses + 1);
    expect(after.entries).toBe(before.entries + 1);
  });

  it('a new key with a valid command saves normally', async () => {
    const s = await setup();
    const before = await money(s);
    const a = await newForm(s);
    await saveWith(s, a.editor, a.form, key());
    const b = await newForm(s);
    await saveWith(s, b.editor, b.form, key());
    expect((await money(s)).expenses).toBe(before.expenses + 2);
  });

  it('wallet creation: a retry returns the wallet; the same key with other values is refused', async () => {
    const s = await setup();
    const k = key();
    const input = { name: 'Bank', type: 'bank' as const, currency: 'SAR', openingBalance: '50' };
    const bank = await createWallet(s.deps, s.active, input, k);
    const again = await createWallet(s.deps, s.active, input, k);
    expect(again.id).toBe(bank.id);
    await expect(
      createWallet(s.deps, s.active, { ...input, openingBalance: '70' }, k),
    ).rejects.toThrow();
    const overview = await walletOverview(s.active);
    expect(overview.active.filter((w) => w.wallet.name === 'Bank')).toHaveLength(1);
    expect(overview.active.find((w) => w.wallet.id === bank.id)?.balanceMinor).toBe(5000);
  });
});
