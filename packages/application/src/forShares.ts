// EP-040 (ADR-028; Batch 11 D4, D5, D7): the S04 "For" field as typed. A set is either
// percentages that total exactly 100% or amounts that add up exactly to the amount; never both.
import { currencyInfo, type CurrencyCode, type Uuid } from '@expense-planner/contracts';
import {
  checkAttribution,
  DomainError,
  parseAmount,
  type AttributionShare,
  type ShareInput,
} from '@expense-planner/domain';

export type ForMode = 'percent' | 'amount';

/** One line of "For": a person and a share, as typed ("60", "33.33" or "120.00"). */
export interface ForLineForm {
  personId: string;
  share: string;
}

/** "For" on S04: no lines means nobody (Not attributed, D3). */
export interface ForForm {
  mode: ForMode;
  lines: ForLineForm[];
}

export const NO_FOR: ForForm = Object.freeze({ mode: 'percent', lines: [] }) as ForForm;

/** One person at 100%, the one-tap choice (D5). */
export const forOnePerson = (personId: string): ForForm => ({
  mode: 'percent',
  lines: [{ personId, share: '100' }],
});

/** Basis points as percent text: 6000 is "60", 3333 is "33.33". */
export function sharePercentText(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const rest = bp % 100;
  return rest === 0 ? String(whole) : `${String(whole)}.${String(rest).padStart(2, '0')}`;
}

function minorText(minor: number, currency: CurrencyCode): string {
  const { exponent } = currencyInfo(currency);
  if (exponent === 0) return String(minor);
  const digits = String(minor).padStart(exponent + 1, '0');
  return `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

/** The form of stored shares (percentages or amounts, in their stable order). */
export function forFormOf(shares: readonly AttributionShare[], currency: CurrencyCode): ForForm {
  if (shares.length === 0) return { mode: 'percent', lines: [] };
  const mode: ForMode = shares.every((s) => s.shareBp !== null) ? 'percent' : 'amount';
  return {
    mode,
    lines: shares.map((s) => ({
      personId: s.personId,
      share:
        s.shareBp !== null
          ? sharePercentText(s.shareBp)
          : s.shareMinor !== null
            ? minorText(s.shareMinor, currency)
            : '',
    })),
  };
}

/** A percentage as basis points ("33.33" is 3333), at most two decimals; null if not one. */
function basisPoints(text: string): number | null {
  const match = /^([0-9]{1,3})(?:\.([0-9]{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return bp > 0 && bp <= 10000 ? bp : null;
}

function minorOf(text: string, currency: CurrencyCode): number | null {
  try {
    const { amountMinor } = parseAmount(text.trim(), currencyInfo(currency));
    return amountMinor > 0 ? amountMinor : null;
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}

/**
 * The shares a form stands for, or null when a line is incomplete or its share is not a number.
 * Whether they add up is checked by `checkForForm`.
 */
export function sharesOfForm(form: ForForm, currency: CurrencyCode): ShareInput[] | null {
  const out: ShareInput[] = [];
  for (const line of form.lines) {
    if (line.personId === '') return null;
    if (form.mode === 'percent') {
      const bp = basisPoints(line.share);
      if (bp === null) return null;
      out.push({ personId: line.personId as Uuid, shareBp: bp, shareMinor: null });
    } else {
      const minor = minorOf(line.share, currency);
      if (minor === null) return null;
      out.push({ personId: line.personId as Uuid, shareBp: null, shareMinor: minor });
    }
  }
  return out;
}

/** True when the form's lines equal the stored shares, in any order. */
export function sameShares(a: readonly ShareInput[], b: readonly AttributionShare[]): boolean {
  if (a.length !== b.length) return false;
  const key = (s: ShareInput) => `${s.personId}/${String(s.shareBp)}/${String(s.shareMinor)}`;
  const stored = new Set(b.map(key));
  return a.every((s) => stored.has(key(s)));
}

/** What is left to share: percentage points or minor units, as the form shows it; null if invalid. */
export function forRemainder(
  form: ForForm,
  amountMinor: number | null,
  currency: CurrencyCode,
): number | null {
  let total = 0;
  for (const line of form.lines) {
    if (line.share.trim() === '') continue;
    const value = form.mode === 'percent' ? basisPoints(line.share) : minorOf(line.share, currency);
    if (value === null) return null;
    total += value;
  }
  if (form.mode === 'percent') return 10000 - total;
  return amountMinor === null ? null : amountMinor - total;
}

/** Checks a set against the amount (ADR-028); returns the shares, or null when it does not hold. */
export function checkForForm(
  form: ForForm,
  amountMinor: number,
  currency: CurrencyCode,
): ShareInput[] | null {
  const shares = sharesOfForm(form, currency);
  if (shares === null) return null;
  try {
    checkAttribution(amountMinor, shares);
    return shares;
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}
