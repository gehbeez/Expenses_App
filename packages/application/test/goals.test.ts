// EP-095: savings goals (ADR-041). A goal only tracks: its progress equals its wallets' S06
// balances or its set-aside total, and no goal action posts, changes a balance, a report or CSV.
import { randomBytes } from 'node:crypto';
import { KNOWN_SCHEMA_VERSIONS } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  addGoalEntry,
  bytesSource,
  completeGoal,
  createBackup,
  createWallet,
  dashboard,
  deleteGoal,
  deleteGoalEntry,
  exportCsv,
  goalDetail,
  goalIssueOf,
  goalsView,
  openBackup,
  openGoalEditor,
  goalWalletOptions,
  reopenGoal,
  resetData,
  restoreBackup,
  saveGoal,
  sealBackup,
  walletOverview,
  type GoalForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

const PASS = 'correct horse battery';
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };
const TODAY = '2026-11-19';

let n = 0xf000;
const key = () => uuid(n++);

async function setup(firstId = 1) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId);
  const { deps, active } = ctx;
  const wallet = (name: string, currency: 'SAR' | 'USD', openingBalance: string) =>
    createWallet(deps, active, { name, type: 'cash', currency, openingBalance }, key());
  const trip = await wallet('Trip', 'SAR', '3000');
  const cash = await wallet('Cash', 'SAR', '500');
  const usd = await wallet('Dollars', 'USD', '100');
  return { ...ctx, trip, cash, usd };
}

const form = (changes: Partial<GoalForm>): GoalForm => ({
  name: 'Trip',
  amount: '5000',
  currency: 'SAR',
  targetDate: '2027-06-30',
  source: 'wallets',
  walletIds: [],
  ...changes,
});

/** What must not change: balances, ledger entries and the CSV of records. */
async function moneyState(s: Awaited<ReturnType<typeof setup>>) {
  const overview = await walletOverview(s.active);
  const snapshot = await s.active.session.snapshot();
  return {
    balances: overview.active.map((w) => [w.wallet.name, w.balanceMinor]),
    totals: overview.totals,
    entries: snapshot.entries.length,
    csv: (await exportCsv(s.deps, s.active)).text,
  };
}

