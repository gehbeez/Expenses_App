'use client';

// EP-017 (ADR-052): S18, the receipt of an expense or of the purchase it is part of. Items and
// receipt-wide lines are typed here; a bar keeps what is left to add in view. Save draft keeps the
// receipt; Confirm first shows the categories the payment will take, then sets them (posts
// nothing). The rules and figures live in `@expense-planner/application`.
import {
  ReceiptError,
  ReceiptFormError,
  categoryPickerTree,
  deleteReceiptOf,
  emptyReceiptLine,
  parsePositiveAmount,
  receiptEditor,
  receiptFormPreview,
  saveReceiptForm,
  type ReceiptEditor,
  type ReceiptForm,
  type ReceiptFormIssue,
  type ReceiptLineForm,
  type ReceiptLineKind,
  createMerchantNamed,
  createProductNamed,
} from '@expense-planner/application';
import { currencyInfo, type Product } from '@expense-planner/contracts';
import { normalizeSearchText, receiptLineTotal } from '@expense-planner/domain';
import { categoryLook, formatAmount, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { usePinned } from '../app-state/usePinned.ts';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { CategorySelector } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ActionCancelled, useBoundSave } from '../navigation/recordIdentity.tsx';
import { useScreenParams } from '../navigation/screenParams.ts';
import { EntryNotFound } from './EntryNotFound.tsx';
import { NamedSelector, type NamedChoice } from '../merchants/MerchantSelector.tsx';
import { TX_MESSAGES, detailHref, txProblemOf } from './parts.ts';

const ADD_KINDS: readonly ReceiptLineKind[] = ['item', 'discount', 'tax', 'rounding'];

type Problem =
  | { kind: 'field'; issue: ReceiptFormIssue; line: number | null }
  | { kind: 'receipt' }
  | { kind: 'tx'; message: MessageKey };

export function ReceiptScreen() {
  const params = useScreenParams('receipt');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['transactions', 'receipt', params.id, instance],
    queryFn: async () => {
      const found = await receiptEditor(deps, active, params.id ?? '');
      if (!found) throw new Error('no receipt for this record');
      return found;
    },
    enabled: params.id !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (params.id === undefined) return <EntryNotFound refund={false} />;
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S18">
        <h1 className="screen-title">{t('receipt.title')}</h1>
        <ScreenError message={t('receipt.error.notFound')} onRetry={() => void editor.refetch()} />
      </section>
    );
  }
  return <ReceiptFormView editor={editor.data} />;
}

