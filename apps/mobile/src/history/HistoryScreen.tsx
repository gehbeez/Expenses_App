import {
  historyDays,
  historyFilterFromParams,
  historyFilterOptions,
  historyFilterToParams,
  isEmptyHistoryFilter,
  transactionHistory,
  type HistoryDayView,
  type HistoryRow,
} from '@expense-planner/application';
import type { HistoryFilter, Money } from '@expense-planner/contracts';
import {
  RADIUS,
  SPACE,
  TYPE,
  categoryIconName,
  formatAmount,
  formatDayHeading,
  formatTime,
  historyChips,
  toIsolatedText,
  type CategoryLook,
  personDisplayName,
} from '@expense-planner/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Icon } from '../components/Icon.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { EmptyState, SearchBar, TransactionListItem } from '../components/premium.tsx';
import { usePhotoCounts } from '../photos/Photos.tsx';
import { ConflictBanner, useConflictedIds } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { detailRoute, editorRoute } from '../transactions/parts.ts';
import { FilterSheet } from './FilterSheet.tsx';
import { ScreenError } from '../components/ScreenError.tsx';

const PARAM_KEYS = [
  'q',
  'from',
  'to',
  'min',
  'max',
  'type',
  'wallet',
  'category',
  'priority',
  'currency',
  'person',
  'tag',
  'event',
  'merchant',
  'asset',
  'for',
  'forNone',
  'card',
  'cash',
  'debt',
];

/** Route parameters for a filter; every key is set so that cleared ones are removed. */
function paramsOf(filter: HistoryFilter): Record<string, string | undefined> {
  const set = historyFilterToParams(filter);
  return Object.fromEntries(PARAM_KEYS.map((key) => [key, set[key]]));
}

const CLEARED = {
  text: '',
  from: null,
  to: null,
  minAmount: null,
  maxAmount: null,
  types: [],
  walletIds: [],
  categoryIds: [],
  priorities: [],
  currencies: [],
  personIds: [],
  tagIds: [],
  eventIds: [],
  merchantIds: [],
  assetIds: [],
  forPersonIds: [],
  forNotAttributed: false,
  cardIds: [],
  walletCash: null,
  debtRelated: false,
} satisfies HistoryFilter;

/**
 * S03 transaction history (EP-011; Phase 2E): a search bar, the active filters as chips, and
 * one card per day with its totals and the shared transaction rows, in a virtualized list
 * with "Load more". Filters (S19) are route parameters and open in the shared sheet.
 * Reading never writes.
 */
