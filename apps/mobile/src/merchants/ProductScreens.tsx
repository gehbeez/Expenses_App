// EP-045 (ADR-053): S32 Products on Android. A list with each product's latest price, a detail
// with prices per currency and comparable unit, and a form. Prices come from confirmed receipts
// only and are never converted between currencies or units of different measures.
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
import { normalizeSearchText, type PriceGroup } from '@expense-planner/domain';
import {
  SPACE,
  TYPE,
  formatAmount,
  formatLocalDate,
  unitLabel,
  unitPriceText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Field } from '../components/Field.tsx';
import { RecordRow } from '../components/ListRows.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { CategoryIcon, EmptyState, SearchBar } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import {
  MERCHANT_FIELDS,
  merchantMessageOf,
  merchantRoute,
  productEditRoute,
  productRoute,
} from './parts.ts';

const SEARCH_FROM = 10;
const moneyOf = (currency: CurrencyCode, amountMinor: number): Money => ({
  currency,
  amountMinor,
});

function ProductRowView({ row }: { row: ProductRow }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const { product, latest, displayUnit } = row;
  return (
    <RecordRow
      icon={<CategoryIcon icon="basket" />}
      title={product.name}
      meta={[
        ...(product.brand !== null ? [product.brand] : []),
        latest === null
          ? t('product.noPrices')
          : `${unitPriceText(moneyOf(latest.currency, latest.perUnitMinor), displayUnit, language)} · ${formatLocalDate(latest.date, language, dates)}`,
      ]}
      onPress={() => router.push(productRoute(product.id))}
      testID={`product-row-${product.name}`}
    />
  );
}

/** S32 (EP-045) on the More stack. */
export function ProductsScreen() {
  const { active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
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
    <Screen title={t('screen.S32')} testID="screen-S32">
      <Text style={{ color: colors.textMuted }}>{t('product.hint')}</Text>
      {rows.length > 0 && (
        <View style={styles.actions}>
          <Button
            label={t('product.add')}
            onPress={() => router.push(productEditRoute())}
            testID="product-add"
          />
        </View>
      )}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : rows.length === 0 ? (
        <View testID="products-empty">
          <EmptyState
            icon="basket"
            title={t('product.empty')}
            action={
              <Button
                label={t('product.add')}
                onPress={() => router.push(productEditRoute())}
                testID="product-add"
              />
            }
          />
        </View>
      ) : (
        <>
          {rows.length > SEARCH_FROM && (
            <SearchBar
              value={query}
              onChange={setQuery}
              label={t('product.search')}
              placeholder={t('product.search')}
              testID="product-search"
            />
          )}
          {shown.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{t('ds.noMatches')}</Text>
          ) : (
            shown.map((row) => <ProductRowView key={row.product.id} row={row} />)
          )}
        </>
      )}
    </Screen>
  );
}

