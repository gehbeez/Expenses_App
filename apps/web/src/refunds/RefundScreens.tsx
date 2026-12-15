'use client';

import {
  currencyDecimals,
  linkRefundTo,
  openRefundEditor,
  parsePositiveAmount,
  previewRefundApplied,
  refundDetail,
  refundIssueOf,
  refundLinkOptions,
  saveRefund,
  categoryPickerTree,
  voidRefund,
  type EntryType,
  type RefundDetail,
  type RefundEditor,
  type RefundEditorRequest,
  type RefundForm,
  type RefundIssue,
  type RefundLinkOption,
} from '@expense-planner/application';
import { normalizeSearchText } from '@expense-planner/domain';
import {
  categoryLook,
  formatAmount,
  formatDateTime,
  formatLocalDate,
  toIsolatedText,
  type ActionBinding,
} from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { LabelFacts } from '../tags/LabelFacts.tsx';
import { debtHref } from '../debts/parts.ts';
import { useRouter } from 'next/navigation';
import {
  ActionCancelled,
  runBound,
  useBoundSave,
  useRecordAction,
} from '../navigation/recordIdentity.tsx';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { CategoryIcon, CurrencyAmountInput } from '../components/premium.tsx';
import { CategorySelector, WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import { RecordConflicts } from '../sync/ConflictReview.tsx';
import { NewerVersionNotice } from '../sync/NewerVersionNotice.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { useDates } from '../language/useDates.ts';
import { detailHref, editorHref, refundEditHref, refundMessageOf } from '../transactions/parts.ts';
import { AmountField } from '../wallets/parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { EntryNotFound } from '../transactions/EntryNotFound.tsx';
import { PhotoField, PhotosNotSaved, PhotosSection, usePendingPhotos } from '../photos/Photos.tsx';
import type { PhotoProblem } from '@expense-planner/application';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { usePinned } from '../app-state/usePinned.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

const OTHER_TYPES: readonly EntryType[] = ['expense', 'income', 'transfer'];
const FIELD_ISSUES: ReadonlySet<RefundIssue> = new Set([
  'amount',
  'wallet',
  'appliedAmount',
  'rate',
  'amountOrRateNeeded',
  'category',
  'date',
  'note',
]);

/** S04, refund variant (ADR-025). */
export function RefundEditorScreen({ request }: { request: RefundEditorRequest }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['transactions', 'refundEditor', JSON.stringify(request), instance],
    queryFn: () => openRefundEditor(deps, active, request),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S04">
        <h1 className="screen-title">{t('screen.S04')}</h1>
        <ScreenError
          message={t(refundMessageOf(refundIssueOf(editor.error)))}
          onRetry={() => void editor.refetch()}
        />
      </section>
    );
  }
  return <RefundFormView key={JSON.stringify(request)} editor={editor.data} />;
}

