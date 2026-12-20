// EP-059: S23 Assets dashboard (ADR-019, ADR-023, ADR-029; Batch 13 plan, section 2, with Q1 to
// Q4 and the owner's clarifications of 2026-12-20). A view only: it posts and stores nothing.
// It reuses the S33 figures (`assetFigures`) and keeps apart what ADR-029 keeps apart: your
// ownership value and the full value (estimates), unrealized gain, realized gain on sales, and
// linked income and costs. No two of them are ever added. One currency at a time, never combined.
import type {
  AssetKind,
  CurrencyCode,
  HistoryFilter,
  LocalDate,
  Uuid,
} from '@expense-planner/contracts';
import {
  addDays,
  assetAsOf,
  assetFigures,
  checkedAdd,
  checkedSubtract,
  flowTotals,
  historyDateOf,
  localDateOf,
  type AssetFigures,
  type Period,
} from '@expense-planner/domain';
import { loadAnalyticsData } from './analytics.ts';
import { ASSET_KINDS } from './assets.ts';
import {
  DEBT_DASHBOARD_RANGES,
  debtDashboardPeriod,
  type DebtDashboardRange,
  type DebtFlow,
} from './debtDashboard.ts';
import { EMPTY_HISTORY_FILTER, drillDownFilter, transactionHistory } from './history.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { upcomingOccurrences } from './recurringScreens.ts';

/** The period choices of S21: This month by default, Last month, This year, All time, custom. */
export type AssetDashboardRange = DebtDashboardRange;
export const ASSET_DASHBOARD_RANGES = DEBT_DASHBOARD_RANGES;

export interface AssetDashboardQuery {
  range: AssetDashboardRange;
  /** Null: the base currency when it has assets, or else the first currency with assets. */
  currency: CurrencyCode | null;
}

/** Upcoming recurring asset expenses: from today to this many days ahead, today included. */
export const ASSET_DASHBOARD_DAYS = 30;

/** One asset held on the as-of date, with its figures of that date (Q2). */
export interface AssetDashboardRow {
  assetId: Uuid;
  name: string;
  kind: AssetKind;
  basisPoints: number;
  /** Your ownership value (the primary figure) and the full value; both estimates. */
  shareMinor: number;
  valueMinor: number;
  valuedOn: LocalDate;
  valuedBy: AssetFigures['valuedBy'];
  /** Your acquisition cost still held; null when unknown ("Cost basis unavailable"). */
  costMinor: number | null;
  /** Your ownership value minus that cost; null when the cost is unknown (Q1). */
  unrealizedGainMinor: number | null;
}

export interface AssetKindTotal {
  kind: AssetKind;
  count: number;
  shareMinor: number;
  valueMinor: number;
}

/** A part sale, a full sale or a closing dated in the period (Q4). */
export interface AssetSaleLine {
  key: string;
  assetId: Uuid;
  name: string;
  date: LocalDate;
  kind: 'part' | 'sold' | 'closed';
  /** Net proceeds (gross less selling costs); 0 when closed. */
  proceedsMinor: number;
  /** Cost of what left; null when unknown. */
  costMinor: number | null;
  /** Shown only, never income or expense (ADR-029); null when the cost is unknown. */
  gainMinor: number | null;
}

/** A recurring expense of an asset expected in the next 30 days; a forecast, never counted. */
export interface AssetUpcomingRow {
  key: string;
  ruleId: Uuid;
  assetId: Uuid;
  assetName: string;
  title: string;
  date: LocalDate;
  amountMinor: number;
}

export interface AssetDashboard {
  today: LocalDate;
  query: {
    range: AssetDashboardRange;
    period: Period;
    currency: CurrencyCode;
    /** Values, shares and costs are those of this date: the period's end, or today if later. */
    asOf: LocalDate;
  };
  /** Currencies of assets and of their linked records, base currency first. */
  currencies: CurrencyCode[];
  /** Records a newer app wrote, left out of the period's figures (ADR-018). */
  unreadable: number;
  held: {
    count: number;
    shareMinor: number;
    valueMinor: number;
    /** Over the assets whose cost is known (zero included). */
    costMinor: number;
    /** Null when no held asset has a known cost. */
    unrealizedGainMinor: number | null;
    /** Held assets left out of the cost and unrealized gain: "Cost basis unavailable". */
    unknownCostCount: number;
  };
  byKind: AssetKindTotal[];
  /** Held on the as-of date, by your ownership value, largest first. */
  assets: AssetDashboardRow[];
  /** Linked income and costs in the period, as S03 lists them (ADR-025, ADR-050). */
  operating: { income: DebtFlow; expenses: DebtFlow; netMinor: number };
  sales: {
    /** Null when no sale in the period has a known cost. */
    gainMinor: number | null;
    /** Sales in the period left out of the gain: "Cost basis unavailable". */
    unknownCostCount: number;
    lines: AssetSaleLine[];
  };
  upcoming: { rows: AssetUpcomingRow[]; totalMinor: number };
  /** S03 filters the income and expense figures open (they add up to the figure). */
  drill: { income: HistoryFilter; expenses: HistoryFilter };
}

