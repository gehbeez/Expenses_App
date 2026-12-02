// Tag use cases (ADR-045, EP-039): S30 and the S04 tag field. Nothing here posts or changes a
// transaction; a tag reaches a transaction only through a `tagged` record link.
import type { Tag, Uuid } from '@expense-planner/contracts';
import { cleanTagName } from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';

const CHANGED = ['tags', 'transactions'] as const;

export type TagIssue =
  /** Empty, or longer than 40 characters. */
  | 'name'
  /** A rename onto a name another tag has (ADR-045). */
  | 'nameInUse'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class TagError extends Error {
  constructor(
    readonly issue: TagIssue,
    message: string,
  ) {
    super(message);
    this.name = 'TagError';
  }
}

/** What a screen shows for an error from a tag use case. */
export function tagIssueOf(error: unknown): TagIssue {
  if (error instanceof TagError) return error.issue;
  if (typeof error !== 'object' || error === null) return 'generic';
  // A repository's TagNameInUseError; application does not import data-access (ADR-014).
  if ('existingId' in error) return 'nameInUse';
  const code = 'code' in error ? error.code : null;
  if (code === 'VALIDATION_ERROR') return 'name';
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

/** Whether a typed tag name can be saved (1 to 40 characters once cleaned). */
export function tagNameProblem(name: string): 'name' | null {
  const clean = cleanTagName(name);
  return clean.length === 0 || clean.length > 40 ? 'name' : null;
}

/** One S30 row: a tag and how many posted incomes and expenses carry it. */
export interface TagRow {
  tag: Tag;
  transactionCount: number;
}

/** S30: every tag, by name, with its use. */
export async function tagList({ session }: OpenProfile): Promise<TagRow[]> {
  const tags = await session.tags.list();
  const rows: TagRow[] = [];
  for (const tag of tags) {
    const links = await session.links.listByTarget(tag.id);
    let transactionCount = 0;
    for (const l of links) {
      if (l.linkType !== 'tagged' || l.sourceType !== 'transaction') continue;
      const t = await session.transactions.get(l.sourceId);
      if (t?.status === 'posted') transactionCount += 1;
    }
    rows.push({ tag, transactionCount });
  }
  return rows;
}

/** The tag with this name, made if there is none (D4); a name in use gives that tag. */
export async function createTag(deps: AppDeps, { session }: OpenProfile, name: string) {
  if (tagNameProblem(name)) throw new TagError('name', 'a tag name has 1 to 40 characters');
  const tag = await session.tags.create(name);
  deps.events.emit(CHANGED);
  return tag;
}

export async function renameTag(
  deps: AppDeps,
  { session }: OpenProfile,
  id: Uuid,
  name: string,
  version: number,
): Promise<Tag> {
  if (tagNameProblem(name)) throw new TagError('name', 'a tag name has 1 to 40 characters');
  const tag = await session.tags.rename(id, name, version);
  deps.events.emit(CHANGED);
  return tag;
}

/** Deletes a tag and removes it from every transaction; no transaction otherwise changes. */
export async function deleteTag(
  deps: AppDeps,
  { session }: OpenProfile,
  id: Uuid,
  version: number,
): Promise<void> {
  await session.tags.delete(id, version);
  deps.events.emit(CHANGED);
}
