// EP-039 (ADR-045): tags and events on incomes and expenses. Linking is metadata: it posts nothing,
// changes no balance or total, and the figures of an event or tag are views.
import { randomBytes } from 'node:crypto';
import { HistoryFilterSchema, KNOWN_SCHEMA_VERSIONS } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  applyImport,
  bytesSource,
  createBackup,
  createTag,
  createWallet,
  deleteEvent,
  deleteTag,
  entryDetail,
  eventChoices,
  eventDetail,
  eventList,
  exportCsv,
  labelsOfTransaction,
  openBackup,
  openTransactionEditor,
  planImport,
  renameTag,
  resetData,
  restoreBackup,
  saveEvent,
  saveTransaction,
  sealBackup,
  setTransactionLabels,
  statisticsView,
  tagIssueOf,
  tagList,
  transactionHistory,
  walletOverview,
  type EntryRef,
  type EventForm,
  type TransactionForm,
} from '../src/index.ts';
import { tagsFromText, tagsToText } from '../src/splitText.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

const PASS = 'correct horse battery';
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

let n = 0x39000;
const key = () => uuid(n++);

async function setup(firstId = 1) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId); // 2026-11-04, Riyadh
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const usd = await createWallet(
    deps,
    active,
    { name: 'Dollars', type: 'cash', currency: 'USD', openingBalance: '100' },
    key(),
  );
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (kind: 'expense' | 'income', seed: string) => {
    const found = editor.categories[kind].find((o) => o.category.seedKey === seed);
    if (!found) throw new Error(`no category ${seed}`);
    return found.category.id;
  };
  return {
    ...ctx,
    cash,
    usd,
    dining: seeded('expense', 'dining'),
    transport: seeded('expense', 'transport'),
    salary: seeded('income', 'salary'),
  };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function save(s: Setup, changes: Partial<TransactionForm>): Promise<EntryRef> {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
  return saveTransaction(
    s.deps,
    s.active,
    editor,
    { ...editor.form, walletId: s.cash.id, categoryId: s.dining, amount: '10', ...changes },
    key(),
  );
}

async function edit(s: Setup, ref: EntryRef, changes: Partial<TransactionForm>) {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
  return saveTransaction(s.deps, s.active, editor, { ...editor.form, ...changes }, key());
}

const eventForm = (changes: Partial<EventForm> = {}): EventForm => ({
  name: 'Summer trip',
  startDate: '2026-11-01',
  endDate: '2026-11-10',
  note: '',
  budget: '',
  budgetCurrency: '',
  participantIds: [],
  ...changes,
});

/** What tags and events must never change: balances, ledger entries and totals. */
async function moneyState(s: Setup) {
  const overview = await walletOverview(s.active);
  const snapshot = await s.active.session.snapshot();
  return {
    balances: overview.active.map((w) => [w.wallet.name, w.balanceMinor]),
    entries: snapshot.entries.length,
  };
}

