// Investment wallets (EP-043; ADR-023, ADR-031, owner 2026-12-21, Q1 and Q2). The wallet is the
// holding: its balance in the wallet's currency is the quantity, and its cost is tracked in a cost
// currency per tracking period. Pure and worked out on read from the wallet's live records; nothing
// is stored, no record is reclassified and no figure posts or changes a balance.
import type {
  CurrencyCode,
  InvestmentPeriod,
  LedgerEntry,
  MinorAmount,
  Uuid,
} from '@expense-planner/contracts';
import { divRound } from './holdings.ts';

/** Whether a wallet is tracked as an investment now: its last period is open (ADR-031, Q2). */
export function isTrackedInvestment(w: {
  investmentPeriods?: readonly Pick<InvestmentPeriod, 'endedAt'>[] | undefined;
}): boolean {
  const periods = w.investmentPeriods ?? [];
  return periods.length > 0 && periods[periods.length - 1]!.endedAt === null;
}

/** A wallet as the costing reads it. */
export interface CostedWallet {
  id: Uuid;
  currency: CurrencyCode;
  investmentPeriods?: readonly InvestmentPeriod[] | undefined;
}

/**
 * The net effect of one live record on one wallet's balance (balance-affecting entries only), at
 * the record's current date. A revised record counts once, at its current amount; a voided one
 * nets to zero and is left out by the caller.
 */
export interface WalletFlow {
  walletId: Uuid;
  sourceId: Uuid;
  occurredAt: string;
  deltaMinor: MinorAmount;
}

/** A live transfer, so its two sides are read as one event. */
export interface FlowTransfer {
  id: Uuid;
  sourceWalletId: Uuid;
  destinationWalletId: Uuid;
  sourceAmountMinor: MinorAmount;
  destinationAmountMinor: MinorAmount;
}

/** One tracking period's figures, in its cost currency (ADR-031). */
export interface InvestmentPeriodFigures {
  periodId: Uuid;
  startedAt: string;
  endedAt: string | null;
  costCurrency: CurrencyCode;
  /** The balance when tracking started, and whether its cost is known (Q1). */
  openingMinor: MinorAmount;
  openingCostMinor: MinorAmount | null;
  /** Quantity with a known cost (an explicit 0 included) and with unknown cost, kept apart. */
  costedMinor: MinorAmount;
  uncostedMinor: MinorAmount;
  /** Cost of the costed quantity, in the cost currency; never negative. */
  costMinor: MinorAmount;
  /** Realized gains on the known-cost part of sales, in the cost currency. */
  realizedGainMinor: MinorAmount;
  /** Some sale was partly of unknown cost, so its gain covers only the known part. */
  incompleteGains: boolean;
}

interface Running {
  period: InvestmentPeriod;
  wallet: CostedWallet;
  figures: InvestmentPeriodFigures;
}

const sortFlows = (a: { occurredAt: string; sourceId: string }, b: typeof a) =>
  a.occurredAt !== b.occurredAt
    ? a.occurredAt < b.occurredAt
      ? -1
      : 1
    : a.sourceId < b.sourceId
      ? -1
      : a.sourceId > b.sourceId
        ? 1
        : 0;

/** Removes `amount` from costed and uncosted in proportion, with cost at the average (Q1). */
function removeProportionally(
  f: InvestmentPeriodFigures,
  amount: bigint,
): { costed: bigint; uncosted: bigint; cost: bigint } {
  const costed = BigInt(f.costedMinor);
  const uncosted = BigInt(f.uncostedMinor);
  const held = costed + uncosted;
  if (held <= 0n || amount <= 0n) return { costed: 0n, uncosted: 0n, cost: 0n };
  // More out than held: all of it goes, and the rest was never tracked (no quantity below zero).
  const taken = amount >= held ? held : amount;
  const costedOut = taken === held ? costed : divRound(taken * costed, held);
  const uncostedOut = taken - costedOut;
  const cost = BigInt(f.costMinor);
  const costOut =
    costedOut === costed ? cost : costed === 0n ? 0n : divRound(cost * costedOut, costed);
  f.costedMinor = Number(costed - costedOut);
  f.uncostedMinor = Number(uncosted - uncostedOut);
  f.costMinor = Number(cost - costOut);
  return { costed: costedOut, uncosted: uncostedOut, cost: costOut };
}

