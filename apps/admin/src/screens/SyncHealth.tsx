'use client';
// D7: sync health as counts only: no records, no emails.
import type { AdminSyncHealth } from '@expense-planner/contracts';
import { useCallback, useEffect, useState } from 'react';
import { syncHealth, type Answer } from '../api.ts';
import { useLanguage } from '../language.tsx';
import { CallFailed, NotAllowed } from '../Shell.tsx';

export function SyncHealth() {
  const { t, when } = useLanguage();
  const [answer, setAnswer] = useState<Answer<AdminSyncHealth> | null>(null);
  const load = useCallback(() => {
    setAnswer(null);
    void syncHealth().then(setAnswer);
  }, []);
  useEffect(load, [load]);

  return (
    <section aria-labelledby="sync-title">
      <h1 id="sync-title">{t('admin.sync.title')}</h1>
      <p className="muted">{t('admin.sync.hint')}</p>
      {answer === null ? (
        <p role="status">{t('common.loading')}</p>
      ) : !answer.ok ? (
        answer.error === 'FORBIDDEN' ? (
          <NotAllowed />
        ) : (
          <CallFailed onRetry={load} />
        )
      ) : (
        <>
          <dl className="card facts" data-testid="sync-counts">
            <div>
              <dt>{t('admin.sync.synced24h')}</dt>
              <dd data-testid="sync-24h">{answer.value.synced24h}</dd>
            </div>
            <div>
              <dt>{t('admin.sync.synced7d')}</dt>
              <dd data-testid="sync-7d">{answer.value.synced7d}</dd>
            </div>
            <div>
              <dt>{t('admin.sync.suspended')}</dt>
              <dd data-testid="sync-suspended">{answer.value.suspended}</dd>
            </div>
          </dl>
          <div className="card">
            <h2>{t('admin.sync.outcomes')}</h2>
            {Object.keys(answer.value.outcomes24h).length === 0 ? (
              <p className="muted">{t('admin.sync.outcomesNone')}</p>
            ) : (
              <dl className="facts" data-testid="sync-outcomes">
                {Object.entries(answer.value.outcomes24h)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([code, count]) => (
                    <div key={code}>
                      <dt dir="ltr">
                        <code>{code}</code>
                      </dt>
                      <dd data-testid={`outcome-${code}`}>{count}</dd>
                    </div>
                  ))}
              </dl>
            )}
          </div>
          <div className="card">
            <h2>{t('admin.sync.refusals')}</h2>
            {answer.value.latestRefusals.length === 0 ? (
              <p className="muted">{t('admin.sync.refusalsNone')}</p>
            ) : (
              <div className="table-wrap">
                <table data-testid="sync-refusals">
                  <thead>
                    <tr>
                      <th scope="col">{t('admin.sync.at')}</th>
                      <th scope="col">{t('admin.sync.code')}</th>
                      <th scope="col">{t('admin.sync.account')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {answer.value.latestRefusals.map((r) => (
                      <tr key={`${r.accountId}-${r.at}`}>
                        <td>{when(r.at)}</td>
                        <td dir="ltr">
                          <code>{r.code ?? ''}</code>
                        </td>
                        <td dir="ltr">
                          <code>{r.accountId}</code>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
