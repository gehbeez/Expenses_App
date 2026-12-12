// Who an expense is for (EP-040, ADR-028, Batch 11 D5, D7). Pure and exact: every figure is split
// by the largest-remainder method, so the parts always add up to it. Shares never touch money; they
// divide figures in reports only.
import type { CurrencyCode, Refund, Transaction, Uuid } from '@expense-planner/contracts';
import { allocateByLargestRemainder, categoryLines } from './allocations.ts';
import {
  BUDGET_THRESHOLDS,
  budgetStatus,
  utilizationOf,
  type BudgetStatus,
  type BudgetThresholds,
} from './budgets.ts';
import { DomainError } from './errors.ts';
import { DEFAULT_REPORTING, countsInReports, type ReportingOptions } from './history.ts';
import { checkedAdd, checkedSubtract } from './money.ts';
import { FULL_SHARE_BP } from './recordLinks.ts';
import { refundLines } from './refunds.ts';
import { uuidV5 } from './uuidV5.ts';

/** One live `attributedTo` link of a transaction. */
export interface AttributionShare {
  personId: Uuid;
  shareBp: number | null;
  shareMinor: number | null;
}

/**
 * How a transaction's figures divide between people.
 * - `none`: no one; everything is Not attributed (D3).
 * - `ok`: the shares add up; everything goes to people.
 * - `needsReview`: an amount set no longer adds up, or the set is mixed or broken (D7). People keep
 *   only what their shares can safely say; the rest is Unallocated, never negative, never rescaled.
 */
export type AttributionStatus = 'none' | 'ok' | 'needsReview';

export interface Attribution {
  status: AttributionStatus;
  /** People in a fixed order (the order of the shares) with their weights. */
  people: { personId: Uuid; weight: number }[];
  /** Weight of the part that goes to Unallocated. */
  unallocatedWeight: number;
}

const NONE: Attribution = { status: 'none', people: [], unallocatedWeight: 0 };

/**
 * Reads a set of shares against the transaction's amount (ADR-028). Percentages that total 10000,
 * or amounts that add up exactly, are `ok`. Amounts that fall short after an amount change keep
 * their amounts, and the difference is Unallocated. Anything that would over-allocate, mix types,
 * or carry no share puts the whole figure in Unallocated, so no person is ever overstated and
 * Unallocated is never negative (Batch 11 D7 safeguard).
 */
export function attributionOf(
  amountMinor: number,
  shares: readonly AttributionShare[],
): Attribution {
  if (shares.length === 0) return NONE;
  const allUnallocated: Attribution = {
    status: 'needsReview',
    people: shares.map((s) => ({ personId: s.personId, weight: 0 })),
    unallocatedWeight: 1,
  };
  const bp = shares.every((s) => s.shareBp !== null && s.shareMinor === null);
  const minor = shares.every((s) => s.shareMinor !== null && s.shareBp === null);
  if (!bp && !minor) return allUnallocated;
  const weights = shares.map((s) => (bp ? (s.shareBp ?? 0) : (s.shareMinor ?? 0)));
  if (weights.some((w) => !Number.isSafeInteger(w) || w <= 0)) return allUnallocated;
  let total: number;
  try {
    total = weights.reduce(checkedAdd, 0);
  } catch {
    return allUnallocated;
  }
  const whole = bp ? FULL_SHARE_BP : amountMinor;
  if (total > whole) return allUnallocated;
  const people = shares.map((s, i) => ({ personId: s.personId, weight: weights[i] ?? 0 }));
  if (total === whole) return { status: 'ok', people, unallocatedWeight: 0 };
  return { status: 'needsReview', people, unallocatedWeight: whole - total };
}

export interface Divided {
  byPerson: Map<Uuid, number>;
  notAttributedMinor: number;
  unallocatedMinor: number;
}

/**
 * Divides one figure (an expense, the part of it a filter matches, or a refund of it) by an
 * attribution, exactly. A negative figure divides as its opposite. The parts add up to the figure.
 */
export function divideByAttribution(figureMinor: number, attribution: Attribution): Divided {
  const byPerson = new Map<Uuid, number>();
  if (attribution.status === 'none') {
    return { byPerson, notAttributedMinor: figureMinor, unallocatedMinor: 0 };
  }
  const sign = figureMinor < 0 ? -1 : 1;
  const parts = allocateByLargestRemainder(Math.abs(figureMinor), [
    ...attribution.people.map((p) => p.weight),
    attribution.unallocatedWeight,
  ]);
  attribution.people.forEach((p, i) => {
    const part = (parts[i] ?? 0) * sign;
    byPerson.set(p.personId, checkedAdd(byPerson.get(p.personId) ?? 0, part));
  });
  return {
    byPerson,
    notAttributedMinor: 0,
    unallocatedMinor: (parts[attribution.people.length] ?? 0) * sign,
  };
}

/** Gross, refunds and net of one row of the person view (ADR-025: net may go below zero). */
export interface PersonFigures {
  grossMinor: number;
  refundsMinor: number;
  netMinor: number;
}

