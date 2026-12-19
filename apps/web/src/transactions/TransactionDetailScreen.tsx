'use client';
import { merchantHref } from '../merchants/parts.ts';
import { assetHref } from '../assets/parts.ts';
import { cardLabel, personDisplayName } from '@expense-planner/ui';

import {
  deletePurchase,
  entryDetail,
  sharePercentText,
  voidEntry,
  voidTransferWithFeeRefunds,
  type EntryDetail,
  type EntryRef,
} from '@expense-planner/application';
import {
  formatDateTime,
  formatLocalDate,
  type ActionBinding,
  type CategoryLook,
} from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { CategoryIcon } from '../components/premium.tsx';
import { debtHref, personHref, returnHref } from '../debts/parts.ts';
import { LabelFacts } from '../tags/LabelFacts.tsx';
import { ruleEditorHref } from '../recurring/parts.ts';
import { RecordConflicts } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { UnsavedLinksNotice } from './UnsavedLinksNotice.tsx';
import { NewerVersionNotice } from '../sync/NewerVersionNotice.tsx';
import { useDates } from '../language/useDates.ts';
import { RefundDetailScreen } from '../refunds/RefundScreens.tsx';
import {
  TX_MESSAGES,
  detailHref,
  editorHref,
  refundHref,
  incomeReturnHref,
  receiptHref,
  txProblemOf,
  type TxProblem,
} from './parts.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { EntryNotFound } from './EntryNotFound.tsx';
import { useScreenParams } from '../navigation/screenParams.ts';
import { runBound, useRecordAction } from '../navigation/recordIdentity.tsx';
import { PhotosSection } from '../photos/Photos.tsx';

/** S05 transaction detail (EP-010). */
export function TransactionDetailScreen() {
  const { type, id } = useScreenParams('transaction');
  if (id === undefined) return <EntryNotFound refund={type === 'refund'} />;
  if (type === 'refund') return <RefundDetailScreen id={id} />;
  return (
    <EntryDetailScreen entry={{ type: type === 'transfer' ? 'transfer' : 'transaction', id }} />
  );
}

