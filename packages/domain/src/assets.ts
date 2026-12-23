// Asset figures (EP-042 parts 1 and 2; ADR-019, ADR-023, ADR-029). Pure and worked out on each read: nothing here
// is stored, and no figure counts as income, expense or a balance.
import type {
  Asset,
  AssetOwnership,
  AssetValuation,
  LocalDate,
  MinorAmount,
} from '@expense-planner/contracts';
import { DomainError } from './errors.ts';

/**
 * EP-042 part 2 (ADR-029, ADR-051): an asset with a part sale, or a sale with gross proceeds and
 * selling costs, is stored at this version, so an older app holds it rather than changing it.
 * Matches `ASSET_PART_SALE_SCHEMA_VERSION` in contracts (domain imports only types from there).
 */
export const ASSET_PART_SALE_SCHEMA_VERSION = 2;
/** EP-117 (ADR-054): a financed asset; matches `ASSET_FINANCED_SCHEMA_VERSION` in contracts. */
export const ASSET_FINANCED_SCHEMA_VERSION = 3;

/** 100% in basis points (ADR-023). */
export const FULL_OWNERSHIP_BP = 10_000;

/**
 * The user's share of a full value (ADR-023): value × basis points / 10,000, rounded half away
 * from zero at the currency's minor unit. Exact for any safe value (BigInt), never stored.
 */
export function attributableMinor(valueMinor: MinorAmount, basisPoints: number): MinorAmount {
  if (!Number.isSafeInteger(valueMinor) || valueMinor < 0) {
    throw new DomainError('VALIDATION_ERROR', `not a value: ${valueMinor}`);
  }
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > FULL_OWNERSHIP_BP) {
    throw new DomainError('VALIDATION_ERROR', `not a share: ${basisPoints}`);
  }
  const product = BigInt(valueMinor) * BigInt(basisPoints);
  const whole = BigInt(FULL_OWNERSHIP_BP);
  const quotient = product / whole;
  return Number(2n * (product % whole) >= whole ? quotient + 1n : quotient);
}

/** Latest first by date, then by when it was recorded, then by id, so every device agrees. */
function newestFirst<T extends { date: LocalDate; createdAt: string; id: string }>(
  a: T,
  b: T,
): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? 1 : -1;
}

/** Live rows of one asset dated on or before `date`, newest first. */
function liveOnOrBefore<
  T extends {
    assetId: string;
    date: LocalDate;
    deletedAt: string | null;
    createdAt: string;
    id: string;
  },
>(rows: readonly T[], assetId: string, date: LocalDate): T[] {
  return rows
    .filter((r) => r.assetId === assetId && r.deletedAt === null && r.date <= date)
    .sort(newestFirst);
}

/** The estimate on a date: the latest valuation on or before it, else the value when acquired (A5). */
export function assetValueOn(
  asset: Pick<Asset, 'id' | 'valueMinor' | 'occurredLocalDate'>,
  valuations: readonly AssetValuation[],
  date: LocalDate,
): { valueMinor: MinorAmount; valuedOn: LocalDate; valuation: AssetValuation | null } {
  const latest = liveOnOrBefore(valuations, asset.id, date)[0];
  return latest
    ? { valueMinor: latest.valueMinor, valuedOn: latest.date, valuation: latest }
    : { valueMinor: asset.valueMinor, valuedOn: asset.occurredLocalDate, valuation: null };
}

/** Whether an ownership row is the user's own share (no person), ADR-029. */
export function isOwnShareRow(row: Pick<AssetOwnership, 'personId'>): boolean {
  return (row.personId ?? null) === null;
}

type PartSale = NonNullable<Asset['partSales']>[number];

/** Live part sales, oldest first by date, then by when recorded, then by id (ADR-029). */
export function livePartSalesOf(asset: Pick<Asset, 'partSales'>): PartSale[] {
  return (asset.partSales ?? [])
    .filter((sale) => sale.undoneAt === null)
    .sort((a, b) =>
      a.occurredLocalDate !== b.occurredLocalDate
        ? a.occurredLocalDate < b.occurredLocalDate
          ? -1
          : 1
        : a.recordedAt !== b.recordedAt
          ? a.recordedAt < b.recordedAt
            ? -1
            : 1
          : a.id < b.id
            ? -1
            : 1,
    );
}

/**
 * The user's share over time (ADR-023, ADR-029): it starts at the share when acquired; a row of
 * the user's own sets it from its date; a part sale takes its share away from its date. Events on
 * the same date go in the order they were recorded.
 */
interface ShareStep {
  date: LocalDate;
  at: string;
  id: string;
  set?: number;
  sold?: number;
  sale?: PartSale;
}

