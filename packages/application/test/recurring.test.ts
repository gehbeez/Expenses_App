import { describe, expect, it } from 'vitest';
import type { RecurringDefaults, RecurringSchedule } from '@expense-planner/contracts';
import { entryIdsOf, occurrenceIdOf, postingIdsOf } from '@expense-planner/domain';
import {
  CATCH_UP_LIMIT,
  RecurringError,
  archiveWallet,
  budgetMonth,
  catchUpRecurring,
  confirmOccurrence,
  createRecurringRule,
  createWallet,
  dashboard,
  deleteRecurringRule,
  deleteTemplate,
  duplicateRecurringRule,
  editRecurringRule,
  holdNextOccurrence,
  occurrenceValues,
  pauseRecurringRule,
  recurringRuleSummaries,
  resumeRecurringRule,
  skipNextOccurrence,
  skipOccurrence,
  stopRecurringRule,
  walletDetail,
  type AppDeps,
  type RecurringRuleDraft,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xe000;
const key = () => uuid(n++);

/** 09:00 in Riyadh is 06:00 UTC. */
const riyadh = (date: string, time = '10:00') =>
  new Date(Date.parse(`${date}T${time}:00.000+03:00`)).toISOString();

async function setup() {
  const ctx = await onboardedProfile();
  let now = riyadh('2026-11-04');
  const deps: AppDeps = { ...ctx.deps, clock: { now: () => now } };
  const at = (date: string, time?: string) => {
    now = riyadh(date, time);
  };
  const wallet = (name: string, currency = 'SAR', openingBalance = '10000') =>
    createWallet(deps, ctx.active, { name, type: 'cash', currency, openingBalance }, key());
  const cash = await wallet('Cash');
  const bank = await wallet('Bank');
  const categories = await ctx.active.session.categories.list();
  const rent = categories.find((c) => c.seedKey === 'housing_rent')!;
  const salary = categories.find((c) => c.seedKey === 'salary')!;
  const expense = (over: Partial<RecurringDefaults> = {}): RecurringDefaults => ({
    type: 'expense',
    amountMinor: 30000,
    walletId: cash.id,
    destinationWalletId: null,
    destinationAmountMinor: null,
    categoryId: rent.id,
    priority: 'essential',
    note: null,
    excludeFromBalance: false,
    feeMinor: null,
    ...over,
  });
  const daily = (anchorDate: string, over: Partial<RecurringSchedule> = {}): RecurringSchedule => ({
    frequency: 'daily',
    interval: 1,
    weekdays: [],
    dayOfMonth: null,
    month: null,
    anchorDate,
    localTime: '09:00',
    end: { kind: 'none' },
    ...over,
  });
  const monthly = (anchorDate: string, dayOfMonth: number): RecurringSchedule => ({
    ...daily(anchorDate),
    frequency: 'monthly',
    dayOfMonth,
  });
  const draft = (over: Partial<RecurringRuleDraft> = {}): RecurringRuleDraft => ({
    title: 'Rent',
    postingMode: 'automatic',
    defaults: expense(),
    schedule: daily('2026-11-05'),
    ...over,
  });
  const create = (over: Partial<RecurringRuleDraft> = {}) =>
    createRecurringRule(deps, ctx.active, draft(over));
  const balance = async (id = cash.id) => (await walletDetail(ctx.active, id)).balanceMinor;
  const entries = (id = cash.id) => ctx.active.session.wallets.entries(id);
  const catchUp = () => catchUpRecurring(deps, ctx.active);
  const occurrences = (ruleId: string) => ctx.active.session.recurring.occurrencesOf(ruleId);
  return {
    ...ctx,
    deps,
    at,
    wallet,
    cash,
    bank,
    rent,
    salary,
    expense,
    daily,
    monthly,
    draft,
    create,
    balance,
    entries,
    catchUp,
    occurrences,
  };
}

async function problemOf(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
    return null;
  } catch (error) {
    if (error instanceof RecurringError) return error.problem;
    throw error;
  }
}

