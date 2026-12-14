// Batch 10 PR A (ADR-048, D7; owner 2026-12-09): Returns of financed purchases in CSV and Excel
// export and import, and in backups. Import is a limited transaction import: the cash part of a
// Return comes in as an unlinked refund, the part off what is owed is skipped and reported. A
// backup restores every record and link. Checked on stored records, balances and reports.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FEES_CATEGORY_KEY, KNOWN_SCHEMA_VERSIONS } from '@expense-planner/contracts';
import { outstandingOf } from '@expense-planner/domain';
import {
  addLentCharge,
  applyImport,
  buyInInstallments,
  bytesSource,
  createBackup,
  createWallet,
  dashboard,
  debtDetail,
  exportCsv,
  exportRows,
  forgiveDebt,
  openBackup,
  paymentEditor,
  planImport,
  readExportData,
  recordPayment,
  refundLinkOptions,
  resetData,
  restoreBackup,
  returnEditor,
  saveReturn,
  voidRefund,
  walletDetail,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf5000;
const key = () => uuid(n++);
const DAY = {
  occurredAt: '2026-11-05T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-05',
};
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };
const PASS = 'correct horse 10';

type Profile = Awaited<ReturnType<typeof onboardedProfile>>;

async function source() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '10000' },
    key(),
  );
  const dollars = await createWallet(
    deps,
    active,
    { name: 'Dollars', type: 'bank', currency: 'USD', openingBalance: '1000' },
    key(),
  );
  const categories = await active.session.categories.list();
  const shopping = categories.find((c) => c.seedKey === 'shopping')!;
  const fees = categories.find((c) => c.seedKey === FEES_CATEGORY_KEY)!;
  const purchaseId = key();
  const debt = await buyInInstallments(
    deps,
    active,
    {
      transactionId: purchaseId,
      debtId: key(),
      walletId: cash.id,
      categoryId: shopping.id,
      amountMinor: 120000,
      note: 'Phone',
      priority: null,
      personId: null,
      counterpartyName: 'Shop',
      dueDate: null,
      debtNote: null,
      downPayment: {
        settlementId: key(),
        movementId: key(),
        walletId: cash.id,
        amountMinor: 20000,
      },
      charges: [
        {
          chargeId: key(),
          transactionId: key(),
          kind: 'administrative',
          amountMinor: 6000,
          addedToDebt: true,
          walletId: cash.id,
          categoryId: fees.id,
          note: null,
        },
      ],
      ...DAY,
    },
    key(),
  );
  return { ...ctx, cash, dollars, shopping, purchaseId, debt };
}

type Source = Awaited<ReturnType<typeof source>>;

/** One Return through the form layer, as the screen will post it. */
async function giveBack(
  s: Source,
  parts: { walletId?: string; wallet?: string; applied?: string; debt?: string; note?: string },
  localDateTime: string,
) {
  const editor = (await returnEditor(s.deps, s.active, s.purchaseId))!;
  await saveReturn(
    s.deps,
    s.active,
    editor,
    {
      ...editor.initial,
      walletId: parts.walletId ?? s.cash.id,
      walletAmount: parts.wallet ?? '',
      appliedAmount: parts.applied ?? '',
      debtAmount: parts.debt ?? '',
      note: parts.note ?? '',
      localDateTime,
    },
    key(),
  );
}

const report = async (p: Pick<Profile, 'deps' | 'active'>, currency: 'SAR' | 'USD', month = 12) =>
  (
    await dashboard(
      p.deps,
      p.active,
      {
        kind: 'custom',
        period: { from: `2026-${month}-01`, to: `2026-${month}-${month === 12 ? 31 : 30}` },
      },
      currency,
    )
  ).summary;

const balanceOf = async (p: Pick<Profile, 'active'>, name: string) => {
  const wallet = (await p.active.session.wallets.list()).find((w) => w.name === name)!;
  return (await walletDetail(p.active, wallet.id)).balanceMinor;
};