function shareSteps(
  asset: Pick<Asset, 'id' | 'partSales'>,
  changes: readonly AssetOwnership[],
): ShareStep[] {
  const steps: ShareStep[] = [
    ...changes
      .filter((r) => r.assetId === asset.id && r.deletedAt === null && isOwnShareRow(r))
      .map((r) => ({ date: r.date, at: r.createdAt, id: r.id, set: r.basisPoints })),
    ...livePartSalesOf(asset).map((sale) => ({
      date: sale.occurredLocalDate,
      at: sale.recordedAt,
      id: sale.id,
      sold: sale.basisPointsSold,
      sale,
    })),
  ];
  return steps.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.at !== b.at
        ? a.at < b.at
          ? -1
          : 1
        : a.id < b.id
          ? -1
          : 1,
  );
}

/** The user's share on a date: rows and part sales on or before it (ADR-029). Never below 0. */
export function ownershipOn(
  asset: Pick<Asset, 'id' | 'ownershipBasisPoints' | 'partSales'>,
  changes: readonly AssetOwnership[],
  date: LocalDate,
): number {
  let share = asset.ownershipBasisPoints;
  for (const step of shareSteps(asset, changes)) {
    if (step.date > date) break;
    share = step.set ?? share - (step.sold ?? 0);
  }
  return Math.max(0, share);
}

/** Co-owners' shares on a date (ADR-029): each person's latest row on or before it; 0 ends one. */
export function coOwnersOn(
  asset: Pick<Asset, 'id'>,
  changes: readonly AssetOwnership[],
  date: LocalDate,
): Map<string, number> {
  const latest = new Map<string, AssetOwnership>();
  for (const row of liveOnOrBefore(changes, asset.id, date).reverse()) {
    if (row.personId) latest.set(row.personId, row);
  }
  const shares = new Map<string, number>();
  for (const [personId, row] of latest)
    if (row.basisPoints > 0) shares.set(personId, row.basisPoints);
  return shares;
}

export type OwnershipProblem =
  /** The user's share and the co-owners' add up to more than 100% on some date. */
  | 'overAllocated'
  /** A part sale took as much as or more than the share held then. */
  | 'soldMoreThanHeld';

/**
 * Checks the whole ownership history (ADR-029): on every date a row or sale applies from, the
 * user's share plus co-owners' is at most 100%, and each part sale leaves part of the share. Two
 * devices can each add a valid row that together break this; S33 shows it, nothing is changed.
 */
export function ownershipProblem(
  asset: Pick<Asset, 'id' | 'ownershipBasisPoints' | 'partSales' | 'occurredLocalDate'>,
  changes: readonly AssetOwnership[],
): OwnershipProblem | null {
  let share = asset.ownershipBasisPoints;
  for (const step of shareSteps(asset, changes)) {
    if (step.sold !== undefined && step.sold >= share) return 'soldMoreThanHeld';
    share = step.set ?? share - (step.sold ?? 0);
  }
  const dates = new Set<LocalDate>([asset.occurredLocalDate]);
  for (const r of changes) if (r.assetId === asset.id && r.deletedAt === null) dates.add(r.date);
  for (const sale of livePartSalesOf(asset)) dates.add(sale.occurredLocalDate);
  for (const date of dates) {
    let total = ownershipOn(asset, changes, date);
    for (const bp of coOwnersOn(asset, changes, date).values()) total += bp;
    if (total > FULL_OWNERSHIP_BP) return 'overAllocated';
  }
  return null;
}

/** The user's acquisition cost (ADR-029): known (zero included) or unknown, never assumed. */
export type CostBasis = { known: true; costMinor: MinorAmount } | { known: false };

export function costBasisOf(
  asset: Pick<Asset, 'paidMinor' | 'historicalCostMinor' | 'financing'>,
): CostBasis {
  // EP-117 (ADR-054): the down payment plus the financed principal; charges are never cost.
  if (asset.financing !== undefined) {
    return { known: true, costMinor: (asset.paidMinor ?? 0) + asset.financing.principalMinor };
  }
  if (asset.paidMinor !== null) return { known: true, costMinor: asset.paidMinor };
  const historical = asset.historicalCostMinor ?? null;
  return historical === null ? { known: false } : { known: true, costMinor: historical };
}

/** a × b / c, half away from zero, exact (BigInt); a and b at least 0, c above 0. */
function mulDiv(a: number, b: number, c: number): number {
  const product = BigInt(a) * BigInt(b);
  const divisor = BigInt(c);
  const quotient = product / divisor;
  return Number(2n * (product % divisor) >= divisor ? quotient + 1n : quotient);
}

