import {
  currencyDecimals,
  linkRefundTo,
  openRefundEditor,
  parsePositiveAmount,
  previewRefundApplied,
  refundDetail,
  refundInstantOfForm,
  refundIssueOf,
  refundLinkOptions,
  saveRefund,
  categoryPickerTree,
  voidRefund,
  type RefundDetail,
  type RefundEditor,
  type RefundEditorRequest,
  type RefundForm,
  type RefundIssue,
  type RefundLinkOption,
} from '@expense-planner/application';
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
  translate,
} from '@expense-planner/ui';
import { normalizeSearchText } from '@expense-planner/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CategoryIcon, CurrencyAmountInput } from '../components/premium.tsx';
import { CategorySelector, WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateTimeField } from '../components/DateTimeField.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { RecordConflicts } from '../sync/ConflictReview.tsx';
import { NewerVersionNotice } from '../sync/NewerVersionNotice.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { debtRoute } from '../debts/parts.ts';
import { useTheme } from '../theme/useTheme.ts';
import { detailRoute, refundEditRoute, refundMessageOf } from '../transactions/parts.ts';
import { ErrorText } from '../wallets/parts.tsx';
import { PhotoField, PhotosSection, photosNotSaved, usePendingPhotos } from '../photos/Photos.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { LabelFacts } from '../tags/LabelFacts.tsx';
import { usePinned } from '../app-state/usePinned.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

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
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('screen.S04')} testID="screen-S04">
        <ScreenError
          message={t(refundMessageOf(refundIssueOf(editor.error)))}
          onRetry={() => void editor.refetch()}
        />
      </Screen>
    );
  }
  return <RefundFormView key={JSON.stringify(request)} editor={editor.data} />;
}

