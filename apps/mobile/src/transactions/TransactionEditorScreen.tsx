import {
  TemplateError,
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
  type EditorRequest,
  type EntryType,
  type TransactionEditor,
  type TransactionForm,
  searchCategoryOptions,
} from '@expense-planner/application';
import type { Priority } from '@expense-planner/contracts';
import {
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatDateTime,
  formatLocalDate,
  toIsolatedText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { recurringFormOfTransaction } from '@expense-planner/application';
import { localDateOf } from '@expense-planner/domain';
import { useServices } from '../app-state/AppProvider.tsx';
import { handOffDraft, ruleEditorRoute } from '../recurring/parts.ts';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateTimeField } from '../components/DateTimeField.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText } from '../wallets/parts.tsx';
import { TX_MESSAGES, detailRoute, refundRoute, txProblemOf, type TxProblem } from './parts.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AwaitingDataNotice } from '../sync/CloudScreen.tsx';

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
  const editor = useQuery({
    queryKey: ['transactions', 'editor', JSON.stringify(request), round],
    queryFn: () => openTransactionEditor(deps, active, request),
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
      key={`${JSON.stringify(request)}:${String(round)}`}
      editor={editor.data}
      inTab={inTab}
      onSaved={() => setRound((r) => r + 1)}
    />
  );
}

