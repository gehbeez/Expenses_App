// EP-040 and EP-058 (ADR-028; Batch 11 D6, D7, D9, D11, O1): member budgets and spending by family
// member. Read-only figures; member budgets never join "total budgeted" (S08) and never post.
import {
  KNOWN_SCHEMA_VERSIONS,
  type Category,
  type CurrencyCode,
  type MemberBudget,
  type Person,
  type Refund,
  type Transaction,
  type Uuid,
} from '@expense-planner/contracts';
import {
  expandCategoryIds,
  memberBudgetUse,
  periodOf,
  personSpending,
  type AttributionShare,
  type BudgetThresholds,
  type MemberBudgetUse,
  type Period,
  type PersonFigures,
  type PersonSpending,
  type ReportingOptions,
} from '@expense-planner/domain';
import { loadAnalyticsData } from './analytics.ts';
import { rangePeriod, type StatisticsRange } from './statistics.ts';
import { historyFilterOptions, type FilterOption } from './history.ts';
import { localDateOf } from '@expense-planner/domain';
import { loadShares, orderForPeople } from './attribution.ts';
import {
  amountText,
  categoryOptionsInTreeOrder,
  parsePositiveAmount,
  type CategoryOption,
} from './transactions.ts';
import type { MemberBudgetInputPort } from './ports.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { refundsInPeriod } from './refunds.ts';

export type MemberBudgetProblem =
  'name' | 'amount' | 'person' | 'conflict' | 'notFound' | 'upgradeRequired';

export class MemberBudgetError extends Error {
  constructor(
    readonly problem: MemberBudgetProblem,
    message: string,
  ) {
    super(message);
    this.name = 'MemberBudgetError';
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'UPGRADE_REQUIRED') throw new MemberBudgetError('upgradeRequired', String(error));
    if (code === 'VERSION_CONFLICT') throw new MemberBudgetError('conflict', String(error));
    if (code === 'NOT_FOUND') throw new MemberBudgetError('notFound', String(error));
    throw error;
  }
}

/**
 * Saves a member budget (D6). A new one takes the id the form opened with (EP-109), so a retry
 * finds it instead of making a second. The person is fixed once saved.
 */
export async function saveMemberBudget(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  id: Uuid,
  existing: MemberBudget | null,
  input: MemberBudgetInputPort,
): Promise<MemberBudget> {
  const name = input.name.trim();
  if (name === '' || name.length > 80) throw new MemberBudgetError('name', 'invalid name');
  if (!Number.isSafeInteger(input.limitMinor) || input.limitMinor <= 0) {
    throw new MemberBudgetError('amount', 'invalid amount');
  }
  const clean = { ...input, name, categoryIds: [...new Set(input.categoryIds)] };
  if (!existing) {
    const person = await session.people.get(input.personId);
    if (!person || person.deletedAt !== null || person.archivedAt !== null) {
      throw new MemberBudgetError('person', `person ${input.personId} not available`);
    }
  }
  const saved = await guarded(() => {
    if (!existing) return session.memberBudgets.create(id, clean);
    return session.memberBudgets.update(
      existing.id,
      {
        name: clean.name,
        currency: clean.currency,
        limitMinor: clean.limitMinor,
        categoryIds: clean.categoryIds,
        period: clean.period,
      },
      existing.version,
    );
  });
  deps.events.emit(['budgets']);
  return saved;
}

export async function archiveMemberBudget(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  b: MemberBudget,
): Promise<MemberBudget> {
  const result = await guarded(() => session.memberBudgets.archive(b.id, b.version));
  deps.events.emit(['budgets']);
  return result;
}

export async function unarchiveMemberBudget(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  b: MemberBudget,
): Promise<MemberBudget> {
  const result = await guarded(() => session.memberBudgets.unarchive(b.id, b.version));
  deps.events.emit(['budgets']);
  return result;
}

/** What the person view and member budgets read for one period, once. */
interface SpendingInputs {
  transactions: Transaction[];
  refunds: Refund[];
  originals: Map<Uuid, Transaction>;
  sharesOf: (transactionId: Uuid) => readonly AttributionShare[];
  categories: Category[];
  unreadable: number;
  options: ReportingOptions;
  thresholds: BudgetThresholds;
}

