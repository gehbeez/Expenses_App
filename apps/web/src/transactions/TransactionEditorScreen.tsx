'use client';

import { installmentsHref } from '../debts/parts.ts';
import {
  isCrossCurrency,
  openTransactionEditor,
  amountText,
  parsePositiveAmount,
  destinationAtTypedRate,
  previewTransferRate,
  suggestedTransferRate,
  saveTransaction,
  isSplitForm,
  withSplit,
  type EntryType,
  type TransactionEditor,
  categoryPickerTree,
  type TransactionForm,
} from '@expense-planner/application';
import {
  TemplateError,
  currencyDecimals,
  saveTemplate,
  templateFormOf,
  type TemplateProblem,
} from '@expense-planner/application';
import type { Priority } from '@expense-planner/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import { ActionCancelled, useBoundSave } from '../navigation/recordIdentity.tsx';
import { useMalformedParam, useScreenParams } from '../navigation/screenParams.ts';
import { useCallback, useState } from 'react';
import {
  createMerchantNamed,
  createTag,
  recurringFormOfTransaction,
  restoreTemplateById,
} from '@expense-planner/application';
import { localDateOf, normalizeSearchText } from '@expense-planner/domain';
import { useServices } from '../app-state/AppProvider.tsx';
import { handOffDraft, ruleEditorHref } from '../recurring/parts.ts';
import { AmountText } from '../components/AmountText.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { CategoryIcon, CurrencyAmountInput } from '../components/premium.tsx';
import { CategorySelector, WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import {
  categoryLook,
  formatAmount,
  formatLocalDate,
  toIsolatedText,
  personDisplayName,
} from '@expense-planner/ui';
import { useToast } from '../components/Toast.tsx';
import { PhotoField, PhotosNotSaved, usePendingPhotos } from '../photos/Photos.tsx';
import type { PhotoProblem } from '@expense-planner/application';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { keepUnsavedLinks } from './UnsavedLinksNotice.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { useDates } from '../language/useDates.ts';
import { RefundEditorScreen } from '../refunds/RefundScreens.tsx';
import { PurchasePayments, purchaseTotalMinor } from './PurchasePayments.tsx';
import { SplitLines } from './SplitLines.tsx';
import { CardField, ForField } from './ForField.tsx';
import { EventSelector, TagSelector } from '../tags/LabelFields.tsx';
import { NamedSelector } from '../merchants/MerchantSelector.tsx';
import { AmountField } from '../wallets/parts.tsx';
import {
  TX_MESSAGES,
  detailHref,
  refundHref,
  refundRequestFromParams,
  requestFromParams,
  txProblemOf,
  type TxProblem,
} from './parts.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { AwaitingDataNotice } from '../sync/CloudScreen.tsx';
import { usePinned } from '../app-state/usePinned.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

const TYPES: readonly EntryType[] = ['expense', 'income', 'transfer'];
const PRIORITIES: readonly Priority[] = ['essential', 'normal', 'discretionary'];

/**
 * S04 add/edit transaction (EP-010), and its refund form. EP-107: the request is in the address
 * fragment (ADR-046), and the page starts the screen again for each request (RecordScope).
 */
export function TransactionEditorScreen() {
  const params = new URLSearchParams(useScreenParams('add'));
  // A malformed record reference never opens an empty form that would save a new record.
  const malformed = useMalformedParam('add', 'edit', 'duplicate', 'occurrence', 'of', 'template');
  if (malformed) {
    return (
      <RecordNotFound
        screenId="S04"
        title="screen.S04"
        message="tx.error.notFound"
        list={{ href: '/more/transactions/', label: 'screen.S03' }}
      />
    );
  }
  const refund = refundRequestFromParams(params);
  return refund ? <RefundEditorScreen request={refund} /> : <EntryEditorScreen params={params} />;
}

function EntryEditorScreen({ params }: { params: URLSearchParams }) {
  const request = requestFromParams(params);
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['transactions', 'editor', params.toString(), instance],
    queryFn: () => openTransactionEditor(deps, active, request),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S04">
        <h1 className="screen-title">{t('screen.S04')}</h1>
        <ScreenError
          message={t(TX_MESSAGES[txProblemOf(editor.error)])}
          onRetry={() => void editor.refetch()}
        />
      </section>
    );
  }
  return <EditorForm key={params.toString()} editor={editor.data} />;
}