/** Cash and debt Returns, partial and combined, one voided, and one in another currency. */
async function withReturns() {
  const s = await source();
  await giveBack(s, { wallet: '200', debt: '300', note: 'Screen cracked' }, '2026-12-10T12:00');
  await giveBack(s, { wallet: '100' }, '2026-12-12T12:00');
  await giveBack(s, { debt: '150' }, '2026-12-14T12:00');
  await giveBack(s, { debt: '50' }, '2026-12-15T12:00');
  const voided = (await s.active.session.refunds.listForOriginal(s.purchaseId)).find(
    (r) => r.amountMinor === 5000,
  )!;
  await voidRefund(s.deps, s.active, voided, key());
  // 50.00 USD back to the dollar account, applied as 187.50 SAR to the purchase.
  await giveBack(
    s,
    { walletId: s.dollars.id, wallet: '50', applied: '187.50' },
    '2026-12-16T12:00',
  );
  return s;
}

describe('ADR-048 (D7): export', () => {
  it('names the allocation, the purchase and its debt on every refund of the purchase', async () => {
    const s = await withReturns();
    const rows = exportRows(await readExportData(s.active), 'en').filter(
      (r) => r.type === 'refund',
    );
    expect(rows).toHaveLength(6);
    for (const r of rows) {
      expect(r).toMatchObject({
        original_id: s.purchaseId,
        debt_id: s.debt.id,
        counterparty: 'Shop',
      });
    }
    expect(rows.map((r) => r.allocation).sort()).toEqual([
      'debt',
      'debt',
      'debt',
      'wallet',
      'wallet',
      'wallet',
    ]);
    const offDebt = rows.find((r) => r.allocation === 'debt' && r.amount === '300.00')!;
    expect(offDebt.excluded_from_balance).toBe('yes');
    expect(rows.find((r) => r.allocation === 'wallet' && r.amount === '200.00')).toMatchObject({
      excluded_from_balance: 'no',
      category: 'Shopping',
      note: 'Screen cracked',
    });
    expect(rows.find((r) => r.currency === 'USD')).toMatchObject({
      allocation: 'wallet',
      amount: '50.00',
      applied_amount: '187.50',
      applied_currency: 'SAR',
    });
  });
});

