// EP-045 PR A (ADR-053): merchants, products and prices, against SQLite. A merchant reaches a
// record only through an `atMerchant` link and a product through a receipt item: nothing here
// posts, and every figure is worked out on read.
import { randomBytes } from 'node:crypto';
import { HistoryFilterSchema, type ReceiptLine, type Uuid } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  MerchantLinkError,
  applyImport,
  bytesSource,
  confirmReceipt,
  createBackup,
  createMerchantNamed,
  createWallet,
  deleteMerchant,
  deleteProduct,
  entryDetail,
  exportCsv,
  merchantDetail,
  merchantFilter,
  merchantIssueOf,
  merchantList,
  merchantOfTransaction,
  openBackup,
  openRefundEditor,
  openTransactionEditor,
  planImport,
  productDetail,
  productList,
  resetData,
  restoreBackup,
  saveMerchant,
  saveProduct,
  saveReceiptDraft,
  saveRefund,
  saveTransaction,
  setTransactionMerchant,
  transactionHistory,
  voidEntry,
  walletOverview,
  type EntryRef,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

const PASS = 'correct horse battery';
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

let n = 0x450000;
const key = () => uuid(n++);

async function setup(firstId = 0x451000) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId); // 2026-11-04, Riyadh
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const seeded = (kind: 'expense' | 'income', seed: string) =>
    editor.categories[kind].find((o) => o.category.seedKey === seed)!.category.id;
  return {
    ...ctx,
    cash,
    groceries: seeded('expense', 'groceries'),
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
    { ...editor.form, walletId: s.cash.id, categoryId: s.groceries, amount: '10', ...changes },
    key(),
  );
}

async function edit(s: Setup, ref: EntryRef, changes: Partial<TransactionForm>) {
  const editor = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
  return saveTransaction(s.deps, s.active, editor, { ...editor.form, ...changes }, key());
}

async function money(s: Setup) {
  const overview = await walletOverview(s.active);
  const snapshot = await s.active.session.snapshot();
  return {
    balances: overview.active.map((w) => [w.wallet.name, w.balanceMinor]),
    entries: snapshot.entries.length,
  };
}

const form = (name: string, rating = '') => ({ name, note: '', rating });

