// EP-045 (ADR-053): the merchant of an income or expense, as an `atMerchant` record link. Kept
// apart from merchants.ts so the S04 save can use it without an import cycle. Adding or removing
// the link is a metadata change: it posts nothing (ADR-020).
import type { RecordLink, UtcTimestamp, Uuid } from '@expense-planner/contracts';
import { carriesLabels } from './labels.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

export class MerchantLinkError extends Error {
  constructor(
    readonly problem: 'notLinkable' | 'missingMerchant' | 'notFound',
    message: string,
  ) {
    super(message);
    this.name = 'MerchantLinkError';
  }
}

export const isAtMerchant = (l: RecordLink) =>
  l.linkType === 'atMerchant' && l.targetType === 'merchant';

/** The live merchant of a transaction, or null (at most one). */
export async function merchantOfTransaction(
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
): Promise<Uuid | null> {
  const links = await session.links.listBySource(transactionId);
  return links.find(isAtMerchant)?.targetId ?? null;
}

/**
 * Sets the merchant of an income or expense (ADR-053), or clears it with null. The link's id comes
 * from what it connects, so a retry changes nothing. Returns whether a link changed.
 */
export async function setTransactionMerchant(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
  merchantId: Uuid | null,
  options: { at?: UtcTimestamp } = {},
): Promise<boolean> {
  const t = await session.transactions.get(transactionId);
  if (!t) throw new MerchantLinkError('notFound', `transaction ${transactionId} not found`);
  const links = (await session.links.listBySource(transactionId)).filter(isAtMerchant);
  if (merchantId !== null) {
    if (!carriesLabels(t)) {
      throw new MerchantLinkError('notLinkable', `${t.kind} ${t.id} has no merchant`);
    }
    if (
      !links.some((l) => l.targetId === merchantId) &&
      !(await session.merchants.get(merchantId))
    ) {
      throw new MerchantLinkError('missingMerchant', `merchant ${merchantId} not found`);
    }
  }
  let changed = false;
  for (const l of links) {
    if (l.targetId === merchantId) continue;
    await session.links.unlink(l.id);
    changed = true;
  }
  if (merchantId !== null && !links.some((l) => l.targetId === merchantId)) {
    await session.links.link(
      {
        sourceType: 'transaction',
        sourceId: transactionId,
        linkType: 'atMerchant',
        targetType: 'merchant',
        targetId: merchantId,
        shareBp: null,
        shareMinor: null,
      },
      options,
    );
    changed = true;
  }
  if (changed) deps.events.emit(['transactions', 'merchants']);
  return changed;
}

/** Whether the merchant link changed after the save that created the record (shows Edited). */
export async function merchantEdited(
  { session }: Pick<OpenProfile, 'session'>,
  t: { id: Uuid; createdAt: UtcTimestamp },
): Promise<boolean> {
  const links = await session.links.listBySource(t.id, { includeDeleted: true });
  return links.some((l) => isAtMerchant(l) && (l.version > 0 || l.createdAt !== t.createdAt));
}
