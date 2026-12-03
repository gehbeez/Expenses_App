// EP-038 PR B: repayment schedules (ADR-021, ADR-030; plan section 6; D3 to D5, D15 to D20, Q3).
import { describe, expect, it } from 'vitest';
import type {
  Debt,
  DebtScheduleItem,
  DebtScheduleVersion,
  DebtSettlement,
  LedgerCommand,
} from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  checkNewVersion,
  completeVersions,
  debtScheduleOf,
  emptyLedger,
  generateSchedule,
  outstandingOf,
  reminderSchedule,
  respreadSchedule,
  scheduleDueDate,
  scheduleItemIdOf,
  scheduleVersionIdOf,
  splitEvenly,
  type LedgerState,
  type PlannedItem,
  type ScheduleVersionWithItems,
} from '../src/index.ts';
import {
  DEVICE,
  OWNER,
  WHEN,
  command,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const ids = sequentialIds();
const CASH = uuid(1);
const DEBT = uuid(0x3000);
const NOW = '2026-11-02T09:00:00.000Z';

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const r = applyLedgerCommand(state, c, ids);
  if (!r.outcome.ok) throw new Error(r.outcome.message);
  return r.state;
}

/** A 1,000.00 loan received in cash on 1 November 2026. */
function loan(): LedgerState {
  let s = apply(emptyLedger([wallet(1, 'SAR')]), opening(1, 500000));
  s = apply(
    s,
    command('debt.open', {
      debtId: DEBT,
      direction: 'payable',
      personId: null,
      counterpartyName: 'Bank',
      principalMinor: 100000,
      currency: 'SAR',
      cash: { walletId: CASH, movementId: uuid(0x3001) },
      dueDate: null,
      note: null,
      ...WHEN,
    }),
  );
  return s;
}

let next = 0x3100;
const pay = (amount: number, date = '2026-11-20') =>
  command('debt.settle', {
    settlementId: uuid(next++),
    debtId: DEBT,
    walletId: CASH,
    movementId: uuid(next++),
    principalMinor: amount,
    interest: null,
    excess: null,
    note: null,
    occurredAt: `${date}T09:00:00.000Z`,
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: date,
  });

const debtOf = (s: LedgerState): Debt => s.debts.get(DEBT)!;
const settlementsOf = (s: LedgerState): DebtSettlement[] => [...s.debtSettlements.values()];

/** Saves a version as the application will: derived ids, the repaid figure of the moment. */
function version(
  s: LedgerState,
  existing: ScheduleVersionWithItems[],
  effectiveDate: string,
  planned: PlannedItem[],
): ScheduleVersionWithItems {
  const number = existing.length + 1;
  const id = scheduleVersionIdOf(DEBT, number);
  const meta = (n: string) => ({
    id: n,
    ownerId: OWNER,
    createdAt: NOW,
    updatedAt: NOW,
    schemaVersion: 1,
    version: 0,
    deletedAt: null,
    deviceId: DEVICE,
  });
  const repaid = settlementsOf(s)
    .filter((x) => x.status === 'posted')
    .reduce((sum, x) => sum + x.principalMinor, 0);
  const v: DebtScheduleVersion = {
    ...meta(id),
    debtId: DEBT,
    number,
    effectiveDate,
    frequency: 'monthly',
    reason: number === 1 ? 'created' : 'adjusted',
    itemCount: planned.length,
    repaidBeforeMinor: repaid,
  };
  const items: DebtScheduleItem[] = planned.map((p, n) => ({
    ...meta(scheduleItemIdOf(id, n + 1)),
    debtId: DEBT,
    versionId: id,
    sequence: n + 1,
    ...p,
  }));
  return { version: v, items };
}

const flat = (vs: ScheduleVersionWithItems[]) => ({
  versions: vs.map((v) => v.version),
  items: vs.flatMap((v) => v.items),
});

const scheduleOf = (s: LedgerState, vs: ScheduleVersionWithItems[], today: string) => {
  const { versions, items } = flat(vs);
  return debtScheduleOf(debtOf(s), settlementsOf(s), versions, items, today)!;
};

const ten = () =>
  generateSchedule({
    firstDueDate: '2026-12-01',
    count: 10,
    frequency: 'monthly',
    totalMinor: 100000,
    interestPerItemMinor: 1000,
  })!;

