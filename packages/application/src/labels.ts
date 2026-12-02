// EP-039 (ADR-045): the tags and event of an income or expense, as `tagged` and `forEvent` record
// links. Kept apart from tags.ts so the S04 save can use it without an import cycle. Adding or
// removing a link is a metadata change: it posts nothing (ADR-020).
import type { RecordLink, Transaction, UtcTimestamp, Uuid } from '@expense-planner/contracts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

/** A transaction's tags, in tag id order, and its event (D5: at most one). */
export interface TransactionLabels {
  tagIds: Uuid[];
  eventId: Uuid | null;
}

export const NO_LABELS: TransactionLabels = Object.freeze({ tagIds: [], eventId: null });

export type LabelProblem =
  /** Only incomes and expenses carry tags and events; not a transfer's fee (D3). */
  'notLabelable' | 'missingTag' | 'missingEvent' | 'notFound';

export class LabelError extends Error {
  constructor(
    readonly problem: LabelProblem,
    message: string,
  ) {
    super(message);
    this.name = 'LabelError';
  }
}

const isTagLink = (l: RecordLink) => l.linkType === 'tagged' && l.targetType === 'tag';
const isEventLink = (l: RecordLink) => l.linkType === 'forEvent' && l.targetType === 'event';

/** Whether a transaction can carry tags and an event (D3): an income or expense, not a fee. */
export function carriesLabels(t: Pick<Transaction, 'kind' | 'transferId'>): boolean {
  return (t.kind === 'income' || t.kind === 'expense') && t.transferId === null;
}

/** The live tags and event of a transaction, from its links. */
export async function labelsOfTransaction(
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
): Promise<TransactionLabels> {
  const links = await session.links.listBySource(transactionId);
  return {
    tagIds: links
      .filter(isTagLink)
      .map((l) => l.targetId)
      .sort(),
    eventId: links.find(isEventLink)?.targetId ?? null,
  };
}

/**
 * Sets a transaction's tags and event (ADR-045). Each link's id comes from what it connects, so a
 * retry changes nothing; links the labels do not change are left as they are. `at` is given by
 * the save that created the record, so its links do not show it as Edited. Returns whether a
 * link changed.
 */
export async function setTransactionLabels(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
  labels: Partial<TransactionLabels>,
  options: { at?: UtcTimestamp } = {},
): Promise<boolean> {
  const t = await session.transactions.get(transactionId);
  if (!t) throw new LabelError('notFound', `transaction ${transactionId} not found`);
  const wanted = {
    tagIds: labels.tagIds === undefined ? undefined : [...new Set(labels.tagIds)],
    eventId: labels.eventId,
  };
  const asking = (wanted.tagIds?.length ?? 0) > 0 || (wanted.eventId ?? null) !== null;
  if (!carriesLabels(t)) {
    if (asking) throw new LabelError('notLabelable', `${t.kind} ${t.id} carries no labels`);
    return false;
  }
  for (const id of wanted.tagIds ?? []) {
    if (!(await session.tags.get(id))) throw new LabelError('missingTag', `tag ${id} not found`);
  }
  if (wanted.eventId && !(await session.events.get(wanted.eventId))) {
    throw new LabelError('missingEvent', `event ${wanted.eventId} not found`);
  }
  const links = await session.links.listBySource(transactionId);
  const link = (linkType: 'tagged' | 'forEvent', targetType: 'tag' | 'event', targetId: Uuid) =>
    session.links.link(
      {
        sourceType: 'transaction',
        sourceId: transactionId,
        linkType,
        targetType,
        targetId,
        shareBp: null,
        shareMinor: null,
      },
      options,
    );
  let changed = false;
  if (wanted.tagIds !== undefined) {
    const keep = new Set(wanted.tagIds);
    for (const l of links.filter(isTagLink)) {
      if (keep.has(l.targetId)) continue;
      await session.links.unlink(l.id);
      changed = true;
    }
    const have = new Set(links.filter(isTagLink).map((l) => l.targetId));
    for (const id of wanted.tagIds) {
      if (have.has(id)) continue;
      await link('tagged', 'tag', id);
      changed = true;
    }
  }
  if (wanted.eventId !== undefined) {
    for (const l of links.filter(isEventLink)) {
      if (l.targetId === wanted.eventId) continue;
      await session.links.unlink(l.id);
      changed = true;
    }
    if (
      wanted.eventId !== null &&
      !links.some((l) => isEventLink(l) && l.targetId === wanted.eventId)
    ) {
      await link('forEvent', 'event', wanted.eventId);
      changed = true;
    }
  }
  if (changed) deps.events.emit(['transactions', 'tags', 'events']);
  return changed;
}

/**
 * Whether a tag or event link changed after the save that created the transaction (ADR-045:
 * the record then shows Edited). Links saved with the record carry its creation time; a later
 * link does not, and a removed one has a tombstone with a higher version.
 */
export async function labelsEdited(
  { session }: Pick<OpenProfile, 'session'>,
  t: Pick<Transaction, 'id' | 'createdAt'>,
): Promise<boolean> {
  const links = await session.links.listBySource(t.id, { includeDeleted: true });
  return links.some(
    (l) => (isTagLink(l) || isEventLink(l)) && (l.version > 0 || l.createdAt !== t.createdAt),
  );
}
