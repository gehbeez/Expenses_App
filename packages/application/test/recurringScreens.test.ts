import { describe, expect, it } from 'vitest';
import { occurrenceIdOf, postingIdsOf } from '@expense-planner/domain';
import {
  RecurringError,
  TransactionError,
  archiveWallet,
  catchUpRecurring,
  dashboard,
  deleteTemplate,
  emptyRecurringForm,
  openRecurringEditor,
  openTransactionEditor,
  pauseRecurringRule,
  pendingOccurrenceList,
  recurringDraftOf,
  recurringRuleDetail,
  recurringRuleList,
  saveRecurringRule,
  saveTransaction,
  scheduleFieldsFor,
  upcomingOccurrences,
  walletDetail,
  createWallet,
  type AppDeps,
  type RecurringForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf000;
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
  const form = (over: Partial<RecurringForm> = {}): RecurringForm => ({
    ...emptyRecurringForm('2026-11-04', cash.id),
    title: 'Rent',
    amount: '300',
    categoryId: rent.id,
    ...over,
  });
  const save = async (over: Partial<RecurringForm> = {}) => {
    const editor = await openRecurringEditor(deps, ctx.active, { action: 'create' });
    return saveRecurringRule(deps, ctx.active, editor, form(over));
  };
  const balance = async () => (await walletDetail(ctx.active, cash.id)).balanceMinor;
  return { ...ctx, deps, at, wallet, cash, rent, salary, form, save, balance };
}

async function problemOf(work: Promise<unknown> | (() => unknown)): Promise<string | null> {
  try {
    await (typeof work === 'function' ? work() : work);
    return null;
  } catch (error) {
    if (error instanceof RecurringError || error instanceof TransactionError) return error.problem;
    throw error;
  }
}

describe('S20 rule form (EP-018 PR B)', () => {
  it('a new rule starts confirm-first, monthly on today, at 09:00', async () => {
    const t = await setup();
    const editor = await openRecurringEditor(t.deps, t.active, { action: 'create' });
    expect(editor.form).toMatchObject({
      postingMode: 'confirm',
      frequency: 'monthly',
      dayOfMonth: '4',
      interval: '1',
      startDate: '2026-11-04',
      localTime: '09:00',
      endKind: 'none',
      walletId: t.cash.id,
    });
    expect(scheduleFieldsFor('weekly', '2026-11-04').weekdays).toEqual([3]);
    expect(scheduleFieldsFor('yearly', '2026-11-04')).toMatchObject({
      dayOfMonth: '4',
      month: '11',
    });
  });

  it('checks every field and builds the schedule', async () => {
    const t = await setup();
    const wallets = [t.cash];
    const check = (over: Partial<RecurringForm>) =>
      problemOf(() => recurringDraftOf(t.form(over), wallets));
    expect(await check({ title: ' ' })).toBe('title');
    expect(await check({ amount: '0' })).toBe('amount');
    expect(await check({ amount: '1.234' })).toBe('amount');
    expect(await check({ categoryId: '' })).toBe('category');
    expect(await check({ interval: '0' })).toBe('interval');
    expect(await check({ frequency: 'weekly', weekdays: [] })).toBe('weekdays');
    expect(await check({ dayOfMonth: '32' })).toBe('dayOfMonth');
    expect(await check({ frequency: 'yearly', month: '13' })).toBe('month');
    expect(await check({ startDate: '2026-02-30' })).toBe('startDate');
    expect(await check({ localTime: '24:00' })).toBe('time');
    expect(await check({ endKind: 'until', endDate: '2026-11-03' })).toBe('endDate');
    expect(await check({ endKind: 'count', endCount: '1001' })).toBe('endCount');
    const draft = recurringDraftOf(
      t.form({ frequency: 'weekly', weekdays: [5, 0, 5], endKind: 'count', endCount: '4' }),
      wallets,
    );
    expect(draft.schedule).toMatchObject({
      frequency: 'weekly',
      weekdays: [0, 5],
      dayOfMonth: null,
      month: null,
      end: { kind: 'count', count: 4 },
    });
    expect(draft.defaults).toMatchObject({ amountMinor: 30000, categoryId: t.rent.id });
  });

  it('an edit applies from its date and keeps earlier occurrences', async () => {
    const t = await setup();
    const rule = await t.save({ frequency: 'daily', postingMode: 'automatic' });
    t.at('2026-11-06');
    await catchUpRecurring(t.deps, t.active);
    const editor = await openRecurringEditor(t.deps, t.active, { action: 'edit', ruleId: rule.id });
    expect(editor.form).toMatchObject({ amount: '300.00', effectiveFrom: '2026-11-06' });
    expect(
      await problemOf(
        saveRecurringRule(t.deps, t.active, editor, {
          ...editor.form,
          effectiveFrom: '2026-11-05',
        }),
      ),
    ).toBe('effectiveDate');
    await saveRecurringRule(t.deps, t.active, editor, {
      ...editor.form,
      amount: '310',
      effectiveFrom: '2026-11-07',
    });
    t.at('2026-11-08');
    await catchUpRecurring(t.deps, t.active);
    // 4, 5, 6 at 300; 7 and 8 at 310.
    expect(await t.balance()).toBe(1_000_000 - 3 * 30000 - 2 * 31000);
  });
});

