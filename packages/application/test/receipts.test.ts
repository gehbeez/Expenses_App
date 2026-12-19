// EP-017 PR A: purchases paid from several wallets and receipts (ADR-022, ADR-052 revision 2),
// against SQLite. A receipt posts nothing; a purchase posts one entry per payment, once.
import { randomBytes } from 'node:crypto';
import type { Receipt, ReceiptLine, Uuid } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  ReceiptError,
  TransactionError,
  attributionOfTransaction,
  bytesSource,
  cardOfTransaction,
  confirmReceipt,
  createBackup,
  createTag,
  createWallet,
  deleteReceipt,
  exportCsv,
  labelsOfTransaction,
  openBackup,
  openTransactionEditor,
  purchaseSummary,
  receiptView,
  recordPurchase,
  resetData,
  restoreBackup,
  saveCard,
  savePerson,
  saveReceiptDraft,
  sharesPerPayment,
  voidPurchase,
  walletOverview,
  type PurchaseInput,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x170000;
const key = () => uuid(n++);

async function setup(seed = 0x171000) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', seed);
  const { deps, active } = ctx;
  const wallet = (name: string, type: 'cash' | 'bank' | 'credit', opening: string) =>
    createWallet(deps, active, { name, type, currency: 'SAR', openingBalance: opening }, key());
  const cash = await wallet('Cash', 'cash', '1000');
  const bank = await wallet('Bank', 'bank', '5000');
  const visa = await wallet('Visa', 'credit', '0');
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (seedKey: string) =>
    editor.categories.expense.find((o) => o.category.seedKey === seedKey)!.category.id;
  return {
    ...ctx,
    cash,
    bank,
    visa,
    groceries: seeded('groceries'),
    household: seeded('shopping'),
    dining: seeded('dining'),
  };
}
type Setup = Awaited<ReturnType<typeof setup>>;

function purchase(s: Setup, changes: Partial<PurchaseInput> = {}): PurchaseInput {
  return {
    groupId: key(),
    categoryId: s.groceries,
    payments: [
      { transactionId: key(), walletId: s.cash.id, amountMinor: 6000 },
      { transactionId: key(), walletId: s.bank.id, amountMinor: 4000 },
    ],
    note: 'Weekly shop',
    priority: null,
    affectsBalance: true,
    inReports: true,
    occurredAt: '2026-11-04T09:00:00.000Z',
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: '2026-11-04',
    ...changes,
  };
}

async function money(s: Setup) {
  const overview = await walletOverview(s.active);
  const snapshot = await s.active.session.snapshot();
  return {
    balances: Object.fromEntries(overview.active.map((w) => [w.wallet.name, w.balanceMinor])),
    entries: snapshot.entries.length,
  };
}

const item = (
  description: string,
  totalMinor: number,
  categoryId: Uuid | null,
  more: Partial<Extract<ReceiptLine, { kind: 'item' }>> = {},
): ReceiptLine => ({
  kind: 'item',
  description,
  quantity: '1',
  unit: null,
  unitPriceMinor: totalMinor,
  totalMinor,
  discountMinor: 0,
  taxMinor: 0,
  taxable: true,
  categoryId,
  note: null,
  ...more,
});

const receiptInput = (lines: ReceiptLine[], more: Partial<Receipt> = {}) => ({
  merchantName: 'Corner Market',
  receiptDate: '2026-11-04',
  invoiceNumber: null,
  pricesIncludeTax: true,
  lines,
  ...more,
});

