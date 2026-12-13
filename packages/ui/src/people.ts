// Batch 11 (owner, 2026-12-13): one way to show a person's name on every screen. The person
// marked "This is me" reads "Me (name)" in English and Arabic; everyone else by name.
import type { Language } from './locale.ts';
import { translate } from './messages/index.ts';

export function personDisplayName(name: string, isSelf: boolean, language: Language): string {
  return isSelf ? translate(language, 'family.me', { name }) : name;
}