describe('Make recurring (EP-032, F-04.09)', () => {
  it('from a template: copies its values once and keeps working after it is deleted', async () => {
    const t = await setup();
    const template = await t.active.session.templates.create({
      title: 'Internet bill',
      type: 'expense',
      amountMinor: 25000,
      walletId: t.cash.id,
      destinationWalletId: null,
      destinationAmountMinor: null,
      categoryId: t.rent.id,
      priority: 'essential',
      note: 'Fiber',
      excludeFromBalance: false,
      feeMinor: null,
    });
    const editor = await openRecurringEditor(t.deps, t.active, {
      action: 'create',
      templateId: template.id,
    });
    expect(editor.sourceTemplateId).toBe(template.id);
    expect(editor.form).toMatchObject({ title: 'Internet bill', amount: '250.00', note: 'Fiber' });
    const rule = await saveRecurringRule(t.deps, t.active, editor, {
      ...editor.form,
      postingMode: 'automatic',
      ...scheduleFieldsFor('monthly', '2026-11-05'),
      startDate: '2026-11-05',
    });
    expect(rule.sourceTemplateId).toBe(template.id);
    expect(await t.balance()).toBe(1_000_000);
    await deleteTemplate(t.deps, t.active, template);
    t.at('2026-12-05');
    expect(await catchUpRecurring(t.deps, t.active)).toMatchObject({ posted: 2 });
    expect(await t.balance()).toBe(1_000_000 - 2 * 25000);
  });

  it('from an entry: its values, titled by its category, starting today', async () => {
    const t = await setup();
    const tx = await openTransactionEditor(t.deps, t.active, { action: 'create' });
    const ref = await saveTransaction(
      t.deps,
      t.active,
      tx,
      { ...tx.form, amount: '45', categoryId: t.rent.id, note: 'Gym' },
      key(),
    );
    t.at('2026-11-09');
    const editor = await openRecurringEditor(t.deps, t.active, { action: 'create', entry: ref });
    expect(editor.form).toMatchObject({
      type: 'expense',
      amount: '45.00',
      walletId: t.cash.id,
      categoryId: t.rent.id,
      note: 'Gym',
      startDate: '2026-11-09',
      postingMode: 'confirm',
    });
    expect(editor.form.title).not.toBe('');
    expect(editor.sourceTemplateId).toBeNull();
  });
});

