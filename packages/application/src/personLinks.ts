// EP-016 (Batch 6, D5): who an income or expense was with, as a `withPerson` record link. Kept
// apart from people.ts so the S04 save can use it without an import cycle.
import type { Uuid } from '@expense-planner/contracts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

/** The person a transaction is with (D5), or null. */
export async function personOfTransaction(
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
): Promise<Uuid | null> {
  const links = await session.links.listBySource(transactionId);
  return links.find((l) => l.linkType === 'withPerson')?.targetId ?? null;
}

/**
 * Sets who a transaction is with (D5): a `withPerson` link, metadata that posts nothing
 * (ADR-020). Its id comes from what it connects, so a retry changes nothing.
 */
export async function setTransactionPerson(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
  personId: Uuid | null,
): Promise<void> {
  const links = (await session.links.listBySource(transactionId)).filter(
    (l) => l.linkType === 'withPerson',
  );
  let changed = false;
  for (const link of links) {
    if (link.targetId === personId) continue;
    await session.links.unlink(link.id);
    changed = true;
  }
  if (personId !== null && !links.some((l) => l.targetId === personId)) {
    await session.links.link({
      sourceType: 'transaction',
      sourceId: transactionId,
      linkType: 'withPerson',
      targetType: 'person',
      targetId: personId,
      shareBp: null,
      shareMinor: null,
    });
    changed = true;
  }
  if (changed) deps.events.emit(['transactions', 'people']);
}