export interface PersonSpending {
  currency: CurrencyCode;
  /** Eligible spending: the expenses S03 and S10 count for the same filters, net of refunds. */
  total: PersonFigures;
  byPerson: Map<Uuid, PersonFigures>;
  notAttributed: PersonFigures;
  unallocated: PersonFigures;
  /** Transactions counted whose shares need review (D7). */
  needsReviewCount: number;
}

export interface PersonSpendingInput {
  currency: CurrencyCode;
  /** Expenses in the period and wallets, any currency; others are ignored. */
  expenses: readonly Transaction[];
  /** Refunds dated in the period, in the chosen wallets. */
  refunds: readonly Refund[];
  /** Every original a refund may name, also outside the period. */
  originals: ReadonlyMap<Uuid, Transaction>;
  /** Live `attributedTo` shares per transaction id. */
  sharesOf: (transactionId: Uuid) => readonly AttributionShare[];
  /** Category scope (subcategories already included); a split counts its matching lines. */
  categoryIds?: ReadonlySet<Uuid>;
  options?: ReportingOptions;
}

const zero = (): PersonFigures => ({ grossMinor: 0, refundsMinor: 0, netMinor: 0 });

function addTo(f: PersonFigures, gross: number, refund: number): void {
  f.grossMinor = checkedAdd(f.grossMinor, gross);
  f.refundsMinor = checkedAdd(f.refundsMinor, refund);
  f.netMinor = checkedSubtract(f.grossMinor, f.refundsMinor);
}

/**
 * Spending by person in one currency (EP-040, EP-058; INV-D6, INV-D7). Each expense counts once:
 * divided between its people, Not attributed or Unallocated. A refund follows its original's
 * shares, in its own month. The rows always add up to the total, exactly.
 */
export function personSpending(input: PersonSpendingInput): PersonSpending {
  const options = input.options ?? DEFAULT_REPORTING;
  const result: PersonSpending = {
    currency: input.currency,
    total: zero(),
    byPerson: new Map(),
    notAttributed: zero(),
    unallocated: zero(),
    needsReviewCount: 0,
  };
  const apply = (figure: number, attribution: Attribution, isRefund: boolean) => {
    if (figure === 0) return;
    const gross = isRefund ? 0 : figure;
    const refund = isRefund ? figure : 0;
    addTo(result.total, gross, refund);
    const divided = divideByAttribution(figure, attribution);
    for (const [personId, part] of divided.byPerson) {
      let row = result.byPerson.get(personId);
      if (!row) {
        row = zero();
        result.byPerson.set(personId, row);
      }
      addTo(row, isRefund ? 0 : part, isRefund ? part : 0);
    }
    addTo(
      result.notAttributed,
      isRefund ? 0 : divided.notAttributedMinor,
      isRefund ? divided.notAttributedMinor : 0,
    );
    addTo(
      result.unallocated,
      isRefund ? 0 : divided.unallocatedMinor,
      isRefund ? divided.unallocatedMinor : 0,
    );
  };
  const seen = new Set<Uuid>();
  for (const t of input.expenses) {
    if (t.kind !== 'expense' || t.currency !== input.currency || seen.has(t.id)) continue;
    if (!countsInReports(t, options)) continue;
    seen.add(t.id);
    const attribution = attributionOf(t.amountMinor, input.sharesOf(t.id));
    const figures = lineFigures(t, input.categoryIds);
    if (attribution.status === 'needsReview' && figures.some((f) => f !== 0)) {
      result.needsReviewCount += 1;
    }
    for (const figure of figures) apply(figure, attribution, false);
  }
  const lines = refundLines(input.refunds, input.originals, options).filter(
    (l) => l.currency === input.currency,
  );
  const refundsById = new Map(input.refunds.map((r) => [r.id, r]));
  for (const line of lines) {
    if (input.categoryIds && !input.categoryIds.has(line.categoryId)) continue;
    const r = refundsById.get(line.refundId);
    if (!r) continue;
    apply(line.amountMinor, refundAttribution(r, input.originals, input.sharesOf), true);
  }
  return result;
}

/**
 * A transaction's figures, one per category line (ADR-022), only the lines in `categoryIds` when
 * given. Shares divide each line on its own, so every screen rounds the same way (S03, S10, S22).
 */
function lineFigures(
  t: Pick<Transaction, 'categoryId' | 'amountMinor' | 'allocations'>,
  categoryIds?: ReadonlySet<Uuid>,
): number[] {
  const lines = categoryLines(t);
  if (lines.length === 0) return categoryIds ? [] : [t.amountMinor];
  return lines
    .filter((l) => !categoryIds || categoryIds.has(l.categoryId))
    .map((l) => l.amountMinor);
}