export interface PartSaleResult {
  sale: PartSale;
  /** The share held just before, from the history. */
  heldBasisPoints: number;
  /** Cost of the part sold: remaining cost × sold ÷ held; null when the cost is unknown. */
  costRemovedMinor: MinorAmount | null;
  /** Net proceeds minus that cost; shown only, never income or expense (ADR-029). */
  gainMinor: MinorAmount | null;
}

/**
 * Part sales in order with their cost and gain (ADR-029), and the cost left. Each takes the
 * remaining cost × sold ÷ held, half away from zero; a full sale later takes all that is left.
 */
export function partSaleResults(
  asset: Pick<
    Asset,
    'id' | 'ownershipBasisPoints' | 'partSales' | 'paidMinor' | 'historicalCostMinor'
  >,
  changes: readonly AssetOwnership[],
): { results: PartSaleResult[]; remainingCostMinor: MinorAmount | null } {
  const basis = costBasisOf(asset);
  let remaining: number | null = basis.known ? basis.costMinor : null;
  let share = asset.ownershipBasisPoints;
  const results: PartSaleResult[] = [];
  for (const step of shareSteps(asset, changes)) {
    if (step.sale) {
      const held = share;
      let costRemovedMinor: number | null = null;
      if (remaining !== null && held > 0) {
        costRemovedMinor =
          step.sale.basisPointsSold >= held
            ? remaining
            : mulDiv(remaining, step.sale.basisPointsSold, held);
        remaining -= costRemovedMinor;
      }
      results.push({
        sale: step.sale,
        heldBasisPoints: held,
        costRemovedMinor,
        gainMinor: costRemovedMinor === null ? null : step.sale.proceedsMinor - costRemovedMinor,
      });
    }
    share = step.set ?? share - (step.sold ?? 0);
  }
  return { results, remainingCostMinor: remaining };
}

/** Whole months from `from` to `to`, 0 when `to` is earlier (a month ends on the same day number). */
function wholeMonths(from: LocalDate, to: LocalDate): number {
  if (to <= from) return 0;
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
}

/**
 * Straight-line depreciated value on a date (ADR-029): from the value at acquisition down to the
 * residual over the useful life, by whole months from the start date, half away from zero, never
 * below the residual. Null without depreciation. Posts nothing.
 */
export function depreciatedValueOn(
  asset: Pick<Asset, 'valueMinor' | 'depreciation'>,
  date: LocalDate,
): MinorAmount | null {
  const plan = asset.depreciation ?? null;
  if (plan === null) return null;
  const months = Math.min(wholeMonths(plan.startDate, date), plan.lifeMonths);
  const depreciable = Math.max(0, asset.valueMinor - plan.residualMinor);
  return asset.valueMinor - mulDiv(depreciable, months, plan.lifeMonths);
}

export type AssetState = 'active' | 'sold' | 'closed';

/**
 * EP-059 (S23): the asset as it stood at the end of `date`, for a past period. Null when it was
 * acquired later. A sale or closing dated later is left out, so it is still held; part sales dated
 * later are left out, so the share and the cost left are the ones of that date. Valuations and
 * ownership rows are already read on or before a date by `assetFigures`.
 */
export function assetAsOf(asset: Asset, date: LocalDate): Asset | null {
  if (asset.occurredLocalDate > date) return null;
  const disposal =
    asset.disposal !== null && asset.disposal.occurredLocalDate <= date ? asset.disposal : null;
  if (
    disposal === asset.disposal &&
    !(asset.partSales ?? []).some((s) => s.occurredLocalDate > date)
  ) {
    return asset;
  }
  return {
    ...asset,
    disposal,
    ...(asset.partSales === undefined
      ? {}
      : { partSales: asset.partSales.filter((s) => s.occurredLocalDate <= date) }),
  };
}

export function assetState(asset: Pick<Asset, 'disposal'>): AssetState {
  return asset.disposal === null ? 'active' : asset.disposal.kind;
}

