// EP-024 S16 settings: report settings change figures everywhere and never a balance; base
// currency is display only; theme and reset (F-17.03 to F-17.06, F-17.12).
import { describe, expect, it } from 'vitest';
import {
  budgetMonth,
  changeBaseCurrency,
  changeReportSetting,
  changeTheme,
  createWallet,
  changeHijriDates,
  dashboard,
  hijriDates,
  historyDays,
  openTransactionEditor,
  reportSettings,
  resetData,
  saveBudget,
  saveTransaction,
  settingsView,
  startApp,
  statisticsView,
  transactionHistory,
  walletDetail,
  type TransactionForm,
} from '../src/index.ts';
import { EMPTY_HISTORY_FILTER } from '@expense-planner/contracts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let keys = 0xa000;
const key = () => uuid(keys++);

async function setup() {
  const ctx = await onboardedProfile();
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const editor = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
  const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
  const add = async (over: Partial<TransactionForm>) => {
    const fresh = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
    return saveTransaction(
      ctx.deps,
      ctx.active,
      fresh,
      { ...fresh.form, walletId: cash.id, categoryId: groceries.category.id, ...over },
      key(),
    );
  };
  return { ...ctx, cash, groceries: groceries.category.id, add };
}

const stats = (ctx: Awaited<ReturnType<typeof setup>>) =>
  statisticsView(ctx.deps, ctx.active, {
    range: { kind: 'thisMonth' },
    currency: 'SAR',
    walletIds: [],
    categoryIds: [],
    unit: 'day',
  });

describe('S16 report settings (EP-024)', () => {
  it('starts with the defaults: include excluded entries, 80%, Sunday', async () => {
    const { active } = await onboardedProfile();
    expect(await settingsView(active)).toEqual({
      locale: 'en',
      baseCurrency: 'SAR',
      includeBalanceExcluded: true,
      approachingPercent: 80,
      weekStart: 0,
      hijri: false,
      lastExportAt: null,
    });
  });

  it('"Include balance-excluded entries" changes S02, S03, S08 and S10, never the balance', async () => {
    const ctx = await setup();
    const { deps, active, cash, groceries, add } = ctx;
    await add({ amount: '40' });
    await add({ amount: '60', excludeFromBalance: true });
    await saveBudget(
      deps,
      active,
      { budget: null },
      { name: 'Food', amount: '500', currency: 'SAR', categoryIds: [groceries] },
    );
    const figures = async () => {
      const history = await transactionHistory(active, EMPTY_HISTORY_FILTER, null);
      return {
        dashboard: (await dashboard(deps, active, { kind: 'month' }, 'SAR')).summary!.expenseMinor,
        statistics: (await stats(ctx)).stats!.expenseMinor,
        budget: (await budgetMonth(active, '2026-11')).cards[0]!.spentMinor,
        history: historyDays([history])[0]!.totals,
        balance: (await walletDetail(active, cash.id)).balanceMinor,
      };
    };
    const included = await figures();
    expect(included).toMatchObject({
      dashboard: 10000,
      statistics: 10000,
      budget: 10000,
      balance: 100000 - 4000,
    });
    await changeReportSetting(deps, active, { includeBalanceExcluded: false });
    expect((await reportSettings(active.session)).reporting.includeBalanceExcluded).toBe(false);
    const excluded = await figures();
    expect(excluded).toMatchObject({
      dashboard: 4000,
      statistics: 4000,
      budget: 4000,
      balance: 100000 - 4000,
    });
    expect(excluded.history).not.toEqual(included.history);
    expect(JSON.stringify(excluded.history)).toContain('4000');
  });

  it('the approaching threshold moves budget status; exceeded stays at 100%', async () => {
    const { deps, active, groceries, add } = await setup();
    await add({ amount: '65' });
    await saveBudget(
      deps,
      active,
      { budget: null },
      { name: 'Food', amount: '100', currency: 'SAR', categoryIds: [groceries] },
    );
    const status = async () => (await budgetMonth(active, '2026-11')).cards[0]!.status;
    expect(await status()).toBe('onTrack');
    await changeReportSetting(deps, active, { approachingPercent: 60 });
    expect(await status()).toBe('approaching');
    await add({ amount: '35' });
    expect(await status()).toBe('exceeded');
    const widget = (await dashboard(deps, active, { kind: 'month' }, 'SAR')).widgets.find(
      (w) => w.id === 'budgetsMonth',
    );
    expect(widget?.data).toMatchObject({ status: 'exceeded', exceeded: 1 });
    await expect(changeReportSetting(deps, active, { approachingPercent: 99 })).rejects.toThrow(
      RangeError,
    );
    expect((await settingsView(active)).approachingPercent).toBe(60);
  });

  it('the start of week changes only the S02 "This week" range', async () => {
    // The test clock starts on Wednesday 2026-11-04.
    const { deps, active } = await setup();
    const week = async () => (await dashboard(deps, active, { kind: 'week' }, 'SAR')).summary!;
    expect((await week()).period).toEqual({ from: '2026-11-01', to: '2026-11-07' });
    await changeReportSetting(deps, active, { weekStart: 1 });
    expect((await week()).period).toEqual({ from: '2026-11-02', to: '2026-11-08' });
    await changeReportSetting(deps, active, { weekStart: 6 });
    expect((await week()).period).toEqual({ from: '2026-10-31', to: '2026-11-06' });
    await expect(
      changeReportSetting(deps, active, { weekStart: 3 as unknown as 0 }),
    ).rejects.toThrow(RangeError);
  });

  it('emits a settings change, so screens refresh', async () => {
    const { deps, active, emitted } = await onboardedProfile();
    await changeReportSetting(deps, active, { weekStart: 1 });
    expect(emitted).toEqual([['settings']]);
  });
});