function RefundFormView({ editor: loaded }: { editor: RefundEditor }) {
  // EP-109: a new refund keeps the id the form opened with.
  const editor = usePinned(loaded, ['refundId']);
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const [form, setForm] = useState<RefundForm>(editor.form);
  const toast = useToast();
  const [issue, setIssue] = useState<RefundIssue | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstInvalid(issue, busy);
  // EP-107 (ADR-047): the save is bound to the refund or expense the form opened on.
  const bound = useBoundSave(editor.editing?.refund.id ?? 'new', setBusy);
  // EP-094: photos chosen here are added once the refund is saved.
  const photos = usePendingPhotos(editor.editing?.refund.id ?? null);
  const [photosFailed, setPhotosFailed] = useState<{ problem: PhotoProblem; href: string } | null>(
    null,
  );
  // One key per form: a repeated save posts once.
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<RefundForm>) => setForm((f) => ({ ...f, ...changes }));

  const original = editor.original;
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  const preview = wallet ? parsePositiveAmount(form.amount, wallet.currency) : null;
  const cross = !!wallet && !!original && wallet.currency !== original.transaction.currency;
  const applied = previewRefundApplied(editor, form);
  // Batch 2 (B2-3): the same wallet and category pickers as S04.
  const categoryNodes = categoryPickerTree(editor.categories, {
    selectedId: form.categoryId || null,
  });
  const byId = new Map(editor.categories.map((o) => [o.category.id, o.category]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id);
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.color ?? null) : null,
    });
  };
  const walletChoices: WalletChoice[] = editor.wallets.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
  }));
  const message = (field: RefundIssue) =>
    issue === field
      ? t(refundMessageOf(field), {
          digits: String(currencyDecimals(wallet?.currency ?? 'SAR')),
        })
      : null;
  const error = (field: RefundIssue) => {
    const text = message(field);
    return text === null ? null : (
      <p className="field-error" role="alert">
        {text}
      </p>
    );
  };

  if (editor.wallets.length === 0) {
    return (
      <section className="screen" data-screen-id="S04" aria-labelledby="screen-title">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S04')}
        </h1>
        <p className="empty">{t('tx.noWallets')}</p>
        <Link className="button-primary" href="/wallets/new/">
          {t('wallets.add')}
        </Link>
      </section>
    );
  }

  return (
    <section
      className="screen"
      data-screen-id="S04"
      data-variant="refund"
      aria-labelledby="screen-title"
    >
      <h1 id="screen-title" className="screen-title">
        {t(editor.mode === 'edit' ? 'refund.editTitle' : 'refund.title')}
      </h1>
      {bound.cancelled && <ActionCancelled />}
      {original ? (
        <div className="card" data-testid="refund-original">
          <p className="label">{t('refund.of')}</p>
          <p>
            {original.categoryName ?? t('txlist.noCategory')} ·{' '}
            <AmountText
              money={{
                currency: original.transaction.currency,
                amountMinor: original.transaction.amountMinor,
              }}
            />{' '}
            · {formatLocalDate(original.transaction.occurredLocalDate, language, dates)}
          </p>
          <p className="hint" data-testid="refund-refundable">
            {t('refund.refundable')}:{' '}
            <AmountText
              money={{
                currency: original.transaction.currency,
                amountMinor: original.refundableMinor,
              }}
            />
          </p>
        </div>
      ) : (
        <p className="hint">{t('refund.unlinkedHint')}</p>
      )}
      <p className="hint">{t('refund.neverIncome')}</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // A photo still being prepared would be left out (EP-111).
          if (photos.preparing) return;
          setIssue(null);
          setPhotosFailed(null);
          bound.save(
            async () => {
              const refund = await saveRefund(deps, active, editor, form, key);
              return { refund, failed: await photos.attach({ kind: 'refund', id: refund.id }) };
            },
            ({ refund, failed }) => {
              if (failed) {
                setPhotosFailed({
                  problem: failed,
                  href: detailHref({ type: 'refund', id: refund.id }),
                });
                return;
              }
              toast.saved();
              if (editor.mode === 'edit' && window.history.length > 1) router.back();
              else router.replace(detailHref({ type: 'refund', id: refund.id }));
            },
            (e: unknown) => setIssue(refundIssueOf(e)),
          );
        }}
      >
        {editor.mode === 'create' && !original && (
          <fieldset className="field">
            <legend className="label">{t('tx.type')}</legend>
            <div className="segmented segmented-wrap" role="radiogroup">
              {OTHER_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  role="radio"
                  className="segment"
                  aria-checked={false}
                  onClick={() => router.replace(editorHref({ action: 'create', type }))}
                >
                  {t(`tx.type.${type}`)}
                </button>
              ))}
              <button type="button" role="radio" className="segment" aria-checked>
                {t('tx.type.refund')}
              </button>
            </div>
          </fieldset>
        )}

        <CurrencyAmountInput
          id="refund-amount"
          label={t('refund.amount')}
          value={form.amount}
          currency={wallet?.currency ?? ''}
          onChange={(amount) => set({ amount })}
          error={message('amount')}
        />
        {preview !== null && wallet && (
          <p className="preview" data-testid="amount-preview">
            <AmountText money={{ currency: wallet.currency, amountMinor: preview }} />
          </p>
        )}

        <div className="picker-pair">
          <WalletSelector
            id="refund-wallet"
            label={t('tx.wallet')}
            wallets={walletChoices}
            value={form.walletId || null}
            onChange={(walletId) => set({ walletId })}
            error={message('wallet')}
          />
          {!original && (
            <CategorySelector
              id="refund-category"
              label={t('tx.category')}
              nodes={categoryNodes}
              value={form.categoryId || null}
              onChange={(categoryId) => set({ categoryId })}
              lookOf={lookOf}
              normalize={normalizeSearchText}
              error={message('category')}
            />
          )}
        </div>

        {cross && original && wallet && (
          <>
            <AmountField
              id="refund-applied"
              label={t('refund.applied', { currency: original.transaction.currency })}
              value={form.appliedAmount}
              onChange={(appliedAmount) => set({ appliedAmount })}
              invalid={issue === 'appliedAmount' || issue === 'amountOrRateNeeded'}
              hint={t('refund.applied.hint')}
            />
            {error('appliedAmount')}
            {error('amountOrRateNeeded')}
            <div className="field">
              <label className="label" htmlFor="refund-rate">
                {t('refund.rate', {
                  from: wallet.currency,
                  to: original.transaction.currency,
                })}
              </label>
              <input
                id="refund-rate"
                className="input"
                dir="ltr"
                inputMode="decimal"
                value={form.rate}
                aria-invalid={issue === 'rate'}
                onChange={(e) => set({ rate: e.target.value })}
              />
              {error('rate')}
            </div>
            {applied && (
              <p className="preview" data-testid="refund-applied-preview">
                {t('refund.appliedLine')}:{' '}
                <AmountText
                  money={{
                    currency: original.transaction.currency,
                    amountMinor: applied.appliedAmountMinor,
                  }}
                />{' '}
                <span data-testid="rate">
                  (
                  {t('tx.rate', {
                    from: wallet.currency,
                    rate: applied.rate,
                    to: original.transaction.currency,
                  })}
                  )
                </span>
              </p>
            )}
          </>
        )}

        <div className="field">
          <label className="label" htmlFor="refund-date">
            {t('tx.dateTime')}
          </label>
          <input
            id="refund-date"
            className="input"
            type="datetime-local"
            dir="ltr"
            value={form.localDateTime}
            aria-invalid={issue === 'date' || issue === 'beforeOriginal'}
            onChange={(e) => set({ localDateTime: e.target.value })}
          />
          <HijriHint value={form.localDateTime} />
          {error('date')}
        </div>

        <div className="field">
          <label className="label" htmlFor="refund-note">
            {t('tx.note')}
          </label>
          <textarea
            id="refund-note"
            className="input textarea"
            rows={3}
            value={form.note}
            aria-invalid={issue === 'note'}
            onChange={(e) => set({ note: e.target.value })}
          />
          {error('note')}
        </div>

        <PhotoField
          pending={photos.pending}
          onChange={photos.setPending}
          existing={photos.existing}
          busy={photos.preparing}
          setBusy={photos.setPreparing}
        />

        {photosFailed && <PhotosNotSaved problem={photosFailed.problem} href={photosFailed.href} />}

        {issue !== null && !FIELD_ISSUES.has(issue) && (
          <p className="field-error" role="alert">
            {t(refundMessageOf(issue))}
          </p>
        )}

        <div className="actions form-bar">
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy || photos.preparing}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="fact">
      <dt className="hint">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** S05 for a refund (ADR-025). */