export interface AssetFigures {
  state: AssetState;
  /**
   * The current valuation (an estimate): the latest manual valuation when, with depreciation, it
   * is dated on or after the depreciation start; otherwise the depreciated value; otherwise the
   * latest valuation or the value when acquired (ADR-029).
   */
  valueMinor: MinorAmount;
  valuedOn: LocalDate;
  /** Where `valueMinor` comes from. */
  valuedBy: 'valuation' | 'depreciation' | 'acquisition';
  /** The latest manual valuation on or before the date, apart from depreciation; null if none. */
  valuationMinor: MinorAmount | null;
  /** The straight-line depreciated value; null without depreciation. */
  depreciatedValueMinor: MinorAmount | null;
  /** Depreciation to date (value at acquisition minus the depreciated value); null without it. */
  depreciationMinor: MinorAmount | null;
  basisPoints: number;
  /** The user's share of the value (ADR-023). */
  shareMinor: MinorAmount;
  /** Co-owners' shares on the date, by person id (ADR-029). */
  coOwners: Map<string, number>;
  /** Cash paid when bought (A4); null when it was already owned or received. */
  paidMinor: MinorAmount | null;
  /** Known, explicitly zero or unknown acquisition cost (ADR-029). */
  costBasis: CostBasis;
  /** Cost left after part sales; null when unknown. */
  remainingCostMinor: MinorAmount | null;
  partSales: PartSaleResult[];
  /** Net cash received when sold; null otherwise. */
  proceedsMinor: MinorAmount | null;
  /**
   * The final sale or closing: net proceeds (0 when closed) minus the cost left, once sold or
   * closed and when the cost is known. Shown only: never income or expense (A3, ADR-029).
   */
  gainMinor: MinorAmount | null;
  /** Part sales' gains plus the final one; null when the cost is unknown or nothing was sold. */
  realizedGainMinor: MinorAmount | null;
  /** While held: your share of the value minus the cost left; null when unknown. An estimate. */
  unrealizedGainMinor: MinorAmount | null;
  ownershipProblem: OwnershipProblem | null;
}

/**
 * An asset's figures on `date` (today on screens). A sold or closed asset is valued on the day it
 * left, so a later valuation of something no longer held does not change it.
 */
export function assetFigures(
  asset: Asset,
  valuations: readonly AssetValuation[],
  changes: readonly AssetOwnership[],
  date: LocalDate,
): AssetFigures {
  const state = assetState(asset);
  const on =
    asset.disposal !== null && asset.disposal.occurredLocalDate < date
      ? asset.disposal.occurredLocalDate
      : date;
  const latest = liveOnOrBefore(valuations, asset.id, on)[0] ?? null;
  const depreciatedValueMinor = depreciatedValueOn(asset, on);
  let valueMinor: number;
  let valuedOn: LocalDate;
  let valuedBy: AssetFigures['valuedBy'];
  const plan = asset.depreciation ?? null;
  if (latest && (plan === null || latest.date >= plan.startDate)) {
    [valueMinor, valuedOn, valuedBy] = [latest.valueMinor, latest.date, 'valuation'];
  } else if (depreciatedValueMinor !== null) {
    [valueMinor, valuedOn, valuedBy] = [depreciatedValueMinor, on, 'depreciation'];
  } else {
    [valueMinor, valuedOn, valuedBy] = [asset.valueMinor, asset.occurredLocalDate, 'acquisition'];
  }
  // A sold asset's share is the one it was sold at; while held, the share today.
  const basisPoints =
    asset.disposal !== null
      ? ownershipOn(asset, changes, asset.disposal.occurredLocalDate)
      : ownershipOn(asset, changes, on);
  const costBasis = costBasisOf(asset);
  const { results, remainingCostMinor } = partSaleResults(asset, changes);
  const proceedsMinor = asset.disposal?.proceedsMinor ?? null;
  const gainMinor =
    asset.disposal !== null && remainingCostMinor !== null
      ? (proceedsMinor ?? 0) - remainingCostMinor
      : null;
  let realizedGainMinor: number | null = null;
  if (costBasis.known && (results.length > 0 || asset.disposal !== null)) {
    realizedGainMinor = results.reduce((sum, r) => sum + (r.gainMinor ?? 0), 0) + (gainMinor ?? 0);
  }
  const shareMinor = attributableMinor(valueMinor, basisPoints);
  return {
    state,
    valueMinor,
    valuedOn,
    valuedBy,
    valuationMinor: latest?.valueMinor ?? null,
    depreciatedValueMinor,
    depreciationMinor:
      depreciatedValueMinor === null ? null : asset.valueMinor - depreciatedValueMinor,
    basisPoints,
    shareMinor,
    coOwners: coOwnersOn(asset, changes, on),
    paidMinor: asset.paidMinor,
    costBasis,
    remainingCostMinor,
    partSales: results,
    proceedsMinor,
    gainMinor,
    realizedGainMinor,
    unrealizedGainMinor:
      asset.disposal === null && remainingCostMinor !== null
        ? shareMinor - remainingCostMinor
        : null,
    ownershipProblem: ownershipProblem(asset, changes),
  };
}

/** "37.5" for 3,750 basis points: at most two decimals, no trailing zeros, no float. */
export function formatBasisPoints(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100);
  const fraction = basisPoints % 100;
  if (fraction === 0) return String(whole);
  return `${whole}.${String(fraction).padStart(2, '0').replace(/0$/, '')}`;
}

/** Parses a typed percentage ("37.5", "100", "0.01") into basis points, or null if invalid. */
export function parsePercentBasisPoints(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const basisPoints = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return basisPoints >= 1 && basisPoints <= FULL_OWNERSHIP_BP ? basisPoints : null;
}
