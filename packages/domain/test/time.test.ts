import { describe, expect, it } from 'vitest';
import { DomainError, localDateOf } from '../src/index.ts';

describe('localDateOf (ADR-005)', () => {
  it('uses the zone of the event, not UTC', () => {
    // 21:30 UTC on 31 March is 00:30 on 1 April in Riyadh (UTC+3).
    expect(localDateOf('2026-03-31T21:30:00.000Z', 'Asia/Riyadh')).toBe('2026-04-01');
    expect(localDateOf('2026-03-31T21:30:00.000Z', 'UTC')).toBe('2026-03-31');
    expect(localDateOf('2026-03-31T20:59:59.999Z', 'Asia/Riyadh')).toBe('2026-03-31');
  });

  it('follows daylight-saving changes', () => {
    // New York is UTC-5 before 8 March 2026 and UTC-4 after.
    expect(localDateOf('2026-03-08T04:30:00.000Z', 'America/New_York')).toBe('2026-03-07');
    expect(localDateOf('2026-03-09T03:30:00.000Z', 'America/New_York')).toBe('2026-03-08');
    expect(localDateOf('2026-03-09T04:30:00.000Z', 'America/New_York')).toBe('2026-03-09');
  });

  it('crosses year ends', () => {
    expect(localDateOf('2026-12-31T21:00:00.000Z', 'Asia/Riyadh')).toBe('2027-01-01');
  });

  it('rejects bad input with a domain error', () => {
    expect(() => localDateOf('not a date', 'Asia/Riyadh')).toThrow(DomainError);
    expect(() => localDateOf('2026-03-31T21:30:00.000Z', 'Mars/Olympus')).toThrow(DomainError);
  });
});
