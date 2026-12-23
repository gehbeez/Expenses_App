'use client';

// EP-043 PR D (ADR-031; owner, 2026-12-22): S34 Investments on web. Gold holdings and wallets
// tracked as investments, with totals per currency. Value and unrealized gain cover only what has
// a valuation, and say so; nothing here is income or expense, and no figure is added to a wallet
// total (each holding and wallet is counted once).
import {
  investmentsOverview,
  type HoldingRow,
  type HoldingTotals,
  type InvestmentWalletRow,
  type InvestmentWalletTotals,
} from '@expense-planner/application';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { screenHref } from '../navigation/screenParams.ts';
import { holdingHref, holdingTitle, purityText, tradeHref, ValuationStatusLine } from './parts.tsx';

export const RATES_HREF = '/more/settings/rates/';

export function Fact({
  label,
  testId,
  children,
}: {
  label: string;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <div className="fact">
      <dt className="hint">{label}</dt>
      <dd data-testid={testId}>{children}</dd>
    </div>
  );
}

export function GoldTotalsCard({ total }: { total: HoldingTotals }) {
  const { t } = useLanguage();
  const money = (amountMinor: number) => ({ currency: total.currency, amountMinor });
  const incomplete = total.valued < total.count;
  return (
    <div className="card" data-testid="gold-totals" data-currency={total.currency}>
      <h2 className="card-title">{t('inv.goldTotals', { currency: total.currency })}</h2>
      <dl className="facts">
        <Fact label={t('inv.remainingCost')} testId="gold-total-cost">
          <AmountText money={money(total.remainingCostMinor)} />
        </Fact>
        <Fact
          label={`${t('inv.value')} · ${t('inv.valuedCount', {
            valued: String(total.valued),
            count: String(total.count),
          })}`}
          testId="gold-total-value"
        >
          {total.valued === 0 ? (
            t('inv.status.unavailable')
          ) : (
            <AmountText money={money(total.valueMinor)} />
          )}
        </Fact>
        {total.valued > 0 && (
          <Fact label={t('inv.unrealized')} testId="gold-total-unrealized">
            <AmountText money={money(total.unrealizedGainMinor)} />
          </Fact>
        )}
        <Fact label={t('inv.realized')} testId="gold-total-realized">
          <AmountText money={money(total.realizedGainMinor)} />
        </Fact>
      </dl>
      {incomplete && (
        <p className="notice" role="note" data-testid="gold-total-incomplete">
          {t('inv.incomplete', { valued: String(total.valued), count: String(total.count) })}
        </p>
      )}
      {total.withheld > 0 && (
        <p className="notice" role="note" data-testid="gold-total-withheld">
          {t('inv.withheld', { count: String(total.withheld) })}
        </p>
      )}
      <p className="hint">{t('inv.performanceHint')}</p>
    </div>
  );
}

export function HoldingListRow({ row }: { row: HoldingRow }) {
  const { t } = useLanguage();
  const money = (amountMinor: number) => ({ currency: row.holding.currency, amountMinor });
  return (
    <li
      className="card asset-card"
      data-testid="holding-row"
      data-holding={holdingTitle(row.holding, t)}
    >
      <div className="asset-card-head">
        <CategoryIcon icon="chart" size="md" />
        <Link className="record-title" href={holdingHref(row.holding.id)}>
          {holdingTitle(row.holding, t)}
        </Link>
        <span className="hint">
          {t(`inv.form.${row.holding.form}`)} · {purityText(row.holding.purity, t)}
        </span>
      </div>
      {row.sold ? (
        <p className="hint" data-testid="holding-sold">
          {t('inv.soldState')}
        </p>
      ) : (
        <>
          <dl className="facts">
            <Fact label={t('inv.held')} testId="holding-grams">
              <bdi dir="ltr">{t('inv.grams', { grams: row.grams })}</bdi>
            </Fact>
            <Fact label={t('inv.remainingCost')} testId="holding-cost">
              <AmountText money={money(row.remainingCostMinor)} />
            </Fact>
            {row.valueMinor !== null && (
              <Fact label={t('inv.value')} testId="holding-value">
                <AmountText money={money(row.valueMinor)} />
              </Fact>
            )}
          </dl>
          <ValuationStatusLine
            status={row.status}
            testId="holding-status"
            add={{ href: holdingHref(row.holding.id), label: 'inv.addPrice' }}
          />
        </>
      )}
    </li>
  );
}

export function WalletTotalsCard({ total }: { total: InvestmentWalletTotals }) {
  const { t } = useLanguage();
  const money = (amountMinor: number) => ({ currency: total.costCurrency, amountMinor });
  return (
    <div className="card" data-testid="wallet-inv-totals" data-currency={total.costCurrency}>
      <h2 className="card-title">{t('inv.walletTotals', { currency: total.costCurrency })}</h2>
      <dl className="facts">
        <Fact label={t('inv.cost')} testId="wallet-inv-total-cost">
          <AmountText money={money(total.costMinor)} />
        </Fact>
        <Fact
          label={`${t('inv.valueKnownPart')} · ${t('inv.valuedCount', {
            valued: String(total.valued),
            count: String(total.count),
          })}`}
          testId="wallet-inv-total-value"
        >
          {total.valued === 0 ? (
            t('inv.status.unavailable')
          ) : (
            <AmountText money={money(total.valueMinor)} />
          )}
        </Fact>
        {total.valued > 0 && (
          <Fact label={t('inv.unrealized')} testId="wallet-inv-total-unrealized">
            <AmountText money={money(total.unrealizedGainMinor)} />
          </Fact>
        )}
        <Fact label={t('inv.realized')} testId="wallet-inv-total-realized">
          <AmountText money={money(total.realizedGainMinor)} />
        </Fact>
      </dl>
      {total.valued < total.count && (
        <p className="notice" role="note" data-testid="wallet-inv-total-incomplete">
          {t('inv.incomplete', { valued: String(total.valued), count: String(total.count) })}
        </p>
      )}
      {total.uncosted > 0 && (
        <p className="hint" data-testid="wallet-inv-total-uncosted">
          {t('inv.uncostedHint')}
        </p>
      )}
      {total.incompleteGains && <p className="hint">{t('inv.incompleteGains')}</p>}
    </div>
  );
}

