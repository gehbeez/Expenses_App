// Currency choices for pickers (S01 base currency, later S07 and S16). Codes come from the
// ISO 4217 table in contracts; names come from Intl.DisplayNames where the engine has it.
import { CURRENCY_CODES, type CurrencyCode } from '@expense-planner/contracts';
import { intlLocaleOf, type Language } from './locale.ts';

export interface CurrencyOption {
  code: CurrencyCode;
  /** Localised name, or the code itself when the engine cannot name it. */
  name: string;
}

/** SAR is the default (blueprint §18); it and nearby currencies are listed first. */
const PREFERRED: readonly CurrencyCode[] = [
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

function namer(language: Language): (code: CurrencyCode) => string {
  try {
    const names = new Intl.DisplayNames([intlLocaleOf(language)], { type: 'currency' });
    return (code) => names.of(code) ?? code;
  } catch {
    return (code) => code;
  }
}

export function currencyOptions(language: Language): CurrencyOption[] {
  const name = namer(language);
  const rest = CURRENCY_CODES.filter((c) => !PREFERRED.includes(c)).sort();
  return [...PREFERRED, ...rest].map((code) => ({ code, name: name(code) }));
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
