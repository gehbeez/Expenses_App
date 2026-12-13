import type { ReminderNotice } from '@expense-planner/application';
import { reset, state } from './mocks/expoNotifications.ts';
import {
  askPermission,
  reminderTarget,
  scheduleReminders,
} from '../src/reminders/notifications.ts';

// EP-033 (ADR-043): the Android adapter schedules the list the data gives, never with an amount.

const NOW = '2026-12-01T06:00:00.000Z';

const rule = (over: Partial<ReminderNotice> = {}): ReminderNotice =>
  ({
    kind: 'occurrence',
    id: 'occurrence/a/1',
    fireAt: '2026-12-04T06:00:00.000Z',
    dueAt: '2026-12-05T06:00:00.000Z',
    date: '2026-12-05',
    daysBefore: 1,
    ruleId: 'rule-1',
    occurrenceId: 'a',
    automatic: false,
    title: 'Rent',
    direction: null,
    ...over,
  }) as ReminderNotice;

const debt: ReminderNotice = {
  kind: 'debt',
  id: 'debt/d/2026-12-10/3',
  fireAt: '2026-12-07T06:00:00.000Z',
  dueAt: '2026-12-10T21:00:00.000Z',
  date: '2026-12-10',
  daysBefore: 3,
  debtId: 'debt-1',
  title: 'Khalid',
  direction: 'payable',
};

beforeEach(reset);

describe('Android reminders (EP-033)', () => {
  it('schedules each reminder still to come, at its time, in the reminders channel', async () => {
    state.status = 'granted';
    const done = await scheduleReminders(
      [rule(), rule({ id: 'past', fireAt: '2026-11-30T06:00:00.000Z' }), debt],
      NOW,
      'en',
    );
    expect(done).toBe(2);
    expect(state.channels).toEqual([{ id: 'reminders', name: 'Reminders' }]);
    expect(
      state.scheduled.map((s) => [s.identifier, s.content.title, s.content.body, s.trigger.date]),
    ).toEqual([
      ['occurrence/a/1', 'Rent', 'Due tomorrow', new Date('2026-12-04T06:00:00.000Z')],
      ['debt/d/2026-12-10/3', 'You owe Khalid', 'Due in 3 days', new Date(debt.fireAt)],
    ]);
    expect(state.scheduled[0]?.content.data).toEqual({ kind: 'occurrence', ruleId: 'rule-1' });
    expect(state.scheduled[0]?.trigger).toMatchObject({ type: 'date', channelId: 'reminders' });
    // D6: no amount anywhere in what is scheduled.
    expect(JSON.stringify(state.scheduled.map((s) => s.content))).not.toMatch(/\d+\.\d\d|SAR/);
  });

  it('replaces what was scheduled, and schedules nothing without permission', async () => {
    state.status = 'granted';
    await scheduleReminders([rule(), debt], NOW, 'ar');
    expect(state.scheduled[1]?.content.title).toBe('عليك لـ Khalid');
    await scheduleReminders([debt], NOW, 'en');
    expect(state.scheduled.map((s) => s.identifier)).toEqual([debt.id]);
    state.status = 'denied';
    expect(await scheduleReminders([debt], NOW, 'en')).toBe(0);
    expect(state.scheduled).toEqual([]);
  });

  it('asks for permission once, and not again once it was refused', async () => {
    state.grantOnAsk = false;
    expect(await askPermission()).toBe('denied');
    expect(await askPermission()).toBe('denied');
    expect(state.requests).toBe(1);
  });

  it('opens the rule or the debt', () => {
    expect(reminderTarget({ kind: 'occurrence', ruleId: 'r' })).toEqual({
      pathname: '/recurring-rule',
      params: { id: 'r' },
    });
    expect(reminderTarget({ kind: 'debt', debtId: 'd' })).toEqual({
      pathname: '/debt',
      params: { id: 'd' },
    });
    // EP-041: a card's due date opens its wallet on S07.
    expect(reminderTarget({ kind: 'cardDue', walletId: 'w' })).toBe('/wallets/w');
  });
});