const item = (
  description: string,
  totalMinor: number,
  categoryId: Uuid,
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

/** A confirmed receipt for a new expense of `lines`' total, at `merchantId` when given. */
async function confirmedReceipt(
  s: Setup,
  lines: ReceiptLine[],
  more: { merchantId?: Uuid; merchantName?: string | null; amount?: string } = {},
) {
  const total = lines.reduce((sum, l) => sum + (l.kind === 'item' ? l.totalMinor : 0), 0);
  const ref = await save(s, { amount: more.amount ?? (total / 100).toFixed(2) });
  const id = key();
  const draft = await saveReceiptDraft(
    s.active,
    id,
    ref.id,
    {
      merchantName: more.merchantName ?? null,
      ...(more.merchantId === undefined ? {} : { merchantId: more.merchantId }),
      receiptDate: null,
      invoiceNumber: null,
      pricesIncludeTax: true,
      lines,
    },
    null,
  );
  await confirmReceipt(s.deps, s.active, id, draft.version, key());
  return { ref, receiptId: id };
}

describe('EP-045: merchants and products (ADR-053)', () => {
  it('makes one merchant per name, and refuses a rename onto a name in use', async () => {
    const s = await setup();
    const a = await saveMerchant(s.deps, s.active, null, form('Corner Market', '4'));
    expect(a.rating).toBe(4);
    // The same name, however spaced or cased, gives the same merchant (no duplicate, M7).
    const again = await createMerchantNamed(s.deps, s.active, '  corner   MARKET ');
    expect(again.id).toBe(a.id);
    expect(await s.active.session.merchants.list()).toHaveLength(1);
    const b = await saveMerchant(s.deps, s.active, null, form('Bakery'));
    const error = await saveMerchant(s.deps, s.active, b, form('CORNER market')).catch(
      (e: unknown) => e,
    );
    expect(merchantIssueOf(error)).toBe('nameInUse');
    expect((await s.active.session.merchants.get(b.id))?.name).toBe('Bakery');
    // Form checks come before anything is written.
    for (const [bad, issue] of [
      [form(''), 'name'],
      [form('x'.repeat(81)), 'name'],
      [form('Shop', '6'), 'rating'],
      [form('Shop', '0'), 'rating'],
    ] as const) {
      expect(
        merchantIssueOf(await saveMerchant(s.deps, s.active, null, bad).catch((e: unknown) => e)),
      ).toBe(issue);
    }
    expect(await s.active.session.merchants.list()).toHaveLength(2);
  });

  it('sets a merchant on S04 as metadata: nothing posts, an edit shows Edited', async () => {
    const s = await setup();
    const shop = await saveMerchant(s.deps, s.active, null, form('Corner Market'));
    const other = await saveMerchant(s.deps, s.active, null, form('Bakery'));
    await save(s, {});
    const before = await money(s);
    const ref = await save(s, { merchantId: shop.id });
    const after = await money(s);
    expect(after.entries).toBe(before.entries + 1);
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transaction') throw new Error('not a transaction');
    expect(detail.merchant?.id).toBe(shop.id);
    expect(detail.edited).toBe(false);
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    expect(editor.form.merchantId).toBe(shop.id);

    await edit(s, ref, { merchantId: other.id });
    expect(await money(s)).toEqual(after);
    expect((await s.active.session.transactions.get(ref.id))?.version).toBe(0);
    expect(await merchantOfTransaction(s.active, ref.id)).toBe(other.id);
    expect((await entryDetail(s.active, ref)).edited).toBe(true);
    // A repeat changes nothing; clearing leaves no merchant.
    expect(await setTransactionMerchant(s.deps, s.active, ref.id, other.id)).toBe(false);
    await edit(s, ref, { merchantId: '' });
    expect(await merchantOfTransaction(s.active, ref.id)).toBeNull();
    expect(await money(s)).toEqual(after);
    // A merchant that is not there is refused.
    const missing = await setTransactionMerchant(s.deps, s.active, ref.id, key()).catch(
      (e: unknown) => e,
    );
    expect(missing).toBeInstanceOf(MerchantLinkError);
    expect((missing as MerchantLinkError).problem).toBe('missingMerchant');
  });

  it("works out a merchant's spending net of refunds, matching S03 filtered to it", async () => {
    const s = await setup();
    const shop = await saveMerchant(s.deps, s.active, null, form('Corner Market'));
    const big = await save(s, { amount: '50', merchantId: shop.id });
    await save(s, { amount: '20', merchantId: shop.id });
    // An income at the merchant is not spending; an expense elsewhere does not count.
    await save(s, { type: 'income', categoryId: s.salary, amount: '5', merchantId: shop.id });
    await save(s, { amount: '99' });
    const refundEditor = await openRefundEditor(s.deps, s.active, {
      action: 'create',
      originalId: big.id,
    });
    await saveRefund(s.deps, s.active, refundEditor, { ...refundEditor.form, amount: '15' }, key());

    const list = await merchantList(s.deps, s.active);
    expect(list.month).toBe('2026-11');
    expect(list.rows.map((r) => r.thisMonth)).toEqual([
      [{ month: '2026-11', currency: 'SAR', grossMinor: 7000, refundsMinor: 1500, netMinor: 5500 }],
    ]);
    const detail = (await merchantDetail(s.deps, s.active, shop.id))!;
    expect(detail.months).toEqual(list.rows[0]!.thisMonth);
    expect(detail.transactionCount).toBe(3);
    expect(detail.latest).toHaveLength(3);

    const history = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse(merchantFilter(shop.id, '2026-11')),
    );
    let net = 0;
    for (const r of history.rows) {
      if (r.record.type === 'refund') net -= r.record.refund.amountMinor;
      else if (r.record.type === 'transaction') net += r.record.transaction.amountMinor;
    }
    expect(net).toBe(5500);
    expect(await merchantDetail(s.deps, s.active, key())).toBeNull();
  });

  it('offers merchant names from receipts without changing the receipts (M3)', async () => {
    const s = await setup();
    await saveMerchant(s.deps, s.active, null, form('Bakery'));
    const { receiptId } = await confirmedReceipt(s, [item('Milk', 1000, s.groceries)], {
      merchantName: '  Corner  Market ',
    });
    await confirmedReceipt(s, [item('Bread', 500, s.groceries)], { merchantName: 'bakery' });
    await confirmedReceipt(s, [item('Eggs', 700, s.groceries)], { merchantName: 'corner market' });
    const before = (await s.active.session.receipts.get(receiptId))!;
    const list = await merchantList(s.deps, s.active);
    expect(list.suggestions).toEqual(['Corner Market']);
    expect(await s.active.session.receipts.get(receiptId)).toEqual(before);
  });

  it('links a confirmed receipt’s payment to its merchant, once', async () => {
    const s = await setup();
    const shop = await saveMerchant(s.deps, s.active, null, form('Corner Market'));
    const { ref, receiptId } = await confirmedReceipt(s, [item('Milk', 1000, s.groceries)], {
      merchantId: shop.id,
      merchantName: shop.name,
    });
    expect(await merchantOfTransaction(s.active, ref.id)).toBe(shop.id);
    const receipt = (await s.active.session.receipts.get(receiptId))!;
    const links = await s.active.session.links.listBySource(ref.id);
    await confirmReceipt(s.deps, s.active, receiptId, receipt.version, key());
    expect(await s.active.session.links.listBySource(ref.id)).toEqual(links);
  });

  it('compares prices per currency and unit, never converting, and leaves voided ones out', async () => {
    const s = await setup();
    const shop = await saveMerchant(s.deps, s.active, null, form('Corner Market'));
    const rice = await saveProduct(s.deps, s.active, null, {
      name: 'Rice',
      brand: '',
      defaultUnit: 'kg',
    });
    // 2 kg for 20.00 (10.00 a kg), then 500 g for 6.00 (12.00 a kg).
    await confirmedReceipt(
      s,
      [item('Rice', 2000, s.groceries, { quantity: '2', unit: 'kg', productId: rice.id })],
      { merchantId: shop.id, merchantName: shop.name },
    );
    await confirmedReceipt(s, [
      item('Rice', 600, s.groceries, { quantity: '0.5', unit: 'g', productId: rice.id }),
    ]);
    // A draft is not a price.
    const draftRef = await save(s, { amount: '1' });
    await saveReceiptDraft(
      s.active,
      key(),
      draftRef.id,
      {
        merchantName: null,
        receiptDate: null,
        invoiceNumber: null,
        pricesIncludeTax: true,
        lines: [item('Rice', 100, s.groceries, { unit: 'kg', productId: rice.id })],
      },
      null,
    );

    const detail = (await productDetail(s.active, rice.id))!;
    expect(detail.groups).toHaveLength(1);
    const kg = detail.groups[0]!;
    expect(kg.currency).toBe('SAR');
    expect(kg.displayUnit).toBe('kg');
    expect(kg.points).toHaveLength(2);
    expect(kg.lowest.perUnitMinor).toBe(1000);
    // 0.5 g for 6.00 is 12,000.00 a kg: the units are compared exactly, never guessed.
    expect(kg.latest.perUnitMinor).toBe(1_200_000);
    expect((await productList(s.active))[0]?.latest?.receiptId).toBe(kg.latest.receiptId);
    const atShop = (await merchantDetail(s.deps, s.active, shop.id))!;
    expect(atShop.products.map((p) => p.latest.perUnitMinor)).toEqual([1000]);

    // Voiding the payment of the second receipt takes its price out.
    const secondRef = (await s.active.session.receipts.get(kg.latest.receiptId))!
      .transactionId as Uuid;
    const detailOfSecond = await entryDetail(s.active, { type: 'transaction', id: secondRef });
    await voidEntry(s.deps, s.active, detailOfSecond, key());
    const after = (await productDetail(s.active, rice.id))!;
    expect(after.groups[0]?.points).toHaveLength(1);
  });

  it('deletes a merchant with its links and a product without touching receipts or money', async () => {
    const s = await setup();
    const shop = await saveMerchant(s.deps, s.active, null, form('Corner Market'));
    const rice = await saveProduct(s.deps, s.active, null, {
      name: 'Rice',
      brand: 'Gold',
      defaultUnit: '',
    });
    const { ref, receiptId } = await confirmedReceipt(
      s,
      [item('Rice', 1000, s.groceries, { productId: rice.id })],
      { merchantId: shop.id, merchantName: shop.name },
    );
    const before = await money(s);
    const t = await s.active.session.transactions.get(ref.id);
    const receipt = await s.active.session.receipts.get(receiptId);
    await deleteMerchant(s.deps, s.active, shop);
    await deleteProduct(s.deps, s.active, rice);
    expect(await s.active.session.merchants.list()).toEqual([]);
    expect(await merchantOfTransaction(s.active, ref.id)).toBeNull();
    expect(await s.active.session.transactions.get(ref.id)).toEqual(t);
    expect(await s.active.session.receipts.get(receiptId)).toEqual(receipt);
    expect(await money(s)).toEqual(before);
    expect(await productDetail(s.active, rice.id)).toBeNull();
  });
});