describe('catch-up (F-04.04, ADR-016)', () => {
  it('after two weeks away a daily rule posts 14 entries, each on its own date', async () => {
    const t = await setup();
    const rule = await t.create();
    t.at('2026-11-18');
    const summary = await t.catchUp();
    expect(summary).toMatchObject({ posted: 14, pending: 0 });
    expect(await t.balance()).toBe(1_000_000 - 14 * 30000);
    const posted = (await t.occurrences(rule.id)).map((o) => [o.scheduledDate, o.status]);
    expect(posted).toHaveLength(14);
    expect(posted[0]).toEqual(['2026-11-05', 'posted']);
    expect(posted[13]).toEqual(['2026-11-18', 'posted']);
    const tx = await t.active.session.transactions.get(
      postingIdsOf(occurrenceIdOf(rule.id, '2026-11-07')).transactionId,
    );
    expect(tx).toMatchObject({
      origin: 'recurring',
      occurredLocalDate: '2026-11-07',
      occurredAt: '2026-11-07T06:00:00.000Z',
      occurredTz: 'Asia/Riyadh',
      amountMinor: 30000,
    });
    expect(t.emitted.at(-1)).toEqual(['transactions', 'ledger', 'recurring']);

    // A second catch-up, and one later the same day, post nothing more.
    expect(await t.catchUp()).toMatchObject({ posted: 0, pending: 0, rules: [] });
    t.at('2026-11-18', '23:00');
    expect((await t.catchUp()).posted).toBe(0);
    expect(await t.balance()).toBe(1_000_000 - 14 * 30000);
  });

  it('ledger entry ids and the idempotency key come from the occurrence (ADR-027)', async () => {
    const t = await setup();
    const rule = await t.create();
    t.at('2026-11-05');
    await t.catchUp();
    const occurrenceId = occurrenceIdOf(rule.id, '2026-11-05');
    const { transactionId } = postingIdsOf(occurrenceId);
    const posted = (await t.entries()).filter((e) => e.sourceId === transactionId);
    expect(posted.map((e) => e.id)).toEqual([entryIdsOf(occurrenceId).newId()]);
  });

  it('a repeated post, or two catch-ups at once, never post twice', async () => {
    const t = await setup();
    const rule = await t.create();
    t.at('2026-11-10');
    const [a, b] = await Promise.all([t.catchUp(), t.catchUp()]);
    expect(a.posted + b.posted).toBeGreaterThanOrEqual(6);
    expect(await t.occurrences(rule.id)).toHaveLength(6);
    expect(await t.balance()).toBe(1_000_000 - 6 * 30000);
    // Posting a posted occurrence again replays its key and changes nothing.
    const values = { ...t.expense(), occurredAt: '2026-11-05T06:00:00.000Z' };
    const occurrence = (await t.occurrences(rule.id))[0]!;
    await t.active.session.recurring.post(occurrence, {
      type: 'transaction.record',
      payload: {
        transactionId: postingIdsOf(occurrence.id).transactionId,
        kind: 'expense',
        walletId: values.walletId,
        categoryId: values.categoryId,
        amountMinor: values.amountMinor,
        note: null,
        priority: 'essential',
        affectsBalance: true,
        inReports: true,
        origin: 'recurring',
        occurredAt: values.occurredAt,
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-05',
      },
    });
    expect(await t.balance()).toBe(1_000_000 - 6 * 30000);
    expect((await t.entries()).filter((e) => e.entryType !== 'OPENING')).toHaveLength(6);
  });

  it('a posting that fails to mark its occurrence rolls back as a whole', async () => {
    const t = await setup();
    const rule = await t.create({ postingMode: 'confirm' });
    t.at('2026-11-05');
    await t.catchUp();
    const [pending] = await t.occurrences(rule.id);
    await skipOccurrence(t.deps, t.active, pending!.id);
    // Posting a skipped occurrence fails inside the commit: no ledger entry may stay behind.
    const before = await t.entries();
    await expect(
      t.active.session.recurring.post(pending!, {
        type: 'transaction.record',
        payload: {
          transactionId: postingIdsOf(pending!.id).transactionId,
          kind: 'expense',
          walletId: t.cash.id,
          categoryId: t.rent.id,
          amountMinor: 30000,
          note: null,
          priority: null,
          affectsBalance: true,
          inReports: true,
          origin: 'recurring',
          occurredAt: '2026-11-05T06:00:00.000Z',
          occurredTz: 'Asia/Riyadh',
          occurredLocalDate: '2026-11-05',
        },
      }),
    ).rejects.toThrow(/skipped/);
    expect(await t.entries()).toEqual(before);
    expect(
      await t.active.session.transactions.get(postingIdsOf(pending!.id).transactionId),
    ).toBeNull();
  });

  it('60 missed dates post 50, then the rule turns confirm-first and 10 wait', async () => {
    const t = await setup();
    const rule = await t.create();
    t.at('2027-01-03');
    const summary = await t.catchUp();
    expect(summary.rules[0]).toMatchObject({
      posted: CATCH_UP_LIMIT,
      pending: 10,
      switchedToConfirm: true,
    });
    expect(await t.balance()).toBe(1_000_000 - 50 * 30000);
    const stored = await t.active.session.recurring.getRule(rule.id);
    expect(stored).toMatchObject({ postingMode: 'confirm', autoSwitchedAt: riyadh('2027-01-03') });
    const statuses = (await t.occurrences(rule.id)).map((o) => o.status);
    expect(statuses.filter((s) => s === 'posted')).toHaveLength(50);
    expect(statuses.slice(50)).toEqual(Array(10).fill('pending'));
    // The next day only adds a pending one: the rule is confirm-first now.
    t.at('2027-01-04');
    expect(await t.catchUp()).toMatchObject({ posted: 0, pending: 1 });
  });

  it('an automatic occurrence that cannot post waits with its reason (D3)', async () => {
    const t = await setup();
    const rule = await t.create();
    await archiveWallet(t.deps, t.active, (await t.active.session.wallets.get(t.cash.id))!);
    t.at('2026-11-06');
    expect(await t.catchUp()).toMatchObject({ posted: 0, pending: 2 });
    const waiting = await t.occurrences(rule.id);
    expect(waiting.map((o) => [o.status, o.blockedReason])).toEqual([
      ['pending', 'walletUnavailable'],
      ['pending', 'walletUnavailable'],
    ]);
    // Confirmed into another wallet, it posts there.
    await confirmOccurrence(t.deps, t.active, waiting[0]!.id, { walletId: t.bank.id });
    expect(await t.balance(t.bank.id)).toBe(1_000_000 - 30000);
    expect(await problemOf(confirmOccurrence(t.deps, t.active, waiting[1]!.id))).toBe('wallet');
  });
});