describe('EP-039: tags and events on S04 and S05', () => {
  it('saves tags and an event with a new expense, posting nothing more', async () => {
    const s = await setup();
    const travel = await createTag(s.deps, s.active, 'Travel');
    const trip = await saveEvent(s.deps, s.active, { id: key(), version: null }, eventForm());
    const plain = await save(s, {});
    const before = await moneyState(s);
    const ref = await save(s, { tagIds: [travel.id], eventId: trip.id });
    const after = await moneyState(s);
    // One expense: one entry more than before, exactly as without labels.
    expect(after.entries).toBe(before.entries + 1);
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction') throw new Error('not a transaction');
    expect(detail.tags.map((t) => t.name)).toEqual(['Travel']);
    expect(detail.event?.name).toBe('Summer trip');
    // Links saved with the record do not make it Edited.
    expect(detail.edited).toBe(false);
    const plainDetail = await entryDetail(s.active, plain);
    expect(plainDetail.type === 'transaction' && plainDetail.tags).toEqual([]);
    // The editor of the saved record shows its labels.
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    expect(editor.form.tagIds).toEqual([travel.id]);
    expect(editor.form.eventId).toBe(trip.id);
  });

  it('changes tags and event as metadata: no ledger entry, no new version, shown Edited', async () => {
    const s = await setup();
    const travel = await createTag(s.deps, s.active, 'Travel');
    const work = await createTag(s.deps, s.active, 'Work');
    const trip = await saveEvent(s.deps, s.active, { id: key(), version: null }, eventForm());
    const ref = await save(s, {});
    const before = await moneyState(s);
    await edit(s, ref, { tagIds: [travel.id, work.id], eventId: trip.id });
    expect(await moneyState(s)).toEqual(before);
    const t = await s.active.session.transactions.get(ref.id);
    expect(t?.version).toBe(0);
    const detail = await entryDetail(s.active, ref);
    expect(detail.edited).toBe(true);
    expect(await labelsOfTransaction(s.active, ref.id)).toEqual({
      tagIds: [travel.id, work.id].sort(),
      eventId: trip.id,
    });
    // A repeated save changes nothing; removing a tag and the event leaves tombstones.
    expect(
      await setTransactionLabels(s.deps, s.active, ref.id, { tagIds: [travel.id, work.id] }),
    ).toBe(false);
    await edit(s, ref, { tagIds: [work.id], eventId: '' });
    expect(await labelsOfTransaction(s.active, ref.id)).toEqual({
      tagIds: [work.id],
      eventId: null,
    });
    expect(await moneyState(s)).toEqual(before);
  });

  it('copies tags and event to a duplicate, and refuses them on a transfer fee (D3)', async () => {
    const s = await setup();
    const travel = await createTag(s.deps, s.active, 'Travel');
    const trip = await saveEvent(s.deps, s.active, { id: key(), version: null }, eventForm());
    const ref = await save(s, { tagIds: [travel.id], eventId: trip.id });
    const copy = await openTransactionEditor(s.deps, s.active, { action: 'duplicate', ref });
    expect(copy.form.tagIds).toEqual([travel.id]);
    expect(copy.form.eventId).toBe(trip.id);
    const transfer = await save(s, {
      type: 'transfer',
      destinationWalletId: s.cash.id,
      walletId: s.cash.id,
      categoryId: '',
      fee: '1',
    }).catch(() => null);
    // A transfer to the same wallet is refused by S04; make a real one to a second SAR wallet.
    expect(transfer).toBeNull();
    const savings = await createWallet(
      s.deps,
      s.active,
      { name: 'Savings', type: 'bank', currency: 'SAR', openingBalance: '0' },
      key(),
    );
    const moved = await save(s, {
      type: 'transfer',
      destinationWalletId: savings.id,
      categoryId: '',
      fee: '1',
      tagIds: [travel.id],
    });
    const found = await s.active.session.transactions.getTransfer(moved.id);
    const fee = found?.fee;
    if (!fee) throw new Error('no fee');
    expect(await labelsOfTransaction(s.active, fee.id)).toEqual({ tagIds: [], eventId: null });
    await expect(
      setTransactionLabels(s.deps, s.active, fee.id, { tagIds: [travel.id] }),
    ).rejects.toMatchObject({ problem: 'notLabelable' });
  });

  it('lists events covering the date first, and never picks one (D11)', async () => {
    const s = await setup();
    const past = await saveEvent(
      s.deps,
      s.active,
      { id: key(), version: null },
      eventForm({
        name: 'Old',
        startDate: '2026-01-01',
        endDate: '2026-01-05',
      }),
    );
    const now = await saveEvent(
      s.deps,
      s.active,
      { id: key(), version: null },
      eventForm({
        name: 'Now',
        startDate: '2026-11-03',
        endDate: '',
      }),
    );
    const choices = await eventChoices(s.active, '2026-11-04');
    expect(choices.map((c) => [c.event.id, c.covers])).toEqual([
      [now.id, true],
      [past.id, false],
    ]);
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    expect(editor.events?.[0]?.id).toBe(now.id);
    expect(editor.form.eventId).toBe('');
  });
});

