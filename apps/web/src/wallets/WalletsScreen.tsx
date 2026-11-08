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
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ProblemText, problemOf, type Problem } from './parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';

/** S06 wallet list (EP-009): balances from the ledger, totals per currency. */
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

  const list = (items: WalletSummary[]) => (
    <ul className="wallet-list">
      {items.map(({ wallet, balanceMinor }, index) => {
        const view = walletBalanceView(wallet.type, balanceMinor);
        return (
          <li key={wallet.id} className="wallet-row" data-wallet={wallet.name}>
            <Link className="wallet-card" href={`/wallets/detail/?id=${wallet.id}`}>
              <span className="wallet-name">{wallet.name}</span>
              <span className="wallet-meta">
                {t(`walletType.${wallet.type}`)} · <bdi dir="ltr">{wallet.currency}</bdi>
              </span>
              {view.label !== 'balance' && (
                <span className="wallet-meta" data-testid="balance-label">
                  {t(view.label === 'amountOwed' ? 'wallet.amountOwed' : 'wallet.creditBalance')}
                </span>
              )}
              <AmountText money={{ currency: wallet.currency, amountMinor: view.amountMinor }} />
              {view.warnNegative && <span className="badge-warning">{t('wallets.negative')}</span>}
            </Link>
            <div className="wallet-move">
              <button
                type="button"
                className="icon-button"
                aria-label={t('wallets.moveUp', { name: wallet.name })}
                disabled={index === 0}
                onClick={() => act(() => moveWallet(deps, active, wallet.id, 'up'))}
              >
                <span aria-hidden="true">↑</span>
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t('wallets.moveDown', { name: wallet.name })}
                disabled={index === items.length - 1}
                onClick={() => act(() => moveWallet(deps, active, wallet.id, 'down'))}
              >
                <span aria-hidden="true">↓</span>
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <section className="screen" data-screen-id="S06" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S06')}
        </h1>
        <Link className="button-primary" href="/wallets/new/">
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
            <div className="card">
              <h2 className="card-title">
                {t(
                  overview.data.totals.some((x) => x.owedMinor !== null)
                    ? 'wallets.totalsWithOwed'
                    : 'wallets.totals',
                )}
              </h2>
              <ul className="amount-list" data-testid="totals">
                {overview.data.totals.map(({ currency, totalMinor, owedMinor }) => (
                  <li key={currency}>
                    <AmountText money={{ currency, amountMinor: totalMinor }} />
                    {owedMinor !== null && (
                      <span className="hint total-owed" data-testid="total-owed">
                        {t('wallet.amountOwed')}:{' '}
                        <AmountText money={{ currency, amountMinor: owedMinor }} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <Estimate estimate={overview.data.estimate} />
            </div>
          )}
          {overview.data.active.length === 0 && overview.data.archived.length === 0 && (
            <p className="empty">{t('wallets.empty')}</p>
          )}
          {list(overview.data.active)}
          {overview.data.archived.length > 0 && (
            <details className="card">
              <summary className="card-title">
                {t('wallets.archived')} ({overview.data.archived.length})
              </summary>
              {list(overview.data.archived)}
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
function Estimate({ estimate }: { estimate: CombinedEstimate }) {
  const { t, language } = useLanguage();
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
              date: formatLocalDate(line.setOn, language),
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}
