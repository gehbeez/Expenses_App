'use client';

// EP-043 PR D (ADR-031, ADR-047; owner, 2026-12-22): S07's Investment section on web. A bank or
// other wallet in another currency than the base currency can be tracked as an investment: it
// leaves Available cash and shows on the Investment line. Starting, ending and the opening cost
// post nothing and change no balance. Buy and Sell are transfers (ADR-031), opened in S04.
import {
  canTrackInvestment,
  endInvestmentTracking,
  holdingIssueOf,
  investmentWalletDetail,
  openingCostText,
  parseOpeningCost,
  setInvestmentOpeningCost,
  startInvestmentTracking,
  type HoldingIssue,
} from '@expense-planner/application';
import type { Wallet } from '@expense-planner/contracts';
import { localDateOf } from '@expense-planner/domain';
import { formatLocalDate } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { useToast } from '../components/Toast.tsx';
import { CurrencyAmountInput } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { runBound, useRecordAction } from '../navigation/recordIdentity.tsx';
import { screenHref } from '../navigation/screenParams.ts';
import { RATES_HREF } from './InvestmentsScreen.tsx';
import { holdingMessageOf, investmentsHref, ValuationStatusLine } from './parts.tsx';

type Panel = 'start' | 'opening' | 'stop' | null;