describe('generating a schedule (D15 to D17)', () => {
  it('weekly, every two weeks, monthly and quarterly dates; a short month takes its last day', () => {
    expect(scheduleDueDate('2026-01-31', 'monthly', 1)).toBe('2026-02-28');
    expect(scheduleDueDate('2026-01-31', 'monthly', 2)).toBe('2026-03-31');
    expect(scheduleDueDate('2028-01-31', 'monthly', 1)).toBe('2028-02-29');
    expect(scheduleDueDate('2026-11-30', 'quarterly', 1)).toBe('2027-02-28');
    expect(scheduleDueDate('2026-12-28', 'weekly', 1)).toBe('2027-01-04');
    expect(scheduleDueDate('2026-12-28', 'biweekly', 2)).toBe('2027-01-25');
  });

  it('splits evenly, the last installment taking the rounding difference', () => {
    expect(splitEvenly(100000, 3)).toEqual([33333, 33333, 33334]);
    expect(splitEvenly(1000, 7)).toEqual([142, 142, 142, 142, 142, 142, 148]);
    expect(splitEvenly(2, 3)).toBeNull();
    const items = ten();
    expect(items.reduce((s, i) => s + i.expectedPrincipalMinor, 0)).toBe(100000);
    expect(items[0]).toEqual({
      dueDate: '2026-12-01',
      expectedPrincipalMinor: 10000,
      expectedInterestMinor: 1000,
    });
  });

  it('ids are derived, so two devices make the same version and items', () => {
    expect(scheduleVersionIdOf(DEBT, 2)).toBe(scheduleVersionIdOf(DEBT, 2));
    expect(scheduleVersionIdOf(DEBT, 2)).not.toBe(scheduleVersionIdOf(DEBT, 3));
    const v = scheduleVersionIdOf(DEBT, 1);
    expect(scheduleItemIdOf(v, 1)).not.toBe(scheduleItemIdOf(v, 2));
  });
});

describe('status from payments (D5, D19, D20, ADR-030)', () => {
  it('fills installments oldest first; several payments go toward one; overdue is derived', () => {
    let s = loan();
    const v1 = [version(s, [], '2026-11-01', ten())];
    let sch = scheduleOf(s, v1, '2026-11-15');
    expect(sch.rows.map((r) => r.status).slice(0, 2)).toEqual(['upcoming', 'upcoming']);
    expect(sch.needsUpdate).toBe(false);
    expect(sch.remainingInterestMinor).toBe(10000);
    s = apply(s, pay(4000));
    s = apply(s, pay(3000));
    sch = scheduleOf(s, v1, '2026-11-25');
    expect(sch.rows[0]).toMatchObject({
      paidMinor: 7000,
      remainingMinor: 3000,
      status: 'partlyPaid',
    });
    sch = scheduleOf(s, v1, '2026-12-02');
    expect(sch.rows[0]?.status).toBe('overdue');
    expect(sch.next?.item.sequence).toBe(1);
    // A void restores what was owed and re-derives the installments (D20).
    const first = settlementsOf(s)[0]!;
    s = apply(
      s,
      command('debt.voidSettlement', { settlementId: first.id }, { expectedVersion: 0 }),
    );
    sch = scheduleOf(s, v1, '2026-11-25');
    expect(sch.rows[0]).toMatchObject({ paidMinor: 3000, remainingMinor: 7000 });
  });

  it('an early payment with the schedule kept finishes it earlier (D4, default)', () => {
    let s = loan();
    const v1 = [version(s, [], '2026-11-01', ten())];
    s = apply(s, pay(30000, '2026-11-20'));
    const sch = scheduleOf(s, v1, '2026-11-25');
    expect(sch.rows.slice(0, 3).map((r) => r.status)).toEqual(['paid', 'paid', 'paid']);
    expect(sch.paidCount).toBe(3);
    expect(sch.remainingCount).toBe(7);
    expect(sch.rows.at(-1)?.item.dueDate).toBe('2027-09-01');
  });

  it('a settled or written-off debt closes what is left; nothing is overdue', () => {
    let s = loan();
    const v1 = [version(s, [], '2026-11-01', ten())];
    s = apply(s, pay(20000));
    s = apply(
      s,
      command('debt.writeOff', { debtId: DEBT, reason: null, ...WHEN }, { expectedVersion: 0 }),
    );
    const sch = scheduleOf(s, v1, '2027-06-01');
    expect(sch.rows.filter((r) => r.status === 'closed')).toHaveLength(8);
    expect(sch.next).toBeNull();
    expect(sch.remainingInterestMinor).toBe(0);
  });
});

