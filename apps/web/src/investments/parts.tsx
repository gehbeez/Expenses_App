'use client';

import type { HoldingIssue, TradeField, ValuationStatus } from '@expense-planner/application';
import type { GoldForm, GoldPurity, Holding, WeightUnit } from '@expense-planner/contracts';
import { formatLocalDate, type MessageKey } from '@expense-planner/ui';
import Link from 'next/link';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { screenHref } from '../navigation/screenParams.ts';

type Translate = (key: MessageKey, params?: Readonly<Record<string, string>>) => string;

// EP-043 PR D: addresses and shared pieces of S34 and the gold holding screens (ADR-046).
export const investmentsHref = '/more/investments/';
export const holdingHref = (id: string) => screenHref('holdingDetail', { id });
export const tradeHref = (side: 'buy' | 'sell', id?: string) =>
  screenHref('holdingTrade', id ? { id, side } : { side });

export const GOLD_FORMS: readonly GoldForm[] = ['bar', 'coin', 'jewellery', 'other'];
export const WEIGHT_UNITS: readonly WeightUnit[] = ['g', 'kg', 'ozt', 'tola'];

export function purityText(purity: GoldPurity, t: Translate): string {
  return purity.kind === 'karat'
    ? t('inv.karatValue', { karat: String(purity.karat) })
    : t('inv.finenessValue', { fineness: purity.fineness });
}

/** A holding's title: its name, or its form and purity. */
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

export const tradeFieldMessage = (field: TradeField): MessageKey => FIELD_MESSAGES[field];

/**
 * Q2 (owner, 2026-12-22): how old the recorded price or rate is, always with its date. Display
 * only. `addHref` offers Add price or Add rate when there is none.
 */
export function ValuationStatusLine({
  status,
  testId,
  add,
}: {
  status: ValuationStatus;
  testId: string;
  add?: { href: string; label: MessageKey } | undefined;
}) {
  const { t, language } = useLanguage();
  const dates = useDates();
  if (status.kind === 'unavailable') {
    return (
      <p className="hint valuation-status" data-testid={testId} data-status="unavailable">
        {t('inv.status.unavailable')}
        {add && (
          <>
            {' · '}
            <Link className="section-link" href={add.href}>
              {t(add.label)}
            </Link>
          </>
        )}
      </p>
    );
  }
  const date = formatLocalDate(status.date, language, dates);
  const text = t(`inv.status.${status.kind}`, { date, days: String(status.ageDays) });
  return status.kind === 'outdated' ? (
    <p className="notice valuation-status" role="note" data-testid={testId} data-status="outdated">
      {text}
    </p>
  ) : (
    <p className="hint valuation-status" data-testid={testId} data-status={status.kind}>
      {text}
    </p>
  );
}