function ReceiptFormView({ editor: loaded }: { editor: ReceiptEditor }) {
  // EP-109: a new receipt keeps the id the form opened with.
  const editor = usePinned(loaded, ['receiptId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<ReceiptForm>(editor.initial);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  // EP-045: merchants and products added here join the editor's lists until it reloads.
  const [merchants, setMerchants] = useState(editor.merchants);
  const [products, setProducts] = useState(editor.products);
  const joined = <T extends { id: string; name: string }>(list: T[], made: T) =>
    list.some((x) => x.id === made.id)
      ? list
      : [...list, made].sort((a, b) => a.name.localeCompare(b.name));
  // ADR-047: bound to the expense S18 was opened from.
  const { save, cancelled } = useBoundSave(editor.openedFrom, setBusy);
  useFocusFirstInvalid(problem, busy);
  const { currency } = editor;
  const digits = String(currencyInfo(currency).exponent);
  const money = (amountMinor: number) => formatAmount({ currency, amountMinor }, language).text;
  // A merchant added from the picker is in this list, not yet in the loaded editor's.
  const current: ReceiptEditor = { ...editor, merchants, products };
  const preview = receiptFormPreview(current, form);
  const single = editor.singleCategory;
  const byId = new Map(editor.categories.map((o) => [o.category.id, o.category]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id);
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.color ?? null) : null,
    });
  };
  const set = (changes: Partial<ReceiptForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setReviewing(false);
  };
  const setLine = (i: number, changes: Partial<ReceiptLineForm>) =>
    set({ lines: form.lines.map((l, j) => (j === i ? { ...l, ...changes } : l)) });
  const move = (i: number, by: -1 | 1) => {
    const lines = [...form.lines];
    const [line] = lines.splice(i, 1);
    if (line) lines.splice(i + by, 0, line);
    set({ lines });
  };
  const fieldProblem = (issue: ReceiptFormIssue, line: number | null) =>
    problem?.kind === 'field' && problem.issue === issue && problem.line === line;
  const fieldError = (issue: ReceiptFormIssue, line: number | null) =>
    fieldProblem(issue, line) ? (
      <p className="field-error" role="alert">
        {t(`receipt.error.${issue}` as MessageKey, { digits })}
      </p>
    ) : null;
  const failed = (error: unknown) => {
    if (error instanceof ReceiptFormError) {
      setProblem({ kind: 'field', issue: error.issue, line: error.line });
    } else if (error instanceof ReceiptError) {
      setProblem({ kind: 'receipt' });
    } else {
      setProblem({ kind: 'tx', message: TX_MESSAGES[txProblemOf(error)] });
    }
  };
  const run = (action: 'draft' | 'confirm') => {
    setProblem(null);
    save(
      () => saveReceiptForm(deps, active, current, form, action, key),
      () => {
        toast.saved();
        router.replace(detailHref({ type: 'transaction', id: editor.openedFrom }));
      },
      failed,
    );
  };
  // Confirm first shows the categories the payment will take (plan, section 4).
  const checkFirst = () => {
    setProblem(null);
    setReviewing(true);
  };
  const nameOfCategory = (id: string | null) =>
    id === null
      ? t('receipt.spread')
      : (editor.categories.find((o) => o.category.id === id)?.fullName ?? t('receipt.noCategory'));
  const stateBadge =
    editor.receipt === null
      ? null
      : editor.receipt.status === 'confirmed'
        ? 'receipt.state.confirmed'
        : 'receipt.state.draft';

  return (
    <section className="screen" data-screen-id="S18" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('receipt.title')}
      </h1>
      {cancelled && <ActionCancelled />}

      <div className="card" data-testid="receipt-payments">
        <dl className="facts">
          {editor.payments.map((p) => (
            <div key={p.transaction.id} className="fact">
              <dt>{p.walletName}</dt>
              <dd>
                <AmountText money={{ currency, amountMinor: p.transaction.amountMinor }} />
              </dd>
            </div>
          ))}
          {editor.payments.length > 1 && (
            <div className="fact">
              <dt>{t('receipt.paid')}</dt>
              <dd>
                <AmountText money={{ currency, amountMinor: editor.paidMinor }} />
              </dd>
            </div>
          )}
        </dl>
        {stateBadge && (
          <p className="badges">
            <span className="badge" data-testid="receipt-state">
              {t(stateBadge)}
            </span>
          </p>
        )}
        {single && (
          <p className="hint" data-testid="receipt-single">
            {t('receipt.single', { name: single.fullName })}
          </p>
        )}
      </div>

      {editor.duplicatePhotoTransactionIds.length > 0 && (
        <div className="card notice" role="note" data-testid="receipt-duplicate-photo">
          <p>{t('receipt.duplicatePhoto')}</p>
          <ul className="plain-list">
            {editor.duplicatePhotoTransactionIds.map((id) => (
              <li key={id}>
                <Link href={detailHref({ type: 'transaction', id })}>
                  {t('receipt.duplicateLink')}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          run('draft');
        }}
      >
        {/* EP-045 (ADR-053): the merchant record; without one the typed name stays. */}
        <NamedSelector
          id="receipt-merchant-pick"
          label={t('receipt.merchant')}
          icon="store"
          choices={merchants}
          value={form.merchantId}
          noneLabel={t('tx.merchant.none')}
          searchLabel={t('merchant.search')}
          addLabel={(name) => t('merchant.addNamed', { name })}
          initialQuery={form.merchantName}
          onChange={(merchantId) => set({ merchantId })}
          onCreate={async (name) => {
            const merchant = await createMerchantNamed(deps, active, name);
            setMerchants((list) => joined(list, merchant));
            return merchant;
          }}
        />
        {form.merchantId === '' && (
          <div className="field">
            <label className="label" htmlFor="receipt-merchant">
              {t('receipt.merchantName')}
            </label>
            <input
              id="receipt-merchant"
              className="input"
              autoComplete="off"
              value={form.merchantName}
              aria-invalid={fieldProblem('merchant', null) || undefined}
              onChange={(e) => set({ merchantName: e.target.value })}
            />
            {fieldError('merchant', null)}
          </div>
        )}
        <div className="picker-pair">
          <div className="field">
            <label className="label" htmlFor="receipt-date">
              {t('receipt.date')}
            </label>
            <input
              id="receipt-date"
              className="input"
              type="date"
              dir="ltr"
              value={form.receiptDate}
              aria-invalid={fieldProblem('date', null) || undefined}
              onChange={(e) => set({ receiptDate: e.target.value })}
            />
            {fieldError('date', null)}
          </div>
          <div className="field">
            <label className="label" htmlFor="receipt-invoice">
              {t('receipt.invoice')}
            </label>
            <input
              id="receipt-invoice"
              className="input"
              autoComplete="off"
              value={form.invoiceNumber}
              aria-invalid={fieldProblem('invoice', null) || undefined}
              onChange={(e) => set({ invoiceNumber: e.target.value })}
            />
            {fieldError('invoice', null)}
          </div>
        </div>
        <div className="field">
          <label className="check">
            <input
              type="checkbox"
              checked={form.pricesIncludeTax}
              onChange={(e) => set({ pricesIncludeTax: e.target.checked })}
            />
            <span>{t('receipt.pricesIncludeTax')}</span>
          </label>
        </div>

        <fieldset className="field receipt-lines" data-testid="receipt-lines">
          <legend className="label">{t('receipt.lines')}</legend>
          {fieldError('noLines', null)}
          {fieldError('tooManyLines', null)}
          <ol className="split-list">
            {form.lines.map((line, i) => (
              <ReceiptLineCard
                key={line.key}
                line={line}
                index={i}
                count={form.lines.length}
                editor={editor}
                lookOf={lookOf}
                onChange={(changes) => setLine(i, changes)}
                onMove={(by) => move(i, by)}
                onRemove={() => set({ lines: form.lines.filter((_, j) => j !== i) })}
                products={products}
                onCreateProduct={async (name, unit) => {
                  const product = await createProductNamed(deps, active, name, unit);
                  setProducts((list) => joined(list, product));
                  return product;
                }}
                fieldError={fieldError}
                invalid={fieldProblem}
              />
            ))}
          </ol>
          <div className="actions actions-start">
            {ADD_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                className="button-secondary button-compact"
                onClick={() =>
                  set({
                    lines: [
                      ...form.lines,
                      emptyReceiptLine(
                        kind,
                        single?.category.id ?? form.lines[0]?.categoryId ?? null,
                      ),
                    ],
                  })
                }
              >
                {t(`receipt.add.${kind}`)}
              </button>
            ))}
          </div>
        </fieldset>

        {preview && preview.duplicates.length > 0 && (
          <div className="card notice" role="note" data-testid="receipt-duplicate">
            <p>{t('receipt.duplicate')}</p>
            <ul className="plain-list">
              {preview.duplicates.map((d) => (
                <li key={d.receipt.id}>
                  <Link href={detailHref({ type: 'transaction', id: d.transactionId })}>
                    {t('receipt.duplicateLink')}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {preview && (
          <div className="card" data-testid="receipt-categories">
            <h2 className="card-title">{t('receipt.categories')}</h2>
            <dl className="facts">
              <div className="fact">
                <dt>{t('receipt.receiptTotal')}</dt>
                <dd data-testid="receipt-total">{money(preview.totalMinor)}</dd>
              </div>
              {preview.categories.map((c) => (
                <div key={c.categoryId ?? 'spread'} className="fact">
                  <dt>{nameOfCategory(c.categoryId)}</dt>
                  <dd>{money(c.amountMinor)}</dd>
                </div>
              ))}
            </dl>
            {preview.taxIncludedMinor > 0 && (
              <p className="hint">
                {t('receipt.taxIncluded', { amount: money(preview.taxIncludedMinor) })}
              </p>
            )}
            {preview.problems.length > 0 && (
              <ul className="plain-list" data-testid="receipt-problems">
                {preview.problems.map((p) => (
                  <li key={p} className="hint">
                    {t(`receipt.problem.${p}`)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {reviewing && preview && (
          <div className="card notice" role="alertdialog" aria-labelledby="receipt-review-text">
            <p id="receipt-review-text">{t('receipt.confirmHint')}</p>
            <ul className="plain-list" data-testid="receipt-review">
              {preview.categories.map((c) => (
                <li key={c.categoryId ?? 'spread'}>
                  {nameOfCategory(c.categoryId)} · {money(c.amountMinor)}
                </li>
              ))}
            </ul>
            <div className="actions">
              <button
                type="button"
                className="button-secondary"
                onClick={() => setReviewing(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button-primary"
                disabled={busy}
                onClick={() => run('confirm')}
              >
                {t('receipt.confirm')}
              </button>
            </div>
          </div>
        )}

        {/* The bar keeps what is left to add in view, with the actions (plan, section 4). */}
        <div className="actions form-bar">
          <p
            className="hint form-bar-message"
            role="status"
            aria-live="polite"
            data-testid="receipt-left"
          >
            {preview === null
              ? ''
              : preview.leftMinor === 0
                ? t('receipt.done')
                : preview.leftMinor > 0
                  ? t('receipt.left', { amount: money(preview.leftMinor) })
                  : t('receipt.over', { amount: money(-preview.leftMinor) })}
          </p>
          {problem?.kind === 'tx' && (
            <p className="field-error form-bar-message" role="alert">
              {t(problem.message)}
            </p>
          )}
          {problem?.kind === 'receipt' && (
            <p className="field-error form-bar-message" role="alert">
              {t('receipt.problem.total')}
            </p>
          )}
          <button type="submit" className="button-secondary" disabled={busy}>
            {t('receipt.saveDraft')}
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={busy || preview === null || preview.problems.length > 0}
            onClick={checkFirst}
          >
            {t('receipt.confirm')}
          </button>
        </div>
      </form>

      {editor.receipt && (
        <div className="secondary-actions">
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => setDeleting(true)}
          >
            {t('receipt.delete')}
          </button>
        </div>
      )}
      {deleting && editor.receipt && (
        <ConfirmDialog
          message={t('receipt.deleteConfirm')}
          confirmLabel={t('receipt.delete')}
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            const receipt = editor.receipt;
            setDeleting(false);
            if (!receipt) return;
            setProblem(null);
            save(
              () => deleteReceiptOf(deps, active, receipt.id, receipt.version),
              () => router.replace(detailHref({ type: 'transaction', id: editor.openedFrom })),
              failed,
            );
          }}
        />
      )}
    </section>
  );
}

function ReceiptLineCard({
  line,
  index: i,
  count,
  editor,
  lookOf,
  onChange,
  onMove,
  onRemove,
  products,
  onCreateProduct,
  fieldError,
  invalid,
}: {
  line: ReceiptLineForm;
  index: number;
  count: number;
  editor: ReceiptEditor;
  lookOf: (node: { id: string }) => ReturnType<typeof categoryLook>;
  onChange: (changes: Partial<ReceiptLineForm>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  products: readonly Product[];
  onCreateProduct: (name: string, unit: string) => Promise<NamedChoice>;
  fieldError: (issue: ReceiptFormIssue, line: number) => React.ReactNode;
  invalid: (issue: ReceiptFormIssue, line: number) => boolean;
}) {
  const { t, language } = useLanguage();
  const n = String(i + 1);
  const id = (field: string) => `receipt-${field}-${i}`;
  const item = line.kind === 'item';
  const nodes = categoryPickerTree(editor.categories, { selectedId: line.categoryId });
  // Quantity times unit price, shown under the total a receipt may print differently.
  const worked = (() => {
    const price = parsePositiveAmount(line.unitPrice, editor.currency);
    if (price === null) return null;
    try {
      return receiptLineTotal(line.quantity.trim(), price);
    } catch {
      return null;
    }
  })();
  const text = (
    field:
      | 'description'
      | 'quantity'
      | 'unit'
      | 'unitPrice'
      | 'total'
      | 'discount'
      | 'tax'
      | 'amount'
      | 'note',
    label: MessageKey,
    numeric: boolean,
    hint?: React.ReactNode,
  ) => (
    <div className="field">
      <label className="label" htmlFor={id(field)}>
        {t(label, { n })}
      </label>
      <input
        id={id(field)}
        className="input"
        autoComplete="off"
        {...(numeric ? { dir: 'ltr', inputMode: 'decimal' as const } : {})}
        value={line[field]}
        aria-invalid={invalid(field, i) || undefined}
        onChange={(e) => onChange({ [field]: e.target.value })}
      />
      {hint}
      {fieldError(field, i)}
    </div>
  );
  return (
    <li className="split-line card" data-testid="receipt-line" data-kind={line.kind}>
      <p className="split-line-title">
        {t('receipt.line', { n })} · {t(`receipt.kind.${line.kind}`)}
      </p>
      {text('description', item ? 'receipt.description' : 'receipt.adjDescription', false)}
      {item ? (
        <>
          {/* EP-045: an optional product, for S32's prices; prefilled from the description. */}
          <NamedSelector
            id={id('product')}
            label={t('receipt.product', { n })}
            icon="basket"
            choices={products.map((p) => ({ id: p.id, name: p.name, meta: p.brand }))}
            value={line.productId}
            noneLabel={t('receipt.product.none')}
            searchLabel={t('product.search')}
            addLabel={(name) => t('product.addNamed', { name })}
            initialQuery={line.description}
            onChange={(productId) => {
              const product = products.find((p) => p.id === productId);
              onChange({
                productId,
                ...(product && line.description.trim() === '' ? { description: product.name } : {}),
                ...(product?.defaultUnit && line.unit.trim() === ''
                  ? { unit: product.defaultUnit }
                  : {}),
              });
            }}
            onCreate={(name) => onCreateProduct(name, line.unit)}
          />
          <div className="picker-pair">
            {text('quantity', 'receipt.quantity', true)}
            {text('unit', 'receipt.unit', false)}
          </div>
          {text('unitPrice', 'receipt.unitPrice', true)}
          {text(
            'total',
            'receipt.total',
            true,
            worked !== null && line.unitPrice.trim() !== '' ? (
              <p className="hint">
                {t('receipt.totalHint', {
                  amount: formatAmount({ currency: editor.currency, amountMinor: worked }, language)
                    .text,
                })}
              </p>
            ) : undefined,
          )}
          <div className="picker-pair">
            {text('discount', 'receipt.discount', true)}
            {text('tax', 'receipt.tax', true)}
          </div>
          <div className="field">
            <label className="check">
              <input
                type="checkbox"
                checked={line.taxable}
                onChange={(e) => onChange({ taxable: e.target.checked })}
              />
              <span>{t('receipt.taxable', { n })}</span>
            </label>
          </div>
        </>
      ) : (
        text(
          'amount',
          'receipt.amount',
          true,
          line.kind === 'rounding' ? (
            <p className="hint">{t('receipt.roundingHint')}</p>
          ) : undefined,
        )
      )}
      {editor.singleCategory === null && (
        <CategorySelector
          id={id('category')}
          label={t(item ? 'receipt.category' : 'receipt.adjCategory', { n })}
          nodes={nodes}
          value={line.categoryId}
          onChange={(categoryId) => onChange({ categoryId: categoryId === '' ? null : categoryId })}
          lookOf={lookOf}
          normalize={normalizeSearchText}
          {...(item
            ? {}
            : {
                noneLabel: t('receipt.spread'),
                hint: <p className="hint">{t('receipt.adjCategoryHint')}</p>,
              })}
        />
      )}
      {text('note', 'receipt.note', false)}
      <div className="actions split-line-actions">
        {i > 0 && (
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => onMove(-1)}
          >
            {t('receipt.moveUp', { n })}
          </button>
        )}
        {i < count - 1 && (
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => onMove(1)}
          >
            {t('receipt.moveDown', { n })}
          </button>
        )}
        {count > 1 && (
          <button type="button" className="button-secondary button-compact" onClick={onRemove}>
            {t('receipt.remove', { n })}
          </button>
        )}
      </div>
    </li>
  );
}
