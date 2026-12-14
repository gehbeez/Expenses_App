// EP-116 (ADR-050) through the real SQLite adapter: returning an income transaction, checked on
// stored records, wallet balances, every income figure, S03, S05, export, import and backups.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { KNOWN_SCHEMA_VERSIONS, type Uuid } from '@expense-planner/contracts';
import {
  bytesSource,
  changeReportSetting,
  createBackup,
  createTag,
  createWallet,
  dashboard,
  EMPTY_HISTORY_FILTER,
  entryDetail,
  exportCsv,
  exportRows,
  incomeReturnEditor,
  incomeReturnPreview,
  IncomeReturnError,
  openBackup,
  planImport,
  readExportData,
  refundDetail,
  resetData,
  restoreBackup,
  saveIncomeReturn,
  setTransactionLabels,
  statisticsView,
  transactionHistory,
  voidRefund,
  walletDetail,
  type IncomeReturnEditor,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf6000;
const key = () => uuid(n++);
const PASS = 'correct horse battery staple';
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

async function setup() {
  // A return may not be in the future: the clock runs from January 2027.
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 1, '2027-01-05T09:00:00.000Z');
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '0' },
    key(),
  );
  const usd = await createWallet(
    deps,
    active,
    { name: 'Dollars', type: 'bank', currency: 'USD', openingBalance: '0' },
    key(),
  );
  const income = (await active.session.categories.list()).filter((c) => c.kind === 'income');
  await changeReportSetting(deps, active, { includeBalanceExcluded: true });
  const balance = async (id: Uuid = cash.id) => (await walletDetail(active, id)).balanceMinor;
  return { ...ctx, cash, usd, salary: income[0]!, bonus: income[1]!, balance };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** 10,000 SAR salary on 25 November 2026, optionally split. */
async function salary(ctx: Ctx, split = false) {
  const id = key();
  await ctx.active.session.transactions.record(
    {
      transactionId: id,
      kind: 'income',
      walletId: ctx.cash.id,
      categoryId: split ? null : ctx.salary.id,
      ...(split
        ? {
            allocations: [
              { categoryId: ctx.salary.id, amountMinor: 700000, note: null },
              { categoryId: ctx.bonus.id, amountMinor: 300000, note: null },
            ],
          }
        : {}),
      amountMinor: 1000000,
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      occurredAt: '2026-11-25T09:00:00.000Z',
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: '2026-11-25',
    },
    key(),
  );
  return id;
}

const form = (editor: IncomeReturnEditor, over: Partial<IncomeReturnEditor['initial']>) => ({
  ...editor.initial,
  ...over,
});

const summary = async (ctx: Ctx, from: string, to: string) =>
  (await dashboard(ctx.deps, ctx.active, { kind: 'custom', period: { from, to } }, 'SAR')).summary!;

const returnsOf = async (ctx: Ctx) =>
  (await ctx.active.session.refunds.list()).filter((r) => r.returnsIncome === true);