describe('confirm-first (F-04.04)', () => {
  it('pending occurrences change no balance, budget or report until confirmed', async () => {
    const t = await setup();
    const rule = await t.create({ postingMode: 'confirm' });
    t.at('2026-11-07');
    expect(await t.catchUp()).toMatchObject({ posted: 0, pending: 3 });
    expect(await t.balance()).toBe(1_000_000);
    const period = { kind: 'custom' as const, period: { from: '2026-11-01', to: '2026-11-30' } };
    expect((await dashboard(t.deps, t.active, period, 'SAR')).summary?.expenseMinor).toBe(0);
    const month = await budgetMonth(t.active, '2026-11');
    expect(JSON.stringify(month)).not.toContain('30000');

    const [first, second, third] = await t.occurrences(rule.id);
    const posted = await confirmOccurrence(t.deps, t.active, first!.id, { amountMinor: 32000 });
    expect(posted).toMatchObject({ status: 'posted', versionId: first!.versionId });
    expect(await t.balance()).toBe(1_000_000 - 32000);
    expect((await dashboard(t.deps, t.active, period, 'SAR')).summary?.expenseMinor).toBe(32000);
    expect(await problemOf(confirmOccurrence(t.deps, t.active, first!.id))).toBe('notPending');

    await skipOccurrence(t.deps, t.active, second!.id);
    expect(await problemOf(confirmOccurrence(t.deps, t.active, second!.id))).toBe('notPending');
    // Skipped dates are never generated again.
    t.at('2026-11-07', '23:00');
    expect((await t.catchUp()).pending).toBe(0);
    expect((await occurrenceValues(t.active, third!.id)).values.amountMinor).toBe(30000);
  });

  it('a confirm-first rule may move money between currencies; the arriving amount is entered then', async () => {
    const t = await setup();
    const usd = await t.wallet('Dollars', 'USD', '0');
    const transfer = t.expense({
      type: 'transfer',
      destinationWalletId: usd.id,
      categoryId: null,
      priority: null,
    });
    expect(await problemOf(t.create({ defaults: transfer }))).toBe('automaticCrossCurrency');
    const rule = await t.create({ defaults: transfer, postingMode: 'confirm' });
    t.at('2026-11-05');
    await t.catchUp();
    const [pending] = await t.occurrences(rule.id);
    expect(await problemOf(confirmOccurrence(t.deps, t.active, pending!.id))).toBe(
      'destinationAmount',
    );
    await confirmOccurrence(t.deps, t.active, pending!.id, { destinationAmountMinor: 8000 });
    expect(await t.balance(usd.id)).toBe(8000);
    const stored = await t.active.session.transactions.getTransfer(
      postingIdsOf(pending!.id).transferId,
    );
    expect(stored?.transfer).toMatchObject({ sourceAmountMinor: 30000, rate: '0.266667' });
  });

  it('a same-currency transfer with a fee posts automatically, with derived ids', async () => {
    const t = await setup();
    const rule = await t.create({
      defaults: t.expense({
        type: 'transfer',
        destinationWalletId: t.bank.id,
        categoryId: null,
        priority: null,
        feeMinor: 500,
      }),
    });
    t.at('2026-11-05');
    expect((await t.catchUp()).posted).toBe(1);
    expect(await t.balance()).toBe(1_000_000 - 30500);
    expect(await t.balance(t.bank.id)).toBe(1_000_000 + 30000);
    const { transferId, feeId } = postingIdsOf(occurrenceIdOf(rule.id, '2026-11-05'));
    expect((await t.active.session.transactions.getTransfer(transferId))?.fee?.id).toBe(feeId);
  });

  it('the held next occurrence waits for confirmation, even on an automatic rule', async () => {
    const t = await setup();
    const rule = await t.create({ schedule: t.monthly('2026-11-05', 10) });
    t.at('2026-11-05');
    const held = await holdNextOccurrence(t.deps, t.active, rule.id);
    expect(held).toMatchObject({ scheduledDate: '2026-11-10', status: 'pending' });
    expect(await problemOf(confirmOccurrence(t.deps, t.active, held.id))).toBe('notDue');
    t.at('2026-12-11');
    // 10 November waits; 10 December posts.
    expect(await t.catchUp()).toMatchObject({ posted: 1, pending: 0 });
    expect(await t.balance()).toBe(1_000_000 - 30000);
    await confirmOccurrence(t.deps, t.active, held.id, { note: 'paid late' });
    expect(await t.balance()).toBe(1_000_000 - 60000);
  });
});