export function InvestmentWalletListRow({ row }: { row: InvestmentWalletRow }) {
  const { t } = useLanguage();
  const period = row.period;
  const quantity = period === null ? 0 : period.costedMinor + period.uncostedMinor;
  return (
    <li className="card asset-card" data-testid="inv-wallet-row" data-wallet={row.wallet.name}>
      <div className="asset-card-head">
        <CategoryIcon icon="wallets" size="md" />
        <Link className="record-title" href={screenHref('walletDetail', { id: row.wallet.id })}>
          {row.wallet.name}
        </Link>
        <span className="hint">
          <bdi dir="ltr">{row.wallet.currency}</bdi>
        </span>
      </div>
      {period !== null && (
        <dl className="facts">
          <Fact label={t('inv.quantity')} testId="inv-wallet-quantity">
            <AmountText money={{ currency: row.wallet.currency, amountMinor: quantity }} />
          </Fact>
          <Fact label={t('inv.cost')} testId="inv-wallet-cost">
            <AmountText money={{ currency: period.costCurrency, amountMinor: period.costMinor }} />
          </Fact>
          {row.costedValueMinor !== null && (
            <Fact label={t('inv.valueKnownPart')} testId="inv-wallet-value">
              <AmountText
                money={{ currency: period.costCurrency, amountMinor: row.costedValueMinor }}
              />
            </Fact>
          )}
          {period.uncostedMinor > 0 && (
            <Fact label={t('inv.uncosted')} testId="inv-wallet-uncosted">
              <AmountText
                money={{ currency: row.wallet.currency, amountMinor: period.uncostedMinor }}
              />
            </Fact>
          )}
        </dl>
      )}
      {row.tracking && (
        <ValuationStatusLine
          status={row.status}
          testId="inv-wallet-status"
          add={{ href: RATES_HREF, label: 'inv.addRate' }}
        />
      )}
    </li>
  );
}

/** S34 (EP-043): gold holdings and investment wallets. */
export function InvestmentsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const view = useQuery({
    queryKey: ['investments', 'overview'],
    queryFn: () => investmentsOverview(deps, active),
  });
  const data = view.data;
  const empty =
    data !== undefined &&
    data.holdings.length === 0 &&
    data.sold.length === 0 &&
    data.wallets.length === 0;
  return (
    <section className="screen" data-screen-id="S34" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S34')}
        </h1>
        {data && !empty && (
          <Link className="button-primary link-button" href={tradeHref('buy')}>
            {t('inv.buyGold')}
          </Link>
        )}
      </div>
      <p className="hint">{t('inv.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty ? (
        <div className="card" data-testid="investments-empty">
          <EmptyState
            icon="chart"
            title={t('inv.empty')}
            action={
              <Link className="button-primary link-button" href={tradeHref('buy')}>
                {t('inv.buyGold')}
              </Link>
            }
          />
          <p className="hint">{t('inv.emptyHint')}</p>
        </div>
      ) : (
        <>
          <h2 className="card-title section-title">{t('inv.gold')}</h2>
          {data!.holdingTotals.map((total) => (
            <GoldTotalsCard key={total.currency} total={total} />
          ))}
          {data!.holdings.length > 0 && (
            <ul className="asset-list" data-testid="holdings">
              {data!.holdings.map((row) => (
                <HoldingListRow key={row.holding.id} row={row} />
              ))}
            </ul>
          )}
          {data!.sold.length > 0 && (
            <details className="card" data-testid="holdings-sold">
              <summary>{t('inv.sold', { count: String(data!.sold.length) })}</summary>
              <ul className="asset-list">
                {data!.sold.map((row) => (
                  <HoldingListRow key={row.holding.id} row={row} />
                ))}
              </ul>
            </details>
          )}
          <h2 className="card-title section-title">{t('inv.wallets')}</h2>
          {data!.wallets.length === 0 ? (
            <p className="hint" data-testid="inv-wallets-empty">
              {t('inv.walletsHint')}
            </p>
          ) : (
            <>
              {data!.walletTotals.map((total) => (
                <WalletTotalsCard key={total.costCurrency} total={total} />
              ))}
              <ul className="asset-list" data-testid="inv-wallets">
                {data!.wallets.map((row) => (
                  <InvestmentWalletListRow key={row.wallet.id} row={row} />
                ))}
              </ul>
            </>
          )}
          <p className="hint">{t('inv.status.manual')}</p>
        </>
      )}
    </section>
  );
}
