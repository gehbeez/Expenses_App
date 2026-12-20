import type { AssetIssue } from '@expense-planner/application';
import type { AssetKind } from '@expense-planner/contracts';
import type { IconName, MessageKey } from '@expense-planner/ui';
import { screenHref } from '../navigation/screenParams.ts';

// Addresses of S33 (EP-042): the list is a More item; a record and its form use the fragment
// (ADR-046).
export const assetsHref = '/more/assets/';
/** S23 (EP-059), a More item beside S33. */
export const assetOverviewHref = '/more/asset-overview/';
export const assetHref = (id: string) => screenHref('assetDetail', { id });
export const assetEditHref = (id?: string) => screenHref('assetEdit', id ? { id } : {});

const GENERIC: Partial<Record<AssetIssue, MessageKey>> = {
  upgradeRequired: 'error.upgradeRequired',
  generic: 'asset.error.generic',
};

export const assetMessageOf = (issue: AssetIssue): MessageKey =>
  GENERIC[issue] ?? (`asset.error.${issue}` as MessageKey);

/** The fields of the asset form; any other problem shows next to Save. */
export const ASSET_FIELDS: readonly AssetIssue[] = [
  'name',
  'currency',
  'value',
  'ownership',
  'date',
  'note',
  'wallet',
  'paid',
  'totalCost',
  'historicalCost',
  'depreciationStart',
  'lifeYears',
  'residual',
];

export const ASSET_KIND_ICONS: Record<AssetKind, IconName> = {
  vehicle: 'car',
  property: 'house',
  land: 'landPlot',
  other: 'package',
};
