// EP-038 PR B through the real SQLite adapter: schedules, early payment choices, Coming up, the
// calendar, reminders and backups (plan section 6; D3, D4, D5, D7, D13, D15, D17, D22, Q3).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  bytesSource,
  calendarView,
  commitmentsOf,
  createBackup,
  createWallet,
  debtDetail,
  debtEditor,
  openBackup,
  paymentEditor,
  previewSchedule,
  recordPayment,
  reminderNotices,
  respreadAndSave,
  respreadPreview,
  saveDebt,
  saveSchedule,
  ScheduleError,
  scheduleEditor,
  walletDetail,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf5000;
const key = () => uuid(n++);

/** A payable loan of 1,000.00 received in cash on 4 November 2026 (the test clock's day). */
async function setup() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '5000' },
    key(),
  );
  const editor = (await debtEditor(deps, active, { action: 'create' }))!;
  const debt = await saveDebt(
    deps,
    active,
    editor,
    {
      ...editor.initial,
      direction: 'payable',
      counterpartyName: 'Bank',
      amount: '1000',
      currency: 'SAR',
      walletId: cash.id,
    },
    key(),
  );
  const balance = async () => (await walletDetail(active, cash.id)).balanceMinor;
  return { ...ctx, cash, debt, balance };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function monthly(ctx: Ctx, first = '2026-12-01', count = 10) {
  const editor = (await scheduleEditor(ctx.deps, ctx.active, ctx.debt.id))!;
  const items = previewSchedule(editor, {
    firstDueDate: first,
    count,
    frequency: 'monthly',
    interestPerItemMinor: 1000,
  })!;
  await saveSchedule(ctx.deps, ctx.active, editor, {
    frequency: 'monthly',
    reason: 'created',
    items,
  });
  return { editor, items };
}

async function pay(ctx: Ctx, amount: string, localDateTime: string) {
  const editor = (await paymentEditor(ctx.deps, ctx.active, ctx.debt.id))!;
  await recordPayment(
    ctx.deps,
    ctx.active,
    editor,
    { ...editor.initial, walletId: ctx.cash.id, amount, localDateTime },
    key(),
  );
}

const detail = async (ctx: Ctx) =>
  (await debtDetail(ctx.active, ctx.debt.id, ctx.deps.clock.now()))!;

describe('a schedule plans and never posts (D3)', () => {
  it('saves ten monthly installments; balances, owed and entries are unchanged', async () => {
    const ctx = await setup();
    const before = {
      balance: await ctx.balance(),
      owed: (await detail(ctx)).summary.outstandingMinor,
    };
    const entries = (await ctx.active.session.snapshot()).entries.length;
    const { items } = await monthly(ctx);
    expect(items.reduce((s, i) => s + i.expectedPrincipalMinor, 0)).toBe(100000);
    const d = await detail(ctx);
    expect(d.summary.outstandingMinor).toBe(before.owed);
    expect(await ctx.balance()).toBe(before.balance);
    expect((await ctx.active.session.snapshot()).entries.length).toBe(entries);
    expect(d.schedule).toMatchObject({
      paidCount: 0,
      remainingCount: 10,
      needsUpdate: false,
      remainingInterestMinor: 10000,
    });
    expect(d.schedule?.next?.item.dueDate).toBe('2026-12-01');
  });

  it('a retried save writes one version; a version that does not add up is refused', async () => {
    const ctx = await setup();
    const editor = (await scheduleEditor(ctx.deps, ctx.active, ctx.debt.id))!;
    const items = previewSchedule(editor, {
      firstDueDate: '2026-12-01',
      count: 3,
      frequency: 'quarterly',
      interestPerItemMinor: null,
    })!;
    expect(items.map((i) => i.expectedPrincipalMinor)).toEqual([33333, 33333, 33334]);
    expect(items.map((i) => i.dueDate)).toEqual(['2026-12-01', '2027-03-01', '2027-06-01']);
    const input = { frequency: 'quarterly' as const, reason: 'created' as const, items };
    await saveSchedule(ctx.deps, ctx.active, editor, input);
    await saveSchedule(ctx.deps, ctx.active, editor, input);
    expect((await ctx.active.session.debtSchedules.listFor(ctx.debt.id)).versions).toHaveLength(1);
    const other = (await scheduleEditor(ctx.deps, ctx.active, ctx.debt.id))!;
    await expect(
      saveSchedule(ctx.deps, ctx.active, other, { ...input, items: items.slice(1) }),
    ).rejects.toBeInstanceOf(ScheduleError);
  });
});