describe('EP-039: filters and figures', () => {
  async function tripWithSpending() {
    const s = await setup();
    const travel = await createTag(s.deps, s.active, 'Travel');
    const trip = await saveEvent(
      s.deps,
      s.active,
      { id: key(), version: null },
      eventForm({ budget: '100', budgetCurrency: 'SAR' }),
    );
    const hotel = await save(s, { amount: '60', tagIds: [travel.id], eventId: trip.id });
    const taxi = await save(s, {
      amount: '15',
      categoryId: s.transport,
      tagIds: [travel.id],
      eventId: trip.id,
    });
    const abroad = await save(s, { amount: '7', walletId: s.usd.id, eventId: trip.id });
    const other = await save(s, { amount: '5' });
    // 10.00 comes back on the hotel.
    await s.active.session.refunds.record(
      {
        refundId: key(),
        walletId: s.cash.id,
        originalTransactionId: hotel.id,
        categoryId: null,
        amountMinor: 1000,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        occurredAt: '2026-11-04T10:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
      key(),
    );
    return { s, travel, trip, hotel, taxi, abroad, other };
  }

  it('filters S03 by tag and event, with a refund following its original', async () => {
    const { s, travel, trip, hotel, taxi, abroad } = await tripWithSpending();
    const byTag = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse({ tagIds: [travel.id] }),
    );
    const tagged = byTag.rows.map((r) => r.record.type);
    expect(tagged.sort()).toEqual(['refund', 'transaction', 'transaction']);
    expect(
      byTag.rows
        .filter((r) => r.record.type === 'transaction')
        .map((r) => r.ref.id)
        .sort(),
    ).toEqual([hotel.id, taxi.id].sort());
    const byEvent = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse({ eventIds: [trip.id] }),
    );
    expect(byEvent.rows.filter((r) => r.record.type === 'transaction')).toHaveLength(3);
    expect(byEvent.rows.some((r) => r.ref.id === abroad.id)).toBe(true);
  });

  it('names the event on S03 rows, a refund taking its original event (PR B)', async () => {
    const { s, trip, hotel, other } = await tripWithSpending();
    const all = await transactionHistory(s.active, HistoryFilterSchema.parse({}));
    const nameOf = (id: string) => all.rows.find((r) => r.ref.id === id)?.eventName;
    expect(nameOf(hotel.id)).toBe(trip.name);
    expect(nameOf(other.id)).toBeUndefined();
    const refund = all.rows.find((r) => r.record.type === 'refund');
    expect(refund?.eventName).toBe(trip.name);
  });

  it('works out event spending net of refunds, per currency, with budget use (D6)', async () => {
    const { s, trip } = await tripWithSpending();
    const detail = await eventDetail(s.deps, s.active, trip.id);
    expect(detail?.summary.currencies).toEqual([
      expect.objectContaining({
        currency: 'SAR',
        grossMinor: 7500,
        refundsMinor: 1000,
        netMinor: 6500,
      }),
      expect.objectContaining({ currency: 'USD', grossMinor: 700, refundsMinor: 0, netMinor: 700 }),
    ]);
    expect(detail?.summary.budget).toEqual({
      currency: 'SAR',
      limitMinor: 10000,
      spentMinor: 6500,
      leftMinor: 3500,
      utilizationBp: 6500,
    });
    expect(detail?.transactions).toHaveLength(3);
    const list = await eventList(s.deps, s.active);
    expect(list.active.map((r) => r.event.id)).toEqual([trip.id]);
    expect(list.active[0]?.timing).toBe('current');
  });

  it('narrows S10 to a tag without changing the unfiltered totals (INV-D6)', async () => {
    const { s, travel } = await tripWithSpending();
    const query = {
      range: { kind: 'thisMonth' as const },
      currency: 'SAR' as const,
      walletIds: [],
      categoryIds: [],
      unit: 'day' as const,
    };
    const all = await statisticsView(s.deps, s.active, query);
    const tagged = await statisticsView(s.deps, s.active, { ...query, tagIds: [travel.id] });
    // Hotel 60 + taxi 15 - refund 10; the untagged 5.00 is left out.
    expect(tagged.stats?.expenseMinor).toBe(6500);
    expect(all.stats?.expenseMinor).toBe(6500 + 500);
  });
});

