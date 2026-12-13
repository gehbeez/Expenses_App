// S22 Family Spending (EP-058; Batch 11 section 3, D9, O1) on Android, as on web: one currency's
// eligible spending divided by person. Rows, Not attributed and Unallocated add up exactly to the
// total; each row opens S03 with the For filter and the same filters. It posts nothing.
import {
  drillDownFilter,
  familyPersonDetail,
  familyScreen,
  historyFilterToParams,
  type FamilyPersonRow,
  type FamilyScreenQuery,
  type FamilySpendingQuery,
  type MemberBudgetCard,
  type StatisticsRange,
} from '@expense-planner/application';
import type { CurrencyCode, HistoryFilter } from '@expense-planner/contracts';
import type { PersonFigures } from '@expense-planner/domain';
import { RADIUS, SPACE, TYPE, formatMonth, personDisplayName } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';
import { BalanceLines, FinancialTrendChart, PremiumBalanceCard } from '../components/premium.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useTheme } from '../theme/useTheme.ts';

const RANGES = ['thisMonth', 'last3Months', 'thisYear', 'custom'] as const;
type Data = Awaited<ReturnType<typeof familyScreen>>;

export function FamilyScreen() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const [query, setQuery] = useState<FamilyScreenQuery>({
    range: { kind: 'thisMonth' },
    currency: null,
    personIds: [],
    categoryIds: [],
    walletIds: [],
  });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const screen = useQuery({
    queryKey: ['family', 'screen', query],
    queryFn: () => familyScreen(deps, active, query),
    placeholderData: (previous) => previous,
  });
  const set = (changes: Partial<FamilyScreenQuery>) => setQuery((q) => ({ ...q, ...changes }));
  const toggle = (key: 'personIds' | 'categoryIds' | 'walletIds', id: string) =>
    set({
      [key]: query[key].includes(id) ? query[key].filter((x) => x !== id) : [...query[key], id],
    });
  const data = screen.data;
  const checks = (
    label: string,
    items: readonly { id: string; name: string }[],
    key: 'personIds' | 'categoryIds' | 'walletIds',
  ) =>
    items.length === 0 ? null : (
      <CheckList
        label={label}
        items={items.map((i) => ({ value: i.id, label: i.name }))}
        selected={query[key]}
        onToggle={(v) => toggle(key, v)}
        testID={`family-filter-${key}`}
      />
    );
  const filtered = query.personIds.length + query.categoryIds.length + query.walletIds.length > 0;
  return (
    <Screen title={t('screen.S22')} testID="screen-S22">
      <ConflictBanner />
      <IncompleteNotice count={data?.view?.unreadable} />
      <ChoiceList
        label={t('family.period')}
        choices={RANGES.map((r) => ({ value: r, label: t(`stats.range.${r}`) }))}
        value={query.range.kind}
        onChange={(v) => {
          const kind = v as StatisticsRange['kind'];
          if (kind === 'custom') {
            const period = data?.query.period ?? { from: '2026-01-01', to: '2026-12-31' };
            setFrom(period.from);
            setTo(period.to);
            set({ range: { kind, period } });
          } else set({ range: { kind } });
        }}
        testID="family-range"
      />
      {query.range.kind === 'custom' && (
        <View>
          <DateField
            label={t('filter.from')}
            value={from}
            onChange={setFrom}
            testID="family-from"
          />
          <DateField label={t('filter.to')} value={to} onChange={setTo} testID="family-to" />
          {from > to && (
            <AlertText style={{ color: colors.expense }}>{t('home.error.dates')}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('family.apply')}
              disabled={!from || !to || from > to}
              onPress={() => set({ range: { kind: 'custom', period: { from, to } } })}
              testID="family-apply"
            />
          </View>
        </View>
      )}
      {data && data.currencies.length > 1 && (
        <ChoiceList
          label={t('family.currency')}
          choices={data.currencies.map((c) => ({ value: c, label: c }))}
          value={data.query.currency}
          onChange={(c) => set({ currency: c as CurrencyCode })}
          testID="family-currency"
        />
      )}
      {data && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            size="compact"
            label={t('family.filters')}
            expanded={filtersOpen || filtered}
            onPress={() => setFiltersOpen(!filtersOpen)}
            testID="family-filters"
          />
          {filtered && (
            <Button
              kind="secondary"
              size="compact"
              label={t('family.reset')}
              onPress={() => set({ personIds: [], categoryIds: [], walletIds: [] })}
              testID="family-reset"
            />
          )}
        </View>
      )}
      {data && (filtersOpen || filtered) && (
        <View>
          {checks(
            t('family.people'),
            data.people.map((p) => ({
              id: p.id,
              name: personDisplayName(p.name, p.id === data.selfPersonId, language),
            })),
            'personIds',
          )}
          {checks(t('family.categories'), data.categories, 'categoryIds')}
          {checks(t('family.wallets'), data.wallets, 'walletIds')}
        </View>
      )}
      {screen.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : screen.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void screen.refetch()} />
      ) : data?.view ? (
        <FamilyBody data={data} />
      ) : (
        <Text style={[styles.empty, { color: colors.text }]}>{t('family.empty')}</Text>
      )}
    </Screen>
  );
}

