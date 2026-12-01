// Tags (ADR-045, EP-039). Pure: a tag's name rules and its derived id.
import type { Uuid } from '@expense-planner/contracts';
import { uuidV5 } from './uuidV5.ts';

/** Namespace of tag ids. Never change it: every stored tag id derives from it. */
const TAG_NAMESPACE = '6cc57718-ec90-4930-b5ed-56505e250721';

/** The longest tag name, in characters (contracts `TagNameSchema`). */
export const MAX_TAG_NAME = 40;

/**
 * A tag name as stored: NFC, trimmed, inner runs of white space made one space. Case is kept, so
 * the name shown is the one first typed (ADR-045).
 */
export function cleanTagName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

/**
 * The key two tag names are compared by (ADR-045): NFKC, trimmed, inner spaces collapsed, then
 * lower case. Arabic has no case, so only its compatibility forms and spacing fold.
 */
export function normalizeTagName(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

/** The same profile and the same normalized name always give the same id, on any device (D4). */
export function tagId(ownerId: Uuid, name: string): Uuid {
  return uuidV5(TAG_NAMESPACE, `${ownerId}|${normalizeTagName(name)}`);
}