export function InvestmentWalletSection({ wallet }: { wallet: Wallet }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const toast = useToast();
  const base = active.profile.baseCurrency;
  const action = useRecordAction(wallet.id);
  const detail = useQuery({
    queryKey: ['investments', 'wallet', wallet.id],
    queryFn: () => investmentWalletDetail(deps, active, wallet.id),
  });
  const [panel, setPanel] = useState<Panel>(null);
  // ADR-047: the panel's action is bound to this wallet when it opens; its period id with it.
  const [bound, setBound] = useState<ReturnType<typeof action.bind> | null>(null);
  const [periodId, setPeriodId] = useState('');
  const [cost, setCost] = useState('');
  const [problem, setProblem] = useState<HoldingIssue | 'openingCost' | null>(null);
  const [busy, setBusy] = useState(false);
  const row = detail.data ?? null;
  const tracking = row?.tracking === true;
  const period = row?.period ?? null;
  const costCurrency = period?.costCurrency ?? base;
  if (detail.isPending) return null;
  if (
    !tracking &&
    !canTrackInvestment(wallet, base) &&
    (row === null || row.periods.length === 0)
  ) {
    // Only bank and other wallets in another currency (Q5); cash and credit never show it.
    return wallet.type === 'bank' || wallet.type === 'other' ? (
      <div className="card" data-testid="investment-section">
        <h2 className="card-title">{t('inv.track.title')}</h2>
        <p className="hint">{t('inv.track.notAllowed', { currency: base })}</p>
      </div>
    ) : null;
  }
  const open = (next: Panel) => {
    setPanel(next);
    setBound(action.bind());
    setProblem(null);
    if (next === 'start') {
      setPeriodId(deps.ids.newId());
      setCost('');
    }
    if (next === 'opening') {
      setCost(openingCostText(period?.openingCostMinor ?? null, costCurrency));
    }
  };
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    runBound(action, bound, wallet.id, work, {
      busy: setBusy,
      done: () => {
        toast.saved();
        setPanel(null);
      },
      failed: (error) => setProblem(holdingIssueOf(error)),
      cancelled: () => setPanel(null),
    });
  };
  const date = (instant: string) =>
    formatLocalDate(localDateOf(instant, active.profile.timeZone), language, dates);
  const walletMoney = (amountMinor: number) => ({ currency: wallet.currency, amountMinor });
  const costMoney = (amountMinor: number) => ({ currency: costCurrency, amountMinor });
  const ended = (row?.periods ?? []).filter((p) => p.endedAt !== null);
  return (
    <div className="card" data-testid="investment-section" data-tracking={tracking}>
      <h2 className="card-title">{t('inv.track.title')}</h2>
      {tracking && period ? (
        <>
          <p className="hint" data-testid="investment-since">
            {t('inv.track.since', { date: date(period.startedAt) })}
          </p>
          <dl className="facts">
            <div className="fact">
              <dt className="hint">{t('inv.quantity')}</dt>
              <dd data-testid="investment-quantity">
                <AmountText money={walletMoney(period.costedMinor + period.uncostedMinor)} />
              </dd>
            </div>
            <div className="fact">
              <dt className="hint">{t('inv.costed')}</dt>
              <dd data-testid="investment-costed">
                <AmountText money={walletMoney(period.costedMinor)} />
              </dd>
            </div>
            {period.uncostedMinor > 0 && (
              <div className="fact">
                <dt className="hint">{t('inv.uncosted')}</dt>
                <dd data-testid="investment-uncosted">
                  <AmountText money={walletMoney(period.uncostedMinor)} />
                </dd>
              </div>
            )}
            <div className="fact">
              <dt className="hint">{t('inv.cost')}</dt>
              <dd data-testid="investment-cost">
                <AmountText money={costMoney(period.costMinor)} />
              </dd>
            </div>
            {row.averageRate !== null && (
              <div className="fact">
                <dt className="hint">{t('inv.avgRate')}</dt>
                <dd data-testid="investment-average-rate">
                  <bdi dir="ltr">
                    {t('inv.avgRateValue', {
                      rate: row.averageRate,
                      cost: costCurrency,
                      currency: wallet.currency,
                    })}
                  </bdi>
                </dd>
              </div>
            )}
            {row.rate !== null && (
              <div className="fact">
                <dt className="hint">{t('inv.currentRate')}</dt>
                <dd data-testid="investment-rate">
                  <bdi dir="ltr">
                    {t('inv.avgRateValue', {
                      rate: row.rate.rate,
                      cost: costCurrency,
                      currency: wallet.currency,
                    })}
                  </bdi>
                </dd>
              </div>
            )}
            {row.costedValueMinor !== null && (
              <div className="fact">
                <dt className="hint">{t('inv.valueKnownPart')}</dt>
                <dd data-testid="investment-value">
                  <AmountText money={costMoney(row.costedValueMinor)} />
                </dd>
              </div>
            )}
            {row.unrealizedGainMinor !== null && (
              <div className="fact">
                <dt className="hint">{t('inv.unrealized')}</dt>
                <dd data-testid="investment-unrealized">
                  <AmountText money={costMoney(row.unrealizedGainMinor)} />
                </dd>
              </div>
            )}
            <div className="fact">
              <dt className="hint">{t('inv.realized')}</dt>
              <dd data-testid="investment-realized">
                <AmountText money={costMoney(period.realizedGainMinor)} />
              </dd>
            </div>
            <div className="fact">
              <dt className="hint">{t('inv.track.setOpeningCost')}</dt>
              <dd data-testid="investment-opening-cost">
                {period.openingCostMinor === null ? (
                  t('inv.openingUnknown')
                ) : (
                  <AmountText money={costMoney(period.openingCostMinor)} />
                )}
              </dd>
            </div>
          </dl>
          <ValuationStatusLine
            status={row.status}
            testId="investment-status"
            add={{ href: RATES_HREF, label: 'inv.addRate' }}
          />
          {period.uncostedMinor > 0 && <p className="hint">{t('inv.uncostedHint')}</p>}
          {period.incompleteGains && <p className="hint">{t('inv.incompleteGains')}</p>}
          <p className="hint">{t('inv.performanceHint')}</p>
          <p className="hint">{t('inv.buyHint', { currency: costCurrency })}</p>
          <div className="actions">
            <Link
              className="button-secondary link-button"
              data-testid="investment-buy"
              href={screenHref('add', { type: 'transfer', to: wallet.id })}
            >
              {t('inv.buy')}
            </Link>
            <Link
              className="button-secondary link-button"
              data-testid="investment-sell"
              href={screenHref('add', { type: 'transfer', wallet: wallet.id })}
            >
              {t('inv.sell')}
            </Link>
            <button type="button" className="button-secondary" onClick={() => open('opening')}>
              {t('inv.track.setOpeningCost')}
            </button>
            <button type="button" className="button-secondary" onClick={() => open('stop')}>
              {t('inv.track.stop')}
            </button>
          </div>
          <Link className="section-link" href={investmentsHref}>
            {t('screen.S34')}
          </Link>
        </>
      ) : (
        <>
          <p className="hint">{t('inv.track.offHint', { currency: base })}</p>
          {canTrackInvestment(wallet, base) && panel !== 'start' && (
            <div className="actions">
              <button
                type="button"
                className="button-secondary"
                data-testid="investment-start"
                onClick={() => open('start')}
              >
                {t('inv.track.start')}
              </button>
            </div>
          )}
        </>
      )}
      {(panel === 'start' || panel === 'opening') && (
        <form
          className="form-column"
          data-testid="investment-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = parseOpeningCost(cost, costCurrency);
            if (parsed === 'invalid') {
              setProblem('openingCost');
              return;
            }
            run(() =>
              panel === 'start'
                ? startInvestmentTracking(deps, active, wallet, {
                    periodId,
                    openingCostMinor: parsed,
                  })
                : setInvestmentOpeningCost(deps, active, wallet, parsed),
            );
          }}
        >
          {panel === 'start' && (
            <p className="notice" role="note" data-testid="investment-warning">
              {t('inv.track.warning')}
            </p>
          )}
          <CurrencyAmountInput
            id="investment-opening"
            label={t('inv.track.openingCost', { currency: costCurrency })}
            value={cost}
            currency={costCurrency}
            onChange={setCost}
            error={problem === 'openingCost' ? t('inv.error.openingCost') : undefined}
          />
          <p className="hint">{t('inv.track.openingCostHint')}</p>
          {problem && problem !== 'openingCost' && (
            <p className="field-error" role="alert">
              {t(holdingMessageOf(problem))}
            </p>
          )}
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setPanel(null)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="button-primary" disabled={busy}>
              {t(panel === 'start' ? 'inv.track.confirm' : 'inv.track.saveOpeningCost')}
            </button>
          </div>
        </form>
      )}
      {panel === 'stop' && (
        <ConfirmDialog
          message={t('inv.track.stopConfirm')}
          confirmLabel={t('inv.track.stop')}
          onCancel={() => setPanel(null)}
          onConfirm={() => run(() => endInvestmentTracking(deps, active, wallet))}
        />
      )}
      {problem && panel === null && problem !== 'openingCost' && (
        <p className="field-error" role="alert">
          {t(holdingMessageOf(problem))}
        </p>
      )}
      {ended.length > 0 && (
        <details data-testid="investment-past">
          <summary>{t('inv.track.past')}</summary>
          <ul className="plain-list">
            {ended.map((p) => (
              <li key={p.periodId}>
                {t('inv.track.period', { from: date(p.startedAt), to: date(p.endedAt!) })} ·{' '}
                {t('inv.realized')}:{' '}
                <AmountText
                  money={{ currency: p.costCurrency, amountMinor: p.realizedGainMinor }}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
