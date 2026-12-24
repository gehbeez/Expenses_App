// Batch 8: EP-056 commitments on Home and EP-053 Home preferences. Neither posts anything or
// changes a figure; preferences are one record per form factor, with a derived id (D3, D4).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { KNOWN_SCHEMA_VERSIONS, type CurrencyCode } from '@expense-planner/contracts';
import { dashboardPreferencesId } from '@expense-planner/domain';
import {
  BACKUP_FORMAT,
  HOME_SECTIONS,
  bytesSource,
  catchUpRecurring,
  createBackup,
  openBackup,
  resetData,
  restoreBackup,
  sealBackup,
  createWallet,
  dashboard,
  debtEditor,
  emptyRecurringForm,
  homeLayout,
  homePreferences,
  isDefaultHome,
  moveHomeSection,
  openRecurringEditor,
  resetHomePreferences,
  saveDebt,
  saveHomePreferences,
  saveRecurringRule,
  scheduleFieldsFor,
  walletDetail,
  type AppDeps,
  type CommitmentsWidgetView,
  type DashboardView,
  type RecurringForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xb800;
const key = () => uuid(n++);

const riyadh = (date: string, time = '10:00') =>
  new Date(Date.parse(`${date}T${time}:00.000+03:00`)).toISOString();

async function setup() {
  const ctx = await onboardedProfile();
  let now = riyadh('2026-11-04');
  const deps: AppDeps = { ...ctx.deps, clock: { now: () => now } };
  const at = (date: string, time?: string) => {
    now = riyadh(date, time);
  };
  const wallet = (name: string, currency = 'SAR') =>
    createWallet(
      deps,
      ctx.active,
      { name, type: 'cash', currency, openingBalance: '10000' },
      key(),
    );
  const cash = await wallet('Cash');
  const categories = await ctx.active.session.categories.list();
  const rent = categories.find((c) => c.seedKey === 'housing_rent')!;
  const salary = categories.find((c) => c.seedKey === 'salary')!;
  const rule = async (over: Partial<RecurringForm> = {}) => {
    const editor = await openRecurringEditor(deps, ctx.active, { action: 'create' });
    return saveRecurringRule(deps, ctx.active, editor, {
      ...emptyRecurringForm('2026-11-04', cash.id),
      title: 'Rent',
      amount: '300',
      categoryId: rent.id,
      ...over,
    });
  };
  const debt = async (
    name: string,
    amount: string,
    dueDate: string,
    currency: CurrencyCode = 'SAR',
  ) => {
    const editor = await debtEditor(deps, ctx.active, { action: 'create' });
    if (!editor) throw new Error('no editor');
    return saveDebt(
      deps,
      ctx.active,
      editor,
      { ...editor.initial, counterpartyName: name, amount, currency, dueDate, walletId: '' },
      key(),
    );
  };
  return { ...ctx, deps, at, wallet, cash, rent, salary, rule, debt };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

const view = (
  t: Ctx,
  currency: CurrencyCode | null = 'SAR',
  formFactor: 'phone' | 'desktop' = 'phone',
) => dashboard(t.deps, t.active, null, currency, { formFactor });

function commitments(v: DashboardView): CommitmentsWidgetView | null {
  const w = v.widgets.find((x) => x.id === 'commitments');
  return w ? w.data : null;
}

/** Ensures Home shows its summary rather than the checklist's empty state. */
async function withExpense(t: Ctx) {
  const { openTransactionEditor, saveTransaction } = await import('../src/index.ts');
  const editor = await openTransactionEditor(t.deps, t.active, { action: 'create' });
  await saveTransaction(
    t.deps,
    t.active,
    editor,
    { ...editor.form, amount: '1', walletId: t.cash.id, categoryId: t.rent.id },
    key(),
  );
}

describe('Coming up on Home (EP-056, D2)', () => {
  it('is not shown while nothing is coming up', async () => {
    const t = await setup();
    await withExpense(t);
    expect(commitments(await view(t))).toBeNull();
  });

  it('lists waiting confirmations first, then the next 7 days and debts due, at most five', async () => {
    const t = await setup();
    await withExpense(t);
    // Waiting: today's 09:00 has passed, so it is generated as pending (confirm-first).
    await t.rule({ title: 'Coffee', frequency: 'weekly', weekdays: [0, 3], amount: '20' });
    await t.rule({
      title: 'Salary',
      type: 'income',
      categoryId: t.salary.id,
      amount: '9000',
      ...scheduleFieldsFor('monthly', '2026-11-09'),
      startDate: '2026-11-09',
    });
    // Outside the 7 days: not listed.
    await t.rule({
      title: 'Insurance',
      ...scheduleFieldsFor('monthly', '2026-11-20'),
      startDate: '2026-11-20',
    });
    await t.debt('Khalid', '250', '2026-11-02');
    await t.debt('Sara', '100', '2026-11-06');
    await t.debt('Noor', '75', '2026-11-10');
    await t.debt('Later', '100', '2026-11-30');
    await catchUpRecurring(t.deps, t.active);
    const before = (await walletDetail(t.active, t.cash.id)).balanceMinor;
    const card = commitments(await view(t))!;
    expect(card.today).toBe('2026-11-04');
    expect(card.rows.map((r) => [r.kind, r.date, r.title, r.overdue])).toEqual([
      ['debt', '2026-11-02', 'Khalid', true],
      ['waiting', '2026-11-04', 'Coffee', false],
      ['debt', '2026-11-06', 'Sara', false],
      ['scheduled', '2026-11-08', 'Coffee', false],
      ['scheduled', '2026-11-09', 'Salary', false],
    ]);
    // Six things are coming up; the card shows five and says how many there are.
    expect(card.count).toBe(6);
    expect(card.rows[0]).toMatchObject({ amountMinor: 25000, direction: 'receivable', type: null });
    expect(card.rows[4]).toMatchObject({ amountMinor: 900000, type: 'income' });
    // Expected only: nothing changes a balance or a Home figure (EP-032).
    expect((await walletDetail(t.active, t.cash.id)).balanceMinor).toBe(before);
    const summary = (await view(t)).summary!;
    expect(summary.incomeMinor).toBe(0);
    expect(summary.expenseMinor).toBe(100);
  });

  it('follows the Home currency', async () => {
    const t = await setup();
    await withExpense(t);
    const usd = await t.wallet('Dollars', 'USD');
    await t.rule({ title: 'Hosting', walletId: usd.id, categoryId: t.rent.id });
    await t.debt('Omar', '40', '2026-11-05', 'USD');
    await catchUpRecurring(t.deps, t.active);
    expect(commitments(await view(t, 'SAR'))).toBeNull();
    const card = commitments(await view(t, 'USD'))!;
    expect(card.rows.map((r) => [r.title, r.currency])).toEqual([
      ['Hosting', 'USD'],
      ['Omar', 'USD'],
    ]);
  });

  it('a transfer between currencies shows its leaving amount', async () => {
    const t = await setup();
    await withExpense(t);
    const usd = await t.wallet('Dollars', 'USD');
    await t.rule({
      title: 'To dollars',
      type: 'transfer',
      categoryId: '',
      destinationWalletId: usd.id,
      amount: '375',
      startDate: '2026-11-06',
      ...scheduleFieldsFor('monthly', '2026-11-06'),
    });
    const card = commitments(await view(t))!;
    expect(card.rows).toEqual([
      expect.objectContaining({
        kind: 'scheduled',
        type: 'transfer',
        amountMinor: 37500,
        crossCurrency: true,
      }),
    ]);
  });
});

describe('Home preferences (EP-053, D3 to D6)', () => {
  it('starts with the defaults and no record', async () => {
    const t = await setup();
    const prefs = await homePreferences(t.active, 'phone');
    expect(prefs.version).toBeNull();
    expect(prefs.sections.map((s) => s.id)).toEqual([...HOME_SECTIONS]);
    expect(isDefaultHome(prefs)).toBe(true);
    expect(await t.active.session.dashboardPreferences.get('main', 'phone')).toBeNull();
  });

  it('hides and moves sections, per form factor, with one record each and a derived id', async () => {
    const t = await setup();
    await withExpense(t);
    const phone = await homePreferences(t.active, 'phone');
    const moved = moveHomeSection(phone, 'goals', -1)!;
    const sections = moved.map((s) => (s.id === 'categories' ? { ...s, visible: false } : s));
    const saved = await saveHomePreferences(t.deps, t.active, phone, { sections });
    expect(saved.version).toBe(0);
    expect(homeLayout(saved)).toEqual([
      'quickActions',
      'commitments',
      'wallets',
      'trend',
      'recent',
      'budgetsMonth',
      'savings',
      'priorities',
      'goals',
      'debts',
    ]);
    // A hidden widget is not computed.
    expect((await view(t, 'SAR', 'phone')).widgets.map((w) => w.id)).not.toContain('categories');
    // The desktop set is its own.
    const desktop = await homePreferences(t.active, 'desktop');
    expect(isDefaultHome(desktop)).toBe(true);
    expect((await view(t, 'SAR', 'desktop')).widgets.map((w) => w.id)).toContain('categories');
    const record = await t.active.session.dashboardPreferences.get('main', 'phone');
    expect(record!.id).toBe(dashboardPreferencesId(t.active.profile.id, 'main', 'phone'));
    expect(record!.id).not.toBe(dashboardPreferencesId(t.active.profile.id, 'main', 'desktop'));
  });

  it('on desktop, a section moves only within its column', async () => {
    const t = await setup();
    const desktop = await homePreferences(t.active, 'desktop');
    // Recent is second in the side column: up swaps it with Coming up, not with Trend.
    const up = moveHomeSection(desktop, 'recent', -1)!;
    expect(homeLayout({ ...desktop, sections: up }, 'side').slice(0, 2)).toEqual([
      'recent',
      'commitments',
    ]);
    expect(homeLayout({ ...desktop, sections: up }, 'main')).toEqual(homeLayout(desktop, 'main'));
    // Commitments is first in its column, Quick actions first in the main one.
    expect(moveHomeSection(desktop, 'commitments', -1)).toBeNull();
    expect(moveHomeSection(desktop, 'quickActions', -1)).toBeNull();
    expect(moveHomeSection(desktop, 'goals', 1)).toBeNull();
    // On a phone the same move crosses what are columns on desktop.
    const phone = await homePreferences(t.active, 'phone');
    const phoneUp = moveHomeSection(phone, 'recent', -1)!;
    expect(phoneUp.map((s) => s.id).slice(4, 6)).toEqual(['recent', 'trend']);
  });

  it('opens with the default period and currency, which a visit can still change', async () => {
    const t = await setup();
    await withExpense(t);
    await t.wallet('Dollars', 'USD');
    const prefs = await homePreferences(t.active, 'phone');
    await saveHomePreferences(t.deps, t.active, prefs, {
      defaultPeriod: 'week',
      defaultCurrency: 'USD',
    });
    const v = await view(t, null, 'phone');
    expect(v.period).toEqual({ kind: 'week' });
    expect(v.summary!.currency).toBe('USD');
    expect(v.summary!.period).toEqual({ from: '2026-11-01', to: '2026-11-07' });
    const visit = await dashboard(t.deps, t.active, { kind: 'month' }, 'SAR', {
      formFactor: 'phone',
    });
    expect(visit.summary!.currency).toBe('SAR');
    expect(visit.summary!.period.from).toBe('2026-11-01');
    expect(visit.summary!.period.to).toBe('2026-11-30');
    // A preferred currency with no wallet left falls back to the base currency.
    const desktop = await homePreferences(t.active, 'desktop');
    await saveHomePreferences(t.deps, t.active, desktop, { defaultCurrency: 'EUR' });
    expect((await view(t, null, 'desktop')).summary!.currency).toBe('SAR');
  });

  it('keeps sections from a newer app, and Restore default keeps them too (ADR-018)', async () => {
    const t = await setup();
    const prefs = await homePreferences(t.active, 'phone');
    await t.active.session.dashboardPreferences.set(
      {
        dashboardId: 'main',
        formFactor: 'phone',
        sections: [
          { id: 'goals', visible: true, order: 0 },
          { id: 'installments', visible: true, order: 1 },
          { id: 'quickActions', visible: false, order: 2 },
        ],
        defaultPeriod: 'week',
        defaultCurrency: null,
      },
      prefs.version,
    );
    const read = await homePreferences(t.active, 'phone');
    expect(read.sections.map((s) => s.id)).not.toContain('installments');
    // Stored sections keep their order; the ones the record does not list follow their
    // default neighbours.
    expect(read.sections.slice(0, 5).map((s) => s.id)).toEqual([
      'goals',
      'quickActions',
      'commitments',
      'wallets',
      'categories',
    ]);
    expect(read.sections.find((s) => s.id === 'quickActions')).toEqual({
      id: 'quickActions',
      visible: false,
    });
    const moved = await saveHomePreferences(t.deps, t.active, read, {
      sections: moveHomeSection(read, 'debts', -1)!,
    });
    const stored = await t.active.session.dashboardPreferences.get('main', 'phone');
    expect(stored!.sections).toContainEqual({ id: 'installments', visible: true, order: 1 });
    const reset = await resetHomePreferences(t.deps, t.active, moved);
    expect(isDefaultHome(reset)).toBe(true);
    const after = await t.active.session.dashboardPreferences.get('main', 'phone');
    expect(after!.sections).toContainEqual({ id: 'installments', visible: true, order: 1 });
    expect(after!.defaultPeriod).toBe('month');
  });

  it('a save from a stale read is refused, and changes nothing', async () => {
    const t = await setup();
    const prefs = await homePreferences(t.active, 'phone');
    await saveHomePreferences(t.deps, t.active, prefs, { defaultPeriod: 'week' });
    await expect(
      saveHomePreferences(t.deps, t.active, prefs, { defaultPeriod: 'month' }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect((await homePreferences(t.active, 'phone')).defaultPeriod).toBe('week');
  });
});

describe('Preferred dashboard (F-15.16; owner, 2026-12-24, D1 to D4)', () => {
  it('is Home by default, and is saved per form factor in the Home record', async () => {
    const t = await setup();
    const phone = await homePreferences(t.active, 'phone');
    expect(phone.preferredDashboard).toBeNull();
    await saveHomePreferences(t.deps, t.active, phone, { preferredDashboard: 'S10' });
    expect((await homePreferences(t.active, 'phone')).preferredDashboard).toBe('S10');
    expect((await homePreferences(t.active, 'desktop')).preferredDashboard).toBeNull();
    const stored = await t.active.session.dashboardPreferences.get('main', 'phone');
    expect(stored!.preferredDashboard).toBe('S10');
    // A new top-level optional field: the schema version stays (ADR-051).
    expect(stored!.schemaVersion).toBe(KNOWN_SCHEMA_VERSIONS.dashboard_preferences);
    expect(stored!.schemaVersion).toBe(1);
  });

  it('other Home changes and Restore default keep it', async () => {
    const t = await setup();
    let prefs = await homePreferences(t.active, 'phone');
    prefs = await saveHomePreferences(t.deps, t.active, prefs, { preferredDashboard: 'S27' });
    prefs = await saveHomePreferences(t.deps, t.active, prefs, { defaultPeriod: 'week' });
    expect(prefs.preferredDashboard).toBe('S27');
    prefs = await resetHomePreferences(t.deps, t.active, prefs);
    expect(prefs.preferredDashboard).toBe('S27');
    expect(isDefaultHome(prefs)).toBe(true);
  });

  it('back to Home leaves the field out, as before F-15.16', async () => {
    const t = await setup();
    const prefs = await homePreferences(t.active, 'phone');
    const set = await saveHomePreferences(t.deps, t.active, prefs, { preferredDashboard: 'S21' });
    const home = await saveHomePreferences(t.deps, t.active, set, { preferredDashboard: null });
    expect(home.preferredDashboard).toBeNull();
    const stored = await t.active.session.dashboardPreferences.get('main', 'phone');
    expect('preferredDashboard' in stored!).toBe(false);
  });

  it('keeps a screen this app does not offer, from a newer app (ADR-018)', async () => {
    const t = await setup();
    const prefs = await homePreferences(t.active, 'phone');
    const newer = await saveHomePreferences(t.deps, t.active, prefs, { preferredDashboard: 'S99' });
    expect(newer.preferredDashboard).toBe('S99');
    const moved = await saveHomePreferences(t.deps, t.active, newer, {
      sections: moveHomeSection(newer, 'debts', -1)!,
    });
    expect(moved.preferredDashboard).toBe('S99');
  });

  it('is refused unless it names a screen id, and nothing is stored', async () => {
    const t = await setup();
    const prefs = await homePreferences(t.active, 'phone');
    await expect(
      saveHomePreferences(t.deps, t.active, prefs, { preferredDashboard: '/more/statistics' }),
    ).rejects.toThrow();
    expect(await t.active.session.dashboardPreferences.get('main', 'phone')).toBeNull();
  });
});

describe('Home preferences in backups (D6, format 6)', () => {
  const PASS = 'correct horse battery';
  const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

  it('a restore gives back the Home of each form factor', async () => {
    const a = await setup();
    // Home preferences came with format 6; later formats keep them (EP-038 PR B: format 7).
    expect(BACKUP_FORMAT).toBeGreaterThanOrEqual(6);
    const phone = await homePreferences(a.active, 'phone');
    await saveHomePreferences(a.deps, a.active, phone, {
      sections: moveHomeSection(phone, 'goals', -1)!,
      defaultPeriod: 'week',
    });
    const opened = await openBackup(
      bytesSource((await createBackup(a.deps, a.active, PASS, crypto)).parts),
      PASS,
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0xb80000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    const back = await homePreferences(restored, 'phone');
    expect(back.defaultPeriod).toBe('week');
    expect(homeLayout(back).slice(-2)).toEqual(['goals', 'debts']);
    expect(isDefaultHome(await homePreferences(restored, 'desktop'))).toBe(true);
  });

  it('a backup made before Home preferences restores with the default Home', async () => {
    const a = await setup();
    const phone = await homePreferences(a.active, 'phone');
    await saveHomePreferences(a.deps, a.active, phone, { defaultPeriod: 'week' });
    const snapshot = await a.active.session.snapshot();
    const records: Record<string, unknown> = { ...snapshot.records };
    const versions: Record<string, number> = { ...KNOWN_SCHEMA_VERSIONS };
    // A format 2 file (one sealed body), as `sealBackup` writes; formats 3 to 5 differ only in
    // their segments and tables, and none of them holds the table.
    for (const table of [
      'dashboard_preferences',
      'tags',
      'events',
      'goals',
      'goal_entries',
      'attachments',
    ]) {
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
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0xb90000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, await openBackup(text, PASS));
    expect(isDefaultHome(await homePreferences(restored, 'phone'))).toBe(true);
  });
});
