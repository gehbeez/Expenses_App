import { describe, expect, it } from 'vitest';
import { REMINDER_CHOICES, reminderChoiceLabel, reminderText } from '../src/index.ts';

describe('reminder wording (EP-033)', () => {
  it('names every choice in both languages', () => {
    for (const language of ['en', 'ar'] as const) {
      const labels = [null, ...REMINDER_CHOICES].map((d) => reminderChoiceLabel(d, language));
      expect(new Set(labels).size).toBe(6);
      expect(labels.every((l) => l.length > 0 && !l.includes('reminder.'))).toBe(true);
    }
  });

  it('says when, for confirm-first and automatic rules, and never an amount', () => {
    const rent = { kind: 'occurrence' as const, title: 'Rent', daysBefore: 1 as const };
    expect(reminderText(rent, 'en')).toEqual({ title: 'Rent', body: 'Due tomorrow' });
    expect(reminderText({ ...rent, automatic: true, daysBefore: 7 }, 'en').body).toBe(
      'Will be recorded in 7 days',
    );
    expect(reminderText({ ...rent, daysBefore: 0 }, 'ar').body).toBe('مستحق اليوم');
    expect(reminderText({ ...rent, daysBefore: 2 }, 'ar').body).toBe('مستحق بعد يومين');
  });

  it('names who is owed for a debt', () => {
    const debt = { kind: 'debt' as const, title: 'Khalid', daysBefore: 3 as const };
    expect(reminderText({ ...debt, direction: 'payable' }, 'en')).toEqual({
      title: 'You owe Khalid',
      body: 'Due in 3 days',
    });
    expect(reminderText({ ...debt, direction: 'receivable' }, 'en').title).toBe('Khalid owes you');
  });

  it('an installment reminder the day after its due date says it was due (EP-038, Q3)', () => {
    const late = {
      kind: 'debt' as const,
      title: 'Bank',
      daysBefore: 0 as const,
      direction: 'payable' as const,
      installment: { overdue: true },
    };
    expect(reminderText(late, 'en')).toEqual({
      title: 'You owe Bank',
      body: 'Was due yesterday and is not fully paid',
    });
    expect(reminderText(late, 'ar').body).not.toMatch(/[0-9]|reminder\./);
  });
});
