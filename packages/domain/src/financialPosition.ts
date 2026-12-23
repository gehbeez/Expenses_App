// Release 2 plan, section 2 (EP-044, ADR-023, ADR-031, ADR-054): one financial position as of a
// date, per currency, built from the rules each module already has. Nothing is stored, nothing is
// converted (ADR-001), and every wallet, investment, asset, receivable and liability counts once
// (INV-D10). Values come from the records dated on or before the date: balances from the daily
// totals (ADR-037), asset valuations and ownership as of the date (ADR-029), gold prices dated on
// or before it (ADR-031), what is owed from each debt's dated timeline (ADR-048). A value that
// does not exist for the date is counted as missing, never as zero.
import type {
  Asset,
  AssetOwnership,
  AssetValuation,
  CurrencyCode,
  Debt,
  DebtSettlement,
  Holding,
  HoldingPrice,
  HoldingTrade,
  InvestmentPeriod,
  LocalDate,
  MinorAmount,
  UtcTimestamp,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import { assetAsOf, assetFigures } from './assets.ts';
import { owedTimeline } from './debts.ts';
import { holdingPosition, isOversold, priceFor, valueAtPrice } from './holdings.ts';
import type { WalletDayTotal } from './ledger/balance.ts';
import { checkedAdd, checkedSubtract } from './money.ts';

/** A wallet as the position reads it. */
export type PositionWallet = Pick<
  Wallet,
  'id' | 'type' | 'currency' | 'deletedAt' | 'investmentPeriods'
>;

export interface FinancialPositionInput {
  /** The local date the position is for (end of that day). */
  asOf: LocalDate;
  /** The first instant after `asOf` in the profile's zone, for records dated by an instant. */
  endInstant: UtcTimestamp;
  wallets: readonly PositionWallet[];
  dayTotals: readonly WalletDayTotal[];
  assets: readonly Asset[];
  valuations: readonly AssetValuation[];
  ownership: readonly AssetOwnership[];
  holdings: readonly Holding[];
  trades: readonly HoldingTrade[];
  prices: readonly HoldingPrice[];
  debts: readonly Debt[];
  settlements: readonly DebtSettlement[];
}

/** One counted item, so a screen can list what makes up a line and open it. */
export interface PositionItem {
  kind: 'wallet' | 'investmentWallet' | 'asset' | 'gold' | 'receivable' | 'payable' | 'credit';
  id: Uuid;
  amountMinor: MinorAmount;
  /** The date its value comes from (a valuation, a price, the acquisition), when it is an estimate. */
  valuedOn: LocalDate | null;
}

/** A holding or asset that is held on the date but has no value for it (never read as zero). */
export interface MissingValue {
  kind: 'gold';
  id: Uuid;
  /** `noPrice`: no price of its form, purity and currency on or before the date. `review`: the
   * stored trades sell more than is held (two devices, waiting for review, EP-043). */
  reason: 'noPrice' | 'review';
}

export interface FinancialPosition {
  currency: CurrencyCode;
  asOf: LocalDate;
  /** Non-credit wallets not tracked as an investment on the date, archived ones included. */
  walletsMinor: MinorAmount;
  /** Wallets tracked as an investment on the date (ADR-031), in their own currency. */
  investmentWalletsMinor: MinorAmount;
  /** Credit wallets in credit (above zero). */
  creditInCreditMinor: MinorAmount;
  /** Assets held on the date: your share of their value then (ADR-023). */
  assetsMinor: MinorAmount;
  /** Gold held on the date, valued at the price of that date; only valued holdings. */
  goldMinor: MinorAmount;
  /** Money owed to you on the date. */
  receivablesMinor: MinorAmount;
  /** Credit wallets below zero, as a positive amount (ADR-026). */
  creditOwedMinor: MinorAmount;
  /** Money you owe on the date, financed purchases and assets included (ADR-021, ADR-054). */
  payablesMinor: MinorAmount;
  totalAssetsMinor: MinorAmount;
  totalLiabilitiesMinor: MinorAmount;
  /** Total assets minus total liabilities: of what has a value; see `missing`. */
  netWorthMinor: MinorAmount;
  /** Held but not valued on the date: when not empty, the figures are incomplete. */
  missing: MissingValue[];
  items: PositionItem[];
}

/** Whether a wallet was tracked as an investment at the end of the date (ADR-031, Q2). */
function trackedAt(
  periods: readonly Pick<InvestmentPeriod, 'startedAt' | 'endedAt'>[] | undefined,
  endInstant: UtcTimestamp,
): boolean {
  let last: Pick<InvestmentPeriod, 'startedAt' | 'endedAt'> | null = null;
  for (const p of periods ?? []) if (p.startedAt < endInstant) last = p;
  return last !== null && (last.endedAt === null || last.endedAt >= endInstant);
}

function empty(currency: CurrencyCode, asOf: LocalDate): FinancialPosition {
  return {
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
  };
}

/**
 * The financial position on `asOf`, one entry per currency that has anything on that date,
 * sorted by currency code. Each record is read once and lands on exactly one line.
 */
export function financialPositions(input: FinancialPositionInput): FinancialPosition[] {
  const { asOf, endInstant } = input;
  const byCurrency = new Map<CurrencyCode, FinancialPosition>();
  const at = (currency: CurrencyCode): FinancialPosition => {
    let p = byCurrency.get(currency);
    if (!p) byCurrency.set(currency, (p = empty(currency, asOf)));
    return p;
  };

  // Wallets: the balance from every daily total dated on or before the date (ADR-037).
  const balances = new Map<Uuid, MinorAmount>();
  for (const t of input.dayTotals) {
    if (t.localDate > asOf) continue;
    balances.set(t.walletId, checkedAdd(balances.get(t.walletId) ?? 0, t.balanceDeltaMinor));
  }
  for (const w of input.wallets) {
    // A deleted wallet counts nowhere, as on S06 (EP-007); its entries stay in the ledger.
    if (w.deletedAt !== null || !balances.has(w.id)) continue;
    const balance = balances.get(w.id)!;
    const p = at(w.currency);
    if (w.type === 'credit') {
      if (balance < 0) {
        p.creditOwedMinor = checkedAdd(p.creditOwedMinor, -balance);
        p.items.push({ kind: 'credit', id: w.id, amountMinor: -balance, valuedOn: null });
      } else {
        p.creditInCreditMinor = checkedAdd(p.creditInCreditMinor, balance);
        p.items.push({ kind: 'wallet', id: w.id, amountMinor: balance, valuedOn: null });
      }
      continue;
    }
    if (trackedAt(w.investmentPeriods, endInstant)) {
      p.investmentWalletsMinor = checkedAdd(p.investmentWalletsMinor, balance);
      p.items.push({ kind: 'investmentWallet', id: w.id, amountMinor: balance, valuedOn: null });
    } else {
      p.walletsMinor = checkedAdd(p.walletsMinor, balance);
      p.items.push({ kind: 'wallet', id: w.id, amountMinor: balance, valuedOn: null });
    }
  }

  // Assets held at the end of the date, at your share of their value then (S23's rules, Q2).
  for (const asset of input.assets) {
    if (asset.deletedAt !== null || asset.status === 'void') continue;
    const then = assetAsOf(asset, asOf);
    if (then === null) continue;
    const f = assetFigures(then, input.valuations, input.ownership, asOf);
    if (f.state !== 'active') continue;
    const p = at(asset.currency);
    p.assetsMinor = checkedAdd(p.assetsMinor, f.shareMinor);
    p.items.push({ kind: 'asset', id: asset.id, amountMinor: f.shareMinor, valuedOn: f.valuedOn });
  }

  // Gold held at the end of the date, valued by a price of that date or earlier (ADR-031).
  for (const holding of input.holdings) {
    if (holding.deletedAt !== null || holding.status === 'void') continue;
    const trades = input.trades.filter(
      (t) => t.holdingId === holding.id && t.occurredLocalDate <= asOf,
    );
    if (trades.length === 0) continue;
    const position = holdingPosition(trades);
    if (isOversold(position)) {
      at(holding.currency).missing.push({ kind: 'gold', id: holding.id, reason: 'review' });
      continue;
    }
    if (position.heldUnits === 0n) continue;
    const price = priceFor(holding, input.prices, asOf);
    const p = at(holding.currency);
    if (price === null) {
      p.missing.push({ kind: 'gold', id: holding.id, reason: 'noPrice' });
      continue;
    }
    const value = valueAtPrice(position.heldUnits, price);
    p.goldMinor = checkedAdd(p.goldMinor, value);
    p.items.push({ kind: 'gold', id: holding.id, amountMinor: value, valuedOn: price.date });
  }

  // Debts: what was owed at the end of the date, from each debt's dated timeline.
  const byDebt = new Map<Uuid, DebtSettlement[]>();
  for (const s of input.settlements) byDebt.set(s.debtId, [...(byDebt.get(s.debtId) ?? []), s]);
  for (const debt of input.debts) {
    if (debt.deletedAt !== null || debt.status === 'void' || debt.occurredAt >= endInstant) {
      continue;
    }
    let owed = 0;
    for (const point of owedTimeline(debt, byDebt.get(debt.id) ?? [])) {
      if (point.at < endInstant) owed = point.owedMinor;
    }
    if (owed <= 0) continue;
    const p = at(debt.currency);
    if (debt.direction === 'receivable') {
      p.receivablesMinor = checkedAdd(p.receivablesMinor, owed);
      p.items.push({ kind: 'receivable', id: debt.id, amountMinor: owed, valuedOn: null });
    } else {
      p.payablesMinor = checkedAdd(p.payablesMinor, owed);
      p.items.push({ kind: 'payable', id: debt.id, amountMinor: owed, valuedOn: null });
    }
  }

  for (const p of byCurrency.values()) {
    p.totalAssetsMinor = [
      p.walletsMinor,
      p.investmentWalletsMinor,
      p.creditInCreditMinor,
      p.assetsMinor,
      p.goldMinor,
      p.receivablesMinor,
    ].reduce((sum, n) => checkedAdd(sum, n), 0);
    p.totalLiabilitiesMinor = checkedAdd(p.creditOwedMinor, p.payablesMinor);
    p.netWorthMinor = checkedSubtract(p.totalAssetsMinor, p.totalLiabilitiesMinor);
  }
  return [...byCurrency.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
}

/**
 * The trend's dates: the last day of each of the `months` months before the one holding `today`,
 * oldest first, then `today` (D3: a 12-month trend of month-end points).
 */
export function monthEndDates(today: LocalDate, months: number): LocalDate[] {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const dates: LocalDate[] = [];
  for (let back = months; back >= 1; back -= 1) {
    // Day 0 of a month is the last day of the month before it.
    const end = new Date(Date.UTC(y, m - back, 0));
    dates.push(end.toISOString().slice(0, 10));
  }
  dates.push(today);
  return dates;
}
