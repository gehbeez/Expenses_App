// EP-017 (ADR-052) on Android, as on web: S18, the receipt of an expense or of the purchase it is
// part of. Items and receipt-wide lines, what is left to add kept in view, Save draft, and
// Confirm, which first shows the categories the payment will take. A receipt posts nothing; the
// rules and figures live in `@expense-planner/application`.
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
import { SPACE, TYPE, categoryLook, formatAmount, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { usePinned } from '../app-state/usePinned.ts';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { CategorySelector } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { NamedSelector, type NamedChoice } from '../merchants/MerchantSelector.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { TX_MESSAGES, detailRoute, txProblemOf } from './parts.ts';

const ADD_KINDS: readonly ReceiptLineKind[] = ['item', 'discount', 'tax', 'rounding'];

type Problem =
  | { kind: 'field'; issue: ReceiptFormIssue; line: number | null }
  | { kind: 'receipt' }
  | { kind: 'tx'; message: MessageKey };

export function ReceiptScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['transactions', 'receipt', id, instance],
    queryFn: async () => {
      const found = await receiptEditor(deps, active, id);
      if (!found) throw new Error('no receipt for this record');
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('receipt.title')} testID="screen-S18">
        <ScreenError message={t('receipt.error.notFound')} onRetry={() => void editor.refetch()} />
      </Screen>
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
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<ReceiptForm>(editor.initial);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  // EP-045: merchants and products added here join the editor's lists until it reloads.
  const [merchants, setMerchants] = useState(editor.merchants);
  const [products, setProducts] = useState(editor.products);
  const joined = <T extends { id: string; name: string }>(list: T[], made: T) =>
    list.some((x) => x.id === made.id)
      ? list
      : [...list, made].sort((a, b) => a.name.localeCompare(b.name));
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
  const errorFor = (issue: ReceiptFormIssue, line: number | null) =>
    problem?.kind === 'field' && problem.issue === issue && problem.line === line
      ? t(`receipt.error.${issue}` as MessageKey, { digits })
      : null;
  const failed = (error: unknown) => {
    if (error instanceof ReceiptFormError) {
      setProblem({ kind: 'field', issue: error.issue, line: error.line });
    } else if (error instanceof ReceiptError) {
      setProblem({ kind: 'receipt' });
    } else {
      setProblem({ kind: 'tx', message: TX_MESSAGES[txProblemOf(error)] });
    }
  };
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    work()
      .then(() => {
        toast.saved();
        router.back();
      })
      .catch(failed)
      .finally(() => setBusy(false));
  };
  const nameOfCategory = (categoryId: string | null) =>
    categoryId === null
      ? t('receipt.spread')
      : (editor.categories.find((o) => o.category.id === categoryId)?.fullName ??
        t('receipt.noCategory'));
  const muted = [styles.caption, { color: colors.textMuted }];

  return (
    <Screen title={t('receipt.title')} testID="screen-S18" avoidKeyboard>
      <Card>
        <View testID="receipt-payments" style={styles.group}>
          {editor.payments.map((p) => (
            <Text key={p.transaction.id} style={{ color: colors.text }}>
              {p.walletName}: {money(p.transaction.amountMinor)}
            </Text>
          ))}
          {editor.payments.length > 1 && (
            <Text style={{ color: colors.text }}>
              {t('receipt.paid')}: {money(editor.paidMinor)}
            </Text>
          )}
          {editor.receipt && (
            <Text style={muted} testID="receipt-state">
              {t(
                editor.receipt.status === 'confirmed'
                  ? 'receipt.state.confirmed'
                  : 'receipt.state.draft',
              )}
            </Text>
          )}
          {single && (
            <Text style={muted} testID="receipt-single">
              {t('receipt.single', { name: single.fullName })}
            </Text>
          )}
        </View>
      </Card>
      {editor.duplicatePhotoTransactionIds.length > 0 && (
        <Card>
          <Text style={{ color: colors.text }} testID="receipt-duplicate-photo">
            {t('receipt.duplicatePhoto')}
          </Text>
          {editor.duplicatePhotoTransactionIds.map((other) => (
            <Button
              key={other}
              kind="secondary"
              size="compact"
              label={t('receipt.duplicateLink')}
              onPress={() => router.push(detailRoute({ type: 'transaction', id: other }))}
            />
          ))}
        </Card>
      )}

      <View pointerEvents={reviewing ? 'none' : 'auto'} style={styles.group}>
        {/* EP-045 (ADR-053): the merchant record; without one the typed name stays. */}
        <NamedSelector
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
          testID="receipt-merchant-pick"
        />
        {form.merchantId === '' && (
          <Field
            label={t('receipt.merchantName')}
            value={form.merchantName}
            onChangeText={(merchantName) => set({ merchantName })}
            error={errorFor('merchant', null)}
            testID="receipt-merchant"
          />
        )}
        <Field
          label={t('receipt.date')}
          value={form.receiptDate}
          onChangeText={(receiptDate) => set({ receiptDate })}
          placeholder="YYYY-MM-DD"
          keyboardType="numbers-and-punctuation"
          ltr
          error={errorFor('date', null)}
          testID="receipt-date"
        />
        <Field
          label={t('receipt.invoice')}
          value={form.invoiceNumber}
          onChangeText={(invoiceNumber) => set({ invoiceNumber })}
          error={errorFor('invoice', null)}
          testID="receipt-invoice"
        />
        <View style={styles.switchRow}>
          <Text style={[styles.grow, { color: colors.text }]}>{t('receipt.pricesIncludeTax')}</Text>
          <Switch
            testID="receipt-prices-include-tax"
            accessibilityLabel={t('receipt.pricesIncludeTax')}
            value={form.pricesIncludeTax}
            onValueChange={(pricesIncludeTax) => set({ pricesIncludeTax })}
          />
        </View>

        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {t('receipt.lines')}
        </Text>
        {errorFor('noLines', null) !== null && (
          <AlertText style={{ color: colors.expense }}>{errorFor('noLines', null)}</AlertText>
        )}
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
            errorFor={errorFor}
          />
        ))}
        <View style={styles.actionsRow}>
          {ADD_KINDS.map((kind) => (
            <Button
              key={kind}
              kind="secondary"
              size="compact"
              label={t(`receipt.add.${kind}`)}
              testID={`receipt-add-${kind}`}
              onPress={() =>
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
            />
          ))}
        </View>
      </View>

      {preview && preview.duplicates.length > 0 && (
        <Card>
          <Text style={{ color: colors.text }} testID="receipt-duplicate">
            {t('receipt.duplicate')}
          </Text>
          {preview.duplicates.map((d) => (
            <Button
              key={d.receipt.id}
              kind="secondary"
              size="compact"
              label={t('receipt.duplicateLink')}
              onPress={() => router.push(detailRoute({ type: 'transaction', id: d.transactionId }))}
            />
          ))}
        </Card>
      )}

      {preview && (
        <Card>
          <View testID="receipt-categories" style={styles.group}>
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              {t('receipt.categories')}
            </Text>
            <Text style={{ color: colors.text }} testID="receipt-total">
              {t('receipt.receiptTotal')}: {money(preview.totalMinor)}
            </Text>
            {preview.categories.map((c) => (
              <Text key={c.categoryId ?? 'spread'} style={{ color: colors.text }}>
                {nameOfCategory(c.categoryId)}: {money(c.amountMinor)}
              </Text>
            ))}
            {preview.taxIncludedMinor > 0 && (
              <Text style={muted}>
                {t('receipt.taxIncluded', { amount: money(preview.taxIncludedMinor) })}
              </Text>
            )}
            {preview.problems.map((p) => (
              <Text key={p} style={muted} testID={`receipt-problem-${p}`}>
                {t(`receipt.problem.${p}`)}
              </Text>
            ))}
          </View>
        </Card>
      )}

      {reviewing && preview && (
        <Card>
          <View accessibilityLiveRegion="polite" testID="receipt-review" style={styles.group}>
            <Text style={{ color: colors.text }}>{t('receipt.confirmHint')}</Text>
            {preview.categories.map((c) => (
              <Text key={c.categoryId ?? 'spread'} style={{ color: colors.text }}>
                {nameOfCategory(c.categoryId)} · {money(c.amountMinor)}
              </Text>
            ))}
          </View>
        </Card>
      )}

      <Text
        accessibilityLiveRegion="polite"
        style={{
          color: preview !== null && preview.leftMinor < 0 ? colors.expense : colors.textMuted,
        }}
        testID="receipt-left"
      >
        {preview === null
          ? ''
          : preview.leftMinor === 0
            ? t('receipt.done')
            : preview.leftMinor > 0
              ? t('receipt.left', { amount: money(preview.leftMinor) })
              : t('receipt.over', { amount: money(-preview.leftMinor) })}
      </Text>
      {problem?.kind === 'tx' && (
        <AlertText style={{ color: colors.expense }}>{t(problem.message)}</AlertText>
      )}
      {problem?.kind === 'receipt' && (
        <AlertText style={{ color: colors.expense }}>{t('receipt.problem.total')}</AlertText>
      )}
      <View style={styles.actions}>
        {reviewing ? (
          <>
            <Button
              label={t('receipt.confirm')}
              disabled={busy}
              testID="receipt-confirm-final"
              onPress={() =>
                run(() => saveReceiptForm(deps, active, current, form, 'confirm', key))
              }
            />
            <Button
              kind="secondary"
              label={t('common.cancel')}
              testID="receipt-review-cancel"
              onPress={() => setReviewing(false)}
            />
          </>
        ) : (
          <>
            <Button
              label={t('receipt.confirm')}
              disabled={busy || preview === null || preview.problems.length > 0}
              testID="receipt-confirm"
              onPress={() => {
                setProblem(null);
                setReviewing(true);
              }}
            />
            <Button
              kind="secondary"
              label={t('receipt.saveDraft')}
              disabled={busy}
              testID="receipt-save-draft"
              onPress={() => run(() => saveReceiptForm(deps, active, current, form, 'draft', key))}
            />
          </>
        )}
        {editor.receipt && !reviewing && (
          <Button
            kind="secondary"
            label={t('receipt.delete')}
            disabled={busy}
            testID="receipt-delete"
            onPress={() => {
              const receipt = editor.receipt;
              if (!receipt) return;
              Alert.alert(t('receipt.delete'), t('receipt.deleteConfirm'), [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('receipt.delete'),
                  style: 'destructive',
                  onPress: () =>
                    run(() => deleteReceiptOf(deps, active, receipt.id, receipt.version)),
                },
              ]);
            }}
          />
        )}
      </View>
    </Screen>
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
  errorFor,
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
  errorFor: (issue: ReceiptFormIssue, line: number | null) => string | null;
}) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const n = String(i + 1);
  const item = line.kind === 'item';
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
    hint?: string,
  ) => (
    <Field
      label={t(label, { n })}
      value={line[field]}
      onChangeText={(value) => onChange({ [field]: value })}
      {...(numeric ? { keyboardType: 'numbers-and-punctuation' as const, ltr: true } : {})}
      {...(hint === undefined ? {} : { hint })}
      error={errorFor(field, i)}
      testID={`receipt-${field}-${i}`}
    />
  );
  return (
    <Card>
      <View testID={`receipt-line-${i}`} style={styles.group}>
        <Text style={[styles.lineTitle, { color: colors.text }]}>
          {t('receipt.line', { n })} · {t(`receipt.kind.${line.kind}`)}
        </Text>
        {text('description', item ? 'receipt.description' : 'receipt.adjDescription', false)}
        {item ? (
          <>
            {/* EP-045: an optional product, for S32's prices; prefilled from the description. */}
            <NamedSelector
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
                  ...(product && line.description.trim() === ''
                    ? { description: product.name }
                    : {}),
                  ...(product?.defaultUnit && line.unit.trim() === ''
                    ? { unit: product.defaultUnit }
                    : {}),
                });
              }}
              onCreate={(name) => onCreateProduct(name, line.unit)}
              testID={`receipt-product-${i}`}
            />
            {text('quantity', 'receipt.quantity', true)}
            {text('unit', 'receipt.unit', false)}
            {text('unitPrice', 'receipt.unitPrice', true)}
            {text(
              'total',
              'receipt.total',
              true,
              worked !== null
                ? t('receipt.totalHint', {
                    amount: formatAmount(
                      { currency: editor.currency, amountMinor: worked },
                      language,
                    ).text,
                  })
                : undefined,
            )}
            {text('discount', 'receipt.discount', true)}
            {text('tax', 'receipt.tax', true)}
            <View style={styles.switchRow}>
              <Text style={[styles.grow, { color: colors.text }]}>
                {t('receipt.taxable', { n })}
              </Text>
              <Switch
                testID={`receipt-taxable-${i}`}
                accessibilityLabel={t('receipt.taxable', { n })}
                value={line.taxable}
                onValueChange={(taxable) => onChange({ taxable })}
              />
            </View>
          </>
        ) : (
          text(
            'amount',
            'receipt.amount',
            true,
            line.kind === 'rounding' ? t('receipt.roundingHint') : undefined,
          )
        )}
        {editor.singleCategory === null && (
          <CategorySelector
            label={t(item ? 'receipt.category' : 'receipt.adjCategory', { n })}
            nodes={categoryPickerTree(editor.categories, { selectedId: line.categoryId })}
            value={line.categoryId}
            onChange={(categoryId) =>
              onChange({ categoryId: categoryId === '' ? null : categoryId })
            }
            lookOf={lookOf}
            normalize={normalizeSearchText}
            testID={`receipt-category-${i}`}
            {...(item
              ? {}
              : { noneLabel: t('receipt.spread'), hint: t('receipt.adjCategoryHint') })}
          />
        )}
        {text('note', 'receipt.note', false)}
        <View style={styles.actionsRow}>
          {i > 0 && (
            <Button
              kind="secondary"
              size="compact"
              label={t('receipt.moveUp', { n })}
              onPress={() => onMove(-1)}
              testID={`receipt-up-${i}`}
            />
          )}
          {i < count - 1 && (
            <Button
              kind="secondary"
              size="compact"
              label={t('receipt.moveDown', { n })}
              onPress={() => onMove(1)}
              testID={`receipt-down-${i}`}
            />
          )}
          {count > 1 && (
            <Button
              kind="secondary"
              size="compact"
              label={t('receipt.remove', { n })}
              onPress={onRemove}
              testID={`receipt-remove-${i}`}
            />
          )}
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  title: { fontSize: TYPE.label.size, fontWeight: '600' },
  lineTitle: { fontWeight: '600' },
  group: { gap: SPACE.sm },
  grow: { flex: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 48 },
  actions: { marginTop: SPACE.lg, gap: SPACE.sm },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
});
