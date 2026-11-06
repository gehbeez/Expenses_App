// Record links (ADR-020) and shares (ADR-028). Links never touch money.
import type { MinorAmount, RecordLink, RecordLinkInput, Uuid } from '@expense-planner/contracts';
import { DomainError } from './errors.ts';
import { checkedAdd } from './money.ts';
import { uuidV5 } from './uuidV5.ts';

/** Namespace of record link ids. Never change it: every stored link id derives from it. */
const RECORD_LINK_NAMESPACE = '6f0c8b52-3a1e-4d7f-9b26-41e5c07d2a98';

/** The same owner, source, link type and target always give the same id, on any device. */
export function recordLinkId(
  ownerId: Uuid,
  link: Pick<RecordLinkInput, 'sourceType' | 'sourceId' | 'linkType' | 'targetType' | 'targetId'>,
): Uuid {
  return uuidV5(
    RECORD_LINK_NAMESPACE,
    [ownerId, link.sourceType, link.sourceId, link.linkType, link.targetType, link.targetId].join(
      '|',
    ),
  );
}

export const FULL_SHARE_BP = 10000;

/** `unbalanced` is "needs review" (ADR-028): shares are reported, and never rescaled. */
export type ShareSetStatus = 'ok' | 'unbalanced' | 'mixed';

/**
 * Checks one set of shares: the live links that divide one figure. Percentage shares total exactly
 * 10000, amount shares sum exactly to `attributedMinor`, and a set uses one type. Links with no
 * share at all divide nothing, so such a set is fine.
 */
export function shareSetStatus(
  links: readonly Pick<RecordLink, 'shareBp' | 'shareMinor' | 'deletedAt'>[],
  attributedMinor: MinorAmount,
): ShareSetStatus {
  const live = links.filter((l) => l.deletedAt === null);
  const percentages = live.flatMap((l) => (l.shareBp === null ? [] : [l.shareBp]));
  const amounts = live.flatMap((l) => (l.shareMinor === null ? [] : [l.shareMinor]));
  if (percentages.length === 0 && amounts.length === 0) return 'ok';
  if (percentages.length !== live.length && amounts.length !== live.length) return 'mixed';
  try {
    const total = [...percentages, ...amounts].reduce(checkedAdd, 0);
    return total === (percentages.length > 0 ? FULL_SHARE_BP : attributedMinor)
      ? 'ok'
      : 'unbalanced';
  } catch (error) {
    if (error instanceof DomainError) return 'unbalanced';
    throw error;
  }
}