async function spendingInputs(open: OpenProfile, period: Period): Promise<SpendingInputs> {
  const data = await loadAnalyticsData(open, ['transactions', 'categories'], period);
  const transactions = data.transactions.filter(
    (t) => t.occurredLocalDate >= period.from && t.occurredLocalDate <= period.to,
  );
  const refunds = (await refundsInPeriod(open.session, period)).filter(
    (r) => r.schemaVersion <= KNOWN_SCHEMA_VERSIONS.refunds,
  );
  const originals = new Map(transactions.map((t) => [t.id, t]));
  for (const id of new Set(refunds.flatMap((r) => r.originalTransactionId ?? []))) {
    if (originals.has(id)) continue;
    const t = await open.session.transactions.get(id);
    if (t) originals.set(id, t);
  }
  const shares = await loadShares(open.session);
  return {
    transactions,
    refunds,
    originals,
    sharesOf: (id) => shares.get(id) ?? [],
    categories: data.categories,
    unreadable: data.unreadable,
    options: data.settings.reporting,
    thresholds: data.settings.thresholds,
  };
}

/** S22 filters (Batch 11 D9, O1). Empty lists do not filter. */
export interface FamilySpendingQuery {
  period: Period;
  currency: CurrencyCode;
  /** People to show; the other rows still add up to the total (INV-D7). */
  personIds: Uuid[];
  /** Main categories include their subcategories (ADR-017). */
  categoryIds: Uuid[];
  /** Labelled "Wallets" (O1). */
  walletIds: Uuid[];
}

export interface FamilyPersonRow {
  personId: Uuid;
  name: string;
  archived: boolean;
  isSelf: boolean;
  figures: PersonFigures;
}

export interface FamilySpendingView {
  spending: PersonSpending;
  /** Rows of people with spending in scope, or chosen in the filter; archived kept (D11). */
  people: FamilyPersonRow[];
  /** Member budgets of the month when the period is one calendar month. */
  budgets: MemberBudgetCard[];
  unreadable: number;
}

/**
 * S22 (EP-058): one currency's spending by person for the filters. The rows, Not attributed and
 * Unallocated add up exactly to eligible spending, as S03 and S10 count it for the same filters.
 */
export async function familySpending(
  open: OpenProfile,
  query: FamilySpendingQuery,
): Promise<FamilySpendingView> {
  const inputs = await spendingInputs(open, query.period);
  const wallets = query.walletIds.length > 0 ? new Set(query.walletIds) : null;
  const categoryIds =
    query.categoryIds.length > 0
      ? new Set(expandCategoryIds(query.categoryIds, inputs.categories))
      : undefined;
  const spending = personSpending({
    currency: query.currency,
    expenses: inputs.transactions.filter((t) => !wallets || wallets.has(t.walletId)),
    refunds: inputs.refunds.filter((r) => !wallets || wallets.has(r.walletId)),
    originals: inputs.originals,
    sharesOf: inputs.sharesOf,
    ...(categoryIds ? { categoryIds } : {}),
    options: inputs.options,
  });
  const people = await open.session.people.list();
  const selfId = await open.session.household.selfPersonId();
  const chosen = new Set(query.personIds);
  // Section 3: Me first when marked, then Family, then others, each by amount, then name.
  const rank = (p: Person) => (p.id === selfId ? 0 : p.groupKey === 'family' ? 1 : 2);
  const rows = people
    .filter((p) => (chosen.size > 0 ? chosen.has(p.id) : spending.byPerson.has(p.id)))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (spending.byPerson.get(b.id)?.netMinor ?? 0) -
          (spending.byPerson.get(a.id)?.netMinor ?? 0) ||
        a.name.localeCompare(b.name),
    )
    .map((p) => rowOf(p, spending.byPerson.get(p.id), selfId));
  const month = singleMonth(query.period);
  return {
    spending,
    people: rows,
    budgets: month ? await memberBudgetCards(open, month, query.currency, inputs) : [],
    unreadable: inputs.unreadable,
  };
}