const flowOf = (gross: number, back: number): DebtFlow => ({
  grossMinor: gross,
  backMinor: back,
  netMinor: checkedSubtract(gross, back),
});

const LINKED_TYPES: HistoryFilter['types'] = ['income', 'incomeReturn', 'expense', 'refund'];

/** S23: one currency's asset figures for a period. Null when there is no asset. */
export async function assetDashboard(
  deps: AppDeps,
  open: OpenProfile,
  q: AssetDashboardQuery,
): Promise<AssetDashboard | null> {
  const { session, profile } = open;
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const [allAssets, valuations, ownership] = await Promise.all([
    session.assets.list(),
    session.assets.listValuations(),
    session.assets.listOwnership(),
  ]);
  const assets = allAssets.filter((a) => a.status === 'posted' && a.deletedAt === null);
  if (assets.length === 0) return null;
  const assetIds = assets.map((a) => a.id).sort();

  // Every record linked to an asset, all time: for the currencies and the earliest date. A
  // refund or return follows its original's asset (ADR-025, ADR-050).
  const linkedAll = await transactionHistory(
    open,
    { ...EMPTY_HISTORY_FILTER, types: LINKED_TYPES, assetIds },
    null,
    Number.MAX_SAFE_INTEGER,
  );
  const currencySet = new Set<CurrencyCode>(assets.map((a) => a.currency));
  for (const f of flowTotals(linkedAll.items, linkedAll.reporting)) currencySet.add(f.currency);
  const currencies = [...currencySet].sort((a, b) =>
    a === profile.baseCurrency ? -1 : b === profile.baseCurrency ? 1 : a < b ? -1 : 1,
  );
  const currency =
    q.currency !== null && currencies.includes(q.currency) ? q.currency : currencies[0]!;
  let earliest: LocalDate | null = null;
  for (const a of assets) {
    if (earliest === null || a.occurredLocalDate < earliest) earliest = a.occurredLocalDate;
  }
  for (const item of linkedAll.items) {
    const date = historyDateOf(item);
    if (earliest === null || date < earliest) earliest = date;
  }
  const period = debtDashboardPeriod(q.range, today, earliest);
  const asOf = period.to < today ? period.to : today;
  const own = assets.filter((a) => a.currency === currency);
  const names = new Map(assets.map((a) => [a.id, a.name]));

  // Held on the as-of date, with the share, cost, valuation and depreciation of that date.
  const rows: AssetDashboardRow[] = [];
  for (const asset of own) {
    const then = assetAsOf(asset, asOf);
    if (then === null) continue;
    const f = assetFigures(then, valuations, ownership, asOf);
    if (f.state !== 'active') continue;
    rows.push({
      assetId: asset.id,
      name: asset.name,
      kind: asset.kind,
      basisPoints: f.basisPoints,
      shareMinor: f.shareMinor,
      valueMinor: f.valueMinor,
      valuedOn: f.valuedOn,
      valuedBy: f.valuedBy,
      costMinor: f.remainingCostMinor,
      unrealizedGainMinor: f.unrealizedGainMinor,
    });
  }
  rows.sort((a, b) => b.shareMinor - a.shareMinor || a.name.localeCompare(b.name));
  const known = rows.filter((r) => r.costMinor !== null);
  const held = {
    count: rows.length,
    shareMinor: rows.reduce((s, r) => checkedAdd(s, r.shareMinor), 0),
    valueMinor: rows.reduce((s, r) => checkedAdd(s, r.valueMinor), 0),
    costMinor: known.reduce((s, r) => checkedAdd(s, r.costMinor!), 0),
    unrealizedGainMinor:
      known.length === 0 ? null : known.reduce((s, r) => checkedAdd(s, r.unrealizedGainMinor!), 0),
    unknownCostCount: rows.length - known.length,
  };
  const byKind = ASSET_KINDS.flatMap((kind): AssetKindTotal[] => {
    const mine = rows.filter((r) => r.kind === kind);
    if (mine.length === 0) return [];
    return [
      {
        kind,
        count: mine.length,
        shareMinor: mine.reduce((s, r) => checkedAdd(s, r.shareMinor), 0),
        valueMinor: mine.reduce((s, r) => checkedAdd(s, r.valueMinor), 0),
      },
    ];
  });

  // Sales and closings dated in the period; undone ones are left out (Q4).
  const inPeriod = (date: LocalDate) => date >= period.from && date <= period.to;
  const lines: AssetSaleLine[] = [];
  for (const asset of own) {
    const f = assetFigures(asset, valuations, ownership, today);
    for (const r of f.partSales) {
      if (!inPeriod(r.sale.occurredLocalDate)) continue;
      lines.push({
        key: `part:${r.sale.id}`,
        assetId: asset.id,
        name: asset.name,
        date: r.sale.occurredLocalDate,
        kind: 'part',
        proceedsMinor: r.sale.proceedsMinor,
        costMinor: r.costRemovedMinor,
        gainMinor: r.gainMinor,
      });
    }
    const d = asset.disposal;
    if (d !== null && inPeriod(d.occurredLocalDate)) {
      lines.push({
        key: `disposal:${asset.id}`,
        assetId: asset.id,
        name: asset.name,
        date: d.occurredLocalDate,
        kind: d.kind,
        proceedsMinor: d.proceedsMinor ?? 0,
        costMinor: f.remainingCostMinor,
        gainMinor: f.gainMinor,
      });
    }
  }
  lines.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.key.localeCompare(b.key)));
  const knownSales = lines.filter((l) => l.gainMinor !== null);
  const sales = {
    gainMinor:
      knownSales.length === 0 ? null : knownSales.reduce((s, l) => checkedAdd(s, l.gainMinor!), 0),
    unknownCostCount: lines.length - knownSales.length,
    lines,
  };

  // Linked income and costs: summed from the very rows the drill-down lists.
  const drillOf = (types: HistoryFilter['types']) =>
    drillDownFilter(period, currency, { types, assetIds });
  const drill = {
    income: drillOf(['income', 'incomeReturn']),
    expenses: drillOf(['expense', 'refund']),
  };
  const page = await transactionHistory(open, drillOf(LINKED_TYPES), null, Number.MAX_SAFE_INTEGER);
  const flow = flowTotals(page.items, page.reporting).find((f) => f.currency === currency);
  const income = flowOf(flow?.incomeMinor ?? 0, flow?.incomeReturnsMinor ?? 0);
  const expenses = flowOf(flow?.expenseMinor ?? 0, flow?.refundsMinor ?? 0);
  const { unreadable } = await loadAnalyticsData(open, [], period);

  // Recurring expenses of an asset in the next 30 days from today, whatever the period.
  const ruleAssets = new Map<Uuid, Uuid>();
  for (const asset of assets) {
    for (const link of await session.links.listByTarget(asset.id)) {
      if (link.linkType === 'forAsset' && link.sourceType === 'recurringRule') {
        ruleAssets.set(link.sourceId, asset.id);
      }
    }
  }
  const upcomingRows: AssetUpcomingRow[] = [];
  if (ruleAssets.size > 0) {
    const upcoming = await upcomingOccurrences(deps, open, { days: ASSET_DASHBOARD_DAYS });
    const last = addDays(today, ASSET_DASHBOARD_DAYS - 1);
    for (const item of upcoming.items) {
      const assetId = ruleAssets.get(item.ruleId);
      if (assetId === undefined || item.type !== 'expense' || item.currency !== currency) continue;
      if (item.date < today || item.date > last) continue;
      upcomingRows.push({
        key: `${item.ruleId}:${item.date}`,
        ruleId: item.ruleId,
        assetId,
        assetName: names.get(assetId) ?? '',
        title: item.title,
        date: item.date,
        amountMinor: item.amountMinor,
      });
    }
    upcomingRows.sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : a.key.localeCompare(b.key),
    );
  }

  return {
    today,
    query: { range: q.range, period, currency, asOf },
    currencies,
    unreadable,
    held,
    byKind,
    assets: rows,
    operating: {
      income,
      expenses,
      netMinor: checkedSubtract(income.netMinor, expenses.netMinor),
    },
    sales,
    upcoming: {
      rows: upcomingRows,
      totalMinor: upcomingRows.reduce((s, r) => checkedAdd(s, r.amountMinor), 0),
    },
    drill,
  };
}
