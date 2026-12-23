'use client';

import {
  moveWallet,
  restoreWallet,
  walletOverview,
  type WalletSummary,
  walletBalanceView,
} from '@expense-planner/application';
import type { CombinedEstimate } from '@expense-planner/domain';
import { formatAmount, formatLocalDate, toIsolatedText } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Icon } from '../components/Icon.tsx';
import { WalletCard } from '../components/selectors.tsx';
import { EmptyState } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { ProblemText, problemOf, type Problem } from './parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { walletHref } from '../transactions/parts.ts';

/**
 * S06 wallet list (EP-009; Batch 1): a summary card per currency (D1), then wallet cards
 * grouped Active and Archived, each with Move up and Move down. Balances come from the
 * ledger; no currency is combined without a rate.
 */
export function WalletsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [problem, setProblem] = useState<Problem | null>(null);
  const overview = useQuery({
    queryKey: ['wallets', 'overview'],
    queryFn: () => walletOverview(active),
  });

  const act = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) => setProblem(problemOf(error)));
  };

  const list = (items: WalletSummary[], archived = false) => (
    <ul className="wallet-list wallet-grid">
      {items.map(({ wallet, balanceMinor }, index) => (
        <li key={wallet.id} className="wallet-row" data-wallet={wallet.name}>
          <WalletCard
            name={wallet.name}
            type={wallet.type}
            currency={wallet.currency}
            view={walletBalanceView(wallet.type, balanceMinor)}
            archived={archived}
            href={walletHref(wallet.id)}
          />
          <div className="wallet-move">
            <button
              type="button"
              className="icon-target"
              aria-label={t('wallets.moveUp', { name: wallet.name })}
              disabled={index === 0}
              onClick={() => act(() => moveWallet(deps, active, wallet.id, 'up'))}
            >
              <Icon name="chevronUp" size={20} />
            </button>
            <button
              type="button"
              className="icon-target"
              aria-label={t('wallets.moveDown', { name: wallet.name })}
              disabled={index === items.length - 1}
              onClick={() => act(() => moveWallet(deps, active, wallet.id, 'down'))}
            >
              <Icon name="chevronDown" size={20} />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <section className="screen screen-wide" data-screen-id="S06" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S06')}
        </h1>
        <Link className="button-primary link-button" href="/wallets/new/">
          {t('wallets.add')}
        </Link>
      </div>
      <ProblemText problem={problem} />
      {overview.isPending && <p role="status">{t('common.loading')}</p>}
      {overview.isError && (
        <ScreenError message={t('error.generic')} onRetry={() => void overview.refetch()} />
      )}
      {overview.data && (
        <>
          {overview.data.totals.length > 0 && (
            <section className="wallets-summary" aria-labelledby="wallets-summary-title">
              <h2 id="wallets-summary-title" className="visually-hidden">
                {t(
                  overview.data.totals.some((x) => x.owedMinor !== null)
                    ? 'wallets.totalsWithOwed'
                    : 'wallets.totals',
                )}
              </h2>
              <ul className="wallets-summary-list" data-testid="totals">
                {overview.data.totals.map(
                  ({ currency, totalMinor, owedMinor, availableCashMinor, investmentMinor }) => (
                    <li key={currency} className="balance-card wallets-summary-card">
                      <p className="balance-card-label">
                        {t('wallets.total')} · <bdi dir="ltr">{currency}</bdi>
                      </p>
                      <p className="balance-card-amount">
                        <AmountText money={{ currency, amountMinor: totalMinor }} />
                      </p>
                      <dl className="balance-card-lines">
                        <div>
                          <dt>{t('dash.availableCash')}</dt>
                          <dd>
                            <AmountText money={{ currency, amountMinor: availableCashMinor }} />
                          </dd>
                        </div>
                        {investmentMinor !== null && (
                          <div data-testid="total-investment">
                            <dt>{t('dash.investment')}</dt>
                            <dd>
                              <AmountText money={{ currency, amountMinor: investmentMinor }} />
                            </dd>
                          </div>
                        )}
                        {owedMinor !== null && (
                          <div className="total-owed" data-testid="total-owed">
                            <dt>{t('wallet.amountOwed')}</dt>
                            <dd>
                              <AmountText money={{ currency, amountMinor: owedMinor }} />
                            </dd>
                          </div>
                        )}
                      </dl>
                    </li>
                  ),
                )}
              </ul>
              <Estimate estimate={overview.data.estimate} />
            </section>
          )}
          {overview.data.active.length === 0 && overview.data.archived.length === 0 && (
            // The screen's Add wallet is the one action (EP-093).
            <div className="card">
              <EmptyState icon="wallets" title={t('wallets.empty')} />
            </div>
          )}
          {overview.data.active.length > 0 && (
            <section aria-labelledby="wallets-active">
              <h2 id="wallets-active" className="section-title">
                {t('wallets.active')} ({overview.data.active.length})
              </h2>
              {list(overview.data.active)}
            </section>
          )}
          {overview.data.archived.length > 0 && (
            <details className="card">
              <summary className="card-title">
                {t('wallets.archived')} ({overview.data.archived.length})
              </summary>
              {list(overview.data.archived, true)}
            </details>
          )}
          {overview.data.deleted.length > 0 && (
            <details className="card">
              <summary className="card-title">
                {t('wallets.deleted')} ({overview.data.deleted.length})
              </summary>
              <ul className="wallet-list">
                {overview.data.deleted.map((wallet) => (
                  <li key={wallet.id} className="wallet-row">
                    <span className="wallet-name">{wallet.name}</span>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => act(() => restoreWallet(deps, active, wallet))}
                    >
                      {t('wallets.restore', { name: wallet.name })}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

/** EP-030: the totals combined at the user's rates, always labelled as an estimate (ADR-001). */
export function Estimate({ estimate }: { estimate: CombinedEstimate }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  if (estimate.status === 'notNeeded') return null;
  if (estimate.status === 'missingRates') {
    return (
      <p className="hint" data-testid="estimate-missing">
        {t('wallets.estimate.missing', { currencies: estimate.missing.join(', ') })}{' '}
        <Link href="/more/settings/rates/">{t('settings.rates')}</Link>
      </p>
    );
  }
  return (
    <div className="estimate" data-testid="estimate">
      <p>
        {t('wallets.estimate', {
          amount: toIsolatedText(formatAmount(estimate.total, language)),
        })}
      </p>
      <ul className="hint">
        {estimate.rates.map((line) => (
          <li key={line.currency}>
            {t('wallets.estimate.line', {
              currency: line.currency,
              rate: line.rate,
              date: formatLocalDate(line.setOn, language, dates),
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}
