// EP-003a spike only: renders formatted amounts in RTL and LTR containers and measures
// where the sign, digits and currency land on screen. Not production code.

export type Strategy = 'naive' | 'isolated' | 'parts';
export type Direction = 'rtl' | 'ltr';

export interface AmountCase {
  id: string;
  locale: string;
  currency: string;
  amount: number;
  container: Direction;
  strategy: Strategy;
  text: string;
}

export interface Measured extends AmountCase {
  /** Left-to-right screen order of the parts present, e.g. "sign,currency,number". */
  visualOrder: string;
  /** Order the locale intends when the amount is shown in its own direction. */
  expectedOrder: string;
  /** Digits read left to right on screen, which must match the logical digit order. */
  digitsInOrder: boolean;
  /** Currency characters stay together and in reading order ("US$", not "$US"). */
  currencyIntact: boolean;
  ok: boolean;
}

const LOCALES = ['ar-SA', 'ar-SA-u-nu-latn', 'en'] as const;
const CURRENCIES = ['SAR', 'USD'] as const;
const AMOUNTS = [1234.5, -1234.5, 0] as const;
const MINUS_SIGNS = new Set(['-', String.fromCharCode(0x2212)]);
const DIGIT = /[0-9٠-٩]/;
const CURRENCY_CHAR = /[\p{L}\p{Sc}]/u;
const ARABIC_LETTER = /\p{Script=Arabic}/u;
const BIDI_MARKS = new Set([0x061c, 0x200e, 0x200f].map((code) => String.fromCharCode(code)));
const NUMBER_PARTS = new Set(['integer', 'group', 'decimal', 'fraction']);

function localeDirection(locale: string): Direction {
  return locale.startsWith('ar') ? 'rtl' : 'ltr';
}

function latinDigits(locale: string): boolean {
  return new Intl.NumberFormat(locale).resolvedOptions().numberingSystem === 'latn';
}

/**
 * Intended left-to-right screen order, following CLDR: English reads sign, currency,
 * number; Arabic puts the currency on the left and, with Arabic-Indic digits, the minus
 * on the right of the number. With Western digits CLDR adds U+200E before the minus so
 * it stays on the left of the number ("-1,234.50"), as in English.
 */
function expectedOrder(locale: string, amount: number): string {
  let parts: string[];
  if (localeDirection(locale) === 'ltr') parts = ['sign', 'currency', 'number'];
  else if (latinDigits(locale)) parts = ['currency', 'sign', 'number'];
  else parts = ['currency', 'number', 'sign'];
  return parts.filter((p) => p !== 'sign' || amount < 0).join(',');
}

export function buildCases(): AmountCase[] {
  const cases: AmountCase[] = [];
  for (const container of ['rtl', 'ltr'] as const) {
    for (const strategy of ['naive', 'isolated', 'parts'] as const) {
      for (const locale of LOCALES) {
        for (const currency of CURRENCIES) {
          for (const amount of AMOUNTS) {
            const text = new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
              amount,
            );
            cases.push({
              id: `${container}-${strategy}-${locale}-${currency}-${amount}`,
              locale,
              currency,
              amount,
              container,
              strategy,
              text,
            });
          }
        }
      }
    }
  }
  return cases;
}

/**
 * Builds the amount from formatToParts: the number (with the minus when digits are
 * Western) and the currency are each isolated, so neither merges into the other's run.
 */
function renderParts(c: AmountCase): HTMLElement {
  const outer = document.createElement('bdi');
  outer.dir = localeDirection(c.locale);
  const minusJoinsNumber = latinDigits(c.locale);
  let number: HTMLElement | undefined;
  const parts = new Intl.NumberFormat(c.locale, {
    style: 'currency',
    currency: c.currency,
  }).formatToParts(c.amount);
  for (const part of parts) {
    const value = [...part.value].filter((ch) => !BIDI_MARKS.has(ch)).join('');
    if (value === '') continue;
    if (NUMBER_PARTS.has(part.type) || (part.type === 'minusSign' && minusJoinsNumber)) {
      if (!number) {
        number = document.createElement('bdi');
        number.dir = 'ltr';
        outer.append(number);
      }
      number.append(value);
      continue;
    }
    number = undefined;
    if (part.type === 'currency' || part.type === 'minusSign') {
      const isolated = document.createElement('bdi');
      isolated.textContent = value;
      outer.append(isolated);
    } else {
      outer.append(value);
    }
  }
  return outer;
}

