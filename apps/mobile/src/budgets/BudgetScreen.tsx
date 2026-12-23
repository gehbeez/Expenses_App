import {
  drillDownFilter,
  expenseHistoryTypes,
  BudgetError,
  archiveBudget,
  budgetMonth,
  currentMonth,
  historyFilterToParams,
  shiftMonth,
  unarchiveBudget,
  type BudgetCard,
  BUDGET_DASHBOARD_RULES,
} from '@expense-planner/application';
import { RADIUS, SPACE, TYPE, formatMonth, type CategoryLook } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { MemberBudgetsSection } from './MemberBudgets.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Icon } from '../components/Icon.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { BalanceLines, CategoryIcon, EmptyState } from '../components/premium.tsx';
import { Screen } from '../components/Screen.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { useTheme } from '../theme/useTheme.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';

/** S08 budget overview (EP-013, ADR-006) on the Budget tab. */
export function BudgetScreen() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  // Dashboard framework v2 (PR 14-3): the month shown is in the route; absent, the current one.
  const [filters, setFilters] = useDashboardFilters(BUDGET_DASHBOARD_RULES);
  const [thisMonth] = useState(() => currentMonth(deps, active));
  const month = filters.month ?? thisMonth;
  const setMonth = (next: string) => {
    const rest = { range: filters.range, currency: filters.currency };
    setFilters(next === thisMonth ? rest : { ...rest, month: next });
  };
  const [problem, setProblem] = useState<string | null>(null);
  const view = useQuery({
    queryKey: ['dashboard', 'budgets', month],
    queryFn: () => budgetMonth(active, month),
    // Keep the previous month on screen while the next one loads.
    placeholderData: (previous) => previous,
  });
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) =>
      setProblem(
        error instanceof BudgetError ? t(`bud.error.${error.problem}`) : t('error.generic'),
      ),
    );
  };
  const muted = { color: colors.textMuted };
  const looks = useCategoryLooks();
  return (
    <Screen title={t('screen.S08')} testID="screen-S08">
      <ConflictBanner />
      <IncompleteNotice count={view.data?.unreadable} />
      <View style={styles.actions}>
        <Button
          label={t('bud.add')}
          onPress={() => router.push('/budget-edit')}
          testID="budget-add"
        />
      </View>
      <View style={styles.monthNav}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('bud.prevMonth')}
          onPress={() => setMonth(shiftMonth(month, -1))}
          testID="budget-prev"
          style={styles.step}
        >
          <Icon name="back" size={22} color={colors.text} />
        </Pressable>
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[styles.month, { color: colors.text }]}
          testID="budget-month"
        >
          {formatMonth(month, language)}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('bud.nextMonth')}
          onPress={() => setMonth(shiftMonth(month, 1))}
          testID="budget-next"
          style={styles.step}
        >
          <Icon name="forward" size={22} color={colors.text} />
        </Pressable>
      </View>
      <Text style={[styles.caption, muted]}>{t('bud.monthly')}</Text>
      {problem && <AlertText style={{ color: colors.expense }}>{problem}</AlertText>}
      {view.isPending ? (
        <Text style={muted}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.cards.length === 0 ? (
        <View testID="budgets-empty">
          <Card>
            {/* The screen's Create budget is the one action (EP-093). */}
            <EmptyState icon="budgets" title={t('bud.empty')} />
          </Card>
        </View>
      ) : (
        <>
          {view.data.totals.map((total) => {
            const m = (amountMinor: number) => ({ currency: total.currency, amountMinor });
            return (
              <View
                key={total.currency}
                testID={`budget-totals-${total.currency}`}
                style={[styles.summary, { backgroundColor: colors.hero }]}
              >
                <Text style={[styles.caption, { color: colors.onHeroMuted }]}>
                  {t('bud.summary', { currency: total.currency })}
                </Text>
                <BalanceLines
                  lines={[
                    { label: t('bud.budgeted'), money: m(total.budgetedMinor) },
                    { label: t('bud.spent'), money: m(total.spentMinor) },
                    {
                      label: total.leftMinor < 0 ? t('bud.overTotal') : t('bud.left'),
                      money: m(Math.abs(total.leftMinor)),
                      testID: 'budget-left',
                    },
                  ]}
                />
              </View>
            );
          })}
          {view.data.cards.map((card) => (
            <BudgetItem
              key={card.budget.id}
              card={card}
              period={view.data.period}
              looks={looks}
              onArchive={() => run(() => archiveBudget(deps, active, card.budget))}
            />
          ))}
        </>
      )}
      {view.data && view.data.archived.length > 0 && (
        <Card title={t('bud.archivedTitle')}>
          {view.data.archived.map((b) => (
            <View key={b.id} style={styles.inline}>
              <Text style={{ color: colors.text, flexShrink: 1 }}>{b.name}</Text>
              <Button
                kind="secondary"
                label={t('bud.restore')}
                onPress={() => run(() => unarchiveBudget(deps, active, b))}
                testID={`budget-restore-${b.name}`}
              />
            </View>
          ))}
        </Card>
      )}
      {/* EP-040 (D6): member budgets, never in the totals above. */}
      <MemberBudgetsSection month={month} />
    </Screen>
  );
}