function rowOf(
  p: Person,
  figures: PersonFigures | undefined,
  selfId: Uuid | null,
): FamilyPersonRow {
  return {
    personId: p.id,
    name: p.name,
    archived: p.archivedAt !== null,
    isSelf: p.id === selfId,
    figures: figures ?? { grossMinor: 0, refundsMinor: 0, netMinor: 0 },
  };
}

function singleMonth(period: Period): string | null {
  const month = periodOf('month', period.from);
  return month.from === period.from && month.to === period.to ? period.from.slice(0, 7) : null;
}

/** A member budget's month (D6): the person's share of spending in its categories and currency. */
export interface MemberBudgetCard {
  budget: MemberBudget;
  personName: string;
  /** The person is the one marked "This is me" (shown as "Me (name)"). */
  isSelf: boolean;
  use: MemberBudgetUse;
}

async function memberBudgetCards(
  open: OpenProfile,
  month: string,
  currency: CurrencyCode | null,
  inputs: SpendingInputs,
): Promise<MemberBudgetCard[]> {
  const budgets = (await open.session.memberBudgets.list()).filter(
    (b) => b.archivedAt === null && (currency === null || b.currency === currency),
  );
  if (budgets.length === 0) return [];
  const people = new Map((await open.session.people.list()).map((p) => [p.id, p]));
  const selfId = await open.session.household.selfPersonId();
  return budgets.map((budget) => {
    const categoryIds =
      budget.categoryIds.length > 0
        ? new Set(expandCategoryIds(budget.categoryIds, inputs.categories))
        : undefined;
    const spending = personSpending({
      currency: budget.currency,
      expenses: inputs.transactions,
      refunds: inputs.refunds,
      originals: inputs.originals,
      sharesOf: inputs.sharesOf,
      ...(categoryIds ? { categoryIds } : {}),
      options: inputs.options,
    });
    const spent = spending.byPerson.get(budget.personId)?.netMinor ?? 0;
    return {
      budget,
      personName: people.get(budget.personId)?.name ?? '',
      isSelf: budget.personId === selfId,
      use: memberBudgetUse(budget.limitMinor, spent, inputs.thresholds),
    };
  });
}

/** S08's member budget section and S14's budget line (D6): every active member budget of a month. */
export async function memberBudgetMonth(
  open: OpenProfile,
  month: string,
): Promise<{ cards: MemberBudgetCard[]; archived: MemberBudget[]; unreadable: number }> {
  const period = periodOf('month', `${month}-01`);
  const inputs = await spendingInputs(open, period);
  const cards = await memberBudgetCards(open, month, null, inputs);
  const archived = (await open.session.memberBudgets.list({ includeArchived: true })).filter(
    (b) => b.archivedAt !== null,
  );
  return { cards, archived, unreadable: inputs.unreadable };
}

/** S14 person detail (section 2.3): what was spent for the person this month, per currency. */
export interface PersonMonthSpending {
  month: string;
  period: Period;
  /** One entry per currency with any spending for the person; net of refunds by shares. */
  byCurrency: { currency: CurrencyCode; figures: PersonFigures }[];
  /** The person's active member budgets for the month (D6). */
  budgets: MemberBudgetCard[];
  isSelf: boolean;
  /** The person now marked "This is me", when another one is (D2: moving it is confirmed). */
  selfName: string | null;
}

export async function personMonthSpending(
  open: OpenProfile,
  personId: Uuid,
  month: string,
): Promise<PersonMonthSpending> {
  const period = periodOf('month', `${month}-01`);
  const inputs = await spendingInputs(open, period);
  const currencies = new Set<CurrencyCode>([
    ...inputs.transactions.map((t) => t.currency),
    ...inputs.refunds.map((r) => r.currency),
  ]);
  const byCurrency: PersonMonthSpending['byCurrency'] = [];
  for (const currency of [...currencies].sort()) {
    const spending = personSpending({
      currency,
      expenses: inputs.transactions,
      refunds: inputs.refunds,
      originals: inputs.originals,
      sharesOf: inputs.sharesOf,
      options: inputs.options,
    });
    const figures = spending.byPerson.get(personId);
    if (figures) byCurrency.push({ currency, figures });
  }
  const budgets = (await memberBudgetCards(open, month, null, inputs)).filter(
    (c) => c.budget.personId === personId,
  );
  const selfId = await open.session.household.selfPersonId();
  const self =
    selfId === null || selfId === personId ? null : await open.session.people.get(selfId);
  return {
    month,
    period,
    byCurrency,
    budgets,
    isSelf: selfId === personId,
    selfName: self?.name ?? null,
  };
}

