// EP-041 (ADR-032): a card's label on web and Android: its name, network and last four digits.
import type { PaymentCard } from '@expense-planner/contracts';
import type { Language } from './locale.ts';
import { translate, type MessageKey } from './messages/index.ts';

export function cardLabel(
  card: Pick<PaymentCard, 'nickname' | 'network' | 'last4'>,
  language: Language,
): string {
  const network = translate(language, `card.network.${card.network}` as MessageKey);
  return card.last4
    ? `${card.nickname} · ${network} ·•${card.last4}`
    : `${card.nickname} · ${network}`;
}