function BudgetItem({
  card,
  period,
  looks,
  onArchive,
}: {
  card: BudgetCard;
  period: { from: string; to: string };
  looks: ReadonlyMap<string, CategoryLook>;
  onArchive: () => void;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const { budget } = card;
  const money = (amountMinor: number) => ({ currency: budget.currency, amountMinor });
  const percent = Math.floor(card.utilizationBp / 100);
  const fill =
    card.status === 'exceeded'
      ? colors.expense
      : card.status === 'approaching'
        ? colors.warning
        : colors.income;
  // The first category's colour (ADR-040, point 5); the status is always written out.
  const first = budget.categoryIds[0];
  const look = first ? looks.get(first) : undefined;
  return (
    <View
      testID={`budget-${budget.name}`}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Pressable
        accessibilityRole="link"
        onPress={() =>
          router.push({
            pathname: '/transactions',
            params: historyFilterToParams(
              drillDownFilter(period, budget.currency, {
                types: expenseHistoryTypes(card.refundsMinor),
                categoryIds: budget.categoryIds,
              }),
            ),
          })
        }
        style={styles.head}
      >
        <CategoryIcon icon={look?.icon ?? 'budgets'} colorKey={look?.key} />
        <Text style={[styles.title, { color: colors.text }]}>{budget.name}</Text>
      </Pressable>
      <View style={[styles.status, { borderColor: fill }]}>
        <Icon name={card.status === 'onTrack' ? 'check' : 'alert'} size={14} color={fill} />
        <Text style={[styles.statusText, { color: fill }]}>{t(`bud.status.${card.status}`)}</Text>
      </View>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {card.categoryNames.join(' · ')}
      </Text>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={budget.name}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: Math.min(percent, 100),
          text: t('bud.used', { percent: String(percent) }),
        }}
        style={[styles.meter, { backgroundColor: colors.border }]}
      >
        <View
          style={{ width: `${Math.min(percent, 100)}%`, height: '100%', backgroundColor: fill }}
        />
      </View>
      <Text style={{ color: colors.text }} testID={`budget-used-${budget.name}`}>
        {t('bud.used', { percent: String(percent) })}
      </Text>
      <View style={styles.inline}>
        <Text style={{ color: colors.textMuted }}>{t('bud.spent')}</Text>
        <AmountText money={money(card.spentMinor)} />
      </View>
      {card.refundsMinor > 0 && (
        <>
          <View style={styles.inline} testID={`budget-gross-${budget.name}`}>
            <Text style={{ color: colors.textMuted }}>{t('report.gross')}</Text>
            <AmountText money={money(card.grossMinor)} />
          </View>
          <View style={styles.inline} testID={`budget-refunds-${budget.name}`}>
            <Text style={{ color: colors.textMuted }}>{t('report.refunds')}</Text>
            <AmountText money={money(card.refundsMinor)} />
          </View>
        </>
      )}
      <View style={styles.inline}>
        <Text style={{ color: colors.textMuted }}>{t('bud.limit')}</Text>
        <AmountText money={money(budget.limitMinor)} />
      </View>
      <View style={styles.inline}>
        <Text style={{ color: colors.textMuted }}>
          {card.remainingMinor < 0 ? t('bud.over') : t('bud.remaining')}
        </Text>
        <AmountText money={money(Math.abs(card.remainingMinor))} />
      </View>
      {card.breakdown.length > 0 && (
        <View testID={`budget-breakdown-${budget.name}`}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('bud.breakdown')}</Text>
          {card.breakdown.map((line) => (
            <View key={line.categoryId} style={styles.inline}>
              <Text style={{ color: colors.textMuted, flexShrink: 1 }}>
                {line.direct ? t('home.direct', { name: line.name }) : line.name}
              </Text>
              <AmountText money={money(line.spentMinor)} />
            </View>
          ))}
        </View>
      )}
      {card.nested && (
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('bud.nested')}</Text>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          size="compact"
          label={t('bud.edit')}
          onPress={() => router.push({ pathname: '/budget-edit', params: { id: budget.id } })}
          testID={`budget-edit-${budget.name}`}
        />
        <Button
          kind="secondary"
          size="compact"
          label={t('bud.archive')}
          onPress={onArchive}
          testID={`budget-archive-${budget.name}`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACE.md,
  },
  month: { fontSize: TYPE.label.size, fontWeight: '700' },
  caption: {
    fontSize: TYPE.caption.size,
    lineHeight: TYPE.caption.lineHeight,
    marginTop: SPACE.xs,
  },
  card: {
    marginTop: SPACE.md,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    gap: SPACE.xs,
  },
  title: { fontSize: TYPE.label.size, fontWeight: '700', flexShrink: 1 },
  inline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 32,
  },
  meter: { height: 8, borderRadius: RADIUS.pill, overflow: 'hidden' },
  step: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  summary: { marginTop: SPACE.md, padding: SPACE.lg, borderRadius: RADIUS.xl, gap: SPACE.xs },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: 48 },
  status: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: SPACE.xs,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 2,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  statusText: { fontSize: TYPE.caption.size, fontWeight: '600' },
});
