'use client';

// S23 Assets dashboard (EP-059; ADR-019, ADR-023, ADR-029). A view only: it posts nothing. Your
// ownership value leads, the full value beside it, both as of the period's end; the period's
// linked income and costs, and the gains on sales, follow on their own cards, never added
// together or to the values. Upcoming recurring costs are a forecast and count nowhere.
import {
  ASSET_DASHBOARD_RANGES,
  PERIOD_DASHBOARD_RULES,
  assetDashboard,
  type AssetDashboard,
  type AssetDashboardQuery,
  type AssetDashboardRow,
} from '@expense-planner/application';
import type { CurrencyCode, Money } from '@expense-planner/contracts';
import { formatBasisPoints } from '@expense-planner/domain';
import { formatLocalDate } from '@expense-planner/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { DashboardFilterBar } from '../components/DashboardFilterBar.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';
import {
  CategoryIcon,
  EmptyState,
  PremiumBalanceCard,
  TransactionListItem,
} from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { ruleHref } from '../recurring/parts.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { ASSET_KIND_ICONS, assetEditHref, assetHref, assetsHref } from './parts.ts';

export function AssetOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [filters, setFilters] = useDashboardFilters('assetOverview', PERIOD_DASHBOARD_RULES);
  const query: AssetDashboardQuery = { range: filters.range, currency: filters.currency };
  const view = useQuery({
    queryKey: ['assets', 'overview', query],
    queryFn: () => assetDashboard(deps, active, query),
    placeholderData: keepPreviousData,
  });
  const data = view.data;
  return (
    <section className="screen screen-wide" data-screen-id="S23" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S23')}
        </h1>
        <Link className="button-secondary link-button" href={assetsHref}>
          {t('assetDash.allAssets')}
        </Link>
      </div>
      <ConflictBanner />
      <IncompleteNotice count={data?.unreadable} />
      <DashboardFilterBar
        idPrefix="asset-dash"
        filters={filters}
        onChange={setFilters}
        ranges={[...ASSET_DASHBOARD_RANGES, 'custom' as const]}
        rangeLabel={t('debtDash.period')}
        rangeText={(r) => t(`debtDash.range.${r}`)}
        period={data?.query.period ?? null}
        currencies={data?.currencies ?? []}
        currency={data?.query.currency ?? null}
        currencyLabel={t('debtDash.currency')}
        applyLabel={t('debtDash.apply')}
        applyClassName="actions actions-start"
        controlsShown={data !== undefined && data !== null}
      />
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data ? (
        <OverviewBody data={data} />
      ) : (
        <div className="card" data-testid="asset-dash-empty">
          <EmptyState
            icon="gem"
            title={t('assetDash.empty')}
            action={
              <Link className="button-primary link-button" href={assetEditHref()}>
                {t('asset.add')}
              </Link>
            }
          />
        </div>
      )}
    </section>
  );
}

function Line({ label, money, testId }: { label: ReactNode; money: Money; testId?: string }) {
  return (
    <div className="fact">
      <dt className="hint">{label}</dt>
      <dd data-testid={testId}>
        <AmountText money={money} />
      </dd>
    </div>
  );
}