describe('a purchase paid from several wallets (D8, D10)', () => {
  it('posts one entry per payment, once, and a retry records nothing more', async () => {
    const s = await setup();
    const before = await money(s);
    const input = purchase(s);
    const k = key();
    const saved = await recordPurchase(s.deps, s.active, input, k);
    const after = await money(s);
    expect(after.entries - before.entries).toBe(2);
    expect(after.balances['Cash']).toBe(before.balances['Cash']! - 6000);
    expect(after.balances['Bank']).toBe(before.balances['Bank']! - 4000);
    expect(saved.payments.every((p) => p.unsaved === undefined)).toBe(true);

    await recordPurchase(s.deps, s.active, input, k);
    expect(await money(s)).toEqual(after);
    // The same key with another purchase is refused, with nothing written (EP-115, F3).
    await expect(recordPurchase(s.deps, s.active, purchase(s), k)).rejects.toThrow(
      /idempotency key reused/,
    );
    expect(await money(s)).toEqual(after);
  });

  it('refuses the whole purchase when one payment cannot post, writing nothing', async () => {
    const s = await setup();
    const before = await money(s);
    const sameWallet = purchase(s, {
      payments: [
        { transactionId: key(), walletId: s.cash.id, amountMinor: 100 },
        { transactionId: key(), walletId: s.cash.id, amountMinor: 200 },
      ],
    });
    await expect(recordPurchase(s.deps, s.active, sameWallet, key())).rejects.toThrow(
      /group:sameWallet/,
    );
    expect(await money(s)).toEqual(before);
    expect(await s.active.session.transactions.getGroup(sameWallet.groupId)).toBeNull();
  });

  it('spreads purchase links over its payments and keeps each card on its own payment', async () => {
    const s = await setup();
    const ali = await savePerson(
      s.deps,
      s.active,
      { id: key(), version: null },
      {
        name: 'Ali',
        phone: '',
        note: '',
        group: 'family',
        customGroup: '',
      },
    );
    const sara = await savePerson(
      s.deps,
      s.active,
      { id: key(), version: null },
      {
        name: 'Sara',
        phone: '',
        note: '',
        group: 'family',
        customGroup: '',
      },
    );
    const tag = await createTag(s.deps, s.active, 'Monthly');
    const visaCard = await saveCard(s.deps, s.active, key(), null, {
      walletId: s.visa.id,
      kind: 'credit',
      nickname: 'Visa',
      network: 'visa',
      last4: '4242',
      expiryMonth: null,
      expiryYear: null,
    });
    const input = purchase(s, {
      payments: [
        { transactionId: key(), walletId: s.cash.id, amountMinor: 3333 },
        { transactionId: key(), walletId: s.visa.id, amountMinor: 6667, cardId: visaCard.id },
      ],
      tagIds: [tag.id],
      shares: [
        { personId: ali.id, shareBp: null, shareMinor: 7000 },
        { personId: sara.id, shareBp: null, shareMinor: 3000 },
      ],
    });
    await recordPurchase(s.deps, s.active, input, key());
    const [first, second] = input.payments;
    expect(await cardOfTransaction(s.active, first!.transactionId)).toBeNull();
    expect(await cardOfTransaction(s.active, second!.transactionId)).toBe(visaCard.id);
    for (const p of input.payments) {
      expect((await labelsOfTransaction(s.active, p.transactionId)).tagIds).toEqual([tag.id]);
    }
    // Each person's total over the purchase equals their share; each payment's shares add up to it.
    const perPerson = new Map<Uuid, number>();
    for (const p of input.payments) {
      const shares = (await attributionOfTransaction(s.active, p.transactionId))!.shares;
      expect(shares.reduce((sum, x) => sum + (x.shareMinor ?? 0), 0)).toBe(p.amountMinor);
      for (const x of shares)
        perPerson.set(x.personId, (perPerson.get(x.personId) ?? 0) + x.shareMinor!);
    }
    expect(perPerson.get(ali.id)).toBe(7000);
    expect(perPerson.get(sara.id)).toBe(3000);
  });

  it('keeps percentage shares as they are on each payment', () => {
    const shares = [{ personId: 'a', shareBp: 2500, shareMinor: null }];
    expect(sharesPerPayment(shares, [100, 200])).toEqual([shares, shares]);
  });

  it('refuses "for" shares that do not add up to the purchase, posting nothing', async () => {
    const s = await setup();
    const before = await money(s);
    const p = await savePerson(
      s.deps,
      s.active,
      { id: key(), version: null },
      {
        name: 'Ali',
        phone: '',
        note: '',
        group: 'family',
        customGroup: '',
      },
    );
    await expect(
      recordPurchase(
        s.deps,
        s.active,
        purchase(s, { shares: [{ personId: p.id, shareBp: null, shareMinor: 9999 }] }),
        key(),
      ),
    ).rejects.toBeInstanceOf(ReceiptError);
    expect(await money(s)).toEqual(before);
  });

  it('adds up original, refunded and net, and blocks voiding while a payment has a refund', async () => {
    const s = await setup();
    const input = purchase(s);
    await recordPurchase(s.deps, s.active, input, key());
    await s.active.session.refunds.record(
      {
        refundId: key(),
        walletId: s.bank.id,
        amountMinor: 1500,
        originalTransactionId: input.payments[1]!.transactionId,
        categoryId: null,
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
    const summary = await purchaseSummary(s.active, input.groupId);
    expect([summary.originalMinor, summary.refundedMinor, summary.netMinor]).toEqual([
      10000, 1500, 8500,
    ]);
    const refundedOf = (id: Uuid) =>
      summary.payments.find((p) => p.transaction.id === id)?.refundedMinor;
    expect(refundedOf(input.payments[0]!.transactionId)).toBe(0);
    expect(refundedOf(input.payments[1]!.transactionId)).toBe(1500);
    const before = await money(s);
    await expect(voidPurchase(s.active, input.groupId, 0, key())).rejects.toBeInstanceOf(
      TransactionError,
    );
    expect(await money(s)).toEqual(before);
  });

  it('"Delete whole purchase" voids every payment and gives the money back', async () => {
    const s = await setup();
    const before = await money(s);
    const input = purchase(s);
    await recordPurchase(s.deps, s.active, input, key());
    await voidPurchase(s.active, input.groupId, 0, key());
    const after = await money(s);
    expect(after.balances).toEqual(before.balances);
    const group = await s.active.session.transactions.getGroup(input.groupId);
    expect(group?.group.status).toBe('void');
    expect(group?.payments.every((p) => p.status === 'void')).toBe(true);
  });
});

describe('receipts (ADR-052)', () => {
  it('a draft changes nothing; confirming sets the categories without posting', async () => {
    const s = await setup();
    const input = purchase(s, { categoryId: s.groceries });
    await recordPurchase(s.deps, s.active, input, key());
    const before = await money(s);
    const id = key();
    const lines = [
      item('Milk', 2500, s.groceries, { taxMinor: 0 }),
      item('Soap', 7000, s.household),
      // A receipt-wide discount is spread over the items by their amounts.
      {
        kind: 'discount' as const,
        description: 'Coupon',
        amountMinor: -500,
        categoryId: null,
        note: null,
      },
      {
        kind: 'rounding' as const,
        description: null,
        amountMinor: 1000,
        categoryId: s.dining,
        note: null,
      },
    ];
    const draft = await saveReceiptDraft(
      s.active,
      id,
      input.payments[0]!.transactionId,
      receiptInput(lines),
      null,
    );
    expect(draft.groupId).toBe(input.groupId);
    expect(draft.status).toBe('draft');
    // A retried save of the same draft creates one receipt.
    await saveReceiptDraft(
      s.active,
      id,
      input.payments[0]!.transactionId,
      receiptInput(lines),
      null,
    );
    expect(await s.active.session.receipts.list()).toHaveLength(1);
    expect(await money(s)).toEqual(before);

    const view = await receiptView(s.active, id);
    expect(view.problems).toEqual([]);
    expect(view.breakdown.totalMinor).toBe(10000);
    expect(view.needsReview).toBe(false);

    const k = key();
    await confirmReceipt(s.deps, s.active, id, draft.version, k);
    expect(await money(s)).toEqual(before);
    const group = (await s.active.session.transactions.getGroup(input.groupId))!;
    const totals = new Map<Uuid, number>();
    for (const p of group.payments) {
      const lines2 = p.allocations ?? [{ categoryId: p.categoryId!, amountMinor: p.amountMinor }];
      expect(lines2.reduce((sum, l) => sum + l.amountMinor, 0)).toBe(p.amountMinor);
      for (const l of lines2)
        totals.set(l.categoryId, (totals.get(l.categoryId) ?? 0) + l.amountMinor);
    }
    const expected = new Map(
      view.breakdown.categories.map((c) => [c.categoryId as Uuid, c.amountMinor]),
    );
    expect(totals).toEqual(expected);
    expect((await receiptView(s.active, id)).needsReview).toBe(false);

    // A repeated confirm changes nothing.
    const confirmed = (await s.active.session.receipts.get(id))!;
    const snapshot = await s.active.session.snapshot();
    await confirmReceipt(s.deps, s.active, id, confirmed.version, key());
    expect((await s.active.session.snapshot()).entries).toEqual(snapshot.entries);
  });

  it('refuses a receipt that does not add up, and changes nothing', async () => {
    const s = await setup();
    const input = purchase(s);
    await recordPurchase(s.deps, s.active, input, key());
    const id = key();
    const draft = await saveReceiptDraft(
      s.active,
      id,
      input.payments[1]!.transactionId,
      receiptInput([item('Milk', 9000, s.groceries), item('Mystery', 500, null)]),
      null,
    );
    const error = await confirmReceipt(s.deps, s.active, id, draft.version, key()).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ReceiptError);
    expect((error as ReceiptError).problems).toEqual(
      expect.arrayContaining(['total', 'missingCategory']),
    );
    expect((await s.active.session.receipts.get(id))?.status).toBe('draft');
  });

  it('reads Needs review when a payment changes after confirming, without changing anything', async () => {
    const s = await setup();
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    const t = await s.active.session.transactions.record(
      {
        transactionId: editor.ids.transaction,
        kind: 'expense',
        walletId: s.cash.id,
        amountMinor: 3000,
        categoryId: s.groceries,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: '2026-11-04T09:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
      key(),
    );
    const id = key();
    const draft = await saveReceiptDraft(
      s.active,
      id,
      t.id,
      receiptInput([item('Bread', 1000, s.groceries), item('Plates', 2000, s.household)]),
      null,
    );
    await confirmReceipt(s.deps, s.active, id, draft.version, key());
    expect((await receiptView(s.active, id)).needsReview).toBe(false);
    const split = (await s.active.session.transactions.get(t.id))!;
    expect(split.allocations?.map((l) => l.amountMinor)).toEqual([1000, 2000]);

    // The amount changes on S04: the receipt is kept and asks for review.
    await s.active.session.transactions.revise(
      {
        transactionId: t.id,
        kind: 'expense',
        walletId: s.cash.id,
        amountMinor: 3500,
        categoryId: s.groceries,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: '2026-11-04T09:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
      split.version,
      key(),
    );
    const view = await receiptView(s.active, id);
    expect(view.needsReview).toBe(true);
    expect(view.problems).toContain('total');
    expect(view.receipt.status).toBe('confirmed');

    // Deleting the receipt keeps the payment's categories as they are.
    await deleteReceipt(s.active, id, view.receipt.version);
    expect(await s.active.session.receipts.forSubject(t.id)).toBeNull();
    expect((await s.active.session.transactions.get(t.id))?.categoryId).toBe(s.groceries);
  });

  it('warns of a receipt with the same merchant, date and total, and never blocks it', async () => {
    const s = await setup();
    const a = purchase(s);
    const b = purchase(s);
    await recordPurchase(s.deps, s.active, a, key());
    await recordPurchase(s.deps, s.active, b, key());
    const lines = [item('Milk', 10000, s.groceries)];
    const first = key();
    const second = key();
    await saveReceiptDraft(
      s.active,
      first,
      a.payments[0]!.transactionId,
      receiptInput(lines),
      null,
    );
    await saveReceiptDraft(
      s.active,
      second,
      b.payments[0]!.transactionId,
      receiptInput(lines, { merchantName: '  corner   MARKET ' }),
      null,
    );
    expect((await receiptView(s.active, second)).duplicateReceiptIds).toEqual([first]);
  });

  it('allows one receipt per expense or purchase', async () => {
    const s = await setup();
    const input = purchase(s);
    await recordPurchase(s.deps, s.active, input, key());
    await saveReceiptDraft(
      s.active,
      key(),
      input.payments[0]!.transactionId,
      receiptInput([]),
      null,
    );
    await expect(
      saveReceiptDraft(s.active, key(), input.payments[1]!.transactionId, receiptInput([]), null),
    ).rejects.toThrow(/receipt:exists/);
  });
});

describe('backups (format 9) and CSV', () => {
  const PASS = 'correct horse battery';
  const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

  it('a backup carries purchases and receipts', async () => {
    const a = await setup();
    expect(BACKUP_FORMAT).toBeGreaterThanOrEqual(10);
    const input = purchase(a);
    await recordPurchase(a.deps, a.active, input, key());
    const receiptId = key();
    await saveReceiptDraft(
      a.active,
      receiptId,
      input.payments[0]!.transactionId,
      receiptInput([item('Milk', 10000, a.groceries)]),
      null,
    );
    const opened = await openBackup(
      bytesSource((await createBackup(a.deps, a.active, PASS, crypto)).parts),
      PASS,
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x179000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    const group = await restored.session.transactions.getGroup(input.groupId);
    expect(group?.payments).toHaveLength(2);
    expect((await restored.session.receipts.get(receiptId))?.groupId).toBe(input.groupId);
    expect((await walletOverview(restored)).active.map((w) => w.balanceMinor)).toEqual(
      (await walletOverview(a.active)).active.map((w) => w.balanceMinor),
    );
  });

  it('CSV names the purchase of each payment and leaves receipts out', async () => {
    const s = await setup();
    const input = purchase(s);
    await recordPurchase(s.deps, s.active, input, key());
    await saveReceiptDraft(
      s.active,
      key(),
      input.payments[0]!.transactionId,
      receiptInput([item('Very unusual item name', 10000, s.groceries)]),
      null,
    );
    const file = await exportCsv(s.deps, s.active);
    expect(file.text.split('\n')[0]).toContain('group_id');
    expect(file.text.split(input.groupId).length - 1).toBe(2);
    expect(file.text).not.toContain('Very unusual item name');
  });
});
