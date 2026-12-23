// EP-044 (S27; Release 2 plan, D3): net worth from the shared financial position. Read only: no
// table, ledger entry or sync change. Per currency and never converted, except the combined
// estimate at the user's rates (ADR-038), which is for today only: rates have no history, so a
// past point is never converted at today's rate. Each trend point uses the balances, valuations
// and prices of its own date; a holding without a price then is counted as missing, never zero.
import type { CurrencyCode, LocalDate } from '@expense-planner/contracts';
import {
  addDays,
  financialPositions,
  instantOf,
  localDateOf,
  monthEndDates,
  type CombinedEstimate,
  type FinancialPosition,
  type FinancialPositionInput,
} from '@expense-planner/domain';
import { valuationStatus, type ValuationStatus } from './investmentScreens.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { walletsEstimate } from './rates.ts';

/** Month-end points before this month, then today (D3: a 12-month trend). */
export const NET_WORTH_TREND_MONTHS = 12;

export interface NetWorthPoint {
  asOf: LocalDate;
  netWorthMinor: number;
  totalAssetsMinor: number;
  totalLiabilitiesMinor: number;
  /** Holdings held on the date with no value for it: the point is incomplete when above 0. */
  missing: number;
}

export interface NetWorthView {
  today: LocalDate;
  /** Currencies with anything today or at a trend point; the base currency first. */
  currencies: CurrencyCode[];
  currency: CurrencyCode;
  /** The chosen currency's position today (an empty one when it has nothing today). */
  position: FinancialPosition;
  /** Every currency's position today, for the combined estimate and the currency list. */
  positions: FinancialPosition[];
  /** The chosen currency, oldest point first. */
  trend: NetWorthPoint[];
  /** Today's net worth of every currency in the base currency at the user's rates. */
  estimate: CombinedEstimate;
  /** How old the oldest valuation and price used today are (PR D, Q2), display only. */
  assetsValuation: ValuationStatus | null;
  goldValuation: ValuationStatus | null;
}

const emptyPosition = (currency: CurrencyCode, asOf: LocalDate): FinancialPosition => ({
  currency,
  asOf,
  walletsMinor: 0,
  investmentWalletsMinor: 0,
  creditInCreditMinor: 0,
  assetsMinor: 0,
  goldMinor: 0,
  receivablesMinor: 0,
  creditOwedMinor: 0,
  payablesMinor: 0,
  totalAssetsMinor: 0,
  totalLiabilitiesMinor: 0,
  netWorthMinor: 0,
  missing: [],
  items: [],
});

/** The oldest date among a position's items of a kind, as a valuation status. */
function oldestStatus(
  position: FinancialPosition,
  kind: 'asset' | 'gold',
  today: LocalDate,
): ValuationStatus | null {
  let oldest: LocalDate | null = null;
  for (const item of position.items) {
    if (item.kind !== kind || item.valuedOn === null) continue;
    if (oldest === null || item.valuedOn < oldest) oldest = item.valuedOn;
  }
  if (oldest !== null) return valuationStatus(oldest, today);
  return kind === 'gold' && position.missing.length > 0 ? { kind: 'unavailable' } : null;
}

/** S27. Null when the profile has nothing to count (no wallet balance, asset, holding or debt). */
export async function netWorthView(
  deps: AppDeps,
  open: OpenProfile,
  q: { currency: CurrencyCode | null },
): Promise<NetWorthView | null> {
  const { session, profile } = open;
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const [
    wallets,
    dayTotals,
    assets,
    valuations,
    ownership,
    holdings,
    trades,
    prices,
    debts,
    settlements,
  ] = await Promise.all([
    session.wallets.list(),
    session.wallets.dayTotals(),
    session.assets.list(),
    session.assets.listValuations(),
    session.assets.listOwnership(),
    session.holdings.list(),
    session.holdings.listTrades(),
    session.holdings.listPrices(),
    session.debts.list(),
    session.debts.listSettlements(),
  ]);
  const data: Omit<FinancialPositionInput, 'asOf' | 'endInstant'> = {
    wallets,
    dayTotals,
    assets,
    valuations,
    ownership,
    holdings,
    trades,
    prices,
    debts,
    settlements,
  };
  const at = (asOf: LocalDate): FinancialPosition[] =>
    financialPositions({
      ...data,
      asOf,
      endInstant: instantOf(`${addDays(asOf, 1)}T00:00`, profile.timeZone),
    });

  const dates = monthEndDates(today, NET_WORTH_TREND_MONTHS);
  const points = dates.map((asOf) => ({ asOf, positions: at(asOf) }));
  const positions = points[points.length - 1]!.positions;
  const found = new Set<CurrencyCode>();
  for (const p of points) for (const x of p.positions) found.add(x.currency);
  if (found.size === 0) return null;
  const base = profile.baseCurrency;
  const currencies = [...found].sort((a, b) => (a === base ? -1 : b === base ? 1 : a < b ? -1 : 1));
  const currency = q.currency !== null && found.has(q.currency) ? q.currency : currencies[0]!;
  const position = positions.find((p) => p.currency === currency) ?? emptyPosition(currency, today);
  const trend = points.map(({ asOf, positions: list }) => {
    const p = list.find((x) => x.currency === currency) ?? emptyPosition(currency, asOf);
    return {
      asOf,
      netWorthMinor: p.netWorthMinor,
      totalAssetsMinor: p.totalAssetsMinor,
      totalLiabilitiesMinor: p.totalLiabilitiesMinor,
      missing: p.missing.length,
    };
  });
  const estimate = await walletsEstimate(
    open,
    positions.map((p) => ({ currency: p.currency, amountMinor: p.netWorthMinor })),
  );
  return {
    today,
    currencies,
    currency,
    position,
    positions,
    trend,
    estimate,
    assetsValuation: oldestStatus(position, 'asset', today),
    goldValuation: oldestStatus(position, 'gold', today),
  };
}