describe('rule changes (F-04.05, F-04.06)', () => {
  it('editing from a date leaves earlier transactions identical', async () => {
    const t = await setup();
    const rule = await t.create({ schedule: t.monthly('2026-11-05', 5) });
    t.at('2027-01-06');
    await t.catchUp();
    const before = await t.entries();
    const earlier = await t.active.session.transactions.listByOccurred();
    expect(
      await problemOf(
        editRecurringRule(
          t.deps,
          t.active,
          rule.id,
          rule.version,
          {
            ...t.draft(),
            defaults: t.expense({ amountMinor: 32000 }),
            schedule: t.monthly('2026-11-05', 5),
          },
          '2027-01-05',
        ),
      ),
    ).toBe('effectiveDate');
    await editRecurringRule(
      t.deps,
      t.active,
      rule.id,
      rule.version,
      {
        ...t.draft(),
        defaults: t.expense({ amountMinor: 32000 }),
        schedule: t.monthly('2026-11-05', 5),
      },
      '2027-01-06',
    );
    expect(await t.entries()).toEqual(before);
    expect(await t.active.session.transactions.listByOccurred()).toEqual(earlier);
    t.at('2027-02-06');
    await t.catchUp();
    const amounts = (await t.active.session.transactions.listByOccurred()).items.map((x) => [
      x.occurredLocalDate,
      x.amountMinor,
    ]);
    expect(amounts).toEqual([
      ['2027-02-05', 32000],
      ['2027-01-05', 30000],
      ['2026-12-05', 30000],
      ['2026-11-05', 30000],
    ]);
    // The schedule kept its start: the anchor did not move to the edit date.
    const versions = await t.active.session.recurring.listVersions(rule.id);
    expect(versions.map((v) => v.schedule.anchorDate)).toEqual(['2026-11-05', '2026-11-05']);
  });

  it('dates that pass while paused are never generated (F-04.05)', async () => {
    const t = await setup();
    const rule = await t.create();
    t.at('2026-11-06');
    const paused = await pauseRecurringRule(t.deps, t.active, rule.id);
    // Pausing caught the rule up first.
    expect(await t.occurrences(rule.id)).toHaveLength(2);
    t.at('2026-11-12');
    expect((await t.catchUp()).posted).toBe(0);
    expect(await problemOf(skipNextOccurrence(t.deps, t.active, rule.id))).toBe('notActive');
    await resumeRecurringRule(t.deps, t.active, rule.id, paused.version);
    t.at('2026-11-14');
    await t.catchUp();
    expect((await t.occurrences(rule.id)).map((o) => o.scheduledDate)).toEqual([
      '2026-11-05',
      '2026-11-06',
      '2026-11-13',
      '2026-11-14',
    ]);
  });

  it('stop and delete cancel pending occurrences and keep posted transactions (D4)', async () => {
    const t = await setup();
    const auto = await t.create();
    const confirm = await t.create({ postingMode: 'confirm', title: 'Gym' });
    t.at('2026-11-06');
    await t.catchUp();
    const balance = await t.balance();
    expect(balance).toBe(1_000_000 - 2 * 30000);
    const stopped = await stopRecurringRule(t.deps, t.active, confirm.id, confirm.version);
    expect(stopped.status).toBe('stopped');
    expect((await t.occurrences(confirm.id)).map((o) => o.status)).toEqual([
      'cancelled',
      'cancelled',
    ]);
    const current = (await t.active.session.recurring.getRule(auto.id))!;
    await deleteRecurringRule(t.deps, t.active, auto.id, current.version);
    expect(await t.active.session.recurring.getRule(auto.id)).toBeNull();
    t.at('2026-11-20');
    expect(await t.catchUp()).toMatchObject({ posted: 0, pending: 0 });
    expect(await t.balance()).toBe(balance);
    expect((await t.active.session.transactions.listByOccurred()).items).toHaveLength(2);
  });

  it('skip next, duplicate, and a deleted source template', async () => {
    const t = await setup();
    const template = await t.active.session.templates.create({
      title: 'Internet',
      type: 'expense',
      amountMinor: 30000,
      walletId: t.cash.id,
      destinationWalletId: null,
      destinationAmountMinor: null,
      categoryId: t.rent.id,
      priority: null,
      note: null,
      excludeFromBalance: false,
      feeMinor: null,
    });
    const rule = await t.create({ sourceTemplateId: template.id });
    await deleteTemplate(t.deps, t.active, template);
    t.at('2026-11-05');
    await t.catchUp();
    const skipped = await skipNextOccurrence(t.deps, t.active, rule.id);
    expect(skipped).toMatchObject({ scheduledDate: '2026-11-06', status: 'skipped' });
    t.at('2026-11-07');
    await t.catchUp();
    expect((await t.occurrences(rule.id)).map((o) => [o.scheduledDate, o.status])).toEqual([
      ['2026-11-05', 'posted'],
      ['2026-11-06', 'skipped'],
      ['2026-11-07', 'posted'],
    ]);
    const copy = await duplicateRecurringRule(t.deps, t.active, rule.id);
    expect(copy).toMatchObject({ title: 'Rent', sourceTemplateId: template.id });
    const [version] = await t.active.session.recurring.listVersions(copy.id);
    expect(version?.schedule.anchorDate).toBe('2026-11-07');
  });
});

