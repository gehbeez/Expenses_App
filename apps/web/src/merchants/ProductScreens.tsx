'use client';

// EP-045 (ADR-053): S32 Products. A list with each product's latest price, a detail with its
// prices per currency and comparable unit (lowest, latest, change since the purchase before,
// and the history), and a form. Prices come from confirmed receipts only and are never
// converted between currencies or units of different measures.
import {
  deleteProduct,
  merchantIssueOf,
  openProductEditor,
  productDetail,
  productFormProblem,
  productList,
  saveProduct,
  type MerchantIssue,
  type ProductDetail,
  type ProductEditor,
  type ProductForm,
  type ProductRow,
} from '@expense-planner/application';
import type { CurrencyCode, Money } from '@expense-planner/contracts';
import { KNOWN_UNITS, normalizeSearchText, type PriceGroup } from '@expense-planner/domain';
import { formatLocalDate, unitLabel, unitPriceText, type ActionBinding } from '@expense-planner/ui';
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
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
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
import {
  MERCHANT_FIELDS,
  merchantHref,
  merchantMessageOf,
  productEditHref,
  productHref,
  productsHref,
} from './parts.ts';

const SEARCH_FROM = 10;
const money = (currency: CurrencyCode, amountMinor: number): Money => ({ currency, amountMinor });

function ProductRowView({ row }: { row: ProductRow }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const { product, latest, displayUnit } = row;
  return (
    <li className="card tag-row" data-testid="product-row" data-product={product.name}>
      <Link className="tag-row-main" href={productHref(product.id)}>
        <CategoryIcon icon="basket" size="md" />
        <span className="tag-row-text">
          <span className="choice-name">{product.name}</span>
          {product.brand !== null && <span className="hint">{product.brand}</span>}
        </span>
      </Link>
      <span className="merchant-month" data-testid="product-latest">
        {latest === null ? (
          <span className="hint">{t('product.noPrices')}</span>
        ) : (
          <>
            <span>
              {unitPriceText(money(latest.currency, latest.perUnitMinor), displayUnit, language)}
            </span>
            <span className="hint">{formatLocalDate(latest.date, language, dates)}</span>
          </>
        )}
      </span>
    </li>
  );
}

