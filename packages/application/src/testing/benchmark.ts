// EP-037: times the use cases the screens call, against real repositories and a large ledger.
// It measures data loading, not painting. Not for production use.
import type { Category, Uuid, Wallet } from '@expense-planner/contracts';
import { budgetMonth, currentMonth, openBudgetEditor, saveBudget } from '../budgets.ts';
import { dashboard } from '../dashboard.ts';
import { debtDashboard } from '../debtDashboard.ts';
import { debtEditor, paymentEditor, recordPayment, saveDebt } from '../debts.ts';
import { CSV_COLUMNS, exportRows, readExportData, xlsxSheetOf } from '../dataExport.ts';
import { ChangeEvents } from '../events.ts';
import { EMPTY_HISTORY_FILTER, transactionHistory } from '../history.ts';
import { createLocalProfile, startApp, type AppDeps, type OpenProfile } from '../onboarding.ts';
import type { ProfileSession, RegistryState } from '../ports.ts';
import { openRefundEditor, saveRefund } from '../refunds.ts';
import { statisticsView } from '../statistics.ts';
import { openTransactionEditor, saveTransaction } from '../transactions.ts';
import { createWallet, walletDetail, walletOverview } from '../wallets.ts';
import { encodeXlsx } from '../xlsx.ts';

export interface BenchmarkRow {
  op: string;
  runs: number;
  firstMs: number;
  p50Ms: number;
  p95Ms: number;
  /** The blueprint target this figure answers to, if any. */
  targetMs: number | null;
}

export interface BenchmarkReport {
  requestedEntries: number;
  seeded: { entries: number; transactions: number; transfers: number; refunds: number };
  seedMs: number;
  /** Every wallet's balance equals the sum of its ledger entries after the run. */
  balancesMatchLedger: boolean;
  rows: BenchmarkRow[];
}

export interface BenchmarkHost {
  entries: number;
  now(): number;
  ids: { newId(): Uuid };
  sessionFor(profileId: Uuid, deviceId: Uuid): Promise<ProfileSession>;
  seed(input: {
    profileId: Uuid;
    deviceId: Uuid;
    wallets: Wallet[];
    categories: Category[];
    endAt: string;
  }): Promise<BenchmarkReport['seeded']>;
  /** Empties the daily totals, as the migration leaves them (ADR-037). */
  clearDayTotals?(profileId: Uuid): Promise<void>;
  /** The old full-table read, for comparison. */
  fullScan(profileId: Uuid): Promise<unknown>;
  saveRuns?: number;
  loadRuns?: number;
  /** Stops repeating one operation after this long, once it has three runs. */
  opBudgetMs?: number;
  log?(line: string): void;
}

/** Nearest-rank percentile of sorted samples. */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] as number;
}

const round = (ms: number) => Math.round(ms * 10) / 10;

