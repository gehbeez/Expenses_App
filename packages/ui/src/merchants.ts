// EP-045 (ADR-053): how S31, S32, S18 and S05 show units, unit prices and ratings, the same on
// web and Android. Prices are never converted: each comes with its own currency and unit.
import type { Money } from '@expense-planner/contracts';
import { formatAmount, toIsolatedText } from './amount.ts';
import type { Language } from './locale.ts';
import { translate, type MessageKey } from './messages/index.ts';

const KNOWN: Record<string, MessageKey> = {
  piece: 'unit.piece',
  kg: 'unit.kg',
  g: 'unit.g',
  l: 'unit.l',
  ml: 'unit.ml',
};

/** A unit's label: the known ones translated, any other as typed. */
export function unitLabel(unit: string, language: Language): string {
  const key = KNOWN[unit.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')];
  return key ? translate(language, key) : unit;
}

/** "12.50 SAR per kg", or "12.50 SAR each" when the purchase named no unit. */
export function unitPriceText(price: Money, unit: string | null, language: Language): string {
  const amount = toIsolatedText(formatAmount(price, language));
  return unit === null || unit === ''
    ? translate(language, 'product.each', { amount })
    : translate(language, 'product.perUnit', { amount, unit: unitLabel(unit, language) });
}

/** A rating of 1 to 5 as stars, for display beside its spoken text ("Rated 4 of 5"). */
export function ratingStars(rating: number): string {
  const n = Math.max(0, Math.min(5, Math.round(rating)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}