export function HistoryScreen() {
  const params = useLocalSearchParams<Record<string, string>>();
  const query = new URLSearchParams(
    PARAM_KEYS.flatMap((k) => (params[k] ? [[k, params[k]]] : [])),
  ).toString();
  const filter = useMemo(
    () => historyFilterFromParams(Object.fromEntries(new URLSearchParams(query))),
    [query],
  );
  const { active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [text, setText] = useState(filter.text);
  useEffect(() => setText(filter.text), [filter.text]);

  const history = useInfiniteQuery({
    queryKey: ['transactions', 'history', query],
    queryFn: ({ pageParam }) => transactionHistory(active, filter, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
  });
  const options = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const looks = useCategoryLooks();
  const apply = (next: HistoryFilter) => router.setParams(paramsOf(next));
  const filtered = !isEmptyHistoryFilter(filter);
  const facetsOn = !isEmptyHistoryFilter({ ...filter, text: '' });
  const chips = useMemo(() => {
    const find = (list: readonly { id: string; name: string }[] | undefined, id: string) =>
      list?.find((o) => o.id === id)?.name ?? null;
    const data = options.data;
    return historyChips(
      filter,
      {
        wallet: (id) => find(data?.wallets, id),
        category: (id) => find(data?.categories.expense, id) ?? find(data?.categories.income, id),
        person: (id) => {
          const name = find(data?.people, id);
          return name === null
            ? null
            : personDisplayName(name, id === data?.selfPersonId, language);
        },
        tag: (id) => find(data?.tags, id),
        event: (id) => find(data?.events, id),
        card: (id) => find(data?.cards, id),
        merchant: (id) => find(data?.merchants, id),
        asset: (id) => find(data?.assets, id),
      },
      language,
      dates,
    );
  }, [filter, options.data, language, dates]);
  const days = history.data ? historyDays(history.data.pages) : [];
  const sections = days.map((day) => ({ day, key: day.date, data: day.rows }));
  const muted = { color: colors.textMuted };
  const search = () => apply({ ...filter, text: text.slice(0, 200) });

  const header = (
    <View>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {t('screen.S03')}
        </Text>
        <Button
          size="compact"
          label={t('txlist.add')}
          onPress={() => router.push(editorRoute({ action: 'create' }))}
          testID="history-add"
        />
      </View>
      <ConflictBanner />
      <View style={styles.tools}>
        <View style={styles.searchBox}>
          {/* D3: search runs on the keyboard's search key or the arrow, never while typing. */}
          <SearchBar
            value={text}
            onChange={setText}
            label={t('txlist.search')}
            placeholder={t('txlist.search')}
            testID="history-search"
            onSubmit={search}
            submitTestID="history-search-go"
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: sheetOpen }}
          onPress={() => setSheetOpen(true)}
          testID="history-filters"
          style={[
            styles.filters,
            {
              borderColor: facetsOn ? colors.accent : colors.border,
              backgroundColor: facetsOn ? colors.accentSoft : colors.surface,
            },
          ]}
        >
          <Icon name="filter" size={18} color={colors.text} />
          <Text style={[styles.filtersLabel, { color: colors.text }]}>
            {facetsOn ? t('txlist.filters.active') : t('txlist.filters')}
          </Text>
        </Pressable>
      </View>
      <Text style={[styles.caption, muted, styles.hint]}>{t('txlist.search.hint')}</Text>
      {chips.length > 0 && (
        <View style={styles.chips} accessibilityLabel={t('txlist.chips')}>
          {chips.map((chip) => (
            <Pressable
              key={chip.key}
              accessibilityRole="button"
              accessibilityLabel={t('txlist.chip.remove', { name: chip.label })}
              onPress={() => apply(chip.remove(filter))}
              hitSlop={{ top: 6, bottom: 6 }}
              testID={`chip-${chip.key}`}
              style={[
                styles.chip,
                { borderColor: colors.accent, backgroundColor: colors.accentSoft },
              ]}
            >
              <Text style={[styles.chipLabel, { color: colors.text }]}>{chip.label}</Text>
              <Icon name="close" size={14} color={colors.text} />
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSheetOpen(false);
              apply({ ...filter, ...CLEARED });
            }}
            testID="history-clear"
            style={styles.clear}
          >
            <Text style={[styles.clearLabel, { color: colors.link }]}>{t('txlist.clear')}</Text>
          </Pressable>
        </View>
      )}
      {sheetOpen && (
        <FilterSheet
          open
          filter={filter}
          onApply={(next) => {
            setSheetOpen(false);
            apply({ ...next, text: filter.text });
          }}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </View>
  );

  const empty = history.isPending ? (
    <Text style={[styles.body, muted]}>{t('common.loading')}</Text>
  ) : history.isError ? (
    <ScreenError message={t('error.generic')} onRetry={() => void history.refetch()} />
  ) : (
    <View testID="history-empty">
      <Card>
        <EmptyState
          icon={filtered ? 'search' : 'transactions'}
          title={filtered ? t('txlist.noResults') : t('txlist.empty')}
        />
        <View style={[styles.actions, styles.center]}>
          <Button
            label={t('txlist.add')}
            onPress={() => router.push(editorRoute({ action: 'create' }))}
            testID="history-empty-add"
          />
          {filtered && (
            <Button
              kind="secondary"
              label={t('txlist.clear')}
              onPress={() => apply({ ...filter, ...CLEARED })}
              testID="history-empty-clear"
            />
          )}
        </View>
      </Card>
    </View>
  );

  const edge = { backgroundColor: colors.surface, borderColor: colors.border };
  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: colors.background }]}>
      <SectionList
        testID="screen-S03"
        contentContainerStyle={styles.content}
        sections={sections}
        keyExtractor={(row) => row.ref.id}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        renderSectionHeader={({ section }) => <DayHeading day={section.day} />}
        renderSectionFooter={() => <View style={[styles.dayEnd, edge]} />}
        renderItem={({ item, index }) => (
          <View style={[styles.dayRow, edge]}>
            <Row
              row={item}
              looks={looks}
              first={index === 0}
              onPress={() => router.push(detailRoute(item.ref))}
            />
          </View>
        )}
        ListFooterComponent={
          days.length === 0 ? undefined : history.hasNextPage ? (
            <View style={styles.actions}>
              <Button
                kind="secondary"
                label={history.isFetchingNextPage ? t('common.loading') : t('txlist.loadMore')}
                disabled={history.isFetchingNextPage}
                onPress={() => void history.fetchNextPage()}
                testID="history-more"
              />
            </View>
          ) : (
            <Text style={[styles.caption, muted, styles.end]} testID="history-end">
              {t('txlist.end')}
            </Text>
          )
        }
      />
    </SafeAreaView>
  );
}

