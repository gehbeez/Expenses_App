import { describe, expect, it } from 'vitest';
import type { RecurringDefaults, RecurringSchedule } from '@expense-planner/contracts';
import { occurrenceIdOf } from '@expense-planner/domain';
import {
  EMPTY_PERSON_FORM,
  RecurringError,
  calendarView,
  catchUpRecurring,
  createRecurringRule,
  createWallet,
  dashboard,
  debtEditor,
  editRecurringRule,
  holdNextOccurrence,
  openRecurringEditor,
  paymentEditor,
  pauseRecurringRule,
  recordPayment,
  reminderNotices,
  remindersOn,
  resumeRecurringRule,
  saveDebt,
  savePerson,
  saveRecurringRule,
  setRemindersOn,
  skipNextOccurrence,
  stopRecurringRule,
  walletDetail,
  writeOffDebt,
  type AppDeps,
  type RecurringRuleDraft,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

// EP-033 (ADR-043): reminders, pause until a date (ADR-027) and the S20 calendar. None of them
// posts anything or changes a balance.

let n = 0xf300;
const key = () => uuid(n++);

/** A time in Riyadh (UTC+3). */
const riyadh = (date: string, time = '10:00') =>
  new Date(Date.parse(`${date}T${time}:00.000+03:00`)).toISOString();

async function setup() {
  const ctx = await onboardedProfile();
  let now = riyadh('2026-12-01');
  const deps: AppDeps = { ...ctx.deps, clock: { now: () => now } };
  const at = (date: string, time?: string) => {
    now = riyadh(date, time);
  };
  const cash = await createWallet(
    deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '10000' },
    key(),
  );
  const categories = await ctx.active.session.categories.list();
  const rent = categories.find((c) => c.seedKey === 'housing_rent')!;
  const defaults: RecurringDefaults = {
    type: 'expense',
    amountMinor: 30000,
    walletId: cash.id,
    destinationWalletId: null,
    destinationAmountMinor: null,
    categoryId: rent.id,
    priority: null,
    note: null,
    excludeFromBalance: false,
    feeMinor: null,
  };
  const schedule = (over: Partial<RecurringSchedule> = {}): RecurringSchedule => ({
    frequency: 'monthly',
    interval: 1,
    weekdays: [],
    dayOfMonth: 5,
    month: null,
    anchorDate: '2026-12-01',
    localTime: '09:00',
    end: { kind: 'none' },
    ...over,
  });
  const draft = (over: Partial<RecurringRuleDraft> = {}): RecurringRuleDraft => ({
    title: 'Rent',
    postingMode: 'confirm',
    defaults,
    schedule: schedule(),
    reminderDaysBefore: 1,
    ...over,
  });
  const create = (over: Partial<RecurringRuleDraft> = {}) =>
    createRecurringRule(deps, ctx.active, draft(over));
  const notices = () => reminderNotices(deps, ctx.active);
  const balance = async () => (await walletDetail(ctx.active, cash.id)).balanceMinor;
  const ledgerCount = async () => (await ctx.active.session.wallets.entries(cash.id)).length;
  return {
    ...ctx,
    deps,
    at,
    cash,
    rent,
    defaults,
    schedule,
    draft,
    create,
    notices,
    balance,
    ledgerCount,
  };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function newDebt(ctx: Ctx, extra: Record<string, unknown> = {}) {
  const person = await savePerson(
    ctx.deps,
    ctx.active,
    { id: key(), version: null },
    { ...EMPTY_PERSON_FORM, name: 'Khalid', group: 'friends' },
  );
  const editor = await debtEditor(ctx.deps, ctx.active, {
    action: 'create',
    personId: person.id,
    direction: 'payable',
  });
  if (!editor) throw new Error('no editor');
  return saveDebt(
    ctx.deps,
    ctx.active,
    editor,
    { ...editor.initial, amount: '500', dueDate: '2026-12-10', reminderDaysBefore: 3, ...extra },
    key(),
  );
}

describe('rule reminders', () => {
  it('lists a rule reminder with its title, and stores the choice on the rule', async () => {
    const ctx = await setup();
    const rule = await ctx.create();
    expect(rule.reminderDaysBefore).toBe(1);
    const [first] = await ctx.notices();
    expect(first).toMatchObject({
      kind: 'occurrence',
      title: 'Rent',
      date: '2026-12-05',
      fireAt: riyadh('2026-12-04', '09:00'),
      occurrenceId: occurrenceIdOf(rule.id, '2026-12-05'),
      automatic: false,
    });
  });

  it('stores nothing for a rule without a reminder', async () => {
    const ctx = await setup();
    const rule = await ctx.create({ reminderDaysBefore: null });
    expect('reminderDaysBefore' in rule).toBe(false);
    expect(await ctx.notices()).toEqual([]);
  });

  it('has none with the device switch off, and the switch is on by default', async () => {
    const ctx = await setup();
    await ctx.create();
    expect(await remindersOn(ctx.deps)).toBe(true);
    await setRemindersOn(ctx.deps, false);
    expect(await ctx.notices()).toEqual([]);
    await setRemindersOn(ctx.deps, true);
    expect(await ctx.notices()).toHaveLength(1);
  });

  it('has none for a skipped date, a stopped rule, or a paused one', async () => {
    const ctx = await setup();
    const rule = await ctx.create();
    const skipped = await skipNextOccurrence(ctx.deps, ctx.active, rule.id);
    expect((await ctx.notices()).map((r) => r.date)).not.toContain('2026-12-05');
    const paused = await pauseRecurringRule(ctx.deps, ctx.active, rule.id);
    expect(await ctx.notices()).toEqual([]);
    await stopRecurringRule(ctx.deps, ctx.active, rule.id, paused.version);
    expect(await ctx.notices()).toEqual([]);
    expect(skipped).toBeDefined();
  });

  it('reminds of a pending occurrence held early', async () => {
    const ctx = await setup();
    const rule = await ctx.create();
    await holdNextOccurrence(ctx.deps, ctx.active, rule.id);
    expect((await ctx.notices()).map((r) => r.date)).toEqual(['2026-12-05']);
  });

  it('an edit of the reminder only adds no rule version', async () => {
    const ctx = await setup();
    const rule = await ctx.create();
    const before = await ctx.active.session.recurring.listVersions(rule.id);
    const editor = await openRecurringEditor(ctx.deps, ctx.active, {
      action: 'edit',
      ruleId: rule.id,
    });
    expect(editor.form.reminderDaysBefore).toBe(1);
    const saved = await saveRecurringRule(ctx.deps, ctx.active, editor, {
      ...editor.form,
      reminderDaysBefore: 7,
    });
    expect(saved.reminderDaysBefore).toBe(7);
    expect(await ctx.active.session.recurring.listVersions(rule.id)).toEqual(before);
    const off = await editRecurringRule(
      ctx.deps,
      ctx.active,
      rule.id,
      saved.version,
      { ...ctx.draft(), reminderDaysBefore: null },
      '2026-12-01',
    );
    expect(off.reminderDaysBefore).toBeNull();
    expect(await ctx.notices()).toEqual([]);
  });

  it('changes no balance, ledger entry or report', async () => {
    const ctx = await setup();
    const before = {
      balance: await ctx.balance(),
      entries: await ctx.ledgerCount(),
      summary: (await dashboard(ctx.deps, ctx.active, { kind: 'month' }, 'SAR')).summary,
    };
    await ctx.create();
    await ctx.notices();
    await calendarView(ctx.deps, ctx.active, { year: 2026, month: 12 });
    expect(await ctx.balance()).toBe(before.balance);
    expect(await ctx.ledgerCount()).toBe(before.entries);
    expect((await dashboard(ctx.deps, ctx.active, { kind: 'month' }, 'SAR')).summary).toEqual(
      before.summary,
    );
  });
});

describe('pause until a date (ADR-027)', () => {
  it('resumes on the date and generates the date itself, not the ones in the pause', async () => {
    const ctx = await setup();
    const rule = await ctx.create({
      postingMode: 'automatic',
      schedule: ctx.schedule({ frequency: 'weekly', weekdays: [1], dayOfMonth: null }),
    });
    const paused = await pauseRecurringRule(ctx.deps, ctx.active, rule.id, '2026-12-14');
    expect(paused).toMatchObject({ status: 'paused', pausedUntil: '2026-12-14' });
    // Monday 7 December passes in the pause.
    ctx.at('2026-12-13', '23:00');
    await catchUpRecurring(ctx.deps, ctx.active);
    expect((await ctx.active.session.recurring.getRule(rule.id))?.status).toBe('paused');
    ctx.at('2026-12-14', '10:00');
    await catchUpRecurring(ctx.deps, ctx.active);
    const after = await ctx.active.session.recurring.getRule(rule.id);
    expect(after).toMatchObject({ status: 'active', pausedUntil: null, pausedAt: null });
    const dates = (await ctx.active.session.recurring.occurrencesOf(rule.id)).map(
      (o) => o.scheduledDate,
    );
    expect(dates).toEqual(['2026-12-14']);
  });

  it('is the same change on two devices: both resume to the same values', async () => {
    const ctx = await setup();
    const rule = await ctx.create();
    await pauseRecurringRule(ctx.deps, ctx.active, rule.id, '2026-12-20');
    ctx.at('2026-12-21');
    await catchUpRecurring(ctx.deps, ctx.active);
    const a = await ctx.active.session.recurring.getRule(rule.id);
    // A second run (another tab or device) changes nothing more.
    await catchUpRecurring(ctx.deps, ctx.active);
    const b = await ctx.active.session.recurring.getRule(rule.id);
    expect(b).toEqual(a);
    expect(a?.resumedAt).toBe('2026-12-19T20:59:59.999Z');
  });

  it('refuses a date that is not after today', async () => {
    const ctx = await setup();
    const rule = await ctx.create();
    for (const date of ['2026-12-01', '2026-11-30', '2026-02-30', 'tomorrow']) {
      await expect(pauseRecurringRule(ctx.deps, ctx.active, rule.id, date)).rejects.toThrow(
        RecurringError,
      );
    }
  });

  it('resuming by hand clears the date', async () => {
    const ctx = await setup();
    const rule = await ctx.create();
    const paused = await pauseRecurringRule(ctx.deps, ctx.active, rule.id, '2026-12-20');
    const resumed = await resumeRecurringRule(ctx.deps, ctx.active, rule.id, paused.version);
    expect(resumed).toMatchObject({ status: 'active', pausedUntil: null });
  });

  it('reminds from the date to resume while still paused', async () => {
    const ctx = await setup();
    const rule = await ctx.create({
      schedule: ctx.schedule({ frequency: 'weekly', weekdays: [1], dayOfMonth: null }),
    });
    await pauseRecurringRule(ctx.deps, ctx.active, rule.id, '2026-12-14');
    expect((await ctx.notices()).map((r) => r.date)).toEqual([
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
  });
});

describe('debt reminders (D2)', () => {
  it('reminds of an open debt with a due date, at 09:00, naming the person', async () => {
    const ctx = await setup();
    const debt = await newDebt(ctx);
    expect(debt.reminderDaysBefore).toBe(3);
    expect(await ctx.notices()).toEqual([
      expect.objectContaining({
        kind: 'debt',
        debtId: debt.id,
        title: 'Khalid',
        direction: 'payable',
        date: '2026-12-10',
        fireAt: riyadh('2026-12-07', '09:00'),
      }),
    ]);
  });

  it('a reminder change is an annotate: no ledger entry', async () => {
    const ctx = await setup();
    const debt = await newDebt(ctx, { reminderDaysBefore: null });
    expect('reminderDaysBefore' in debt).toBe(false);
    const entries = await ctx.ledgerCount();
    const editor = await debtEditor(ctx.deps, ctx.active, { action: 'edit', id: debt.id });
    if (!editor) throw new Error('no editor');
    const saved = await saveDebt(
      ctx.deps,
      ctx.active,
      editor,
      { ...editor.initial, reminderDaysBefore: 7 },
      key(),
    );
    expect(saved).toMatchObject({ reminderDaysBefore: 7, version: debt.version + 1 });
    expect(await ctx.ledgerCount()).toBe(entries);
    // An unchanged save does nothing.
    const again = await debtEditor(ctx.deps, ctx.active, { action: 'edit', id: debt.id });
    if (!again) throw new Error('no editor');
    const same = await saveDebt(ctx.deps, ctx.active, again, again.initial, key());
    expect(same.version).toBe(saved.version);
  });

  it('drops the reminder without a due date', async () => {
    const ctx = await setup();
    const debt = await newDebt(ctx, { dueDate: '' });
    expect(debt.reminderDaysBefore ?? null).toBeNull();
  });

  it('has none once the debt is settled or written off', async () => {
    const ctx = await setup();
    const settled = await newDebt(ctx);
    const editor = await paymentEditor(ctx.deps, ctx.active, settled.id);
    if (!editor) throw new Error('no payment editor');
    await recordPayment(
      ctx.deps,
      ctx.active,
      editor,
      { ...editor.initial, walletId: ctx.cash.id, amount: '500' },
      key(),
    );
    expect(await ctx.notices()).toEqual([]);
    const written = await newDebt(ctx);
    expect(await ctx.notices()).toHaveLength(1);
    await writeOffDebt(ctx.deps, ctx.active, written, key());
    expect(await ctx.notices()).toEqual([]);
  });
});

describe('calendar (S20)', () => {
  it('lists posted, skipped and scheduled dates and debt due dates in the month', async () => {
    const ctx = await setup();
    const rule = await ctx.create({
      postingMode: 'automatic',
      schedule: ctx.schedule({ frequency: 'weekly', weekdays: [3], dayOfMonth: null }),
    });
    // Wednesdays: 2 December posts, 9 December is skipped, the rest are scheduled.
    ctx.at('2026-12-02', '10:00');
    await catchUpRecurring(ctx.deps, ctx.active);
    const fresh = await ctx.active.session.recurring.getRule(rule.id);
    await skipNextOccurrence(ctx.deps, ctx.active, fresh!.id);
    await newDebt(ctx);
    const view = await calendarView(ctx.deps, ctx.active, { year: 2026, month: 12 });
    expect(view.items.map((i) => [i.date, i.kind])).toEqual([
      ['2026-12-02', 'posted'],
      ['2026-12-09', 'skipped'],
      ['2026-12-10', 'debt'],
      ['2026-12-16', 'scheduled'],
      ['2026-12-23', 'scheduled'],
      ['2026-12-30', 'scheduled'],
    ]);
    expect(view.items[2]).toMatchObject({ title: 'Khalid', amountMinor: 50000, currency: 'SAR' });
    expect(view.weeks[0]?.[0]).toBeNull();
    expect(view.weekStart).toBe(0);
  });

  it('covers 12 months back to 366 days ahead (D8)', async () => {
    const ctx = await setup();
    const back = await calendarView(ctx.deps, ctx.active, { year: 2025, month: 12 });
    expect(back.hasPrevious).toBe(false);
    const ahead = await calendarView(ctx.deps, ctx.active, { year: 2027, month: 12 });
    expect(ahead.hasNext).toBe(false);
    await expect(calendarView(ctx.deps, ctx.active, { year: 2025, month: 11 })).rejects.toThrow(
      RecurringError,
    );
    await expect(calendarView(ctx.deps, ctx.active, { year: 2028, month: 1 })).rejects.toThrow(
      RecurringError,
    );
  });
});
