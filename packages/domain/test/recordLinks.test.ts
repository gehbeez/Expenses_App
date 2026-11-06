import { describe, expect, it } from 'vitest';
import { recordLinkId, shareSetStatus } from '../src/index.ts';
import { OWNER, uuid } from './ledgerFixtures.ts';

const link = {
  sourceType: 'transaction',
  sourceId: uuid(1),
  linkType: 'attributedTo',
  targetType: 'person',
  targetId: uuid(2),
};

describe('recordLinkId (ADR-020)', () => {
  it('gives two devices the same id for the same link', () => {
    expect(recordLinkId(OWNER, { ...link })).toBe(recordLinkId(OWNER, { ...link }));
  });

  it.each([
    ['source id', { sourceId: uuid(3) }],
    ['source type', { sourceType: 'transfer' }],
    ['link type', { linkType: 'forEvent' }],
    ['target type', { targetType: 'event' }],
    ['target id', { targetId: uuid(3) }],
  ])('changes with the %s', (_, change) => {
    expect(recordLinkId(OWNER, { ...link, ...change })).not.toBe(recordLinkId(OWNER, link));
  });

  it('changes with the owner, and is a valid v5 id', () => {
    expect(recordLinkId(uuid(9), link)).not.toBe(recordLinkId(OWNER, link));
    expect(recordLinkId(OWNER, link)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5/);
  });
});

describe('shareSetStatus (ADR-028)', () => {
  const bp = (shareBp: number, deletedAt: string | null = null) => ({
    shareBp,
    shareMinor: null,
    deletedAt,
  });
  const minor = (shareMinor: number) => ({ shareBp: null, shareMinor, deletedAt: null });
  const none = { shareBp: null, shareMinor: null, deletedAt: null };

  it.each([
    ['percentages totalling 100%', [bp(6000), bp(4000)], 'ok'],
    ['one third each, rounded to total 100%', [bp(3334), bp(3333), bp(3333)], 'ok'],
    ['percentages short by one basis point', [bp(3333), bp(3333), bp(3333)], 'unbalanced'],
    ['percentages over 100%', [bp(6000), bp(4001)], 'unbalanced'],
    ['amounts summing to the figure', [minor(700), minor(300)], 'ok'],
    ['amounts short of the figure', [minor(700), minor(299)], 'unbalanced'],
    ['amounts over the figure', [minor(700), minor(301)], 'unbalanced'],
    ['percentages and amounts together', [bp(5000), minor(500)], 'mixed'],
    ['shares and a link with none', [bp(10000), none], 'mixed'],
    ['links with no shares', [none, none], 'ok'],
    ['no links', [], 'ok'],
    ['a removed link does not count', [bp(10000), bp(5000, '2026-11-05T09:00:00.000Z')], 'ok'],
    [
      'an amount total past the safe range',
      [minor(Number.MAX_SAFE_INTEGER), minor(5)],
      'unbalanced',
    ],
  ] as const)('%s', (_, links, expected) => {
    expect(shareSetStatus(links, 1000)).toBe(expected);
  });

  it('percentages stay valid when the amount changes; amounts need review', () => {
    expect(shareSetStatus([bp(10000)], 1000)).toBe('ok');
    expect(shareSetStatus([bp(10000)], 2000)).toBe('ok');
    expect(shareSetStatus([minor(1000)], 1000)).toBe('ok');
    expect(shareSetStatus([minor(1000)], 2000)).toBe('unbalanced');
  });
});
