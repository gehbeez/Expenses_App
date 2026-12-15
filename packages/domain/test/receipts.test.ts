// EP-017 (ADR-022, ADR-052 revision 2): receipt arithmetic and purchases paid from several wallets.
import type {
  LedgerCommand,
  Receipt,
  ReceiptAdjustment,
  ReceiptItem,
  Transaction,
} from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  applyLedgerCommand,
  categoryLines,
  emptyLedger,
  receiptBreakdown,
  receiptLineTotal,
  receiptMatches,
  receiptProblems,
  spreadOverPayments,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import {
  WHEN,
  command,
  expense,
  ok,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const ids = sequentialIds(0x400000);
const FOOD = uuid(0x601);
const HOUSEHOLD = uuid(0x602);
const TOYS = uuid(0x603);
const FEES = uuid(0x604);

const item = (totalMinor: number, categoryId: string | null, extra: Partial<ReceiptItem> = {}) =>
  ({
    kind: 'item',
    description: 'x',
    quantity: '1',
    unit: null,
    unitPriceMinor: totalMinor,
    totalMinor,
    discountMinor: 0,
    taxMinor: 0,
    taxable: true,
    categoryId,
    note: null,
    ...extra,
  }) satisfies ReceiptItem;
const adjust = (
  kind: ReceiptAdjustment['kind'],
  amountMinor: number,
  categoryId: string | null = null,
): ReceiptAdjustment => ({ kind, description: null, amountMinor, categoryId, note: null });
const receipt = (lines: Receipt['lines'], pricesIncludeTax = false) => ({
  pricesIncludeTax,
  lines,
});
const byCategory = (r: ReturnType<typeof receipt>): Record<string, number> =>
  Object.fromEntries<number>(
    receiptBreakdown(r).categories.map((c) => [String(c.categoryId), c.amountMinor]),
  );
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

describe('line totals', () => {
  it('multiplies quantity by unit price, half away from zero, exactly', () => {
    expect(receiptLineTotal('1.5', 333)).toBe(500); // 499.5
    expect(receiptLineTotal('0.333', 3)).toBe(1); // 0.999
    expect(receiptLineTotal('2', 1250)).toBe(2500);
    expect(receiptLineTotal('0.001', 499)).toBe(0); // 0.499
    expect(receiptLineTotal('999999999.999', 9007)).toBe(9_006_999_999_991);
  });

  it('refuses a total past the safe range', () => {
    expect(() => receiptLineTotal('999999999', Number.MAX_SAFE_INTEGER)).toThrow(
      'receipt:tooLarge',
    );
  });
});

describe('receipt breakdown (ADR-052, revision 2)', () => {
  it('counts an item discount and tax in the item own category', () => {
    const r = receipt([
      item(1000, FOOD, { discountMinor: 100, taxMinor: 135 }),
      item(500, HOUSEHOLD),
    ]);
    expect(byCategory(r)).toEqual({ [FOOD]: 1035, [HOUSEHOLD]: 500 });
    expect(receiptBreakdown(r).totalMinor).toBe(1535);
  });

  it('spreads a receipt discount over every item in proportion, exactly', () => {
    const r = receipt([
      item(1000, FOOD),
      item(2000, HOUSEHOLD),
      item(1, TOYS),
      adjust('discount', -301),
    ]);
    const b = receiptBreakdown(r);
    expect(b.totalMinor).toBe(2700);
    expect(byCategory(r)).toEqual({ [FOOD]: 900, [HOUSEHOLD]: 1799, [TOYS]: 1 });
    expect(sum(b.categories.map((c) => c.amountMinor))).toBe(b.totalMinor);
  });

  it('spreads exclusive VAT over the taxable items only', () => {
    const r = receipt([
      item(1000, FOOD, { taxable: false }),
      item(2000, HOUSEHOLD),
      item(1000, TOYS),
      adjust('tax', 450),
    ]);
    expect(byCategory(r)).toEqual({ [FOOD]: 1000, [HOUSEHOLD]: 2300, [TOYS]: 1150 });
    expect(receiptBreakdown(r).totalMinor).toBe(4450);
  });

  it('never counts VAT twice when prices include it', () => {
    const r = receipt([item(1150, FOOD, { taxMinor: 150 }), adjust('tax', 150)], true);
    const b = receiptBreakdown(r);
    expect(b.totalMinor).toBe(1150);
    expect(byCategory(r)).toEqual({ [FOOD]: 1150 });
    expect(b.taxIncludedMinor).toBe(300);
  });

  it('keeps an adjustment given a category in that category', () => {
    const r = receipt([item(1000, FOOD), adjust('tax', 50, FEES), adjust('discount', -100, FOOD)]);
    expect(byCategory(r)).toEqual({ [FOOD]: 900, [FEES]: 50 });
  });

  it('spreads rounding of either sign, ties to the earlier item', () => {
    expect(
      byCategory(receipt([item(500, FOOD), item(500, HOUSEHOLD), adjust('rounding', 1)])),
    ).toEqual({ [FOOD]: 501, [HOUSEHOLD]: 500 });
    expect(
      byCategory(receipt([item(500, FOOD), item(500, HOUSEHOLD), adjust('rounding', -1)])),
    ).toEqual({ [FOOD]: 499, [HOUSEHOLD]: 500 });
  });

  it('reports a tax with no taxable item as unspread, under no category', () => {
    const r = receipt([item(1000, FOOD, { taxable: false }), adjust('tax', 150)]);
    const b = receiptBreakdown(r);
    expect(b.unspread).toEqual([1]);
    expect(b.totalMinor).toBe(1150);
    expect(byCategory(r)).toEqual({ [FOOD]: 1000, null: 150 });
  });

  it('always reconciles items, adjustments, categories and total', () => {
    for (let seed = 1; seed < 200; seed++) {
      let x = seed;
      const rnd = (n: number) => ((x = (x * 1103515245 + 12345) % 2147483648), x % n);
      const lines: Receipt['lines'] = [];
      for (let i = 0; i < 1 + rnd(6); i++) {
        const total = 1 + rnd(5000);
        lines.push(
          item(total, [FOOD, HOUSEHOLD, TOYS][rnd(3)] ?? FOOD, {
            discountMinor: rnd(total),
            taxMinor: rnd(300),
            taxable: rnd(4) !== 0,
          }),
        );
      }
      lines.push(
        adjust('discount', -rnd(100)),
        adjust('tax', rnd(400)),
        adjust('rounding', rnd(5) - 2),
      );
      for (const inclusive of [false, true]) {
        const b = receiptBreakdown(receipt(lines, inclusive));
        expect(sum(b.categories.map((c) => c.amountMinor))).toBe(b.totalMinor);
      }
    }
  });
});

describe('confirm checks', () => {
  const r = receipt([item(1000, FOOD), item(500, HOUSEHOLD)]);
  it('accepts a receipt that adds up to the payment', () => {
    expect(receiptProblems(r, { amountMinor: 1500 })).toEqual([]);
  });
  it('names each problem', () => {
    expect(receiptProblems(r, { amountMinor: 1400 })).toEqual(['total']);
    expect(receiptProblems(receipt([item(1000, null)]), { amountMinor: 1000 })).toEqual([
      'missingCategory',
    ]);
    expect(receiptProblems(receipt([]), { amountMinor: 0 })).toEqual(['noItems']);
    expect(
      receiptProblems(
        receipt([item(1000, FOOD), item(10, HOUSEHOLD), adjust('discount', -20, HOUSEHOLD)]),
        {
          amountMinor: 990,
        },
      ),
    ).toEqual(['categoryNotPositive']);
  });
  it('keeps one category on a payment that must keep one', () => {
    expect(receiptProblems(r, { amountMinor: 1500, singleCategoryId: FOOD })).toEqual([
      'singleCategory',
    ]);
    expect(
      receiptProblems(receipt([item(1000, FOOD), item(500, FOOD)]), {
        amountMinor: 1500,
        singleCategoryId: FOOD,
      }),
    ).toEqual([]);
  });
});

describe('spread over payments (D8)', () => {
  it('gives every payment its amount and every category its total', () => {
    for (let seed = 1; seed < 300; seed++) {
      let x = seed;
      const rnd = (n: number) => ((x = (x * 1103515245 + 12345) % 2147483648), x % n);
      const lines = [FOOD, HOUSEHOLD, TOYS]
        .slice(0, 1 + rnd(3))
        .map((categoryId) => ({ categoryId, amountMinor: 1 + rnd(10000), note: null }));
      const total = sum(lines.map((l) => l.amountMinor));
      const count = Math.min(total, 2 + rnd(4));
      const amounts = Array.from({ length: count }, () => 1);
      for (let left = total - count; left > 0; left--) {
        const k = rnd(count);
        amounts[k] = (amounts[k] ?? 0) + 1;
      }
      const parts = spreadOverPayments(lines, amounts);
      parts.forEach((p, j) => expect(sum(p.map((l) => l.amountMinor))).toBe(amounts[j]));
      for (const l of lines) {
        expect(
          sum(
            parts.flatMap((p) =>
              p.filter((x) => x.categoryId === l.categoryId).map((x) => x.amountMinor),
            ),
          ),
        ).toBe(l.amountMinor);
      }
      expect(parts.flat().every((l) => l.amountMinor > 0)).toBe(true);
    }
  });
  it('refuses lines that do not add up to the payments', () => {
    expect(() =>
      spreadOverPayments([{ categoryId: FOOD, amountMinor: 10, note: null }], [5, 6]),
    ).toThrow('group:categories');
  });
});

// ---------------------------------------------------------------------------------------------

const GROUP = uuid(0x900);
const P1 = uuid(0x901);
const P2 = uuid(0x902);
const P3 = uuid(0x903);

function started(): LedgerState {
  let s = emptyLedger([
    wallet(1, 'SAR'),
    wallet(2, 'SAR'),
    wallet(3, 'USD'),
    wallet(4, 'SAR', true),
  ]);
  s = ok(s, opening(1, 100000), ids).state;
  s = ok(s, opening(2, 100000), ids).state;
  return s;
}
const purchase = (
  extra: Partial<Extract<LedgerCommand, { type: 'group.record' }>['payload']> = {},
  options: { key?: string } = {},
) =>
  command(
    'group.record',
    {
      groupId: GROUP,
      categoryId: null,
      allocations: [
        { categoryId: FOOD, amountMinor: 7000, note: null },
        { categoryId: HOUSEHOLD, amountMinor: 3001, note: null },
      ],
      payments: [
        { transactionId: P1, walletId: uuid(1), amountMinor: 6000 },
        { transactionId: P2, walletId: uuid(2), amountMinor: 4001 },
      ],
      note: 'Hypermarket',
      priority: null,
      affectsBalance: true,
      inReports: true,
      ...WHEN,
      ...extra,
    },
    options,
  );
const balance = (s: LedgerState, n: number) => walletBalance(s.entries, uuid(n));
const tx = (s: LedgerState, id: string) => s.transactions.get(id) as Transaction;
const categoryTotal = (s: LedgerState, categoryId: string) =>
  sum(
    [...s.transactions.values()]
      .filter((t) => t.status === 'posted')
      .flatMap((t) => categoryLines(t))
      .filter((l) => l.categoryId === categoryId)
      .map((l) => l.amountMinor),
  );
const rejected = (s: LedgerState, c: LedgerCommand) => {
  const { state, outcome } = applyLedgerCommand(s, c, ids);
  expect(state).toBe(s);
  return outcome.ok ? 'accepted' : outcome.message;
};

describe('group.record', () => {
  it('posts one ordinary expense per wallet, with the group, atomically', () => {
    const { state, outcome } = ok(started(), purchase(), ids);
    expect(outcome.transactionGroups).toEqual([
      expect.objectContaining({ id: GROUP, currency: 'SAR', status: 'posted', version: 0 }),
    ]);
    expect(outcome.entries).toHaveLength(2);
    expect(balance(state, 1)).toBe(94000);
    expect(balance(state, 2)).toBe(95999);
    expect(tx(state, P1)).toMatchObject({ groupId: GROUP, kind: 'expense', amountMinor: 6000 });
    expect(tx(state, P2)).toMatchObject({ groupId: GROUP, amountMinor: 4001 });
    expect(categoryTotal(state, FOOD)).toBe(7000);
    expect(categoryTotal(state, HOUSEHOLD)).toBe(3001);
    for (const id of [P1, P2]) {
      expect(sum(categoryLines(tx(state, id)).map((l) => l.amountMinor))).toBe(
        tx(state, id).amountMinor,
      );
    }
  });

  it('matches the same payments entered by hand: balances and category totals', () => {
    const grouped = ok(
      started(),
      purchase({ categoryId: FOOD, allocations: undefined }),
      ids,
    ).state;
    let byHand = started();
    byHand = ok(byHand, expense(0x911, 1, 6000, { categoryId: FOOD }), ids).state;
    byHand = ok(byHand, expense(0x912, 2, 4001, { categoryId: FOOD }), ids).state;
    for (const n of [1, 2]) expect(balance(grouped, n)).toBe(balance(byHand, n));
    expect(categoryTotal(grouped, FOOD)).toBe(categoryTotal(byHand, FOOD));
    expect(tx(grouped, P1).categoryId).toBe(FOOD);
    expect(tx(grouped, P1).allocations).toBeUndefined();
  });

  it('replays a retry and refuses a reused key with another command', () => {
    const first = ok(started(), purchase({}, { key: uuid(0x990) }), ids);
    const again = applyLedgerCommand(first.state, purchase({}, { key: uuid(0x990) }), ids);
    expect(again.replayed).toBe(true);
    expect(again.state).toBe(first.state);
    const other = purchase({ note: 'Other' }, { key: uuid(0x990) });
    expect(applyLedgerCommand(first.state, other, ids).outcome).toMatchObject({
      ok: false,
      code: 'IDEMPOTENCY_REPLAY',
    });
  });

  it('writes nothing when one payment cannot post', () => {
    const s = started();
    const archived = purchase({
      payments: [
        { transactionId: P1, walletId: uuid(1), amountMinor: 6000 },
        { transactionId: P2, walletId: uuid(4), amountMinor: 4001 },
      ],
    });
    expect(rejected(s, archived)).toContain('archived');
    const mixed = purchase({
      payments: [
        { transactionId: P1, walletId: uuid(1), amountMinor: 6000 },
        { transactionId: P2, walletId: uuid(3), amountMinor: 4001 },
      ],
    });
    expect(rejected(s, mixed)).toBe('group:currency');
    const same = purchase({
      payments: [
        { transactionId: P1, walletId: uuid(1), amountMinor: 6000 },
        { transactionId: P2, walletId: uuid(1), amountMinor: 4001 },
      ],
    });
    expect(rejected(s, same)).toBe('group:sameWallet');
    expect(rejected(s, purchase({ categoryId: FOOD }))).toContain('no single category');
    expect(rejected(s, purchase({ categoryId: null, allocations: undefined }))).toBe(
      'group:category',
    );
    const short = purchase({
      allocations: [
        { categoryId: FOOD, amountMinor: 7000, note: null },
        { categoryId: HOUSEHOLD, amountMinor: 3000, note: null },
      ],
    });
    expect(rejected(s, short)).toContain('add up');
    const taken = ok(s, expense(0x902, 1, 10), ids).state;
    expect(rejected(taken, purchase())).toContain('exists');
    const done = ok(s, purchase(), ids).state;
    expect(
      rejected(
        done,
        purchase({
          payments: [
            { transactionId: P3, walletId: uuid(1), amountMinor: 6000 },
            { transactionId: uuid(0x904), walletId: uuid(2), amountMinor: 4001 },
          ],
        }),
      ),
    ).toBe('group:exists');
  });
});

describe('payments stay ordinary (D9)', () => {
  const recorded = () => ok(started(), purchase(), ids).state;

  it('revises one payment and keeps it in its purchase', () => {
    const s = recorded();
    const p1 = tx(s, P1);
    const revised = command(
      'transaction.revise',
      {
        transactionId: P1,
        kind: 'expense',
        walletId: uuid(1),
        categoryId: FOOD,
        amountMinor: 5000,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...WHEN,
      },
      { expectedVersion: p1.version },
    );
    const after = ok(s, revised, ids).state;
    expect(tx(after, P1)).toMatchObject({ groupId: GROUP, amountMinor: 5000 });
    expect(balance(after, 1)).toBe(95000);
    const income = {
      ...revised,
      idempotencyKey: uuid(0x991),
      payload: { ...revised.payload, kind: 'income' as const },
    };
    expect(rejected(s, income)).toBe('group:expenseOnly');
  });

  it('voids one payment alone; voiding the purchase voids the rest', () => {
    let s = recorded();
    s = ok(
      s,
      command('transaction.void', { transactionId: P2 }, { expectedVersion: 0 }),
      ids,
    ).state;
    expect(balance(s, 2)).toBe(100000);
    // A payment changed elsewhere since the device saw it is a conflict, never voided unseen.
    expect(
      rejected(
        s,
        command(
          'group.void',
          { groupId: GROUP, payments: [{ transactionId: P1, expectedVersion: 1 }] },
          { expectedVersion: 0 },
        ),
      ),
    ).toContain('expected version');
    expect(
      rejected(
        s,
        command(
          'group.void',
          {
            groupId: GROUP,
            payments: [
              { transactionId: P1, expectedVersion: 0 },
              { transactionId: P2, expectedVersion: 0 },
            ],
          },
          { expectedVersion: 0 },
        ),
      ),
    ).toContain('payments changed');
    const { state, outcome } = ok(
      s,
      command(
        'group.void',
        { groupId: GROUP, payments: [{ transactionId: P1, expectedVersion: 0 }] },
        { expectedVersion: 0 },
      ),
      ids,
    );
    expect(outcome.entries).toHaveLength(1);
    expect(tx(state, P1).status).toBe('void');
    expect(state.transactionGroups.get(GROUP)).toMatchObject({ status: 'void', version: 1 });
    expect(balance(state, 1)).toBe(100000);
    expect(
      rejected(
        state,
        command('group.void', { groupId: GROUP, payments: [] }, { expectedVersion: 1 }),
      ),
    ).toBe('group:void');
  });

  it('refuses to void a purchase while a payment has an active refund', () => {
    let s = recorded();
    s = ok(
      s,
      command('refund.record', {
        refundId: uuid(0x950),
        walletId: uuid(2),
        amountMinor: 1000,
        originalTransactionId: P2,
        categoryId: null,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        ...WHEN,
      }),
      ids,
    ).state;
    const both = {
      groupId: GROUP,
      payments: [
        { transactionId: P1, expectedVersion: 0 },
        { transactionId: P2, expectedVersion: 0 },
      ],
    };
    expect(rejected(s, command('group.void', both, { expectedVersion: 0 }))).toBe(
      'refund:originalProtected',
    );
    expect(rejected(s, command('group.void', both, { expectedVersion: 3 }))).toContain(
      'expected version',
    );
  });
});

describe('group.annotate', () => {
  const annotate = (s: LedgerState, extra = {}) =>
    command('group.annotate', {
      groupId: GROUP,
      categoryId: null,
      allocations: [
        { categoryId: FOOD, amountMinor: 5000, note: null },
        { categoryId: TOYS, amountMinor: 5001, note: 'Lego' },
      ],
      payments: [P1, P2].map((id) => ({ transactionId: id, expectedVersion: tx(s, id).version })),
      ...extra,
    });

  it('sets every payment categories in proportion and posts nothing', () => {
    const s = ok(started(), purchase(), ids).state;
    const { state, outcome } = ok(s, annotate(s), ids);
    expect(outcome.entries).toEqual([]);
    expect(categoryTotal(state, FOOD)).toBe(5000);
    expect(categoryTotal(state, TOYS)).toBe(5001);
    expect(categoryTotal(state, HOUSEHOLD)).toBe(0);
    expect(balance(state, 1)).toBe(balance(s, 1));
    for (const id of [P1, P2]) {
      expect(tx(state, id).version).toBe(1);
      expect(tx(state, id).note).toBe('Hypermarket');
    }
  });

  it('refuses a stale or incomplete list of payments', () => {
    let s = ok(started(), purchase(), ids).state;
    const stale = annotate(s);
    s = ok(
      s,
      command(
        'transaction.annotate',
        { transactionId: P1, categoryId: FOOD, note: null, priority: null },
        { expectedVersion: 0 },
      ),
      ids,
    ).state;
    expect(applyLedgerCommand(s, stale, ids).outcome).toMatchObject({ code: 'VERSION_CONFLICT' });
    const partial = annotate(s, { payments: [{ transactionId: P1, expectedVersion: 1 }] });
    expect(applyLedgerCommand(s, partial, ids).outcome).toMatchObject({ code: 'VERSION_CONFLICT' });
  });
});

describe('receipt matches what was paid', () => {
  it('turns to Needs review when a payment changes', () => {
    const s = ok(started(), purchase(), ids).state;
    const payments = [tx(s, P1), tx(s, P2)];
    const r = receipt([item(7000, FOOD), item(3001, HOUSEHOLD)]);
    expect(receiptMatches(r, payments)).toBe(true);
    expect(receiptMatches(r, [payments[0] as Transaction])).toBe(false);
    expect(receiptMatches(receipt([item(10001, FOOD)]), payments)).toBe(false);
  });
});
