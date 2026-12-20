// EP-042 (A7, ADR-020): the asset an income or expense is for (insurance, maintenance, rent), as a
// `forAsset` record link. Kept apart from assets.ts so the S04 save can use it without an import
// cycle. Adding or removing the link is a metadata change: it posts nothing.
import type { RecordLink, UtcTimestamp, Uuid } from '@expense-planner/contracts';
import { carriesLabels } from './labels.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

export class AssetLinkError extends Error {
  constructor(
    readonly problem: 'notLinkable' | 'missingAsset' | 'notFound',
    message: string,
  ) {
    super(message);
    this.name = 'AssetLinkError';
  }
}

export const isForAsset = (l: RecordLink) => l.linkType === 'forAsset' && l.targetType === 'asset';

/** The live asset link of a transaction, or null (at most one). */
export async function assetOfTransaction(
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
): Promise<Uuid | null> {
  const links = await session.links.listBySource(transactionId);
  return links.find(isForAsset)?.targetId ?? null;
}

/**
 * Sets the asset of an income or expense, or clears it with null. The link's id comes from what it
 * connects, so a retry changes nothing. Only an asset that is not deleted can be chosen; a sold or
 * closed one still can, as costs may come after a sale. Returns whether a link changed.
 */
export async function setTransactionAsset(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
  assetId: Uuid | null,
  options: { at?: UtcTimestamp } = {},
): Promise<boolean> {
  const t = await session.transactions.get(transactionId);
  if (!t) throw new AssetLinkError('notFound', `transaction ${transactionId} not found`);
  const links = (await session.links.listBySource(transactionId)).filter(isForAsset);
  if (assetId !== null) {
    if (!carriesLabels(t)) {
      throw new AssetLinkError('notLinkable', `${t.kind} ${t.id} has no asset`);
    }
    if (!links.some((l) => l.targetId === assetId)) {
      const asset = await session.assets.get(assetId);
      if (!asset || asset.status === 'void' || asset.deletedAt !== null) {
        throw new AssetLinkError('missingAsset', `asset ${assetId} not found`);
      }
    }
  }
  let changed = false;
  for (const l of links) {
    if (l.targetId === assetId) continue;
    await session.links.unlink(l.id);
    changed = true;
  }
  if (assetId !== null && !links.some((l) => l.targetId === assetId)) {
    await session.links.link(
      {
        sourceType: 'transaction',
        sourceId: transactionId,
        linkType: 'forAsset',
        targetType: 'asset',
        targetId: assetId,
        shareBp: null,
        shareMinor: null,
      },
      options,
    );
    changed = true;
  }
  if (changed) deps.events.emit(['transactions', 'assets']);
  return changed;
}

/** Whether the asset link changed after the save that created the record (shows Edited). */
export async function assetEdited(
  { session }: Pick<OpenProfile, 'session'>,
  t: { id: Uuid; createdAt: UtcTimestamp },
): Promise<boolean> {
  const links = await session.links.listBySource(t.id, { includeDeleted: true });
  return links.some((l) => isForAsset(l) && (l.version > 0 || l.createdAt !== t.createdAt));
}

/** The asset a recurring rule names (ADR-029), or null. */
export async function assetOfRule(
  { session }: Pick<OpenProfile, 'session'>,
  ruleId: Uuid,
): Promise<Uuid | null> {
  const links = await session.links.listBySource(ruleId);
  return (
    links.find((l) => l.linkType === 'forAsset' && l.sourceType === 'recurringRule')?.targetId ??
    null
  );
}

/**
 * Sets or clears the asset of a recurring rule. It posts nothing and changes no transaction
 * already generated; later ones are linked to it. The link's id comes from what it connects.
 */
export async function setRuleAsset(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  ruleId: Uuid,
  assetId: Uuid | null,
): Promise<boolean> {
  const links = (await session.links.listBySource(ruleId)).filter(
    (l) => l.linkType === 'forAsset' && l.sourceType === 'recurringRule',
  );
  if (assetId !== null && !links.some((l) => l.targetId === assetId)) {
    const asset = await session.assets.get(assetId);
    if (!asset || asset.status === 'void' || asset.deletedAt !== null) {
      throw new AssetLinkError('missingAsset', `asset ${assetId} not found`);
    }
  }
  let changed = false;
  for (const l of links) {
    if (l.targetId === assetId) continue;
    await session.links.unlink(l.id);
    changed = true;
  }
  if (assetId !== null && !links.some((l) => l.targetId === assetId)) {
    await session.links.link({
      sourceType: 'recurringRule',
      sourceId: ruleId,
      linkType: 'forAsset',
      targetType: 'asset',
      targetId: assetId,
      shareBp: null,
      shareMinor: null,
    });
    changed = true;
  }
  if (changed) deps.events.emit(['recurring', 'assets']);
  return changed;
}
