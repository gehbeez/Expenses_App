import type { Language } from '../locale.ts';
import { ar } from './ar.ts';
import { en, type MessageKey } from './en.ts';

export type { MessageKey } from './en.ts';

export const MESSAGES: Record<Language, Record<MessageKey, string>> = { en, ar };

/**
 * Looks up a message and fills `{name}` placeholders. Unknown placeholders stay as written.
 * Keys built from stored values (such as a wallet type a newer app wrote) may not exist, so a
 * missing key shows a neutral label instead of crashing the screen (ADR-018).
 */
export function translate(
  language: Language,
  key: MessageKey,
  params: Readonly<Record<string, string>> = {},
): string {
  const message = (MESSAGES[language] as Partial<Record<MessageKey, string>>)[key];
  return (message ?? MESSAGES[language]['common.newerValue']).replace(
    /\{(\w+)\}/g,
    (whole, name: string) => (Object.hasOwn(params, name) ? (params[name] as string) : whole),
  );
}
