// Batch 14 PR 14-5: S25 Events & Trips (EP-061) and S26 price analytics (EP-062), against SQLite.
// Both are read only. S25's figures are each event's own S29 figures added up, and its spending by
// person adds up to the net (F-10.04). S26 compares only within one product, currency and
// comparable unit (ADR-053), and lists the lowest price at each merchant.
import type { ReceiptLine, Uuid } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  confirmReceipt,
  createWallet,
  eventDetail,
  eventsDashboard,
  openRefundEditor,
  openTransactionEditor,
  priceDashboard,
  saveEvent,
  saveMerchant,
  savePerson,
  saveProduct,
  saveReceiptDraft,
  saveRefund,
  saveTransaction,
  transactionHistory,
  type EntryRef,
  type EventForm,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x145000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 0x146000); // 2026-11-04, Riyadh
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '5000' },
    key(),
  );
  const usd = await createWallet(
    deps,
    active,
    { name: 'Dollars', type: 'cash', currency: 'USD', openingBalance: '500' },
    key(),
  );
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (seed: string) =>
    editor.categories.expense.find((o) => o.category.seedKey === seed)!.category.id;
  const person = (name: string) =>
    savePerson(
      deps,
      active,
      { id: key(), version: null },
      { name, phone: '', note: '', group: 'family', customGroup: '' },
    );
  return {
    ...ctx,
    cash,
    usd,
    dining: seeded('dining'),
    transport: seeded('transport'),
    groceries: seeded('groceries'),
    ali: await person('Ali'),
    sara: await person('Sara'),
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

const eventForm = (changes: Partial<EventForm>): EventForm => ({
  name: 'Trip',
  startDate: '2026-11-01',
  endDate: '2026-11-10',
  note: '',
  budget: '',
  budgetCurrency: '',
  participantIds: [],
  ...changes,
});

describe('S25: Events & Trips (EP-061)', () => {
  it('adds up each event as S29 does, splits it by person, and drills down to the same records', async () => {
    const s = await setup();
    const trip = await saveEvent(
      s.deps,
      s.active,
      { id: key(), version: null },
      eventForm({ name: 'Trip', budget: '500', budgetCurrency: 'SAR' }),
    );
    const wedding = await saveEvent(
      s.deps,
      s.active,
      { id: key(), version: null },
      eventForm({ name: 'Wedding', startDate: '2026-10-01', endDate: '2026-10-02' }),
    );
    const dinner = await save(s, {
      amount: '300',
      eventId: trip.id,
      localDateTime: '2026-11-02T19:00',
      forShares: {
        mode: 'percent',
        lines: [
          { personId: s.ali.id, share: '50' },
          { personId: s.sara.id, share: '50' },
        ],
      },
    });
    await save(s, {
      amount: '100',
      categoryId: s.transport,
      eventId: trip.id,
      localDateTime: '2026-11-03T09:00',
    });
    await save(s, {
      amount: '200',
      eventId: wedding.id,
      localDateTime: '2026-10-01T20:00',
    });
    // A USD expense in the trip stays in its own currency.
    await save(s, { amount: '40', walletId: s.usd.id, eventId: trip.id });
    const refundEditor = await openRefundEditor(s.deps, s.active, {
      action: 'create',
      originalId: dinner.id,
    });
    await saveRefund(s.deps, s.active, refundEditor, { ...refundEditor.form, amount: '50' }, key());

    const view = (await eventsDashboard(s.deps, s.active, {
      range: { kind: 'allTime' },
      currency: null,
    }))!;
    expect(view.currencies).toEqual(['SAR', 'USD']);
    expect(view.currency).toBe('SAR');
    expect(view.rows.map((r) => r.event.name)).toEqual(['Trip', 'Wedding']);
    expect(view.total).toEqual({ grossMinor: 60000, refundsMinor: 5000, netMinor: 55000 });
    const [tripRow, weddingRow] = view.rows;
    expect(tripRow!.flow).toEqual({ grossMinor: 40000, refundsMinor: 5000, netMinor: 35000 });
    expect(tripRow!.budget).toEqual({
      currency: 'SAR',
      limitMinor: 50000,
      spentMinor: 35000,
      leftMinor: 15000,
      utilizationBp: 7000,
    });
    expect(weddingRow!.budget).toBeNull();
    expect(tripRow!.topCategories).toEqual([
      { categoryId: s.dining, netMinor: 25000, shareBp: 7142 },
      { categoryId: s.transport, netMinor: 10000, shareBp: 2857 },
    ]);
    // Each row is the event's own S29 figure.
    for (const row of view.rows) {
      const detail = (await eventDetail(s.deps, s.active, row.event.id))!;
      const sar = detail.summary.currencies.find((c) => c.currency === 'SAR')!;
      expect(row.flow.netMinor).toBe(sar.netMinor);
    }
    expect(view.byCategory).toEqual([
      { categoryId: s.dining, netMinor: 45000 },
      { categoryId: s.transport, netMinor: 10000 },
    ]);
    // Spending by person (F-10.04): rows, Not attributed and Unallocated add up to the net.
    const byPerson = view.byPerson!;
    expect(byPerson.rows.map((r) => [r.name, r.figures.netMinor])).toEqual([
      ['Ali', 12500],
      ['Sara', 12500],
    ]);
    expect(byPerson.notAttributed.netMinor).toBe(30000);
    const parts =
      byPerson.rows.reduce((sum, r) => sum + r.figures.netMinor, 0) +
      byPerson.notAttributed.netMinor +
      byPerson.unallocated.netMinor;
    expect(parts).toBe(view.total.netMinor);
    // The drill-down lists exactly the records counted: expenses less refunds equals the net.
    const history = await transactionHistory(s.active, view.drill, null, 100);
    const signed = history.items.reduce((sum, i) => {
      if (i.type === 'refund')
        return i.refund.status === 'posted' ? sum - i.refund.amountMinor : sum;
      if (i.type !== 'transaction' || i.transaction.status !== 'posted') return sum;
      return i.transaction.kind === 'expense' ? sum + i.transaction.amountMinor : sum;
    }, 0);
    expect(signed).toBe(view.total.netMinor);

    // USD is its own view; no budget there, as the budget is in SAR.
    const usd = (await eventsDashboard(s.deps, s.active, {
      range: { kind: 'allTime' },
      currency: 'USD',
    }))!;
    expect(usd.total.netMinor).toBe(4000);
    expect(usd.rows.find((r) => r.event.id === trip.id)!.budget).toBeNull();

    // A period keeps the events whose dates meet it.
    const october = (await eventsDashboard(s.deps, s.active, {
      range: { kind: 'custom', period: { from: '2026-10-01', to: '2026-10-31' } },
      currency: null,
    }))!;
    expect(october.rows.map((r) => r.event.name)).toEqual(['Wedding']);
    expect(october.total.netMinor).toBe(20000);
    const lastYear = (await eventsDashboard(s.deps, s.active, {
      range: { kind: 'lastYear' },
      currency: null,
    }))!;
    expect(lastYear.rows).toEqual([]);
    expect(lastYear.total.netMinor).toBe(0);
  });

  it('is null without events, and shows no person split without shares', async () => {
    const s = await setup();
    expect(
      await eventsDashboard(s.deps, s.active, { range: { kind: 'allTime' }, currency: null }),
    ).toBeNull();
    const trip = await saveEvent(s.deps, s.active, { id: key(), version: null }, eventForm({}));
    await save(s, { amount: '20', eventId: trip.id });
    const view = (await eventsDashboard(s.deps, s.active, {
      range: { kind: 'allTime' },
      currency: 'EUR',
    }))!;
    // An unknown currency falls back to one the events use.
    expect(view.currency).toBe('SAR');
    expect(view.byPerson).toBeNull();
    expect(view.total.netMinor).toBe(2000);
  });
});

const item = (totalMinor: number, more: Partial<Extract<ReceiptLine, { kind: 'item' }>>) =>
  ({
    kind: 'item',
    description: 'Rice',
    quantity: '1',
    unit: null,
    unitPriceMinor: totalMinor,
    totalMinor,
    discountMinor: 0,
    taxMinor: 0,
    taxable: true,
    categoryId: null,
    note: null,
    ...more,
  }) as ReceiptLine;

async function receipt(
  s: Setup,
  line: ReceiptLine,
  merchant: { id: Uuid; name: string } | null,
  date: string,
) {
  const total = line.kind === 'item' ? line.totalMinor : 0;
  const ref = await save(s, {
    amount: (total / 100).toFixed(2),
    categoryId: s.groceries,
    localDateTime: `${date}T10:00`,
  });
  const id = key();
  const draft = await saveReceiptDraft(
    s.active,
    id,
    ref.id,
    {
      merchantName: merchant?.name ?? null,
      ...(merchant === null ? {} : { merchantId: merchant.id }),
      receiptDate: null,
      invoiceNumber: null,
      pricesIncludeTax: true,
      lines: [{ ...line, categoryId: s.groceries }],
    },
    null,
  );
  await confirmReceipt(s.deps, s.active, id, draft.version, key());
}

describe('S26: price analytics (EP-062)', () => {
  it('compares within a product, currency and unit, with the lowest price at each merchant', async () => {
    const s = await setup();
    expect(await priceDashboard(s.deps, s.active, { currency: null })).toBeNull();
    const shopA = await saveMerchant(s.deps, s.active, null, {
      name: 'Corner Market',
      note: '',
      rating: '',
    });
    const shopB = await saveMerchant(s.deps, s.active, null, {
      name: 'Big Store',
      note: '',
      rating: '',
    });
    const rice = await saveProduct(s.deps, s.active, null, {
      name: 'Rice',
      brand: '',
      defaultUnit: 'kg',
    });
    const p = { productId: rice.id };
    // A: 2 kg for 20.00 (10.00 a kg), then 500 g for 6.00 (12.00 a kg). B: 1 kg for 9.00.
    await receipt(s, item(2000, { ...p, quantity: '2', unit: 'kg' }), shopA, '2026-10-05');
    await receipt(s, item(900, { ...p, quantity: '1', unit: 'kg' }), shopB, '2026-10-20');
    await receipt(s, item(600, { ...p, quantity: '500', unit: 'g' }), shopA, '2026-11-01');
    // A bag counted in pieces is not comparable with kilograms: its own group.
    await receipt(s, item(1500, { ...p, quantity: '1', unit: 'piece' }), null, '2026-11-02');

    const view = (await priceDashboard(s.deps, s.active, { currency: null }))!;
    expect(view.currencies).toEqual(['SAR']);
    expect(view.elsewhere).toBe(0);
    expect(view.rows.map((r) => [r.product.name, r.group.group, r.group.displayUnit])).toEqual([
      ['Rice', 'count', 'piece'],
      ['Rice', 'mass', 'kg'],
    ]);
    const mass = view.rows[1]!;
    expect(mass.group.points.map((x) => x.perUnitMinor)).toEqual([1000, 900, 1200]);
    expect(mass.group.lowest.perUnitMinor).toBe(900);
    expect(mass.group.latest.perUnitMinor).toBe(1200);
    expect(
      mass.merchants.map((m) => [
        m.merchantName,
        m.lowest.perUnitMinor,
        m.latest.perUnitMinor,
        m.count,
      ]),
    ).toEqual([
      ['Big Store', 900, 900, 1],
      ['Corner Market', 1000, 1200, 2],
    ]);
    // The purchase with no merchant groups apart, with no name.
    expect(view.rows[0]!.merchants.map((m) => [m.merchantId, m.merchantName])).toEqual([
      [null, null],
    ]);
  });
});