function EditorForm({ editor: loaded }: { editor: TransactionEditor }) {
  // EP-109: a new record keeps the ids the form opened with.
  const editor = usePinned(loaded, ['ids']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const [form, setForm] = useState<TransactionForm>(editor.form);
  const [problem, setProblem] = useState<TxProblem | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstInvalid(problem, busy);
  // EP-107 (ADR-047): the save is bound to the request the form opened on; after a move to
  // another record or form it is cancelled, and nothing is written.
  const bound = useBoundSave(editor.editing?.ref.id ?? 'new', setBusy);
  // One key per form: a repeated save posts once (S04 acceptance).
  const [key] = useState(() => deps.ids.newId());
  // "More details" opens by itself when one of its fields has a value (an edit, a template).
  const [moreOpen, setMoreOpen] = useState(
    () =>
      editor.form.priority !== null ||
      !!editor.form.personId ||
      editor.form.excludeFromBalance ||
      (editor.form.tagIds?.length ?? 0) > 0 ||
      !!editor.form.eventId ||
      !!editor.form.merchantId ||
      !!editor.form.assetId ||
      (editor.form.forShares?.lines.length ?? 0) > 0 ||
      !!editor.form.cardId,
  );
  // EP-039 (B1): tags added from the S04 sheet join the editor's list until it reloads.
  const [tags, setTags] = useState(editor.tags ?? []);
  // EP-045: merchants added from the S04 sheet join the editor's list the same way.
  const [merchants, setMerchants] = useState(editor.merchants ?? []);
  const set = (changes: Partial<TransactionForm>) => setForm((f) => ({ ...f, ...changes }));
  const setCardId = useCallback((cardId: string) => setForm((f) => ({ ...f, cardId })), []);
  // EP-094: photos chosen here are added once the record is saved.
  const photos = usePendingPhotos(editor.editing?.ref.id ?? null);
  const [photosFailed, setPhotosFailed] = useState<{ problem: PhotoProblem; href: string } | null>(
    null,
  );

  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  const isTransfer = form.type === 'transfer';
  // EP-048: a split replaces the one category with lines; an occurrence keeps one (D6).
  const split = isSplitForm(form);
  const canSplit = !isTransfer && editor.occurrence === null;
  const crossCurrency = isCrossCurrency(editor, form);
  const rate = previewTransferRate(editor, form);
  // EP-030 "Enter rate": the form holds a typed rate only in this mode.
  const rateMode = crossCurrency && form.rate !== undefined;
  const suggested = suggestedTransferRate(editor, form);
  const arriving = rateMode ? destinationAtTypedRate(editor, form) : null;
  // EP-017 (D8): a new expense may be paid from several wallets; its total is the payments'.
  const purchaseMode = form.payments !== undefined;
  const canPurchase =
    editor.mode === 'create' && editor.occurrence === null && form.type === 'expense';
  const purchaseTotal = form.payments ? purchaseTotalMinor(editor, form.payments) : null;
  const purchaseWallet = editor.wallets.find((w) => w.id === form.payments?.[0]?.walletId);
  // What the split lines and "For" divide: the purchase's total in purchase mode.
  const wholeForm: TransactionForm =
    form.payments && purchaseWallet
      ? {
          ...form,
          walletId: purchaseWallet.id,
          amount: purchaseTotal === null ? '' : amountText(purchaseTotal, purchaseWallet.currency),
        }
      : form;
  const amountPreview = purchaseMode
    ? purchaseTotal
    : wallet
      ? parsePositiveAmount(form.amount, wallet.currency)
      : null;
  const categories = form.type === 'transfer' ? [] : editor.categories[form.type];
  // ADR-017: pick a main category, then optionally one of its subcategories. The form keeps
  // one category id; changing the main category drops a subcategory of another one.
  const selected = categories.find((o) => o.category.id === form.categoryId);
  // Phase 2D: one tree picker (P2-1, P2-3) and the latest categories as one-tap choices (P2-2).
  const categoryNodes = categoryPickerTree(categories, { selectedId: form.categoryId || null });
  const byId = new Map(categories.map((o) => [o.category.id, o.category]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id);
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.color ?? null) : null,
    });
  };
  const recentIds = form.type === 'transfer' ? [] : (editor.recentCategoryIds?.[form.type] ?? []);
  const recentOptions = recentIds
    .map((id) => categories.find((o) => o.category.id === id))
    .filter(
      (o): o is (typeof categories)[number] => o !== undefined && o.category.archivedAt === null,
    );
  const walletChoices: WalletChoice[] = editor.wallets.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
  }));
  const errorText = (field: TxProblem) =>
    problem === field
      ? t(TX_MESSAGES[field], {
          digits: String(
            currencyDecimals(
              (field === 'destinationAmount' ? destination : wallet)?.currency ?? 'SAR',
            ),
          ),
        })
      : undefined;
  const error = (field: TxProblem) =>
    problem === field ? (
      <p className="field-error" role="alert" id={`error-${field}`}>
        {t(TX_MESSAGES[field], {
          digits: String(
            currencyDecimals(
              (field === 'destinationAmount' ? destination : wallet)?.currency ?? 'SAR',
            ),
          ),
        })}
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
    <section className="screen" data-screen-id="S04" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t(
          editor.occurrence
            ? 'rec.confirmTitle'
            : editor.mode === 'edit'
              ? 'tx.editTitle'
              : 'screen.S04',
        )}
      </h1>
      <AwaitingDataNotice />
      {bound.cancelled && <ActionCancelled />}
      {editor.occurrence ? (
        <div className="card notice" role="note" data-testid="from-occurrence">
          <p>{t('rec.confirmFrom', { title: editor.occurrence.ruleTitle })}</p>
          {editor.occurrence.blockedReason && (
            <p className="field-error">{t(`rec.blocked.${editor.occurrence.blockedReason}`)}</p>
          )}
          {editor.occurrence.replaced.map((what) => (
            <p key={what} className="field-error">
              {t(`tpl.replace.${what}`)}
            </p>
          ))}
        </div>
      ) : editor.template ? (
        <div className="card notice" role="note" data-testid="from-template">
          <p>{t('tpl.from', { title: editor.template.title })}</p>
          {editor.template.archived && <ArchivedTemplateNote id={editor.template.id} />}
          {editor.template.replaced.map((what) => (
            <p key={what} className="field-error">
              {t(`tpl.replace.${what}`)}
            </p>
          ))}
        </div>
      ) : null}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // A photo still being prepared would be left out (EP-111).
          if (photos.preparing) return;
          setProblem(null);
          setPhotosFailed(null);
          bound.save(
            async () => {
              const ref = await saveTransaction(deps, active, editor, form, key);
              return { ref, failed: await photos.attach({ kind: ref.type, id: ref.id }) };
            },
            // An edit returns to the S05 it came from (refreshed by the change event); a new
            // entry or a duplicate replaces the editor with its own S05.
            ({ ref, failed }) => {
              // EP-115 (F2): the record is saved; links it could not save are named on S05.
              if (ref.unsaved) keepUnsavedLinks(active.profile.id, ref.id, ref.unsaved);
              if (failed) {
                setPhotosFailed({ problem: failed, href: detailHref(ref) });
                return;
              }
              toast.saved();
              if (editor.mode === 'edit' && window.history.length > 1) router.back();
              else router.replace(detailHref(ref));
            },
            (e: unknown) => setProblem(txProblemOf(e)),
          );
        }}
      >
        <fieldset className="field">
          <legend className="label">{t('tx.type')}</legend>
          <div
            // Phase 2D: one row from 360 px; below that the choices wrap (CSS).
            className="segmented segmented-type"
            role="radiogroup"
          >
            {TYPES.map((type) => (
              <button
                key={type}
                type="button"
                role="radio"
                className="segment"
                aria-checked={form.type === type}
                // An edit cannot turn a transfer into a transaction or back (EP-010); an
                // occurrence keeps its rule's type.
                disabled={
                  (editor.mode === 'edit' && (type === 'transfer') !== isTransfer) ||
                  (editor.occurrence !== null && type !== form.type)
                }
                onClick={() =>
                  set({
                    type,
                    categoryId: '',
                    // EP-017: only an expense is paid from several wallets.
                    payments: type === 'expense' ? form.payments : undefined,
                    // The lines' categories belong to the old type; a transfer is never split.
                    split:
                      type === 'transfer'
                        ? undefined
                        : form.split?.map((l) => ({ ...l, categoryId: '' })),
                  })
                }
              >
                {t(`tx.type.${type}`)}
              </button>
            ))}
            {editor.mode === 'create' && !editor.template && !editor.occurrence && (
              <button
                type="button"
                role="radio"
                className="segment"
                aria-checked={false}
                onClick={() => router.replace(refundHref())}
              >
                {t('tx.type.refund')}
              </button>
            )}
          </div>
        </fieldset>

        {!purchaseMode && (
          <CurrencyAmountInput
            id="tx-amount"
            label={t('tx.amount')}
            value={form.amount}
            currency={wallet?.currency ?? ''}
            onChange={(amount) => set({ amount })}
            error={errorText('amount')}
          />
        )}
        {!purchaseMode && amountPreview !== null && wallet && (
          <p className="preview" data-testid="amount-preview">
            <AmountText money={{ currency: wallet.currency, amountMinor: amountPreview }} />
          </p>
        )}

        <div className="picker-pair">
          {!purchaseMode && (
            <WalletSelector
              id="tx-wallet"
              label={t(isTransfer ? 'tx.from' : 'tx.wallet')}
              wallets={walletChoices}
              value={form.walletId || null}
              onChange={(walletId) => set({ walletId })}
              error={errorText('wallet')}
            />
          )}
          {!isTransfer && !split && (
            <CategorySelector
              id="tx-category"
              label={t('tx.category')}
              nodes={categoryNodes}
              value={form.categoryId || null}
              onChange={(categoryId) => set({ categoryId })}
              lookOf={lookOf}
              recentIds={recentIds}
              normalize={normalizeSearchText}
              error={errorText('category')}
            />
          )}
        </div>
        {canSplit && (
          <button
            type="button"
            className="button-secondary button-compact"
            data-testid="split-toggle"
            aria-expanded={split}
            onClick={() => setForm((f) => withSplit(f, !isSplitForm(f)))}
          >
            {t(split ? 'tx.split.stop' : 'tx.split.start')}
          </button>
        )}
        {canPurchase && (
          <button
            type="button"
            className="button-secondary button-compact"
            data-testid="purchase-toggle"
            aria-expanded={purchaseMode}
            onClick={() =>
              setForm((f) =>
                f.payments
                  ? {
                      ...f,
                      payments: undefined,
                      walletId: f.payments[0]?.walletId ?? f.walletId,
                      amount: '',
                      cardId: '',
                    }
                  : {
                      ...f,
                      payments: [
                        { walletId: f.walletId, amount: f.amount, cardId: f.cardId ?? '' },
                        { walletId: '', amount: '', cardId: '' },
                      ],
                    },
              )
            }
          >
            {t(purchaseMode ? 'purchase.stop' : 'purchase.start')}
          </button>
        )}
        {form.payments && (
          <PurchasePayments
            editor={editor}
            payments={form.payments}
            invalid={problem === 'payments'}
            onChange={(payments) => set({ payments })}
          />
        )}
        {split && (
          <SplitLines
            editor={editor}
            form={wholeForm}
            categories={categories}
            lookOf={lookOf}
            recentIds={recentIds}
            invalid={problem === 'split'}
            onChange={(lines) => set({ split: lines })}
          />
        )}
        {!split && recentOptions.length > 0 && (
          <div
            className="recent-categories"
            role="group"
            aria-label={t('tx.recentCategories')}
            data-testid="recent-categories"
          >
            {recentOptions.map((o) => {
              const look = lookOf({ id: o.category.id });
              return (
                <button
                  key={o.category.id}
                  type="button"
                  className="filter-chip"
                  title={o.fullName}
                  aria-pressed={form.categoryId === o.category.id}
                  onClick={() => set({ categoryId: o.category.id })}
                >
                  <CategoryIcon icon={look.icon} colorKey={look.key} size="sm" />
                  {o.name}
                </button>
              );
            })}
          </div>
        )}
        {!isTransfer && !split && selected && selected.mainId !== selected.category.id && (
          <p className="hint" data-testid="category-path">
            {t('tx.category.selected', { path: selected.fullName })}
          </p>
        )}

        {isTransfer && (
          <>
            <WalletSelector
              id="tx-destination"
              label={t('tx.to')}
              compact={false}
              wallets={walletChoices.filter((w) => w.id !== form.walletId)}
              value={form.destinationWalletId || null}
              onChange={(destinationWalletId) => set({ destinationWalletId })}
              error={errorText('destinationWallet')}
            />
            {crossCurrency && destination && wallet && (
              <>
                <p className="label" id="rate-mode-label">
                  {t('tx.rateMode')}
                </p>
                <SegmentedControl
                  labelledBy="rate-mode-label"
                  value={rateMode ? 'rate' : 'amount'}
                  onChange={(mode) =>
                    set(
                      mode === 'rate'
                        ? { rate: form.rate ?? suggested?.rate ?? '' }
                        : { rate: undefined },
                    )
                  }
                  options={[
                    { value: 'amount', label: t('tx.rateMode.amount') },
                    { value: 'rate', label: t('tx.rateMode.rate') },
                  ]}
                />
                {rateMode ? (
                  <div className="field">
                    <label className="label" htmlFor="tx-rate">
                      {t('tx.rateInput', { from: wallet.currency, to: destination.currency })}
                    </label>
                    <input
                      id="tx-rate"
                      className="input"
                      inputMode="decimal"
                      dir="ltr"
                      autoComplete="off"
                      value={form.rate ?? ''}
                      aria-invalid={problem === 'rate' || undefined}
                      aria-describedby={suggested ? 'tx-rate-hint' : undefined}
                      onChange={(e) => set({ rate: e.target.value })}
                    />
                    {suggested && (
                      <p className="hint" id="tx-rate-hint" data-testid="rate-suggested">
                        {t('tx.rateSuggested', {
                          rate: suggested.rate,
                          date: formatLocalDate(suggested.setOn, language, dates),
                        })}
                      </p>
                    )}
                    {arriving !== null && (
                      <p className="preview" data-testid="arriving">
                        {t('tx.arriving', {
                          amount: toIsolatedText(
                            formatAmount(
                              { currency: destination.currency, amountMinor: arriving },
                              language,
                            ),
                          ),
                        })}
                      </p>
                    )}
                    {error('rate')}
                  </div>
                ) : (
                  <>
                    <AmountField
                      id="tx-received"
                      currency={destination.currency}
                      label={t('tx.received')}
                      value={form.destinationAmount}
                      onChange={(destinationAmount) => set({ destinationAmount })}
                      invalid={problem === 'destinationAmount'}
                      hint={t('tx.received.hint')}
                    />
                    {rate && (
                      <p className="preview" data-testid="rate">
                        {t('tx.rate', { from: wallet.currency, rate, to: destination.currency })}
                      </p>
                    )}
                    {error('destinationAmount')}
                  </>
                )}
              </>
            )}
            <AmountField
              id="tx-fee"
              currency={wallet?.currency ?? ''}
              label={t('tx.fee')}
              value={form.fee}
              onChange={(fee) => set({ fee })}
              invalid={problem === 'fee'}
              hint={t('tx.fee.hint')}
            />
            {error('fee')}
          </>
        )}

        <div className="field">
          <label className="label" htmlFor="tx-date">
            {t('tx.dateTime')}
          </label>
          <input
            id="tx-date"
            className="input"
            type="datetime-local"
            dir="ltr"
            value={form.localDateTime}
            aria-invalid={problem === 'date'}
            onChange={(e) => set({ localDateTime: e.target.value })}
          />
          <HijriHint value={form.localDateTime} testId="tx-date-hijri" />
          {error('date')}
        </div>

        <div className="field">
          <label className="label" htmlFor="tx-note">
            {t('tx.note')}
          </label>
          <textarea
            id="tx-note"
            className="input textarea"
            rows={3}
            value={form.note}
            aria-invalid={problem === 'note'}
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

        {!isTransfer && (
          <details
            className="more-details"
            open={moreOpen}
            onToggle={(e) => setMoreOpen(e.currentTarget.open)}
          >
            <summary>{t('tx.moreDetails')}</summary>
            {form.type === 'expense' && (
              <div className="field">
                <label className="label" htmlFor="tx-priority">
                  {t('tx.priority')}
                </label>
                <select
                  id="tx-priority"
                  className="input"
                  value={form.priority ?? ''}
                  onChange={(e) => set({ priority: (e.target.value || null) as Priority | null })}
                >
                  <option value="">{t('priority.none')}</option>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {t(`priority.${p}`)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {form.type === 'expense' && (editor.people?.length ?? 0) > 0 && (
              <ForField
                people={editor.people ?? []}
                selfId={editor.selfPersonId ?? null}
                value={form.forShares ?? { mode: 'percent', lines: [] }}
                onChange={(forShares) => set({ forShares })}
                amountMinor={amountPreview}
                currency={(purchaseMode ? purchaseWallet : wallet)?.currency ?? 'SAR'}
                invalid={problem === 'for'}
              />
            )}
            {(form.type === 'income' || form.type === 'expense') && !purchaseMode && (
              <CardField
                cards={editor.cards ?? []}
                walletId={form.walletId}
                value={form.cardId ?? ''}
                initial={editor.form.cardId ?? ''}
                onChange={setCardId}
                invalid={problem === 'card'}
              />
            )}
            {!isTransfer && (editor.people?.length ?? 0) > 0 && (
              <div className="field">
                <label className="label" htmlFor="tx-person">
                  {t('tx.person')}
                </label>
                <select
                  id="tx-person"
                  className="input"
                  value={form.personId ?? ''}
                  onChange={(e) => set({ personId: e.target.value })}
                >
                  <option value="">{t('tx.person.none')}</option>
                  {editor.people?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {personDisplayName(p.name, p.id === editor.selfPersonId, language)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(form.type === 'income' || form.type === 'expense') && (
              <>
                <TagSelector
                  id="tx-tags"
                  tags={tags}
                  value={form.tagIds ?? []}
                  onChange={(tagIds) => set({ tagIds })}
                  onCreate={async (name) => {
                    const tag = await createTag(deps, active, name);
                    setTags((list) =>
                      list.some((x) => x.id === tag.id)
                        ? list
                        : [...list, tag].sort((a, b) => a.name.localeCompare(b.name)),
                    );
                    return tag;
                  }}
                />
                <EventSelector
                  id="tx-event"
                  events={editor.events ?? []}
                  date={form.localDateTime.slice(0, 10)}
                  value={form.eventId ?? ''}
                  onChange={(eventId) => set({ eventId })}
                />
                <NamedSelector
                  id="tx-merchant"
                  label={t('tx.merchant')}
                  icon="store"
                  choices={merchants}
                  value={form.merchantId ?? ''}
                  noneLabel={t('tx.merchant.none')}
                  searchLabel={t('merchant.search')}
                  addLabel={(name) => t('merchant.addNamed', { name })}
                  onChange={(merchantId) => set({ merchantId })}
                  onCreate={async (name) => {
                    const merchant = await createMerchantNamed(deps, active, name);
                    setMerchants((list) =>
                      list.some((x) => x.id === merchant.id)
                        ? list
                        : [...list, merchant].sort((a, b) => a.name.localeCompare(b.name)),
                    );
                    return merchant;
                  }}
                />
                {/* EP-042 (A7): only when an asset exists; choosing one posts nothing. */}
                {((editor.assets?.length ?? 0) > 0 || !!form.assetId) && (
                  <NamedSelector
                    id="tx-asset"
                    label={t('tx.asset')}
                    icon="gem"
                    choices={(editor.assets ?? []).map((a) => ({
                      id: a.id,
                      name: a.name,
                      meta:
                        a.disposal === null
                          ? null
                          : t(
                              a.disposal.kind === 'sold'
                                ? 'asset.state.sold'
                                : 'asset.state.closed',
                            ),
                    }))}
                    value={form.assetId ?? ''}
                    noneLabel={t('tx.asset.none')}
                    searchLabel={t('asset.search')}
                    testId="tx-asset"
                    onChange={(assetId) => set({ assetId })}
                  />
                )}
              </>
            )}
            {!isTransfer && (
              <div className="field">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={form.excludeFromBalance}
                    aria-describedby={form.excludeFromBalance ? 'exclude-hint' : undefined}
                    onChange={(e) => set({ excludeFromBalance: e.target.checked })}
                  />
                  <span>{t('tx.exclude')}</span>
                </label>
                {form.excludeFromBalance && (
                  <p className="hint" id="exclude-hint" data-testid="exclude-hint">
                    {t('tx.exclude.hint')}{' '}
                    <Link href="/more/settings/">{t('tx.exclude.settings')}</Link>
                  </p>
                )}
              </div>
            )}
          </details>
        )}

        {photosFailed && <PhotosNotSaved problem={photosFailed.problem} href={photosFailed.href} />}

        {/* Phase 2D (D3): Cancel and Save stay at the bottom of the screen on phones. */}
        {/* A refused save is said in the bar, in view however long the form is (EP-048). */}
        <div className="actions form-bar">
          {problem !== null &&
            ![
              'amount',
              'wallet',
              'destinationWallet',
              'destinationAmount',
              'category',
              'date',
              'note',
              'fee',
              'split',
            ].includes(problem) && (
              <p className="field-error form-bar-message" role="alert">
                {t(TX_MESSAGES[problem])}
              </p>
            )}
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy || photos.preparing}>
            {t('common.save')}
          </button>
        </div>
      </form>
      <div className="secondary-actions">
        {editor.mode === 'create' && !editor.template && !editor.occurrence && (
          <Link className="button-secondary button-compact" href="/more/templates/">
            {t('tpl.addFrom')}
          </Link>
        )}
        {!editor.occurrence && !split && !purchaseMode && (
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => {
              const today = localDateOf(deps.clock.now(), active.profile.timeZone);
              handOffDraft(recurringFormOfTransaction(form, today));
              router.push(ruleEditorHref({ draft: true }));
            }}
          >
            {t('rec.make')}
          </button>
        )}
        {/* EP-038 (D8): a new expense can be bought in installments instead, with what is typed. */}
        {editor.mode === 'create' &&
          !editor.occurrence &&
          !split &&
          !purchaseMode &&
          form.type === 'expense' && (
            <Link
              className="button-secondary button-compact"
              href={installmentsHref({
                amount: form.amount,
                category: form.categoryId,
                wallet: form.walletId,
                note: form.note,
                at: form.localDateTime,
              })}
            >
              {t('inst.buy')}
            </Link>
          )}
      </div>
      {split && !purchaseMode && (
        <p className="hint" data-testid="split-no-template">
          {t('tx.split.noTemplate')}
        </p>
      )}
      {purchaseMode && (
        <p className="hint" data-testid="purchase-no-template">
          {t('purchase.noTemplate')}
        </p>
      )}
      {!editor.occurrence && !split && !purchaseMode && (
        <SaveAsTemplate editor={editor} form={form} />
      )}
    </section>
  );
}

/** "Save as template" (EP-015): stores the form's defaults; never posts anything. */
function SaveAsTemplate({ editor, form }: { editor: TransactionEditor; form: TransactionForm }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<'saved' | TemplateProblem | 'generic' | null>(null);
  const suggested =
    editor.categories[form.type === 'transfer' ? 'expense' : form.type].find(
      (o) => o.category.id === form.categoryId,
    )?.name ?? (form.type === 'transfer' ? t('tx.type.transfer') : '');
  return (
    <div className="card">
      {!open ? (
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setTitle(suggested);
            setStatus(null);
            setOpen(true);
          }}
        >
          {t('tpl.saveAs')}
        </button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveTemplate(
              deps,
              active,
              { template: null, wallets: editor.wallets },
              templateFormOf(form, title),
            )
              .then(() => {
                setStatus('saved');
                setOpen(false);
              })
              .catch((error: unknown) =>
                setStatus(error instanceof TemplateError ? error.problem : 'generic'),
              );
          }}
        >
          <div className="field">
            <label className="label" htmlFor="template-title">
              {t('tpl.saveAsTitle')}
            </label>
            <input
              id="template-title"
              className="input"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          {status !== null && status !== 'saved' && (
            <p className="field-error" role="alert">
              {status === 'generic' ? t('error.generic') : t(`tpl.error.${status}`)}
            </p>
          )}
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="button-primary">
              {t('tpl.saveAs')}
            </button>
          </div>
        </form>
      )}
      {status === 'saved' && <p role="status">{t('tpl.saved')}</p>}
    </div>
  );
}

/**
 * EP-065: S04 opened from an old link to an archived template. The form is filled as usual;
 * Restore brings the template back to S12. Nothing posts either way.
 */
function ArchivedTemplateNote({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [state, setState] = useState<'archived' | 'restored' | 'failed'>('archived');
  if (state === 'restored') return <p role="status">{t('tpl.restoredNotice')}</p>;
  return (
    <div className="actions actions-start" data-testid="template-archived-note">
      <p>{t('tpl.archivedNotice')}</p>
      <button
        type="button"
        className="button-secondary button-compact"
        onClick={() => {
          void restoreTemplateById(deps, active, id).then(
            () => setState('restored'),
            () => setState('failed'),
          );
        }}
      >
        {t('tpl.restore')}
      </button>
      {state === 'failed' && (
        <p className="field-error" role="alert">
          {t('error.generic')}
        </p>
      )}
    </div>
  );
}