describe('EP-095: savings goals', () => {
  it('follows its wallets: progress equals their S06 balances (D2, D3)', async () => {
    const s = await setup();
    const before = await moneyState(s);
    const goal = await saveGoal(
      s.deps,
      s.active,
      { id: key(), version: null },
      form({
        walletIds: [s.trip.id, s.cash.id],
      }),
    );
    const view = await goalsView(s.active, TODAY);
    const [summary] = view.active;
    const overview = await walletOverview(s.active);
    const balanceOf = (id: string) => overview.active.find((w) => w.wallet.id === id)!.balanceMinor;
    expect(summary!.goal.id).toBe(goal.id);
    expect(summary!.progress.savedMinor).toBe(balanceOf(s.trip.id) + balanceOf(s.cash.id));
    expect(summary!.progress).toMatchObject({ savedMinor: 350000, percent: 70, leftMinor: 150000 });
    // November 2026 to June 2027: 8 months; 1,500.00 / 8 = 187.50.
    expect(summary!.need).toEqual({ kind: 'perMonth', amountMinor: 18750, months: 8 });
    expect(await moneyState(s)).toEqual(before);
  });

  it('offers only wallets in its currency, and says which goal already uses one (D3, D4)', async () => {
    const s = await setup();
    await saveGoal(
      s.deps,
      s.active,
      { id: key(), version: null },
      form({ walletIds: [s.trip.id] }),
    );
    const editor = await openGoalEditor(s.active, null);
    const options = goalWalletOptions(editor, 'SAR');
    expect(options.map((o) => o.wallet.name)).toEqual(['Trip', 'Cash']);
    expect(options.find((o) => o.wallet.id === s.trip.id)!.usedBy).toBe('Trip');
    expect(goalWalletOptions(editor, 'USD').map((o) => o.wallet.name)).toEqual(['Dollars']);
    const refused = await saveGoal(
      s.deps,
      s.active,
      { id: key(), version: null },
      form({
        name: 'Car',
        walletIds: [s.trip.id],
      }),
    ).catch((e: unknown) => e);
    expect(goalIssueOf(refused)).toBe('walletInUse');
    const other = await saveGoal(
      s.deps,
      s.active,
      { id: key(), version: null },
      form({
        walletIds: [s.usd.id],
      }),
    ).catch((e: unknown) => e);
    expect(goalIssueOf(other)).toBe('walletCurrency');
  });

  it('checks the form and names the first problem', async () => {
    const s = await setup();
    const issue = (f: Partial<GoalForm>) =>
      saveGoal(s.deps, s.active, { id: key(), version: null }, form(f)).catch((e: unknown) =>
        goalIssueOf(e),
      );
    expect(await issue({ name: ' ' })).toBe('name');
    expect(await issue({ amount: '0' })).toBe('amount');
    expect(await issue({ amount: '1.234' })).toBe('amount');
    expect(await issue({ targetDate: '2027-13-01' })).toBe('targetDate');
    expect(await issue({ walletIds: [] })).toBe('wallets');
  });

  it('set aside by hand: entries add and take back, never below zero, and move no money (D5)', async () => {
    const s = await setup();
    const before = await moneyState(s);
    const goal = await saveGoal(
      s.deps,
      s.active,
      { id: key(), version: null },
      form({
        name: 'Gift',
        amount: '1000',
        targetDate: '',
        source: 'manual',
      }),
    );
    const entry = (direction: 'add' | 'takeBack', amount: string) =>
      addGoalEntry(s.deps, s.active, goal, key(), { direction, amount, date: TODAY, note: '' });
    const first = await entry('add', '400');
    await entry('takeBack', '150');
    expect(goalIssueOf(await entry('takeBack', '250.01').catch((e: unknown) => e))).toBe(
      'belowZero',
    );
    const detail = await goalDetail(s.active, goal.id, TODAY);
    expect(detail.progress).toMatchObject({ savedMinor: 25000, percent: 25, leftMinor: 75000 });
    expect(detail.need).toEqual({ kind: 'none' });
    expect(detail.entries.map((e) => e.amountMinor)).toEqual([-15000, 40000]);
    expect(
      goalIssueOf(await deleteGoalEntry(s.deps, s.active, first).catch((e: unknown) => e)),
    ).toBe('belowZero');
    expect(await moneyState(s)).toEqual(before);
  });

  it('reached keeps tracking; complete frees its wallets; reopen and delete (D7)', async () => {
    const s = await setup();
    const goal = await saveGoal(
      s.deps,
      s.active,
      { id: key(), version: null },
      form({
        amount: '2000',
        walletIds: [s.trip.id],
      }),
    );
    let [summary] = (await goalsView(s.active, TODAY)).active;
    expect(summary!.progress).toMatchObject({ reached: true, percent: 150, leftMinor: 0 });
    expect(summary!.need).toEqual({ kind: 'reached' });
    const done = await completeGoal(s.deps, s.active, goal);
    const view = await goalsView(s.active, TODAY);
    expect(view.active).toEqual([]);
    expect(view.completed.map((c) => c.goal.id)).toEqual([goal.id]);
    // Its wallet is free for another goal now.
    const car = await saveGoal(
      s.deps,
      s.active,
      { id: key(), version: null },
      form({
        name: 'Car',
        walletIds: [s.trip.id],
      }),
    );
    expect(goalIssueOf(await reopenGoal(s.deps, s.active, done).catch((e: unknown) => e))).toBe(
      'walletInUse',
    );
    await deleteGoal(s.deps, s.active, car);
    const reopened = await reopenGoal(s.deps, s.active, done);
    [summary] = (await goalsView(s.active, TODAY)).active;
    expect(summary!.goal.id).toBe(reopened.id);
    const before = await moneyState(s);
    await deleteGoal(s.deps, s.active, reopened);
    expect(await goalsView(s.active, TODAY)).toEqual({ active: [], completed: [] });
    expect(await moneyState(s)).toEqual(before);
  });

  it('a deleted linked wallet counts as zero and is named as deleted (D8)', async () => {
    const s = await setup();
    const empty = await createWallet(
      s.deps,
      s.active,
      { name: 'Spare', type: 'cash', currency: 'SAR', openingBalance: '0' },
      key(),
    );
    await saveGoal(
      s.deps,
      s.active,
      { id: key(), version: null },
      form({
        walletIds: [s.trip.id, empty.id],
      }),
    );
    await s.active.session.wallets.delete(empty.id, empty.version);
    const [summary] = (await goalsView(s.active, TODAY)).active;
    expect(summary!.wallets.map((w) => [w.walletId, w.deleted, w.balanceMinor])).toEqual([
      [s.trip.id, false, 300000],
      [empty.id, true, 0],
    ]);
    expect(summary!.progress.savedMinor).toBe(300000);
  });

  it('a repeated save creates one goal, and a stale save is a conflict', async () => {
    const s = await setup();
    const id = key();
    const goal = await saveGoal(
      s.deps,
      s.active,
      { id, version: null },
      form({ walletIds: [s.trip.id] }),
    );
    await saveGoal(s.deps, s.active, { id, version: null }, form({ walletIds: [s.trip.id] }));
    expect((await goalsView(s.active, TODAY)).active).toHaveLength(1);
    await saveGoal(
      s.deps,
      s.active,
      { id, version: goal.version },
      form({
        name: 'Trip 2027',
        walletIds: [s.trip.id],
      }),
    );
    const stale = await saveGoal(
      s.deps,
      s.active,
      { id, version: goal.version },
      form({
        walletIds: [s.trip.id],
      }),
    ).catch((e: unknown) => e);
    expect(goalIssueOf(stale)).toBe('conflict');
  });
});