describe('ADR-048 (D7, owner 2026-12-09): import into a new profile', () => {
  it('cash parts as unlinked refunds, debt parts skipped and reported; records, balances, months', async () => {
    const s = await withReturns();
    const text = (await exportCsv(s.deps, s.active)).text;
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0xa00000);
    const plan = await planImport(b.active, text);
    const refundLines = plan.lines.filter((l) => l.type === 'refund');
    expect(refundLines.map((l) => [l.amount, l.outcome, l.notice ?? null])).toEqual([
      ['200.00', { kind: 'new' }, 'unlinkedCashReturn'],
      ['300.00', { kind: 'skipped', reason: 'appliesToDebt' }, null],
      ['100.00', { kind: 'new' }, 'unlinkedCashReturn'],
      ['150.00', { kind: 'skipped', reason: 'appliesToDebt' }, null],
      ['50.00', { kind: 'skipped', reason: 'voided' }, null],
      ['50.00', { kind: 'new' }, 'unlinkedCashReturnOtherCurrency'],
    ]);
    // The summary: what came in, and what was left out (never counted as imported).
    expect(plan.returns).toEqual({
      cashImported: [
        { currency: 'SAR', amountMinor: 30000 },
        { currency: 'USD', amountMinor: 5000 },
      ],
      debtSkipped: [{ currency: 'SAR', amountMinor: 45000 }],
    });
    const result = await applyImport(b.deps, b.active, plan);
    expect(result.failed).toEqual([]);

    // Stored records: three unlinked refunds, each counting in its wallet's balance.
    const stored = (await readExportData(b.active)).refunds;
    expect(stored).toHaveLength(3);
    const shopping = (await b.active.session.categories.list()).find(
      (c) => c.seedKey === 'shopping',
    )!;
    const sourceRefunds = await s.active.session.refunds.listForOriginal(s.purchaseId);
    for (const r of stored) {
      const from = sourceRefunds.find((x) => x.id === r.id)!;
      // The source refund's id, amount, date, currency, wallet and note are kept.
      expect(r).toMatchObject({
        originalTransactionId: null,
        categoryId: shopping.id,
        affectsBalance: true,
        inReports: true,
        status: 'posted',
        amountMinor: from.amountMinor,
        currency: from.currency,
        occurredAt: from.occurredAt,
        note: from.note,
      });
      expect(r.againstDebtId).toBeUndefined();
      expect(r.appliedCurrency).toBe(r.currency);
      const entries = (await readExportData(b.active)).entries.filter((e) => e.sourceId === r.id);
      expect(entries.map((e) => [e.entryType, e.affectsBalance, e.deltaMinor])).toEqual([
        ['REFUND', true, r.amountMinor],
      ]);
    }
    // No debt is made by an import, and nothing is taken off one.
    expect(await b.active.session.debts.list()).toEqual([]);

    // Wallet balances equal the source's: the cash came back in both.
    expect(await balanceOf(b, 'Cash')).toBe(await balanceOf(s, 'Cash'));
    expect(await balanceOf(b, 'Dollars')).toBe(await balanceOf(s, 'Dollars'));
    // December: the source reduced SAR expenses by 200 + 300 + 100 + 150 + 187.50; the import
    // by the cash parts only (300.00 SAR) and the dollar refund in USD. The difference is the
    // skipped 450.00 off what was owed, and the 187.50 now counted in USD.
    expect((await report(s, 'SAR'))?.refundsMinor).toBe(93750);
    expect((await report(b, 'SAR'))?.refundsMinor).toBe(30000);
    expect((await report(s, 'USD'))?.refundsMinor ?? 0).toBe(0);
    expect((await report(b, 'USD'))?.refundsMinor).toBe(5000);
    expect((await report(b, 'SAR'))?.incomeMinor ?? 0).toBe(0);
    // November, the purchase month, is not touched by a Return in either profile.
    expect((await report(b, 'SAR', 11))?.refundsMinor ?? 0).toBe(0);
  });

  it('a second import of the same file, or into the source profile, adds nothing', async () => {
    const s = await withReturns();
    const text = (await exportCsv(s.deps, s.active)).text;
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0xa10000);
    await applyImport(b.deps, b.active, await planImport(b.active, text));
    const balance = await balanceOf(b, 'Cash');
    const again = await planImport(b.active, text);
    expect(again.counts.new).toBe(0);
    expect(again.returns.cashImported).toEqual([]);
    await applyImport(b.deps, b.active, again);
    expect((await readExportData(b.active)).refunds).toHaveLength(3);
    expect(await balanceOf(b, 'Cash')).toBe(balance);
    // Into the profile it came from: every Return row is already there or skipped.
    const home = await planImport(s.active, text);
    expect(
      home.lines
        .filter((l) => l.type === 'refund')
        .every((l) => l.outcome.kind === 'duplicate' || l.outcome.kind === 'skipped'),
    ).toBe(true);
    const before = await balanceOf(s, 'Cash');
    await applyImport(s.deps, s.active, home);
    expect(await s.active.session.refunds.listForOriginal(s.purchaseId)).toHaveLength(6);
    expect(await balanceOf(s, 'Cash')).toBe(before);
  });

  it('linking the imported cash part to the purchase afterwards is refused; nothing changes', async () => {
    const s = await withReturns();
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0xa20000);
    await applyImport(
      b.deps,
      b.active,
      await planImport(b.active, (await exportCsv(s.deps, s.active)).text),
    );
    const refund = (await readExportData(b.active)).refunds.find((r) => r.amountMinor === 20000)!;
    // The purchase came in as a plain expense excluded from balance; the refund counts in it.
    const purchase = (await b.active.session.transactions.get(s.purchaseId))!;
    expect(purchase).toMatchObject({ affectsBalance: false });
    expect(purchase.financedByDebtId).toBeUndefined();
    expect((await refundLinkOptions(b.active, refund)).map((o) => o.transaction.id)).not.toContain(
      s.purchaseId,
    );
    const balance = await balanceOf(b, 'Cash');
    const december = await report(b, 'SAR');
    await expect(
      b.active.session.refunds.link(
        {
          refundId: refund.id,
          originalTransactionId: s.purchaseId,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
        },
        refund.version,
        key(),
      ),
    ).rejects.toThrow('refund:flagsDiffer');
    expect(await b.active.session.refunds.get(refund.id)).toEqual(refund);
    expect(await balanceOf(b, 'Cash')).toBe(balance);
    expect(await report(b, 'SAR')).toEqual(december);
    // Nothing unlinks a refund (EP-063).
    expect('unlink' in b.active.session.refunds).toBe(false);

    // In a profile that still has the financed purchase, an unlinked refund cannot be linked to
    // it either: a refund of a financed purchase is made only by a Return (ADR-048).
    const unlinked = await s.active.session.refunds.record(
      {
        refundId: key(),
        walletId: s.cash.id,
        amountMinor: 1000,
        originalTransactionId: null,
        categoryId: s.shopping.id,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        ...DAY,
        occurredAt: '2026-12-20T09:00:00.000Z',
        occurredLocalDate: '2026-12-20',
      },
      key(),
    );
    expect(
      (await refundLinkOptions(s.active, unlinked)).map((o) => o.transaction.id),
    ).not.toContain(s.purchaseId);
    const owed = outstandingOf(
      (await s.active.session.debts.get(s.debt.id))!,
      await s.active.session.debts.settlementsOf(s.debt.id),
    );
    await expect(
      s.active.session.refunds.link(
        {
          refundId: unlinked.id,
          originalTransactionId: s.purchaseId,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
        },
        unlinked.version,
        key(),
      ),
    ).rejects.toThrow(/refund:/);
    expect(await s.active.session.refunds.get(unlinked.id)).toEqual(unlinked);
    expect(
      outstandingOf(
        (await s.active.session.debts.get(s.debt.id))!,
        await s.active.session.debts.settlementsOf(s.debt.id),
      ),
    ).toBe(owed);
  });

  it('KWD amounts keep their three decimals through export and import', async () => {
    const ctx = await onboardedProfile('KWD', 'Asia/Kuwait', 0xa30000);
    const wallet = await createWallet(
      ctx.deps,
      ctx.active,
      { name: 'Dinars', type: 'cash', currency: 'KWD', openingBalance: '100' },
      key(),
    );
    const shopping = (await ctx.active.session.categories.list()).find(
      (c) => c.seedKey === 'shopping',
    )!;
    const purchaseId = key();
    await buyInInstallments(
      ctx.deps,
      ctx.active,
      {
        transactionId: purchaseId,
        debtId: key(),
        walletId: wallet.id,
        categoryId: shopping.id,
        amountMinor: 12345,
        note: null,
        priority: null,
        personId: null,
        counterpartyName: 'Shop',
        dueDate: null,
        debtNote: null,
        downPayment: null,
        charges: [],
        ...DAY,
      },
      key(),
    );
    const editor = (await returnEditor(ctx.deps, ctx.active, purchaseId))!;
    await saveReturn(
      ctx.deps,
      ctx.active,
      editor,
      {
        ...editor.initial,
        walletId: wallet.id,
        walletAmount: '1.235',
        debtAmount: '0.005',
        localDateTime: '2026-12-10T12:00',
      },
      key(),
    );
    const text = (await exportCsv(ctx.deps, ctx.active)).text;
    expect(text).toContain('1.235');
    const b = await onboardedProfile('KWD', 'Asia/Kuwait', 0xa40000);
    const plan = await planImport(b.active, text);
    expect(plan.returns).toEqual({
      cashImported: [{ currency: 'KWD', amountMinor: 1235 }],
      debtSkipped: [{ currency: 'KWD', amountMinor: 5 }],
    });
    await applyImport(b.deps, b.active, plan);
    expect((await readExportData(b.active)).refunds.map((r) => r.amountMinor)).toEqual([1235]);
    expect(await balanceOf(b, 'Dinars')).toBe(await balanceOf(ctx, 'Dinars'));
  });
});