function RefundFormView({ editor: loaded }: { editor: RefundEditor }) {
  // EP-109: a new refund keeps the id the form opened with.
  const editor = usePinned(loaded, ['refundId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<RefundForm>(editor.form);
  // EP-094: photos chosen here are added once the refund is saved.
  const photos = usePendingPhotos(editor.editing?.refund.id ?? null);
  const [issue, setIssue] = useState<RefundIssue | null>(null);
  const [busy, setBusy] = useState(false);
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
      ? t(refundMessageOf(field), { digits: String(currencyDecimals(wallet?.currency ?? 'SAR')) })
      : null;
  const instant = refundInstantOfForm(editor, form);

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
      title={t(editor.mode === 'edit' ? 'refund.editTitle' : 'refund.title')}
      testID="screen-S04-refund"
      avoidKeyboard
      // A refused save is said next to Save: the form above can be longer than the screen.
      footerNote={
        issue !== null && !FIELD_ISSUES.has(issue) ? (
          <ErrorText text={t(refundMessageOf(issue))} />
        ) : null
      }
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
              testID="refund-save"
              onPress={() => {
                setBusy(true);
                setIssue(null);
                saveRefund(deps, active, editor, form, key)
                  .then(async (refund) => {
                    Keyboard.dismiss();
                    const failed = await photos.attach({ kind: 'refund', id: refund.id });
                    if (failed) photosNotSaved(language, failed);
                    else toast.saved();
                    if (editor.mode === 'edit' && router.canGoBack()) router.back();
                    else router.replace(detailRoute({ type: 'refund', id: refund.id }));
                  })
                  .catch((e: unknown) => setIssue(refundIssueOf(e)))
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        </>
      }
    >
      {original ? (
        <View testID="refund-original">
          <Card>
            <Text style={[styles.caption, { color: colors.textMuted }]}>{t('refund.of')}</Text>
            <Text style={{ color: colors.text }}>
              {`${original.categoryName ?? t('txlist.noCategory')} · ${formatLocalDate(
                original.transaction.occurredLocalDate,
                language,
                dates,
              )}`}
            </Text>
            <AmountText
              money={{
                currency: original.transaction.currency,
                amountMinor: original.transaction.amountMinor,
              }}
            />
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('refund.refundable')}
            </Text>
            <View testID="refund-refundable">
              <AmountText
                money={{
                  currency: original.transaction.currency,
                  amountMinor: original.refundableMinor,
                }}
              />
            </View>
          </Card>
        </View>
      ) : (
        <Text style={{ color: colors.textMuted }}>{t('refund.unlinkedHint')}</Text>
      )}
      <Text style={{ color: colors.textMuted }}>{t('refund.neverIncome')}</Text>

      <CurrencyAmountInput
        label={t('refund.amount')}
        value={form.amount}
        currency={wallet?.currency ?? ''}
        onChange={(amount) => set({ amount })}
        testID="refund-amount"
        {...(message('amount') ? { error: message('amount')! } : {})}
      />
      {preview !== null && wallet && (
        <Card>
          <AmountText money={{ currency: wallet.currency, amountMinor: preview }} />
        </Card>
      )}

      <WalletSelector
        label={t('tx.wallet')}
        wallets={walletChoices}
        value={form.walletId || null}
        onChange={(walletId) => set({ walletId })}
        testID="refund-wallet"
        {...(message('wallet') ? { error: message('wallet')! } : {})}
      />

      {cross && original && wallet && (
        <>
          <Field
            label={t('refund.applied', { currency: original.transaction.currency })}
            hint={t('refund.applied.hint')}
            value={form.appliedAmount}
            onChangeText={(appliedAmount) => set({ appliedAmount })}
            keyboardType="numbers-and-punctuation"
            ltr
            testID="refund-applied"
            error={message('appliedAmount') ?? message('amountOrRateNeeded')}
          />
          <Field
            label={t('refund.rate', { from: wallet.currency, to: original.transaction.currency })}
            value={form.rate}
            onChangeText={(rate) => set({ rate })}
            keyboardType="numbers-and-punctuation"
            ltr
            testID="refund-rate"
            error={message('rate')}
          />
          {applied && (
            <View testID="refund-applied-preview">
              <Text style={{ color: colors.text }}>{t('refund.appliedLine')}</Text>
              <AmountText
                money={{
                  currency: original.transaction.currency,
                  amountMinor: applied.appliedAmountMinor,
                }}
              />
              <Text style={{ color: colors.textMuted }}>
                {t('tx.rate', {
                  from: wallet.currency,
                  rate: applied.rate,
                  to: original.transaction.currency,
                })}
              </Text>
            </View>
          )}
        </>
      )}

      {!original && (
        <CategorySelector
          label={t('tx.category')}
          nodes={categoryNodes}
          value={form.categoryId || null}
          onChange={(categoryId) => set({ categoryId })}
          lookOf={lookOf}
          normalize={normalizeSearchText}
          testID="refund-category"
          {...(message('category') ? { error: message('category')! } : {})}
        />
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
        testID="refund-note"
        error={message('note')}
      />

      <PhotoField
        pending={photos.pending}
        onChange={photos.setPending}
        existing={photos.existing}
        onBusy={photos.setPreparing}
      />
    </Screen>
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
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError) {
    return (
      <Screen title={t('screen.S05')} testID="screen-S05">
        <ScreenError
          message={t(refundMessageOf(refundIssueOf(detail.error)))}
          onRetry={() => void detail.refetch()}
        />
      </Screen>
    );
  }
  return <RefundDetailView detail={detail.data} />;
}

function RefundDetailView({ detail }: { detail: RefundDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  // At large text the amount takes the amount size, so its currency never splits.
  const large = useWindowDimensions().fontScale >= 1.3;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { refund, wallet, categoryName, original } = detail;
  // ADR-049 (EP-113): a paid charge on money lent given back.
  const incomeReturn = detail.incomeReturn;
  const isReturn = refund.returnsIncome === true;
  // ADR-050 (EP-116): a return of an income, rather than of a charge on money lent.
  const ofIncome = isReturn && refund.originalTransactionId !== null;
  const [issue, setIssue] = useState<RefundIssue | null>(null);
  const [linking, setLinking] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const when = (instant: string) => formatDateTime(instant, refund.occurredTz, language, dates);
  const cross = refund.currency !== refund.appliedCurrency;
  const fact = (label: string, value: React.ReactNode, testID?: string) => (
    <View style={styles.fact} key={label} {...(testID ? { testID } : {})}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      {typeof value === 'string' ? <Text style={{ color: colors.text }}>{value}</Text> : value}
    </View>
  );
  const confirmDelete = () =>
    Alert.alert(
      translate(language, isReturn ? 'chargeReturn.delete' : 'refund.delete'),
      translate(language, isReturn ? 'chargeReturn.deleteConfirm' : 'refund.deleteConfirm'),
      [
        { text: translate(language, 'common.cancel'), style: 'cancel' },
        {
          text: translate(language, isReturn ? 'chargeReturn.delete' : 'refund.delete'),
          style: 'destructive',
          onPress: () => {
            setIssue(null);
            voidRefund(deps, active, refund, deps.ids.newId()).catch((e: unknown) =>
              setIssue(refundIssueOf(e)),
            );
          },
        },
      ],
    );

  return (
    <Screen
      title={t(
        ofIncome ? 'history.incomeTxReturn' : isReturn ? 'history.incomeReturn' : 'refund.title',
      )}
      testID={isReturn ? 'screen-S05-income-return' : 'screen-S05-refund'}
    >
      <View style={styles.badges}>
        {detail.edited && (
          <Text style={[styles.badge, { color: colors.textMuted, borderColor: colors.border }]}>
            {t('tx.edited')}
          </Text>
        )}
        {detail.voided && (
          <Text style={[styles.badge, { color: colors.expense, borderColor: colors.expense }]}>
            {t('tx.voided')}
          </Text>
        )}
        {refund.originalTransactionId === null && !isReturn && (
          <Text
            testID="refund-unlinked"
            style={[styles.badge, { color: colors.textMuted, borderColor: colors.border }]}
          >
            {t('refund.unlinked')}
          </Text>
        )}
      </View>
      <RecordConflicts id={refund.id} />
      <NewerVersionNotice id={refund.id} />
      {/* Batch 2: the refund at a glance, as S05 shows other records. */}
      <Card>
        <View style={styles.hero}>
          <CategoryIcon icon="refund" size={48} />
          <View style={styles.heroText}>
            {categoryName !== null && (
              <Text style={[styles.subtitle, { color: colors.text }]}>{categoryName}</Text>
            )}
          </View>
        </View>
        <View testID="detail-amount">
          <AmountText
            size={large ? 'amount' : 'hero'}
            fill
            money={{ currency: refund.currency, amountMinor: refund.amountMinor }}
          />
        </View>
      </Card>
      <Card>
        {refund.againstDebtId !== undefined && !isReturn
          ? fact(t('tx.wallet'), t('refund.offDebt'), 'refund-off-debt')
          : fact(t('tx.wallet'), wallet?.name ?? '—')}
        {incomeReturn &&
          fact(t('chargeReturn.debt'), incomeReturn.counterparty || '—', 'income-return-debt')}
        {fact(t('tx.category'), categoryName ?? '—')}
        {incomeReturn &&
          incomeReturn.parts.length > 1 &&
          fact(
            t('chargeReturn.parts.detail'),
            incomeReturn.parts
              .map(
                (part) =>
                  `${t('chargeReturn.partRow', {
                    date: part.paymentDate
                      ? formatLocalDate(part.paymentDate, language, dates)
                      : '—',
                  })}: ${formatAmount({ currency: refund.currency, amountMinor: part.amountMinor }, language).text}${part.categoryName ? ` · ${part.categoryName}` : ''}`,
              )
              .join('\n'),
            'income-return-parts',
          )}
        {detail.returnLines &&
          fact(
            t('incomeReturn.lines'),
            detail.returnLines
              .map(
                (line) =>
                  `${line.categoryName ?? '—'}: ${formatAmount({ currency: refund.appliedCurrency, amountMinor: line.amountMinor }, language).text}`,
              )
              .join('\n'),
            'income-return-lines',
          )}
        {cross &&
          fact(
            t(ofIncome ? 'incomeReturn.appliedLine' : 'refund.appliedLine'),
            <AmountText
              money={{ currency: refund.appliedCurrency, amountMinor: refund.appliedAmountMinor }}
            />,
            'refund-applied',
          )}
        {refund.rate && (
          <Text style={{ color: colors.textMuted }} testID="detail-rate">
            {t('refund.rateLine', {
              from: refund.currency,
              rate: refund.rate,
              to: refund.appliedCurrency,
              date: refund.rateDate ? formatLocalDate(refund.rateDate, language, dates) : '',
            })}
          </Text>
        )}
        <LabelFacts tags={detail.tags} event={detail.event} fromOriginal />
        {fact(t('tx.dateTime'), when(refund.occurredAt))}
        {refund.note !== null && fact(t('tx.note'), refund.note)}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: auditOpen }}
          testID="tx-audit-toggle"
          onPress={() => setAuditOpen(!auditOpen)}
          style={styles.toggle}
        >
          <Text style={{ color: colors.text, fontWeight: '700' }}>{t('tx.audit')}</Text>
          <Text style={{ color: colors.text }}>{auditOpen ? '▾' : '▸'}</Text>
        </Pressable>
        {auditOpen && (
          <>
            {fact(t('tx.created'), when(refund.createdAt))}
            {detail.edited && fact(t('tx.updated'), when(refund.updatedAt))}
            {fact(t('tx.sync'), t('tx.localOnly'))}
          </>
        )}
      </Card>
      <PhotosSection subject={{ kind: 'refund', id: refund.id }} />
      {refund.againstDebtId !== undefined && (
        <View style={styles.actions}>
          <Text style={{ color: colors.textMuted }}>
            {t(isReturn ? 'chargeReturn.noEdit' : 'refund.offDebtHint')}
          </Text>
          <Button
            kind="secondary"
            label={t('refund.openDebt')}
            testID="refund-open-debt"
            onPress={() => router.push(debtRoute(refund.againstDebtId!))}
          />
        </View>
      )}
      {/* ADR-050 (EP-116): a return of an income is never edited either. */}
      {ofIncome && !detail.voided && (
        <Text style={{ color: colors.textMuted }} testID="income-return-no-edit">
          {t('chargeReturn.noEdit')}
        </Text>
      )}
      {refund.returnGroupId !== undefined && !detail.voided && (
        <Text style={{ color: colors.textMuted }} testID="refund-return-part">
          {t('refund.returnPartHint')}
        </Text>
      )}
      {!isReturn && <Text style={{ color: colors.textMuted }}>{t('refund.neverIncome')}</Text>}
      {original && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            label={t(ofIncome ? 'refund.openIncome' : 'refund.openOriginal')}
            testID="refund-open-original"
            onPress={() => router.push(detailRoute({ type: 'transaction', id: original.id }))}
          />
        </View>
      )}

      {issue === 'conflict' ? (
        <Card>
          <ErrorText text={t('refund.error.conflict')} />
          <Button
            kind="secondary"
            label={t('startup.reloadAction')}
            onPress={() => {
              setIssue(null);
              void queryClient.invalidateQueries({ queryKey: ['transactions'] });
            }}
          />
        </Card>
      ) : (
        issue !== null && <ErrorText text={t(refundMessageOf(issue))} />
      )}

      {!detail.voided && (
        <View style={styles.actions}>
          {/* ADR-048: a part of a Return is not revised; it is deleted and entered again. */}
          {refund.returnGroupId === undefined && !isReturn && (
            <Button
              kind="secondary"
              label={t('tx.edit')}
              testID="refund-edit"
              onPress={() => router.push(refundEditRoute(refund.id))}
            />
          )}
          {refund.originalTransactionId === null && !isReturn && (
            <Button
              kind="secondary"
              label={t('refund.link')}
              testID="refund-link"
              onPress={() => {
                setIssue(null);
                setLinking(true);
              }}
            />
          )}
          <Button
            kind="secondary"
            label={t(isReturn ? 'chargeReturn.delete' : 'refund.delete')}
            testID="refund-delete"
            onPress={confirmDelete}
          />
        </View>
      )}

      {linking && (
        <LinkPanel
          detail={detail}
          onCancel={() => setLinking(false)}
          onIssue={setIssue}
          onDone={() => setLinking(false)}
        />
      )}
    </Screen>
  );
}

function LinkPanel({
  detail,
  onCancel,
  onIssue,
  onDone,
}: {
  detail: RefundDetail;
  onCancel: () => void;
  onIssue: (issue: RefundIssue | null) => void;
  onDone: () => void;
}) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const { refund } = detail;
  const options = useQuery({
    queryKey: ['transactions', 'refundLinkOptions', refund.id, refund.version],
    queryFn: () => refundLinkOptions(active, refund),
  });
  const [chosenId, setChosenId] = useState('');
  const [appliedAmount, setAppliedAmount] = useState('');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const chosen: RefundLinkOption | null =
    options.data?.find((o) => o.transaction.id === chosenId) ?? null;
  const cross = chosen !== null && chosen.transaction.currency !== refund.currency;
  return (
    <View testID="refund-link-panel">
      <Card>
        {options.data?.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('refund.linkNone')}</Text>
        ) : (
          <>
            <ChoiceList
              label={t('refund.linkChoose')}
              choices={(options.data ?? []).map((o) => ({
                value: o.transaction.id,
                label: t('refund.linkOption', {
                  date: formatLocalDate(o.transaction.occurredLocalDate, language, dates),
                  category: o.categoryName ?? t('txlist.noCategory'),
                  wallet: o.walletName,
                  refundable: toIsolatedText(
                    formatAmount(
                      { currency: o.transaction.currency, amountMinor: o.refundableMinor },
                      language,
                    ),
                  ),
                }),
              }))}
              value={chosenId}
              onChange={setChosenId}
              testID="refund-link-option"
            />
            {cross && chosen && (
              <>
                <Field
                  label={t('refund.applied', { currency: chosen.transaction.currency })}
                  hint={t('refund.applied.hint')}
                  value={appliedAmount}
                  onChangeText={setAppliedAmount}
                  keyboardType="numbers-and-punctuation"
                  ltr
                  testID="refund-link-applied"
                />
                <Field
                  label={t('refund.rate', {
                    from: refund.currency,
                    to: chosen.transaction.currency,
                  })}
                  value={rate}
                  onChangeText={setRate}
                  keyboardType="numbers-and-punctuation"
                  ltr
                  testID="refund-link-rate"
                />
              </>
            )}
            <Text style={{ color: colors.textMuted }} testID="refund-link-warning">
              {t('refund.linkWarning')}
            </Text>
          </>
        )}
        <View style={styles.actions}>
          <Button kind="secondary" label={t('common.cancel')} onPress={onCancel} />
          {options.data && options.data.length > 0 && (
            <Button
              label={t('refund.link')}
              disabled={busy}
              testID="refund-link-confirm"
              onPress={() => {
                setBusy(true);
                onIssue(null);
                linkRefundTo(
                  deps,
                  active,
                  refund,
                  chosen?.transaction ?? null,
                  { appliedAmount, rate },
                  key,
                )
                  .then(onDone)
                  .catch((e: unknown) => onIssue(refundIssueOf(e)))
                  .finally(() => setBusy(false));
              }}
            />
          )}
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  heroText: { flex: 1, minWidth: 0, gap: SPACE.xs },
  subtitle: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, fontWeight: '600' },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.lg,
  },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  // A long value (a date at large text) moves under its label instead of running off the card.
  fact: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: SPACE.md,
  },
  toggle: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  badge: {
    paddingHorizontal: SPACE.sm,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    fontSize: TYPE.caption.size,
  },
});