describe('payments and early payment (D4, D5, D19)', () => {
  it('several payments fill one installment; keeping the schedule finishes earlier', async () => {
    const ctx = await setup();
    await monthly(ctx);
    await pay(ctx, '40', '2026-11-20T10:00');
    await pay(ctx, '60', '2026-11-25T10:00');
    await pay(ctx, '200', '2026-11-28T10:00');
    const d = await detail(ctx);
    expect(d.schedule?.rows.slice(0, 4).map((r) => r.status)).toEqual([
      'paid',
      'paid',
      'paid',
      'upcoming',
    ]);
    expect(d.summary.outstandingMinor).toBe(70000);
  });

  it('reduce later installments keeps the final date and counts the early payment once', async () => {
    const ctx = await setup();
    await monthly(ctx, '2026-11-04');
    await pay(ctx, '100', '2026-11-04T10:00');
    await pay(ctx, '300', '2026-11-04T11:00');
    const editor = (await scheduleEditor(ctx.deps, ctx.active, ctx.debt.id))!;
    const planned = respreadPreview(editor)!;
    // Today is the first installment's date, so it is planned again with the rest.
    expect(planned.at(-1)?.dueDate).toBe('2027-08-04');
    expect(planned.reduce((s, p) => s + p.expectedPrincipalMinor, 0)).toBe(60000);
    await respreadAndSave(ctx.deps, ctx.active, editor, 'afterPayment');
    const d = await detail(ctx);
    expect(d.schedule?.versions).toHaveLength(2);
    expect(d.schedule?.needsUpdate).toBe(false);
    expect(d.schedule?.rows.reduce((s, r) => s + r.remainingMinor, 0)).toBe(60000);
    // The first version is kept as it was (D22).
    expect(d.schedule?.versions[0]?.items[0]?.expectedPrincipalMinor).toBe(10000);
  });
});

describe('Coming up, calendar and reminders (EP-056, EP-033, D7, Q3)', () => {
  it('installments replace the single due date; paid ones leave; nothing is counted', async () => {
    const ctx = await setup();
    await monthly(ctx, '2026-11-06');
    const coming = (await commitmentsOf(ctx.deps, ctx.active)).rows.filter((r) => r.debtId);
    expect(coming).toHaveLength(1);
    expect(coming[0]).toMatchObject({
      kind: 'debt',
      date: '2026-11-06',
      amountMinor: 10000,
      installment: { sequence: 1, count: 10, expectedInterestMinor: 1000 },
    });
    const calendar = await calendarView(ctx.deps, ctx.active, { year: 2026, month: 12 });
    expect(calendar.items.filter((i) => i.debtId)).toEqual([
      expect.objectContaining({ date: '2026-12-06', amountMinor: 10000 }),
    ]);
    await pay(ctx, '100', '2026-11-05T10:00');
    expect((await commitmentsOf(ctx.deps, ctx.active)).rows.filter((r) => r.debtId)).toEqual([]);
  });

  it('reminds before each unpaid installment, and once the day after when asked', async () => {
    const ctx = await setup();
    await monthly(ctx, '2026-11-20', 3);
    const editor = (await debtEditor(ctx.deps, ctx.active, { action: 'edit', id: ctx.debt.id }))!;
    expect(editor.hasSchedule).toBe(true);
    // No due date on the debt: the schedule's dates are enough (EP-038).
    await saveDebt(
      ctx.deps,
      ctx.active,
      editor,
      { ...editor.initial, reminderDaysBefore: 1, overdueReminder: true },
      key(),
    );
    const notices = await reminderNotices(ctx.deps, ctx.active);
    // Within the 30-day window (ADR-043): the first installment's reminder the day before, and
    // its overdue reminder the day after; the later installments' come as the window moves.
    const first = (await detail(ctx)).schedule!.rows[0]!.item.id;
    expect(notices.map((r) => r.id)).toEqual([
      `installment/${first}/1`,
      `installment/${first}/overdue`,
    ]);
    expect(notices.every((r) => r.kind === 'debt' && r.title === 'Bank')).toBe(true);
    expect(notices.map((r) => r.kind === 'debt' && r.installment?.overdue)).toEqual([false, true]);
    // A paid installment reminds no more.
    await pay(ctx, '333.33', '2026-11-05T10:00');
    expect(await reminderNotices(ctx.deps, ctx.active)).toEqual([]);
  });
});

describe('backups (format 7)', () => {
  it('carry the schedule', async () => {
    const ctx = await setup();
    await monthly(ctx);
    expect(BACKUP_FORMAT).toBeGreaterThanOrEqual(7);
    const crypto = {
      randomBytes: (k: number) => new Uint8Array(randomBytes(k)),
      iterations: 10_000,
    };
    const file = bytesSource(
      (await createBackup(ctx.deps, ctx.active, 'correct horse 10', crypto)).parts,
    );
    const opened = await openBackup(file, 'correct horse 10');
    expect(opened.snapshot.records['debt_schedule_versions']).toHaveLength(1);
    expect(opened.snapshot.records['debt_schedule_items']).toHaveLength(10);
  });
});