function FamilyBody({ data }: { data: Data }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const large = useWindowDimensions().fontScale >= 1.3;
  const view = data.view!;
  const { query } = data;
  const { spending } = view;
  const currency = query.currency;
  const money = (amountMinor: number) => ({ currency, amountMinor });
  // Every row opens S03 with the dashboard's filters and its own For facet (section 3).
  const drill = (facets: Partial<HistoryFilter>) => () =>
    router.push({
      pathname: '/transactions',
      params: historyFilterToParams(
        drillDownFilter(query.period, currency, {
          types: ['expense', 'refund'],
          categoryIds: query.categoryIds,
          walletIds: query.walletIds,
          ...facets,
        }),
      ),
    });
  const total = spending.total.netMinor;
  // Section 3: budget figures only for one calendar month, and with a category filter only when it
  // matches the budget's own categories; never with a wallet filter, which budgets do not have.
  const sameSet = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((x) => b.includes(x));
  const budgetOf = (personId: string): MemberBudgetCard | undefined =>
    data.singleMonth === null || query.walletIds.length > 0
      ? undefined
      : view.budgets.find(
          (c) => c.budget.personId === personId && sameSet(c.budget.categoryIds, query.categoryIds),
        );
  if (spending.total.grossMinor === 0 && spending.total.refundsMinor === 0) {
    return <Text style={[styles.empty, { color: colors.text }]}>{t('family.empty')}</Text>;
  }
  return (
    <>
      <View testID="family-total">
        <PremiumBalanceCard
          label={t('family.total')}
          money={money(total)}
          icon="people"
          compact={large}
          amountTestID="family-total-amount"
        >
          {spending.total.refundsMinor > 0 && (
            <BalanceLines
              lines={[
                { label: t('family.gross'), money: money(spending.total.grossMinor) },
                { label: t('family.refunds'), money: money(spending.total.refundsMinor) },
              ]}
            />
          )}
        </PremiumBalanceCard>
      </View>
      <Text style={{ color: colors.textMuted }} testID="family-reconcile">
        {t('family.reconcile')}
      </Text>
      {view.people.length === 0 && (
        <Text style={{ color: colors.textMuted }}>{t('family.noneAttributed')}</Text>
      )}
      <View testID="family-rows">
        {view.people.map((row) => (
          <PersonRowView
            key={row.personId}
            row={row}
            total={total}
            query={query}
            budget={budgetOf(row.personId)}
            onOpen={drill({ forPersonIds: [row.personId] })}
          />
        ))}
        <FigureRow
          testID="family-not-attributed"
          name={t('family.notAttributed')}
          figures={spending.notAttributed}
          total={total}
          currency={currency}
          onOpen={drill({ forNotAttributed: true })}
        />
        {spending.unallocated.netMinor !== 0 && (
          <FigureRow
            testID="family-unallocated"
            name={t('family.unallocated')}
            hint={t('family.unallocated.hint')}
            figures={spending.unallocated}
            total={total}
            currency={currency}
          />
        )}
      </View>
    </>
  );
}

/** Share of the total in whole percent, rounded down; none when the total is not above zero. */
function shareOf(netMinor: number, total: number): number | null {
  return total > 0 && netMinor > 0 ? Math.floor((netMinor * 100) / total) : null;
}

function Share({ share }: { share: number | null }) {
  const { t } = useLanguage();
  const colors = useTheme();
  if (share === null) return null;
  return (
    <>
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.meter, { backgroundColor: colors.border }]}
      >
        <View style={{ width: `${share}%`, height: '100%', backgroundColor: colors.accent }} />
      </View>
      <Text style={{ color: colors.textMuted }}>
        {t('family.share', { percent: String(share) })}
      </Text>
    </>
  );
}