function DayHeading({ day }: { day: HistoryDayView }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const total = (label: string, money: Money, testID?: string) => (
    <View style={styles.total} {...(testID ? { testID } : {})}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      <AmountText money={money} size="body" />
    </View>
  );
  return (
    <View
      style={[styles.dayHeading, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`day-${day.date}`}
    >
      <Text accessibilityRole="header" style={[styles.dayTitle, { color: colors.text }]}>
        {formatDayHeading(day.date, language, dates)}
      </Text>
      {day.totals.map((d) => (
        <View key={d.currency} style={styles.totals}>
          {d.incomeMinor > 0 &&
            total(t('txlist.day.income'), { currency: d.currency, amountMinor: d.incomeMinor })}
          {d.expenseMinor > 0 &&
            total(t('txlist.day.expense'), { currency: d.currency, amountMinor: d.expenseMinor })}
          {d.refundsMinor > 0 &&
            total(
              t('txlist.day.refunds'),
              { currency: d.currency, amountMinor: d.refundsMinor },
              'day-refunds',
            )}
          {d.incomeReturnsMinor > 0 &&
            total(
              t('tx.type.incomeReturn'),
              { currency: d.currency, amountMinor: d.incomeReturnsMinor },
              'day-income-returns',
            )}
        </View>
      ))}
    </View>
  );
}

/** What S03 shows for a row, shared with Home's recent transactions (PR 2C). */
export function historyRowParts(row: HistoryRow, t: ReturnType<typeof useLanguage>['t']) {
  const { record } = row;
  const at =
    record.type === 'transfer'
      ? record.transfer
      : record.type === 'refund'
        ? record.refund
        : record.transaction;
  // ADR-049 (EP-113): a paid charge on money lent given back; never an expense refund.
  const incomeReturn = record.type === 'refund' && record.refund.returnsIncome === true;
  const title =
    record.type === 'transfer'
      ? t('tx.type.transfer')
      : incomeReturn
        ? t(
            // ADR-050 (EP-116): a return of an income names it; a charge return names its debt.
            record.refund.originalTransactionId !== null
              ? 'txlist.incomeTxReturnRow'
              : 'txlist.incomeReturnRow',
            { category: row.categoryName ?? t('txlist.noCategory') },
          )
        : record.type === 'refund'
          ? t('txlist.refundRow', { category: row.categoryName ?? t('txlist.noCategory') })
          : row.isFee
            ? t('txlist.fee')
            : row.split
              ? t('txlist.split')
              : (row.categoryName ?? t('txlist.noCategory'));
  const where =
    record.type === 'transfer'
      ? t('txlist.transferRow', { from: row.walletName, to: row.destinationName ?? '' })
      : // ADR-048: a refund off what is owed moved no cash, so it names no wallet.
        record.type === 'refund' && record.refund.againstDebtId !== undefined && !incomeReturn
        ? t('history.offDebt')
        : row.walletName;
  const money: Money =
    record.type === 'transfer'
      ? { currency: record.transfer.sourceCurrency, amountMinor: record.transfer.sourceAmountMinor }
      : record.type === 'refund'
        ? { currency: record.refund.currency, amountMinor: record.refund.amountMinor }
        : { currency: record.transaction.currency, amountMinor: record.transaction.amountMinor };
  const kind = record.type === 'transaction' ? record.transaction.kind : undefined;
  const categoryId =
    record.type === 'transfer'
      ? null
      : record.type === 'refund'
        ? (record.refund.categoryId ?? (incomeReturn ? record.categoryId : null))
        : (record.transaction.allocations?.[0]?.categoryId ?? record.transaction.categoryId);
  return { at, title, where, money, kind, categoryId, voided: at.status === 'void' };
}

function Row({
  row,
  looks,
  first,
  onPress,
}: {
  row: HistoryRow;
  looks: ReadonlyMap<string, CategoryLook>;
  first: boolean;
  onPress: () => void;
}) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const { record } = row;
  const { at, title, where, money, kind, categoryId, voided } = historyRowParts(row, t);
  const conflicted = useConflictedIds().has(row.ref.id);
  const photoCount = usePhotoCounts().get(row.ref.id) ?? 0;
  const look = categoryId ? looks.get(categoryId) : undefined;
  // Marks are written out, so colour is never the only cue (PR 2E).
  const marks = [
    ...(record.type === 'transfer' ? [{ label: t('tx.type.transfer') }] : []),
    ...(record.type === 'refund'
      ? [
          {
            label: t(
              record.refund.returnsIncome === true ? 'tx.type.incomeReturn' : 'tx.type.refund',
            ),
          },
        ]
      : []),
    ...(voided
      ? [{ label: t('tx.voided'), testID: 'history-voided', tone: 'expense' as const }]
      : []),
    ...(conflicted
      ? [{ label: t('conflict.mark'), testID: 'conflict-mark', tone: 'warning' as const }]
      : []),
    // EP-038: a purchase or charge paid in installments.
    ...(record.type === 'transaction' && record.transaction.financedByDebtId !== undefined
      ? [{ label: t('txlist.financed'), testID: 'financed-mark' }]
      : []),
    // EP-048: a split, with its number of lines, and the part matching a category filter (D9).
    ...(row.split
      ? [
          {
            label: t('txlist.splitCount', { count: String(row.split.lineCount) }),
            testID: 'split-mark',
          },
        ]
      : []),
    ...(row.matchingMinor !== undefined
      ? [
          {
            label: t('txlist.splitPart', {
              part: toIsolatedText(
                formatAmount(
                  { currency: money.currency, amountMinor: row.matchingMinor },
                  language,
                ),
              ),
              total: toIsolatedText(formatAmount(money, language)),
            }),
            testID: 'split-part',
          },
        ]
      : []),
    // EP-039: the event, by name (a refund follows its original's).
    ...(row.eventName !== undefined
      ? [{ label: t('txlist.event', { name: row.eventName }), testID: 'event-mark' }]
      : []),
    // EP-040: who it is for, and the chosen people's part with a For filter; EP-041: the card.
    ...(row.forPeople
      ? [
          {
            label: t('txlist.for', {
              names: row.forPeople
                .map((p) => personDisplayName(p.name, p.isSelf, language))
                .join(', '),
            }),
            testID: 'for-mark',
          },
        ]
      : []),
    ...(row.forNeedsReview ? [{ label: t('family.needsReview'), testID: 'for-review-mark' }] : []),
    ...(row.forMatchingMinor !== undefined
      ? [
          {
            label: t('txlist.forPart', {
              part: toIsolatedText(
                formatAmount(
                  { currency: money.currency, amountMinor: row.forMatchingMinor },
                  language,
                ),
              ),
              total: toIsolatedText(formatAmount(money, language)),
            }),
            testID: 'for-part',
          },
        ]
      : []),
    ...(row.cardName
      ? [{ label: t('txlist.card', { name: row.cardName }), testID: 'card-mark' }]
      : []),
    // EP-017: a receipt, and a payment that is part of a purchase from several wallets.
    ...(row.hasReceipt ? [{ label: t('txlist.receipt'), testID: 'receipt-mark' }] : []),
    ...(row.inPurchase ? [{ label: t('txlist.purchase'), testID: 'purchase-mark' }] : []),
    // EP-094: written out, as the other marks are.
    ...(photoCount > 0
      ? [{ label: t('photo.count', { count: String(photoCount) }), testID: 'photo-mark' }]
      : []),
  ];
  return (
    <View style={first ? undefined : [styles.divider, { borderColor: colors.border }]}>
      <TransactionListItem
        icon={look?.icon ?? categoryIconName(null)}
        colorKey={look?.key}
        title={title}
        meta={`${where} · ${formatTime(at.occurredAt, at.occurredTz, language)}`}
        note={at.note}
        marks={marks}
        money={money}
        {...(kind ? { kind } : {})}
        onPress={onPress}
        transfer={record.type === 'transfer'}
        recurring={record.type === 'transaction' && record.transaction.origin === 'recurring'}
        voided={voided}
        testID="history-row"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { justifyContent: 'center' },
  safe: { flex: 1 },
  content: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.lg },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
  },
  title: { fontSize: TYPE.title.size, lineHeight: TYPE.title.lineHeight, fontWeight: '700' },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, marginTop: SPACE.lg },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  hint: { marginTop: SPACE.xs },
  tools: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.md,
  },
  searchBox: { flexGrow: 1, flexShrink: 1, flexBasis: 200 },
  filters: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    minHeight: 48,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
  },
  filtersLabel: { fontSize: TYPE.label.size, fontWeight: '600' },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    minHeight: 36,
    maxWidth: '100%',
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  chipLabel: { fontSize: TYPE.label.size, fontWeight: '600', flexShrink: 1 },
  clear: { minHeight: 48, justifyContent: 'center', paddingHorizontal: SPACE.sm },
  clearLabel: { fontSize: TYPE.label.size, textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  dayHeading: {
    marginTop: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingTop: SPACE.md,
    paddingBottom: SPACE.xs,
    gap: 2,
    borderTopWidth: 1,
    borderStartWidth: 1,
    borderEndWidth: 1,
    borderTopStartRadius: RADIUS.lg,
    borderTopEndRadius: RADIUS.lg,
  },
  dayTitle: { fontSize: TYPE.label.size, fontWeight: '700' },
  totals: { flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACE.md },
  total: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SPACE.xs },
  dayRow: { paddingHorizontal: SPACE.md, borderStartWidth: 1, borderEndWidth: 1 },
  dayEnd: {
    height: SPACE.sm,
    borderBottomWidth: 1,
    borderStartWidth: 1,
    borderEndWidth: 1,
    borderBottomStartRadius: RADIUS.lg,
    borderBottomEndRadius: RADIUS.lg,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  end: { marginTop: SPACE.lg, textAlign: 'center' },
});
