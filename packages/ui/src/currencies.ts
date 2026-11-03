// Currency choices for pickers (S01 base currency, later S07 and S16). Codes come from the
// ISO 4217 table in contracts; names are bundled data, because Hermes has no
// Intl.DisplayNames (found on Android in EP-008).
import { CURRENCY_CODES, type CurrencyCode } from '@expense-planner/contracts';
import { CURRENCY_NAMES } from './currencyNames.ts';
import type { Language } from './locale.ts';

export interface CurrencyOption {
  code: CurrencyCode;
  /** Name in the interface language. */
  name: string;
}

/** SAR is the default (blueprint §18); it and nearby currencies are listed first. */
export const PREFERRED_CURRENCIES: readonly CurrencyCode[] = [
  'SAR',
  'AED',
  'KWD',
  'QAR',
  'BHD',
  'OMR',
  'EGP',
  'JOD',
  'USD',
  'EUR',
  'GBP',
];

export function currencyOptions(language: Language): CurrencyOption[] {
  const index = language === 'ar' ? 1 : 0;
  const rest = CURRENCY_CODES.filter((c) => !PREFERRED_CURRENCIES.includes(c)).sort();
  return [...PREFERRED_CURRENCIES, ...rest].map((code) => ({
    code,
    name: CURRENCY_NAMES[code][index],
  }));
}

const fold = (text: string) => text.normalize('NFKC').toLocaleLowerCase('en').trim();

/** Options whose code or name contains the query; all options for an empty query. */
export function filterCurrencies(
  options: readonly CurrencyOption[],
  query: string,
): CurrencyOption[] {
  const q = fold(query);
  if (q === '') return [...options];
  return options.filter((o) => fold(o.code).includes(q) || fold(o.name).includes(q));
}

/** Most matches a picker shows at once; typing narrows the list further. */
export const MAX_SHOWN_CURRENCIES = 40;

/**
 * What a currency picker lists: the preferred currencies before anything is typed (a short
 * list keeps the rest of the form on screen), otherwise the matches.
 */
export function pickerCurrencies(
  options: readonly CurrencyOption[],
  query: string,
): CurrencyOption[] {
  if (query.trim() === '') return options.slice(0, PREFERRED_CURRENCIES.length);
  return filterCurrencies(options, query).slice(0, MAX_SHOWN_CURRENCIES);
}