function RowHead({
  name,
  amount,
  onOpen,
}: {
  name: string;
  amount: React.ReactNode;
  onOpen?: () => void;
}) {
  const colors = useTheme();
  const title = <Text style={[styles.title, { color: colors.text }]}>{name}</Text>;
  return (
    <View style={styles.head}>
      {onOpen ? (
        <Pressable accessibilityRole="link" onPress={onOpen} style={styles.link}>
          {title}
        </Pressable>
      ) : (
        title
      )}
      <View testID="family-amount">{amount}</View>
    </View>
  );
}

function FigureRow({
  testID,
  name,
  hint,
  figures,
  total,
  currency,
  onOpen,
}: {
  testID: string;
  name: string;
  hint?: string;
  figures: PersonFigures;
  total: number;
  currency: CurrencyCode;
  onOpen?: () => void;
}) {
  const colors = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <RowHead
        name={name}
        amount={<AmountText money={{ currency, amountMinor: figures.netMinor }} />}
        {...(onOpen ? { onOpen } : {})}
      />
      {hint && <Text style={{ color: colors.textMuted }}>{hint}</Text>}
      <Share share={shareOf(figures.netMinor, total)} />
    </View>
  );
}

function PersonRowView({
  row,
  total,
  query,
  budget,
  onOpen,
}: {
  row: FamilyPersonRow;
  total: number;
  query: FamilySpendingQuery;
  budget: MemberBudgetCard | undefined;
  onOpen: () => void;
}) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const [open, setOpen] = useState(false);
  const name = `${personDisplayName(row.name, row.isSelf, language)}${
    row.archived ? ` (${t('family.archived')})` : ''
  }`;
  const money = (amountMinor: number) => ({ currency: query.currency, amountMinor });
  const line = (label: string, amountMinor: number) => (
    <View style={styles.inline}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <AmountText money={money(amountMinor)} />
    </View>
  );
  return (
    <View
      testID={`family-row-${row.name}`}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <RowHead
        name={name}
        amount={<AmountText money={money(row.figures.netMinor)} />}
        onOpen={onOpen}
      />
      <Share share={shareOf(row.figures.netMinor, total)} />
      {budget && (
        <View testID="family-budget">
          {line(t('family.budget'), budget.budget.limitMinor)}
          {line(t('family.spent'), budget.use.spentMinor)}
          {line(
            budget.use.leftMinor < 0 ? t('family.overBy') : t('family.left'),
            Math.abs(budget.use.leftMinor),
          )}
          <Text style={{ color: colors.text }}>
            {`${t('family.used')}: ${t('bud.used', {
              percent: String(Math.floor(budget.use.utilizationBp / 100)),
            })}`}
          </Text>
        </View>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          size="compact"
          label={t('family.details', { name: row.name })}
          expanded={open}
          onPress={() => setOpen(!open)}
          testID={`family-details-${row.name}`}
        />
      </View>
      {open && <PersonDetails query={query} personId={row.personId} />}
    </View>
  );
}

function PersonDetails({ query, personId }: { query: FamilySpendingQuery; personId: string }) {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const detail = useQuery({
    queryKey: ['family', 'person-detail', query, personId],
    queryFn: () => familyPersonDetail(active, query, personId),
  });
  if (detail.isPending)
    return <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>;
  if (detail.isError) {
    return <ScreenError message={t('error.generic')} onRetry={() => void detail.refetch()} />;
  }
  const money = (amountMinor: number) => ({ currency: query.currency, amountMinor });
  return (
    <View style={styles.details} testID="family-person-details">
      {detail.data.topCategories.length > 0 && (
        <>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {t('family.topCategories')}
          </Text>
          {detail.data.topCategories.map((c) => (
            <View key={c.categoryId} style={styles.inline}>
              <Text style={{ color: colors.textMuted, flexShrink: 1 }}>{c.name}</Text>
              <AmountText money={money(c.netMinor)} />
            </View>
          ))}
        </>
      )}
      <FinancialTrendChart
        title={t('family.trend')}
        points={detail.data.trend.map((m) => ({
          key: m.month,
          label: formatMonth(m.month, language),
          money: money(m.netMinor),
        }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    gap: SPACE.sm,
  },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  link: { minHeight: 48, justifyContent: 'center', flexShrink: 1 },
  title: { fontSize: TYPE.label.size, fontWeight: '700', flexShrink: 1 },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  meter: { height: 8, borderRadius: RADIUS.pill, overflow: 'hidden' },
  details: { gap: SPACE.sm, marginTop: SPACE.sm },
  empty: { marginTop: SPACE.lg, fontSize: TYPE.body.size },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
});
