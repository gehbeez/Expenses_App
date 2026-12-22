import type { HoldingIssue, TradeField, ValuationStatus } from '@expense-planner/application';
import type { GoldForm, GoldPurity, Holding, WeightUnit } from '@expense-planner/contracts';
import { formatLocalDate, type Language, type MessageKey } from '@expense-planner/ui';

// Routes of S34 (EP-043 PR D): the list on the More stack, a holding and its trade form above the
// tabs (separate stack routes, ADR-047 as the existing record screens).
export const investmentsRoute = '/more/investments' as const;
export const holdingRoute = (id: string) => ({ pathname: '/holding' as const, params: { id } });
export const tradeRoute = (side: 'buy' | 'sell', id?: string) => ({
  pathname: '/holding-trade' as const,
  params: id ? { side, id } : { side },
});
export const RATES_ROUTE = '/more/rates' as const;

export const GOLD_FORMS: readonly GoldForm[] = ['bar', 'coin', 'jewellery', 'other'];
export const WEIGHT_UNITS: readonly WeightUnit[] = ['g', 'kg', 'ozt', 'tola'];

type Translate = (key: MessageKey, params?: Readonly<Record<string, string>>) => string;

export function purityText(purity: GoldPurity, t: Translate): string {
  return purity.kind === 'karat'
    ? t('inv.karatValue', { karat: String(purity.karat) })
    : t('inv.finenessValue', { fineness: purity.fineness });
}

export function holdingTitle(holding: Holding, t: Translate): string {
  return holding.name ?? `${t(`inv.form.${holding.form}`)} · ${purityText(holding.purity, t)}`;
}

const ISSUE_MESSAGES: Partial<Record<HoldingIssue, MessageKey>> = {
  oversold: 'inv.error.oversold',
  duplicate: 'inv.error.duplicate',
  hasTrades: 'inv.error.hasTrades',
  walletInactive: 'inv.error.walletInactive',
  wallet: 'inv.error.wallet',
  conversion: 'inv.error.rate',
  date: 'inv.error.date',
  weight: 'inv.error.weight',
  purity: 'inv.error.purity',
  amount: 'inv.error.amount',
  conflict: 'inv.error.conflict',
  notFound: 'inv.error.notFound',
  upgradeRequired: 'inv.error.upgrade',
};

export const holdingMessageOf = (issue: HoldingIssue): MessageKey =>
  ISSUE_MESSAGES[issue] ?? 'inv.error.generic';

const FIELD_MESSAGES: Record<TradeField, MessageKey> = {
  purity: 'inv.error.purity',
  weight: 'inv.error.weight',
  wallet: 'inv.error.wallet',
  date: 'inv.error.date',
  price: 'inv.error.amount',
  makingCharges: 'inv.error.optionalAmount',
  tax: 'inv.error.optionalAmount',
  fees: 'inv.error.optionalAmount',
  gross: 'inv.error.amount',
  sellingCosts: 'inv.error.sellingCosts',
  rate: 'inv.error.rate',
  rateDate: 'inv.error.rateDate',
  converted: 'inv.error.converted',
  oversold: 'inv.error.oversold',
};

export const TRADE_FIELDS = Object.keys(FIELD_MESSAGES) as TradeField[];
export const tradeFieldMessage = (field: TradeField): MessageKey => FIELD_MESSAGES[field];

/** Q2 (owner, 2026-12-22): the valuation status text, always with its date. Display only. */
export function statusText(
  status: ValuationStatus,
  t: Translate,
  language: Language,
  dates: Parameters<typeof formatLocalDate>[2],
): string {
  if (status.kind === 'unavailable') return t('inv.status.unavailable');
  return t(`inv.status.${status.kind}`, {
    date: formatLocalDate(status.date, language, dates),
    days: String(status.ageDays),
  });
}
