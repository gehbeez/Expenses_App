'use client';

// EP-044 (S27; Release 2 plan, D3): net worth on web. Read only. Per currency and never converted;
// the combined estimate is today's only, at the user's rates (ADR-038), labelled as on S06. Each
// wallet, asset, holding and debt counts once; gold without a price is listed, never zero.
import {
  CURRENCY_DASHBOARD_RULES,
  netWorthView,
  type NetWorthView,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { formatLocalDate, formatMonth } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { EmptyState, FinancialTrendChart, PremiumBalanceCard } from '../components/premium.tsx';
import { Fact } from '../investments/InvestmentsScreen.tsx';
import { ValuationStatusLine } from '../investments/parts.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { Estimate } from '../wallets/WalletsScreen.tsx';

const OWN = [
  ['walletsMinor', 'nw.wallets', 'nw-wallets'],
  ['investmentWalletsMinor', 'nw.investmentWallets', 'nw-investment-wallets'],
  ['creditInCreditMinor', 'nw.creditInCredit', 'nw-credit-in-credit'],
  ['assetsMinor', 'nw.assetsShare', 'nw-assets'],
  ['goldMinor', 'nw.gold', 'nw-gold'],
  ['receivablesMinor', 'nw.receivables', 'nw-receivables'],
] as const;
const OWE = [
  ['creditOwedMinor', 'nw.creditOwed', 'nw-credit-owed'],
  ['payablesMinor', 'nw.payables', 'nw-payables'],
] as const;

function PositionCard({ view }: { view: NetWorthView }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const p = view.position;
  const money = (amountMinor: number) => ({ currency: p.currency, amountMinor });
  const noPrice = p.missing.filter((m) => m.reason === 'noPrice').length;
  const review = p.missing.length - noPrice;
  return (
    <div data-testid="nw-position" data-currency={p.currency}>
      <PremiumBalanceCard
        label={t('nw.netWorth')}
        money={money(p.netWorthMinor)}
        period={t('nw.asOf', { date: formatLocalDate(view.today, language, dates) })}
        icon="wallets"
        amountTestId="nw-net-worth"
      />
      {noPrice > 0 && (
        <p className="notice" role="note" data-testid="nw-missing">
          {t('nw.missing', { count: String(noPrice) })}
        </p>
      )}
      {review > 0 && (
        <p className="notice" role="note" data-testid="nw-review">
          {t('nw.review', { count: String(review) })}
        </p>
      )}
      <div className="card">
        <h2 className="card-title">{t('nw.own')}</h2>
        <dl className="facts">
          {OWN.filter(([field]) => p[field] !== 0).map(([field, label, testId]) => (
            <Fact key={field} label={t(label)} testId={testId}>
              <AmountText money={money(p[field])} />
            </Fact>
          ))}
          <Fact label={t('nw.totalOwn')} testId="nw-total-own">
            <AmountText money={money(p.totalAssetsMinor)} />
          </Fact>
        </dl>
      </div>
      <div className="card">
        <h2 className="card-title">{t('nw.owe')}</h2>
        <dl className="facts">
          {OWE.filter(([field]) => p[field] !== 0).map(([field, label, testId]) => (
            <Fact key={field} label={t(label)} testId={testId}>
              <AmountText money={money(p[field])} />
            </Fact>
          ))}
          <Fact label={t('nw.totalOwe')} testId="nw-total-owe">
            <AmountText money={money(p.totalLiabilitiesMinor)} />
          </Fact>
        </dl>
      </div>
      {(view.assetsValuation || view.goldValuation) && (
        <div className="card">
          {view.assetsValuation && (
            <>
              <p className="hint">{t('nw.assetValues')}</p>
              <ValuationStatusLine status={view.assetsValuation} testId="nw-assets-status" />
            </>
          )}
          {view.goldValuation && (
            <>
              <p className="hint">{t('nw.goldPrices')}</p>
              <ValuationStatusLine status={view.goldValuation} testId="nw-gold-status" />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Trend({ view }: { view: NetWorthView }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const label = (asOf: string, i: number) =>
    i === view.trend.length - 1
      ? formatLocalDate(asOf, language, dates)
      : formatMonth(asOf.slice(0, 7), language);
  return (
    <div className="card" data-testid="nw-trend">
      <FinancialTrendChart
        title={t('nw.trend')}
        points={view.trend.map((p, i) => ({
          key: p.asOf,
          label: label(p.asOf, i),
          money: { currency: view.currency, amountMinor: p.netWorthMinor },
        }))}
      />
      <dl className="facts">
        {view.trend.map((p, i) => (
          <div key={p.asOf} className="fact" data-testid="nw-trend-row" data-date={p.asOf}>
            <dt className="hint">
              {label(p.asOf, i)}
              {p.missing > 0 && ` · ${t('nw.trendIncomplete')}`}
            </dt>
            <dd>
              <AmountText money={{ currency: view.currency, amountMinor: p.netWorthMinor }} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="hint">{t('nw.trendHint')}</p>
    </div>
  );
}

/** S27 (EP-044): net worth today, per currency, with a 12-month trend. */
export function NetWorthScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [filters, setFilters] = useDashboardFilters('netWorth', CURRENCY_DASHBOARD_RULES);
  const view = useQuery({
    queryKey: ['dashboard', 'netWorth', filters.currency],
    queryFn: () => netWorthView(deps, active, { currency: filters.currency }),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <section className="screen screen-wide" data-screen-id="S27" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S27')}
      </h1>
      <ConflictBanner />
      <p className="hint">{t('nw.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data === null || data === undefined ? (
        <div className="card" data-testid="nw-empty">
          <EmptyState
            icon="wallets"
            title={t('nw.empty')}
            action={
              <Link className="button-primary link-button" href="/wallets/">
                {t('nw.openWallets')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {data.currencies.length > 1 && (
            <div className="field">
              <label className="label" htmlFor="nw-currency">
                {t('nw.currency')}
              </label>
              <select
                id="nw-currency"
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
          <PositionCard view={data} />
          {data.currencies.length > 1 && (
            <div className="card" data-testid="nw-estimate">
              <Estimate estimate={data.estimate} />
              <p className="hint">{t('nw.estimateHint')}</p>
            </div>
          )}
          <Trend view={data} />
        </>
      )}
    </section>
  );
}