describe('EP-045: CSV and backups (format 10)', () => {
  it('round trips the merchant column, making each merchant once', async () => {
    const a = await setup();
    const shop = await saveMerchant(a.deps, a.active, null, form('Corner Market'));
    await save(a, { amount: '12', merchantId: shop.id });
    await save(a, { amount: '13', merchantId: shop.id });
    await save(a, { amount: '3' });
    const file = await exportCsv(a.deps, a.active);
    expect(file.text.split('\n')[0]).toContain('merchant');
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x452000);
    const plan = await planImport(b.active, file.text);
    expect(plan.lines.filter((l) => l.outcome.kind === 'error')).toEqual([]);
    expect(plan.newMerchants).toEqual(['Corner Market']);
    expect((await applyImport(b.deps, b.active, plan)).failed).toEqual([]);
    const merchants = await b.active.session.merchants.list();
    expect(merchants.map((m) => m.name)).toEqual(['Corner Market']);
    const page = await b.active.session.transactions.listByOccurred({});
    const linked = [];
    for (const t of page.items) {
      if ((await merchantOfTransaction(b.active, t.id)) === merchants[0]!.id) {
        linked.push(t.amountMinor);
      }
    }
    expect(linked.sort((x, y) => x - y)).toEqual([1200, 1300]);
    const twelve = page.items.find((t) => t.amountMinor === 1200)!;
    expect((await entryDetail(b.active, { type: 'transaction', id: twelve.id })).edited).toBe(
      false,
    );
    // Importing again plans no second merchant.
    expect((await planImport(b.active, file.text)).newMerchants).toEqual([]);
  });

  it('a backup carries merchants, products and their links', async () => {
    const a = await setup();
    expect(BACKUP_FORMAT).toBeGreaterThanOrEqual(10);
    const shop = await saveMerchant(a.deps, a.active, null, form('Corner Market', '5'));
    const rice = await saveProduct(a.deps, a.active, null, {
      name: 'Rice',
      brand: '',
      defaultUnit: 'kg',
    });
    const ref = await save(a, { merchantId: shop.id });
    const opened = await openBackup(
      bytesSource((await createBackup(a.deps, a.active, PASS, crypto)).parts),
      PASS,
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x453000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    expect(await restored.session.merchants.list()).toEqual([shop]);
    expect(await restored.session.products.list()).toEqual([rice]);
    expect(await merchantOfTransaction(restored, ref.id)).toBe(shop.id);
  });
});