export function RefundDetailScreen({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['transactions', 'refund', id],
    queryFn: () => refundDetail(active, id),
  });
  if (detail.isError && refundIssueOf(detail.error) === 'notFound') {
    return <EntryNotFound refund />;
  }
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S05">
        <h1 className="screen-title">{t('screen.S05')}</h1>
        <ScreenError
          message={t(refundMessageOf(refundIssueOf(detail.error)))}
          onRetry={() => void detail.refetch()}
        />
      </section>
    );
  }
  return <RefundDetailView detail={detail.data} />;
}

function RefundDetailView({ detail }: { detail: RefundDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const queryClient = useQueryClient();
  const { refund, wallet, categoryName, original } = detail;
  const [panel, setPanel] = useState<'delete' | 'link' | null>(null);
  const [issue, setIssue] = useState<RefundIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => deps.ids.newId());
  const when = (instant: string) => formatDateTime(instant, refund.occurredTz, language, dates);
  // EP-107 remediation: Delete and Link are bound to this refund when they open.
  const action = useRecordAction(refund.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const openPanel = (next: 'delete' | 'link') => {
    setPanel(next);
    setIssue(null);
    setKey(deps.ids.newId());
    setBound(action.bind());
    setCancelled(false);
  };
  const bindHandlers = {
    busy: setBusy,
    done: () => setPanel(null),
    failed: (e: unknown) => setIssue(refundIssueOf(e)),
    cancelled: () => {
      setPanel(null);
      setCancelled(true);
    },
  };
  const cross = refund.currency !== refund.appliedCurrency;
  // ADR-049 (EP-113): a paid charge on money lent given back.
  const incomeReturn = detail.incomeReturn;
  const isReturn = refund.returnsIncome === true;
  // ADR-050 (EP-116): a return of an income, rather than of a charge on money lent.
  const ofIncome = isReturn && refund.originalTransactionId !== null;
  return (
    <section
      className="screen"
      data-screen-id="S05"
      data-variant={isReturn ? 'incomeReturn' : 'refund'}
      aria-labelledby="screen-title"
    >
      <RecordConflicts id={refund.id} />
      <NewerVersionNotice id={refund.id} />
      {cancelled && (
        <p role="alert" className="card notice">
          {t('record.actionCancelled')}
        </p>
      )}
      {/* Batch 2: the refund at a glance, as S05 shows other records. */}
      <div className="card detail-hero">
        <CategoryIcon icon="refund" size="lg" />
        <div className="detail-hero-text">
          <h1 id="screen-title" className="screen-title">
            {t(
              ofIncome
                ? 'history.incomeTxReturn'
                : isReturn
                  ? 'history.incomeReturn'
                  : 'refund.title',
            )}
          </h1>
          {categoryName && <p className="detail-hero-subtitle">{categoryName}</p>}
          <p className="badges">
            {detail.edited && <span className="badge">{t('tx.edited')}</span>}
            {detail.voided && <span className="badge badge-voided">{t('tx.voided')}</span>}
            {refund.originalTransactionId === null && !isReturn && (
              <span className="badge" data-testid="refund-unlinked">
                {t('refund.unlinked')}
              </span>
            )}
          </p>
        </div>
        <p className="detail-hero-amount" data-testid="detail-amount">
          <AmountText money={{ currency: refund.currency, amountMinor: refund.amountMinor }} />
        </p>
      </div>
      <div className="card">
        <dl className="facts">
          {refund.againstDebtId !== undefined && !isReturn ? (
            <Fact label={t('tx.wallet')}>
              <span data-testid="refund-off-debt">
                <span className="badge">{t('refund.offDebt')}</span>{' '}
                <Link href={debtHref(refund.againstDebtId)}>{t('refund.openDebt')}</Link>
              </span>
            </Fact>
          ) : (
            <Fact label={t('tx.wallet')}>{wallet?.name ?? '—'}</Fact>
          )}
          {isReturn && refund.againstDebtId !== undefined && (
            <Fact label={t('chargeReturn.debt')}>
              <Link href={debtHref(refund.againstDebtId)} data-testid="income-return-debt">
                {incomeReturn?.counterparty || t('refund.openDebt')}
              </Link>
            </Fact>
          )}
          <Fact label={t('tx.category')}>{categoryName ?? '—'}</Fact>
          {incomeReturn && incomeReturn.parts.length > 1 && (
            <Fact label={t('chargeReturn.parts.detail')}>
              <ul className="plain-list" data-testid="income-return-parts">
                {incomeReturn.parts.map((part) => (
                  <li key={part.paymentId}>
                    {t('chargeReturn.partRow', {
                      date: part.paymentDate
                        ? formatLocalDate(part.paymentDate, language, dates)
                        : '—',
                    })}
                    {': '}
                    <AmountText
                      money={{ currency: refund.currency, amountMinor: part.amountMinor }}
                    />
                    {part.categoryName ? ` · ${part.categoryName}` : ''}
                  </li>
                ))}
              </ul>
            </Fact>
          )}
          {detail.returnLines && (
            <Fact label={t('incomeReturn.lines')}>
              <ul className="plain-list" data-testid="income-return-lines">
                {detail.returnLines.map((line, i) => (
                  <li key={i}>
                    {line.categoryName ?? '—'}
                    {': '}
                    <AmountText
                      money={{ currency: refund.appliedCurrency, amountMinor: line.amountMinor }}
                    />
                  </li>
                ))}
              </ul>
            </Fact>
          )}
          {cross && (
            <Fact label={t(ofIncome ? 'incomeReturn.appliedLine' : 'refund.appliedLine')}>
              <span data-testid="refund-applied">
                <AmountText
                  money={{
                    currency: refund.appliedCurrency,
                    amountMinor: refund.appliedAmountMinor,
                  }}
                />
              </span>
            </Fact>
          )}
          {refund.rate && (
            <Fact label={t('tx.type.refund')}>
              <span data-testid="rate">
                {t('refund.rateLine', {
                  from: refund.currency,
                  rate: refund.rate,
                  to: refund.appliedCurrency,
                  date: refund.rateDate ? formatLocalDate(refund.rateDate, language, dates) : '',
                })}
              </span>
            </Fact>
          )}
          <LabelFacts tags={detail.tags} event={detail.event} fromOriginal />
          <Fact label={t('tx.dateTime')}>{when(refund.occurredAt)}</Fact>
          {refund.note && <Fact label={t('tx.note')}>{refund.note}</Fact>}
        </dl>
        <details data-testid="audit-information">
          <summary>{t('tx.audit')}</summary>
          <dl className="facts">
            <Fact label={t('tx.created')}>{when(refund.createdAt)}</Fact>
            {detail.edited && <Fact label={t('tx.updated')}>{when(refund.updatedAt)}</Fact>}
            <Fact label={t('tx.sync')}>{t('tx.localOnly')}</Fact>
          </dl>
        </details>
      </div>
      <PhotosSection subject={{ kind: 'refund', id: refund.id }} />
      {refund.againstDebtId !== undefined && !isReturn && (
        <p className="hint">{t('refund.offDebtHint')}</p>
      )}
      {isReturn && !detail.voided && (
        <p className="hint" data-testid="income-return-no-edit">
          {t('chargeReturn.noEdit')}
        </p>
      )}
      {refund.returnGroupId !== undefined && !detail.voided && (
        <p className="hint" data-testid="refund-return-part">
          {t('refund.returnPartHint')}
        </p>
      )}
      {!isReturn && <p className="hint">{t('refund.neverIncome')}</p>}
      {original && (
        <p>
          <Link href={detailHref({ type: 'transaction', id: original.id })}>
            {t(ofIncome ? 'refund.openIncome' : 'refund.openOriginal')}
          </Link>
        </p>
      )}

      {issue === 'conflict' ? (
        <div role="alert" className="card notice">
          <p>{t('refund.error.conflict')}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setIssue(null);
              setPanel(null);
              void queryClient.invalidateQueries({ queryKey: ['transactions'] });
            }}
          >
            {t('startup.reloadAction')}
          </button>
        </div>
      ) : (
        issue !== null && (
          <p className="field-error" role="alert">
            {t(refundMessageOf(issue))}
          </p>
        )
      )}

      {!detail.voided && (
        <div className="actions actions-start">
          {/* ADR-048: a part of a Return is not revised; it is deleted and entered again. */}
          {refund.returnGroupId === undefined && !isReturn && (
            <Link
              className="button-secondary button-compact link-button"
              href={refundEditHref(refund.id)}
            >
              {t('tx.edit')}
            </Link>
          )}
          {refund.originalTransactionId === null && !isReturn && (
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() => openPanel('link')}
            >
              {t('refund.link')}
            </button>
          )}
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => openPanel('delete')}
          >
            {t(isReturn ? 'chargeReturn.delete' : 'refund.delete')}
          </button>
        </div>
      )}

      {panel === 'delete' && (
        <div className="card notice" role="alertdialog" aria-labelledby="delete-text">
          <p id="delete-text">
            {t(isReturn ? 'chargeReturn.deleteConfirm' : 'refund.deleteConfirm')}
          </p>
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setPanel(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => {
                setIssue(null);
                runBound(
                  action,
                  bound,
                  refund.id,
                  () => voidRefund(deps, active, refund, key),
                  bindHandlers,
                );
              }}
            >
              {t(isReturn ? 'chargeReturn.delete' : 'refund.delete')}
            </button>
          </div>
        </div>
      )}

      {panel === 'link' && (
        <LinkPanel
          detail={detail}
          busy={busy}
          onCancel={() => setPanel(null)}
          onLink={(option, amounts) => {
            setIssue(null);
            runBound(
              action,
              bound,
              refund.id,
              () => linkRefundTo(deps, active, refund, option?.transaction ?? null, amounts, key),
              bindHandlers,
            );
          }}
        />
      )}
    </section>
  );
}

