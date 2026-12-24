import { installmentsRoute } from '../debts/parts.ts';
import {
  TemplateError,
  amountText,
  saveTemplate,
  templateFormOf,
  type TemplateProblem,
  currencyDecimals,
  isCrossCurrency,
  instantOfForm,
  openTransactionEditor,
  parsePositiveAmount,
  destinationAtTypedRate,
  previewTransferRate,
  suggestedTransferRate,
  saveTransaction,
  isSplitForm,
  withSplit,
  type EditorRequest,
  type EntryType,
  type TransactionEditor,
  type TransactionForm,
  categoryPickerTree,
} from '@expense-planner/application';
import type { Priority } from '@expense-planner/contracts';
import {
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  categoryLook,
  formatAmount,
  formatDateTime,
  formatLocalDate,
  toIsolatedText,
  personDisplayName,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import {
  createMerchantNamed,
  createTag,
  recurringFormOfTransaction,
  restoreTemplateById,
} from '@expense-planner/application';
import { localDateOf, normalizeSearchText } from '@expense-planner/domain';
import { useServices } from '../app-state/AppProvider.tsx';
import { handOffDraft, ruleEditorRoute } from '../recurring/parts.ts';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { CategoryIcon, CurrencyAmountInput } from '../components/premium.tsx';
import { CategorySelector, WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import { DateTimeField } from '../components/DateTimeField.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText } from '../wallets/parts.tsx';
import { TX_MESSAGES, detailRoute, refundRoute, txProblemOf, type TxProblem } from './parts.ts';
import { PhotoField, photosNotSaved, usePendingPhotos } from '../photos/Photos.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AwaitingDataNotice } from '../sync/CloudScreen.tsx';
import { PurchasePayments, purchaseTotalMinor } from './PurchasePayments.tsx';
import { SplitLines } from './SplitLines.tsx';
import { EventSelector, TagSelector } from '../tags/LabelFields.tsx';
import { NamedSelector } from '../merchants/MerchantSelector.tsx';
import { CardField, ForField } from './ForField.tsx';
import { usePinned } from '../app-state/usePinned.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { keepUnsavedLinks } from './UnsavedLinksNotice.tsx';

const TYPES: readonly EntryType[] = ['expense', 'income', 'transfer'];
const PRIORITIES: readonly Priority[] = ['essential', 'normal', 'discretionary'];
const FIELD_PROBLEMS = new Set<TxProblem>([
  'amount',
  'wallet',
  'destinationWallet',
  'destinationAmount',
  'category',
  'date',
  'note',
  'fee',
]);

/**
 * S04 add/edit transaction (EP-010). `request` comes from the route. `inTab` is true on the
 * Add tab, which stays mounted: S05 opens on top and the tab starts a fresh form.
 */
export function TransactionEditorScreen({
  request,
  inTab = false,
}: {
  request: EditorRequest;
  inTab?: boolean;
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  // The Add tab stays mounted: each save starts a new round, so the next entry gets a fresh
  // editor (new record ids) and a new idempotency key instead of replaying the last save.
  const [round, setRound] = useState(0);
  // EP-097 (D8): on the Add tab a link that only names a type (a widget button, an app
  // shortcut, a Home quick action) changes the type of the open form instead of starting a
  // new one, so values already typed are kept.
  const typeOnly =
    inTab &&
    request.action === 'create' &&
    request.type !== undefined &&
    request.walletId === undefined &&
    // A transfer into a named wallet (S07's Buy, Pay card) opens a fresh form.
    request.toWalletId === undefined &&
    request.templateId === undefined &&
    request.occurrenceId === undefined;
  const base: EditorRequest = typeOnly ? { action: 'create' } : request;
  const linkType = typeOnly && request.action === 'create' ? request.type : undefined;
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['transactions', 'editor', JSON.stringify(base), round, instance],
    queryFn: () => openTransactionEditor(deps, active, base),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('screen.S04')} testID="screen-S04">
        <ScreenError
          message={t(TX_MESSAGES[txProblemOf(editor.error)])}
          onRetry={() => void editor.refetch()}
        />
      </Screen>
    );
  }
  return (
    <EditorForm
      key={`${JSON.stringify(base)}:${String(round)}`}
      editor={editor.data}
      inTab={inTab}
      linkType={linkType}
      onSaved={() => setRound((r) => r + 1)}
    />
  );
}