function EntryDetailScreen({ entry: ref }: { entry: EntryRef }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['transactions', 'detail', ref.type, ref.id],
    queryFn: () => entryDetail(active, ref),
  });
  if (detail.isError && txProblemOf(detail.error) === 'notFound') {
    return <EntryNotFound refund={false} />;
  }
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S05">
        <h1 className="screen-title">{t('screen.S05')}</h1>
        <ScreenError
          message={t(TX_MESSAGES[txProblemOf(detail.error)])}
          onRetry={() => void detail.refetch()}
        />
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
  const dates = useDates();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  // EP-017 (D9): on a payment of a purchase, Delete asks "This payment" or "Whole purchase".
  const purchase = detail.type === 'transaction' ? detail.purchase : null;
  const receipt = detail.type === 'transaction' ? detail.receipt : null;
  const isExpense = detail.type === 'transaction' && detail.transaction.kind === 'expense';
  // Whole purchase is refused while a payment has an active refund; then only this payment.
  const purchaseChoice = purchase !== null && purchase.liveCount > 1 && !purchase.hasRefunds;
  const [problem, setProblem] = useState<TxProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => deps.ids.newId());
  const when = (instant: string, tz: string) => formatDateTime(instant, tz, language, dates);

  const record = detail.type === 'transfer' ? detail.transfer : detail.transaction;
  // EP-107 remediation: Delete is bound to this record when it opens, and checked before it runs.
  const action = useRecordAction(record.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  // ADR-025: the user confirms that the fee's refunds are deleted with the transfer.
  const withFeeRefunds = detail.type === 'transfer' && (detail.feeRefunds?.refundedMinor ?? 0) > 0;
  const refunds = detail.type === 'transaction' ? detail.refunds : null;
  // ADR-050 (EP-116): what was returned of an income.
  const incomeReturns = detail.type === 'transaction' ? detail.incomeReturns : null;
  const title =
    detail.type === 'transfer'
      ? t('tx.type.transfer')
      : t(detail.transaction.kind === 'income' ? 'tx.type.income' : 'tx.type.expense');
  const looks = useCategoryLooks();
  // The category's icon and S11 colour; a transfer, or a category not found, gets a type icon.
  const look: CategoryLook | undefined =
    detail.type === 'transaction' && detail.category
      ? looks.get(detail.category.category.id)
      : undefined;
  const icon =
    look?.icon ??
    (detail.type === 'transfer'
      ? 'transfer'
      : detail.transaction.kind === 'income'
        ? 'income'
        : 'expense');
  // EP-048: a split shows "Split" under its type, and its lines below.
  const split = detail.type === 'transaction' ? detail.split : null;
  const subtitle =
    detail.type === 'transfer'
      ? `${detail.source?.name ?? '—'} → ${detail.destination?.name ?? '—'}`
      : split
        ? t('txlist.split')
        : (detail.category?.fullName ?? null);

  return (
    <section className="screen" data-screen-id="S05" aria-labelledby="screen-title">
      <RecordConflicts id={record.id} />
      <NewerVersionNotice id={record.id} />
      {detail.type === 'transaction' && <UnsavedLinksNotice transactionId={record.id} />}

      {/* Batch 2: the record at a glance, then its facts (spec 5.8). */}
      <div className="card detail-hero">
        <CategoryIcon icon={icon} colorKey={look?.key} size="lg" />
        <div className="detail-hero-text">
          <h1 id="screen-title" className="screen-title">
            {title}
          </h1>
          {subtitle !== null && <p className="detail-hero-subtitle">{subtitle}</p>}
          {(detail.edited || detail.voided) && (
            <p className="badges">
              {detail.edited && <span className="badge">{t('tx.edited')}</span>}
              {detail.voided && <span className="badge badge-voided">{t('tx.voided')}</span>}
            </p>
          )}
        </div>
        <p className="detail-hero-amount" data-testid="detail-amount">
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
      </div>

      <div className="card">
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
              {split ? (
                <Fact label={t('tx.split.facts')}>
                  <ul className="split-facts" data-testid="split-facts">
                    {split.map((line, i) => (
                      <li key={i}>
                        <span>{line.category?.fullName ?? t('txlist.noCategory')}</span>{' '}
                        <AmountText
                          money={{
                            currency: detail.transaction.currency,
                            amountMinor: line.amountMinor,
                          }}
                        />
                        {line.note && <span className="note-preview">{line.note}</span>}
                      </li>
                    ))}
                  </ul>
                </Fact>
              ) : (
                <Fact label={t('tx.category')}>{detail.category?.fullName ?? '—'}</Fact>
              )}
              {detail.transaction.priority && (
                <Fact label={t('tx.priority')}>{t(`priority.${detail.transaction.priority}`)}</Fact>
              )}
              {!detail.transaction.affectsBalance && (
                <Fact label={t('tx.exclude')}>{t('tx.excluded')}</Fact>
              )}
              {detail.person && (
                <Fact label={t('tx.person.with')}>
                  <Link href={personHref(detail.person.id)}>
                    {personDisplayName(detail.person.name, detail.personIsSelf, language)}
                  </Link>
                </Fact>
              )}
              <LabelFacts tags={detail.tags} event={detail.event} />
              {/* EP-045 (ADR-053): its merchant, linking to S31. */}
              {detail.merchant && (
                <Fact label={t('detail.merchant')}>
                  <Link href={merchantHref(detail.merchant.id)} data-testid="detail-merchant">
                    {detail.merchant.name}
                  </Link>
                </Fact>
              )}
              {/* EP-042 (A7): the asset it is for, linking to S33. */}
              {detail.asset && (
                <Fact label={t('tx.asset')}>
                  <Link href={assetHref(detail.asset.id)} data-testid="detail-asset">
                    {detail.asset.name}
                  </Link>
                </Fact>
              )}
              {/* EP-040: who it is for, each with their part; Needs review never rescales (D7). */}
              {detail.forShares.length > 0 && (
                <Fact label={t('for.facts')}>
                  <ul className="plain-list" data-testid="for-facts">
                    {detail.forShares.map((share) => (
                      <li key={share.personId}>
                        <Link href={personHref(share.personId)}>
                          {personDisplayName(share.name, share.isSelf, language)}
                        </Link>
                        {share.archived && ` (${t('family.archived')})`}
                        {share.shareBp !== null && ` · ${sharePercentText(share.shareBp)}%`} ·{' '}
                        <AmountText
                          money={{
                            currency: detail.transaction.currency,
                            amountMinor: share.partMinor,
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                  {detail.forStatus === 'needsReview' && (
                    <p className="badge-warning" role="note" data-testid="for-needs-review">
                      {t('for.needsReview')}{' '}
                      <AmountText
                        money={{
                          currency: detail.transaction.currency,
                          amountMinor: detail.unallocatedMinor,
                        }}
                      />{' '}
                      {detail.transaction.status === 'posted' && (
                        <Link
                          href={editorHref({
                            action: 'edit',
                            ref: { type: 'transaction', id: detail.transaction.id },
                          })}
                        >
                          {t('for.fix')}
                        </Link>
                      )}
                    </p>
                  )}
                </Fact>
              )}
              {detail.card && (
                <Fact label={t('card.paidWith.fact')}>
                  <span data-testid="card-fact">{cardLabel(detail.card, language)}</span>
                </Fact>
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

      {receipt && (
        <div className="card" data-testid="receipt-card">
          <h2 className="card-title">{t('receipt.title')}</h2>
          <p>
            {receipt.merchantName !== null && <span>{receipt.merchantName} · </span>}
            <span>{t('receipt.items', { n: String(receipt.itemCount) })}</span>{' '}
            <span
              className={receipt.state === 'needsReview' ? 'badge badge-warning' : 'badge'}
              data-testid="receipt-card-state"
            >
              {t(`receipt.state.${receipt.state}`)}
            </span>
          </p>
          {receipt.state === 'needsReview' && (
            <p className="hint">{t('receipt.needsReviewHint')}</p>
          )}
          <Link
            className="button-secondary button-compact link-button"
            href={receiptHref(record.id)}
          >
            {t('receipt.open')}
          </Link>
        </div>
      )}

      {purchase && detail.type === 'transaction' && (
        <div className="card" data-testid="purchase-section">
          <h2 className="card-title">
            {t('purchase.section', {
              n: String(purchase.position),
              count: String(purchase.payments.length),
            })}
          </h2>
          <ul className="history">
            {purchase.payments.map((p) => (
              <li
                key={p.transaction.id}
                className="history-item"
                data-testid="purchase-payment"
                data-voided={p.transaction.status === 'void' || undefined}
              >
                {p.transaction.id === record.id ? (
                  <span className="history-label">
                    {p.walletName} ({t('purchase.thisPayment')})
                  </span>
                ) : (
                  <Link
                    className="history-label"
                    href={detailHref({ type: 'transaction', id: p.transaction.id })}
                  >
                    {p.walletName}
                  </Link>
                )}
                <span className="history-delta">
                  <AmountText
                    money={{
                      currency: p.transaction.currency,
                      amountMinor: p.transaction.amountMinor,
                    }}
                  />
                </span>
                {p.transaction.status === 'void' && (
                  <span className="hint">
                    <span className="badge badge-voided">{t('tx.voided')}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {purchase.deleted && (
            <p data-testid="purchase-deleted">
              <span className="badge badge-voided">{t('purchase.deleted')}</span>{' '}
              <span className="hint">{t('purchase.deletedHint')}</span>
            </p>
          )}
          <dl className="facts">
            {purchase.deleted ? (
              <Fact label={t('purchase.deletedOriginal')}>
                <span data-testid="purchase-deleted-original">
                  <AmountText
                    money={{
                      currency: detail.transaction.currency,
                      amountMinor: purchase.deletedOriginalMinor,
                    }}
                  />
                </span>
              </Fact>
            ) : (
              <Fact label={t('purchase.original')}>
                <span data-testid="purchase-original">
                  <AmountText
                    money={{
                      currency: detail.transaction.currency,
                      amountMinor: purchase.originalMinor,
                    }}
                  />
                </span>
              </Fact>
            )}
            {!purchase.deleted && purchase.refundedMinor > 0 && (
              <>
                <Fact label={t('purchase.refunded')}>
                  <AmountText
                    money={{
                      currency: detail.transaction.currency,
                      amountMinor: purchase.refundedMinor,
                    }}
                  />
                </Fact>
                <Fact label={t('purchase.net')}>
                  <span data-testid="purchase-net">
                    <AmountText
                      money={{
                        currency: detail.transaction.currency,
                        amountMinor: purchase.netMinor,
                      }}
                    />
                  </span>
                </Fact>
              </>
            )}
          </dl>
        </div>
      )}

      <PhotosSection subject={{ kind: detail.type, id: record.id }} />

      {refunds && refunds.refunds.length > 0 && (
        <div className="card" data-testid="refund-summary">
          <h2 className="card-title">{t('refund.section')}</h2>
          <dl className="facts">
            <Fact label={t('refund.refunded')}>
              <span data-testid="refunded">
                <AmountText
                  money={{ currency: refunds.currency, amountMinor: refunds.refundedMinor }}
                />
              </span>
            </Fact>
            <Fact label={t('refund.refundable')}>
              <span data-testid="refundable">
                <AmountText
                  money={{ currency: refunds.currency, amountMinor: refunds.refundableMinor }}
                />
              </span>
            </Fact>
          </dl>
          <ul className="history">
            {refunds.refunds.map((r) => (
              <li
                key={r.id}
                className="history-item"
                data-testid="refund-row"
                data-voided={r.status === 'void' || undefined}
              >
                <Link className="history-label" href={detailHref({ type: 'refund', id: r.id })}>
                  {t('tx.type.refund')}
                </Link>
                <span className="history-delta">
                  <AmountText money={{ currency: r.currency, amountMinor: r.amountMinor }} />
                </span>
                <span className="hint">
                  {formatLocalDate(r.occurredLocalDate, language, dates)}
                  {r.againstDebtId !== undefined && (
                    <>
                      {' '}
                      <span className="badge" data-testid="refund-off-debt">
                        {t('refund.offDebt')}
                      </span>
                    </>
                  )}
                  {r.status === 'void' && (
                    <>
                      {' '}
                      <span className="badge badge-voided">{t('tx.voided')}</span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {incomeReturns && incomeReturns.returns.length > 0 && (
        <div className="card" data-testid="income-return-summary">
          <h2 className="card-title">{t('incomeReturn.section')}</h2>
          <dl className="facts">
            <Fact label={t('incomeReturn.returned')}>
              <span data-testid="income-returned">
                <AmountText
                  money={{
                    currency: incomeReturns.currency,
                    amountMinor: incomeReturns.returnedMinor,
                  }}
                />
              </span>
            </Fact>
            <Fact label={t('incomeReturn.returnable')}>
              <span data-testid="income-returnable">
                <AmountText
                  money={{
                    currency: incomeReturns.currency,
                    amountMinor: incomeReturns.returnableMinor,
                  }}
                />
              </span>
            </Fact>
          </dl>
          <ul className="history">
            {incomeReturns.returns.map((r) => (
              <li
                key={r.id}
                className="history-item"
                data-testid="income-return-row"
                data-voided={r.status === 'void' || undefined}
              >
                <Link className="history-label" href={detailHref({ type: 'refund', id: r.id })}>
                  {t('history.incomeTxReturn')}
                </Link>
                <span className="history-delta">
                  <AmountText money={{ currency: r.currency, amountMinor: r.amountMinor }} />
                </span>
                <span className="hint">
                  {formatLocalDate(r.occurredLocalDate, language, dates)}
                  {r.status === 'void' && (
                    <>
                      {' '}
                      <span className="badge badge-voided">{t('tx.voided')}</span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {detail.type === 'transaction' && detail.feeOfTransferId && (
        <p className="hint">
          {t('tx.feeOf')}{' '}
          <Link href={detailHref({ type: 'transfer', id: detail.feeOfTransferId })}>
            {t('tx.openTransfer')}
          </Link>
        </p>
      )}

      {detail.type === 'transaction' && detail.financedByDebtId && (
        <p className="hint" data-testid="financed-by-debt">
          <span className="badge">{t('inst.financedBadge')}</span>{' '}
          <Link href={debtHref(detail.financedByDebtId)}>{t('inst.openDebt')}</Link>
        </p>
      )}
      {detail.type === 'transaction' && detail.chargeOfDebtId && (
        <p className="hint" data-testid="charge-of-debt">
          <span className="badge">{t('inst.chargeBadge')}</span>{' '}
          <Link href={debtHref(detail.chargeOfDebtId)}>{t('inst.openDebt')}</Link>
        </p>
      )}

      {detail.type === 'transaction' && detail.interestOfDebtId && (
        <p className="hint" data-testid="interest-of-debt">
          {t('tx.interestOf')}{' '}
          <Link href={debtHref(detail.interestOfDebtId)}>{t('debt.open')}</Link>
        </p>
      )}

      {cancelled && (
        <p role="alert" className="card notice">
          {t('record.actionCancelled')}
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
        {!detail.voided &&
          !(
            detail.type === 'transaction' &&
            (detail.feeOfTransferId || detail.interestOfDebtId || detail.chargeOfDebtId)
          ) && (
            <Link
              className="button-secondary button-compact link-button"
              href={editorHref({ action: 'edit', ref: entry })}
            >
              {t('tx.edit')}
            </Link>
          )}
        {/* EP-017 (D9): a payment of a purchase is not duplicated as a purchase. */}
        {!purchase && (
          <Link
            className="button-secondary button-compact link-button"
            href={editorHref({ action: 'duplicate', ref: entry })}
          >
            {t('tx.duplicate')}
          </Link>
        )}
        {isExpense && !receipt && !detail.voided && (
          <Link
            className="button-secondary button-compact link-button"
            href={receiptHref(record.id)}
          >
            {t('receipt.add')}
          </Link>
        )}
        {/* EP-048 (D6): a split cannot become a recurring rule, which keeps one category. */}
        {!(
          detail.type === 'transaction' &&
          (detail.feeOfTransferId ||
            detail.interestOfDebtId ||
            detail.split ||
            detail.purchase ||
            detail.financedByDebtId ||
            detail.chargeOfDebtId)
        ) && (
          <Link
            className="button-secondary button-compact link-button"
            href={ruleEditorHref({ entry })}
          >
            {t('rec.make')}
          </Link>
        )}
        {/* ADR-048: a financed purchase is refunded only through its Return (D2). */}
        {refunds &&
          !detail.voided &&
          refunds.refundableMinor > 0 &&
          (detail.type === 'transaction' && detail.financedByDebtId ? (
            <Link
              className="button-secondary button-compact link-button"
              href={returnHref(record.id)}
            >
              {t('return.action')}
            </Link>
          ) : (
            <Link
              className="button-secondary button-compact link-button"
              href={refundHref(record.id)}
            >
              {t('refund.add')}
            </Link>
          ))}
        {/* ADR-050 (EP-116): a payment's charge income is returned from its debt (P2). */}
        {incomeReturns &&
          incomeReturns.returnable &&
          !detail.voided &&
          incomeReturns.returnableMinor > 0 && (
            <Link
              className="button-secondary button-compact link-button"
              href={incomeReturnHref(record.id)}
            >
              {t('incomeReturn.action')}
            </Link>
          )}
        {/* EP-038: a financed purchase is voided or corrected from its debt (plan, section 5). */}
        {!detail.voided &&
          !(
            detail.type === 'transaction' &&
            (detail.feeOfTransferId ||
              detail.interestOfDebtId ||
              detail.financedByDebtId ||
              detail.chargeOfDebtId)
          ) && (
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() => {
                setConfirming(true);
                setKey(deps.ids.newId());
                setBound(action.bind());
                setCancelled(false);
              }}
            >
              {t('tx.delete')}
            </button>
          )}
      </div>

      {confirming && (
        <div className="card notice" role="alertdialog" aria-labelledby="delete-text">
          <p id="delete-text">
            {t(
              withFeeRefunds
                ? 'refund.voidTransferConfirm'
                : purchaseChoice
                  ? 'purchase.deleteChoice'
                  : 'tx.deleteConfirm',
            )}
          </p>
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => {
                setProblem(null);
                const target =
                  detail.type === 'transfer' ? detail.transfer.id : detail.transaction.id;
                runBound(
                  action,
                  bound,
                  target,
                  () =>
                    withFeeRefunds
                      ? voidTransferWithFeeRefunds(deps, active, detail.transfer, key)
                      : voidEntry(deps, active, detail, key),
                  {
                    busy: setBusy,
                    done: () => setConfirming(false),
                    failed: (e) => setProblem(txProblemOf(e)),
                    cancelled: () => {
                      setConfirming(false);
                      setCancelled(true);
                    },
                  },
                );
              }}
            >
              {t(purchaseChoice ? 'purchase.deleteThis' : 'tx.delete')}
            </button>
            {purchaseChoice && (
              <button
                type="button"
                className="button-primary"
                disabled={busy}
                onClick={() => {
                  setProblem(null);
                  // ADR-047: bound to the payment S05 shows; the group is the one it belongs to.
                  runBound(
                    action,
                    bound,
                    record.id,
                    () =>
                      deletePurchase(deps, active, purchase.group.id, purchase.group.version, key),
                    {
                      busy: setBusy,
                      done: () => setConfirming(false),
                      failed: (e) => setProblem(txProblemOf(e)),
                      cancelled: () => {
                        setConfirming(false);
                        setCancelled(true);
                      },
                    },
                  );
                }}
              >
                {t('purchase.deleteAll')}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