/** S08 and S14 member budget form (D6). The person is fixed once saved. */
export interface MemberBudgetForm {
  personId: string;
  name: string;
  amount: string;
  currency: CurrencyCode;
  categoryIds: Uuid[];
}

export interface MemberBudgetEditor {
  budget: MemberBudget | null;
  /** Active people, Me first, then Family, then others; plus the budget's own person. */
  people: Person[];
  selfPersonId: Uuid | null;
  categories: CategoryOption[];
  currencies: CurrencyCode[];
  form: MemberBudgetForm;
}

export async function openMemberBudgetEditor(
  { session, profile }: OpenProfile,
  budgetId: Uuid | null,
  personId: Uuid | null = null,
): Promise<MemberBudgetEditor> {
  const budget = budgetId === null ? null : await session.memberBudgets.get(budgetId);
  if (budgetId !== null && !budget) throw new MemberBudgetError('notFound', 'no member budget');
  const [people, all, wallets, selfId] = await Promise.all([
    session.people.list(),
    session.categories.list({ includeArchived: true }),
    session.wallets.list({ includeArchived: true }),
    session.household.selfPersonId(),
  ]);
  const keep = budget?.personId ?? null;
  const choices = people.filter(
    (p) => p.deletedAt === null && (p.archivedAt === null || p.id === keep),
  );
  const kept = new Set(budget?.categoryIds ?? []);
  const preset = personId !== null && choices.some((p) => p.id === personId) ? personId : '';
  return {
    budget,
    people: orderForPeople(choices, selfId),
    selfPersonId: selfId,
    categories: categoryOptionsInTreeOrder(
      all,
      'expense',
      profile.locale,
      (c) => c.archivedAt === null || kept.has(c.id),
    ),
    currencies: [
      ...new Set([
        profile.baseCurrency,
        ...wallets.filter((w) => w.deletedAt === null).map((w) => w.currency),
      ]),
    ],
    form: budget
      ? {
          personId: budget.personId,
          name: budget.name,
          amount: amountText(budget.limitMinor, budget.currency),
          currency: budget.currency,
          categoryIds: [...budget.categoryIds],
        }
      : { personId: preset, name: '', amount: '', currency: profile.baseCurrency, categoryIds: [] },
  };
}

/** Checks the form and saves it with `saveMemberBudget`; `id` is the one the form opened with. */
export async function saveMemberBudgetForm(
  deps: AppDeps,
  open: Pick<OpenProfile, 'session'>,
  id: Uuid,
  editor: MemberBudgetEditor,
  form: MemberBudgetForm,
): Promise<MemberBudget> {
  if (form.personId === '') throw new MemberBudgetError('person', 'no person');
  const limitMinor = parsePositiveAmount(form.amount, form.currency);
  if (limitMinor === null) throw new MemberBudgetError('amount', 'invalid amount');
  return saveMemberBudget(deps, open, editor.budget?.id ?? id, editor.budget, {
    personId: editor.budget?.personId ?? form.personId,
    name: form.name,
    currency: form.currency,
    limitMinor,
    categoryIds: form.categoryIds,
    period: 'month',
  });
}

/** S22 per person, expanded (section 3): top categories, and the last 6 months to the period's end. */
export interface FamilyPersonDetail {
  topCategories: { categoryId: Uuid; name: string; netMinor: number }[];
  trend: { month: string; netMinor: number }[];
}