/** Renders every case as a row: naive text, a <bdi dir> wrapper, or isolated parts. */
export function render(root: HTMLElement, cases: AmountCase[]): void {
  root.replaceChildren(
    ...cases.map((c) => {
      const row = document.createElement('div');
      row.dir = c.container;
      row.className = 'row';
      row.dataset['case'] = c.id;
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = c.container === 'rtl' ? 'المبلغ:' : 'Amount:';
      let amount: HTMLElement;
      if (c.strategy === 'parts') {
        amount = renderParts(c);
      } else {
        amount = document.createElement(c.strategy === 'isolated' ? 'bdi' : 'span');
        if (c.strategy === 'isolated') amount.dir = localeDirection(c.locale);
        amount.textContent = c.text;
      }
      amount.className = 'amount';
      row.append(label, ' ', amount);
      return row;
    }),
  );
}

interface CharBox {
  ch: string;
  index: number;
  x: number;
}

/** Screen position of every visible character, with its logical index across text nodes. */
function charBoxes(element: Element): CharBox[] {
  const boxes: CharBox[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let index = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    for (let i = 0; i < text.length; i++, index++) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const rect = range.getBoundingClientRect();
      if (rect.width > 0) {
        boxes.push({ ch: text.data[i] ?? '', index, x: rect.left + rect.width / 2 });
      }
    }
  }
  return boxes;
}

function centre(boxes: CharBox[]): number | undefined {
  return boxes.length === 0 ? undefined : boxes.reduce((s, b) => s + b.x, 0) / boxes.length;
}

export function measure(root: HTMLElement, cases: AmountCase[]): Measured[] {
  return cases.map((c) => {
    const element = root.querySelector(`[data-case="${c.id}"] .amount`);
    const boxes = element ? charBoxes(element) : [];
    const groups: [string, CharBox[]][] = [
      ['sign', boxes.filter((b) => MINUS_SIGNS.has(b.ch))],
      ['currency', boxes.filter((b) => CURRENCY_CHAR.test(b.ch) && !DIGIT.test(b.ch))],
      ['number', boxes.filter((b) => DIGIT.test(b.ch))],
    ];
    const visualOrder = groups
      .map(([name, group]) => [name, centre(group)] as const)
      .filter((entry): entry is readonly [string, number] => entry[1] !== undefined)
      .sort((a, b) => a[1] - b[1])
      .map(([name]) => name)
      .join(',');
    const digits = boxes.filter((b) => DIGIT.test(b.ch));
    const digitsInOrder = [...digits]
      .sort((a, b) => a.x - b.x)
      .every((b, i) => b.index === digits[i]?.index);

    const currency = groups[1]?.[1] ?? [];
    const rtlCurrency = currency.some((b) => ARABIC_LETTER.test(b.ch));
    const reading = rtlCurrency ? [...currency].reverse() : currency;
    const inReadingOrder = [...currency]
      .sort((a, b) => a.x - b.x)
      .every((b, i) => b.index === reading[i]?.index);
    const xs = currency.map((b) => b.x);
    const together = !boxes.some(
      (b) =>
        (DIGIT.test(b.ch) || MINUS_SIGNS.has(b.ch)) &&
        b.x > Math.min(...xs) &&
        b.x < Math.max(...xs),
    );
    const currencyIntact = inReadingOrder && together;

    const expected = expectedOrder(c.locale, c.amount);
    return {
      ...c,
      visualOrder,
      expectedOrder: expected,
      digitsInOrder,
      currencyIntact,
      ok: visualOrder === expected && digitsInOrder && currencyIntact,
    };
  });
}
