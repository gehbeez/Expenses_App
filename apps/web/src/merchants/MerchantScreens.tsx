'use client';

// EP-045 (ADR-053): S31 Merchants. A list with this month's spending per currency, the merchant
// names typed on receipts that no merchant has yet ("Add as merchant", M3), a detail with its
// spending by month, latest transactions and products, and a form. Nothing here posts: a
// merchant reaches a record only through an `atMerchant` link (ADR-020).
import {
  createMerchantNamed,
  deleteMerchant,
  historyFilterOptions,
  merchantDetail,
  merchantFormProblem,
  merchantIssueOf,
  merchantList,
  openMerchantEditor,
  saveMerchant,
  type MerchantDetail,
  type MerchantEditor,
  type MerchantForm,
  type MerchantIssue,
  type MerchantRow,
} from '@expense-planner/application';
import type { CurrencyCode, Money } from '@expense-planner/contracts';
import { normalizeSearchText, type MerchantMonth } from '@expense-planner/domain';
import {
  formatLocalDate,
  formatMonth,
  ratingStars,
  unitPriceText,
  type ActionBinding,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useToast } from '../components/Toast.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { CategoryIcon, EmptyState, TransactionListItem } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import {
  ActionCancelled,
  runBound,
  useBoundSave,
  useRecordAction,
} from '../navigation/recordIdentity.tsx';
import { useMalformedId, useScreenParams } from '../navigation/screenParams.ts';
import { detailHref } from '../transactions/parts.ts';
import {
  MERCHANT_FIELDS,
  merchantAllHref,
  merchantEditHref,
  merchantHistoryHref,
  merchantHref,
  merchantMessageOf,
  merchantsHref,
  productHref,
} from './parts.ts';

const SEARCH_FROM = 10;
const money = (currency: CurrencyCode, amountMinor: number): Money => ({ currency, amountMinor });

/** "★★★★☆" with its spoken text; nothing when unrated. */
export function Rating({ rating }: { rating: number | null }) {
  const { t } = useLanguage();
  if (rating === null) return null;
  return (
    <span className="merchant-rating" data-testid="merchant-rating">
      <span aria-hidden>{ratingStars(rating)}</span>
      <span className="visually-hidden">{t('merchant.rated', { n: String(rating) })}</span>
    </span>
  );
}

function MerchantRowView({ row }: { row: MerchantRow }) {
  const { t } = useLanguage();
  const { merchant, thisMonth } = row;
  return (
    <li className="card tag-row" data-testid="merchant-row" data-merchant={merchant.name}>
      <Link className="tag-row-main" href={merchantHref(merchant.id)}>
        <CategoryIcon icon="store" size="md" />
        <span className="tag-row-text">
          <span className="choice-name">{merchant.name}</span>
          <Rating rating={merchant.rating} />
        </span>
      </Link>
      <span className="merchant-month" data-testid="merchant-month">
        {thisMonth.length === 0 ? (
          <span className="hint">{t('merchant.noSpendingThisMonth')}</span>
        ) : (
          thisMonth.map((m) => (
            <span key={m.currency}>
              <AmountText money={money(m.currency, m.netMinor)} />
            </span>
          ))
        )}
      </span>
    </li>
  );
}