/** S32 product, above the tabs. */
export function ProductDetailScreen({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['products', 'detail', id],
    queryFn: () => productDetail(active, id),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError || detail.data === null) {
    return (
      <Screen title={t('screen.S32')} testID="screen-S32-detail">
        <ScreenError message={t('product.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <ProductDetailView detail={detail.data} />;
}

function PriceGroupCard({ group }: { group: PriceGroup }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const per = (amountMinor: number) =>
    unitPriceText(moneyOf(group.currency, amountMinor), group.displayUnit, language);
  const date = (d: string) => formatLocalDate(d, language, dates);
  const where = (p: { merchantName: string | null }) => p.merchantName ?? t('product.noMerchant');
  const title =
    group.displayUnit === null
      ? group.currency
      : `${group.currency} · ${unitLabel(group.displayUnit, language)}`;
  const fact = (label: string, value: string, testID: string) => (
    <View style={styles.fact} testID={testID}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      <Text style={{ color: colors.text }}>{value}</Text>
    </View>
  );
  return (
    <View testID={`price-group-${group.currency}`}>
      <Card title={title}>
        {fact(
          t('product.latest'),
          `${per(group.latest.perUnitMinor)} · ${date(group.latest.date)}`,
          'price-latest',
        )}
        {fact(
          t('product.lowest'),
          // The merchant's own button follows when there is one, so its name is not said twice.
          group.lowest.merchantId === null
            ? `${per(group.lowest.perUnitMinor)} · ${date(group.lowest.date)} · ${where(group.lowest)}`
            : `${per(group.lowest.perUnitMinor)} · ${date(group.lowest.date)}`,
          'price-lowest',
        )}
        {group.changeMinor !== null &&
          fact(
            t('product.change'),
            group.changeMinor === 0
              ? t('product.change.none')
              : t(group.changeMinor > 0 ? 'product.change.up' : 'product.change.down', {
                  amount: per(Math.abs(group.changeMinor)),
                }),
            'price-change',
          )}
        {group.lowest.merchantId !== null && (
          <Button
            kind="secondary"
            size="compact"
            label={where(group.lowest)}
            onPress={() => router.push(merchantRoute(group.lowest.merchantId as string))}
            testID="price-lowest-merchant"
          />
        )}
        <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
          {t('product.history')}
        </Text>
        {[...group.points].reverse().map((p) => (
          <View
            key={`${p.receiptId}-${p.date}-${p.quantity}-${p.totalMinor}`}
            style={styles.point}
            testID="price-point"
          >
            <View style={styles.line}>
              <Text style={[styles.title, { color: colors.text }]}>
                {`${date(p.date)} · ${where(p)}`}
              </Text>
              <Text style={{ color: colors.text }}>
                {formatAmount(moneyOf(p.currency, p.totalMinor), language).text}
              </Text>
            </View>
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {`${t('product.quantity', {
                quantity: p.quantity,
                unit: p.unit === null ? '' : unitLabel(p.unit, language),
              }).trim()} · ${per(p.perUnitMinor)}`}
            </Text>
          </View>
        ))}
      </Card>
    </View>
  );
}

function ProductDetailView({ detail }: { detail: ProductDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { product, groups } = detail;
  return (
    <Screen title={product.name} testID="screen-S32-detail">
      {product.brand !== null && (
        <Text style={{ color: colors.textMuted }} testID="product-brand">
          {`${t('product.brand')}: ${product.brand}`}
        </Text>
      )}
      {product.defaultUnit !== null && (
        <Text style={{ color: colors.textMuted }}>
          {`${t('product.defaultUnit')}: ${unitLabel(product.defaultUnit, language)}`}
        </Text>
      )}
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(merchantMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('product.edit')}
          onPress={() => router.push(productEditRoute(product.id))}
          testID="product-edit"
        />
        <Button
          kind="secondary"
          label={t('product.delete')}
          disabled={busy}
          testID="product-delete"
          onPress={() =>
            Alert.alert(t('product.deleteConfirm', { name: product.name }), undefined, [
              { text: t('common.cancel'), style: 'cancel' },
              {
                text: t('product.delete'),
                style: 'destructive',
                onPress: () => {
                  setBusy(true);
                  setProblem(null);
                  deleteProduct(deps, active, product)
                    .then(() => router.back())
                    .catch((error: unknown) => setProblem(merchantIssueOf(error)))
                    .finally(() => setBusy(false));
                },
              },
            ])
          }
        />
      </View>
      {groups.length === 0 ? (
        <Card>
          <Text style={{ color: colors.textMuted }}>{t('product.noPrices.hint')}</Text>
        </Card>
      ) : (
        <>
          {groups.length > 1 && (
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('product.notConverted')}
            </Text>
          )}
          {groups.map((g) => (
            <PriceGroupCard key={`${g.currency}-${g.group}`} group={g} />
          ))}
        </>
      )}
    </Screen>
  );
}

/** S32 product form, above the tabs: no id adds, an id edits. */
export function ProductEditorScreen({ id }: { id: string | null }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['products', 'editor', id ?? 'new', instance],
    queryFn: () => openProductEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (loaded.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (loaded.isError) {
    return (
      <Screen title={t('product.edit')} testID="screen-S32-edit">
        <ScreenError message={t('product.error.notFound')} onRetry={() => void loaded.refetch()} />
      </Screen>
    );
  }
  return <ProductEditorForm editor={loaded.data} />;
}

function ProductEditorForm({ editor }: { editor: ProductEditor }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<ProductForm>(editor.form);
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<ProductForm>) => setForm((f) => ({ ...f, ...changes }));
  const err = (issue: MerchantIssue) =>
    problem === issue
      ? t(issue === 'nameInUse' ? 'product.error.nameInUse' : merchantMessageOf(issue))
      : null;
  return (
    <Screen
      title={editor.product ? t('product.edit') : t('product.add')}
      testID="screen-S32-edit"
      avoidKeyboard
      footerNote={
        problem !== null && !MERCHANT_FIELDS.includes(problem) ? (
          <AlertText style={{ color: colors.expense }}>{t(merchantMessageOf(problem))}</AlertText>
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
              disabled={busy}
              testID="product-save"
              onPress={() => {
                const first = productFormProblem(form);
                if (first) {
                  setProblem(first);
                  return;
                }
                setBusy(true);
                setProblem(null);
                saveProduct(deps, active, editor.product, form)
                  .then((saved) => {
                    toast.saved();
                    router.replace(productRoute(saved.id));
                  })
                  .catch((e: unknown) => setProblem(merchantIssueOf(e)))
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        </>
      }
    >
      <Field
        label={t('product.name')}
        value={form.name}
        onChangeText={(name) => set({ name })}
        maxLength={80}
        error={err('name') ?? err('nameInUse')}
        testID="product-name"
      />
      <Field
        label={t('product.brand.optional')}
        value={form.brand}
        onChangeText={(brand) => set({ brand })}
        maxLength={80}
        error={err('brand')}
        testID="product-brand-field"
      />
      <Field
        label={t('product.defaultUnit.optional')}
        hint={t('product.unit.hint')}
        value={form.defaultUnit}
        onChangeText={(defaultUnit) => set({ defaultUnit })}
        maxLength={16}
        error={err('unit')}
        testID="product-unit"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  title: { flex: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  section: { fontSize: TYPE.label.size, fontWeight: '700', marginTop: SPACE.md },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  fact: { gap: 2, paddingVertical: SPACE.xs },
  point: { paddingVertical: SPACE.xs, gap: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  grow: { flex: 1 },
});