export async function runBenchmark(host: BenchmarkHost): Promise<BenchmarkReport> {
  const { ids } = host;
  const now = () => host.now();
  const iso = () => new Date().toISOString();
  const budget = host.opBudgetMs ?? 60_000;
  const saveRuns = host.saveRuns ?? 20;
  const loadRuns = host.loadRuns ?? 10;
  let state: RegistryState = {
    deviceId: null,
    activeProfileId: null,
    pendingProfileId: null,
    language: null,
    theme: null,
    appLock: null,
    reminders: null,
  };
  const deps: AppDeps = {
    registry: {
      load: () => Promise.resolve({ ...state }),
      update: (patch) => {
        state = { ...state, ...patch };
        return Promise.resolve();
      },
    },
    opener: {
      open: (profileId, deviceId) => host.sessionFor(profileId, deviceId),
      erase: () => Promise.reject(new Error('not used by the benchmark')),
    },
    ids,
    clock: { now: iso },
    events: new ChangeEvents(),
    deviceTimeZone: () => 'Asia/Riyadh',
  };
  const { deviceId } = await startApp(deps);
  const open: OpenProfile = await createLocalProfile(deps, deviceId, {
    name: '',
    locale: 'en',
    baseCurrency: 'SAR',
  });
  const { session } = open;
  const key = () => ids.newId();
  const wallet = (name: string, type: string, currency: string, openingBalance: string) =>
    createWallet(deps, open, { name, type, currency, openingBalance }, key());
  const cash = await wallet('Cash', 'cash', 'SAR', '100000');
  const bank = await wallet('Bank', 'bank', 'SAR', '100000');
  const card = await wallet('Card', 'credit', 'SAR', '0');
  const travel = await wallet('Travel', 'cash', 'USD', '10000');
  const categories = await session.categories.list({ includeArchived: true });
  const groceries = categories.find((c) => c.seedKey === 'groceries');
  if (!groceries) throw new Error('benchmark: no groceries category');
  for (const [i, c] of categories
    .filter((x) => x.kind === 'expense')
    .slice(0, 5)
    .entries()) {
    const editor = await openBudgetEditor(open, null);
    await saveBudget(deps, open, editor, {
      name: `Budget ${String(i)}`,
      amount: '5000',
      currency: 'SAR',
      categoryIds: [c.id],
    });
  }

  const seedStart = now();
  const seeded = await host.seed({
    profileId: open.profile.id,
    deviceId,
    wallets: [cash, bank, card, travel],
    categories,
    endAt: iso(),
  });
  const seedMs = round(now() - seedStart);
  host.log?.(`seeded ${String(seeded.entries)} entries in ${String(seedMs)} ms`);

  const rows: BenchmarkRow[] = [];
  const time = async (
    op: string,
    runs: number,
    targetMs: number | null,
    prepare: () => Promise<() => Promise<unknown>>,
  ) => {
    const samples: number[] = [];
    const started = now();
    while (samples.length < runs && (samples.length < 3 || now() - started < budget)) {
      const work = await prepare();
      const start = now();
      await work();
      samples.push(now() - start);
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const row: BenchmarkRow = {
      op,
      runs: samples.length,
      firstMs: round(samples[0] as number),
      p50Ms: round(percentile(sorted, 50)),
      p95Ms: round(percentile(sorted, 95)),
      targetMs,
    };
    rows.push(row);
    host.log?.(
      `${op}: p50 ${String(row.p50Ms)} p95 ${String(row.p95Ms)} (${String(row.runs)} runs)`,
    );
  };
  const loads = (fn: () => Promise<unknown>) => () => Promise.resolve(fn);

  const month = currentMonth(deps, open);
  const period = { from: `${month}-01`, to: `${month}-28` };
  const range = { kind: 'custom' as const, period };

  await time(
    'S02 dashboard',
    loadRuns,
    2000,
    loads(() => dashboard(deps, open, range, 'SAR')),
  );
  await time(
    'S08 budgets',
    loadRuns,
    2000,
    loads(() => budgetMonth(open, month)),
  );
  await time(
    'S10 statistics',
    loadRuns,
    2000,
    loads(() =>
      statisticsView(deps, open, {
        range,
        currency: 'SAR',
        walletIds: [],
        categoryIds: [],
        unit: 'month',
      }),
    ),
  );
  await time(
    'S10 this year',
    loadRuns,
    2000,
    loads(() =>
      statisticsView(deps, open, {
        range: { kind: 'thisYear' },
        currency: 'SAR',
        walletIds: [],
        categoryIds: [],
        unit: 'month',
      }),
    ),
  );
  // EP-057: S21 over the same ledger, with 20 debts each way of use and one payment each.
  for (let i = 0; i < 20; i++) {
    const debtForm = (await debtEditor(deps, open, { action: 'create' }))!;
    const debt = await saveDebt(
      deps,
      open,
      debtForm,
      {
        ...debtForm.initial,
        direction: i % 2 === 0 ? 'payable' : 'receivable',
        counterpartyName: `Debt ${String(i)}`,
        amount: '1000',
        currency: 'SAR',
        walletId: cash.id,
      },
      key(),
    );
    const payForm = (await paymentEditor(deps, open, debt.id))!;
    await recordPayment(
      deps,
      open,
      payForm,
      { ...payForm.initial, walletId: cash.id, amount: '100' },
      key(),
    );
  }
  await time(
    'S21 debts, this month',
    loadRuns,
    2000,
    loads(() => debtDashboard(deps, open, { range: { kind: 'thisMonth' }, currency: 'SAR' })),
  );
  await time(
    'S21 debts, all time',
    loadRuns,
    2000,
    loads(() => debtDashboard(deps, open, { range: { kind: 'allTime' }, currency: 'SAR' })),
  );
  if (host.clearDayTotals) {
    await host.clearDayTotals(open.profile.id);
    await time(
      'First load after update (fills totals)',
      1,
      null,
      loads(() => session.wallets.dayTotals()),
    );
  }
  await time(
    'S06 wallets',
    loadRuns,
    null,
    loads(() => walletOverview(open)),
  );
  await time(
    'S07 wallet',
    loadRuns,
    null,
    loads(() => walletDetail(open, cash.id)),
  );
  await time(
    'S03 first page',
    loadRuns,
    null,
    loads(() => transactionHistory(open, EMPTY_HISTORY_FILTER)),
  );
  await time(
    'S03 text filter',
    loadRuns,
    null,
    loads(() => transactionHistory(open, { ...EMPTY_HISTORY_FILTER, text: 'no such words' })),
  );
  await time(
    'S03 category drill-down',
    loadRuns,
    null,
    loads(() =>
      transactionHistory(open, {
        ...EMPTY_HISTORY_FILTER,
        from: period.from,
        to: period.to,
        types: ['expense', 'refund'],
        categoryIds: [groceries.id],
      }),
    ),
  );

  const expense = async (amount: string) => {
    const editor = await openTransactionEditor(deps, open, { action: 'create' });
    const form = { ...editor.form, amount, walletId: cash.id, categoryId: groceries.id };
    return { editor, form };
  };
  await time('Save expense', saveRuns, 500, async () => {
    const { editor, form } = await expense('12.50');
    return () => saveTransaction(deps, open, editor, form, key());
  });
  await time('Save edit (repost)', saveRuns, 500, async () => {
    const { editor, form } = await expense('20');
    const ref = await saveTransaction(deps, open, editor, form, key());
    const edit = await openTransactionEditor(deps, open, { action: 'edit', ref });
    return () => saveTransaction(deps, open, edit, { ...edit.form, amount: '25' }, key());
  });
  await time('Save refund', saveRuns, 500, async () => {
    const { editor, form } = await expense('30');
    const ref = await saveTransaction(deps, open, editor, form, key());
    const refund = await openRefundEditor(deps, open, { action: 'create', originalId: ref.id });
    return () => saveRefund(deps, open, refund, { ...refund.form, amount: '5' }, key());
  });

  const page = await session.transactions.listTransfersByOccurred({ limit: 1 });
  const transferId = page.items[0]?.id;
  const refunded = (await session.refunds.list())[0]?.originalTransactionId;
  await time(
    'Lookup: full table scan',
    loadRuns,
    null,
    loads(() => host.fullScan(open.profile.id)),
  );
  if (transferId) {
    await time(
      'Lookup: transfer with fee',
      loadRuns,
      null,
      loads(() => session.transactions.getTransfer(transferId)),
    );
  }
  await time(
    'Lookup: wallet in use',
    loadRuns,
    null,
    loads(() => session.wallets.inUse(cash.id)),
  );
  if (refunded) {
    await time(
      'Lookup: refunds of an expense',
      loadRuns,
      null,
      loads(() => session.refunds.listForOriginal(refunded)),
    );
  }
  await time(
    'Lookup: category in use',
    loadRuns,
    null,
    loads(() => session.categories.affectsRecords(groceries.id)),
  );

  // EP-066: the whole Excel export (read, rows, workbook), without saving or sharing the file.
  const labels = {
    sheet: 'Transactions',
    columns: Object.fromEntries(CSV_COLUMNS.map((c) => [c, c])) as Record<
      (typeof CSV_COLUMNS)[number],
      string
    >,
  };
  let workbookBytes = 0;
  let workbookRows = 0;
  await time(
    'Export Excel (build file)',
    3,
    null,
    loads(async () => {
      const rows = exportRows(await readExportData(open), 'en');
      const parts = encodeXlsx(xlsxSheetOf(rows, labels, 'en'));
      workbookRows = rows.length;
      workbookBytes = parts.reduce((n, p) => n + p.length, 0);
    }),
  );
  host.log?.(`Export Excel: ${String(workbookRows)} rows, ${(workbookBytes / 1e6).toFixed(1)} MB`);

  const overview = await walletOverview(open);
  let balancesMatchLedger = true;
  for (const { wallet: w, balanceMinor } of overview.active) {
    const entries = await session.wallets.entries(w.id);
    const sum = entries.reduce((total, e) => (e.affectsBalance ? total + e.deltaMinor : total), 0);
    if (sum !== balanceMinor) balancesMatchLedger = false;
  }
  return { requestedEntries: host.entries, seeded, seedMs, balancesMatchLedger, rows };
}