function LinkPanel({
  detail,
  busy,
  onCancel,
  onLink,
}: {
  detail: RefundDetail;
  busy: boolean;
  onCancel: () => void;
  onLink: (
    option: RefundLinkOption | null,
    amounts: { appliedAmount: string; rate: string },
  ) => void;
}) {
  const { active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const { refund } = detail;
  const options = useQuery({
    queryKey: ['transactions', 'refundLinkOptions', refund.id, refund.version],
    queryFn: () => refundLinkOptions(active, refund),
  });
  const [chosenId, setChosenId] = useState('');
  const [appliedAmount, setAppliedAmount] = useState('');
  const [rate, setRate] = useState('');
  const chosen = options.data?.find((o) => o.transaction.id === chosenId) ?? null;
  const cross = chosen !== null && chosen.transaction.currency !== refund.currency;
  return (
    <div className="card notice" data-testid="refund-link-panel">
      {options.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : options.data?.length === 0 ? (
        <p className="empty">{t('refund.linkNone')}</p>
      ) : (
        <>
          <div className="field">
            <label className="label" htmlFor="refund-link">
              {t('refund.linkChoose')}
            </label>
            <select
              id="refund-link"
              className="input"
              value={chosenId}
              onChange={(e) => setChosenId(e.target.value)}
            >
              <option value="">{t('refund.linkChoose')}</option>
              {options.data?.map((o) => (
                <option key={o.transaction.id} value={o.transaction.id}>
                  {t('refund.linkOption', {
                    date: formatLocalDate(o.transaction.occurredLocalDate, language, dates),
                    category: o.categoryName ?? t('txlist.noCategory'),
                    wallet: o.walletName,
                    refundable: toIsolatedText(
                      formatAmount(
                        { currency: o.transaction.currency, amountMinor: o.refundableMinor },
                        language,
                      ),
                    ),
                  })}
                </option>
              ))}
            </select>
          </div>
          {cross && chosen && (
            <>
              <AmountField
                id="refund-link-applied"
                label={t('refund.applied', { currency: chosen.transaction.currency })}
                value={appliedAmount}
                onChange={setAppliedAmount}
                invalid={false}
                hint={t('refund.applied.hint')}
              />
              <div className="field">
                <label className="label" htmlFor="refund-link-rate">
                  {t('refund.rate', { from: refund.currency, to: chosen.transaction.currency })}
                </label>
                <input
                  id="refund-link-rate"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </div>
            </>
          )}
          <p className="hint" data-testid="refund-link-warning">
            {t('refund.linkWarning')}
          </p>
        </>
      )}
      <div className="actions">
        <button type="button" className="button-secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        {options.data && options.data.length > 0 && (
          <button
            type="button"
            className="button-primary"
            disabled={busy}
            onClick={() => onLink(chosen, { appliedAmount, rate })}
          >
            {t('refund.link')}
          </button>
        )}
      </div>
    </div>
  );
}
