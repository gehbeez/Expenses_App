// EP-037: S02, S06 and S10 read daily totals and one period's records (ADR-037). These tests
// check the figures against the full ledger and all records, as the screens used to read them.
import type { LedgerEntry, Transaction } from '@expense-planner/contracts';
import { walletBalance } from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import {
  createWallet,
  dashboard,
  openTransactionEditor,
  statisticsView,
  walletOverview,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x7000;
const next = () => uuid(n++);

/** Riyadh is UTC+3, so a local date can start on the UTC date before it. */
const atRiyadh = (date: string, hour: number) => ({
  occurredAt: new Date(Date.parse(`${date}T00:00:00.000Z`) + (hour - 3) * 3_600_000).toISOString(),
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
});

async function setup() {
  const ctx = await onboardedProfile();
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    next(),
  );
  const editor = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
  const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
  const { session } = ctx.active;
  const expense = (when: ReturnType<typeof atRiyadh>, amountMinor: number, affectsBalance = true) =>
    session.transactions.record(
      {
        transactionId: next(),
        kind: 'expense',
        walletId: cash.id,
        categoryId: groceries.category.id,
        amountMinor,
        note: null,
        priority: null,
        affectsBalance,
        inReports: true,
        ...when,
      },
      next(),
    );
  return { ...ctx, cash, groceries, session, expense };
}

const custom = (from: string, to: string) => ({ kind: 'custom', period: { from, to } }) as const;

describe('screens on daily totals and one period (EP-037)', () => {
  it('S06 balances equal the ledger after edits and voids', async () => {
    const { active, cash, session, expense } = await setup();
    const kept = await expense(atRiyadh('2026-10-05', 12), 1000);
    const voided = await expense(atRiyadh('2026-10-06', 12), 2500);
    await session.transactions.void(voided.id, voided.version, next());
    await expense(atRiyadh('2026-10-07', 12), 400, false);
    expect(kept.id).toBeTruthy();
    const overview = await walletOverview(active);
    const entries: LedgerEntry[] = await session.wallets.entries(cash.id);
    expect(overview.active[0]?.balanceMinor).toBe(walletBalance(entries, cash.id));
    expect(overview.active[0]?.balanceMinor).toBe(100000 - 1000);
  });

  it('S02 counts a record just inside each edge of the period, and none just outside', async () => {
    const { deps, active, cash, session, expense } = await setup();
    await expense(atRiyadh('2026-09-30', 23), 1); // the day before
    await expense(atRiyadh('2026-10-01', 0), 20); // 2026-09-30 in UTC, but inside locally
    await expense(atRiyadh('2026-10-31', 23), 300); // inside
    await expense(atRiyadh('2026-11-01', 0), 4000); // the day after
    const { summary } = await dashboard(deps, active, custom('2026-10-01', '2026-10-31'), 'SAR');
    expect(summary?.expenseMinor).toBe(320);
    const entries = await session.wallets.entries(cash.id);
    const sumTo = (test: (date: string) => boolean) =>
      entries.reduce((sum, e) => (test(e.occurredLocalDate) ? sum + e.deltaMinor : sum), 0);
    expect(summary?.openingMinor).toBe(sumTo((date) => date < '2026-10-01'));
    expect(summary?.closingMinor).toBe(sumTo((date) => date <= '2026-10-31'));
    expect(summary?.closingMinor).toBe(-321);
  });

  it('S02 and S10 report the same period figures', async () => {
    const { deps, active, expense } = await setup();
    await expense(atRiyadh('2026-10-10', 12), 700);
    await expense(atRiyadh('2026-08-10', 12), 900);
    const { summary } = await dashboard(deps, active, custom('2026-10-01', '2026-10-31'), 'SAR');
    const { stats } = await statisticsView(deps, active, {
      range: custom('2026-10-01', '2026-10-31'),
      currency: 'SAR',
      walletIds: [],
      categoryIds: [],
      unit: 'month',
    });
    expect(summary?.expenseMinor).toBe(700);
    expect(stats?.expenseMinor).toBe(700);
  });

  it('S10 averages start from the first entry of any wallet, even an excluded one', async () => {
    const { deps, active, expense } = await setup();
    await expense(atRiyadh('2020-03-05', 12), 500, false);
    const { stats } = await statisticsView(deps, active, {
      range: custom('2020-01-01', '2020-12-31'),
      currency: 'SAR',
      walletIds: [],
      categoryIds: [],
      unit: 'month',
    });
    expect(stats?.coverage?.from).toBe('2020-03-05');
  });

  it('the checklist finds a posted transaction behind a page of voided ones', async () => {
    const { deps, active, session, expense } = await setup();
    await expense(atRiyadh('2026-01-01', 12), 100);
    const voids: Transaction[] = [];
    for (let i = 0; i < 55; i += 1) {
      voids.push(await expense(atRiyadh('2026-10-10', 12), 100 + i));
    }
    for (const t of voids) await session.transactions.void(t.id, t.version, next());
    const view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist.steps.find((s) => s.id === 'expense')?.done).toBe(true);
  });

  it('the checklist step stays open when every transaction is voided', async () => {
    const { deps, active, session, expense } = await setup();
    const only = await expense(atRiyadh('2026-10-10', 12), 100);
    await session.transactions.void(only.id, only.version, next());
    const view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist.steps.find((s) => s.id === 'expense')?.done).toBe(false);
  });
});
