// EP-045 (ADR-053): S31 Merchants on Android. The list with this month's spending and the
// receipt names to add (M3), a detail with spending by month, latest transactions and products,
// and a form. Nothing here posts: a merchant reaches a record only through an `atMerchant` link.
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
import { normalizeSearchText } from '@expense-planner/domain';
import {
  SPACE,
  TYPE,
  formatAmount,
  formatMonth,
  ratingStars,
  unitPriceText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { RecordRow } from '../components/ListRows.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import {
  CategoryIcon,
  EmptyState,
  SearchBar,
  TransactionListItem,
} from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { detailRoute } from '../transactions/parts.ts';
import {
  MERCHANT_FIELDS,
  merchantAllRoute,
  merchantEditRoute,
  merchantHistoryRoute,
  merchantMessageOf,
  merchantRoute,
  productRoute,
} from './parts.ts';

const SEARCH_FROM = 10;
const moneyOf = (currency: CurrencyCode, amountMinor: number): Money => ({
  currency,
  amountMinor,
});

/** "★★★★☆", spoken as "Rated 4 of 5"; nothing when unrated. */
export function Rating({ rating }: { rating: number | null }) {
  const { t } = useLanguage();
  const colors = useTheme();
  if (rating === null) return null;
  return (
    <Text
      accessibilityLabel={t('merchant.rated', { n: String(rating) })}
      style={{ color: colors.textMuted }}
      testID="merchant-rating"
    >
      {ratingStars(rating)}
    </Text>
  );
}

function MerchantRowView({ row }: { row: MerchantRow }) {
  const { language, t } = useLanguage();
  const router = useRouter();
  const { merchant, thisMonth } = row;
  return (
    <RecordRow
      icon={<CategoryIcon icon="store" />}
      title={merchant.name}
      meta={[
        ...(merchant.rating !== null ? [<Rating key="r" rating={merchant.rating} />] : []),
        thisMonth.length === 0
          ? t('merchant.noSpendingThisMonth')
          : thisMonth
              .map((m) => formatAmount(moneyOf(m.currency, m.netMinor), language).text)
              .join(' · '),
      ]}
      onPress={() => router.push(merchantRoute(merchant.id))}
      testID={`merchant-row-${merchant.name}`}
    />
  );
}