describe('S20 summaries and validation (F-04.02, F-04.07)', () => {
  it('a rule with an occurrence count shows what remains, then Completed', async () => {
    const t = await setup();
    await t.create({ schedule: t.daily('2026-11-05', { end: { kind: 'count', count: 3 } }) });
    t.at('2026-11-06');
    await t.catchUp();
    let [row] = await recurringRuleSummaries(t.deps, t.active);
    expect(row).toMatchObject({
      status: 'active',
      remaining: 1,
      next: '2026-11-07',
      last: '2026-11-06',
    });
    t.at('2026-11-30');
    await t.catchUp();
    [row] = await recurringRuleSummaries(t.deps, t.active);
    expect(row).toMatchObject({ status: 'completed', remaining: 0, next: null });
    expect(await t.balance()).toBe(1_000_000 - 3 * 30000);
  });

  it('rejects drafts that cannot post', async () => {
    const t = await setup();
    expect(await problemOf(t.create({ title: '  ' }))).toBe('title');
    expect(await problemOf(t.create({ defaults: t.expense({ categoryId: t.salary.id }) }))).toBe(
      'category',
    );
    expect(await problemOf(t.create({ defaults: t.expense({ categoryId: null }) }))).toBe(
      'category',
    );
    expect(
      await problemOf(
        t.create({
          defaults: t.expense({
            type: 'transfer',
            destinationWalletId: t.cash.id,
            categoryId: null,
            priority: null,
          }),
        }),
      ),
    ).toBe('destinationWallet');
    expect(
      await problemOf(t.create({ schedule: { ...t.daily('2026-11-05'), weekdays: [1] } })),
    ).toBe('schedule');
    expect(await problemOf(t.create({ defaults: t.expense({ amountMinor: 0 }) }))).toBe('amount');
    expect(await t.active.session.recurring.listRules()).toEqual([]);
  });
});
