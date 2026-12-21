import type {
  CurrencyCode,
  LedgerEntry,
  LocalDate,
  MinorAmount,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import { isTrackedInvestment } from './investments.ts';
import { checkedAdd } from './money.ts';
import type { Period } from './dashboard.ts';
import type { WalletDayTotal } from './ledger/balance.ts';

// EP-049: the shared analytics core (ADR-024, docs/architecture/dashboard-architecture.md §4
// and §8). Pure and deterministic: every dashboard, on every platform, uses these terms.

/** The cash-flow class of a ledger entry (§8). Every entry has exactly one (INV-D1). */
export type CashFlowClass =
  | 'operating'
  | 'transfer'
  | 'capitalAsset'
  | 'capitalInvestment'
  | 'capitalDebt'
  | 'opening'
  | 'adjustment'
  | 'other';

export const CASH_FLOW_CLASSES: readonly CashFlowClass[] = [
  'operating',
  'transfer',
  'capitalAsset',
  'capitalInvestment',
  'capitalDebt',
  'opening',
  'adjustment',
  'other',
];

/** The fields of an entry its class depends on; stored entries may come from a newer app. */
export interface ClassifiableEntry {
  entryType: string;
  sourceType: string;
  adjustmentKind?: string | undefined;
}

const MOVEMENT_CLASSES: Readonly<Record<string, CashFlowClass>> = {
  ASSET_BUY: 'capitalAsset',
  ASSET_SELL: 'capitalAsset',
  HOLDING_BUY: 'capitalInvestment',
  HOLDING_SELL: 'capitalInvestment',
  DEBT_LEND: 'capitalDebt',
  DEBT_BORROW: 'capitalDebt',
  DEBT_REPAYMENT_IN: 'capitalDebt',
  DEBT_REPAYMENT_OUT: 'capitalDebt',
};

/**
 * The class of one entry. A reversal takes the class of the entry it reverses, so pass that
 * entry as `reversed`; a movement reversal without it falls back to its source's own rule.
 * Unknown entry or source types (ADR-018) are `other`, never guessed.
 */
export function cashFlowClassOf(
  entry: ClassifiableEntry,
  reversed?: ClassifiableEntry | null,
): CashFlowClass {
  const typed = entry.entryType === 'REVERSAL' && reversed ? reversed : entry;
  switch (entry.sourceType) {
    case 'transaction':
    case 'refund':
      // Transfer fees are transactions (ADR-003), refunds are operating (ADR-025).
      return 'operating';
    case 'transfer':
      return 'transfer';
    case 'movement':
      return MOVEMENT_CLASSES[typed.entryType] ?? 'other';
    case 'wallet':
      if (typed.entryType === 'OPENING') return 'opening';
      if (typed.entryType === 'ADJUSTMENT') {
        return typed.adjustmentKind === 'openingCorrection' ? 'opening' : 'adjustment';
      }
      return 'other';
    default:
      return 'other';
  }
}

export interface CashFlowView {
  currency: CurrencyCode;
  openingMinor: MinorAmount;
  closingMinor: MinorAmount;
  classes: Record<CashFlowClass, MinorAmount>;
}

function zeroClasses(): Record<CashFlowClass, MinorAmount> {
  return Object.fromEntries(CASH_FLOW_CLASSES.map((c) => [c, 0])) as Record<
    CashFlowClass,
    MinorAmount
  >;
}

/**
 * Cash flow of the given wallets in one currency over a period of local dates. Only
 * balance-affecting entries count. The classes sum to closing minus opening (INV-D2).
 */
export function cashFlow(input: {
  entries: readonly LedgerEntry[];
  walletIds: ReadonlySet<Uuid>;
  currency: CurrencyCode;
  period: Period;
}): CashFlowView {
  const byId = new Map(input.entries.map((e) => [e.id, e]));
  const classes = zeroClasses();
  let openingMinor = 0;
  let closingMinor = 0;
  for (const entry of input.entries) {
    if (!entry.affectsBalance || entry.currency !== input.currency) continue;
    if (!input.walletIds.has(entry.walletId)) continue;
    const date = entry.occurredLocalDate;
    if (date > input.period.to) continue;
    closingMinor = checkedAdd(closingMinor, entry.deltaMinor);
    if (date < input.period.from) {
      openingMinor = checkedAdd(openingMinor, entry.deltaMinor);
      continue;
    }
    const reversed = entry.reversesEntryId ? byId.get(entry.reversesEntryId) : null;
    const flow = cashFlowClassOf(entry, reversed);
    classes[flow] = checkedAdd(classes[flow], entry.deltaMinor);
  }
  return { currency: input.currency, openingMinor, closingMinor, classes };
}

export interface OperatingSavings {
  /** Operating income minus operating expenses (net of refunds, ADR-025). */
  netMinor: MinorAmount;
  /** Savings ÷ income in basis points, rounded half away from zero; null without income. */
  rateBp: number | null;
}

/** Operating savings, the primary savings metric (ADR-024). */
export function operatingSavings(incomeMinor: MinorAmount, expenseMinor: MinorAmount) {
  const netMinor = incomeMinor - expenseMinor;
  if (!Number.isSafeInteger(netMinor)) throw new RangeError('operating savings out of range');
  if (incomeMinor <= 0) return { netMinor, rateBp: null } satisfies OperatingSavings;
  const n = BigInt(netMinor) * 10_000n;
  const d = BigInt(incomeMinor);
  const q = n / d;
  const r = n % d;
  const rounded = 2n * (r < 0n ? -r : r) >= d ? q + (n < 0n ? -1n : 1n) : q;
  return { netMinor, rateBp: Number(rounded) } satisfies OperatingSavings;
}

/** The wallet classification fields of ADR-026; absent means false. */
type ClassifiedWallet = Pick<
  Wallet,
  | 'id'
  | 'currency'
  | 'type'
  | 'archivedAt'
  | 'deletedAt'
  | 'includeInAvailableCash'
  | 'isRestricted'
  | 'investmentPeriods'
>;

export interface WalletHoldings {
  currency: CurrencyCode;
  /**
   * Active cash and bank wallets, and active `other` wallets marked as available cash, not
   * restricted and not tracked as an investment (ADR-031). Never credit, archived or deleted
   * wallets (§8, INV-D18).
   */
  availableCashMinor: MinorAmount;
  /** Active and archived wallets except credit and deleted ones (§8). */
  holdingsMinor: MinorAmount;
  /** Of the holdings, the restricted wallets' balances; null when none is restricted. */
  restrictedMinor: MinorAmount | null;
  /** EP-043: of the holdings, investment wallets' balances (ADR-031); null when none is tracked. */
  investmentMinor: MinorAmount | null;
  /** Signed sum of credit wallet balances, so holdings plus this equal the S06 total. */
  creditBalanceMinor: MinorAmount;
  /** What is owed on credit: credit wallets below zero, as a positive amount (ADR-026). */
  creditOwedMinor: MinorAmount;
  /** Whether any credit wallet exists in this currency. */
  hasCredit: boolean;
}

/**
 * Available cash, total wallet holdings and credit liabilities in one currency, from the
 * daily totals (ADR-037), as S06 computes balances. Deleted wallets count nowhere.
 */
export function walletHoldings(
  wallets: readonly ClassifiedWallet[],
  dayTotals: readonly WalletDayTotal[],
  currency: CurrencyCode,
): WalletHoldings {
  const balances = new Map<Uuid, MinorAmount>();
  for (const t of dayTotals) {
    balances.set(t.walletId, checkedAdd(balances.get(t.walletId) ?? 0, t.balanceDeltaMinor));
  }
  const view: WalletHoldings = {
    currency,
    availableCashMinor: 0,
    holdingsMinor: 0,
    restrictedMinor: null,
    investmentMinor: null,
    creditBalanceMinor: 0,
    creditOwedMinor: 0,
    hasCredit: false,
  };
  for (const w of wallets) {
    if (w.deletedAt !== null || w.currency !== currency) continue;
    const balance = balances.get(w.id) ?? 0;
    if (w.type === 'credit') {
      // Credit wallets ignore the classification fields (ADR-026).
      view.hasCredit = true;
      view.creditBalanceMinor = checkedAdd(view.creditBalanceMinor, balance);
      if (balance < 0) view.creditOwedMinor = checkedAdd(view.creditOwedMinor, -balance);
      continue;
    }
    view.holdingsMinor = checkedAdd(view.holdingsMinor, balance);
    const restricted = w.isRestricted === true;
    if (restricted) view.restrictedMinor = checkedAdd(view.restrictedMinor ?? 0, balance);
    // ADR-031: an investment wallet is a position, counted once in the holdings, never as cash.
    const investment = isTrackedInvestment(w);
    if (investment) view.investmentMinor = checkedAdd(view.investmentMinor ?? 0, balance);
    const accessible = w.type === 'cash' || w.type === 'bank' || w.includeInAvailableCash === true;
    if (w.archivedAt === null && accessible && !restricted && !investment) {
      view.availableCashMinor = checkedAdd(view.availableCashMinor, balance);
    }
  }
  return view;
}

/** A stored record as a report sees it; a newer app may have written it (ADR-018). */
export interface ReadableRecord {
  schemaVersion: number;
  occurredLocalDate: LocalDate;
  deletedAt: string | null;
  kind?: string;
}

/**
 * How many records in the period a report cannot fully read (ADR-022, ADR-024, INV-D17):
 * a newer `schemaVersion` than this app knows for the table, or a transaction kind it does
 * not know. Reports leave them out, so a count above zero means "may be incomplete".
 */
export function unreadableRecordCount(
  records: readonly ReadableRecord[],
  knownSchemaVersion: number,
  period: Period,
  knownKinds?: ReadonlySet<string>,
): number {
  let count = 0;
  for (const r of records) {
    if (r.deletedAt !== null) continue;
    if (r.occurredLocalDate < period.from || r.occurredLocalDate > period.to) continue;
    const unknownKind = knownKinds !== undefined && !knownKinds.has(r.kind ?? '');
    if (r.schemaVersion > knownSchemaVersion || unknownKind) count += 1;
  }
  return count;
}