/** S31 (EP-045) on the More stack. */
export function MerchantsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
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
    setAdding(true);
    setProblem(null);
    createMerchantNamed(deps, active, name)
      .then(() => toast.saved())
      .catch((error: unknown) => setProblem(merchantIssueOf(error)))
      .finally(() => setAdding(false));
  };
  return (
    <Screen title={t('screen.S31')} testID="screen-S31">
      <Text style={{ color: colors.textMuted }}>{t('merchant.hint')}</Text>
      {data && !empty && (
        <View style={styles.actions}>
          <Button
            label={t('merchant.add')}
            onPress={() => router.push(merchantEditRoute())}
            testID="merchant-add"
          />
        </View>
      )}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty || !data ? (
        <View testID="merchants-empty">
          <EmptyState
            icon="store"
            title={t('merchant.empty')}
            action={
              <Button
                label={t('merchant.add')}
                onPress={() => router.push(merchantEditRoute())}
                testID="merchant-add"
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
              label={t('merchant.search')}
              placeholder={t('merchant.search')}
              testID="merchant-search"
            />
          )}
          {rows.length > 0 && (
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('merchant.thisMonthHint')}
            </Text>
          )}
          {rows.length > 0 && shown.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{t('ds.noMatches')}</Text>
          ) : (
            shown.map((row) => <MerchantRowView key={row.merchant.id} row={row} />)
          )}
          {data.suggestions.length > 0 && (
            <View testID="merchant-suggestions">
              <Card title={t('merchant.fromReceipts')}>
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {t('merchant.fromReceipts.hint')}
                </Text>
                {problem !== null && (
                  <AlertText style={{ color: colors.expense }}>
                    {t(merchantMessageOf(problem))}
                  </AlertText>
                )}
                {data.suggestions.map((name) => (
                  <View key={name} style={styles.line} testID={`merchant-suggestion-${name}`}>
                    <Text style={[styles.title, { color: colors.text }]}>{name}</Text>
                    <Button
                      kind="secondary"
                      size="compact"
                      label={t('merchant.addAsMerchant')}
                      accessibilityLabel={t('merchant.addNamed', { name })}
                      disabled={adding}
                      onPress={() => add(name)}
                      testID={`merchant-suggestion-add-${name}`}
                    />
                  </View>
                ))}
              </Card>
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

/** S31 merchant, above the tabs. */
export function MerchantDetailScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['merchants', 'detail', id],
    queryFn: () => merchantDetail(deps, active, id),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError || detail.data === null) {
    return (
      <Screen title={t('screen.S31')} testID="screen-S31-detail">
        <ScreenError message={t('merchant.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <MerchantDetailView detail={detail.data} />;
}

function MerchantDetailView({ detail }: { detail: MerchantDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const looks = useCategoryLooks();
  const names = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { merchant, months, latest, transactionCount, products } = detail;
  const categoryName = (id: string) =>
    names.data?.categories.expense.find((c) => c.id === id)?.name ??
    names.data?.categories.income.find((c) => c.id === id)?.name ??
    t('txlist.noCategory');
  return (
    <Screen title={merchant.name} testID="screen-S31-detail">
      <Rating rating={merchant.rating} />
      {merchant.note !== null && (
        <Text style={{ color: colors.text }} testID="merchant-note">
          {merchant.note}
        </Text>
      )}
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(merchantMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('merchant.edit')}
          onPress={() => router.push(merchantEditRoute(merchant.id))}
          testID="merchant-edit"
        />
        <Button
          kind="secondary"
          label={t('merchant.delete')}
          disabled={busy}
          testID="merchant-delete"
          onPress={() =>
            Alert.alert(
              t('merchant.deleteConfirm', { name: merchant.name, n: String(transactionCount) }),
              undefined,
              [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('merchant.delete'),
                  style: 'destructive',
                  onPress: () => {
                    setBusy(true);
                    setProblem(null);
                    deleteMerchant(deps, active, merchant)
                      .then(() => router.back())
                      .catch((error: unknown) => setProblem(merchantIssueOf(error)))
                      .finally(() => setBusy(false));
                  },
                },
              ],
            )
          }
        />
      </View>
      <View testID="merchant-spending">
        <Card title={t('merchant.spending')}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('merchant.spending.hint')}
          </Text>
          {months.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{t('merchant.noSpending')}</Text>
          ) : (
            months.map((m) => (
              <Pressable
                key={`${m.month}-${m.currency}`}
                accessibilityRole="link"
                onPress={() => router.push(merchantHistoryRoute(merchant.id, m.month, m.currency))}
                style={styles.month}
                testID={`merchant-month-${m.month}-${m.currency}`}
              >
                <View style={styles.line}>
                  <Text style={[styles.title, { color: colors.text }]}>
                    {formatMonth(m.month, language)}
                  </Text>
                  <AmountText money={moneyOf(m.currency, m.netMinor)} />
                </View>
                {m.refundsMinor > 0 && (
                  <Text style={[styles.caption, { color: colors.textMuted }]}>
                    {`${t('event.gross')} ${formatAmount(moneyOf(m.currency, m.grossMinor), language).text} · ${t('event.refunds')} ${formatAmount(moneyOf(m.currency, m.refundsMinor), language).text}`}
                  </Text>
                )}
              </Pressable>
            ))
          )}
        </Card>
      </View>
      <View testID="merchant-transactions">
        <Card title={t('merchant.transactions')}>
          {latest.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{t('merchant.noTransactions')}</Text>
          ) : (
            <>
              {latest.map((tx) => {
                const categoryId = tx.allocations?.[0]?.categoryId ?? tx.categoryId;
                const look = categoryId ? looks.get(categoryId) : undefined;
                return (
                  <TransactionListItem
                    key={tx.id}
                    icon={look?.icon ?? 'folder'}
                    colorKey={look?.key}
                    title={
                      tx.allocations
                        ? t('txlist.split')
                        : categoryId
                          ? categoryName(categoryId)
                          : t('txlist.noCategory')
                    }
                    note={tx.note}
                    money={moneyOf(tx.currency, tx.amountMinor)}
                    kind={tx.kind}
                    onPress={() => router.push(detailRoute({ type: 'transaction', id: tx.id }))}
                    testID="merchant-transaction"
                  />
                );
              })}
              <Button
                kind="secondary"
                size="compact"
                label={t('merchant.seeAll', { n: String(transactionCount) })}
                onPress={() => router.push(merchantAllRoute(merchant.id))}
                testID="merchant-see-all"
              />
            </>
          )}
        </Card>
      </View>
      {products.length > 0 && (
        <View testID="merchant-products">
          <Card title={t('merchant.products')}>
            {products.map(({ product, latest: p, displayUnit }) => (
              <Pressable
                key={product.id}
                accessibilityRole="link"
                onPress={() => router.push(productRoute(product.id))}
                style={styles.line}
                testID={`merchant-product-${product.name}`}
              >
                <Text style={[styles.title, { color: colors.text }]}>{product.name}</Text>
                <Text style={{ color: colors.text }}>
                  {unitPriceText(moneyOf(p.currency, p.perUnitMinor), displayUnit, language)}
                </Text>
              </Pressable>
            ))}
          </Card>
        </View>
      )}
    </Screen>
  );
}

/** S31 merchant form, above the tabs: no id adds, an id edits. */
export function MerchantEditorScreen({ id }: { id: string | null }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['merchants', 'editor', id ?? 'new', instance],
    queryFn: () => openMerchantEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (loaded.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (loaded.isError) {
    return (
      <Screen title={t('merchant.edit')} testID="screen-S31-edit">
        <ScreenError message={t('merchant.error.notFound')} onRetry={() => void loaded.refetch()} />
      </Screen>
    );
  }
  return <MerchantEditorForm editor={loaded.data} />;
}

function MerchantEditorForm({ editor }: { editor: MerchantEditor }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<MerchantForm>(editor.form);
  const [problem, setProblem] = useState<MerchantIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<MerchantForm>) => setForm((f) => ({ ...f, ...changes }));
  const err = (...issues: MerchantIssue[]) =>
    problem !== null && issues.includes(problem) ? t(merchantMessageOf(problem)) : null;
  return (
    <Screen
      title={editor.merchant ? t('merchant.edit') : t('merchant.add')}
      testID="screen-S31-edit"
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
              testID="merchant-save"
              onPress={() => {
                const first = merchantFormProblem(form);
                if (first) {
                  setProblem(first);
                  return;
                }
                setBusy(true);
                setProblem(null);
                saveMerchant(deps, active, editor.merchant, form)
                  .then((saved) => {
                    toast.saved();
                    router.replace(merchantRoute(saved.id));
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
        label={t('merchant.name')}
        value={form.name}
        onChangeText={(name) => set({ name })}
        maxLength={80}
        error={err('name', 'nameInUse')}
        testID="merchant-name"
      />
      <ChoiceList
        label={t('merchant.rating')}
        choices={[
          { value: '', label: t('merchant.rating.none') },
          ...['1', '2', '3', '4', '5'].map((n) => ({
            value: n,
            label: t('merchant.rating.option', { n, stars: ratingStars(Number(n)) }),
          })),
        ]}
        value={form.rating}
        onChange={(rating) => set({ rating })}
        error={err('rating')}
        testID="merchant-rating-choice"
      />
      <Field
        label={t('merchant.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        maxLength={2000}
        error={err('note')}
        testID="merchant-note-field"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  title: { flex: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 48,
  },
  month: { paddingVertical: SPACE.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  grow: { flex: 1 },
});
