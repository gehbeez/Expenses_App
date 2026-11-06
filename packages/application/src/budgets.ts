// S08 budget overview and S09 budget editor (EP-013, ADR-006, ADR-017).
import type { Budget, CurrencyCode, Transaction, Uuid } from '@expense-planner/contracts';
import {
  budgetBreakdown,
  budgetOverlaps,
  budgetOverview,
  periodOf,
  type BudgetTotals,
  type BudgetUsage,
  type Period,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import {
  amountText,
  categoryOptionOf,
  categoryOptionsInTreeOrder,
  parsePositiveAmount,
  type CategoryOption,
} from './transactions.ts';
import { loadRefundLines } from './refunds.ts';

export type BudgetField = 'name' | 'amount' | 'currency' | 'categories';
export type BudgetProblem = BudgetField | 'taken' | 'conflict' | 'notFound' | 'upgradeRequired';

export class BudgetError extends Error {
  constructor(
    readonly problem: BudgetProblem,
    message: string,
  ) {
    super(message);
    this.name = 'BudgetError';
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'UPGRADE_REQUIRED') throw new BudgetError('upgradeRequired', String(error));
    if (code === 'VERSION_CONFLICT') throw new BudgetError('conflict', String(error));
    if (code === 'NOT_FOUND') throw new BudgetError('notFound', String(error));
    // The repository's one-active-budget-per-category rule (ADR-006).
    if (code === 'VALIDATION_ERROR') throw new BudgetError('taken', String(error));
    throw error;
  }
}

async function allTransactions({ session }: OpenProfile, period: Period): Promise<Transaction[]> {
  const all: Transaction[] = [];
  let after: string | null = null;
  // Wide UTC bounds around the local month (ADR-005); exact dates are checked in the domain.
  const fromAt = new Date(
    Date.parse(`${period.from}T00:00:00.000Z`) - 14 * 3_600_000,
  ).toISOString();
  const toAt = new Date(Date.parse(`${period.to}T23:59:59.999Z`) + 12 * 3_600_000).toISOString();
  do {
    const page = await session.transactions.listByOccurred({ after, limit: 500, fromAt, toAt });
    all.push(...page.items);
    after = page.next;
  } while (after !== null);
  return all;
}

export interface BudgetCard extends BudgetUsage {
  /** "Main › Sub" names of the budget's categories (ADR-017). */
  categoryNames: string[];
  /** Spending per category, empty when it would add nothing to the card (EP-082). */
  breakdown: BudgetCardLine[];
}

export interface BudgetCardLine {
  categoryId: Uuid;
  /** The category's "Main › Sub" name. */
  name: string;
  direct: boolean;
  spentMinor: number;
}

export interface BudgetMonth {
  /** "YYYY-MM". */
  month: string;
  period: Period;
  cards: BudgetCard[];
  totals: BudgetTotals[];
  archived: Budget[];
}

/** "YYYY-MM" of a month shifted by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** The current local month of the profile, "YYYY-MM". */
export function currentMonth(deps: AppDeps, { profile }: OpenProfile): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: profile.timeZone,
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date(deps.clock.now()))
    .slice(0, 7);
}

/** S08: each active budget's spent, remaining, utilization and status for one month. */
export async function budgetMonth(open: OpenProfile, month: string): Promise<BudgetMonth> {
  const { session, profile } = open;
  const period = periodOf('month', `${month}-01`);
  const [budgets, categories] = await Promise.all([
    session.budgets.list({ includeArchived: true }),
    session.categories.list({ includeArchived: true }),
  ]);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const transactions = await allTransactions(open, period);
  const refunds = await loadRefundLines(open);
  const overview = budgetOverview(budgets, transactions, categories, period, undefined, refunds);
  const breakdownOf = (budget: Budget): BudgetCardLine[] => {
    const lines = budgetBreakdown(budget, transactions, categories, period, undefined, refunds);
    // A single line naming the budget's own category, or only main categories, says nothing new.
    const useful =
      lines.some((l) => !l.direct) &&
      (lines.length > 1 || !budget.categoryIds.includes(lines[0]!.categoryId));
    if (!useful) return [];
    return lines.flatMap((line) => {
      const c = byId.get(line.categoryId);
      return c ? [{ ...line, name: categoryOptionOf(c, byId, profile.locale).fullName }] : [];
    });
  };
  return {
    month,
    period,
    cards: overview.usages.map((usage) => ({
      ...usage,
      categoryNames: usage.budget.categoryIds.flatMap((id) => {
        const c = byId.get(id);
        return c ? [categoryOptionOf(c, byId, profile.locale).fullName] : [];
      }),
      breakdown: breakdownOf(usage.budget),
    })),
    totals: overview.totals,
    archived: budgets.filter((b) => b.archivedAt !== null),
  };
}

