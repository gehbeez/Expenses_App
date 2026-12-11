// EP-040 and EP-058 (ADR-028; Batch 11 D5, D7): shares, Needs review, person totals that always add
// up to eligible spending, and member budget use.
import type { Refund, Transaction } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  attributionOf,
  checkAttribution,
  divideByAttribution,
  memberBudgetUse,
  personSpending,
  type AttributionShare,
} from '../src/index.ts';
import { DEVICE, ISSUED_AT, OWNER, uuid } from './ledgerFixtures.ts';

const FOOD = uuid(0x601);
const SCHOOL = uuid(0x602);
const ALI = uuid(0x701);
const SARA = uuid(0x702);
const OMAR = uuid(0x703);

const meta = (id: string) => ({
  id,
  ownerId: OWNER,
  createdAt: ISSUED_AT,
  updatedAt: ISSUED_AT,
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: DEVICE,
});
const tx = (n: number, over: Partial<Transaction> = {}): Transaction => ({
  ...meta(uuid(0x800 + n)),
  occurredAt: '2026-11-10T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-10',
  kind: 'expense',
  walletId: uuid(1),
  categoryId: FOOD,
  amountMinor: 1000,
  currency: 'SAR',
  note: null,
  priority: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  transferId: null,
  ...over,
});
const refund = (n: number, original: Transaction | null, amount: number): Refund => ({
  ...meta(uuid(0xa00 + n)),
  schemaVersion: 1,
  occurredAt: '2026-11-20T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-20',
  walletId: uuid(1),
  originalTransactionId: original?.id ?? null,
  categoryId: original ? null : FOOD,
  amountMinor: amount,
  currency: 'SAR',
  appliedAmountMinor: amount,
  appliedCurrency: 'SAR',
  rate: null,
  rateDate: null,
  note: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
});
const bp = (personId: string, shareBp: number): AttributionShare => ({
  personId,
  shareBp,
  shareMinor: null,
});
const minor = (personId: string, shareMinor: number): AttributionShare => ({
  personId,
  shareBp: null,
  shareMinor,
});

describe('attributionOf and divideByAttribution', () => {
  it('splits percentages exactly by largest remainder, in share order', () => {
    const a = attributionOf(1000, [bp(ALI, 3333), bp(SARA, 3333), bp(OMAR, 3334)]);
    expect(a.status).toBe('ok');
    const d = divideByAttribution(1000, a);
    expect([...d.byPerson.values()]).toEqual([333, 333, 334]);
    expect(d.unallocatedMinor).toBe(0);
  });

  it('keeps amount shares as typed when they add up', () => {
    const a = attributionOf(1000, [minor(ALI, 700), minor(SARA, 300)]);
    expect(a.status).toBe('ok');
    expect([...divideByAttribution(1000, a).byPerson.values()]).toEqual([700, 300]);
  });

  it('amount shares short of a raised amount: Needs review, the rest Unallocated, never rescaled', () => {
    const a = attributionOf(1200, [minor(ALI, 700), minor(SARA, 300)]);
    expect(a.status).toBe('needsReview');
    const d = divideByAttribution(1200, a);
    expect(d.byPerson.get(ALI)).toBe(700);
    expect(d.byPerson.get(SARA)).toBe(300);
    expect(d.unallocatedMinor).toBe(200);
  });

  it('amount shares above a lowered amount: nobody is overstated, Unallocated is never negative', () => {
    const a = attributionOf(800, [minor(ALI, 700), minor(SARA, 300)]);
    expect(a.status).toBe('needsReview');
    const d = divideByAttribution(800, a);
    expect(d.byPerson.get(ALI)).toBe(0);
    expect(d.byPerson.get(SARA)).toBe(0);
    expect(d.unallocatedMinor).toBe(800);
  });

  it('mixed, zero or missing shares put everything in Unallocated', () => {
    for (const shares of [
      [bp(ALI, 5000), minor(SARA, 500)],
      [{ personId: ALI, shareBp: null, shareMinor: null }],
      [bp(ALI, 12000)],
    ]) {
      const d = divideByAttribution(1000, attributionOf(1000, shares));
      expect(d.unallocatedMinor).toBe(1000);
      expect([...d.byPerson.values()].every((v) => v === 0)).toBe(true);
    }
  });

  it('no shares: the whole figure is Not attributed', () => {
    const d = divideByAttribution(1000, attributionOf(1000, []));
    expect(d.notAttributedMinor).toBe(1000);
    expect(d.byPerson.size).toBe(0);
  });

  it('a refund divides like its original, and a negative figure divides as its opposite', () => {
    const a = attributionOf(1000, [minor(ALI, 700), minor(SARA, 300)]);
    const d = divideByAttribution(-100, a);
    expect(d.byPerson.get(ALI)).toBe(-70);
    expect(d.byPerson.get(SARA)).toBe(-30);
  });

  it('works for currencies with 0 and 3 decimals alike (amounts are minor units)', () => {
    const jpy = divideByAttribution(1001, attributionOf(1001, [bp(ALI, 5000), bp(SARA, 5000)]));
    expect([...jpy.byPerson.values()]).toEqual([501, 500]);
    const kwd = divideByAttribution(1, attributionOf(1, [bp(ALI, 5000), bp(SARA, 5000)]));
    expect([...kwd.byPerson.values()]).toEqual([1, 0]);
  });
});

