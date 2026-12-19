// Asset figures (EP-042 part 1; ADR-019, ADR-023). Pure and worked out on each read: nothing here
// is stored, and no figure counts as income, expense or a balance.
import type {
  Asset,
  AssetOwnership,
  AssetValuation,
  LocalDate,
  MinorAmount,
} from '@expense-planner/contracts';
import { DomainError } from './errors.ts';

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
  if (!Number.isInteger(basisPoints) || basisPoints < 1 || basisPoints > FULL_OWNERSHIP_BP) {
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

/** The user's share on a date: the latest change on or before it, else the share when acquired. */
export function ownershipOn(
  asset: Pick<Asset, 'id' | 'ownershipBasisPoints'>,
  changes: readonly AssetOwnership[],
  date: LocalDate,
): number {
  return liveOnOrBefore(changes, asset.id, date)[0]?.basisPoints ?? asset.ownershipBasisPoints;
}

export type AssetState = 'active' | 'sold' | 'closed';

export function assetState(asset: Pick<Asset, 'disposal'>): AssetState {
  return asset.disposal === null ? 'active' : asset.disposal.kind;
}

export interface AssetFigures {
  state: AssetState;
  /** The full value: latest valuation up to `date`, else the value when acquired. An estimate. */
  valueMinor: MinorAmount;
  valuedOn: LocalDate;
  basisPoints: number;
  /** The user's share of the value (ADR-023). */
  shareMinor: MinorAmount;
  /** Cash paid when bought (A4); null when it was already owned or received. */
  paidMinor: MinorAmount | null;
  /** Cash received when sold; null otherwise. */
  proceedsMinor: MinorAmount | null;
  /**
   * Proceeds (0 when closed) minus what was paid, once sold or closed, and only when it was bought
   * with cash. Shown only: never income or expense (A3).
   */
  gainMinor: MinorAmount | null;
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
  const { valueMinor, valuedOn } = assetValueOn(asset, valuations, on);
  const basisPoints = ownershipOn(asset, changes, on);
  const proceedsMinor = asset.disposal?.proceedsMinor ?? null;
  const gainMinor =
    asset.disposal !== null && asset.paidMinor !== null
      ? (proceedsMinor ?? 0) - asset.paidMinor
      : null;
  return {
    state,
    valueMinor,
    valuedOn,
    basisPoints,
    shareMinor: attributableMinor(valueMinor, basisPoints),
    paidMinor: asset.paidMinor,
    proceedsMinor,
    gainMinor,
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
