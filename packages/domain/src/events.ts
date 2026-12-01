// Event and trip figures (ADR-045, EP-039). Pure and deterministic: integer minor units, per
// currency, never converted (ADR-001). They are views: nothing here adds to overall spending.
import type { CurrencyCode, Refund, Transaction, Uuid } from '@expense-planner/contracts';
import { categoryLines } from './allocations.ts';
import { utilizationOf } from './budgets.ts';
import { DEFAULT_REPORTING, countsInReports, type ReportingOptions } from './history.ts';
import { checkedAdd, checkedSubtract } from './money.ts';
import { refundLines } from './refunds.ts';

/** One category's spending in an event, net of its refunds; it may be below zero. */
export interface EventCategoryTotal {
  categoryId: Uuid;
  netMinor: number;
}

/** An event's figures in one currency. */
export interface EventCurrencyFigures {
  currency: CurrencyCode;
  /** Expenses, before refunds (ADR-025). */
  grossMinor: number;
  refundsMinor: number;
  /** Gross minus refunds; below zero when more came back than was spent. */
  netMinor: number;
  incomeMinor: number;
  /** Net spending per category: a split expense by its lines (ADR-022), largest first. */
  byCategory: EventCategoryTotal[];
}

/** The event's budget against its spending in the budget's currency only (ADR-045). */
export interface EventBudgetUse {
  currency: CurrencyCode;
  limitMinor: number;
  spentMinor: number;
  /** Limit minus spent; below zero when over. */
  leftMinor: number;
  /** Spent ÷ limit in basis points, rounded down; stops at 0 (ADR-025). */
  utilizationBp: number;
}

export interface EventSummary {
  /** The budget's currency first, then the others in code order. */
  currencies: EventCurrencyFigures[];
  budget: EventBudgetUse | null;
  /** Incomes and expenses that count, each once. */
  transactionCount: number;
}

export interface EventSummaryInput {
  /** The incomes and expenses linked to the event. Each counts once, whatever its tags. */
  transactions: readonly Transaction[];
  /** Refunds whose original is one of `transactions`; others are ignored (ADR-025). */
  refunds: readonly Refund[];
  budget: { limitMinor: number; currency: CurrencyCode } | null;
  options?: ReportingOptions;
}

interface Totals {
  grossMinor: number;
  refundsMinor: number;
  incomeMinor: number;
  categories: Map<Uuid, number>;
}

/**
 * An event's spending: gross, refunds and net per currency, by category, and its budget use
 * (ADR-045, D6). Transactions that do not count in reports (ADR-002) are left out, and a refund
 * counts only through a linked original, so an unlinked refund never reaches an event.
 */
export function eventSummary(input: EventSummaryInput): EventSummary {
  const options = input.options ?? DEFAULT_REPORTING;
  const byCurrency = new Map<CurrencyCode, Totals>();
  const totalsOf = (currency: CurrencyCode): Totals => {
    let totals = byCurrency.get(currency);
    if (!totals) {
      totals = { grossMinor: 0, refundsMinor: 0, incomeMinor: 0, categories: new Map() };
      byCurrency.set(currency, totals);
    }
    return totals;
  };
  const counted = new Map<Uuid, Transaction>();
  for (const t of input.transactions) {
    if (counted.has(t.id) || !countsInReports(t, options)) continue;
    counted.set(t.id, t);
    const totals = totalsOf(t.currency);
    if (t.kind === 'income') {
      totals.incomeMinor = checkedAdd(totals.incomeMinor, t.amountMinor);
      continue;
    }
    totals.grossMinor = checkedAdd(totals.grossMinor, t.amountMinor);
    for (const line of categoryLines(t)) {
      const before = totals.categories.get(line.categoryId) ?? 0;
      totals.categories.set(line.categoryId, checkedAdd(before, line.amountMinor));
    }
  }
  const originals = new Map(
    [...counted.values()].filter((t) => t.kind === 'expense').map((t) => [t.id, t]),
  );
  const linkedRefunds = input.refunds.filter(
    (r) => r.originalTransactionId !== null && originals.has(r.originalTransactionId),
  );
  for (const line of refundLines(linkedRefunds, originals, options)) {
    const totals = totalsOf(line.currency);
    totals.refundsMinor = checkedAdd(totals.refundsMinor, line.amountMinor);
    const before = totals.categories.get(line.categoryId) ?? 0;
    totals.categories.set(line.categoryId, checkedSubtract(before, line.amountMinor));
  }

  const budgetCurrency = input.budget?.currency ?? null;
  const currencies: EventCurrencyFigures[] = [...byCurrency.entries()]
    .map(([currency, t]) => ({
      currency,
      grossMinor: t.grossMinor,
      refundsMinor: t.refundsMinor,
      netMinor: checkedSubtract(t.grossMinor, t.refundsMinor),
      incomeMinor: t.incomeMinor,
      byCategory: [...t.categories.entries()]
        .map(([categoryId, netMinor]) => ({ categoryId, netMinor }))
        .sort((a, b) => b.netMinor - a.netMinor || (a.categoryId < b.categoryId ? -1 : 1)),
    }))
    .sort((a, b) =>
      a.currency === budgetCurrency
        ? -1
        : b.currency === budgetCurrency
          ? 1
          : a.currency < b.currency
            ? -1
            : 1,
    );

  let budget: EventBudgetUse | null = null;
  if (input.budget) {
    const spentMinor = currencies.find((c) => c.currency === input.budget?.currency)?.netMinor ?? 0;
    budget = {
      currency: input.budget.currency,
      limitMinor: input.budget.limitMinor,
      spentMinor,
      leftMinor: checkedSubtract(input.budget.limitMinor, spentMinor),
      utilizationBp: utilizationOf(spentMinor, input.budget.limitMinor),
    };
  }
  return { currencies, budget, transactionCount: counted.size };
}

/** Whether an event covers a local date (D11): from its start to its end; with no end, onward. */
export function eventCovers(
  event: { startDate: string; endDate: string | null },
  date: string,
): boolean {
  return date >= event.startDate && (event.endDate === null || date <= event.endDate);
}
