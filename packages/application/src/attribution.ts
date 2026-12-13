// EP-040 (ADR-028; Batch 11 D2, D4, D5, D7): who an expense is for, as `attributedTo` record links
// with a percentage or an amount share. A metadata change: it posts nothing (ADR-020). Independent
// of "With" (`withPerson`, Batch 6 D5).
import type { RecordLink, Transaction, UtcTimestamp, Uuid } from '@expense-planner/contracts';
import {
  attributionOf,
  checkAttribution,
  DomainError,
  type Attribution,
  type AttributionShare,
  type ShareInput,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

export type AttributionProblem =
  /** D5: only expenses carry "For"; not income, a transfer's fee or a refund. */
  | 'notAttributable'
  | 'notFound'
  | 'missingPerson'
  /** The shares do not add up, mix types, repeat a person or are not positive (ADR-028). */
  | 'invalid';

export class AttributionError extends Error {
  constructor(
    readonly problem: AttributionProblem,
    message: string,
    /** The domain's code for `invalid`, such as `attribution:not100`. */
    readonly code?: string,
  ) {
    super(message);
    this.name = 'AttributionError';
  }
}

const isAttribution = (l: RecordLink) =>
  l.linkType === 'attributedTo' && l.targetType === 'person' && l.sourceType === 'transaction';

/** Stable order of a set's lines on every screen and device: by creation, then person id. */
const byCreation = (a: RecordLink, b: RecordLink) =>
  a.createdAt < b.createdAt
    ? -1
    : a.createdAt > b.createdAt
      ? 1
      : a.targetId < b.targetId
        ? -1
        : a.targetId > b.targetId
          ? 1
          : 0;

const shareOf = (l: RecordLink): AttributionShare => ({
  personId: l.targetId,
  shareBp: l.shareBp,
  shareMinor: l.shareMinor,
});

/** Whether a transaction can carry "For" (D5): a posted or voided expense that is not a fee. */
export function carriesAttribution(t: Pick<Transaction, 'kind' | 'transferId'>): boolean {
  return t.kind === 'expense' && t.transferId === null;
}

/** A transaction's live shares, in their stable order. */
export async function sharesOfTransaction(
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
): Promise<AttributionShare[]> {
  const links = (await session.links.listBySource(transactionId)).filter(isAttribution);
  return links.sort(byCreation).map(shareOf);
}

/**
 * Every live attribution of the profile, by transaction, in the stable order. Read through each
 * person's links, archived people included (Batch 11, D11: history is kept).
 */
export async function loadShares(
  session: OpenProfile['session'],
): Promise<Map<Uuid, AttributionShare[]>> {
  const bySource = new Map<Uuid, RecordLink[]>();
  for (const person of await session.people.list()) {
    for (const link of await session.links.listByTarget(person.id)) {
      if (!isAttribution(link) || link.deletedAt !== null) continue;
      const list = bySource.get(link.sourceId) ?? [];
      list.push(link);
      bySource.set(link.sourceId, list);
    }
  }
  const result = new Map<Uuid, AttributionShare[]>();
  for (const [id, links] of bySource) result.set(id, links.sort(byCreation).map(shareOf));
  return result;
}

/** The view S05 and S04 show: the shares and whether they need review (D7). */
export interface TransactionAttribution {
  shares: AttributionShare[];
  attribution: Attribution;
}

export async function attributionOfTransaction(
  open: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
): Promise<TransactionAttribution | null> {
  const t = await open.session.transactions.get(transactionId);
  if (!t) return null;
  const shares = await sharesOfTransaction(open, transactionId);
  return { shares, attribution: attributionOf(t.amountMinor, shares) };
}

/**
 * Sets who an expense is for (D5). The set is checked against the transaction's amount (ADR-028);
 * an empty set clears it. Each link's id comes from what it connects, so a retry changes nothing;
 * a person whose share is unchanged keeps their link as it is. `at` dates links written by the save
 * that created the record (EP-039). Returns whether a link changed.
 */
export async function setTransactionAttribution(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
  lines: readonly ShareInput[],
  options: { at?: UtcTimestamp } = {},
): Promise<boolean> {
  const t = await session.transactions.get(transactionId);
  if (!t) throw new AttributionError('notFound', `transaction ${transactionId} not found`);
  if (!carriesAttribution(t)) {
    if (lines.length > 0) {
      throw new AttributionError('notAttributable', `${t.kind} ${t.id} carries no attribution`);
    }
    return false;
  }
  try {
    checkAttribution(t.amountMinor, lines);
  } catch (error) {
    if (error instanceof DomainError) {
      throw new AttributionError('invalid', error.message, error.message);
    }
    throw error;
  }
  const existing = (await session.links.listBySource(transactionId)).filter(isAttribution);
  const current = new Map(existing.map((l) => [l.targetId, l]));
  for (const line of lines) {
    if (current.has(line.personId)) continue;
    const person = await session.people.get(line.personId);
    if (!person || person.deletedAt !== null || person.archivedAt !== null) {
      throw new AttributionError('missingPerson', `person ${line.personId} not available`);
    }
  }
  const wanted = new Map(lines.map((l) => [l.personId, l]));
  let changed = false;
  for (const link of existing) {
    if (wanted.has(link.targetId)) continue;
    await session.links.unlink(link.id);
    changed = true;
  }
  for (const line of lines) {
    const have = current.get(line.personId);
    if (have && have.shareBp === line.shareBp && have.shareMinor === line.shareMinor) continue;
    await session.links.link(
      {
        sourceType: 'transaction',
        sourceId: transactionId,
        linkType: 'attributedTo',
        targetType: 'person',
        targetId: line.personId,
        shareBp: line.shareBp,
        shareMinor: line.shareMinor,
      },
      options,
    );
    changed = true;
  }
  if (changed) deps.events.emit(['transactions', 'people']);
  return changed;
}

/** D2: marks one person "This is me", or nobody. Moving the mark is confirmed by the screen. */
export async function markSelf(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  personId: Uuid | null,
): Promise<void> {
  // Option A (2026-12-12): the mark is the household record's, so person records keep the shape
  // older apps read and edit.
  try {
    await session.household.setSelf(personId);
  } catch (error) {
    if (codeOf(error) === 'NOT_FOUND') throw new AttributionError('notFound', String(error));
    throw error;
  }
  deps.events.emit(['people']);
}

/**
 * D2 and section 2.1: people in pickers for "For" and member budgets: the user ("Me") first, then
 * the Family group, then everyone else, each by name.
 */
export function orderForPeople<P extends { id: Uuid; name: string; groupKey: string | null }>(
  people: readonly P[],
  selfId: Uuid | null,
): P[] {
  const rank = (p: P) => (p.id === selfId ? 0 : p.groupKey === 'family' ? 1 : 2);
  return [...people].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