function EditorForm({
  editor: loaded,
  inTab,
  linkType,
  onSaved,
}: {
  editor: TransactionEditor;
  inTab: boolean;
  /** EP-097: the type a link asked for, applied to the open form (D8). */
  linkType?: EntryType | undefined;
  onSaved: () => void;
}) {
  // EP-109: a new record keeps the ids the form opened with.
  const editor = usePinned(loaded, ['ids']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  // At large text sizes the four type choices take two rows, so no label breaks mid-word
  // (EP-025, font scale 2.0).
  const twoRows = useWindowDimensions().fontScale >= 1.3;
  // At large text the wallet and category pickers stack (EP-025).
  const large = twoRows;
  const router = useRouter();
  const [form, setForm] = useState<TransactionForm>(() =>
    linkType && linkType !== editor.form.type
      ? { ...editor.form, type: linkType, categoryId: '' }
      : editor.form,
  );
  // EP-097 (D8): a later link changes only the type, as tapping a type choice does.
  useEffect(() => {
    if (!linkType) return;
    setForm((f) => (f.type === linkType ? f : { ...f, type: linkType, categoryId: '' }));
  }, [linkType]);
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
  const [problem, setProblem] = useState<TxProblem | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per form: a repeated save posts once (S04 acceptance).
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<TransactionForm>) => setForm((f) => ({ ...f, ...changes }));
  const setCardId = useCallback((cardId: string) => setForm((f) => ({ ...f, cardId })), []);
  // EP-094: photos chosen here are added once the record is saved.
  const photos = usePendingPhotos(editor.editing?.ref.id ?? null);

  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  const isTransfer = form.type === 'transfer';
  // EP-048: a split replaces the one category with lines; an occurrence keeps one (D6).
  const split = isSplitForm(form);
  const canSplit = !isTransfer && editor.occurrence === null;
  const rate = previewTransferRate(editor, form);
  // EP-030 "Enter rate": the form holds a typed rate only in this mode.
  const rateMode = isCrossCurrency(editor, form) && form.rate !== undefined;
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
  const preview = purchaseMode
    ? purchaseTotal
    : wallet
      ? parsePositiveAmount(form.amount, wallet.currency)
      : null;
  // ADR-017: a main category, then an optional subcategory; one category id in the form.
  const typeOptions = form.type === 'transfer' ? [] : editor.categories[form.type];
  const selectedOption = typeOptions.find((o) => o.category.id === form.categoryId);
  // Phase 2D: one tree picker (P2-1, P2-3) and the latest categories as one-tap choices (P2-2).
  const categoryNodes = categoryPickerTree(typeOptions, { selectedId: form.categoryId || null });
  const byId = new Map(typeOptions.map((o) => [o.category.id, o.category]));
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
    .map((id) => typeOptions.find((o) => o.category.id === id))
    .filter(
      (o): o is (typeof typeOptions)[number] => o !== undefined && o.category.archivedAt === null,
    );
  const message = (field: TxProblem) =>
    problem === field
      ? t(TX_MESSAGES[field], {
          digits: String(
            currencyDecimals(
              (field === 'destinationAmount' ? destination : wallet)?.currency ?? 'SAR',
            ),
          ),
        })
      : null;
  const walletChoices: WalletChoice[] = editor.wallets.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
  }));
  const instant = instantOfForm(editor, form);

  if (editor.wallets.length === 0) {
    return (
      <Screen title={t('screen.S04')} testID="screen-S04">
        <Text style={{ color: colors.textMuted }}>{t('tx.noWallets')}</Text>
        <View style={styles.actions}>
          <Button label={t('wallets.add')} onPress={() => router.push('/wallets/new')} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      title={t(
        editor.occurrence
          ? 'rec.confirmTitle'
          : editor.mode === 'edit'
            ? 'tx.editTitle'
            : 'screen.S04',
      )}
      testID="screen-S04"
      avoidKeyboard
      // A refused save is said next to Save: the form below can be longer than the screen.
      footerNote={
        problem !== null && !FIELD_PROBLEMS.has(problem) ? (
          <ErrorText text={t(TX_MESSAGES[problem])} />
        ) : null
      }
      // Phase 2D (D3): Cancel and Save stay below the form, above the keyboard.
      footer={
        <>
          <View style={styles.grow}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
          </View>
          <View style={styles.grow}>
            <Button
              label={t('common.save')}
              // A photo still being prepared would be left out (EP-111).
              disabled={busy || photos.preparing}
              testID="tx-save"
              onPress={() => {
                setBusy(true);
                setProblem(null);
                saveTransaction(deps, active, editor, form, key)
                  .then(async (ref) => {
                    Keyboard.dismiss();
                    // EP-115 (F2): the record is saved; links it could not save are named on S05.
                    if (ref.unsaved) keepUnsavedLinks(active.profile.id, ref.id, ref.unsaved);
                    const failed = await photos.attach({ kind: ref.type, id: ref.id });
                    // The record is saved either way; a photo problem is said, then S05 opens.
                    if (failed) photosNotSaved(language, failed);
                    else toast.saved();
                    // On the Add tab S05 opens on top (Back returns) and the tab starts over. An
                    // edit returns to the S05 it came from (it refreshes from the change event);
                    // a duplicate is a new entry, so its S05 replaces the editor.
                    if (inTab) {
                      router.push(detailRoute(ref));
                      onSaved();
                    } else if (editor.mode === 'edit' && router.canGoBack()) {
                      router.back();
                    } else {
                      router.replace(detailRoute(ref));
                    }
                  })
                  .catch((e: unknown) => setProblem(txProblemOf(e)))
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        </>
      }
    >
      <AwaitingDataNotice />
      {editor.occurrence ? (
        <View testID="from-occurrence">
          <Card>
            <Text style={{ color: colors.text }}>
              {t('rec.confirmFrom', { title: editor.occurrence.ruleTitle })}
            </Text>
            {editor.occurrence.blockedReason && (
              <Text style={{ color: colors.expense }}>
                {t(`rec.blocked.${editor.occurrence.blockedReason}`)}
              </Text>
            )}
            {editor.occurrence.replaced.map((what) => (
              <Text key={what} style={{ color: colors.expense }}>
                {t(`tpl.replace.${what}`)}
              </Text>
            ))}
          </Card>
        </View>
      ) : editor.template ? (
        <View testID="from-template">
          <Card>
            <Text style={{ color: colors.text }}>
              {t('tpl.from', { title: editor.template.title })}
            </Text>
            {editor.template.archived && <ArchivedTemplateNote id={editor.template.id} />}
            {editor.template.replaced.map((what) => (
              <Text key={what} style={{ color: colors.expense }}>
                {t(`tpl.replace.${what}`)}
              </Text>
            ))}
          </Card>
        </View>
      ) : null}
      <View
        style={[styles.segments, twoRows && styles.segmentsWrap]}
        accessibilityRole="radiogroup"
        accessibilityLabel={t('tx.type')}
      >
        {TYPES.map((type) => {
          const selected = form.type === type;
          // An edit cannot turn a transfer into a transaction or back (EP-010).
          // An occurrence keeps its rule's type.
          const disabled =
            (editor.mode === 'edit' && (type === 'transfer') !== isTransfer) ||
            (editor.occurrence !== null && type !== form.type);
          return (
            <Pressable
              key={type}
              testID={`tx-type-${type}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() =>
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
              style={[
                styles.segment,
                twoRows && styles.segmentHalf,
                {
                  backgroundColor: selected ? colors.accent : colors.surfaceAlt,
                  borderColor: selected ? colors.accent : colors.border,
                  opacity: disabled ? 0.4 : 1,
                },
              ]}
            >
              <Text style={{ color: selected ? colors.onAccent : colors.text }}>
                {t(`tx.type.${type}`)}
              </Text>
            </Pressable>
          );
        })}
        {editor.mode === 'create' && !editor.template && !editor.occurrence && (
          <Pressable
            testID="tx-type-refund"
            accessibilityRole="radio"
            accessibilityState={{ checked: false }}
            onPress={() => router.push(refundRoute())}
            style={[
              styles.segment,
              twoRows && styles.segmentHalf,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            ]}
          >
            <Text style={{ color: colors.text }}>{t('tx.type.refund')}</Text>
          </Pressable>
        )}
      </View>

      {!purchaseMode && (
        <View style={styles.field}>
          <CurrencyAmountInput
            label={t('tx.amount')}
            value={form.amount}
            currency={wallet?.currency ?? ''}
            onChange={(amount) => set({ amount })}
            testID="tx-amount"
            {...(message('amount') ? { error: message('amount')! } : {})}
          />
        </View>
      )}
      {!purchaseMode && preview !== null && wallet && (
        <View style={styles.preview} testID="amount-preview">
          <AmountText
            money={{ currency: wallet.currency, amountMinor: preview }}
            size="label"
            color={colors.textMuted}
          />
        </View>
      )}

      <View style={styles.pickers}>
        {!purchaseMode && (
          <View style={[styles.picker, large && styles.full]}>
            <WalletSelector
              label={t(isTransfer ? 'tx.from' : 'tx.wallet')}
              wallets={walletChoices}
              value={form.walletId || null}
              onChange={(walletId) => set({ walletId })}
              testID="tx-wallet"
              {...(message('wallet') ? { error: message('wallet')! } : {})}
            />
          </View>
        )}
        {!isTransfer && !split && (
          <View style={[styles.picker, large && styles.full]}>
            <CategorySelector
              label={t('tx.category')}
              nodes={categoryNodes}
              value={form.categoryId || null}
              onChange={(categoryId) => set({ categoryId })}
              lookOf={lookOf}
              recentIds={recentIds}
              normalize={normalizeSearchText}
              testID="tx-category"
              {...(message('category') ? { error: message('category')! } : {})}
            />
          </View>
        )}
      </View>
      {canSplit && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            size="compact"
            label={t(split ? 'tx.split.stop' : 'tx.split.start')}
            onPress={() => setForm((f) => withSplit(f, !isSplitForm(f)))}
            testID="split-toggle"
          />
        </View>
      )}
      {canPurchase && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            size="compact"
            label={t(purchaseMode ? 'purchase.stop' : 'purchase.start')}
            testID="purchase-toggle"
            onPress={() =>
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
          />
        </View>
      )}
      {form.payments && (
        <PurchasePayments
          editor={editor}
          payments={form.payments}
          onChange={(payments) => set({ payments })}
        />
      )}
      {split && (
        <SplitLines
          editor={editor}
          form={wholeForm}
          categories={typeOptions}
          lookOf={lookOf}
          recentIds={recentIds}
          onChange={(lines) => set({ split: lines })}
        />
      )}
      {!split && recentOptions.length > 0 && (
        <View
          style={styles.chips}
          accessibilityLabel={t('tx.recentCategories')}
          testID="recent-categories"
        >
          {recentOptions.map((o) => {
            const look = lookOf({ id: o.category.id });
            const on = form.categoryId === o.category.id;
            return (
              <Pressable
                key={o.category.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => set({ categoryId: o.category.id })}
                testID={`recent-category-${o.name}`}
                style={[
                  styles.chip,
                  {
                    backgroundColor: on ? colors.accentSoft : colors.surface,
                    borderColor: on ? colors.accent : colors.border,
                  },
                ]}
              >
                <CategoryIcon icon={look.icon} colorKey={look.key} size={24} />
                <Text style={[styles.hint, { color: colors.text }]}>{o.name}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {!isTransfer &&
        !split &&
        selectedOption &&
        selectedOption.mainId !== selectedOption.category.id && (
          <Text testID="category-path" style={{ color: colors.textMuted }}>
            {t('tx.category.selected', { path: selectedOption.fullName })}
          </Text>
        )}

      {isTransfer && (
        <>
          <View style={styles.field}>
            <WalletSelector
              label={t('tx.to')}
              wallets={walletChoices.filter((c) => c.id !== form.walletId)}
              value={form.destinationWalletId || null}
              onChange={(destinationWalletId) => set({ destinationWalletId })}
              testID="tx-destination"
              {...(message('destinationWallet') ? { error: message('destinationWallet')! } : {})}
            />
          </View>
          {isCrossCurrency(editor, form) && destination && wallet && (
            <>
              <ChoiceList
                label={t('tx.rateMode')}
                choices={[
                  { value: 'amount', label: t('tx.rateMode.amount') },
                  { value: 'rate', label: t('tx.rateMode.rate') },
                ]}
                value={rateMode ? 'rate' : 'amount'}
                onChange={(mode) =>
                  set(
                    mode === 'rate'
                      ? { rate: form.rate ?? suggested?.rate ?? '' }
                      : { rate: undefined },
                  )
                }
                testID="tx-rate-mode"
              />
              {rateMode ? (
                <>
                  <Field
                    label={t('tx.rateInput', { from: wallet.currency, to: destination.currency })}
                    {...(suggested
                      ? {
                          hint: t('tx.rateSuggested', {
                            rate: suggested.rate,
                            date: formatLocalDate(suggested.setOn, language, dates),
                          }),
                        }
                      : {})}
                    value={form.rate ?? ''}
                    onChangeText={(rateText) => set({ rate: rateText })}
                    keyboardType="decimal-pad"
                    ltr
                    testID="tx-rate-input"
                    error={message('rate')}
                  />
                  {arriving !== null && (
                    <Text style={[styles.body, { color: colors.text }]} testID="tx-arriving">
                      {t('tx.arriving', {
                        amount: toIsolatedText(
                          formatAmount(
                            { currency: destination.currency, amountMinor: arriving },
                            language,
                          ),
                        ),
                      })}
                    </Text>
                  )}
                </>
              ) : (
                <>
                  <Field
                    label={t('tx.received')}
                    hint={t('tx.received.hint')}
                    value={form.destinationAmount}
                    onChangeText={(destinationAmount) => set({ destinationAmount })}
                    keyboardType="numbers-and-punctuation"
                    ltr
                    testID="tx-received"
                    error={message('destinationAmount')}
                  />
                  {rate && (
                    <Text style={[styles.body, { color: colors.text }]} testID="tx-rate">
                      {t('tx.rate', { from: wallet.currency, rate, to: destination.currency })}
                    </Text>
                  )}
                </>
              )}
            </>
          )}
          <Field
            label={t('tx.fee')}
            hint={t('tx.fee.hint')}
            value={form.fee}
            onChangeText={(fee) => set({ fee })}
            keyboardType="numbers-and-punctuation"
            ltr
            testID="tx-fee"
            error={message('fee')}
          />
        </>
      )}

      <DateTimeField
        hijri
        label={t('tx.dateTime')}
        value={form.localDateTime}
        onChange={(localDateTime) => set({ localDateTime })}
        display={instant ? formatDateTime(instant, editor.timeZone, language) : form.localDateTime}
        error={message('date')}
      />

      <Field
        label={t('tx.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        testID="tx-note"
        error={message('note')}
      />

      <PhotoField
        pending={photos.pending}
        onChange={photos.setPending}
        existing={photos.existing}
        onBusy={photos.setPreparing}
      />

      {!isTransfer && (
        <View style={[styles.details, { borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: moreOpen }}
            onPress={() => setMoreOpen(!moreOpen)}
            testID="tx-more-details"
            style={styles.detailsHead}
          >
            <Text style={[styles.body, styles.bold, { color: colors.text }]}>
              {`${moreOpen ? '▾' : '▸'} ${t('tx.moreDetails')}`}
            </Text>
          </Pressable>
          {moreOpen && (
            <>
              {form.type === 'expense' && (
                <ChoiceList
                  label={t('tx.priority')}
                  choices={[
                    { value: '', label: t('priority.none') },
                    ...PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) })),
                  ]}
                  value={form.priority ?? ''}
                  onChange={(p) => set({ priority: (p || null) as Priority | null })}
                  testID="tx-priority"
                />
              )}

              {form.type === 'expense' && (editor.people?.length ?? 0) > 0 && (
                <ForField
                  people={editor.people ?? []}
                  selfId={editor.selfPersonId ?? null}
                  value={form.forShares ?? { mode: 'percent', lines: [] }}
                  onChange={(forShares) => set({ forShares })}
                  amountMinor={preview}
                  currency={(purchaseMode ? purchaseWallet : wallet)?.currency ?? 'SAR'}
                  error={message('for')}
                />
              )}
              {(form.type === 'income' || form.type === 'expense') && !purchaseMode && (
                <CardField
                  cards={editor.cards ?? []}
                  walletId={form.walletId}
                  value={form.cardId ?? ''}
                  initial={editor.form.cardId ?? ''}
                  onChange={setCardId}
                  error={message('card')}
                />
              )}

              {form.type !== 'transfer' && (editor.people?.length ?? 0) > 0 && (
                <ChoiceList
                  label={t('tx.person')}
                  choices={[
                    { value: '', label: t('tx.person.none') },
                    ...(editor.people ?? []).map((p) => ({
                      value: p.id,
                      label: personDisplayName(p.name, p.id === editor.selfPersonId, language),
                    })),
                  ]}
                  value={form.personId ?? ''}
                  onChange={(personId) => set({ personId })}
                  testID="tx-person"
                />
              )}

              {(form.type === 'income' || form.type === 'expense') && (
                <>
                  <TagSelector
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
                    events={editor.events ?? []}
                    date={form.localDateTime.slice(0, 10)}
                    value={form.eventId ?? ''}
                    onChange={(eventId) => set({ eventId })}
                  />
                  <NamedSelector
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
                    testID="tx-merchant"
                  />
                  {/* EP-042 (A7): only when an asset exists; choosing one posts nothing. */}
                  {((editor.assets?.length ?? 0) > 0 || !!form.assetId) && (
                    <NamedSelector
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
                      onChange={(assetId) => set({ assetId })}
                      testID="tx-asset"
                    />
                  )}
                </>
              )}

              {!isTransfer && (
                <View style={styles.field}>
                  <View style={styles.switchRow}>
                    <Text style={[styles.body, styles.grow, { color: colors.text }]}>
                      {t('tx.exclude')}
                    </Text>
                    <Switch
                      testID="tx-exclude"
                      accessibilityLabel={t('tx.exclude')}
                      value={form.excludeFromBalance}
                      onValueChange={(excludeFromBalance) => set({ excludeFromBalance })}
                    />
                  </View>
                  {form.excludeFromBalance && (
                    <>
                      <Text
                        style={[styles.hint, { color: colors.textMuted }]}
                        testID="tx-exclude-hint"
                      >
                        {t('tx.exclude.hint')}
                      </Text>
                      <Pressable
                        accessibilityRole="link"
                        onPress={() => router.push('/more/settings')}
                        style={styles.inlineLink}
                        testID="tx-exclude-settings"
                      >
                        <Text style={[styles.hint, { color: colors.link }]}>
                          {t('tx.exclude.settings')}
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>
              )}
            </>
          )}
        </View>
      )}

      <View style={styles.actions}>
        {editor.mode === 'create' && !editor.template && !editor.occurrence && (
          <Button
            kind="secondary"
            size="compact"
            label={t('tpl.addFrom')}
            onPress={() => router.push('/more/templates')}
            testID="tx-from-template"
          />
        )}
        {!editor.occurrence && !split && !purchaseMode && (
          <Button
            kind="secondary"
            size="compact"
            label={t('rec.make')}
            testID="tx-make-recurring"
            onPress={() => {
              const today = localDateOf(deps.clock.now(), active.profile.timeZone);
              handOffDraft(recurringFormOfTransaction(form, today));
              router.push(ruleEditorRoute({ draft: true }));
            }}
          />
        )}
        {/* EP-038 (D8): a new expense can be bought in installments instead, with what is typed. */}
        {editor.mode === 'create' &&
          !editor.occurrence &&
          !split &&
          !purchaseMode &&
          form.type === 'expense' && (
            <Button
              kind="secondary"
              size="compact"
              label={t('inst.buy')}
              testID="tx-buy-installments"
              onPress={() =>
                router.push(
                  installmentsRoute({
                    amount: form.amount,
                    category: form.categoryId,
                    wallet: form.walletId,
                    note: form.note,
                    at: form.localDateTime,
                  }),
                )
              }
            />
          )}
      </View>
      {split && !purchaseMode && (
        <Text style={[styles.hint, { color: colors.textMuted }]} testID="split-no-template">
          {t('tx.split.noTemplate')}
        </Text>
      )}
      {purchaseMode && (
        <Text style={[styles.hint, { color: colors.textMuted }]} testID="purchase-no-template">
          {t('purchase.noTemplate')}
        </Text>
      )}
      {!editor.occurrence && !split && !purchaseMode && (
        <SaveAsTemplate editor={editor} form={form} />
      )}
    </Screen>
  );
}

/** "Save as template" (EP-015): stores the form's defaults; never posts anything. */
function SaveAsTemplate({ editor, form }: { editor: TransactionEditor; form: TransactionForm }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<'saved' | TemplateProblem | 'generic' | null>(null);
  const suggested =
    (form.type === 'transfer' ? [] : editor.categories[form.type]).find(
      (o) => o.category.id === form.categoryId,
    )?.name ?? (form.type === 'transfer' ? t('tx.type.transfer') : '');
  return (
    <Card>
      {open ? (
        <>
          <Field
            label={t('tpl.saveAsTitle')}
            value={title}
            onChangeText={setTitle}
            testID="tpl-title"
          />
          {status !== null && status !== 'saved' && (
            <AlertText style={{ color: colors.expense }}>
              {status === 'generic' ? t('error.generic') : t(`tpl.error.${status}`)}
            </AlertText>
          )}
          <View style={styles.actions}>
            <Button
              label={t('tpl.saveAs')}
              testID="tpl-save"
              onPress={() => {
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
            />
            <Button kind="secondary" label={t('common.cancel')} onPress={() => setOpen(false)} />
          </View>
        </>
      ) : (
        <Button
          kind="secondary"
          label={t('tpl.saveAs')}
          testID="tx-save-template"
          onPress={() => {
            setTitle(suggested);
            setStatus(null);
            setOpen(true);
          }}
        />
      )}
      {status === 'saved' && <Text accessibilityRole="text">{t('tpl.saved')}</Text>}
    </Card>
  );
}

const styles = StyleSheet.create({
  segments: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.sm },
  segmentsWrap: { flexWrap: 'wrap' },
  segmentHalf: { flexBasis: '45%' },
  segment: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: { marginTop: SPACE.lg, gap: SPACE.xs },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: MIN_TOUCH_TARGET,
  },
  grow: { flex: 1 },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  hint: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACE.sm,
    marginTop: SPACE.xl,
  },
  inlineLink: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  bold: { fontWeight: '600' },
  full: { flexBasis: '100%' },
  preview: { marginTop: SPACE.xs },
  // Wallet and category side by side, stacked at large text (`large`).
  pickers: { flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACE.md },
  picker: { flexGrow: 1, flexBasis: 150, minWidth: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs, marginTop: SPACE.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACE.sm,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  details: { marginTop: SPACE.lg, borderTopWidth: 1, borderBottomWidth: 1 },
  detailsHead: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
});

/**
 * EP-065: S04 opened from an old link to an archived template. The form is filled as usual;
 * Restore brings the template back to S12. Nothing posts either way.
 */
function ArchivedTemplateNote({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const [state, setState] = useState<'archived' | 'restored' | 'failed'>('archived');
  if (state === 'restored')
    return (
      <AlertText style={{ color: colors.text }} testID="template-restored">
        {t('tpl.restoredNotice')}
      </AlertText>
    );
  return (
    <View testID="template-archived-note" style={{ gap: 8 }}>
      <Text style={{ color: colors.text }}>{t('tpl.archivedNotice')}</Text>
      <Button
        size="compact"
        kind="secondary"
        label={t('tpl.restore')}
        testID="template-restore"
        onPress={() => {
          void restoreTemplateById(deps, active, id).then(
            () => setState('restored'),
            () => setState('failed'),
          );
        }}
      />
      {state === 'failed' && (
        <AlertText style={{ color: colors.expense }}>{t('error.generic')}</AlertText>
      )}
    </View>
  );
}