describe('EP-116: returning an income (ADR-050)', () => {
  it('returns part of an income in its own month, reconciled on Home, S10, S03 and S05; void restores', async () => {
    const ctx = await setup();
    const id = await salary(ctx);
    const editor = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    expect(editor).toMatchObject({ returnableMinor: 1000000, split: false });
    const f = form(editor, { amount: '2500', localDateTime: '2026-12-10T12:00' });
    expect(incomeReturnPreview(editor, f)).toMatchObject({
      amountMinor: 250000,
      appliedMinor: 250000,
      returnableAfterMinor: 750000,
      overCap: false,
      affectsBalance: true,
    });
    await saveIncomeReturn(ctx.deps, ctx.active, editor, f, key());
    const [stored] = await returnsOf(ctx);
    expect(stored).toMatchObject({
      originalTransactionId: id,
      schemaVersion: 4,
      amountMinor: 250000,
    });
    expect(await ctx.balance()).toBe(750000);

    // November keeps its gross income; December shows the return and a negative net.
    const november = await summary(ctx, '2026-11-01', '2026-11-30');
    expect([november.grossIncomeMinor, november.incomeReturnsMinor, november.incomeMinor]).toEqual([
      1000000, 0, 1000000,
    ]);
    const december = await summary(ctx, '2026-12-01', '2026-12-31');
    expect([december.grossIncomeMinor, december.incomeReturnsMinor, december.incomeMinor]).toEqual([
      0, 250000, -250000,
    ]);
    expect(december.expenseMinor).toBe(0);
    expect(december.incomeCategories).toEqual([
      expect.objectContaining({ categoryId: ctx.salary.id, totalMinor: -250000 }),
    ]);
    const stats = (
      await statisticsView(ctx.deps, ctx.active, {
        range: { kind: 'custom', period: { from: '2026-12-01', to: '2026-12-31' } },
        currency: 'SAR',
        walletIds: [],
        categoryIds: [],
        unit: 'day',
      })
    ).stats!;
    expect([stats.grossIncomeMinor, stats.incomeReturnsMinor, stats.incomeMinor]).toEqual([
      0, 250000, -250000,
    ]);

    // S03: the Returned income type, under the income's category, with its own day total.
    const page = await transactionHistory(ctx.active, {
      ...EMPTY_HISTORY_FILTER,
      types: ['incomeReturn'],
    });
    expect(page.rows.map((r) => [r.ref.id, r.categoryName])).toEqual([[stored!.id, 'Salary']]);
    const byCategory = await transactionHistory(ctx.active, {
      ...EMPTY_HISTORY_FILTER,
      categoryIds: [ctx.salary.id],
    });
    expect(byCategory.rows.some((r) => r.ref.id === stored!.id)).toBe(true);

    // S05 of the income lists the return; the return's detail names its income, no Edit.
    const detail = await entryDetail(ctx.active, { type: 'transaction', id });
    if (detail.type !== 'transaction') throw new Error('not a transaction');
    expect(detail.incomeReturns).toMatchObject({
      returnedMinor: 250000,
      returnableMinor: 750000,
      returnable: true,
    });
    expect(detail.incomeReturns!.returns.map((r) => r.id)).toEqual([stored!.id]);
    const returned = await refundDetail(ctx.active, stored!.id);
    expect(returned).toMatchObject({ edited: false, categoryName: 'Salary', returnLines: null });
    expect(returned.original?.id).toBe(id);

    // Voiding restores every figure and keeps the record.
    await voidRefund(ctx.deps, ctx.active, stored!, key());
    expect(await ctx.balance()).toBe(1000000);
    const after = await summary(ctx, '2026-12-01', '2026-12-31');
    expect([after.incomeReturnsMinor, after.incomeMinor]).toEqual([0, 0]);
    expect((await returnsOf(ctx))[0]!.status).toBe('void');
    expect((await incomeReturnEditor(ctx.deps, ctx.active, id))!.returnableMinor).toBe(1000000);
  });

  it('refuses with nothing written: over what is left, before the income, in the future', async () => {
    const ctx = await setup();
    const id = await salary(ctx);
    const editor = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    const balance = await ctx.balance();
    const tries: [Partial<IncomeReturnEditor['initial']>, string][] = [
      [{ amount: '10000.01', localDateTime: '2026-12-10T12:00' }, 'overCap'],
      [{ amount: '1', localDateTime: '2026-11-24T12:00' }, 'beforeIncome'],
      [{ amount: '1', localDateTime: '2027-02-10T12:00' }, 'future'],
    ];
    for (const [over, issue] of tries) {
      await expect(
        saveIncomeReturn(ctx.deps, ctx.active, editor, form(editor, over), key()),
      ).rejects.toMatchObject({ issue });
    }
    expect(await returnsOf(ctx)).toEqual([]);
    expect(await ctx.balance()).toBe(balance);
  });

  it('a double submission with one key posts once; the same key on another form is refused', async () => {
    const ctx = await setup();
    const id = await salary(ctx);
    const editor = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    const f = form(editor, { amount: '100', localDateTime: '2026-12-10T12:00' });
    const k = key();
    await Promise.allSettled([
      saveIncomeReturn(ctx.deps, ctx.active, editor, f, k),
      saveIncomeReturn(ctx.deps, ctx.active, editor, f, k),
    ]);
    await saveIncomeReturn(ctx.deps, ctx.active, editor, f, k);
    expect(await returnsOf(ctx)).toHaveLength(1);
    expect(await ctx.balance()).toBe(990000);
    // EP-115 (F3): the key reused by another form opening is refused, nothing written.
    const other = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    await expect(
      saveIncomeReturn(
        ctx.deps,
        ctx.active,
        other,
        form(other, { amount: '100', localDateTime: '2026-12-10T12:00' }),
        k,
      ),
    ).rejects.toBeInstanceOf(IncomeReturnError);
    expect(await returnsOf(ctx)).toHaveLength(1);
  });

  it('split income: proportional by default, typed lines per category, each within its line', async () => {
    const ctx = await setup();
    const id = await salary(ctx, true);
    const editor = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    expect(editor.split).toBe(true);
    expect(editor.lines.map((l) => [l.categoryId, l.returnableMinor])).toEqual([
      [ctx.salary.id, 700000],
      [ctx.bonus.id, 300000],
    ]);
    expect(editor.lines[0]!.categoryName).toBe('Salary');
    const proportional = form(editor, { amount: '1000', localDateTime: '2026-12-10T12:00' });
    expect(incomeReturnPreview(editor, proportional).lines).toEqual([
      { categoryId: ctx.salary.id, amountMinor: 70000 },
      { categoryId: ctx.bonus.id, amountMinor: 30000 },
    ]);
    await saveIncomeReturn(ctx.deps, ctx.active, editor, proportional, key());

    const next = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    // Typed lines that do not add up wait; a line above what it can give back is refused.
    const typed = (lines: Record<string, string>, amount: string) =>
      form(next, { amount, lines, localDateTime: '2026-12-11T12:00' });
    await expect(
      saveIncomeReturn(ctx.deps, ctx.active, next, typed({ [ctx.bonus.id]: '100' }, '200'), key()),
    ).rejects.toMatchObject({ issue: 'lines' });
    await expect(
      saveIncomeReturn(
        ctx.deps,
        ctx.active,
        next,
        typed({ [ctx.bonus.id]: '2700.01' }, '2700.01'),
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'overCap' });
    await saveIncomeReturn(
      ctx.deps,
      ctx.active,
      next,
      typed({ [ctx.bonus.id]: '2700' }, '2700'),
      key(),
    );

    const december = await summary(ctx, '2026-12-01', '2026-12-31');
    expect(december.incomeReturnsMinor).toBe(370000);
    expect(
      Object.fromEntries(december.incomeCategories.map((c) => [c.categoryId, c.totalMinor])),
    ).toEqual({ [ctx.salary.id]: -70000, [ctx.bonus.id]: -300000 });
    const returns = await returnsOf(ctx);
    const detail = await refundDetail(
      ctx.active,
      returns.find((r) => r.amountMinor === 270000)!.id,
    );
    expect(detail.returnLines?.map((l) => l.amountMinor)).toEqual([270000]);
    expect(detail.returnLines?.[0]?.categoryName).toBeTruthy();
  });

  it("another currency: both amounts stored, the cap in the income's currency", async () => {
    const ctx = await setup();
    const id = await salary(ctx);
    const editor = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    const f = form(editor, {
      walletId: ctx.usd.id,
      amount: '100',
      appliedAmount: '375',
      localDateTime: '2026-12-10T12:00',
    });
    expect(incomeReturnPreview(editor, f)).toMatchObject({
      amountMinor: 10000,
      appliedMinor: 37500,
      rate: '3.75',
    });
    await saveIncomeReturn(ctx.deps, ctx.active, editor, f, key());
    const [stored] = await returnsOf(ctx);
    expect(stored).toMatchObject({
      currency: 'USD',
      amountMinor: 10000,
      appliedCurrency: 'SAR',
      appliedAmountMinor: 37500,
      rate: '3.75',
      rateDate: '2026-12-10',
    });
    expect(await ctx.balance(ctx.usd.id)).toBe(-10000);
    expect((await summary(ctx, '2026-12-01', '2026-12-31')).incomeReturnsMinor).toBe(37500);
    expect((await incomeReturnEditor(ctx.deps, ctx.active, id))!.returnableMinor).toBe(962500);
  });

  it('protects the income while returns are active; the edit is refused with nothing changed', async () => {
    const ctx = await setup();
    const id = await salary(ctx);
    const editor = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    await saveIncomeReturn(
      ctx.deps,
      ctx.active,
      editor,
      form(editor, { amount: '100', localDateTime: '2026-12-10T12:00' }),
      key(),
    );
    const before = await ctx.active.session.transactions.get(id);
    await expect(ctx.active.session.transactions.void(id, 0, key())).rejects.toThrow(
      'refund:originalProtected',
    );
    expect(await ctx.active.session.transactions.get(id)).toEqual(before);
  });

  it("follows its income's tag on S10 and S03 (P5); an untagged income's return is left out", async () => {
    const ctx = await setup();
    const tagged = await salary(ctx);
    const other = await salary(ctx);
    const bonus = await createTag(ctx.deps, ctx.active, 'Bonus');
    await setTransactionLabels(ctx.deps, ctx.active, tagged, { tagIds: [bonus.id] });
    for (const [id, amount] of [
      [tagged, '100'],
      [other, '300'],
    ] as const) {
      const editor = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
      await saveIncomeReturn(
        ctx.deps,
        ctx.active,
        editor,
        form(editor, { amount, localDateTime: '2026-12-10T12:00' }),
        key(),
      );
    }
    const stats = (
      await statisticsView(ctx.deps, ctx.active, {
        range: { kind: 'custom', period: { from: '2026-12-01', to: '2026-12-31' } },
        currency: 'SAR',
        walletIds: [],
        categoryIds: [],
        tagIds: [bonus.id],
        unit: 'day',
      })
    ).stats!;
    expect([stats.incomeReturnsMinor, stats.incomeMinor]).toEqual([10000, -10000]);
    const page = await transactionHistory(ctx.active, {
      ...EMPTY_HISTORY_FILTER,
      tagIds: [bonus.id],
      types: ['incomeReturn'],
    });
    expect(page.rows.map((r) => r.record.type === 'refund' && r.record.refund.amountMinor)).toEqual(
      [10000],
    );
  });

  it('exports one income_return row naming its income; import skips it; a backup keeps it', async () => {
    const ctx = await setup();
    const id = await salary(ctx, true);
    const editor = (await incomeReturnEditor(ctx.deps, ctx.active, id))!;
    await saveIncomeReturn(
      ctx.deps,
      ctx.active,
      editor,
      form(editor, { amount: '10', localDateTime: '2026-12-10T12:00' }),
      key(),
    );
    const rows = exportRows(await readExportData(ctx.active), 'en').filter(
      (r) => r.type === 'income_return',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: '10.00',
      original_id: id,
      applied_amount: '10.00',
      applied_currency: 'SAR',
    });
    expect(rows[0]!['split']).toContain('7.00');
    const file = await exportCsv(ctx.deps, ctx.active);
    const fresh = await onboardedProfile();
    const plan = await planImport(fresh.active, file.text);
    expect(plan.lines.find((l) => l.type === 'income_return')!.outcome).toEqual({
      kind: 'skipped',
      reason: 'incomeReturn',
    });

    const backup = bytesSource((await createBackup(ctx.deps, ctx.active, PASS, crypto)).parts);
    const header = JSON.parse(
      new TextDecoder().decode(await backup.read(0, 4096)).split('\n')[0]!,
    ) as { tableVersions: Record<string, number> };
    expect(header.tableVersions['refunds']).toBe(4);
    expect(KNOWN_SCHEMA_VERSIONS.refunds).toBe(4);
    const source = await ctx.active.session.snapshot();
    const c = await onboardedProfile('SAR', 'Asia/Riyadh', 0xa60000);
    await resetData(c.deps, c.active);
    const restored = await restoreBackup(c.deps, null, await openBackup(backup, PASS));
    const copy = await restored.session.snapshot();
    expect(copy.records).toEqual(source.records);
    expect(copy.entries).toEqual(source.entries);
  });
});
