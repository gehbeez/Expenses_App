import {
  historyDays,
  historyFilterFromParams,
  historyFilterToParams,
  isEmptyHistoryFilter,
  transactionHistory,
  type HistoryDayView,
  type HistoryRow,
} from '@expense-planner/application';
import type { HistoryFilter, Money } from '@expense-planner/contracts';
import { RADIUS, SPACE, TYPE, formatDayHeading, formatTime } from '@expense-planner/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Field } from '../components/Field.tsx';
import { ConflictBanner, useConflictedIds } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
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
} satisfies HistoryFilter;

/**
 * S03 transaction history (EP-011): newest first in day sections with sticky headings and
 * each day's income and expenses, a virtualized list with "Load more". Filters (S19) are
 * route parameters. Reading never writes.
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
  const { t } = useLanguage();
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
  const apply = (next: HistoryFilter) => router.setParams(paramsOf(next));
  const filtered = !isEmptyHistoryFilter(filter);
  const facetsOn = !isEmptyHistoryFilter({ ...filter, text: '' });
  const days = history.data ? historyDays(history.data.pages) : [];
  const sections = days.map((day) => ({ day, key: day.date, data: day.rows }));
  const muted = { color: colors.textMuted };

  const header = (
    <View>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {t('screen.S03')}
      </Text>
      <ConflictBanner />
      <Field
        label={t('txlist.search')}
        hint={t('txlist.search.hint')}
        value={text}
        onChangeText={setText}
        testID="history-search"
      />
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('txlist.search')}
          onPress={() => apply({ ...filter, text: text.slice(0, 200) })}
          testID="history-search-go"
        />
        <Button
          kind="secondary"
          label={facetsOn ? t('txlist.filters.active') : t('txlist.filters')}
          onPress={() => setSheetOpen(!sheetOpen)}
          testID="history-filters"
        />
        {filtered && (
          <Button
            kind="secondary"
            label={t('txlist.clear')}
            onPress={() => {
              setSheetOpen(false);
              apply({ ...filter, ...CLEARED });
            }}
            testID="history-clear"
          />
        )}
        <Button
          label={t('txlist.add')}
          onPress={() => router.push(editorRoute({ action: 'create' }))}
          testID="history-add"
        />
      </View>
      {sheetOpen && (
        <FilterSheet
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
        <Text style={[styles.body, muted]}>
          {filtered ? t('txlist.noResults') : t('txlist.empty')}
        </Text>
        <View style={styles.actions}>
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

  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: colors.background }]}>
      <SectionList
        testID="screen-S03"
        contentContainerStyle={styles.content}
        sections={sections}
        keyExtractor={(row) => row.ref.id}
        stickySectionHeadersEnabled
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        renderSectionHeader={({ section }) => <DayHeading day={section.day} />}
        renderItem={({ item }) => (
          <Row row={item} onPress={() => router.push(detailRoute(item.ref))} />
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
  const colors = useTheme();
  return (
    <View
      style={[styles.dayHeading, { backgroundColor: colors.background }]}
      testID={`day-${day.date}`}
    >
      <Text accessibilityRole="header" style={[styles.dayTitle, { color: colors.text }]}>
        {formatDayHeading(day.date, language)}
      </Text>
      {day.totals.map((total) => (
        <View key={total.currency} style={styles.totals}>
          {total.incomeMinor > 0 && (
            <View style={styles.inline}>
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('txlist.day.income')}
              </Text>
              <AmountText money={{ currency: total.currency, amountMinor: total.incomeMinor }} />
            </View>
          )}
          {total.expenseMinor > 0 && (
            <View style={styles.inline}>
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('txlist.day.expense')}
              </Text>
              <AmountText money={{ currency: total.currency, amountMinor: total.expenseMinor }} />
            </View>
          )}
          {total.refundsMinor > 0 && (
            <View style={styles.inline} testID="day-refunds">
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('txlist.day.refunds')}
              </Text>
              <AmountText money={{ currency: total.currency, amountMinor: total.refundsMinor }} />
            </View>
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
  const title =
    record.type === 'transfer'
      ? t('tx.type.transfer')
      : record.type === 'refund'
        ? t('txlist.refundRow', { category: row.categoryName ?? t('txlist.noCategory') })
        : row.isFee
          ? t('txlist.fee')
          : (row.categoryName ?? t('txlist.noCategory'));
  const where =
    record.type === 'transfer'
      ? t('txlist.transferRow', { from: row.walletName, to: row.destinationName ?? '' })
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
        ? record.refund.categoryId
        : record.transaction.categoryId;
  return { at, title, where, money, kind, categoryId, voided: at.status === 'void' };
}

function Row({ row, onPress }: { row: HistoryRow; onPress: () => void }) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const { at, title, where, money, kind, voided } = historyRowParts(row, t);
  const conflicted = useConflictedIds().has(row.ref.id);
  return (
    <Pressable
      accessibilityRole="link"
      testID="history-row"
      onPress={onPress}
      style={[styles.item, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.inline}>
        <Text style={[styles.label, { color: colors.text }]}>{title}</Text>
        <View style={voided ? styles.voided : undefined}>
          {kind ? <AmountText money={money} kind={kind} /> : <AmountText money={money} />}
        </View>
      </View>
      <View style={styles.inline}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {where} · {formatTime(at.occurredAt, at.occurredTz, language)}
        </Text>
        {voided && (
          <Text
            testID="history-voided"
            style={[styles.badge, { color: colors.expense, borderColor: colors.expense }]}
          >
            {t('tx.voided')}
          </Text>
        )}
        {conflicted && (
          <Text
            testID="conflict-mark"
            style={[styles.badge, { color: colors.text, borderColor: colors.warning }]}
          >
            {t('conflict.mark')}
          </Text>
        )}
      </View>
      {at.note && (
        <Text numberOfLines={1} style={[styles.caption, { color: colors.textMuted }]}>
          {at.note}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.lg, gap: SPACE.sm },
  title: { fontSize: TYPE.title.size, lineHeight: TYPE.title.lineHeight, fontWeight: '700' },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, marginTop: SPACE.lg },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  label: { fontSize: TYPE.label.size, fontWeight: '600', flexShrink: 1, minWidth: '50%' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  dayHeading: { paddingTop: SPACE.lg, paddingBottom: SPACE.sm, gap: 2 },
  dayTitle: { fontSize: TYPE.label.size, fontWeight: '700' },
  totals: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.md },
  inline: {
    flexDirection: 'row',
    // At large text the amount moves below the name instead of squeezing it (EP-025).
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  item: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: 2,
  },
  voided: { opacity: 0.6 },
  badge: {
    fontSize: TYPE.caption.size,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.sm,
  },
  end: { marginTop: SPACE.lg, textAlign: 'center' },
});