describe('EP-039: tag and event management', () => {
  it('renames, refuses a name in use and deletes a tag with its links', async () => {
    const s = await setup();
    const travel = await createTag(s.deps, s.active, 'Travel');
    const again = await createTag(s.deps, s.active, ' travel ');
    expect(again.id).toBe(travel.id);
    const work = await createTag(s.deps, s.active, 'Work');
    const ref = await save(s, { tagIds: [travel.id, work.id] });
    await save(s, { tagIds: [travel.id], amount: '3' });
    expect((await tagList(s.active)).map((r) => [r.tag.name, r.transactionCount])).toEqual([
      ['Travel', 2],
      ['Work', 1],
    ]);
    const issue = await renameTag(s.deps, s.active, work.id, 'TRAVEL', 0).catch(tagIssueOf);
    expect(issue).toBe('nameInUse');
    await expect(createTag(s.deps, s.active, ' ')).rejects.toMatchObject({ issue: 'name' });
    const renamed = await renameTag(s.deps, s.active, travel.id, 'Trips', 0);
    expect(renamed.id).toBe(travel.id);
    const before = await moneyState(s);
    await deleteTag(s.deps, s.active, travel.id, renamed.version);
    expect(await moneyState(s)).toEqual(before);
    expect(await labelsOfTransaction(s.active, ref.id)).toEqual({
      tagIds: [work.id],
      eventId: null,
    });
    expect((await s.active.session.transactions.get(ref.id))?.version).toBe(0);
  });

  it('deletes an event with its links and participants, changing no transaction', async () => {
    const s = await setup();
    const friend = await s.active.session.people.create(key(), {
      name: 'Friend',
      phone: null,
      note: null,
      groupKey: null,
      customGroup: null,
    });
    const trip = await saveEvent(
      s.deps,
      s.active,
      { id: key(), version: null },
      eventForm({ participantIds: [friend.id] }),
    );
    expect((await eventDetail(s.deps, s.active, trip.id))?.participants.map((p) => p.id)).toEqual([
      friend.id,
    ]);
    const ref = await save(s, { eventId: trip.id });
    const before = await moneyState(s);
    await deleteEvent(s.deps, s.active, trip.id, trip.version);
    expect(await moneyState(s)).toEqual(before);
    expect(await eventDetail(s.deps, s.active, trip.id)).toBeNull();
    expect((await labelsOfTransaction(s.active, ref.id)).eventId).toBeNull();
    expect(await s.active.session.people.get(friend.id)).not.toBeNull();
  });

  it('refuses an event form that ends before it starts or has a budget with no currency', async () => {
    const s = await setup();
    const target = { id: key(), version: null };
    await expect(
      saveEvent(s.deps, s.active, target, eventForm({ endDate: '2026-10-01' })),
    ).rejects.toMatchObject({ issue: 'endDate' });
    await expect(
      saveEvent(s.deps, s.active, target, eventForm({ budget: '10' })),
    ).rejects.toMatchObject({ issue: 'budgetCurrency' });
    expect(await s.active.session.events.list()).toEqual([]);
  });
});