describe('versions (D3, D4, D22)', () => {
  it('reduce later installments, same final date: the early payment is not counted twice', () => {
    let s = loan();
    const v1 = [version(s, [], '2026-11-01', ten())];
    // December's installment paid on time, then 300 more early, in December.
    s = apply(s, pay(10000, '2026-12-01'));
    s = apply(s, pay(30000, '2026-12-10'));
    const today = '2026-12-15';
    const planned = respreadSchedule(debtOf(s), settlementsOf(s), v1, today)!;
    expect(planned).toHaveLength(9);
    expect(planned.at(-1)?.dueDate).toBe('2027-09-01');
    expect(planned.reduce((sum, p) => sum + p.expectedPrincipalMinor, 0)).toBe(60000);
    expect(planned[0]?.expectedPrincipalMinor).toBe(6666);
    expect(checkNewVersion(debtOf(s), settlementsOf(s), v1, today, planned, today)).toBeNull();
    const v2 = [...v1, version(s, v1, today, planned)];
    const sch = scheduleOf(s, v2, today);
    expect(sch.rows).toHaveLength(10);
    expect(sch.rows[0]).toMatchObject({ status: 'paid' });
    expect(sch.rows[1]).toMatchObject({ paidMinor: 0, remainingMinor: 6666, status: 'upcoming' });
    expect(sch.needsUpdate).toBe(false);
    // Later payments fill the new installments.
    s = apply(s, pay(6666, '2027-01-01'));
    expect(scheduleOf(s, v2, '2027-01-02').rows[1]?.status).toBe('paid');
  });

  it('never changes what is owed; a schedule that no longer matches it says so', () => {
    let s = loan();
    const before = outstandingOf(debtOf(s), settlementsOf(s));
    const v1 = [version(s, [], '2026-11-01', ten())];
    expect(outstandingOf(debtOf(s), settlementsOf(s))).toBe(before);
    s = apply(
      s,
      command(
        'debt.addCharge',
        {
          debtId: DEBT,
          charge: {
            chargeId: uuid(0x3200),
            transactionId: uuid(0x3201),
            kind: 'latePayment',
            amountMinor: 2500,
            addedToDebt: true,
            walletId: CASH,
            categoryId: uuid(0x900),
            note: null,
          },
          ...WHEN,
        },
        { expectedVersion: 0 },
      ),
    );
    expect(scheduleOf(s, v1, '2026-11-15').needsUpdate).toBe(true);
    const planned = respreadSchedule(debtOf(s), settlementsOf(s), v1, '2026-11-15')!;
    expect(planned.reduce((sum, p) => sum + p.expectedPrincipalMinor, 0)).toBe(102500);
    const v2 = [...v1, version(s, v1, '2026-11-15', planned)];
    expect(scheduleOf(s, v2, '2026-11-15').needsUpdate).toBe(false);
  });

  it('refuses a version that does not add up, starts in the past, or is not after the latest', () => {
    const s = loan();
    const debt = debtOf(s);
    const set = settlementsOf(s);
    const short = ten().slice(1);
    expect(checkNewVersion(debt, set, [], '2026-11-01', short, '2026-11-02')).toBe('doesNotAddUp');
    expect(checkNewVersion(debt, set, [], '2026-11-01', [], '2026-11-02')).toBe('empty');
    const v1 = [version(s, [], '2026-11-01', ten())];
    const again = respreadSchedule(debt, set, v1, '2026-11-02')!;
    expect(checkNewVersion(debt, set, v1, '2026-11-01', again, '2026-11-02')).toBe('pastEffective');
    expect(checkNewVersion(debt, set, v1, '2026-12-05', again, '2026-11-02')).toBe(
      'beforeEffective',
    );
  });

  it('a version whose items have not all arrived is not read', () => {
    const s = loan();
    const v = version(s, [], '2026-11-01', ten());
    expect(completeVersions([v.version], v.items.slice(0, 9))).toEqual([]);
    expect(completeVersions([v.version], v.items)).toHaveLength(1);
  });

  it('earlier versions stay as they were', () => {
    const s = loan();
    const v1 = version(s, [], '2026-11-01', ten());
    const copy = structuredClone(v1);
    const planned = respreadSchedule(debtOf(s), settlementsOf(s), [v1], '2026-11-15')!;
    version(s, [v1], '2026-11-15', planned);
    expect(v1).toEqual(copy);
  });
});

describe('installment reminders (D7, Q3)', () => {
  const base = {
    debtId: DEBT,
    itemId: uuid(0x3300),
    dueDate: '2026-11-20',
    reminderDaysBefore: 1 as const,
    overdueReminder: true,
  };
  it('one before, and one the day after the due date; no repeats; never an amount', () => {
    const list = reminderSchedule(
      { rules: [], debts: [], installments: [base], timeZone: 'Asia/Riyadh' },
      '2026-11-10T00:00:00.000Z',
    );
    expect(list.map((r) => r.id)).toEqual([
      `installment/${base.itemId}/1`,
      `installment/${base.itemId}/overdue`,
    ]);
    expect(list[0]?.fireAt).toBe('2026-11-19T06:00:00.000Z');
    expect(list[1]?.fireAt).toBe('2026-11-21T06:00:00.000Z');
    expect(JSON.stringify(list)).not.toMatch(/Minor/);
  });

  it('the overdue reminder is off by default, and gone once its day has passed', () => {
    const off = reminderSchedule(
      {
        rules: [],
        debts: [],
        installments: [{ ...base, overdueReminder: false }],
        timeZone: 'Asia/Riyadh',
      },
      '2026-11-10T00:00:00.000Z',
    );
    expect(off.map((r) => r.id)).toEqual([`installment/${base.itemId}/1`]);
    const late = reminderSchedule(
      { rules: [], debts: [], installments: [base], timeZone: 'Asia/Riyadh' },
      '2026-11-23T00:00:00.000Z',
    );
    expect(late).toEqual([]);
  });
});