/** The period of a wallet open at an instant (after its start, up to its end). */
function openPeriod(wallet: CostedWallet, at: string): InvestmentPeriod | null {
  for (const p of wallet.investmentPeriods ?? []) {
    if (at > p.startedAt && (p.endedAt === null || at <= p.endedAt)) return p;
  }
  return null;
}

/**
 * The costing of every tracked period (ADR-031 as approved on 2026-12-21):
 * - The opening balance is costed at the entered cost (an explicit 0 included), or uncosted when
 *   the cost is unknown, never read as 0.
 * - Money in by transfer from a wallet in the cost currency is a purchase: the arriving amount is
 *   costed at the leaving amount.
 * - Money out by transfer to a wallet in the cost currency is a sale: costed and uncosted leave in
 *   proportion; the gain is worked out only on the known-cost part, and a sale with an unknown part
 *   is marked incomplete.
 * - A transfer in the same currency between two wallets both tracked at that moment carries its
 *   costed quantity and cost from the source, at the source's average, so no cost or gain is made
 *   or lost. When their cost currencies differ there is no historical rate to convert the cost, so
 *   the arriving amount is uncosted (never converted at a later rate).
 * - Any other money in adds uncosted quantity; any other money out removes costed and uncosted in
 *   proportion, with cost at the average and no gain. No record changes its own classification.
 */
