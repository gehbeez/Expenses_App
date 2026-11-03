import type { Language } from '../locale.ts';
import { ar } from './ar.ts';
import { en, type MessageKey } from './en.ts';

export type { MessageKey } from './en.ts';

export const MESSAGES: Record<Language, Record<MessageKey, string>> = { en, ar };

/** Looks up a message and fills `{name}` placeholders. Unknown placeholders stay as written. */
export function translate(
  language: Language,
  key: MessageKey,
  params: Readonly<Record<string, string>> = {},
): string {
  return MESSAGES[language][key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? (params[name] as string) : whole,
  );
}
