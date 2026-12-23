'use client';

// EP-062 (S26; Release 2 plan, D7): price analytics on web. Read only. Prices come from confirmed
// receipts (ADR-053), as on S32, and each card compares one product in one currency and comparable
// unit: nothing is converted between currencies or between units of different measures.
import {
  CURRENCY_DASHBOARD_RULES,
  priceDashboard,
  type PriceDashboard,
  type PriceDashboardRow,
} from '@expense-planner/application';
import type { CurrencyCode, Money } from '@expense-planner/contracts';
import { formatLocalDate, unitLabel, unitPriceText } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useServices } from '../app-state/AppProvider.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { EmptyState, FinancialTrendChart } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { merchantHref, productHref, productsHref } from './parts.ts';

function PriceCard({ row }: { row: PriceDashboardRow }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const { product, group } = row;
  const money = (amountMinor: number): Money => ({ currency: group.currency, amountMinor });
  const per = (amountMinor: number) =>
    unitPriceText(money(amountMinor), group.displayUnit, language);
  const unit = group.displayUnit === null ? null : unitLabel(group.displayUnit, language);
  return (
    <div
      className="card"
      data-testid="price-dash-row"
      data-product-id={product.id}
      data-group={group.group}
    >
      <h2 className="card-title">
        <Link href={productHref(product.id)}>{product.name}</Link>
        {unit !== null && ` · ${unit}`}
      </h2>
      <dl className="facts">
        <div>
          <dt>{t('product.latest')}</dt>
          <dd data-testid="price-dash-latest">
            {per(group.latest.perUnitMinor)} · {formatLocalDate(group.latest.date, language, dates)}
          </dd>
        </div>
        <div>
          <dt>{t('product.lowest')}</dt>
          <dd data-testid="price-dash-lowest">
            {per(group.lowest.perUnitMinor)} · {formatLocalDate(group.lowest.date, language, dates)}
          </dd>
        </div>
        {group.changeMinor !== null && (
          <div>
            <dt>{t('product.change')}</dt>
            <dd data-testid="price-dash-change">
              {group.changeMinor === 0
                ? t('product.change.none')
                : t(group.changeMinor > 0 ? 'product.change.up' : 'product.change.down', {
                    amount: per(Math.abs(group.changeMinor)),
                  })}
            </dd>
          </div>
        )}
      </dl>
      {group.points.length > 1 && (
        <FinancialTrendChart
          title={t('priceDash.trend')}
          points={group.points.map((p, i) => ({
            key: `${p.receiptId}-${i}`,
            label: formatLocalDate(p.date, language, dates),
            money: money(p.perUnitMinor),
          }))}
        />
      )}
      <h3 className="section-title">{t('priceDash.byMerchant')}</h3>
      <ul className="history" data-testid="price-dash-merchants">
        {row.merchants.map((m) => (
          <li
            key={m.merchantId ?? 'none'}
            className="history-item"
            data-testid="price-dash-merchant"
          >
            <span className="history-label">
              {m.merchantId !== null ? (
                <Link href={merchantHref(m.merchantId)}>{m.merchantName}</Link>
              ) : (
                t('product.noMerchant')
              )}
            </span>
            <span className="history-delta" data-testid="price-dash-merchant-lowest">
              {per(m.lowest.perUnitMinor)}
            </span>
            <span className="hint">
              {t('priceDash.merchantLatest', { price: per(m.latest.perUnitMinor) })} ·{' '}
              {t('priceDash.purchases', { count: String(m.count) })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PricesView({ view }: { view: PriceDashboard }) {
  const { t } = useLanguage();
  return (
    <>
      {view.elsewhere > 0 && (
        <p className="notice" role="note" data-testid="price-dash-elsewhere">
          {t('priceDash.elsewhere', { count: String(view.elsewhere) })}
        </p>
      )}
      <div className="page-grid">
        {view.rows.map((row) => (
          <PriceCard key={`${row.product.id}-${row.group.group}`} row={row} />
        ))}
      </div>
    </>
  );
}

/** S26 (EP-062): price trends and the lowest price at each merchant, per product and unit. */
export function PriceOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [filters, setFilters] = useDashboardFilters('priceOverview', CURRENCY_DASHBOARD_RULES);
  const view = useQuery({
    queryKey: ['dashboard', 'prices', filters.currency],
    queryFn: () => priceDashboard(deps, active, { currency: filters.currency }),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <section className="screen screen-wide" data-screen-id="S26" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S26')}
      </h1>
      <ConflictBanner />
      <p className="hint">{t('priceDash.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data === null || data === undefined ? (
        <div className="card" data-testid="price-dash-empty">
          <EmptyState
            icon="basket"
            title={t('priceDash.empty')}
            action={
              <Link className="button-primary link-button" href={productsHref}>
                {t('priceDash.openProducts')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {data.currencies.length > 1 && (
            <div className="field">
              <label className="label" htmlFor="price-dash-currency">
                {t('nw.currency')}
              </label>
              <select
                id="price-dash-currency"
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
          <PricesView view={data} />
        </>
      )}
    </section>
  );
}