describe('EP-039: CSV and backups (D7, format 5)', () => {
  it('writes and reads the tags cell, escaping ; and \\', () => {
    const text = tagsToText(['Trip; 2026', 'a\\b', 'سفر']);
    expect(text).toBe('Trip\\; 2026; a\\\\b; سفر');
    expect(tagsFromText(text)).toEqual(['Trip; 2026', 'a\\b', 'سفر']);
    expect(tagsFromText('')).toEqual([]);
    expect(tagsFromText('x\\')).toBeNull();
  });

  it('round trips tags and events into an empty profile, creating them by name', async () => {
    const a = await setup();
    const travel = await createTag(a.deps, a.active, 'Travel; abroad');
    const food = await createTag(a.deps, a.active, 'Food');
    const trip = await saveEvent(a.deps, a.active, { id: key(), version: null }, eventForm());
    await save(a, { amount: '12', tagIds: [travel.id, food.id], eventId: trip.id });
    await save(a, { amount: '3' });
    const file = await exportCsv(a.deps, a.active);
    expect(file.text).toContain('Food; Travel\\; abroad');
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x390000);
    const plan = await planImport(b.active, file.text);
    expect(plan.lines.filter((l) => l.outcome.kind === 'error')).toEqual([]);
    expect(plan.newTags).toEqual(['Food', 'Travel; abroad']);
    expect(plan.newEvents).toEqual([
      { name: 'Summer trip', startDate: '2026-11-04', endDate: null },
    ]);
    expect((await applyImport(b.deps, b.active, plan)).failed).toEqual([]);
    const tags = await b.active.session.tags.list();
    expect(tags.map((t) => t.name)).toEqual(['Food', 'Travel; abroad']);
    const events = await b.active.session.events.list();
    expect(events.map((e) => e.name)).toEqual(['Summer trip']);
    const page = await b.active.session.transactions.listByOccurred({});
    const twelve = page.items.find((t) => t.amountMinor === 1200)!;
    expect(await labelsOfTransaction(b.active, twelve.id)).toEqual({
      tagIds: tags.map((t) => t.id).sort(),
      eventId: events[0]?.id,
    });
    // An imported record's links were saved with it: it is not Edited.
    expect((await entryDetail(b.active, { type: 'transaction', id: twelve.id })).edited).toBe(
      false,
    );
    // The second export equals the first in its tags and event cells.
    const back = await exportCsv(b.deps, b.active);
    expect(back.text).toContain('Food; Travel\\; abroad');
    expect(back.text).toContain('Summer trip');
  });

  it('restores tags, events and links from a backup, and an older backup with none', async () => {
    const a = await setup();
    const travel = await createTag(a.deps, a.active, 'Travel');
    const trip = await saveEvent(a.deps, a.active, { id: key(), version: null }, eventForm());
    const ref = await save(a, { tagIds: [travel.id], eventId: trip.id });
    const opened = await openBackup(
      bytesSource((await createBackup(a.deps, a.active, PASS, crypto)).parts),
      PASS,
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x391000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    expect((await restored.session.tags.list()).map((t) => t.id)).toEqual([travel.id]);
    expect(await labelsOfTransaction(restored, ref.id)).toEqual({
      tagIds: [travel.id],
      eventId: trip.id,
    });

    const snapshot = await a.active.session.snapshot();
    const records: Record<string, unknown> = { ...snapshot.records };
    const versions: Record<string, number> = { ...KNOWN_SCHEMA_VERSIONS };
    for (const table of ['tags', 'events']) {
      delete records[table];
      delete versions[table];
    }
    const text = await sealBackup(
      {
        profileId: a.active.session.profileId,
        snapshot: { ...snapshot, records: records as never },
        attachments: [],
      },
      PASS,
      crypto,
      { format: 2, tableVersions: versions, createdAt: '2026-11-30T09:00:00.000Z' },
    );
    const c = await onboardedProfile('SAR', 'Asia/Riyadh', 0x392000);
    await resetData(c.deps, c.active);
    const older = await restoreBackup(c.deps, null, await openBackup(text, PASS));
    expect(await older.session.tags.list()).toEqual([]);
    expect(await older.session.events.list()).toEqual([]);
    expect((await walletOverview(older)).active).toHaveLength(2);
  });
});
