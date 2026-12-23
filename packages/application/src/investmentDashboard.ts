// EP-060 (S24; Release 2 plan, D5): the Investment dashboard. Read only: no table, ledger entry or
// sync change. Today's figures are S34's (investmentsOverview), so the two screens never disagree;
// the history adds month-end points worked out from the records dated up to each one
// (investmentPerformance). One cost currency at a time, never converted. Gains are simple gains
// over cost, never annualized; a missing price or rate is never zero.
import type { CurrencyCode, LocalDate } from '@expense-planner/contracts';
import {
  addDays,
  gainBasisPoints,
  instantOf,
  investmentPerformance,
  monthEndDates,
  type GoldPerformancePoint,
  type WalletPerformancePoint,
} from '@expense-planner/domain';
import { investmentWalletInputs } from './holdings.ts';
import {
  investmentsOverview,
  type HoldingRow,
  type HoldingTotals,
  type InvestmentWalletRow,
  type InvestmentWalletTotals,
} from './investmentScreens.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

/** Month-end points before this month, then today, as on S27. */
export const INVESTMENT_HISTORY_MONTHS = 12;

export interface InvestmentDashboard {
  today: LocalDate;
  /** Cost currencies with a holding or a tracked wallet, the base currency first. */
  currencies: CurrencyCode[];
  currency: CurrencyCode;
  /** S34's totals in the chosen currency; null when it has none of that kind. */
  gold: HoldingTotals | null;
  wallets: InvestmentWalletTotals | null;
  /** Simple gain over cost of what is valued, in basis points; null without a cost. */
  goldGainBasisPoints: number | null;
  walletsGainBasisPoints: number | null;
  /** The rows behind the totals, in the chosen currency. */
  holdings: HoldingRow[];
  sold: HoldingRow[];
  walletRows: InvestmentWalletRow[];
  /** Month-end points, oldest first; a month with nothing held has no point. */
  goldHistory: GoldPerformancePoint[];
  walletHistory: WalletPerformancePoint[];
}

/** S24. Null when the profile has no gold holding and no tracked wallet. */
export async function investmentDashboard(
  deps: AppDeps,
  open: OpenProfile,
  q: { currency: CurrencyCode | null },
): Promise<InvestmentDashboard | null> {
  const { session, profile } = open;
  const [overview, inputs, holdings, trades, prices] = await Promise.all([
    investmentsOverview(deps, open),
    investmentWalletInputs(open),
    session.holdings.list(),
    session.holdings.listTrades(),
    session.holdings.listPrices(),
  ]);
  const found = new Set<CurrencyCode>();
  for (const t of overview.holdingTotals) found.add(t.currency);
  for (const t of overview.walletTotals) found.add(t.costCurrency);
  if (found.size === 0) return null;
  const base = profile.baseCurrency;
  const currencies = [...found].sort((a, b) => (a === base ? -1 : b === base ? 1 : a < b ? -1 : 1));
  const currency = q.currency !== null && found.has(q.currency) ? q.currency : currencies[0]!;

  const today = overview.today;
  const dates = monthEndDates(today, INVESTMENT_HISTORY_MONTHS).map((asOf) => ({
    asOf,
    endInstant: instantOf(`${addDays(asOf, 1)}T00:00`, profile.timeZone),
  }));
  const history = investmentPerformance({
    holdings,
    trades,
    prices,
    wallets: inputs.wallets,
    flows: inputs.flows,
    transfers: inputs.transfers,
    dates,
  });

  const gold = overview.holdingTotals.find((t) => t.currency === currency) ?? null;
  const wallets = overview.walletTotals.find((t) => t.costCurrency === currency) ?? null;
  const inCurrency = (r: HoldingRow) => r.holding.currency === currency;
  return {
    today,
    currencies,
    currency,
    gold,
    wallets,
    goldGainBasisPoints:
      gold === null ? null : gainBasisPoints(gold.unrealizedGainMinor, gold.valuedCostMinor),
    walletsGainBasisPoints:
      wallets === null
        ? null
        : gainBasisPoints(wallets.unrealizedGainMinor, wallets.valuedCostMinor),
    holdings: overview.holdings.filter(inCurrency),
    sold: overview.sold.filter(inCurrency),
    walletRows: overview.wallets.filter((w) => w.periods.some((p) => p.costCurrency === currency)),
    goldHistory: history.gold.filter((p) => p.currency === currency),
    walletHistory: history.wallets.filter((p) => p.costCurrency === currency),
  };
}
