'use client';

// EP-060 (S24; Release 2 plan, D5): the Investment dashboard on web. Read only. Today's totals are
// S34's own cards; the history shows each month from the trades and prices dated up to it. Gains
// are simple gains over cost, never annualized; nothing here is income or expense.
import {
  CURRENCY_DASHBOARD_RULES,
  investmentDashboard,
  type InvestmentDashboard,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { formatBasisPoints, type GoldPerformancePoint } from '@expense-planner/domain';
import { formatLocalDate, formatMonth } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Fact } from '../components/Fact.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { EmptyState, FinancialTrendChart } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import {
  GoldTotalsCard,
  HoldingListRow,
  InvestmentWalletListRow,
  WalletTotalsCard,
} from './InvestmentsScreen.tsx';
import { investmentsHref } from './parts.tsx';

function useMonthLabel(today: string) {
  const { language } = useLanguage();
  const dates = useDates();
  return (asOf: string) =>
    asOf === today
      ? formatLocalDate(asOf, language, dates)
      : formatMonth(asOf.slice(0, 7), language);
}

function GoldHistory({ view }: { view: InvestmentDashboard }) {
  const { t } = useLanguage();
  const label = useMonthLabel(view.today);
  const money = (amountMinor: number) => ({ currency: view.currency, amountMinor });
  const valued = (p: GoldPerformancePoint) => p.valued > 0;
  return (
    <div className="card" data-testid="inv-dash-gold-history">
      <h2 className="card-title">{t('invDash.goldHistory')}</h2>
      {view.goldHistory.some(valued) && (
        <FinancialTrendChart
          title={t('invDash.goldChart')}
          points={view.goldHistory.map((p) => ({
            key: p.asOf,
            label: label(p.asOf),
            money: money(p.valueMinor),
          }))}
        />
      )}
      {view.goldHistory.map((p) => (
        <div key={p.asOf} data-testid="inv-dash-gold-month" data-date={p.asOf}>
          <h3 className="hint">{label(p.asOf)}</h3>
          <dl className="facts">
            <Fact label={t('inv.remainingCost')} testId="inv-dash-month-cost">
              <AmountText money={money(p.remainingCostMinor)} />
            </Fact>
            <Fact
              label={`${t('inv.value')} · ${t('inv.valuedCount', {
                valued: String(p.valued),
                count: String(p.count),
              })}`}
              testId="inv-dash-month-value"
            >
              {valued(p) ? <AmountText money={money(p.valueMinor)} /> : t('invDash.notValued')}
            </Fact>
            {valued(p) && (
              <Fact label={t('inv.unrealized')} testId="inv-dash-month-unrealized">
                <AmountText money={money(p.unrealizedGainMinor)} />
              </Fact>
            )}
            <Fact label={t('inv.realized')} testId="inv-dash-month-realized">
              <AmountText money={money(p.realizedGainMinor)} />
            </Fact>
          </dl>
        </div>
      ))}
    </div>
  );
}

function WalletHistory({ view }: { view: InvestmentDashboard }) {
  const { t } = useLanguage();
  const label = useMonthLabel(view.today);
  const money = (amountMinor: number) => ({ currency: view.currency, amountMinor });
  return (
    <div className="card" data-testid="inv-dash-wallet-history">
      <h2 className="card-title">{t('invDash.walletHistory')}</h2>
      <p className="hint">{t('invDash.walletHistoryHint')}</p>
      {view.walletHistory.map((p) => (
        <div key={p.asOf} data-testid="inv-dash-wallet-month" data-date={p.asOf}>
          <h3 className="hint">{label(p.asOf)}</h3>
          <dl className="facts">
            <Fact label={t('inv.cost')} testId="inv-dash-wallet-month-cost">
              <AmountText money={money(p.costMinor)} />
            </Fact>
            <Fact label={t('inv.realized')} testId="inv-dash-wallet-month-realized">
              <AmountText money={money(p.realizedGainMinor)} />
            </Fact>
          </dl>
          {p.uncosted > 0 && <p className="hint">{t('inv.uncostedHint')}</p>}
        </div>
      ))}
    </div>
  );
}

/** S24 (EP-060): gold and investment wallets, today and by month, in one cost currency. */
export function InvestmentOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [filters, setFilters] = useDashboardFilters('investmentOverview', CURRENCY_DASHBOARD_RULES);
  const view = useQuery({
    queryKey: ['investments', 'dashboard', filters.currency],
    queryFn: () => investmentDashboard(deps, active, { currency: filters.currency }),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <section className="screen screen-wide" data-screen-id="S24" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S24')}
      </h1>
      <ConflictBanner />
      <p className="hint">{t('invDash.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data === null || data === undefined ? (
        <div className="card" data-testid="inv-dash-empty">
          <EmptyState
            icon="chart"
            title={t('invDash.empty')}
            action={
              <Link className="button-primary link-button" href={investmentsHref}>
                {t('invDash.openInvestments')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {data.currencies.length > 1 && (
            <div className="field">
              <label className="label" htmlFor="inv-dash-currency">
                {t('invDash.currency')}
              </label>
              <select
                id="inv-dash-currency"
                className="input"
                value={data.currency}
                onChange={(e) =>
                  setFilters({ ...filters, currency: e.target.value as CurrencyCode })
                }
              >
                {data.currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}
          {data.gold && (
            <>
              <h2 className="card-title section-title">{t('inv.gold')}</h2>
              <GoldTotalsCard total={data.gold} />
              {data.goldGainBasisPoints !== null && (
                <p className="hint" data-testid="inv-dash-gold-gain">
                  {t('invDash.gain', { percent: formatBasisPoints(data.goldGainBasisPoints) })}
                </p>
              )}
              {data.holdings.length > 0 && (
                <ul className="asset-list" data-testid="holdings">
                  {data.holdings.map((row) => (
                    <HoldingListRow key={row.holding.id} row={row} />
                  ))}
                </ul>
              )}
              {data.goldHistory.length > 0 && <GoldHistory view={data} />}
            </>
          )}
          {data.wallets && (
            <>
              <h2 className="card-title section-title">{t('inv.wallets')}</h2>
              <WalletTotalsCard total={data.wallets} />
              {data.walletsGainBasisPoints !== null && (
                <p className="hint" data-testid="inv-dash-wallets-gain">
                  {t('invDash.gain', { percent: formatBasisPoints(data.walletsGainBasisPoints) })}
                </p>
              )}
              <ul className="asset-list" data-testid="inv-wallets">
                {data.walletRows.map((row) => (
                  <InvestmentWalletListRow key={row.wallet.id} row={row} />
                ))}
              </ul>
              {data.walletHistory.length > 0 && <WalletHistory view={data} />}
            </>
          )}
          <p>
            <Link className="section-link" href={investmentsHref}>
              {t('invDash.seeInvestments')}
            </Link>
          </p>
          <p className="hint">{t('inv.status.manual')}</p>
        </>
      )}
    </section>
  );
}