/** S31 (EP-045): merchants by name, with this month's spending, then receipt names to add. */
export function MerchantsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const view = useQuery({
    queryKey: ['merchants', 'list'],
    queryFn: () => merchantList(deps, active),
  });
  const data = view.data;
  const rows = data?.rows ?? [];
  const q = normalizeSearchText(query);
  const shown =
    q === '' ? rows : rows.filter((r) => normalizeSearchText(r.merchant.name).includes(q));
  const empty = data && rows.length === 0 && data.suggestions.length === 0;
  const add = (name: string) => {
    setAdding(name);
    setProblem(null);
    createMerchantNamed(deps, active, name)
      .then(() => toast.saved())
      .catch((error: unknown) => setProblem(merchantIssueOf(error)))
      .finally(() => setAdding(null));
  };
  return (
    <section className="screen" data-screen-id="S31" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S31')}
        </h1>
        {data && !empty && (
          <Link className="button-primary link-button" href={merchantEditHref()}>
            {t('merchant.add')}
          </Link>
        )}
      </div>
      <p className="hint">{t('merchant.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty ? (
        <div className="card" data-testid="merchants-empty">
          <EmptyState
            icon="store"
            title={t('merchant.empty')}
            action={
              <Link className="button-primary link-button" href={merchantEditHref()}>
                {t('merchant.add')}
              </Link>
            }
          />
        </div>
      ) : data ? (
        <>
          {rows.length > SEARCH_FROM && (
            <div className="search-bar">
              <Icon name="search" size={18} />
              <input
                type="search"
                className="search-bar-input"
                aria-label={t('merchant.search')}
                placeholder={t('merchant.search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
          {rows.length > 0 && (
            <>
              <p className="hint">{t('merchant.thisMonthHint')}</p>
              {shown.length === 0 ? (
                <p className="empty" role="status">
                  {t('ds.noMatches')}
                </p>
              ) : (
                <ul className="goal-list" data-testid="merchant-list">
                  {shown.map((row) => (
                    <MerchantRowView key={row.merchant.id} row={row} />
                  ))}
                </ul>
              )}
            </>
          )}
          {data.suggestions.length > 0 && (
            <div className="card" data-testid="merchant-suggestions">
              <h2 className="card-title">{t('merchant.fromReceipts')}</h2>
              <p className="hint">{t('merchant.fromReceipts.hint')}</p>
              {problem !== null && (
                <p className="field-error" role="alert">
                  {t(merchantMessageOf(problem))}
                </p>
              )}
              <ul className="history">
                {data.suggestions.map((name, i) => (
                  <li key={name} className="history-item" data-testid="merchant-suggestion">
                    <span className="history-label" id={`merchant-suggestion-${i}`}>
                      {name}
                    </span>
                    <button
                      type="button"
                      className="button-secondary button-compact"
                      disabled={adding !== null}
                      aria-describedby={`merchant-suggestion-${i}`}
                      onClick={() => add(name)}
                    >
                      {t('merchant.addAsMerchant')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

/** EP-107 (ADR-046): the address names no merchant of this profile. */
function MerchantNotFound() {
  return (
    <RecordNotFound
      screenId="S31"
      title="screen.S31"
      message="merchant.error.notFound"
      list={{ href: merchantsHref, label: 'screen.S31' }}
    />
  );
}

export function MerchantDetailScreen() {
  const id = useScreenParams('merchantDetail').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['merchants', 'detail', id],
    queryFn: () => merchantDetail(deps, active, id ?? ''),
    enabled: id !== undefined,
  });
  if (id === undefined || detail.data === null) return <MerchantNotFound />;
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S31">
        <h1 className="screen-title">{t('screen.S31')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void detail.refetch()} />
      </section>
    );
  }
  return <MerchantDetailView detail={detail.data} />;
}

function MonthRow({ merchantId, m }: { merchantId: string; m: MerchantMonth }) {
  const { language, t } = useLanguage();
  return (
    <li className="history-item merchant-month-row" data-testid="merchant-spending-month">
      <Link className="history-label" href={merchantHistoryHref(merchantId, m.month, m.currency)}>
        {formatMonth(m.month, language)}
      </Link>
      <span className="history-delta">
        <AmountText money={money(m.currency, m.netMinor)} />
      </span>
      {m.refundsMinor > 0 && (
        <span className="hint merchant-month-lines">
          <span>
            {t('event.gross')} <AmountText money={money(m.currency, m.grossMinor)} />
          </span>{' '}
          ·{' '}
          <span>
            {t('event.refunds')} <AmountText money={money(m.currency, m.refundsMinor)} />
          </span>
        </span>
      )}
    </li>
  );
}

function MerchantDetailView({ detail }: { detail: MerchantDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const looks = useCategoryLooks();
  const names = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const { merchant, months, latest, transactionCount, products } = detail;
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const [busy, setBusy] = useState(false);
  // EP-107 (ADR-047): Delete is bound to this merchant when its confirmation opens.
  const action = useRecordAction(merchant.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const categoryName = (id: string) =>
    names.data?.categories.expense.find((c) => c.id === id)?.name ??
    names.data?.categories.income.find((c) => c.id === id)?.name ??
    t('txlist.noCategory');
  return (
    <section className="screen" data-screen-id="S31" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {merchant.name}
      </h1>
      <Rating rating={merchant.rating} />
      {merchant.note !== null && (
        <p className="note-preview" data-testid="merchant-note">
          {merchant.note}
        </p>
      )}
      {cancelled && <ActionCancelled />}
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(merchantMessageOf(problem))}
        </p>
      )}
      <div className="actions actions-start">
        <Link className="button-secondary link-button" href={merchantEditHref(merchant.id)}>
          {t('merchant.edit')}
        </Link>
        <button
          type="button"
          className="button-secondary"
          data-testid="merchant-delete"
          disabled={busy}
          onClick={() => {
            setConfirming(true);
            setBound(action.bind());
            setCancelled(false);
          }}
        >
          {t('merchant.delete')}
        </button>
      </div>

      <div className="card" data-testid="merchant-spending">
        <h2 className="card-title">{t('merchant.spending')}</h2>
        <p className="hint">{t('merchant.spending.hint')}</p>
        {months.length === 0 ? (
          <p className="hint">{t('merchant.noSpending')}</p>
        ) : (
          <ul className="history">
            {months.map((m) => (
              <MonthRow key={`${m.month}-${m.currency}`} merchantId={merchant.id} m={m} />
            ))}
          </ul>
        )}
      </div>

      <div className="card" data-testid="merchant-transactions">
        <h2 className="card-title">{t('merchant.transactions')}</h2>
        {latest.length === 0 ? (
          <p className="hint">{t('merchant.noTransactions')}</p>
        ) : (
          <>
            <ul className="tx-list">
              {latest.map((tx) => {
                const categoryId = tx.allocations?.[0]?.categoryId ?? tx.categoryId;
                const look = categoryId ? looks.get(categoryId) : undefined;
                return (
                  <li key={tx.id} data-testid="merchant-transaction">
                    <TransactionListItem
                      icon={look?.icon ?? 'folder'}
                      colorKey={look?.key}
                      title={
                        tx.allocations
                          ? t('txlist.split')
                          : categoryId
                            ? categoryName(categoryId)
                            : t('txlist.noCategory')
                      }
                      meta={formatLocalDate(tx.occurredLocalDate, language, dates)}
                      money={money(tx.currency, tx.amountMinor)}
                      kind={tx.kind}
                      href={detailHref({ type: 'transaction', id: tx.id })}
                    />
                  </li>
                );
              })}
            </ul>
            <Link
              className="section-link"
              data-testid="merchant-see-all"
              href={merchantAllHref(merchant.id)}
            >
              {t('merchant.seeAll', { n: String(transactionCount) })}
            </Link>
          </>
        )}
      </div>

      {products.length > 0 && (
        <div className="card" data-testid="merchant-products">
          <h2 className="card-title">{t('merchant.products')}</h2>
          <ul className="history">
            {products.map(({ product, latest: p, displayUnit }) => (
              <li key={product.id} className="history-item" data-testid="merchant-product">
                <Link className="history-label" href={productHref(product.id)}>
                  {product.name}
                </Link>
                <span className="history-delta">
                  {unitPriceText(money(p.currency, p.perUnitMinor), displayUnit, language)}
                </span>
                <span className="hint">{formatLocalDate(p.date, language, dates)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {confirming && (
        <ConfirmDialog
          message={t('merchant.deleteConfirm', {
            name: merchant.name,
            n: String(transactionCount),
          })}
          confirmLabel={t('merchant.delete')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            setProblem(null);
            setCancelled(false);
            runBound(action, bound, merchant.id, () => deleteMerchant(deps, active, merchant), {
              busy: setBusy,
              done: () => router.replace(merchantsHref),
              failed: (error) => setProblem(merchantIssueOf(error)),
              cancelled: () => setCancelled(true),
            });
          }}
        />
      )}
    </section>
  );
}

/** S31 merchant form: /merchant/edit/ adds, #id=… edits. */
export function MerchantEditorScreen() {
  const id = useScreenParams('merchantEdit').id ?? null;
  const malformed = useMalformedId('merchantEdit');
  const { active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['merchants', 'editor', id ?? 'new', instance],
    queryFn: () => openMerchantEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (malformed || (loaded.isError && merchantIssueOf(loaded.error) === 'notFound')) {
    return <MerchantNotFound />;
  }
  if (loaded.isPending) return <p role="status">{t('common.loading')}</p>;
  if (loaded.isError) {
    return (
      <section className="screen" data-screen-id="S31">
        <h1 className="screen-title">{t('merchant.edit')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void loaded.refetch()} />
      </section>
    );
  }
  return <MerchantEditorForm key={id ?? 'new'} editor={loaded.data} />;
}

function MerchantEditorForm({ editor }: { editor: MerchantEditor }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<MerchantForm>(editor.form);
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(editor.merchant?.id ?? 'new', setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<MerchantForm>) => setForm((f) => ({ ...f, ...changes }));
  const error = (issue: MerchantIssue) =>
    problem === issue ? (
      <p className="field-error" role="alert">
        {t(merchantMessageOf(issue))}
      </p>
    ) : null;
  return (
    <section className="screen" data-screen-id="S31" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editor.merchant ? t('merchant.edit') : t('merchant.add')}
      </h1>
      {cancelled && <ActionCancelled />}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const first = merchantFormProblem(form);
          if (first) {
            setProblem(first);
            return;
          }
          setProblem(null);
          save(
            () => saveMerchant(deps, active, editor.merchant, form),
            (saved) => {
              toast.saved();
              router.replace(merchantHref(saved.id));
            },
            (err) => setProblem(merchantIssueOf(err)),
          );
        }}
      >
        <div className="field">
          <label className="label" htmlFor="merchant-name">
            {t('merchant.name')}
          </label>
          <input
            id="merchant-name"
            className="input"
            maxLength={80}
            value={form.name}
            aria-invalid={problem === 'name' || problem === 'nameInUse' || undefined}
            onChange={(e) => set({ name: e.target.value })}
          />
          {error('name')}
          {error('nameInUse')}
        </div>
        <div className="field">
          <label className="label" htmlFor="merchant-rating">
            {t('merchant.rating')}
          </label>
          <select
            id="merchant-rating"
            className="input"
            value={form.rating}
            aria-invalid={problem === 'rating' || undefined}
            onChange={(e) => set({ rating: e.target.value })}
          >
            <option value="">{t('merchant.rating.none')}</option>
            {['1', '2', '3', '4', '5'].map((n) => (
              <option key={n} value={n}>
                {t('merchant.rating.option', { n, stars: ratingStars(Number(n)) })}
              </option>
            ))}
          </select>
          {error('rating')}
        </div>
        <div className="field">
          <label className="label" htmlFor="merchant-note">
            {t('merchant.note')}
          </label>
          <textarea
            id="merchant-note"
            className="input"
            rows={3}
            value={form.note}
            aria-invalid={problem === 'note' || undefined}
            onChange={(e) => set({ note: e.target.value })}
          />
          {error('note')}
        </div>
        {problem !== null && !MERCHANT_FIELDS.includes(problem) && problem !== 'nameInUse' && (
          <p className="field-error" role="alert">
            {t(merchantMessageOf(problem))}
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