/** S32 (EP-045): products by name, with their latest price. */
export function ProductsScreen() {
  const { active } = useServices();
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const view = useQuery({ queryKey: ['products', 'list'], queryFn: () => productList(active) });
  const rows = view.data ?? [];
  const q = normalizeSearchText(query);
  const shown =
    q === ''
      ? rows
      : rows.filter((r) =>
          normalizeSearchText(`${r.product.name} ${r.product.brand ?? ''}`).includes(q),
        );
  return (
    <section className="screen" data-screen-id="S32" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S32')}
        </h1>
        {rows.length > 0 && (
          <Link className="button-primary link-button" href={productEditHref()}>
            {t('product.add')}
          </Link>
        )}
      </div>
      <p className="hint">{t('product.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : rows.length === 0 ? (
        <div className="card" data-testid="products-empty">
          <EmptyState
            icon="basket"
            title={t('product.empty')}
            action={
              <Link className="button-primary link-button" href={productEditHref()}>
                {t('product.add')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {rows.length > SEARCH_FROM && (
            <div className="search-bar">
              <Icon name="search" size={18} />
              <input
                type="search"
                className="search-bar-input"
                aria-label={t('product.search')}
                placeholder={t('product.search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
          {shown.length === 0 ? (
            <p className="empty" role="status">
              {t('ds.noMatches')}
            </p>
          ) : (
            <ul className="goal-list" data-testid="product-list">
              {shown.map((row) => (
                <ProductRowView key={row.product.id} row={row} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function ProductNotFound() {
  return (
    <RecordNotFound
      screenId="S32"
      title="screen.S32"
      message="product.error.notFound"
      list={{ href: productsHref, label: 'screen.S32' }}
    />
  );
}

export function ProductDetailScreen() {
  const id = useScreenParams('productDetail').id;
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['products', 'detail', id],
    queryFn: () => productDetail(active, id ?? ''),
    enabled: id !== undefined,
  });
  if (id === undefined || detail.data === null) return <ProductNotFound />;
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S32">
        <h1 className="screen-title">{t('screen.S32')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void detail.refetch()} />
      </section>
    );
  }
  return <ProductDetailView detail={detail.data} />;
}

/** One currency and comparable unit: lowest, latest, the change, then every purchase. */
function PriceGroupCard({ group }: { group: PriceGroup }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const per = (amountMinor: number) =>
    unitPriceText(money(group.currency, amountMinor), group.displayUnit, language);
  const where = (p: { merchantId: string | null; merchantName: string | null }) =>
    p.merchantId !== null ? (
      <Link href={merchantHref(p.merchantId)}>{p.merchantName}</Link>
    ) : (
      (p.merchantName ?? t('product.noMerchant'))
    );
  const title =
    group.displayUnit === null
      ? group.currency
      : `${group.currency} · ${unitLabel(group.displayUnit, language)}`;
  return (
    <div className="card" data-testid="price-group" data-currency={group.currency}>
      <h2 className="card-title">{title}</h2>
      <dl className="facts">
        <div>
          <dt>{t('product.latest')}</dt>
          <dd data-testid="price-latest">
            {per(group.latest.perUnitMinor)} · {formatLocalDate(group.latest.date, language, dates)}
          </dd>
        </div>
        <div>
          <dt>{t('product.lowest')}</dt>
          <dd data-testid="price-lowest">
            {per(group.lowest.perUnitMinor)} · {formatLocalDate(group.lowest.date, language, dates)}{' '}
            · {where(group.lowest)}
          </dd>
        </div>
        {group.changeMinor !== null && (
          <div>
            <dt>{t('product.change')}</dt>
            <dd data-testid="price-change">
              {group.changeMinor === 0
                ? t('product.change.none')
                : t(group.changeMinor > 0 ? 'product.change.up' : 'product.change.down', {
                    amount: per(Math.abs(group.changeMinor)),
                  })}
            </dd>
          </div>
        )}
      </dl>
      <h3 className="section-title">{t('product.history')}</h3>
      <ul className="history" data-testid="price-history">
        {[...group.points].reverse().map((p) => (
          <li
            key={`${p.receiptId}-${p.date}-${p.quantity}-${p.totalMinor}`}
            className="history-item"
            data-testid="price-point"
          >
            <span className="history-label">
              {formatLocalDate(p.date, language, dates)} · {where(p)}
            </span>
            <span className="history-delta">
              <AmountText money={money(p.currency, p.totalMinor)} />
            </span>
            <span className="hint">
              {t('product.quantity', {
                quantity: p.quantity,
                unit: p.unit === null ? '' : unitLabel(p.unit, language),
              }).trim()}{' '}
              · {per(p.perUnitMinor)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProductDetailView({ detail }: { detail: ProductDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const router = useRouter();
  const { product, groups } = detail;
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const action = useRecordAction(product.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  return (
    <section className="screen" data-screen-id="S32" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {product.name}
      </h1>
      {(product.brand !== null || product.defaultUnit !== null) && (
        <dl className="facts card">
          {product.brand !== null && (
            <div>
              <dt>{t('product.brand')}</dt>
              <dd data-testid="product-brand">{product.brand}</dd>
            </div>
          )}
          {product.defaultUnit !== null && (
            <div>
              <dt>{t('product.defaultUnit')}</dt>
              <dd>{unitLabel(product.defaultUnit, language)}</dd>
            </div>
          )}
        </dl>
      )}
      {cancelled && <ActionCancelled />}
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(merchantMessageOf(problem))}
        </p>
      )}
      <div className="actions actions-start">
        <Link className="button-secondary link-button" href={productEditHref(product.id)}>
          {t('product.edit')}
        </Link>
        <button
          type="button"
          className="button-secondary"
          data-testid="product-delete"
          disabled={busy}
          onClick={() => {
            setConfirming(true);
            setBound(action.bind());
            setCancelled(false);
          }}
        >
          {t('product.delete')}
        </button>
      </div>
      {groups.length === 0 ? (
        <div className="card">
          <p className="hint">{t('product.noPrices.hint')}</p>
        </div>
      ) : (
        <>
          {groups.length > 1 && <p className="hint">{t('product.notConverted')}</p>}
          {groups.map((g) => (
            <PriceGroupCard key={`${g.currency}-${g.group}`} group={g} />
          ))}
        </>
      )}
      {confirming && (
        <ConfirmDialog
          message={t('product.deleteConfirm', { name: product.name })}
          confirmLabel={t('product.delete')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            setProblem(null);
            setCancelled(false);
            runBound(action, bound, product.id, () => deleteProduct(deps, active, product), {
              busy: setBusy,
              done: () => router.replace(productsHref),
              failed: (error) => setProblem(merchantIssueOf(error)),
              cancelled: () => setCancelled(true),
            });
          }}
        />
      )}
    </section>
  );
}

/** S32 product form: /product/edit/ adds, #id=… edits. */
export function ProductEditorScreen() {
  const id = useScreenParams('productEdit').id ?? null;
  const malformed = useMalformedId('productEdit');
  const { active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['products', 'editor', id ?? 'new', instance],
    queryFn: () => openProductEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (malformed || (loaded.isError && merchantIssueOf(loaded.error) === 'notFound')) {
    return <ProductNotFound />;
  }
  if (loaded.isPending) return <p role="status">{t('common.loading')}</p>;
  if (loaded.isError) {
    return (
      <section className="screen" data-screen-id="S32">
        <h1 className="screen-title">{t('product.edit')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void loaded.refetch()} />
      </section>
    );
  }
  return <ProductEditorForm key={id ?? 'new'} editor={loaded.data} />;
}

function ProductEditorForm({ editor }: { editor: ProductEditor }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<ProductForm>(editor.form);
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(editor.product?.id ?? 'new', setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<ProductForm>) => setForm((f) => ({ ...f, ...changes }));
  const error = (issue: MerchantIssue) =>
    problem === issue ? (
      <p className="field-error" role="alert">
        {t(issue === 'nameInUse' ? 'product.error.nameInUse' : merchantMessageOf(issue))}
      </p>
    ) : null;
  return (
    <section className="screen" data-screen-id="S32" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editor.product ? t('product.edit') : t('product.add')}
      </h1>
      {cancelled && <ActionCancelled />}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const first = productFormProblem(form);
          if (first) {
            setProblem(first);
            return;
          }
          setProblem(null);
          save(
            () => saveProduct(deps, active, editor.product, form),
            (saved) => {
              toast.saved();
              router.replace(productHref(saved.id));
            },
            (err) => setProblem(merchantIssueOf(err)),
          );
        }}
      >
        <div className="field">
          <label className="label" htmlFor="product-name">
            {t('product.name')}
          </label>
          <input
            id="product-name"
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
          <label className="label" htmlFor="product-brand">
            {t('product.brand.optional')}
          </label>
          <input
            id="product-brand"
            className="input"
            maxLength={80}
            value={form.brand}
            aria-invalid={problem === 'brand' || undefined}
            onChange={(e) => set({ brand: e.target.value })}
          />
          {error('brand')}
        </div>
        <div className="field">
          <label className="label" htmlFor="product-unit">
            {t('product.defaultUnit.optional')}
          </label>
          <input
            id="product-unit"
            className="input"
            maxLength={16}
            list="product-units"
            value={form.defaultUnit}
            aria-invalid={problem === 'unit' || undefined}
            onChange={(e) => set({ defaultUnit: e.target.value })}
          />
          <datalist id="product-units">
            {KNOWN_UNITS.map((u) => (
              <option key={u} value={u}>
                {unitLabel(u, language)}
              </option>
            ))}
          </datalist>
          <p className="hint">{t('product.unit.hint')}</p>
          {error('unit')}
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