function OverviewBody({ data }: { data: AssetDashboard }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const { currency, period, asOf } = data.query;
  const money = (amountMinor: number): Money => ({ currency, amountMinor });
  const date = (d: string) => formatLocalDate(d, language, dates);
  const { held, operating, sales, upcoming } = data;
  const maxKind = Math.max(1, ...data.byKind.map((k) => k.shareMinor));
  return (
    <div className="page-grid asset-dash">
      {/* Your ownership value first; the full value beside it, both estimates (ADR-023). */}
      <div className="span-12" data-testid="asset-dash-held">
        <PremiumBalanceCard
          label={t('assetDash.yourValue')}
          money={money(held.shareMinor)}
          period={`${t('assetDash.asOf', { date: date(asOf) })} · ${t('assetDash.heldCount', {
            count: String(held.count),
          })}`}
          icon="gem"
          amountTestId="asset-dash-share"
        >
          <dl className="balance-card-lines">
            <div data-testid="asset-dash-value">
              <dt>{t('assetDash.fullValue')}</dt>
              <dd>
                <AmountText money={money(held.valueMinor)} />
              </dd>
            </div>
            <div data-testid="asset-dash-cost">
              <dt>{t('assetDash.cost')}</dt>
              <dd>
                <AmountText money={money(held.costMinor)} />
              </dd>
            </div>
            {held.unrealizedGainMinor !== null && (
              <div data-testid="asset-dash-unrealized">
                <dt>
                  {t(
                    held.unrealizedGainMinor < 0 ? 'asset.unrealizedLoss' : 'asset.unrealizedGain',
                  )}
                </dt>
                <dd>
                  <AmountText money={money(held.unrealizedGainMinor)} />
                </dd>
              </div>
            )}
          </dl>
        </PremiumBalanceCard>
        {held.unknownCostCount > 0 && (
          <p className="hint" data-testid="asset-dash-unknown-cost">
            {held.unrealizedGainMinor === null
              ? t('assetDash.noKnownCost')
              : t('assetDash.unknownCost', { count: String(held.unknownCostCount) })}
          </p>
        )}
      </div>

      {data.byKind.length > 0 && (
        <section className="span-6 card" data-testid="asset-dash-kinds" aria-labelledby="ad-kinds">
          <h2 id="ad-kinds" className="card-title">
            {t('assetDash.byKind')}
          </h2>
          {/* Values are never negative, so bars are safe; each beside its own figure. */}
          <figure className="debt-dash-chart" aria-labelledby="ad-kinds-caption">
            <figcaption id="ad-kinds-caption" className="hint">
              {t('assetDash.byKind.hint')}
            </figcaption>
            <ul className="debt-dash-bars">
              {data.byKind.map((k) => (
                <li key={k.kind} data-testid="asset-dash-kind" data-kind={k.kind}>
                  <span className="debt-dash-bar-label">
                    {t(`asset.kind.${k.kind}`)} (
                    {t('assetDash.kindCount', { count: String(k.count) })}
                    ): <AmountText money={money(k.shareMinor)} />
                  </span>
                  <span className="meter" aria-hidden="true">
                    <span
                      className="meter-fill"
                      style={{
                        inlineSize: `${String(Math.round((k.shareMinor / maxKind) * 100))}%`,
                      }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </figure>
        </section>
      )}

      <section
        className={`${data.byKind.length > 0 ? 'span-6' : 'span-12'} card`}
        data-testid="asset-dash-upcoming"
        aria-labelledby="ad-upcoming"
      >
        <h2 id="ad-upcoming" className="card-title">
          {t('assetDash.upcoming')}
        </h2>
        <p className="hint">{t('assetDash.upcoming.hint')}</p>
        {upcoming.rows.length === 0 ? (
          <p className="hint" data-testid="asset-dash-upcoming-none">
            {t('assetDash.upcoming.none')}
          </p>
        ) : (
          <>
            <ul className="home-recent">
              {upcoming.rows.map((row) => (
                <li key={row.key} data-testid="asset-dash-upcoming-row">
                  <TransactionListItem
                    icon="recurring"
                    title={row.title}
                    meta={`${date(row.date)} · ${row.assetName}`}
                    money={money(row.amountMinor)}
                    kind="expense"
                    href={ruleHref(row.ruleId)}
                  />
                </li>
              ))}
            </ul>
            <dl className="facts">
              <Line
                label={t('assetDash.upcoming.total')}
                money={money(upcoming.totalMinor)}
                testId="asset-dash-upcoming-total"
              />
            </dl>
          </>
        )}
      </section>

      <div className="span-12">
        <h2 className="section-title" data-testid="asset-dash-period">
          {t('assetDash.inPeriod')}
        </h2>
        <p className="hint">
          {date(period.from)} – {date(period.to)}. {t('assetDash.inPeriod.note')}
        </p>
      </div>

      <section className="span-6 card" data-testid="asset-dash-operating" aria-labelledby="ad-op">
        <h3 id="ad-op" className="card-title">
          {t('assetDash.operating')}
        </h3>
        <p className="summary-figure" data-testid="asset-dash-net">
          <AmountText money={money(operating.netMinor)} />
        </p>
        <p className="hint">
          {t('assetDash.net')}. {t('assetDash.operating.hint')}
        </p>
        <dl className="facts">
          <Line
            label={t('assetDash.income')}
            money={money(operating.income.grossMinor)}
            testId="asset-dash-income"
          />
          {operating.income.backMinor > 0 && (
            <Line
              label={t('assetDash.incomeReturned')}
              money={money(-operating.income.backMinor)}
              testId="asset-dash-income-returned"
            />
          )}
          <Line
            label={t('assetDash.costs')}
            money={money(operating.expenses.grossMinor)}
            testId="asset-dash-costs"
          />
          {operating.expenses.backMinor > 0 && (
            <Line
              label={t('assetDash.refunds')}
              money={money(-operating.expenses.backMinor)}
              testId="asset-dash-refunds"
            />
          )}
        </dl>
        <p className="actions actions-start">
          <Link
            className="section-link"
            href={historyHref(data.drill.income)}
            data-testid="asset-dash-income-link"
          >
            {t('assetDash.seeIncome')}
          </Link>
          <Link
            className="section-link"
            href={historyHref(data.drill.expenses)}
            data-testid="asset-dash-costs-link"
          >
            {t('assetDash.seeCosts')}
          </Link>
        </p>
      </section>

      <section className="span-6 card" data-testid="asset-dash-sales" aria-labelledby="ad-sales">
        <h3 id="ad-sales" className="card-title">
          {t('assetDash.sales')}
        </h3>
        <p className="hint">{t('assetDash.sales.hint')}</p>
        {sales.lines.length === 0 ? (
          <p className="hint" data-testid="asset-dash-sales-none">
            {t('assetDash.sales.none')}
          </p>
        ) : (
          <>
            {sales.gainMinor !== null && (
              <dl className="facts">
                <Line
                  label={t('assetDash.sales.total')}
                  money={money(sales.gainMinor)}
                  testId="asset-dash-realized"
                />
              </dl>
            )}
            {sales.unknownCostCount > 0 && (
              <p className="hint" data-testid="asset-dash-sales-unknown">
                {t('assetDash.sales.unknown', { count: String(sales.unknownCostCount) })}
              </p>
            )}
            <ul className="family-rows">
              {sales.lines.map((line) => (
                <li key={line.key} className="family-row" data-testid="asset-dash-sale">
                  <div className="family-row-head">
                    <Link className="family-row-name" href={assetHref(line.assetId)}>
                      {line.name}
                    </Link>
                    <span data-testid="asset-dash-sale-gain">
                      {line.gainMinor === null ? (
                        t('asset.costUnavailable')
                      ) : (
                        <AmountText money={money(line.gainMinor)} />
                      )}
                    </span>
                  </div>
                  <p className="hint">
                    {t(`assetDash.sale.${line.kind}`)} · {date(line.date)} ·{' '}
                    {t('assetDash.proceeds')}: <AmountText money={money(line.proceedsMinor)} />
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="span-12 card" data-testid="asset-dash-assets" aria-labelledby="ad-assets">
        <h2 id="ad-assets" className="card-title">
          {t('assetDash.assets')}
        </h2>
        {data.assets.length === 0 ? (
          <p className="hint">{t('assetDash.assets.none')}</p>
        ) : (
          <ul className="family-rows">
            {data.assets.map((row) => (
              <AssetRowView key={row.assetId} row={row} currency={currency} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function AssetRowView({ row, currency }: { row: AssetDashboardRow; currency: CurrencyCode }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const money = (amountMinor: number): Money => ({ currency, amountMinor });
  const valued = formatLocalDate(row.valuedOn, language, dates);
  return (
    <li className="family-row" data-testid="asset-dash-row" data-name={row.name}>
      <div className="family-row-head">
        <Link className="family-row-name" href={assetHref(row.assetId)}>
          <CategoryIcon icon={ASSET_KIND_ICONS[row.kind]} colorKey="t3" /> {row.name}
        </Link>
        <span data-testid="asset-dash-row-share">
          <AmountText money={money(row.shareMinor)} />
        </span>
      </div>
      <p className="hint">
        {t('asset.yourShare', { percent: formatBasisPoints(row.basisPoints) })} ·{' '}
        {t('assetDash.fullValue')}: <AmountText money={money(row.valueMinor)} />
      </p>
      <p className="hint">
        {row.valuedBy === 'valuation'
          ? t('assetDash.valued', { date: valued })
          : t(`assetDash.valuedBy.${row.valuedBy}`, { date: valued })}{' '}
        ·{' '}
        {row.unrealizedGainMinor === null ? (
          <span data-testid="asset-dash-row-gain">{t('asset.costUnavailable')}</span>
        ) : (
          <>
            {t(row.unrealizedGainMinor < 0 ? 'asset.unrealizedLoss' : 'asset.unrealizedGain')}:{' '}
            <span data-testid="asset-dash-row-gain">
              <AmountText money={money(row.unrealizedGainMinor)} />
            </span>
          </>
        )}
      </p>
    </li>
  );
}