// Batch 12 plan, risk "Size": S32 reads every confirmed receipt with the product. On request
// only (about a minute): EP045_BENCH=1 pnpm --filter @expense-planner/application exec vitest run
// test/merchants.test.ts -t "1,000 receipts". SQLite in memory on Node, not a phone.
describe.skipIf(process.env['EP045_BENCH'] !== '1')('EP-045: S31 and S32 at 1,000 receipts', () => {
  it('reads S31 and S32 within the EP-037 dashboard target (2 s p95)', async () => {
    const s = await setup(0x452000);
    const shop = await saveMerchant(s.deps, s.active, null, form('Corner Shop'));
    const rice = await saveProduct(s.deps, s.active, null, {
      name: 'Rice',
      brand: '',
      defaultUnit: 'kg',
    });
    for (let i = 0; i < 1000; i++) {
      const price = 1000 + (i % 37) * 10;
      await confirmedReceipt(
        s,
        [item('Rice', price * 2, s.groceries, { quantity: '2', unit: 'kg', productId: rice.id })],
        { merchantId: shop.id },
      );
    }
    const time = async (read: () => Promise<unknown>) => {
      const runs: number[] = [];
      for (let i = 0; i < 20; i++) {
        const start = performance.now();
        await read();
        runs.push(performance.now() - start);
      }
      runs.sort((a, b) => a - b);
      return { p50: runs[9]!, p95: runs[18]! };
    };
    const results = {
      productDetail: await time(() => productDetail(s.active, rice.id)),
      productList: await time(() => productList(s.active)),
      merchantDetail: await time(() => merchantDetail(s.deps, s.active, shop.id)),
      merchantList: await time(() => merchantList(s.deps, s.active)),
    };
    console.info(JSON.stringify(results));
    const detail = await productDetail(s.active, rice.id);
    expect(detail?.groups[0]?.points).toHaveLength(1000);
    for (const r of Object.values(results)) expect(r.p95).toBeLessThan(2000);
  }, 600_000);
});