/** ADR-028: a linked refund follows its original's shares; an unlinked one is not attributed. */
export function refundAttribution(
  r: Pick<Refund, 'originalTransactionId'>,
  originals: ReadonlyMap<Uuid, Pick<Transaction, 'id' | 'amountMinor'>>,
  sharesOf: (transactionId: Uuid) => readonly AttributionShare[],
): Attribution {
  const original = r.originalTransactionId === null ? null : originals.get(r.originalTransactionId);
  return original ? attributionOf(original.amountMinor, sharesOf(original.id)) : NONE;
}

/** The chosen people's part of one figure. */
export function partFor(
  figureMinor: number,
  attribution: Attribution,
  personIds: ReadonlySet<Uuid>,
): number {
  let part = 0;
  for (const [personId, amount] of divideByAttribution(figureMinor, attribution).byPerson) {
    if (personIds.has(personId)) part = checkedAdd(part, amount);
  }
  return part;
}

/**
 * The chosen people's part of an expense (the S03 row's "x of y", the For filter), line by line as
 * `personSpending` counts it, only the lines in `categoryIds` when given.
 */
export function personPartOf(
  t: Pick<Transaction, 'categoryId' | 'amountMinor' | 'allocations'>,
  attribution: Attribution,
  personIds: ReadonlySet<Uuid>,
  categoryIds?: ReadonlySet<Uuid>,
): number {
  let part = 0;
  for (const figure of lineFigures(t, categoryIds)) {
    part = checkedAdd(part, partFor(figure, attribution, personIds));
  }
  return part;
}

/**
 * An expense cut down to the chosen people's part, each category line to its own part, for reports
 * filtered by person (S10). Lines with no part are dropped. For reading only: never stored.
 */
export function narrowToPeople<
  T extends Pick<Transaction, 'categoryId' | 'amountMinor' | 'allocations'>,
>(t: T, attribution: Attribution, personIds: ReadonlySet<Uuid>): T {
  if (t.allocations === undefined) {
    return { ...t, amountMinor: partFor(t.amountMinor, attribution, personIds) };
  }
  const lines = t.allocations
    .map((l) => ({ ...l, amountMinor: partFor(l.amountMinor, attribution, personIds) }))
    .filter((l) => l.amountMinor !== 0);
  return {
    ...t,
    allocations: lines,
    amountMinor: lines.reduce((s, l) => checkedAdd(s, l.amountMinor), 0),
  };
}

/** A share line as the S04 form gives it. */
export interface ShareInput {
  personId: Uuid;
  shareBp: number | null;
  shareMinor: number | null;
}

/**
 * The check of a new attribution (ADR-028): one line per person, one share type, percentages that
 * total exactly 10000 or amounts that add up exactly to the transaction. An empty set clears it.
 */
export function checkAttribution(amountMinor: number, lines: readonly ShareInput[]): void {
  if (lines.length === 0) return;
  if (new Set(lines.map((l) => l.personId)).size !== lines.length) {
    throw new DomainError('VALIDATION_ERROR', 'attribution:duplicatePerson');
  }
  const bp = lines.every((l) => l.shareBp !== null && l.shareMinor === null);
  const minor = lines.every((l) => l.shareMinor !== null && l.shareBp === null);
  if (!bp && !minor) throw new DomainError('VALIDATION_ERROR', 'attribution:mixed');
  const weights = lines.map((l) => (bp ? (l.shareBp ?? 0) : (l.shareMinor ?? 0)));
  if (weights.some((w) => !Number.isSafeInteger(w) || w <= 0)) {
    throw new DomainError('VALIDATION_ERROR', 'attribution:notPositive');
  }
  const total = weights.reduce(checkedAdd, 0);
  if (total !== (bp ? FULL_SHARE_BP : amountMinor)) {
    throw new DomainError('VALIDATION_ERROR', bp ? 'attribution:not100' : 'attribution:notAmount');
  }
}

/** A member budget's month (Batch 11 D6, D11): from the person's share of spending. */
export interface MemberBudgetUse {
  /** The person's net share of eligible spending in the budget's scope; may be below zero. */
  spentMinor: number;
  /** Limit − spent; below zero when over. */
  leftMinor: number;
  /** Spent ÷ limit in basis points, rounded down; stops at 0 (ADR-025). */
  utilizationBp: number;
  status: BudgetStatus;
}

export function memberBudgetUse(
  limitMinor: number,
  spentMinor: number,
  thresholds: BudgetThresholds = BUDGET_THRESHOLDS,
): MemberBudgetUse {
  const utilizationBp = utilizationOf(spentMinor, limitMinor);
  return {
    spentMinor,
    leftMinor: checkedSubtract(limitMinor, spentMinor),
    utilizationBp,
    status: budgetStatus(utilizationBp, thresholds),
  };
}

const HOUSEHOLD_NAMESPACE = '3d9c7e52-8a14-5f06-b2e1-6c4a90f1d873';

/** The id of a profile's household record (Batch 11, option A): one per profile, on every device. */
export function householdId(profileId: Uuid): Uuid {
  return uuidV5(HOUSEHOLD_NAMESPACE, `household/${profileId}`);
}