describe('ADR-048: a backup keeps every part of the operation (D7)', () => {
  it('restores Returns, forgiveness and charges on money lent exactly; an older app refuses it', async () => {
    const s = await withReturns();
    await forgiveDebt(
      s.deps,
      s.active,
      (await s.active.session.debts.get(s.debt.id))!,
      1000,
      'Goodwill',
      { occurredAt: '2026-12-17T09:00:00.000Z' },
      key(),
    );
    const lentId = key();
    await s.active.session.debts.open(
      {
        debtId: lentId,
        direction: 'receivable',
        personId: null,
        counterpartyName: 'Sara',
        principalMinor: 10000,
        currency: 'SAR',
        cash: { walletId: s.cash.id, movementId: key() },
        dueDate: null,
        note: null,
        ...DAY,
      },
      key(),
    );
    const lent = await addLentCharge(
      s.deps,
      s.active,
      (await s.active.session.debts.get(lentId))!,
      { kind: 'latePayment', amountMinor: 500, note: null },
      { occurredAt: '2026-11-06T09:00:00.000Z' },
      key(),
    );
    const income = (await s.active.session.categories.list()).find((c) => c.kind === 'income')!;
    const pay = (await paymentEditor(s.deps, s.active, lent.id))!;
    await recordPayment(
      s.deps,
      s.active,
      pay,
      {
        ...pay.initial,
        walletId: s.cash.id,
        amount: '',
        chargeCategoryId: income.id,
        localDateTime: '2026-11-20T12:00',
      },
      key(),
    );

    const file = bytesSource((await createBackup(s.deps, s.active, PASS, crypto)).parts);
    const header = JSON.parse(
      new TextDecoder().decode(await file.read(0, 4096)).split('\n')[0]!,
    ) as { tableVersions: Record<string, number> };
    // This app's versions, above what an app from before ADR-048 knows (debts 2, refunds 1,
    // payments 1): such an app refuses the file from its header (ADR-018).
    expect(header.tableVersions).toMatchObject({ debts: 3, refunds: 4, debt_settlements: 2 });
    // EP-113 raised refunds to 3 (ADR-049) and EP-116 to 4 (ADR-050); still above what such an
    // app knows.
    expect(KNOWN_SCHEMA_VERSIONS).toMatchObject({ debts: 3, refunds: 4, debt_settlements: 2 });

    const sourceSnapshot = await s.active.session.snapshot();
    const c = await onboardedProfile('SAR', 'Asia/Riyadh', 0xa50000);
    await resetData(c.deps, c.active);
    const restored = await restoreBackup(c.deps, null, await openBackup(file, PASS));
    const copy = await restored.session.snapshot();
    expect(copy.records).toEqual(sourceSnapshot.records);
    expect(copy.entries).toEqual(sourceSnapshot.entries);
    expect(copy.commands).toEqual(sourceSnapshot.commands);

    const r = { deps: c.deps, active: restored };
    // Links, allocations and history are all there.
    const refunds = await restored.session.refunds.listForOriginal(s.purchaseId);
    expect(refunds.filter((x) => x.againstDebtId === s.debt.id)).toHaveLength(3);
    expect(new Set(refunds.map((x) => x.returnGroupId)).size).toBe(5);
    const debt = (await restored.session.debts.get(s.debt.id))!;
    expect(debt.refunds).toHaveLength(3);
    expect(debt.forgiveness?.[0]).toMatchObject({ amountMinor: 1000, reason: 'Goodwill' });
    expect((await restored.session.debts.get(lentId))!.lentCharges).toHaveLength(1);
    const detail = async (p: { active: typeof restored }, id: string) =>
      (await debtDetail(p.active, id, '2026-12-31T00:00:00.000Z'))!;
    expect((await detail(r, s.debt.id)).financing).toEqual((await detail(s, s.debt.id)).financing);
    expect((await detail(r, lentId)).lentCharges).toEqual((await detail(s, lentId)).lentCharges);
    // Balances and reports equal the source's.
    for (const name of ['Cash', 'Dollars']) {
      expect(await balanceOf(r, name)).toBe(await balanceOf(s, name));
    }
    for (const month of [11, 12]) {
      expect(await report(r, 'SAR', month)).toEqual(await report(s, 'SAR', month));
    }
  });
});
