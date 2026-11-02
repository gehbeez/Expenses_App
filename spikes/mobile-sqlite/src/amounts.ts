// EP-003a spike only: the three web strategies from spikes/rtl-amounts, rebuilt with
// Unicode isolate characters because React Native Text has no <bdi>.

export type Strategy = 'naive' | 'isolated' | 'parts';

export interface AmountRow {
  id: string;
  label: string;
  text: string;
}

const LRI = String.fromCharCode(0x2066);
const RLI = String.fromCharCode(0x2067);
const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);
const BIDI_MARKS = new Set([0x061c, 0x200e, 0x200f].map((code) => String.fromCharCode(code)));
const NUMBER_PARTS = new Set(['integer', 'group', 'decimal', 'fraction']);

function isRtl(locale: string): boolean {
  return locale.startsWith('ar');
}

function format(locale: string, currency: string): Intl.NumberFormat {
  return new Intl.NumberFormat(locale, { style: 'currency', currency });
}

/** Number (plus minus sign with Western digits) and currency each isolated, as on the web. */
function parts(locale: string, currency: string, amount: number): string {
  const formatter = format(locale, currency);
  if (typeof formatter.formatToParts !== 'function') return 'formatToParts missing';
  const minusJoinsNumber =
    new Intl.NumberFormat(locale).resolvedOptions().numberingSystem === 'latn';
  let out = '';
  let inNumber = false;
  for (const part of formatter.formatToParts(amount)) {
    const value = [...part.value].filter((ch) => !BIDI_MARKS.has(ch)).join('');
    if (value === '') continue;
    const joins = NUMBER_PARTS.has(part.type) || (part.type === 'minusSign' && minusJoinsNumber);
    if (joins) {
      if (!inNumber) out += LRI;
      inNumber = true;
      out += value;
      continue;
    }
    if (inNumber) out += PDI;
    inNumber = false;
    out += part.type === 'currency' || part.type === 'minusSign' ? `${FSI}${value}${PDI}` : value;
  }
  if (inNumber) out += PDI;
  return `${isRtl(locale) ? RLI : LRI}${out}${PDI}`;
}

export function amountText(
  strategy: Strategy,
  locale: string,
  currency: string,
  amount: number,
): string {
  const text = format(locale, currency).format(amount);
  if (strategy === 'naive') return text;
  if (strategy === 'isolated') return `${isRtl(locale) ? RLI : LRI}${text}${PDI}`;
  return parts(locale, currency, amount);
}

/** Same close-up rows as the web screenshot: negative Arabic-locale amounts in RTL rows. */
export function keyRows(): AmountRow[] {
  const rows: AmountRow[] = [];
  for (const strategy of ['naive', 'isolated', 'parts'] as const) {
    for (const locale of ['ar-SA', 'ar-SA-u-nu-latn'] as const) {
      for (const currency of ['SAR', 'USD'] as const) {
        rows.push({
          id: `${strategy}-${locale}-${currency}`,
          label: `${strategy} ${locale.endsWith('latn') ? 'latn' : 'arab'} ${currency}`,
          text: `المبلغ: ${amountText(strategy, locale, currency, -1234.5)}`,
        });
      }
    }
  }
  return rows;
}