describe('checkAttribution', () => {
  it('accepts exact sets and an empty set', () => {
    expect(() => checkAttribution(1000, [])).not.toThrow();
    expect(() => checkAttribution(1000, [bp(ALI, 6000), bp(SARA, 4000)])).not.toThrow();
    expect(() => checkAttribution(1000, [minor(ALI, 999), minor(SARA, 1)])).not.toThrow();
  });

  it.each([
    ['attribution:not100', [bp(ALI, 6000), bp(SARA, 3000)]],
    ['attribution:notAmount', [minor(ALI, 600), minor(SARA, 300)]],
    ['attribution:mixed', [bp(ALI, 6000), minor(SARA, 400)]],
    ['attribution:duplicatePerson', [bp(ALI, 5000), bp(ALI, 5000)]],
    ['attribution:notPositive', [bp(ALI, 10000), bp(SARA, 0)]],
  ])('refuses %s', (code, lines) => {
    expect(() => checkAttribution(1000, lines)).toThrow(code);
  });
});

describe('personSpending', () => {
  it('counts each expense once and nets refunds by the original shares', () => {
    const shared = tx(1, { amountMinor: 1000 });
    const ali = tx(2, { amountMinor: 500, categoryId: SCHOOL });
    const none = tx(3, { amountMinor: 250 });
    const r = refund(1, shared, 200);
    const shares = new Map<string, AttributionShare[]>([
      [shared.id, [bp(ALI, 5000), bp(SARA, 5000)]],
      [ali.id, [bp(ALI, 10000)]],
    ]);
    const s = personSpending({
      currency: 'SAR',
      expenses: [shared, ali, none, ali],
      refunds: [r],
      originals: new Map([[shared.id, shared]]),
      sharesOf: (id) => shares.get(id) ?? [],
    });
    expect(s.total).toEqual({ grossMinor: 1750, refundsMinor: 200, netMinor: 1550 });
    expect(s.byPerson.get(ALI)).toEqual({ grossMinor: 1000, refundsMinor: 100, netMinor: 900 });
    expect(s.byPerson.get(SARA)).toEqual({ grossMinor: 500, refundsMinor: 100, netMinor: 400 });
    expect(s.notAttributed.netMinor).toBe(250);
  });

  it('with a category filter, a split counts its matching lines', () => {
    const split = tx(1, {
      amountMinor: 1000,
      categoryId: null,
      allocations: [
        { categoryId: FOOD, amountMinor: 600, note: null },
        { categoryId: SCHOOL, amountMinor: 400, note: null },
      ],
    });
    const s = personSpending({
      currency: 'SAR',
      expenses: [split],
      refunds: [],
      originals: new Map(),
      sharesOf: () => [bp(ALI, 7500), bp(SARA, 2500)],
      categoryIds: new Set([SCHOOL]),
    });
    expect(s.total.netMinor).toBe(400);
    expect(s.byPerson.get(ALI)?.netMinor).toBe(300);
    expect(s.byPerson.get(SARA)?.netMinor).toBe(100);
  });

  it('an unlinked refund is not attributed; other currencies and income are left out', () => {
    const s = personSpending({
      currency: 'SAR',
      expenses: [tx(1, { currency: 'USD' }), tx(2, { kind: 'income' })],
      refunds: [refund(1, null, 50)],
      originals: new Map(),
      sharesOf: () => [bp(ALI, 10000)],
    });
    expect(s.total.netMinor).toBe(-50);
    expect(s.notAttributed.netMinor).toBe(-50);
    expect(s.byPerson.size).toBe(0);
  });

  it('counts Needs review sets', () => {
    const t = tx(1, { amountMinor: 900 });
    const s = personSpending({
      currency: 'SAR',
      expenses: [t],
      refunds: [],
      originals: new Map(),
      sharesOf: () => [minor(ALI, 500), minor(SARA, 500)],
    });
    expect(s.needsReviewCount).toBe(1);
    expect(s.unallocated.netMinor).toBe(900);
  });

  it('property: person rows + Not attributed + Unallocated = eligible spending, exactly', () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const people = [ALI, SARA, OMAR];
    for (let run = 0; run < 300; run++) {
      const expenses: Transaction[] = [];
      const refunds: Refund[] = [];
      const shares = new Map<string, AttributionShare[]>();
      const count = 1 + Math.floor(rnd() * 8);
      for (let i = 0; i < count; i++) {
        const amount = 1 + Math.floor(rnd() * 100000);
        const split = rnd() < 0.3 && amount > 1;
        const first = 1 + Math.floor(rnd() * (amount - 1));
        const t = tx(run * 20 + i, {
          amountMinor: amount,
          ...(split
            ? {
                categoryId: null,
                allocations: [
                  { categoryId: FOOD, amountMinor: first, note: null },
                  { categoryId: SCHOOL, amountMinor: amount - first, note: null },
                ],
              }
            : { categoryId: rnd() < 0.5 ? FOOD : SCHOOL }),
          inReports: rnd() > 0.1,
        });
        expenses.push(t);
        const kind = rnd();
        const n = 1 + Math.floor(rnd() * 3);
        const chosen = people.slice(0, n);
        if (kind < 0.25) shares.set(t.id, []);
        else if (kind < 0.55) {
          const parts = chosen.map(() => 1 + Math.floor(rnd() * 100));
          const sum = parts.reduce((a, b) => a + b, 0);
          let left = 10000;
          shares.set(
            t.id,
            chosen.map((p, j) => {
              const v =
                j === chosen.length - 1 ? left : Math.floor(((parts[j] ?? 1) * 10000) / sum);
              left -= v;
              return bp(p, v);
            }),
          );
        } else {
          // Amounts that may add up, fall short or run over (an amount changed later).
          const drift = Math.floor((rnd() - 0.5) * amount);
          const target = Math.max(chosen.length, amount + (kind < 0.8 ? 0 : drift));
          let left = target;
          shares.set(
            t.id,
            chosen.map((p, j) => {
              const v =
                j === chosen.length - 1
                  ? left
                  : Math.max(1, Math.floor(left / (chosen.length - j)));
              left -= v;
              return minor(p, Math.max(1, v));
            }),
          );
        }
        if (rnd() < 0.3) refunds.push(refund(run * 20 + i, t, 1 + Math.floor(rnd() * amount)));
      }
      const filter = rnd() < 0.3 ? new Set([SCHOOL]) : undefined;
      const s = personSpending({
        currency: 'SAR',
        expenses,
        refunds,
        originals: new Map(expenses.map((t) => [t.id, t])),
        sharesOf: (id) => shares.get(id) ?? [],
        ...(filter ? { categoryIds: filter } : {}),
      });
      for (const field of ['grossMinor', 'refundsMinor', 'netMinor'] as const) {
        let sum = s.notAttributed[field] + s.unallocated[field];
        for (const row of s.byPerson.values()) sum += row[field];
        expect(sum).toBe(s.total[field]);
      }
      expect(s.unallocated.grossMinor).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('memberBudgetUse', () => {
  it('works out left, used % and status', () => {
    expect(memberBudgetUse(1000, 850)).toEqual({
      spentMinor: 850,
      leftMinor: 150,
      utilizationBp: 8500,
      status: 'approaching',
    });
    expect(memberBudgetUse(1000, 1200).status).toBe('exceeded');
    expect(memberBudgetUse(1000, -50).utilizationBp).toBe(0);
  });
});