describe('S20 list and detail', () => {
  it('filters by status and text, and sorts by next date or name', async () => {
    const t = await setup();
    await t.save({ title: 'Rent', ...scheduleFieldsFor('monthly', '2026-11-20') });
    const gym = await t.save({ title: 'Gym', frequency: 'daily', note: 'club' });
    await pauseRecurringRule(t.deps, t.active, gym.id);
    const list = (over = {}) =>
      recurringRuleList(t.deps, t.active, { text: '', status: 'all', sort: 'name', ...over });
    expect((await list()).map((r) => r.rule.title)).toEqual(['Gym', 'Rent']);
    expect((await list({ status: 'paused' })).map((r) => r.rule.title)).toEqual(['Gym']);
    expect((await list({ text: 'CLUB' })).map((r) => r.rule.title)).toEqual(['Gym']);
    const rows = await list({ status: 'active', sort: 'next' });
    expect(rows[0]).toMatchObject({ next: '2026-11-20', walletName: 'Cash', currency: 'SAR' });
    expect(rows[0]?.categoryName).toBeTruthy();
  });

  it('detail lists occurrences newest first', async () => {
    const t = await setup();
    const rule = await t.save({ frequency: 'daily', postingMode: 'automatic' });
    t.at('2026-11-06');
    await catchUpRecurring(t.deps, t.active);
    const detail = await recurringRuleDetail(t.deps, t.active, rule.id);
    expect(detail.occurrences.map((o) => [o.scheduledDate, o.status])).toEqual([
      ['2026-11-06', 'posted'],
      ['2026-11-05', 'posted'],
      ['2026-11-04', 'posted'],
    ]);
    expect(detail.summary.next).toBe('2026-11-07');
    expect(detail.versions).toHaveLength(1);
  });
});

describe('confirming on S04 (ADR-016)', () => {
  it('posts with the changes and the derived ids; a repeated save posts nothing more', async () => {
    const t = await setup();
    const rule = await t.save({ frequency: 'daily' });
    t.at('2026-11-05');
    await catchUpRecurring(t.deps, t.active);
    const pending = await pendingOccurrenceList(t.deps, t.active);
    expect(pending.map((p) => [p.occurrence.scheduledDate, p.due])).toEqual([
      ['2026-11-04', true],
      ['2026-11-05', true],
    ]);
    const occurrenceId = occurrenceIdOf(rule.id, '2026-11-04');
    const editor = await openTransactionEditor(t.deps, t.active, {
      action: 'create',
      occurrenceId,
    });
    expect(editor.occurrence).toMatchObject({ id: occurrenceId, ruleTitle: 'Rent', replaced: [] });
    expect(editor.form).toMatchObject({ amount: '300.00', localDateTime: '2026-11-04T09:00' });
    const form = { ...editor.form, amount: '320' };
    const ref = await saveTransaction(t.deps, t.active, editor, form, key());
    const ids = postingIdsOf(occurrenceId);
    expect(ref).toEqual({ type: 'transaction', id: ids.transactionId });
    expect(await t.active.session.transactions.get(ids.transactionId)).toMatchObject({
      amountMinor: 32000,
      occurredAt: riyadh('2026-11-04', '09:00'),
      origin: 'recurring',
    });
    expect(await t.balance()).toBe(1_000_000 - 32000);
    expect(await saveTransaction(t.deps, t.active, editor, form, key())).toEqual(ref);
    expect(await t.balance()).toBe(1_000_000 - 32000);
    expect(
      await problemOf(openTransactionEditor(t.deps, t.active, { action: 'create', occurrenceId })),
    ).toBe('occurrenceNotPending');
  });

  it('a held occurrence cannot be confirmed before it is due', async () => {
    const t = await setup();
    const rule = await t.save({
      ...scheduleFieldsFor('monthly', '2026-11-10'),
      startDate: '2026-11-10',
    });
    const { holdNextOccurrence } = await import('../src/index.ts');
    const held = await holdNextOccurrence(t.deps, t.active, rule.id);
    const editor = await openTransactionEditor(t.deps, t.active, {
      action: 'create',
      occurrenceId: held.id,
    });
    expect(await problemOf(saveTransaction(t.deps, t.active, editor, editor.form, key()))).toBe(
      'occurrenceNotDue',
    );
  });

  it('an archived wallet is left empty to be chosen (D3)', async () => {
    const t = await setup();
    const bank = await t.wallet('Bank');
    const rule = await t.save({ frequency: 'daily', postingMode: 'automatic' });
    await archiveWallet(t.deps, t.active, (await t.active.session.wallets.get(t.cash.id))!);
    t.at('2026-11-05');
    await catchUpRecurring(t.deps, t.active);
    const [first] = await pendingOccurrenceList(t.deps, t.active);
    expect(first).toMatchObject({ blockedReason: 'walletUnavailable', ruleId: rule.id });
    const editor = await openTransactionEditor(t.deps, t.active, {
      action: 'create',
      occurrenceId: first!.occurrence.id,
    });
    expect(editor.occurrence?.replaced).toEqual(['wallet']);
    expect(editor.form.walletId).toBe('');
    expect(await problemOf(saveTransaction(t.deps, t.active, editor, editor.form, key()))).toBe(
      'wallet',
    );
    await saveTransaction(t.deps, t.active, editor, { ...editor.form, walletId: bank.id }, key());
    expect((await walletDetail(t.active, bank.id)).balanceMinor).toBe(1_000_000 - 30000);
  });
});

