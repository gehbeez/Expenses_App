'use client';

import {
  entryDetail,
  voidEntry,
  type EntryDetail,
  type EntryRef,
} from '@expense-planner/application';
import { formatDateTime } from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { TX_MESSAGES, detailHref, editorHref, txProblemOf, type TxProblem } from './parts.ts';

/** S05 transaction detail (EP-010). */
export function TransactionDetailScreen() {
  const params = useSearchParams();
  const type = params.get('type') === 'transfer' ? 'transfer' : 'transaction';
  const ref: EntryRef = { type, id: params.get('id') ?? '' };
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['transactions', 'detail', ref.type, ref.id],
    queryFn: () => entryDetail(active, ref),
  });
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S05">
        <h1 className="screen-title">{t('screen.S05')}</h1>
        <p className="field-error" role="alert">
          {t(TX_MESSAGES[txProblemOf(detail.error)])}
        </p>
      </section>
    );
  }
  return <DetailView detail={detail.data} entry={ref} />;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="fact">
      <dt className="hint">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function DetailView({ detail, entry }: { detail: EntryDetail; entry: EntryRef }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<TxProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => deps.ids.newId());
  const when = (instant: string, tz: string) => formatDateTime(instant, tz, language);

  const record = detail.type === 'transfer' ? detail.transfer : detail.transaction;
  const title =
    detail.type === 'transfer'
      ? t('tx.type.transfer')
      : t(detail.transaction.kind === 'income' ? 'tx.type.income' : 'tx.type.expense');

  return (
    <section className="screen" data-screen-id="S05" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {title}
      </h1>
      <p className="badges">
        {detail.edited && <span className="badge">{t('tx.edited')}</span>}
        {detail.voided && <span className="badge badge-voided">{t('tx.voided')}</span>}
      </p>

      <div className="card">
        <p className="balance" data-testid="detail-amount">
          {detail.type === 'transfer' ? (
            <AmountText
              money={{
                currency: detail.transfer.sourceCurrency,
                amountMinor: detail.transfer.sourceAmountMinor,
              }}
            />
          ) : (
            <AmountText
              money={{
                currency: detail.transaction.currency,
                amountMinor: detail.transaction.amountMinor,
              }}
              kind={detail.transaction.kind}
            />
          )}
        </p>
        <dl className="facts">
          {detail.type === 'transfer' ? (
            <>
              <Fact label={t('tx.source')}>{detail.source?.name ?? '—'}</Fact>
              <Fact label={t('tx.destination')}>{detail.destination?.name ?? '—'}</Fact>
              {detail.transfer.sourceCurrency !== detail.transfer.destinationCurrency && (
                <>
                  <Fact label={t('tx.received')}>
                    <AmountText
                      money={{
                        currency: detail.transfer.destinationCurrency,
                        amountMinor: detail.transfer.destinationAmountMinor,
                      }}
                    />
                  </Fact>
                  {detail.transfer.rate && (
                    <Fact label={t('tx.type.transfer')}>
                      <span data-testid="rate">
                        {t('tx.rate', {
                          from: detail.transfer.sourceCurrency,
                          rate: detail.transfer.rate,
                          to: detail.transfer.destinationCurrency,
                        })}
                      </span>
                    </Fact>
                  )}
                </>
              )}
              {detail.fee && (
                <Fact label={t('tx.fee')}>
                  <AmountText
                    money={{ currency: detail.fee.currency, amountMinor: detail.fee.amountMinor }}
                  />
                </Fact>
              )}
            </>
          ) : (
            <>
              <Fact label={t('tx.wallet')}>{detail.wallet?.name ?? '—'}</Fact>
              <Fact label={t('tx.category')}>{detail.category?.fullName ?? '—'}</Fact>
              {detail.transaction.priority && (
                <Fact label={t('tx.priority')}>{t(`priority.${detail.transaction.priority}`)}</Fact>
              )}
              {!detail.transaction.affectsBalance && (
                <Fact label={t('tx.exclude')}>{t('tx.excluded')}</Fact>
              )}
            </>
          )}
          <Fact label={t('tx.dateTime')}>{when(record.occurredAt, record.occurredTz)}</Fact>
          {record.note && <Fact label={t('tx.note')}>{record.note}</Fact>}
        </dl>
        <details data-testid="audit-information">
          <summary>{t('tx.audit')}</summary>
          <dl className="facts">
            <Fact label={t('tx.created')}>{when(record.createdAt, record.occurredTz)}</Fact>
            {detail.edited && (
              <Fact label={t('tx.updated')}>{when(record.updatedAt, record.occurredTz)}</Fact>
            )}
            <Fact label={t('tx.sync')}>{t('tx.localOnly')}</Fact>
          </dl>
        </details>
      </div>

      {detail.type === 'transaction' && detail.feeOfTransferId && (
        <p className="hint">
          {t('tx.feeOf')}{' '}
          <Link href={detailHref({ type: 'transfer', id: detail.feeOfTransferId })}>
            {t('tx.openTransfer')}
          </Link>
        </p>
      )}

      {problem === 'conflict' && (
        <div role="alert" className="card notice">
          <p>{t('tx.error.conflict')}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setProblem(null);
              void queryClient.invalidateQueries({ queryKey: ['transactions'] });
            }}
          >
            {t('startup.reloadAction')}
          </button>
        </div>
      )}
      {problem !== null && problem !== 'conflict' && (
        <p className="field-error" role="alert">
          {t(TX_MESSAGES[problem])}
        </p>
      )}

      <div className="actions actions-start">
        {!detail.voided && !(detail.type === 'transaction' && detail.feeOfTransferId) && (
          <Link
            className="button-secondary link-button"
            href={editorHref({ action: 'edit', ref: entry })}
          >
            {t('tx.edit')}
          </Link>
        )}
        <Link
          className="button-secondary link-button"
          href={editorHref({ action: 'duplicate', ref: entry })}
        >
          {t('tx.duplicate')}
        </Link>
        {!detail.voided && !(detail.type === 'transaction' && detail.feeOfTransferId) && (
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setConfirming(true);
              setKey(deps.ids.newId());
            }}
          >
            {t('tx.delete')}
          </button>
        )}
      </div>

      {confirming && (
        <div className="card notice" role="alertdialog" aria-labelledby="delete-text">
          <p id="delete-text">{t('tx.deleteConfirm')}</p>
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setProblem(null);
                voidEntry(deps, active, detail, key)
                  .then(() => setConfirming(false))
                  .catch((e: unknown) => setProblem(txProblemOf(e)))
                  .finally(() => setBusy(false));
              }}
            >
              {t('tx.delete')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
