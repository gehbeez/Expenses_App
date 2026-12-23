// Dashboard framework, version 2 (Batch 14, PR 14-3; release-2-plan.md, section 2): one registry
// of dashboards and one filter model they share. A dashboard's filters travel in its address, the
// fragment on web (ADR-046) and the route parameters on Android, through one codec here, so both
// apps read and write them alike. Nothing here computes a figure: each dashboard's own module does,
// from the filters it is given, so moving a screen onto the framework changes none of its figures.
import {
  CurrencyCodeSchema,
  type CurrencyCode,
  type LocalDate,
  type Uuid,
} from '@expense-planner/contracts';
import type { Period } from '@expense-planner/domain';

/** Every dashboard and the screen id it is shown as (docs/architecture/screen-inventory.md). */
export const DASHBOARDS = {
  /** S02 Home; its widgets come from the widget registry (widgets.ts). */
  main: 'S02',
  budgets: 'S08',
  statistics: 'S10',
  debts: 'S21',
  family: 'S22',
  assets: 'S23',
  investments: 'S24',
  events: 'S25',
  prices: 'S26',
  netWorth: 'S27',
} as const satisfies Record<string, `S${number}`>;

export type DashboardKey = keyof typeof DASHBOARDS;

/** A period preset, or a custom range of local dates. */
export type DashboardRange<K extends string = string> =
  { kind: K } | { kind: 'custom'; period: Period };

/**
 * The filters a dashboard can take. A dashboard uses the ones it has controls for and ignores the
 * rest; absent means its default (`currency` null: the dashboard picks one, as before).
 */
export interface DashboardFilters<K extends string = string> {
  range: DashboardRange<K>;
  currency: CurrencyCode | null;
  /** S08: the calendar month shown. */
  month?: string;
  /** Extra choices of one dashboard (S10's trend unit), by name. */
  extra?: Readonly<Record<string, string>>;
  walletIds?: readonly Uuid[];
}

/** The dates of a custom range, or null for a preset. */
export function customPeriodOf(range: DashboardRange): Period | null {
  return range.kind === 'custom' && 'period' in range ? range.period : null;
}

/** What a dashboard's filters may hold, for reading them back from an address. */
export interface DashboardFilterRules<K extends string> {
  /** The presets, without `custom`, which is always allowed. */
  ranges: readonly K[];
  defaultRange: K;
  /** Extra choices and their allowed values; the first value is the default. */
  extra?: Readonly<Record<string, readonly string[]>>;
}

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A real calendar date, so `2026-02-30` is refused rather than read as March. */
export function isLocalDate(value: string): value is LocalDate {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * The address parameters of a set of filters. A default is left out, so a dashboard opened with
 * its defaults keeps a plain address. Values are strings, as both apps' routers hold them.
 */
export function dashboardFilterParams<K extends string>(
  filters: DashboardFilters<K>,
  rules: DashboardFilterRules<K>,
): Record<string, string> {
  const params: Record<string, string> = {};
  const { range } = filters;
  const custom = customPeriodOf(range);
  if (custom !== null) {
    params['range'] = 'custom';
    params['from'] = custom.from;
    params['to'] = custom.to;
  } else if (range.kind !== rules.defaultRange) {
    params['range'] = range.kind;
  }
  if (filters.currency !== null) params['currency'] = filters.currency;
  if (filters.month !== undefined) params['month'] = filters.month;
  for (const [name, value] of Object.entries(filters.extra ?? {})) {
    if (rules.extra?.[name]?.[0] !== value) params[name] = value;
  }
  if (filters.walletIds && filters.walletIds.length > 0) {
    params['wallets'] = filters.walletIds.join(',');
  }
  return params;
}

/**
 * Filters read from an address. A value that is missing or malformed falls back to its default,
 * never to a guess: a custom range needs both dates, in order; a currency one this app knows;
 * a month `YYYY-MM`; a wallet a UUID. Records are still looked up in the active profile only.
 */
export function dashboardFiltersOf<K extends string>(
  params: Readonly<Record<string, string | undefined>>,
  rules: DashboardFilterRules<K>,
): DashboardFilters<K> {
  const kind = params['range'];
  const from = params['from'] ?? '';
  const to = params['to'] ?? '';
  let range: DashboardRange<K> = { kind: rules.defaultRange };
  if (kind === 'custom' && isLocalDate(from) && isLocalDate(to) && from <= to) {
    range = { kind: 'custom', period: { from, to } };
  } else if (kind !== undefined && (rules.ranges as readonly string[]).includes(kind)) {
    range = { kind: kind as K };
  }
  const currency = params['currency'];
  const month = params['month'];
  const extra: Record<string, string> = {};
  for (const [name, allowed] of Object.entries(rules.extra ?? {})) {
    const value = params[name];
    extra[name] = value !== undefined && allowed.includes(value) ? value : allowed[0]!;
  }
  const wallets = (params['wallets'] ?? '').split(',').filter((id) => UUID.test(id));
  return {
    range,
    currency: currency === undefined ? null : (CurrencyCodeSchema.safeParse(currency).data ?? null),
    ...(month !== undefined && MONTH.test(month) ? { month } : {}),
    ...(rules.extra ? { extra } : {}),
    ...(wallets.length > 0 ? { walletIds: [...new Set(wallets)] } : {}),
  };
}

/** The S21 and S23 period presets (EP-057 D2, EP-059): This month by default. */
export const PERIOD_DASHBOARD_RULES: DashboardFilterRules<
  'thisMonth' | 'lastMonth' | 'thisYear' | 'allTime'
> = {
  ranges: ['thisMonth', 'lastMonth', 'thisYear', 'allTime'],
  defaultRange: 'thisMonth',
};

/** S10's presets and trend unit (EP-014). */
export const STATISTICS_DASHBOARD_RULES: DashboardFilterRules<
  'thisMonth' | 'last3Months' | 'thisYear'
> = {
  ranges: ['thisMonth', 'last3Months', 'thisYear'],
  defaultRange: 'thisMonth',
  extra: { unit: ['day', 'week', 'month'] },
};

/** S08 is one calendar month at a time; it has no period presets. */
export const BUDGET_DASHBOARD_RULES: DashboardFilterRules<'month'> = {
  ranges: ['month'],
  defaultRange: 'month',
};

/** S24 and S27 (PR 14-4): figures as of today, so only the currency is a filter. */
export const CURRENCY_DASHBOARD_RULES: DashboardFilterRules<'today'> = {
  ranges: ['today'],
  defaultRange: 'today',
};