describe('EP-095: goals in backups (format 4)', () => {
  it('restores goals and set-aside entries on another device', async () => {
    const a = await setup();
    const linked = await saveGoal(
      a.deps,
      a.active,
      { id: key(), version: null },
      form({
        walletIds: [a.trip.id],
      }),
    );
    const manual = await saveGoal(
      a.deps,
      a.active,
      { id: key(), version: null },
      form({
        name: 'Gift',
        source: 'manual',
        targetDate: '',
      }),
    );
    await addGoalEntry(a.deps, a.active, manual, key(), {
      direction: 'add',
      amount: '120',
      date: TODAY,
      note: 'Bonus',
    });
    const opened = await openBackup(
      bytesSource((await createBackup(a.deps, a.active, PASS, crypto)).parts),
      PASS,
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x960000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    const view = await goalsView(restored, TODAY);
    expect(view.active.map((g) => [g.goal.id, g.progress.savedMinor])).toEqual([
      [linked.id, 300000],
      [manual.id, 12000],
    ]);
  });

  it('restores a backup made before goals with none', async () => {
    const a = await setup();
    await saveGoal(
      a.deps,
      a.active,
      { id: key(), version: null },
      form({ walletIds: [a.trip.id] }),
    );
    const snapshot = await a.active.session.snapshot();
    const records: Record<string, unknown> = { ...snapshot.records };
    const versions: Record<string, number> = { ...KNOWN_SCHEMA_VERSIONS };
    for (const table of ['goals', 'goal_entries', 'attachments']) {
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
      { format: 2, tableVersions: versions, createdAt: '2026-11-15T09:00:00.000Z' },
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x970000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, await openBackup(text, PASS));
    expect(await goalsView(restored, TODAY)).toEqual({ active: [], completed: [] });
    expect((await walletOverview(restored)).active).toHaveLength(3);
  });
});

describe('EP-095: the Home Goals card (D9)', () => {
  it('shows only while an active goal exists, in the S02 currency, at most three', async () => {
    const s = await setup();
    const card = async (currency: 'SAR' | 'USD') => {
      const view = await dashboard(
        s.deps,
        s.active,
        { kind: 'custom', period: { from: '2026-11-01', to: '2026-11-30' } },
        currency,
      );
      const found = view.widgets.find((w) => w.id === 'goals');
      return found?.id === 'goals' ? found.data : null;
    };
    expect(await card('SAR')).toBeNull();
    const ids: string[] = [];
    for (const name of ['A', 'B', 'C', 'D']) {
      const goal = await saveGoal(
        s.deps,
        s.active,
        { id: key(), version: null },
        form({ name, source: 'manual', targetDate: '' }),
      );
      ids.push(goal.id);
    }
    const shown = await card('SAR');
    expect(shown?.count).toBe(4);
    expect(shown?.goals.map((g) => g.goal.name)).toEqual(['A', 'B', 'C']);
    expect(await card('USD')).toBeNull();
    for (const id of ids) {
      const goal = (await goalsView(s.active, null)).active.find((g) => g.goal.id === id)!.goal;
      await completeGoal(s.deps, s.active, goal);
    }
    expect(await card('SAR')).toBeNull();
  });
});