export function investmentCosting(input: {
  wallets: readonly CostedWallet[];
  flows: readonly WalletFlow[];
  transfers: readonly FlowTransfer[];
}): Map<Uuid, InvestmentPeriodFigures[]> {
  const wallets = new Map(input.wallets.map((w) => [w.id, w]));
  const transfers = new Map(input.transfers.map((t) => [t.id, t]));
  const result = new Map<Uuid, InvestmentPeriodFigures[]>();
  const running = new Map<Uuid, Running>();
  const tracked = input.wallets.filter((w) => (w.investmentPeriods ?? []).length > 0);
  const flows = [...input.flows].sort(sortFlows);

  for (const wallet of tracked) {
    const periods: InvestmentPeriodFigures[] = [];
    for (const period of wallet.investmentPeriods ?? []) {
      let opening = 0n;
      for (const f of flows) {
        if (f.walletId === wallet.id && f.occurredAt <= period.startedAt) {
          opening += BigInt(f.deltaMinor);
        }
      }
      const quantity = opening > 0n ? opening : 0n;
      const known = period.openingCostMinor !== null;
      periods.push({
        periodId: period.id,
        startedAt: period.startedAt,
        endedAt: period.endedAt,
        costCurrency: period.costCurrency,
        openingMinor: Number(opening),
        openingCostMinor: period.openingCostMinor,
        costedMinor: known ? Number(quantity) : 0,
        uncostedMinor: known ? 0 : Number(quantity),
        costMinor: known && quantity > 0n ? (period.openingCostMinor ?? 0) : 0,
        realizedGainMinor: 0,
        incompleteGains: false,
      });
    }
    result.set(wallet.id, periods);
  }
  const figuresOf = (walletId: Uuid, at: string): Running | null => {
    const wallet = wallets.get(walletId);
    if (!wallet) return null;
    const period = openPeriod(wallet, at);
    if (!period) return null;
    const figures = result.get(walletId)?.find((f) => f.periodId === period.id);
    if (!figures) return null;
    const key = `${walletId}:${period.id}`;
    const r = running.get(key) ?? { period, wallet, figures };
    running.set(key, r);
    return r;
  };

  const handled = new Set<string>();
  for (const flow of flows) {
    const transfer = transfers.get(flow.sourceId);
    if (transfer) {
      if (handled.has(transfer.id)) continue;
      handled.add(transfer.id);
      const source = figuresOf(transfer.sourceWalletId, flow.occurredAt);
      const destination = figuresOf(transfer.destinationWalletId, flow.occurredAt);
      const sourceWallet = wallets.get(transfer.sourceWalletId);
      const destinationWallet = wallets.get(transfer.destinationWalletId);
      let carried: { costed: bigint; uncosted: bigint; cost: bigint } | null = null;
      if (source) {
        const out = BigInt(transfer.sourceAmountMinor);
        const f = source.figures;
        if (destinationWallet?.currency === f.costCurrency) {
          // A sale into the cost currency: the gain only on the known-cost part (Q1).
          const removed = removeProportionally(f, out);
          if (removed.costed > 0n) {
            const proceeds = divRound(
              BigInt(transfer.destinationAmountMinor) * removed.costed,
              out,
            );
            f.realizedGainMinor = Number(BigInt(f.realizedGainMinor) + proceeds - removed.cost);
          }
          if (removed.costed < out) f.incompleteGains = true;
        } else {
          carried = removeProportionally(f, out);
        }
      }
      if (destination) {
        const f = destination.figures;
        const arriving = BigInt(transfer.destinationAmountMinor);
        if (
          sourceWallet?.currency === f.costCurrency &&
          sourceWallet.id !== destination.wallet.id
        ) {
          // A purchase from the cost currency: costed at what left (ADR-031).
          f.costedMinor = Number(BigInt(f.costedMinor) + arriving);
          f.costMinor = Number(BigInt(f.costMinor) + BigInt(transfer.sourceAmountMinor));
        } else if (
          source &&
          carried &&
          sourceWallet?.currency === destination.wallet.currency &&
          source.figures.costCurrency === f.costCurrency
        ) {
          // Between tracked wallets in one currency and cost currency: cost moves with it.
          const unknownPart = arriving - carried.costed > 0n ? arriving - carried.costed : 0n;
          f.costedMinor = Number(BigInt(f.costedMinor) + carried.costed);
          f.costMinor = Number(BigInt(f.costMinor) + carried.cost);
          f.uncostedMinor = Number(BigInt(f.uncostedMinor) + unknownPart);
        } else {
          f.uncostedMinor = Number(BigInt(f.uncostedMinor) + arriving);
        }
      }
      continue;
    }
    const r = figuresOf(flow.walletId, flow.occurredAt);
    if (!r) continue;
    if (flow.deltaMinor > 0) {
      r.figures.uncostedMinor = Number(BigInt(r.figures.uncostedMinor) + BigInt(flow.deltaMinor));
    } else if (flow.deltaMinor < 0) {
      removeProportionally(r.figures, BigInt(-flow.deltaMinor));
    }
  }
  return result;
}

type FlowEntry = Pick<
  LedgerEntry,
  | 'id'
  | 'walletId'
  | 'deltaMinor'
  | 'entryType'
  | 'sourceType'
  | 'sourceId'
  | 'reversesEntryId'
  | 'affectsBalance'
  | 'occurredAt'
>;

/**
 * The live flows of some wallets, from their ledger entries: every balance-affecting entry that
 * is not a reversal and has not been reversed, at its own date. A revised record counts once, at
 * its current amount and date; a voided one not at all. A wallet's own opening and adjustments
 * are flows of their own. Entries are read as they are; no record is reclassified.
 */
export function walletFlowsOf(
  entries: readonly FlowEntry[],
  walletIds: ReadonlySet<Uuid>,
): WalletFlow[] {
  const reversed = new Set<Uuid>();
  for (const e of entries) if (e.reversesEntryId !== null) reversed.add(e.reversesEntryId);
  const flows: WalletFlow[] = [];
  for (const e of entries) {
    if (!walletIds.has(e.walletId) || !e.affectsBalance) continue;
    if (e.entryType === 'REVERSAL' || reversed.has(e.id)) continue;
    flows.push({
      walletId: e.walletId,
      // A wallet's own entries share its id as their source; each is a flow of its own.
      sourceId: e.sourceType === 'wallet' ? e.id : e.sourceId,
      occurredAt: e.occurredAt,
      deltaMinor: e.deltaMinor,
    });
  }
  return flows;
}
