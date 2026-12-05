import { describe, expect, it } from 'vitest';
import { actionTargetProblem, type ActionBinding } from '../src/recordAction.ts';

const A = '01a24000-0000-7000-8000-00000000000a';
const B = '01a24000-0000-7000-8000-00000000000b';
const bound: ActionBinding = { recordId: A, profileId: 'p1', address: `id=${A}` };
const now = { recordId: A, profileId: 'p1', address: `id=${A}`, mounted: true };

describe('actionTargetProblem', () => {
  it('lets an action run on the record, profile and address it was started on', () => {
    expect(actionTargetProblem(bound, now)).toBeNull();
    expect(actionTargetProblem(bound, now, A)).toBeNull();
  });

  it('refuses when the screen shows another record', () => {
    expect(actionTargetProblem(bound, { ...now, recordId: B, address: `id=${B}` })).toBe(
      'otherRecord',
    );
  });

  it('refuses a command built for another record, even when the screen matches', () => {
    expect(actionTargetProblem(bound, now, B)).toBe('otherRecord');
  });

  it('refuses when another profile is open (isolation)', () => {
    expect(actionTargetProblem(bound, { ...now, profileId: 'p2' })).toBe('otherProfile');
  });

  it('refuses when the address moved on, or the screen is gone', () => {
    expect(actionTargetProblem(bound, { ...now, address: `id=${B}` })).toBe('moved');
    expect(actionTargetProblem(bound, { ...now, mounted: false })).toBe('moved');
  });
});
