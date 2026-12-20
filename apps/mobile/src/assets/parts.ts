import type { AssetIssue } from '@expense-planner/application';
import type { AssetKind } from '@expense-planner/contracts';
import type { IconName, MessageKey } from '@expense-planner/ui';

// Routes of S33 (EP-042): the list on the More stack, an asset and its form above the tabs.
export const assetsRoute = '/more/assets' as const;
/** S23 (EP-059), a More item beside S33. */
export const assetOverviewRoute = '/more/asset-overview' as const;
export const assetRoute = (id: string) => ({ pathname: '/asset' as const, params: { id } });
export const assetEditRoute = (id?: string) => ({
  pathname: '/asset-edit' as const,
  params: id ? { id } : {},
});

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