function EditorForm({
  editor,
  inTab,
  onSaved,
}: {
  editor: TransactionEditor;
  inTab: boolean;
  onSaved: () => void;
}) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  // At large text sizes the four type choices take two rows, so no label breaks mid-word
  // (EP-025, font scale 2.0).
  const twoRows = useWindowDimensions().fontScale >= 1.3;
  const router = useRouter();
  const [form, setForm] = useState<TransactionForm>(editor.form);
  const [categoryQuery, setCategoryQuery] = useState('');
  const [problem, setProblem] = useState<TxProblem | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per form: a repeated save posts once (S04 acceptance).
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<TransactionForm>) => setForm((f) => ({ ...f, ...changes }));

  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  const isTransfer = form.type === 'transfer';
  const rate = previewTransferRate(editor, form);
  // EP-030 "Enter rate": the form holds a typed rate only in this mode.
  const rateMode = isCrossCurrency(editor, form) && form.rate !== undefined;
  const suggested = suggestedTransferRate(editor, form);
  const arriving = rateMode ? destinationAtTypedRate(editor, form) : null;
  const preview = wallet ? parsePositiveAmount(form.amount, wallet.currency) : null;
  // ADR-017: a main category, then an optional subcategory; one category id in the form.
  const typeOptions = form.type === 'transfer' ? [] : editor.categories[form.type];
  const selectedOption = typeOptions.find((o) => o.category.id === form.categoryId);
  const selectedMainId = selectedOption?.mainId ?? '';
  const categoryHits = searchCategoryOptions(typeOptions, categoryQuery);
  const subcategories = typeOptions.filter(
    (o) => o.mainId === selectedMainId && o.mainId !== o.category.id,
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
  const walletChoices = editor.wallets.map((w) => ({
    value: w.id,
    label: w.name,
    detail: w.currency,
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
            {editor.template.replaced.map((what) => (
              <Text key={what} style={{ color: colors.expense }}>
                {t(`tpl.replace.${what}`)}
              </Text>
            ))}
          </Card>
        </View>
      ) : (
        editor.mode === 'create' && (
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('tpl.addFrom')}
              onPress={() => router.push('/more/templates')}
              testID="tx-from-template"
            />
          </View>
        )
      )}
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
              onPress={() => set({ type, categoryId: '' })}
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

      <Field
        label={t('tx.amount')}
        value={form.amount}
        onChangeText={(amount) => set({ amount })}
        keyboardType="numbers-and-punctuation"
        ltr
        testID="tx-amount"
        error={message('amount')}
      />
      {preview !== null && wallet && (
        <Card>
          <AmountText money={{ currency: wallet.currency, amountMinor: preview }} />
        </Card>
      )}

      <ChoiceList
        label={t(isTransfer ? 'tx.from' : 'tx.wallet')}
        choices={walletChoices}
        value={form.walletId}
        onChange={(walletId) => set({ walletId })}
        error={message('wallet')}
        testID="tx-wallet"
      />

      {isTransfer && (
        <>
          <ChoiceList
            label={t('tx.to')}
            choices={walletChoices.filter((c) => c.value !== form.walletId)}
            value={form.destinationWalletId}
            onChange={(destinationWalletId) => set({ destinationWalletId })}
            error={message('destinationWallet')}
            testID="tx-destination"
          />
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
                            date: formatLocalDate(suggested.setOn, language),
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

      {form.type !== 'transfer' && (
        <>
          <Field
            label={t('cat.search')}
            value={categoryQuery}
            onChangeText={setCategoryQuery}
            testID="tx-category-search"
          />
          {categoryQuery.trim() !== '' && categoryHits.length === 0 && (
            <Text style={{ color: colors.textMuted }}>{t('cat.noResults')}</Text>
          )}
          {categoryHits.map((o) => (
            <Button
              key={o.category.id}
              kind="secondary"
              label={o.fullName}
              testID={`tx-category-hit-${o.fullName}`}
              onPress={() => {
                set({ categoryId: o.category.id });
                setCategoryQuery('');
              }}
            />
          ))}
        </>
      )}

      {form.type !== 'transfer' && (
        <ChoiceList
          label={t('tx.category')}
          choices={editor.categories[form.type]
            .filter((o) => o.mainId === o.category.id)
            .map((o) => ({ value: o.category.id, label: o.name }))}
          value={selectedMainId}
          onChange={(categoryId) => set({ categoryId })}
          error={message('category')}
          testID="tx-category"
        />
      )}

      {form.type !== 'transfer' && subcategories.length > 0 && (
        <ChoiceList
          label={t('tx.subcategory')}
          choices={[
            { value: selectedMainId, label: t('tx.subcategory.none') },
            ...subcategories.map((o) => ({ value: o.category.id, label: o.name })),
          ]}
          value={form.categoryId}
          onChange={(categoryId) => set({ categoryId })}
          testID="tx-subcategory"
        />
      )}

      {form.type !== 'transfer' &&
        selectedOption &&
        selectedOption.mainId !== selectedOption.category.id && (
          <Text testID="category-path" style={{ color: colors.textMuted }}>
            {t('tx.category.selected', { path: selectedOption.fullName })}
          </Text>
        )}

      <DateTimeField
        label={t('tx.dateTime')}
        value={form.localDateTime}
        onChange={(localDateTime) => set({ localDateTime })}
        display={instant ? formatDateTime(instant, editor.timeZone, language) : form.localDateTime}
        error={message('date')}
      />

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

      {form.type !== 'transfer' && (editor.people?.length ?? 0) > 0 && (
        <ChoiceList
          label={t('tx.person')}
          choices={[
            { value: '', label: t('tx.person.none') },
            ...(editor.people ?? []).map((p) => ({ value: p.id, label: p.name })),
          ]}
          value={form.personId ?? ''}
          onChange={(personId) => set({ personId })}
          testID="tx-person"
        />
      )}

      <Field
        label={t('tx.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        testID="tx-note"
        error={message('note')}
      />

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
              <Text style={[styles.hint, { color: colors.textMuted }]} testID="tx-exclude-hint">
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

      {problem !== null && !FIELD_PROBLEMS.has(problem) && (
        <ErrorText text={t(TX_MESSAGES[problem])} />
      )}

      <View style={styles.actions}>
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
        <Button
          label={t('common.save')}
          disabled={busy}
          testID="tx-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            saveTransaction(deps, active, editor, form, key)
              .then((ref) => {
                Keyboard.dismiss();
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
      {!editor.occurrence && <SaveAsTemplate editor={editor} form={form} />}
      {!editor.occurrence && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            label={t('rec.make')}
            testID="tx-make-recurring"
            onPress={() => {
              const today = localDateOf(deps.clock.now(), active.profile.timeZone);
              handOffDraft(recurringFormOfTransaction(form, today));
              router.push(ruleEditorRoute({ draft: true }));
            }}
          />
        </View>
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
});