describe('Upcoming (EP-032, F-04.08)', () => {
  it('totals match the scheduled dates and never count as actual', async () => {
    const t = await setup();
    await t.save({ title: 'Coffee', frequency: 'weekly', weekdays: [0, 3], amount: '20' });
    await t.save({
      title: 'Salary',
      type: 'income',
      categoryId: t.salary.id,
      amount: '9000',
      ...scheduleFieldsFor('monthly', '2026-11-25'),
      startDate: '2026-11-25',
    });
    // Wednesday 4 Nov at 10:00: today's 09:00 is past, so it is due and generated now.
    await catchUpRecurring(t.deps, t.active);
    const week = await upcomingOccurrences(t.deps, t.active, { days: 7 });
    expect(week).toMatchObject({ from: '2026-11-04', to: '2026-11-10' });
    expect(week.overdue.map((o) => o.occurrence.scheduledDate)).toEqual(['2026-11-04']);
    expect(week.items.map((i) => [i.date, i.title])).toEqual([['2026-11-08', 'Coffee']]);
    expect(week.totals).toEqual([{ currency: 'SAR', incomeMinor: 0, expenseMinor: 4000 }]);
    const month = await upcomingOccurrences(t.deps, t.active, { days: 30 });
    expect(month.items.map((i) => i.date)).toEqual([
      '2026-11-08',
      '2026-11-11',
      '2026-11-15',
      '2026-11-18',
      '2026-11-22',
      '2026-11-25',
      '2026-11-25',
      '2026-11-29',
      '2026-12-02',
    ]);
    expect(month.totals).toEqual([
      { currency: 'SAR', incomeMinor: 900000, expenseMinor: 9 * 2000 },
    ]);
    expect(await t.balance()).toBe(1_000_000);
    const period = { kind: 'custom' as const, period: { from: '2026-11-01', to: '2026-12-31' } };
    const summary = (await dashboard(t.deps, t.active, period, 'SAR')).summary;
    expect(summary?.incomeMinor ?? 0).toBe(0);
    expect(summary?.expenseMinor ?? 0).toBe(0);
  });

  it('a custom range, a paused rule, and range limits', async () => {
    const t = await setup();
    const rule = await t.save({ frequency: 'daily' });
    const view = await upcomingOccurrences(t.deps, t.active, {
      from: '2026-11-10',
      to: '2026-11-12',
    });
    expect(view.items.map((i) => i.date)).toEqual(['2026-11-10', '2026-11-11', '2026-11-12']);
    await pauseRecurringRule(t.deps, t.active, rule.id);
    expect(
      (await upcomingOccurrences(t.deps, t.active, { from: '2026-11-10', to: '2026-11-12' })).items,
    ).toEqual([]);
    expect(
      await problemOf(
        upcomingOccurrences(t.deps, t.active, { from: '2026-11-12', to: '2026-11-10' }),
      ),
    ).toBe('range');
    expect(
      await problemOf(
        upcomingOccurrences(t.deps, t.active, { from: '2026-01-01', to: '2027-01-02' }),
      ),
    ).toBe('range');
  });
});
