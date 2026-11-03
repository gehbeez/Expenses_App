'use client';

import {
  moveWallet,
  restoreWallet,
  walletOverview,
  type WalletSummary,
} from '@expense-planner/application';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ProblemText, problemOf, type Problem } from './parts.tsx';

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
      {items.map(({ wallet, balanceMinor }, index) => (
        <li key={wallet.id} className="wallet-row" data-wallet={wallet.name}>
          <Link className="wallet-card" href={`/wallets/detail/?id=${wallet.id}`}>
            <span className="wallet-name">{wallet.name}</span>
            <span className="wallet-meta">
              {t(`walletType.${wallet.type}`)} · <bdi dir="ltr">{wallet.currency}</bdi>
            </span>
            <AmountText money={{ currency: wallet.currency, amountMinor: balanceMinor }} />
            {balanceMinor < 0 && <span className="badge-warning">{t('wallets.negative')}</span>}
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
      ))}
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
        <p className="field-error" role="alert">
          {t('error.generic')}
        </p>
      )}
      {overview.data && (
        <>
          {overview.data.totals.length > 0 && (
            <div className="card">
              <h2 className="card-title">{t('wallets.totals')}</h2>
              <ul className="amount-list" data-testid="totals">
                {overview.data.totals.map(({ currency, totalMinor }) => (
                  <li key={currency}>
                    <AmountText money={{ currency, amountMinor: totalMinor }} />
                  </li>
                ))}
              </ul>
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
