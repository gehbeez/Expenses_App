// EP-027: CSV encoding, export, the import preview and the round trip of D1.
import { describe, expect, it } from 'vitest';
import {
  CSV_BOM,
  CsvSyntaxError,
  ImportFileError,
  applyImport,
  createWallet,
  decodeCsv,
  encodeCsv,
  exportCsv,
  exportRows,
  planImport,
  readExportData,
  walletDetail,
  walletOverview,
  type OpenProfile,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xc000;
const id = () => uuid(n++);

const at = (date: string, tz = 'Asia/Riyadh') => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: tz,
  occurredLocalDate: date,
});

describe('CSV encoding', () => {
  it('quotes commas, quotes and line breaks, keeps Arabic, and protects formulas', () => {
    const text = encodeCsv([
      ['a', 'b'],
      ['x,y', 'say "hi"'],
      ['سطر\nثانٍ', '=SUM(A1)'],
      ['-12.50', '+1 call'],
    ]);
    expect(text.startsWith(CSV_BOM)).toBe(true);
    expect(text).toContain('"x,y","say ""hi"""');
    expect(text).toContain("'=SUM(A1)");
    expect(text).toContain("-12.50,'+1 call");
    expect(decodeCsv(text)).toEqual([
      ['a', 'b'],
      ['x,y', 'say "hi"'],
      ['سطر\nثانٍ', '=SUM(A1)'],
      ['-12.50', '+1 call'],
    ]);
  });

  it('reads LF files and skips blank lines; an open quote is an error with its line', () => {
    expect(decodeCsv('a,b\n\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(() => decodeCsv('a\n"open')).toThrow(CsvSyntaxError);
  });
});

/** A profile with every kind of record, in SAR, KWD and JPY. */
async function richProfile() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const { session } = active;
  const wallet = (name: string, currency: string, opening: string, type = 'cash') =>
    createWallet(deps, active, { name, type, currency, openingBalance: opening }, id());
  const cash = await wallet('Cash, main', 'SAR', '1000');
  const kwd = await wallet('Kuwait', 'KWD', '5.125', 'bank');
  const yen = await wallet('Yen', 'JPY', '0');
  const card = await wallet('Card', 'SAR', '-250', 'credit');
  const categories = await session.categories.list();
  const groceries = categories.find((c) => c.seedKey === 'groceries')!;
  const salary = categories.find((c) => c.seedKey === 'salary')!;
  const sub = await session.categories.create({
    kind: 'expense',
    name: 'Bakery "fresh"',
    parentId: groceries.id,
  });
  const tx = (over: object) =>
    session.transactions.record(
      {
        transactionId: id(),
        kind: 'expense',
        walletId: cash.id,
        categoryId: groceries.id,
        amountMinor: 1000,
        note: null,
        priority: 'normal',
        affectsBalance: true,
        inReports: true,
        ...at('2026-11-02'),
        ...over,
      },
      id(),
    );
  const bread = await tx({ categoryId: sub.id, amountMinor: 4550, note: 'خبز, "طازج"\nسطر' });
  await tx({
    kind: 'income',
    categoryId: salary.id,
    amountMinor: 300000,
    priority: null,
    ...at('2026-11-01'),
  });
  await tx({ amountMinor: 999, affectsBalance: false, note: '=1+1', priority: 'discretionary' });
  const voided = await tx({ amountMinor: 777 });
  await session.transactions.void(voided.id, voided.version, id());
  await session.transactions.recordTransfer(
    {
      transferId: id(),
      sourceWalletId: cash.id,
      destinationWalletId: kwd.id,
      sourceAmountMinor: 12200,
      destinationAmountMinor: 10000,
      rate: '0.081967',
      note: 'to Kuwait',
      fee: {
        transactionId: id(),
        amountMinor: 500,
        categoryId: categories.find((c) => c.seedKey === 'fees')!.id,
      },
      ...at('2026-11-03'),
    },
    id(),
  );
  await session.transactions.recordTransfer(
    {
      transferId: id(),
      sourceWalletId: cash.id,
      destinationWalletId: card.id,
      sourceAmountMinor: 5000,
      destinationAmountMinor: 5000,
      rate: null,
      note: null,
      fee: null,
      ...at('2026-11-03'),
    },
    id(),
  );
  await session.refunds.record(
    {
      refundId: id(),
      walletId: cash.id,
      amountMinor: 550,
      originalTransactionId: bread.id,
      categoryId: null,
      appliedAmountMinor: null,
      rate: null,
      rateDate: null,
      note: 'stale',
      ...at('2026-11-04'),
    },
    id(),
  );
  await session.refunds.record(
    {
      refundId: id(),
      walletId: yen.id,
      amountMinor: 300,
      originalTransactionId: null,
      categoryId: groceries.id,
      appliedAmountMinor: null,
      rate: null,
      rateDate: null,
      note: null,
      ...at('2026-11-04'),
    },
    id(),
  );
  await session.movements.record(
    {
      movementId: id(),
      walletId: kwd.id,
      purpose: 'DEBT_BORROW',
      amountMinor: 2000,
      subject: null,
      note: 'loan',
      ...at('2026-11-05'),
    },
    id(),
  );
  await session.wallets.adjustBalance(cash.id, 200000, at('2026-11-06'), id());
  await session.wallets.correctOpening(yen.id, 1500, id());
  return ctx;
}

const balances = async (open: OpenProfile) =>
  Object.fromEntries(
    (await walletOverview(open)).active.map((s) => [
      `${s.wallet.name}|${s.wallet.currency}|${s.wallet.type}`,
      s.balanceMinor,
    ]),
  );

/** Rows without the ids that a round trip renews (wallet entries) and without voided rows. */
const comparable = async (open: OpenProfile) =>
  exportRows(await readExportData(open), 'en')
    .filter((r) => r.status !== 'voided')
    .map((r) => (r.type === 'opening' || r.type === 'adjustment' ? { ...r, id: '' } : r));

describe('export and import round trip (D1)', () => {
  it('an empty profile gets the same wallets, live records, values and balances', async () => {
    const a = await richProfile();
    const file = await exportCsv(a.deps, a.active);
    expect(file.fileName).toMatch(/^expense-planner-\d{4}-\d{2}-\d{2}\.csv$/);

    const b = await onboardedProfile();
    const plan = await planImport(b.active, file.text);
    expect(plan.counts).toEqual({ new: 14, duplicate: 0, skipped: 1, error: 0 });
    expect(plan.lines.find((l) => l.outcome.kind === 'skipped')?.outcome).toEqual({
      kind: 'skipped',
      reason: 'voided',
    });
    expect(plan.newWallets.map((w) => [w.name, w.currency, w.type, w.openingMinor])).toEqual([
      ['Cash, main', 'SAR', 'cash', 100000],
      ['Kuwait', 'KWD', 'bank', 5125],
      ['Card', 'SAR', 'credit', -25000],
      ['Yen', 'JPY', 'cash', 0],
    ]);
    expect(plan.newCategories).toEqual([
      { kind: 'expense', path: 'Groceries › Bakery "fresh"' },
    ]);
    const result = await applyImport(b.deps, b.active, plan);
    expect(result).toEqual({ imported: 14, failed: [] });

    expect(await balances(b.active)).toEqual(await balances(a.active));
    expect(await comparable(b.active)).toEqual(await comparable(a.active));
  });

  it('importing the same file again finds only duplicates, and a retry posts nothing twice', async () => {
    const a = await richProfile();
    const file = await exportCsv(a.deps, a.active);
    const b = await onboardedProfile();
    const plan = await planImport(b.active, file.text);
    await applyImport(b.deps, b.active, plan);
    const after = await readExportData(b.active);
    // The same plan again: every command replays its key.
    await applyImport(b.deps, b.active, plan);
    expect((await readExportData(b.active)).entries.length).toBe(after.entries.length);
    const again = await planImport(b.active, file.text);
    // Openings of existing wallets and the voided row are skipped; the rest are duplicates.
    expect(again.counts).toEqual({ new: 0, duplicate: 10, skipped: 5, error: 0 });
  });

  it('marks the export, which restarts the reminder count', async () => {
    const a = await richProfile();
    expect((await a.active.session.settings.exportStatus()).sinceExport).toBeGreaterThan(0);
    await exportCsv(a.deps, a.active);
    expect(await a.active.session.settings.exportStatus()).toEqual({
      lastExportAt: expect.stringMatching(/^2026-11-/),
      sinceExport: 0,
    });
  });
});

const HEADER = 'type,local_date,wallet,currency,amount,category,note,to_wallet,to_amount';

describe('import preview', () => {
  it('reports each problem row with its reason, and creates wallets and categories (D2)', async () => {
    const b = await onboardedProfile();
    const text = [
      HEADER,
      'expense,2026-11-02,Wallet A,SAR,12.5,Food › Snacks,first,,',
      'expense,2026-11-02,Wallet A,SAR,12.505,Groceries,,,',
      'expense,2026-13-40,Wallet A,SAR,1,Groceries,,,',
      'expense,2026-11-02,Wallet A,XXX,1,Groceries,,,',
      'expense,2026-11-02,Wallet A,USD,1,Groceries,,,',
      'expense,2026-11-02,Wallet A,SAR,1,,,,',
      'gift,2026-11-02,Wallet A,SAR,1,Groceries,,,',
      'transfer,2026-11-03,Wallet A,SAR,5,,,Wallet B,4',
      'transfer,2026-11-03,Wallet A,SAR,5,,,Wallet B,',
      'income,2026-11-01,Wallet A,SAR,100,Salary,,,',
    ].join('\n');
    const plan = await planImport(b.active, text);
    expect(
      plan.lines.map((l) => (l.outcome.kind === 'error' ? l.outcome.problem : l.outcome.kind)),
    ).toEqual([
      'new',
      'amount',
      'date',
      'currency',
      'walletCurrency',
      'category',
      'type',
      'toAmount',
      'new',
      'new',
    ]);
    expect(plan.newWallets.map((w) => w.name)).toEqual(['Wallet A', 'Wallet B']);
    expect(plan.newCategories).toEqual([
      { kind: 'expense', path: 'Food' },
      { kind: 'expense', path: 'Food › Snacks' },
    ]);
    expect(await applyImport(b.deps, b.active, plan)).toEqual({ imported: 3, failed: [] });
    const wallets = (await walletOverview(b.active)).active;
    const walletA = wallets.find((w) => w.wallet.name === 'Wallet A')!;
    expect(walletA.balanceMinor).toBe(10000 - 1250 - 500);
    expect((await walletDetail(b.active, walletA.wallet.id)).openingMinor).toBe(0);
    const names = (await b.active.session.categories.list()).map((c) => c.name);
    expect(names).toContain('Food');
    expect(names).toContain('Snacks');
  });

  it('flags a file without ids that matches existing records, and imports it only if asked', async () => {
    const b = await onboardedProfile();
    const text = `${HEADER}\nexpense,2026-11-02,Wallet A,SAR,12.5,Groceries,coffee,,\n`;
    await applyImport(b.deps, b.active, await planImport(b.active, text));
    const plan = await planImport(b.active, text);
    expect(plan.lines[0]!.outcome).toEqual({ kind: 'duplicate', reason: 'sameValues' });
    expect(await applyImport(b.deps, b.active, plan)).toEqual({ imported: 0, failed: [] });
    expect(await applyImport(b.deps, b.active, plan, new Set([2]))).toEqual({
      imported: 1,
      failed: [],
    });
    const wallet = (await walletOverview(b.active)).active[0]!;
    expect(wallet.balanceMinor).toBe(-2500);
  });

  it('refuses an empty file, a broken quote and missing columns', async () => {
    const b = await onboardedProfile();
    const problem = async (text: string) => {
      try {
        await planImport(b.active, text);
      } catch (error) {
        if (error instanceof ImportFileError) return error.problem;
        throw error;
      }
      return null;
    };
    expect(await problem('  ')).toBe('empty');
    expect(await problem('type,wallet\n"x')).toBe('syntax');
    expect(await problem('type,wallet,amount\nexpense,A,1')).toBe('columns');
  });

  it('reports a row the ledger refuses and imports the rest', async () => {
    const b = await onboardedProfile();
    const text = [
      'type,local_date,wallet,currency,amount,category,original_id',
      'expense,2026-11-02,Wallet A,SAR,10,Groceries,',
      `refund,2026-11-03,Wallet A,SAR,1,,${uuid(0xdead)}`,
    ].join('\n');
    const result = await applyImport(b.deps, b.active, await planImport(b.active, text));
    expect(result.imported).toBe(1);
    expect(result.failed).toEqual([{ line: 3, code: expect.any(String) }]);
  });
});
