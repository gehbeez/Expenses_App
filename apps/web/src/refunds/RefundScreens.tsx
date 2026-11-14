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
  searchCategoryOptions,
  voidRefund,
  type EntryType,
  type RefundDetail,
  type RefundEditor,
  type RefundEditorRequest,
  type RefundForm,
  type RefundIssue,
  type RefundLinkOption,
} from '@expense-planner/application';
import { formatAmount, formatDateTime, formatLocalDate, toIsolatedText } from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { RecordConflicts } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { detailHref, editorHref, refundEditHref, refundMessageOf } from '../transactions/parts.ts';
import { AmountField } from '../wallets/parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';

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
  const editor = useQuery({
    queryKey: ['transactions', 'refundEditor', JSON.stringify(request)],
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

function RefundFormView({ editor }: { editor: RefundEditor }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<RefundForm>(editor.form);
  const [issue, setIssue] = useState<RefundIssue | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstInvalid(issue, busy);
  // One key per form: a repeated save posts once.
  const [key] = useState(() => deps.ids.newId());
  const [categoryQuery, setCategoryQuery] = useState('');
  const set = (changes: Partial<RefundForm>) => setForm((f) => ({ ...f, ...changes }));

  const original = editor.original;
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  const preview = wallet ? parsePositiveAmount(form.amount, wallet.currency) : null;
  const cross = !!wallet && !!original && wallet.currency !== original.transaction.currency;
  const applied = previewRefundApplied(editor, form);
  const selected = editor.categories.find((o) => o.category.id === form.categoryId);
  const mainId = selected?.mainId ?? '';
  const mains = editor.categories.filter((o) => o.mainId === o.category.id);
  const subs = editor.categories.filter((o) => o.mainId === mainId && o.mainId !== o.category.id);
  const hits = searchCategoryOptions(editor.categories, categoryQuery);
  const error = (field: RefundIssue) =>
    issue === field ? (
      <p className="field-error" role="alert">
        {t(refundMessageOf(field), { digits: String(currencyDecimals(wallet?.currency ?? 'SAR')) })}
      </p>
    ) : null;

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
            · {formatLocalDate(original.transaction.occurredLocalDate, language)}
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
          setBusy(true);
          setIssue(null);
          saveRefund(deps, active, editor, form, key)
            .then((refund) =>
              editor.mode === 'edit' && window.history.length > 1
                ? router.back()
                : router.replace(detailHref({ type: 'refund', id: refund.id })),
            )
            .catch((e: unknown) => setIssue(refundIssueOf(e)))
            .finally(() => setBusy(false));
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

        <AmountField
          id="refund-amount"
          label={t('refund.amount')}
          value={form.amount}
          onChange={(amount) => set({ amount })}
          invalid={issue === 'amount'}
        />
        {preview !== null && wallet && (
          <p className="preview" data-testid="amount-preview">
            <AmountText money={{ currency: wallet.currency, amountMinor: preview }} />
          </p>
        )}
        {error('amount')}

        <div className="field">
          <label className="label" htmlFor="refund-wallet">
            {t('tx.wallet')}
          </label>
          <select
            id="refund-wallet"
            className="input"
            value={form.walletId}
            aria-invalid={issue === 'wallet'}
            onChange={(e) => set({ walletId: e.target.value })}
          >
            <option value="">{t('tx.chooseWallet')}</option>
            {editor.wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.currency})
              </option>
            ))}
          </select>
          {error('wallet')}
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

        {!original && (
          <>
            <div className="field">
              <label className="label" htmlFor="refund-category-search">
                {t('cat.search')}
              </label>
              <input
                id="refund-category-search"
                className="input"
                type="search"
                value={categoryQuery}
                onChange={(e) => setCategoryQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
              />
              {categoryQuery.trim() !== '' &&
                (hits.length === 0 ? (
                  <p className="hint">{t('cat.noResults')}</p>
                ) : (
                  <ul className="category-hits">
                    {hits.map((o) => (
                      <li key={o.category.id}>
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() => {
                            set({ categoryId: o.category.id });
                            setCategoryQuery('');
                          }}
                        >
                          {o.fullName}
                        </button>
                      </li>
                    ))}
                  </ul>
                ))}
            </div>
            <div className="field">
              <label className="label" htmlFor="refund-category">
                {t('tx.category')}
              </label>
              <select
                id="refund-category"
                className="input"
                value={mainId}
                aria-invalid={issue === 'category'}
                onChange={(e) => set({ categoryId: e.target.value })}
              >
                <option value="">{t('tx.chooseCategory')}</option>
                {mains.map((o) => (
                  <option key={o.category.id} value={o.category.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              {error('category')}
            </div>
            {subs.length > 0 && (
              <div className="field">
                <label className="label" htmlFor="refund-subcategory">
                  {t('tx.subcategory')}
                </label>
                <select
                  id="refund-subcategory"
                  className="input"
                  value={form.categoryId === mainId ? '' : form.categoryId}
                  onChange={(e) => set({ categoryId: e.target.value || mainId })}
                >
                  <option value="">{t('tx.subcategory.none')}</option>
                  {subs.map((o) => (
                    <option key={o.category.id} value={o.category.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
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

        {issue !== null && !FIELD_ISSUES.has(issue) && (
          <p className="field-error" role="alert">
            {t(refundMessageOf(issue))}
          </p>
        )}

        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy}>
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
  const queryClient = useQueryClient();
  const { refund, wallet, categoryName, original } = detail;
  const [panel, setPanel] = useState<'delete' | 'link' | null>(null);
  const [issue, setIssue] = useState<RefundIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => deps.ids.newId());
  const when = (instant: string) => formatDateTime(instant, refund.occurredTz, language);
  const openPanel = (next: 'delete' | 'link') => {
    setPanel(next);
    setIssue(null);
    setKey(deps.ids.newId());
  };
  const cross = refund.currency !== refund.appliedCurrency;
  return (
    <section
      className="screen"
      data-screen-id="S05"
      data-variant="refund"
      aria-labelledby="screen-title"
    >
      <h1 id="screen-title" className="screen-title">
        {t('refund.title')}
      </h1>
      <p className="badges">
        {detail.edited && <span className="badge">{t('tx.edited')}</span>}
        {detail.voided && <span className="badge badge-voided">{t('tx.voided')}</span>}
        {refund.originalTransactionId === null && (
          <span className="badge" data-testid="refund-unlinked">
            {t('refund.unlinked')}
          </span>
        )}
      </p>
      <RecordConflicts id={refund.id} />
      <div className="card">
        <p className="balance" data-testid="detail-amount">
          <AmountText money={{ currency: refund.currency, amountMinor: refund.amountMinor }} />
        </p>
        <dl className="facts">
          <Fact label={t('tx.wallet')}>{wallet?.name ?? '—'}</Fact>
          <Fact label={t('tx.category')}>{categoryName ?? '—'}</Fact>
          {cross && (
            <Fact label={t('refund.appliedLine')}>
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
                  date: refund.rateDate ? formatLocalDate(refund.rateDate, language) : '',
                })}
              </span>
            </Fact>
          )}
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
      <p className="hint">{t('refund.neverIncome')}</p>
      {original && (
        <p>
          <Link href={detailHref({ type: 'transaction', id: original.id })}>
            {t('refund.openOriginal')}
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
          <Link className="button-secondary link-button" href={refundEditHref(refund.id)}>
            {t('tx.edit')}
          </Link>
          {refund.originalTransactionId === null && (
            <button type="button" className="button-secondary" onClick={() => openPanel('link')}>
              {t('refund.link')}
            </button>
          )}
          <button type="button" className="button-secondary" onClick={() => openPanel('delete')}>
            {t('refund.delete')}
          </button>
        </div>
      )}

      {panel === 'delete' && (
        <div className="card notice" role="alertdialog" aria-labelledby="delete-text">
          <p id="delete-text">{t('refund.deleteConfirm')}</p>
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setPanel(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setIssue(null);
                voidRefund(deps, active, refund, key)
                  .then(() => setPanel(null))
                  .catch((e: unknown) => setIssue(refundIssueOf(e)))
                  .finally(() => setBusy(false));
              }}
            >
              {t('refund.delete')}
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
            setBusy(true);
            setIssue(null);
            linkRefundTo(deps, active, refund, option?.transaction ?? null, amounts, key)
              .then(() => setPanel(null))
              .catch((e: unknown) => setIssue(refundIssueOf(e)))
              .finally(() => setBusy(false));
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
                    date: formatLocalDate(o.transaction.occurredLocalDate, language),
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