describe('Hijri dates (EP-096)', () => {
  it('is off by default, turns on and off, and changes no figure or stored date', async () => {
    const { deps, active, add } = await setup();
    await add({ amount: '40' });
    const before = {
      month: await dashboard(deps, active, { kind: 'month' }, 'SAR'),
      history: await transactionHistory(active, EMPTY_HISTORY_FILTER),
    };
    expect(await hijriDates(active.session)).toBe(false);
    await changeHijriDates(deps, active, true);
    expect(await hijriDates(active.session)).toBe(true);
    expect((await settingsView(active)).hijri).toBe(true);
    expect(await dashboard(deps, active, { kind: 'month' }, 'SAR')).toEqual(before.month);
    expect(await transactionHistory(active, EMPTY_HISTORY_FILTER)).toEqual(before.history);
    await changeHijriDates(deps, active, false);
    expect(await hijriDates(active.session)).toBe(false);
  });

  it('reads an unknown value as off, and emits a settings change', async () => {
    const { deps, active, emitted } = await onboardedProfile();
    await active.session.settings.set('display.hijri', 'maybe');
    expect(await hijriDates(active.session)).toBe(false);
    await changeHijriDates(deps, active, true);
    expect(emitted).toEqual([['settings']]);
  });
});

describe('base currency (F-17.04)', () => {
  it('changes the profile only: no wallet, entry or balance changes', async () => {
    const { deps, active, cash, add } = await setup();
    await add({ amount: '40' });
    const before = await walletDetail(active, cash.id);
    const profile = await changeBaseCurrency(deps, active, 'EGP');
    expect(profile.baseCurrency).toBe('EGP');
    expect((await settingsView(active)).baseCurrency).toBe('EGP');
    const after = await walletDetail(active, cash.id);
    expect(after.wallet).toEqual(before.wallet);
    expect(after.history).toEqual(before.history);
    expect(after.balanceMinor).toBe(before.balanceMinor);
    // Unchanged: nothing written.
    expect(await changeBaseCurrency(deps, active, 'EGP')).toEqual(profile);
  });
});

describe('theme and reset', () => {
  it('saves the theme on the device registry', async () => {
    const { deps } = await onboardedProfile();
    await changeTheme(deps, 'dark');
    expect((await deps.registry.load()).theme).toBe('dark');
  });

  it('Reset data erases the profile database and the registry; the app starts at S01', async () => {
    const { deps, active, add } = await setup();
    await add({ amount: '40' });
    await changeTheme(deps, 'dark');
    await resetData(deps, active);
    expect(await deps.registry.load()).toEqual({
      deviceId: null,
      activeProfileId: null,
      pendingProfileId: null,
      language: null,
      theme: null,
      appLock: null,
      reminders: null,
    });
    const start = await startApp(deps);
    expect(start.active).toBeNull();
    // A fresh database: a new profile created on the same id would find no wallets.
    const reopened = await deps.opener.open(active.profile.id, start.deviceId);
    expect(await reopened.profiles.get()).toBeNull();
    expect(await reopened.wallets.list({ includeArchived: true })).toEqual([]);
  });
});

describe('profile settings that sync (EP-103, D8)', () => {
  it('each change writes this device and the synced record; the record wins when it holds a value', async () => {
    const ctx = await setup();
    const { session } = ctx.active;
    expect(await session.profileSettings.get()).toBeNull();
    await changeReportSetting(ctx.deps, ctx.active, { weekStart: 1 });
    await changeReportSetting(ctx.deps, ctx.active, { approachingPercent: 70 });
    await changeReportSetting(ctx.deps, ctx.active, { includeBalanceExcluded: false });
    await changeHijriDates(ctx.deps, ctx.active, true);
    expect(await session.profileSettings.get()).toMatchObject({
      weekStart: 1,
      approachingPercent: 70,
      includeBalanceExcluded: false,
      hijri: true,
    });
    // Another device's change arrives in the record: it wins over this device's own value.
    await session.profileSettings.change({ weekStart: 6, hijri: false });
    const settings = await reportSettings(session);
    expect(settings.weekStart).toBe(6);
    expect(settings.thresholds.warnBp).toBe(7000);
    expect(settings.reporting.includeBalanceExcluded).toBe(false);
    expect(await hijriDates(session)).toBe(false);
    expect(await settingsView(ctx.active)).toMatchObject({ weekStart: 6, hijri: false });
  });

  it('a setting the record leaves null keeps this device own value, as before the update', async () => {
    const ctx = await setup();
    const { session } = ctx.active;
    // Values saved before this update live only on the device.
    await session.settings.set('week.start', '1');
    await session.settings.set('display.hijri', 'on');
    await session.profileSettings.change({ approachingPercent: 90 });
    const settings = await reportSettings(session);
    expect(settings.weekStart).toBe(1);
    expect(settings.thresholds.warnBp).toBe(9000);
    expect(settings.reporting.includeBalanceExcluded).toBe(true);
    expect(await hijriDates(session)).toBe(true);
  });
});
