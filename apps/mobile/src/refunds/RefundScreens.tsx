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
  searchCategoryOptions,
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
  formatAmount,
  formatDateTime,
  formatLocalDate,
  toIsolatedText,
  translate,
} from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateTimeField } from '../components/DateTimeField.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { RecordConflicts } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { detailRoute, refundEditRoute, refundMessageOf } from '../transactions/parts.ts';
import { ErrorText } from '../wallets/parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';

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

function RefundFormView({ editor }: { editor: RefundEditor }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<RefundForm>(editor.form);
  const [issue, setIssue] = useState<RefundIssue | null>(null);
  const [busy, setBusy] = useState(false);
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
  const subs = editor.categories.filter((o) => o.mainId === mainId && o.mainId !== o.category.id);
  const hits = searchCategoryOptions(editor.categories, categoryQuery);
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
    >
      {original ? (
        <View testID="refund-original">
          <Card>
            <Text style={[styles.caption, { color: colors.textMuted }]}>{t('refund.of')}</Text>
            <Text style={{ color: colors.text }}>
              {`${original.categoryName ?? t('txlist.noCategory')} · ${formatLocalDate(
                original.transaction.occurredLocalDate,
                language,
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

      <Field
        label={t('refund.amount')}
        value={form.amount}
        onChangeText={(amount) => set({ amount })}
        keyboardType="numbers-and-punctuation"
        ltr
        testID="refund-amount"
        error={message('amount')}
      />
      {preview !== null && wallet && (
        <Card>
          <AmountText money={{ currency: wallet.currency, amountMinor: preview }} />
        </Card>
      )}

      <ChoiceList
        label={t('tx.wallet')}
        choices={editor.wallets.map((w) => ({ value: w.id, label: w.name, detail: w.currency }))}
        value={form.walletId}
        onChange={(walletId) => set({ walletId })}
        error={message('wallet')}
        testID="refund-wallet"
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
        <>
          <Field
            label={t('cat.search')}
            value={categoryQuery}
            onChangeText={setCategoryQuery}
            testID="refund-category-search"
          />
          {categoryQuery.trim() !== '' && hits.length === 0 && (
            <Text style={{ color: colors.textMuted }}>{t('cat.noResults')}</Text>
          )}
          {hits.map((o) => (
            <Button
              key={o.category.id}
              kind="secondary"
              label={o.fullName}
              onPress={() => {
                set({ categoryId: o.category.id });
                setCategoryQuery('');
              }}
            />
          ))}
          <ChoiceList
            label={t('tx.category')}
            choices={editor.categories
              .filter((o) => o.mainId === o.category.id)
              .map((o) => ({ value: o.category.id, label: o.name }))}
            value={mainId}
            onChange={(categoryId) => set({ categoryId })}
            error={message('category')}
            testID="refund-category"
          />
          {subs.length > 0 && (
            <ChoiceList
              label={t('tx.subcategory')}
              choices={[
                { value: mainId, label: t('tx.subcategory.none') },
                ...subs.map((o) => ({ value: o.category.id, label: o.name })),
              ]}
              value={form.categoryId}
              onChange={(categoryId) => set({ categoryId })}
              testID="refund-subcategory"
            />
          )}
        </>
      )}

      <DateTimeField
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

      {issue !== null && !FIELD_ISSUES.has(issue) && <ErrorText text={t(refundMessageOf(issue))} />}

      <View style={styles.actions}>
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
        <Button
          label={t('common.save')}
          disabled={busy}
          testID="refund-save"
          onPress={() => {
            setBusy(true);
            setIssue(null);
            saveRefund(deps, active, editor, form, key)
              .then((refund) => {
                Keyboard.dismiss();
                if (editor.mode === 'edit' && router.canGoBack()) router.back();
                else router.replace(detailRoute({ type: 'refund', id: refund.id }));
              })
              .catch((e: unknown) => setIssue(refundIssueOf(e)))
              .finally(() => setBusy(false));
          }}
        />
      </View>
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
  const colors = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { refund, wallet, categoryName, original } = detail;
  const [issue, setIssue] = useState<RefundIssue | null>(null);
  const [linking, setLinking] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const when = (instant: string) => formatDateTime(instant, refund.occurredTz, language);
  const cross = refund.currency !== refund.appliedCurrency;
  const fact = (label: string, value: React.ReactNode, testID?: string) => (
    <View style={styles.fact} key={label} {...(testID ? { testID } : {})}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      {typeof value === 'string' ? <Text style={{ color: colors.text }}>{value}</Text> : value}
    </View>
  );
  const confirmDelete = () =>
    Alert.alert(translate(language, 'refund.delete'), translate(language, 'refund.deleteConfirm'), [
      { text: translate(language, 'common.cancel'), style: 'cancel' },
      {
        text: translate(language, 'refund.delete'),
        style: 'destructive',
        onPress: () => {
          setIssue(null);
          voidRefund(deps, active, refund, deps.ids.newId()).catch((e: unknown) =>
            setIssue(refundIssueOf(e)),
          );
        },
      },
    ]);

  return (
    <Screen title={t('refund.title')} testID="screen-S05-refund">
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
        {refund.originalTransactionId === null && (
          <Text
            testID="refund-unlinked"
            style={[styles.badge, { color: colors.textMuted, borderColor: colors.border }]}
          >
            {t('refund.unlinked')}
          </Text>
        )}
      </View>
      <RecordConflicts id={refund.id} />
      <Card>
        <View testID="detail-amount">
          <AmountText money={{ currency: refund.currency, amountMinor: refund.amountMinor }} />
        </View>
        {fact(t('tx.wallet'), wallet?.name ?? '—')}
        {fact(t('tx.category'), categoryName ?? '—')}
        {cross &&
          fact(
            t('refund.appliedLine'),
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
              date: refund.rateDate ? formatLocalDate(refund.rateDate, language) : '',
            })}
          </Text>
        )}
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
      <Text style={{ color: colors.textMuted }}>{t('refund.neverIncome')}</Text>
      {original && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            label={t('refund.openOriginal')}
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
          <Button
            kind="secondary"
            label={t('tx.edit')}
            testID="refund-edit"
            onPress={() => router.push(refundEditRoute(refund.id))}
          />
          {refund.originalTransactionId === null && (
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
            label={t('refund.delete')}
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
                  date: formatLocalDate(o.transaction.occurredLocalDate, language),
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
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.lg,
  },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  fact: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.md,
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
