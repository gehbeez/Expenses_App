import { describe, expect, it } from 'vitest';
import { DomainError, instantOf, localDateOf, localDateTimeOf } from '../src/index.ts';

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

describe('local date-time and instants (ADR-005, EP-010)', () => {
  it('converts Riyadh wall time both ways', () => {
    expect(instantOf('2026-11-04T00:30', 'Asia/Riyadh')).toBe('2026-11-03T21:30:00.000Z');
    expect(localDateTimeOf('2026-11-03T21:30:00.000Z', 'Asia/Riyadh')).toBe('2026-11-04T00:30');
    expect(localDateTimeOf('2026-11-03T21:30:59.999Z', 'Asia/Riyadh')).toBe('2026-11-04T00:30');
  });

  it('handles daylight saving: a normal summer time, a skipped and a repeated time', () => {
    expect(instantOf('2026-07-01T12:00', 'Europe/Berlin')).toBe('2026-07-01T10:00:00.000Z');
    // 2026-03-29 02:30 does not exist in Berlin; it moves forward by the gap to 03:30 CEST.
    expect(instantOf('2026-03-29T02:30', 'Europe/Berlin')).toBe('2026-03-29T01:30:00.000Z');
    expect(localDateTimeOf('2026-03-29T01:30:00.000Z', 'Europe/Berlin')).toBe('2026-03-29T03:30');
    // 2026-10-25 02:30 happens twice; the earlier (CEST) instant is used.
    expect(instantOf('2026-10-25T02:30', 'Europe/Berlin')).toBe('2026-10-25T00:30:00.000Z');
  });

  it('round-trips across zones and rejects bad input', () => {
    for (const zone of ['Asia/Riyadh', 'America/New_York', 'Asia/Kolkata', 'UTC']) {
      expect(localDateTimeOf(instantOf('2026-02-28T23:59', zone), zone)).toBe('2026-02-28T23:59');
    }
    expect(() => instantOf('2026-02-30T10:00', 'Asia/Riyadh')).toThrow(DomainError);
    expect(() => instantOf('2026-02-28 10:00', 'Asia/Riyadh')).toThrow(DomainError);
    expect(() => instantOf('2026-02-28T10:00', 'Mars/Olympus')).toThrow(DomainError);
  });
});