export interface BudgetForm {
  name: string;
  amount: string;
  currency: CurrencyCode | '';
  categoryIds: Uuid[];
}

export interface BudgetEditor {
  budget: Budget | null;
  /** Expense categories in tree order; archived ones only when the budget lists them. */
  categories: CategoryOption[];
  /** Currencies of wallets that are not deleted, base currency first. */
  currencies: CurrencyCode[];
  /** Active budgets, to warn about overlaps while editing. */
  others: Budget[];
  form: BudgetForm;
}

export async function openBudgetEditor(
  { session, profile }: OpenProfile,
  budgetId: Uuid | null,
): Promise<BudgetEditor> {
  const budget = budgetId === null ? null : await session.budgets.get(budgetId);
  if (budgetId !== null && !budget) throw new BudgetError('notFound', 'no budget');
  const [all, wallets, budgets] = await Promise.all([
    session.categories.list({ includeArchived: true }),
    session.wallets.list({ includeArchived: true }),
    session.budgets.list(),
  ]);
  const kept = new Set(budget?.categoryIds ?? []);
  const currencies = [
    ...new Set([
      profile.baseCurrency,
      ...wallets.filter((w) => w.deletedAt === null).map((w) => w.currency),
    ]),
  ];
  return {
    budget,
    categories: categoryOptionsInTreeOrder(
      all,
      'expense',
      profile.locale,
      (c) => c.archivedAt === null || kept.has(c.id),
    ),
    currencies,
    others: budgets.filter((b) => b.id !== budget?.id),
    form: budget
      ? {
          name: budget.name,
          amount: amountText(budget.limitMinor, budget.currency),
          currency: budget.currency,
          categoryIds: [...budget.categoryIds],
        }
      : { name: '', amount: '', currency: profile.baseCurrency, categoryIds: [] },
  };
}

/** Other active budgets that cover any of the form's categories (S09 warning). */
export function budgetFormOverlaps(editor: BudgetEditor, form: BudgetForm): Budget[] {
  const categories = editor.categories.map((o) => o.category);
  return budgetOverlaps(
    {
      id: editor.budget?.id ?? '',
      categoryIds: form.categoryIds,
      currency: form.currency || 'SAR',
    },
    editor.others,
    categories,
  );
}

export function budgetFormProblem(form: BudgetForm): BudgetField | null {
  const name = form.name.trim();
  if (name === '' || name.length > 80) return 'name';
  if (form.currency === '') return 'currency';
  if (parsePositiveAmount(form.amount, form.currency) === null) return 'amount';
  if (form.categoryIds.length === 0) return 'categories';
  return null;
}

export async function saveBudget(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: Pick<BudgetEditor, 'budget'>,
  form: BudgetForm,
): Promise<Budget> {
  const problem = budgetFormProblem(form);
  if (problem) throw new BudgetError(problem, `invalid budget ${problem}`);
  const input = {
    name: form.name.trim(),
    currency: form.currency as CurrencyCode,
    limitMinor: parsePositiveAmount(form.amount, form.currency as CurrencyCode) as number,
    categoryIds: [...new Set(form.categoryIds)],
    period: 'month' as const,
  };
  const saved = await guarded(() =>
    editor.budget
      ? session.budgets.update(editor.budget.id, input, editor.budget.version)
      : session.budgets.create(input),
  );
  deps.events.emit(['budgets']);
  return saved;
}

export async function archiveBudget(deps: AppDeps, { session }: OpenProfile, b: Budget) {
  const result = await guarded(() => session.budgets.archive(b.id, b.version));
  deps.events.emit(['budgets']);
  return result;
}

export async function unarchiveBudget(deps: AppDeps, { session }: OpenProfile, b: Budget) {
  const result = await guarded(() => session.budgets.unarchive(b.id, b.version));
  deps.events.emit(['budgets']);
  return result;
}