export async function familyPersonDetail(
  open: OpenProfile,
  query: FamilySpendingQuery,
  personId: Uuid,
): Promise<FamilyPersonDetail> {
  const wallets = query.walletIds.length > 0 ? new Set(query.walletIds) : null;
  const scoped = query.categoryIds.length > 0 ? query.categoryIds : null;
  const spentIn = (inputs: SpendingInputs, categoryIds: Uuid[] | null) =>
    personSpending({
      currency: query.currency,
      expenses: inputs.transactions.filter((t) => !wallets || wallets.has(t.walletId)),
      refunds: inputs.refunds.filter((r) => !wallets || wallets.has(r.walletId)),
      originals: inputs.originals,
      sharesOf: inputs.sharesOf,
      ...(categoryIds
        ? { categoryIds: new Set(expandCategoryIds(categoryIds, inputs.categories)) }
        : {}),
      options: inputs.options,
    }).byPerson.get(personId)?.netMinor ?? 0;
  const inputs = await spendingInputs(open, query.period);
  // Each main category with its subcategories, kept to the filter's categories when it has some.
  const inScope = scoped === null ? null : new Set(expandCategoryIds(scoped, inputs.categories));
  const options = categoryOptionsInTreeOrder(inputs.categories, 'expense', open.profile.locale);
  const topCategories = options
    .filter((o) => o.category.parentId === null)
    .map((o) => {
      const ids = expandCategoryIds([o.category.id], inputs.categories).filter(
        (id) => inScope === null || inScope.has(id),
      );
      return {
        categoryId: o.category.id,
        name: o.fullName,
        netMinor: ids.length === 0 ? 0 : spentIn(inputs, ids),
      };
    })
    .filter((c) => c.netMinor !== 0)
    .sort((a, b) => b.netMinor - a.netMinor || a.name.localeCompare(b.name))
    .slice(0, 5);
  const trend: FamilyPersonDetail['trend'] = [];
  let month = query.period.to.slice(0, 7);
  for (let i = 0; i < 6; i++) {
    const period = periodOf('month', `${month}-01`);
    trend.unshift({ month, netMinor: spentIn(await spendingInputs(open, period), scoped) });
    const [y, m] = month.split('-').map(Number) as [number, number];
    month = m === 1 ? `${String(y - 1)}-12` : `${String(y)}-${String(m - 1).padStart(2, '0')}`;
  }
  return { topCategories, trend };
}

/** S22 as the screen asks for it: a range and maybe a currency, resolved here (as S10 does). */
export interface FamilyScreenQuery {
  range: StatisticsRange;
  currency: CurrencyCode | null;
  personIds: Uuid[];
  categoryIds: Uuid[];
  walletIds: Uuid[];
}

export interface FamilyScreenView {
  query: FamilySpendingQuery;
  view: FamilySpendingView | null;
  currencies: CurrencyCode[];
  /** Filter choices: people (archived included), main expense categories, wallets. */
  people: FilterOption[];
  categories: FilterOption[];
  wallets: FilterOption[];
  selfPersonId: Uuid | null;
  /** Section 3: budget figures only for one calendar month (ADR-006). */
  singleMonth: string | null;
}

export async function familyScreen(
  deps: AppDeps,
  open: OpenProfile,
  q: FamilyScreenQuery,
): Promise<FamilyScreenView> {
  const options = await historyFilterOptions(open);
  const currency =
    q.currency !== null && options.currencies.includes(q.currency)
      ? q.currency
      : options.currencies[0];
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const period = rangePeriod(q.range, today);
  const query: FamilySpendingQuery = {
    period,
    currency: currency ?? open.profile.baseCurrency,
    personIds: q.personIds,
    categoryIds: q.categoryIds,
    walletIds: q.walletIds,
  };
  const allCategories = await open.session.categories.list({ includeArchived: true });
  const mains = new Set(allCategories.filter((c) => c.parentId === null).map((c) => c.id));
  return {
    query,
    view: currency === undefined ? null : await familySpending(open, query),
    currencies: options.currencies,
    people: options.people,
    categories: options.categories.expense.filter((o) => mains.has(o.id)),
    wallets: options.wallets,
    selfPersonId: options.selfPersonId,
    singleMonth: singleMonth(period),
  };
}

/** Section 3: Home links to S22 once any expense is for someone. */
export async function anyAttribution(open: Pick<OpenProfile, 'session'>): Promise<boolean> {
  return (await loadShares(open.session)).size > 0;
}
